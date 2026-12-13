"""Asynchronous cold-path worker: Redis Stream -> PostgreSQL commuter_pings -> H3 rollups."""

import asyncio
from datetime import datetime
import logging
from typing import Optional
from uuid import UUID

from redis.exceptions import ResponseError

from app.core.config import get_settings
from app.core.database import get_db_pool
from app.core.redis_client import get_redis
from app.services.geo_utils import extract_local_dow_hour, to_utc

logger = logging.getLogger("ejeeps.cold_path")

_worker_task: Optional[asyncio.Task] = None
_stop_event: Optional[asyncio.Event] = None


async def _ensure_consumer_group() -> None:
    settings = get_settings()
    redis = get_redis()
    try:
        await redis.xgroup_create(
            name=settings.PING_STREAM_KEY,
            groupname=settings.PING_CONSUMER_GROUP,
            id="0",
            mkstream=True,
        )
    except ResponseError as exc:
        if "BUSYGROUP" not in str(exc):
            raise


async def flush_stream_batch_once(consumer_name: str = "worker-1") -> int:
    """Drain one batch of pings from Redis Stream, insert into Postgres, and update rollups."""
    settings = get_settings()
    redis = get_redis()
    pool = get_db_pool()

    await _ensure_consumer_group()

    # First check any unacknowledged pending entries (0), then new entries (>)
    response = await redis.xreadgroup(
        groupname=settings.PING_CONSUMER_GROUP,
        consumername=consumer_name,
        streams={settings.PING_STREAM_KEY: ">"},
        count=settings.PING_BATCH_SIZE,
        block=100,
    )
    if not response:
        return 0

    records_to_insert: list[tuple] = []
    stream_ids: list[str] = []
    touched_buckets: set[tuple[int, int, int, bool]] = set()

    for _stream_name, entries in response:
        for msg_id, fields in entries:
            stream_ids.append(msg_id)
            try:
                session_uuid = UUID(fields["session_id"])
                route_id = int(fields["route_id"])
                lat = float(fields["lat"])
                lng = float(fields["lng"])
                h3_cell = str(fields["h3_cell"])
                is_simulated = fields.get("is_simulated") == "1"
                recorded_at = to_utc(datetime.fromisoformat(fields["recorded_at"]))

                records_to_insert.append(
                    (session_uuid, route_id, lat, lng, h3_cell, is_simulated, recorded_at)
                )
                dow, hour = extract_local_dow_hour(recorded_at)
                touched_buckets.add((route_id, dow, hour, is_simulated))
            except (KeyError, ValueError, TypeError) as exc:
                logger.warning("Dropping malformed stream entry %s: %s", msg_id, exc)

    if records_to_insert:
        async with pool.acquire() as conn:
            async with conn.transaction():
                await conn.copy_records_to_table(
                    "commuter_pings",
                    records=records_to_insert,
                    columns=(
                        "ephemeral_session_id",
                        "route_id",
                        "lat",
                        "lng",
                        "h3_cell",
                        "is_simulated",
                        "recorded_at",
                    ),
                )

                # Refresh only the (route_id, dow, hour, is_simulated) buckets touched by this batch
                for route_id, dow, hour, is_simulated in touched_buckets:
                    await conn.execute(
                        """
                        INSERT INTO heatmap_hourly_rollups (
                            route_id,
                            h3_cell,
                            day_of_week,
                            hour_of_day,
                            is_simulated,
                            unique_commuters,
                            updated_at
                        )
                        SELECT
                            route_id,
                            h3_cell,
                            EXTRACT(DOW FROM (recorded_at AT TIME ZONE $5))::smallint AS day_of_week,
                            EXTRACT(HOUR FROM (recorded_at AT TIME ZONE $5))::smallint AS hour_of_day,
                            is_simulated,
                            COUNT(DISTINCT ephemeral_session_id)::int AS unique_commuters,
                            NOW()
                        FROM commuter_pings
                        WHERE route_id = $1
                          AND is_simulated = $4
                          AND EXTRACT(DOW FROM (recorded_at AT TIME ZONE $5))::smallint = $2
                          AND EXTRACT(HOUR FROM (recorded_at AT TIME ZONE $5))::smallint = $3
                        GROUP BY route_id, h3_cell, day_of_week, hour_of_day, is_simulated
                        ON CONFLICT (route_id, h3_cell, day_of_week, hour_of_day, is_simulated)
                        DO UPDATE SET
                            unique_commuters = EXCLUDED.unique_commuters,
                            updated_at = NOW();
                        """,
                        route_id,
                        dow,
                        hour,
                        is_simulated,
                        settings.APP_TIMEZONE,
                    )

    if stream_ids:
        async with redis.pipeline(transaction=False) as pipe:
            pipe.xack(settings.PING_STREAM_KEY, settings.PING_CONSUMER_GROUP, *stream_ids)
            pipe.xdel(settings.PING_STREAM_KEY, *stream_ids)
            await pipe.execute()

    return len(records_to_insert)


async def _worker_loop() -> None:
    settings = get_settings()
    logger.info(
        "Cold-path worker started (interval=%.1fs, batch=%d, tz=%s)",
        settings.PING_FLUSH_INTERVAL_SECONDS,
        settings.PING_BATCH_SIZE,
        settings.APP_TIMEZONE,
    )
    assert _stop_event is not None

    while not _stop_event.is_set():
        try:
            inserted = await flush_stream_batch_once()
            # If we pulled a full batch, drain again immediately without sleeping
            if inserted >= settings.PING_BATCH_SIZE:
                continue
        except asyncio.CancelledError:
            break
        except Exception as exc:
            logger.exception("Cold-path batch flush error: %s", exc)

        try:
            await asyncio.wait_for(
                _stop_event.wait(),
                timeout=settings.PING_FLUSH_INTERVAL_SECONDS,
            )
        except asyncio.TimeoutError:
            pass

    # Final best-effort flush on graceful shutdown
    try:
        await flush_stream_batch_once()
    except Exception:
        pass
    logger.info("Cold-path worker stopped.")


def start_cold_path_worker() -> None:
    global _worker_task, _stop_event
    if _worker_task is None or _worker_task.done():
        _stop_event = asyncio.Event()
        _worker_task = asyncio.create_task(_worker_loop(), name="cold_path_worker")


async def stop_cold_path_worker() -> None:
    global _worker_task, _stop_event
    if _stop_event is not None:
        _stop_event.set()
    if _worker_task is not None:
        try:
            await asyncio.wait_for(_worker_task, timeout=10.0)
        except asyncio.TimeoutError:
            _worker_task.cancel()
        _worker_task = None
    _stop_event = None
