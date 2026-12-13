"""Fast historical 7-day x 24-hour H3 heatmap backfill using production REST endpoints."""

import asyncio
from datetime import datetime, timedelta, timezone
import logging
import random
from uuid import uuid4

import httpx

from sim.agents import authenticate_sim_driver
from sim.config_loader import DemandCurve, Hotspot, SimRoute
from sim.geo import add_gps_jitter

logger = logging.getLogger("ejeeps.sim.backfill")

MANILA_TZ = timezone(timedelta(hours=8))


async def run_heatmap_backfill(
    client: httpx.AsyncClient,
    *,
    routes: list[SimRoute],
    demand_curve: DemandCurve,
    peak_commuters_per_route_hour: int = 18,
    days: list[int] | None = None,
    concurrency: int = 30,
) -> dict[str, int]:
    """Generate realistic 7-day x 24-hour simulated commuter pings and flush into H3 rollups.

    Uses POST /api/v1/commuters/ping (honoring timestamps when APP_ENV=simulation)
    followed by POST /api/v1/analytics/flush.
    """
    target_days = days if days is not None else list(range(7))  # 0=Sun..6=Sat

    # Authenticate one simulated driver token so we can invoke /api/v1/analytics/flush
    first_route = routes[0]
    token = await authenticate_sim_driver(
        client,
        username="sim_backfill_runner",
        password="simpass123",
        plate_number="SIM-BKFL-01",
        route_id=first_route.id,
    )
    auth_headers = {"Authorization": f"Bearer {token}"}

    # Anchor Sunday = 2026-01-04 (PostgreSQL EXTRACT(DOW) == 0)
    base_sunday = datetime(2026, 1, 4, 0, 0, 0, tzinfo=MANILA_TZ)

    sem = asyncio.Semaphore(concurrency)
    sent = 0
    accepted = 0

    async def send_one(payload: dict) -> None:
        nonlocal sent, accepted
        async with sem:
            resp = await client.post("/api/v1/commuters/ping", json=payload)
            sent += 1
            if resp.status_code == 200 and resp.json().get("accepted"):
                accepted += 1

    logger.info(
        "Starting heatmap backfill: %d routes x %d days x 24 hours (peak=%d/hr)...",
        len(routes),
        len(target_days),
        peak_commuters_per_route_hour,
    )

    for dow in target_days:
        day_tasks = []
        for hour in range(24):
            mult = demand_curve.multiplier(dow, hour)
            for route in routes:
                count = max(1, int(round(peak_commuters_per_route_hour * mult * random.uniform(0.8, 1.2))))
                weights = [h.weight for h in route.hotspots]

                for _ in range(count):
                    hotspot: Hotspot = random.choices(route.hotspots, weights=weights, k=1)[0]
                    lat, lng = add_gps_jitter(
                        hotspot.lat,
                        hotspot.lng,
                        sigma_meters=hotspot.radius_m * 0.65,
                    )
                    ts = base_sunday + timedelta(
                        days=dow,
                        hours=hour,
                        minutes=random.randint(0, 59),
                        seconds=random.randint(0, 59),
                    )
                    payload = {
                        "session_id": str(uuid4()),
                        "route_id": route.id,
                        "lat": round(lat, 6),
                        "lng": round(lng, 6),
                        "timestamp": ts.isoformat(),
                    }
                    day_tasks.append(send_one(payload))

        await asyncio.gather(*day_tasks)
        logger.info("Backfill day %d/6 queued (%d pings accepted so far)...", dow, accepted)

    # Drain Redis Stream into PostgreSQL commuter_pings + heatmap_hourly_rollups
    total_flushed = 0
    while True:
        resp = await client.post("/api/v1/analytics/flush", headers=auth_headers)
        if resp.status_code != 200:
            logger.warning("Manual flush returned %d: %s", resp.status_code, resp.text)
            break
        batch = int(resp.json().get("flushed_pings", 0))
        total_flushed += batch
        if batch == 0:
            break

    logger.info(
        "Backfill complete: sent=%d accepted=%d flushed_to_postgres=%d",
        sent,
        accepted,
        total_flushed,
    )
    return {
        "sent": sent,
        "accepted": accepted,
        "flushed": total_flushed,
    }
