"""Async Jeepney (WebSocket) and Commuter (REST ping + boarding lifecycle) simulator agents."""

import asyncio
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
import json
import logging
import random
from typing import Optional
from uuid import uuid4

import httpx
import websockets

from sim.config_loader import DemandCurve, Hotspot, SimRoute
from sim.geo import add_gps_jitter, haversine_meters

logger = logging.getLogger("ejeeps.sim.agents")

MANILA_TZ = timezone(timedelta(hours=8))


def current_sim_datetime(
    override_dow: Optional[int] = None,
    override_hour: Optional[int] = None,
) -> datetime:
    """Return current Manila datetime, optionally pinned to a specific weekday/hour for demos."""
    now = datetime.now(MANILA_TZ)
    if override_dow is None and override_hour is None:
        return now

    # Find date in current week matching override_dow (0=Sun..6=Sat)
    if override_dow is not None:
        current_pg_dow = (now.weekday() + 1) % 7
        delta_days = override_dow - current_pg_dow
        now = now + timedelta(days=delta_days)

    if override_hour is not None:
        now = now.replace(hour=override_hour % 24)

    return now


@dataclass
class LiveJeepneyPosition:
    driver_key: str
    route_id: int
    lat: float
    lng: float
    speed_kph: float


@dataclass
class SimStats:
    telemetry_sent: int = 0
    commuter_pings_sent: int = 0
    commuter_pings_accepted: int = 0
    commuters_spawned: int = 0
    commuters_boarded: int = 0
    ws_reconnects: int = 0
    active_jeepneys: int = 0
    active_commuters: int = 0


class SharedWorldState:
    """In-memory bridge inside the simulator so commuters know when a jeepney passes within ~25m."""

    def __init__(self) -> None:
        self.jeepneys_by_route: dict[int, dict[str, LiveJeepneyPosition]] = {}
        self.stats = SimStats()

    def update_jeepney(self, pos: LiveJeepneyPosition) -> None:
        bucket = self.jeepneys_by_route.setdefault(pos.route_id, {})
        bucket[pos.driver_key] = pos
        self.stats.active_jeepneys = sum(len(b) for b in self.jeepneys_by_route.values())

    def remove_jeepney(self, route_id: int, driver_key: str) -> None:
        bucket = self.jeepneys_by_route.get(route_id)
        if bucket and driver_key in bucket:
            del bucket[driver_key]
        self.stats.active_jeepneys = sum(len(b) for b in self.jeepneys_by_route.values())

    def has_nearby_jeepney(self, route_id: int, lat: float, lng: float, radius_m: float = 25.0) -> bool:
        bucket = self.jeepneys_by_route.get(route_id)
        if not bucket:
            return False
        for pos in bucket.values():
            if haversine_meters(lat, lng, pos.lat, pos.lng) <= radius_m:
                return True
        return False


async def authenticate_sim_driver(
    client: httpx.AsyncClient,
    *,
    username: str,
    password: str,
    plate_number: str,
    route_id: int,
    capacity: int = 18,
) -> str:
    """Register a simulated driver account, or log in if it already exists."""
    reg_payload = {
        "username": username,
        "password": password,
        "plate_number": plate_number,
        "jeepney_capacity": capacity,
        "assigned_route_id": route_id,
        "is_simulated": True,
    }
    resp = await client.post("/api/v1/auth/register", json=reg_payload)
    if resp.status_code == 201:
        return str(resp.json()["access_token"])

    if resp.status_code == 409:
        login_resp = await client.post(
            "/api/v1/auth/login",
            json={"username": username, "password": password},
        )
        login_resp.raise_for_status()
        return str(login_resp.json()["access_token"])

    resp.raise_for_status()
    raise RuntimeError(f"Unexpected auth status {resp.status_code}: {resp.text}")


