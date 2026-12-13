"""Real-time Redis hot path for live jeepneys and anonymized waiting commuters."""

from collections import Counter
from datetime import datetime, timezone
import json
from typing import Optional

from app.core.config import get_settings
from app.core.redis_client import get_redis
from app.schemas.contracts import ActiveJeepney, WaitingCluster
from app.services.geo_utils import compute_speed_kph, h3_to_latlng, latlng_to_h3, to_utc


def _jeepney_geo_key(route_id: int) -> str:
    return f"route:{route_id}:jeepneys"


def _jeepney_state_key(driver_id: str) -> str:
    return f"jeepney:state:{driver_id}"


def _commuter_geo_key(route_id: int) -> str:
    return f"route:{route_id}:commuters"


def _commuter_state_key(session_id: str) -> str:
    return f"commuter:state:{session_id}"


# ---------------------------------------------------------------------------
# Jeepney Hot Path
# ---------------------------------------------------------------------------

async def upsert_jeepney_position(
    *,
    driver_id: str,
    plate_number: str,
    route_id: int,
    lat: float,
    lng: float,
    heading: float,
    speed_kph: float,
    updated_at: datetime,
) -> None:
    settings = get_settings()
    redis = get_redis()

    state_key = _jeepney_state_key(driver_id)
    geo_key = _jeepney_geo_key(route_id)

    # If the driver switched routes while online, remove them from their previous route set
    prev_raw = await redis.get(state_key)
    if prev_raw:
        try:
            prev_data = json.loads(prev_raw)
            prev_route = prev_data.get("route_id")
            if prev_route is not None and int(prev_route) != route_id:
                await redis.zrem(_jeepney_geo_key(int(prev_route)), driver_id)
        except (ValueError, TypeError):
            pass

    payload = {
        "driver_id": driver_id,
        "plate_number": plate_number,
        "route_id": route_id,
        "lat": lat,
        "lng": lng,
        "heading": heading,
        "speed_kph": speed_kph,
        "updated_at": to_utc(updated_at).isoformat(),
    }

    async with redis.pipeline(transaction=False) as pipe:
        pipe.set(state_key, json.dumps(payload), ex=settings.JEEPNEY_TTL_SECONDS)
        pipe.geoadd(geo_key, (lng, lat, driver_id))
        await pipe.execute()


async def remove_jeepney(driver_id: str, route_id: int) -> None:
    """Explicitly remove a jeepney when a driver goes offline cleanly."""
    redis = get_redis()
    async with redis.pipeline(transaction=False) as pipe:
        pipe.delete(_jeepney_state_key(driver_id))
        pipe.zrem(_jeepney_geo_key(route_id), driver_id)
        await pipe.execute()


async def get_active_jeepneys(route_id: int) -> list[ActiveJeepney]:
    """Return live jeepneys on a route and lazily prune expired TTL members."""
    redis = get_redis()
    geo_key = _jeepney_geo_key(route_id)

    member_ids: list[str] = await redis.zrange(geo_key, 0, -1)
    if not member_ids:
        return []

    state_keys = [_jeepney_state_key(did) for did in member_ids]
    raw_states = await redis.mget(state_keys)

    active: list[ActiveJeepney] = []
    expired: list[str] = []

    for did, raw in zip(member_ids, raw_states):
        if raw is None:
            expired.append(did)
            continue
        try:
            data = json.loads(raw)
            if int(data.get("route_id", -1)) != route_id:
                expired.append(did)
                continue
            active.append(ActiveJeepney(**data))
        except (ValueError, TypeError):
            expired.append(did)

    if expired:
        await redis.zrem(geo_key, *expired)

    return active


async def count_active_jeepneys(route_id: int) -> int:
    """Accurate active jeepney count after pruning expired TTL entries."""
    jeepneys = await get_active_jeepneys(route_id)
    return len(jeepneys)


# ---------------------------------------------------------------------------
# Commuter Hot Path + Cold-Path Stream Enqueue
# ---------------------------------------------------------------------------

