"""e-JeePS Python Traffic & Commuter Simulator.

Communicates with the FastAPI backend using the exact same REST & WebSocket contracts
as real Commuter and Driver apps.

Examples:
    # 1. Live real-time simulation across all 5 Iligan City routes
    python run_simulator.py

    # 2. Live Monday 7 AM rush-hour simulation with 4 jeepneys per route
    python run_simulator.py --jeepneys-per-route 4 --sim-dow 1 --sim-hour 7

    # 3. Populate full 7-day x 24-hour historical H3 heatmaps for Phase 4 Driver UI
    python run_simulator.py --mode backfill

    # 4. Run a 15-second automated verification of the simulator against the backend
    python run_simulator.py --mode verify
"""

import argparse
import asyncio
import json
import logging
import signal
import sys
from typing import Optional

import httpx
import websockets

from sim.agents import CommuterManager, JeepneyAgent, SharedWorldState
from sim.backfill import run_heatmap_backfill
from sim.config_loader import DemandCurve, load_hotspots_for_routes

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("ejeeps.sim")
# Keep httpx request logging quiet so our live dashboard stays readable
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="e-JeePS Traffic & Commuter Simulator")
    parser.add_argument(
        "--mode",
        choices=["live", "backfill", "verify"],
        default="live",
        help="live: real-time fleet + commuters | backfill: 7x24h heatmap data | verify: 15s smoke check",
    )
    parser.add_argument(
        "--api-url",
        default="http://127.0.0.1:8000",
        help="Backend HTTP base URL (default: http://127.0.0.1:8000)",
    )
    parser.add_argument(
        "--routes",
        default="",
        help="Optional comma-separated route codes to simulate (e.g. 7C,7D). Empty = all routes.",
    )
    parser.add_argument(
        "--jeepneys-per-route",
        type=int,
        default=3,
        help="Number of active jeepneys per route in live mode (default: 3).",
    )
    parser.add_argument(
        "--max-commuters-per-route",
        type=int,
        default=18,
        help="Peak waiting commuters per route in live/backfill mode (default: 18).",
    )
    parser.add_argument(
        "--telemetry-interval",
        type=float,
        default=3.0,
        help="Seconds between driver WebSocket GPS updates (default: 3.0).",
    )
    parser.add_argument(
        "--boarding-radius",
        type=float,
        default=25.0,
        help="Distance in meters at which a passing jeepney boards waiting commuters (default: 25.0).",
    )
    parser.add_argument(
        "--speed-scale",
        type=float,
        default=1.0,
        help="Multiplier for jeepney movement speed along routes (default: 1.0).",
    )
    parser.add_argument(
        "--sim-dow",
        type=int,
        default=None,
        choices=range(7),
        help="Optional pinned day of week (0=Sun..6=Sat) for demand curves & timestamps.",
    )
    parser.add_argument(
        "--sim-hour",
        type=int,
        default=None,
        choices=range(24),
        help="Optional pinned hour of day (0..23 Manila time) for demand curves & timestamps.",
    )
    parser.add_argument(
        "--duration",
        type=float,
        default=0.0,
        help="Optional run duration in seconds (0 = run until Ctrl+C).",
    )
    return parser.parse_args()


def http_to_ws(http_url: str) -> str:
    if http_url.startswith("https://"):
        return "wss://" + http_url[len("https://"):]
    if http_url.startswith("http://"):
        return "ws://" + http_url[len("http://"):]
    return http_url


async def fetch_sim_routes(client: httpx.AsyncClient, route_filter: str):
    health = (await client.get("/health")).json()
    if health.get("status") != "ok":
        raise RuntimeError(f"Backend not healthy: {health}")
    logger.info(
        "Connected to backend (%s) | env=%s | postgres=%s | redis=%s",
        client.base_url,
        health.get("env"),
        health.get("postgres"),
        health.get("redis"),
    )

    resp = await client.get("/api/v1/routes")
    resp.raise_for_status()
    raw_routes = resp.json()["routes"]

    if route_filter.strip():
        wanted = {c.strip().upper() for c in route_filter.split(",") if c.strip()}
        raw_routes = [r for r in raw_routes if str(r["code"]).upper() in wanted]

    if not raw_routes:
        raise RuntimeError("No routes matched. Ensure Phase 1 routes are seeded in PostGIS.")

    sim_routes = load_hotspots_for_routes(raw_routes)
    for sr in sim_routes:
        logger.info(
            "Route [%d] %s (%s): %.2f km, %d hotspots, loop=%s",
            sr.id,
            sr.code,
            sr.name,
            sr.polyline.total_length_m / 1000.0,
            len(sr.hotspots),
            sr.polyline.is_loop,
        )
    return sim_routes


async def stats_reporter(world: SharedWorldState, stop_event: asyncio.Event, interval_s: float = 5.0) -> None:
    while not stop_event.is_set():
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=interval_s)
            break
        except asyncio.TimeoutError:
            s = world.stats
            logger.info(
                "[LIVE] jeepneys=%d | waiting_commuters=%d | ws_telemetry=%d | "
                "pings=%d (%d ok) | boarded=%d | ws_reconnects=%d",
                s.active_jeepneys,
                s.active_commuters,
                s.telemetry_sent,
                s.commuter_pings_sent,
                s.commuter_pings_accepted,
                s.commuters_boarded,
                s.ws_reconnects,
            )