class JeepneyAgent:
    """Simulates a single jeepney driving along a route LineString and streaming WebSocket telemetry."""

    def __init__(
        self,
        *,
        route: SimRoute,
        index: int,
        total_on_route: int,
        base_http: str,
        base_ws: str,
        world: SharedWorldState,
        telemetry_interval_s: float = 3.0,
        speed_scale: float = 1.0,
        override_dow: Optional[int] = None,
        override_hour: Optional[int] = None,
    ) -> None:
        self.route = route
        self.index = index
        self.base_http = base_http.rstrip("/")
        self.base_ws = base_ws.rstrip("/")
        self.world = world
        self.telemetry_interval_s = telemetry_interval_s
        self.speed_scale = max(0.25, speed_scale)
        self.override_dow = override_dow
        self.override_hour = override_hour

        code_slug = route.code.lower().replace(" ", "_")
        self.username = f"sim_jeep_{code_slug}_{index:02d}"
        self.plate_number = f"SIM-{route.code.upper()}-{index:02d}"
        self.password = "simpass123"
        self.driver_key = self.plate_number

        # Evenly space fleet along the route at startup
        spacing = route.polyline.total_length_m / max(1, total_on_route)
        self.distance_m = (index - 1) * spacing + random.uniform(0.0, spacing * 0.25)
        self.distance_m %= route.polyline.total_length_m
        self.direction = 1 if (route.polyline.is_loop or index % 2 == 1) else -1

        self.cruise_speed_kph = random.uniform(18.0, 32.0)
        self.stop_remaining_s = 0.0
        self.latest_waiting_count = 0

    def _advance(self, dt_s: float) -> tuple[float, float, float, float]:
        """Advance vehicle along polyline with realistic speed variation and brief loading stops."""
        if self.stop_remaining_s > 0.0:
            self.stop_remaining_s = max(0.0, self.stop_remaining_s - dt_s)
            speed_kph = random.uniform(0.0, 1.5)
        else:
            # ~10% chance per tick to pause briefly for traffic or passenger loading (4-12s)
            if random.random() < 0.10:
                self.stop_remaining_s = random.uniform(4.0, 12.0)
                speed_kph = 0.0
            else:
                # Smoothly drift cruising speed between 15 and 35 km/h
                self.cruise_speed_kph = max(
                    15.0,
                    min(35.0, self.cruise_speed_kph + random.uniform(-3.0, 3.0)),
                )
                speed_kph = self.cruise_speed_kph

        step_m = (speed_kph / 3.6) * dt_s * self.speed_scale
        self.distance_m += step_m * self.direction

        total_len = self.route.polyline.total_length_m
        if self.route.polyline.is_loop:
            self.distance_m %= total_len
        else:
            if self.distance_m >= total_len:
                self.distance_m = total_len - (self.distance_m - total_len)
                self.direction = -1
            elif self.distance_m <= 0.0:
                self.distance_m = abs(self.distance_m)
                self.direction = 1

        raw_lat, raw_lng, heading = self.route.polyline.interpolate(self.distance_m, self.direction)
        jitter_lat, jitter_lng = add_gps_jitter(raw_lat, raw_lng, sigma_meters=3.5)
        return jitter_lat, jitter_lng, heading, speed_kph

    async def run(self, client: httpx.AsyncClient, stop_event: asyncio.Event) -> None:
        # Stagger startup slightly so all drivers don't hammer /register on the same millisecond
        await asyncio.sleep(random.uniform(0.05, 1.2))

        token = await authenticate_sim_driver(
            client,
            username=self.username,
            password=self.password,
            plate_number=self.plate_number,
            route_id=self.route.id,
        )

        ws_url = f"{self.base_ws}/ws/routes/{self.route.id}/driver?token={token}"

        while not stop_event.is_set():
            try:
                async with websockets.connect(ws_url, ping_interval=20, ping_timeout=20) as ws:
                    async def reader() -> None:
                        async for raw_msg in ws:
                            try:
                                data = json.loads(raw_msg)
                                if data.get("type") == "waiting_clusters":
                                    self.latest_waiting_count = int(data.get("total_waiting", 0))
                            except (ValueError, TypeError):
                                pass

                    reader_task = asyncio.create_task(reader())
                    try:
                        while not stop_event.is_set():
                            lat, lng, heading, speed_kph = self._advance(self.telemetry_interval_s)
                            sim_ts = current_sim_datetime(self.override_dow, self.override_hour)

                            payload = {
                                "lat": round(lat, 6),
                                "lng": round(lng, 6),
                                "heading": round(heading, 1),
                                "speed_kph": round(speed_kph, 1),
                                "timestamp": sim_ts.isoformat(),
                            }
                            await ws.send(json.dumps(payload))
                            self.world.stats.telemetry_sent += 1
                            self.world.update_jeepney(
                                LiveJeepneyPosition(
                                    driver_key=self.driver_key,
                                    route_id=self.route.id,
                                    lat=lat,
                                    lng=lng,
                                    speed_kph=speed_kph,
                                )
                            )

                            try:
                                await asyncio.wait_for(
                                    stop_event.wait(),
                                    timeout=self.telemetry_interval_s,
                                )
                            except asyncio.TimeoutError:
                                pass
                    finally:
                        reader_task.cancel()
                        try:
                            await reader_task
                        except (asyncio.CancelledError, Exception):
                            pass

            except asyncio.CancelledError:
                break
            except Exception as exc:
                if stop_event.is_set():
                    break
                self.world.stats.ws_reconnects += 1
                logger.warning("[%s] WebSocket error (%s); reconnecting in 3s...", self.plate_number, exc)
                try:
                    await asyncio.wait_for(stop_event.wait(), timeout=3.0)
                except asyncio.TimeoutError:
                    pass
            finally:
                self.world.remove_jeepney(self.route.id, self.driver_key)