async def ingest_commuter_ping(
    *,
    session_id: str,
    route_id: int,
    lat: float,
    lng: float,
    recorded_at: datetime,
    is_simulated: bool,
) -> tuple[bool, Optional[str], Optional[str]]:
    """Process an anonymous commuter ping.

    Returns:
        (accepted, filtered_reason, h3_cell)
    """
    settings = get_settings()
    redis = get_redis()

    state_key = _commuter_state_key(session_id)
    geo_key = _commuter_geo_key(route_id)
    recorded_utc = to_utc(recorded_at)

    # Check previous session ping to detect commuters already riding a jeepney (>10 km/h)
    prev_raw = await redis.get(state_key)
    prev_route_id: Optional[int] = None
    speed_kph: Optional[float] = None

    if prev_raw:
        try:
            prev = json.loads(prev_raw)
            prev_route_id = prev.get("route_id")
            prev_ts = datetime.fromisoformat(prev["recorded_at"])
            speed_kph = compute_speed_kph(
                float(prev["lat"]),
                float(prev["lng"]),
                prev_ts,
                lat,
                lng,
                recorded_utc,
            )
        except (ValueError, KeyError, TypeError):
            speed_kph = None

    # Clean up old route set if the commuter switched selected routes
    if prev_route_id is not None and int(prev_route_id) != route_id:
        await redis.zrem(_commuter_geo_key(int(prev_route_id)), session_id)

    h3_cell = latlng_to_h3(lat, lng, settings.H3_RESOLUTION)

    state_payload = {
        "session_id": session_id,
        "route_id": route_id,
        "lat": lat,
        "lng": lng,
        "h3_cell": h3_cell,
        "recorded_at": recorded_utc.isoformat(),
    }

    # Safeguard: Filter out riding commuters so moving passengers don't skew waiting clusters/heatmaps
    if speed_kph is not None and speed_kph > settings.MAX_WAITING_SPEED_KPH:
        async with redis.pipeline(transaction=False) as pipe:
            pipe.set(state_key, json.dumps(state_payload), ex=settings.COMMUTER_TTL_SECONDS)
            pipe.zrem(geo_key, session_id)
            await pipe.execute()
        return False, f"moving_above_walking_speed ({speed_kph:.1f} kph)", None

    # Valid waiting commuter: update Redis live geo set + enqueue to cold-path Redis Stream
    stream_entry = {
        "session_id": session_id,
        "route_id": str(route_id),
        "lat": f"{lat:.6f}",
        "lng": f"{lng:.6f}",
        "h3_cell": h3_cell,
        "is_simulated": "1" if is_simulated else "0",
        "recorded_at": recorded_utc.isoformat(),
    }

    async with redis.pipeline(transaction=False) as pipe:
        pipe.set(state_key, json.dumps(state_payload), ex=settings.COMMUTER_TTL_SECONDS)
        pipe.geoadd(geo_key, (lng, lat, session_id))
        pipe.xadd(
            settings.PING_STREAM_KEY,
            stream_entry,
            maxlen=50_000,
            approximate=True,
        )
        await pipe.execute()

    return True, None, h3_cell


async def get_waiting_clusters(route_id: int) -> tuple[int, list[WaitingCluster]]:
    """Return anonymized H3 centroid clusters of waiting commuters on a route."""
    redis = get_redis()
    geo_key = _commuter_geo_key(route_id)

    session_ids: list[str] = await redis.zrange(geo_key, 0, -1)
    if not session_ids:
        return 0, []

    state_keys = [_commuter_state_key(sid) for sid in session_ids]
    raw_states = await redis.mget(state_keys)

    cell_counts: Counter[str] = Counter()
    expired: list[str] = []

    for sid, raw in zip(session_ids, raw_states):
        if raw is None:
            expired.append(sid)
            continue
        try:
            data = json.loads(raw)
            if int(data.get("route_id", -1)) != route_id:
                expired.append(sid)
                continue
            cell = data.get("h3_cell")
            if cell:
                cell_counts[str(cell)] += 1
        except (ValueError, TypeError):
            expired.append(sid)

    if expired:
        await redis.zrem(geo_key, *expired)

    clusters: list[WaitingCluster] = []
    total_waiting = 0
    for cell, count in cell_counts.most_common():
        lat, lng = h3_to_latlng(cell)
        clusters.append(
            WaitingCluster(
                h3_cell=cell,
                lat=round(lat, 6),
                lng=round(lng, 6),
                count=count,
            )
        )
        total_waiting += count

    return total_waiting, clusters