async def run_live(args: argparse.Namespace, duration_override: Optional[float] = None) -> SharedWorldState:
    base_http = args.api_url.rstrip("/")
    base_ws = http_to_ws(base_http)

    limits = httpx.Limits(max_connections=60, max_keepalive_connections=30)
    async with httpx.AsyncClient(base_url=base_http, timeout=15.0, limits=limits) as client:
        routes = await fetch_sim_routes(client, args.routes)
        demand_curve = DemandCurve.load()
        world = SharedWorldState()
        stop_event = asyncio.Event()

        # Graceful Ctrl+C handling (Windows & Unix compatible)
        def _handle_stop(*_a) -> None:
            if not stop_event.is_set():
                logger.info("Shutting down simulator cleanly...")
                stop_event.set()

        for sig in (signal.SIGINT, signal.SIGTERM):
            try:
                signal.signal(sig, _handle_stop)
            except (ValueError, OSError):
                pass

        tasks: list[asyncio.Task] = []

        # Spawn jeepney fleet across routes
        for route in routes:
            for idx in range(1, args.jeepneys_per_route + 1):
                agent = JeepneyAgent(
                    route=route,
                    index=idx,
                    total_on_route=args.jeepneys_per_route,
                    base_http=base_http,
                    base_ws=base_ws,
                    world=world,
                    telemetry_interval_s=args.telemetry_interval,
                    speed_scale=args.speed_scale,
                    override_dow=args.sim_dow,
                    override_hour=args.sim_hour,
                )
                tasks.append(asyncio.create_task(agent.run(client, stop_event)))

        # Spawn commuter demand manager
        commuters = CommuterManager(
            routes=routes,
            demand_curve=demand_curve,
            world=world,
            max_commuters_per_route=args.max_commuters_per_route,
            boarding_radius_m=args.boarding_radius,
            override_dow=args.sim_dow,
            override_hour=args.sim_hour,
        )
        tasks.append(asyncio.create_task(commuters.run(client, stop_event)))
        tasks.append(asyncio.create_task(stats_reporter(world, stop_event)))

        effective_duration = duration_override if duration_override is not None else args.duration
        if effective_duration and effective_duration > 0:
            async def _auto_stop() -> None:
                await asyncio.sleep(effective_duration)
                stop_event.set()
            tasks.append(asyncio.create_task(_auto_stop()))

        logger.info(
            "Live simulator running (%d jeepneys across %d routes). Press Ctrl+C to stop.",
            len(routes) * args.jeepneys_per_route,
            len(routes),
        )

        # If verify mode, also check that a Commuter WebSocket sees active simulated jeepneys!
        if args.mode == "verify":
            await asyncio.sleep(4.5)
            test_route = routes[0]
            ws_url = f"{base_ws}/ws/routes/{test_route.id}/commuter"
            async with websockets.connect(ws_url) as c_ws:
                snap = json.loads(await asyncio.wait_for(c_ws.recv(), timeout=6.0))
                count = len(snap.get("jeepneys", []))
                logger.info(
                    "[VERIFY] Commuter WS on route %s received %d active jeepneys!",
                    test_route.code,
                    count,
                )
                if count < 1:
                    stop_event.set()
                    raise RuntimeError("Verify failed: Commuter WS received 0 active jeepneys!")

        await stop_event.wait()
        await asyncio.gather(*tasks, return_exceptions=True)

        # Confirm routes drop cleanly once jeepneys disconnect
        logger.info(
            "Final stats -> telemetry=%d | pings_ok=%d/%d | boarded=%d | reconnects=%d",
            world.stats.telemetry_sent,
            world.stats.commuter_pings_accepted,
            world.stats.commuter_pings_sent,
            world.stats.commuters_boarded,
            world.stats.ws_reconnects,
        )
        return world


async def run_backfill_cli(args: argparse.Namespace) -> None:
    base_http = args.api_url.rstrip("/")
    limits = httpx.Limits(max_connections=60, max_keepalive_connections=30)
    async with httpx.AsyncClient(base_url=base_http, timeout=30.0, limits=limits) as client:
        routes = await fetch_sim_routes(client, args.routes)
        demand_curve = DemandCurve.load()
        days = [args.sim_dow] if args.sim_dow is not None else None
        result = await run_heatmap_backfill(
            client,
            routes=routes,
            demand_curve=demand_curve,
            peak_commuters_per_route_hour=args.max_commuters_per_route,
            days=days,
        )
        logger.info("Heatmap backfill finished: %s", result)


async def main() -> None:
    args = parse_args()
    if args.mode == "backfill":
        await run_backfill_cli(args)
    elif args.mode == "verify":
        world = await run_live(args, duration_override=12.0)
        assert world.stats.telemetry_sent >= 5, "Expected >= 5 telemetry packets"
        assert world.stats.commuter_pings_accepted >= 5, "Expected >= 5 accepted commuter pings"
        print("\nALL PHASE 3 SIMULATOR CHECKS PASSED!")
    else:
        await run_live(args)


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        sys.exit(0)