@dataclass
class WaitingCommuter:
    session_id: str
    route_id: int
    lat: float
    lng: float
    spawned_at: float
    max_wait_s: float
    last_ping_at: float = 0.0
    ping_interval_s: float = field(default_factory=lambda: random.uniform(6.0, 9.0))


class CommuterManager:
    """Spawns hotspot-weighted waiting commuters, streams REST pings, and models 25m boarding despawn."""

    def __init__(
        self,
        *,
        routes: list[SimRoute],
        demand_curve: DemandCurve,
        world: SharedWorldState,
        max_commuters_per_route: int = 18,
        boarding_radius_m: float = 25.0,
        override_dow: Optional[int] = None,
        override_hour: Optional[int] = None,
    ) -> None:
        self.routes = routes
        self.demand_curve = demand_curve
        self.world = world
        self.max_commuters_per_route = max_commuters_per_route
        self.boarding_radius_m = boarding_radius_m
        self.override_dow = override_dow
        self.override_hour = override_hour
        self.commuters: dict[str, WaitingCommuter] = {}
        self._sem = asyncio.Semaphore(25)

    def _spawn_for_route(self, route: SimRoute, now_mono: float) -> WaitingCommuter:
        weights = [h.weight for h in route.hotspots]
        hotspot: Hotspot = random.choices(route.hotspots, weights=weights, k=1)[0]
        # Place commuter within hotspot waiting radius
        lat, lng = add_gps_jitter(hotspot.lat, hotspot.lng, sigma_meters=hotspot.radius_m * 0.45)
        commuter = WaitingCommuter(
            session_id=str(uuid4()),
            route_id=route.id,
            lat=lat,
            lng=lng,
            spawned_at=now_mono,
            max_wait_s=random.uniform(180.0, 600.0),
        )
        self.commuters[commuter.session_id] = commuter
        self.world.stats.commuters_spawned += 1
        return commuter

    async def _send_ping(
        self,
        client: httpx.AsyncClient,
        commuter: WaitingCommuter,
        sim_ts: datetime,
    ) -> None:
        # Subtle GPS drift while standing at the stop (well below 10 kph walking filter)
        lat, lng = add_gps_jitter(commuter.lat, commuter.lng, sigma_meters=2.0)
        commuter.lat, commuter.lng = lat, lng

        payload = {
            "session_id": commuter.session_id,
            "route_id": commuter.route_id,
            "lat": round(lat, 6),
            "lng": round(lng, 6),
            "timestamp": sim_ts.isoformat(),
        }
        async with self._sem:
            try:
                resp = await client.post("/api/v1/commuters/ping", json=payload)
                self.world.stats.commuter_pings_sent += 1
                if resp.status_code == 200 and resp.json().get("accepted"):
                    self.world.stats.commuter_pings_accepted += 1
            except Exception as exc:
                logger.debug("Commuter ping failed: %s", exc)

    async def run(self, client: httpx.AsyncClient, stop_event: asyncio.Event) -> None:
        loop = asyncio.get_running_loop()

        while not stop_event.is_set():
            now_mono = loop.time()
            sim_dt = current_sim_datetime(self.override_dow, self.override_hour)
            pg_dow = (sim_dt.weekday() + 1) % 7
            demand_mult = self.demand_curve.multiplier(pg_dow, sim_dt.hour)

            # 1. Boarding lifecycle + timeout cleanup
            to_remove: list[str] = []
            for sid, c in self.commuters.items():
                if self.world.has_nearby_jeepney(c.route_id, c.lat, c.lng, self.boarding_radius_m):
                    to_remove.append(sid)
                    self.world.stats.commuters_boarded += 1
                elif (now_mono - c.spawned_at) >= c.max_wait_s:
                    to_remove.append(sid)

            for sid in to_remove:
                self.commuters.pop(sid, None)

            # 2. Replenish waiting commuters per route according to current demand multiplier
            for route in self.routes:
                target = max(1, int(round(self.max_commuters_per_route * demand_mult)))
                current_count = sum(1 for c in self.commuters.values() if c.route_id == route.id)
                deficit = target - current_count
                if deficit > 0:
                    # Spawn gradually (up to 3 per second per route)
                    for _ in range(min(deficit, 3)):
                        self._spawn_for_route(route, now_mono)

            self.world.stats.active_commuters = len(self.commuters)

            # 3. Fire due commuter pings concurrently
            due_tasks = []
            for c in list(self.commuters.values()):
                if (now_mono - c.last_ping_at) >= c.ping_interval_s:
                    c.last_ping_at = now_mono
                    due_tasks.append(self._send_ping(client, c, sim_dt))

            if due_tasks:
                await asyncio.gather(*due_tasks, return_exceptions=True)

            try:
                await asyncio.wait_for(stop_event.wait(), timeout=1.0)
            except asyncio.TimeoutError:
                pass
