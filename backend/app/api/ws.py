"""Real-time WebSocket endpoints for Commuters (jeepney visibility) and Drivers (telemetry + waiting clusters)."""

import asyncio
from datetime import datetime, timezone
import json
from typing import Optional

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect, status
from pydantic import ValidationError

from app.api.deps import authenticate_driver_token
from app.core.config import get_settings
from app.core.database import get_db_pool
from app.schemas.contracts import (
    DriverTelemetryPayload,
    JeepneysSnapshotMessage,
    WaitingClustersMessage,
)
from app.services.geo_utils import to_utc
from app.services.hot_path import (
    get_active_jeepneys,
    get_waiting_clusters,
    remove_jeepney,
    upsert_jeepney_position,
)

router = APIRouter(tags=["websocket"])


async def _route_exists(route_id: int) -> bool:
    pool = get_db_pool()
    return bool(
        await pool.fetchval(
            "SELECT 1 FROM routes WHERE id = $1 AND is_active = TRUE;",
            route_id,
        )
    )


@router.websocket("/ws/routes/{route_id}/commuter")
async def commuter_route_ws(websocket: WebSocket, route_id: int) -> None:
    """Zero-login WebSocket pushing throttled snapshots of live jeepneys on a route."""
    if not await _route_exists(route_id):
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Route not found")
        return

    await websocket.accept()
    settings = get_settings()

    async def push_loop() -> None:
        while True:
            jeepneys = await get_active_jeepneys(route_id)
            snapshot = JeepneysSnapshotMessage(
                route_id=route_id,
                server_time=datetime.now(timezone.utc),
                jeepneys=jeepneys,
            )
            await websocket.send_text(snapshot.model_dump_json())
            await asyncio.sleep(settings.WS_COMMUTER_PUSH_SECONDS)

    push_task = asyncio.create_task(push_loop())
    try:
        # Keep listening for disconnect / optional client keepalive pings
        while True:
            msg = await websocket.receive_text()
            if msg.strip().lower() == "ping":
                await websocket.send_text(json.dumps({"type": "pong"}))
    except WebSocketDisconnect:
        pass
    finally:
        push_task.cancel()
        try:
            await push_task
        except (asyncio.CancelledError, Exception):
            pass


@router.websocket("/ws/routes/{route_id}/driver")
async def driver_route_ws(
    websocket: WebSocket,
    route_id: int,
    token: Optional[str] = Query(default=None),
) -> None:
    """Authenticated Driver WebSocket: receives GPS telemetry, pushes anonymized waiting clusters."""
    # Support token via ?token=<jwt> (browser WebSocket API) or Authorization header (mobile/Python)
    raw_token = token
    if not raw_token:
        auth_header = websocket.headers.get("authorization", "")
        if auth_header.lower().startswith("bearer "):
            raw_token = auth_header[7:].strip()

    if not raw_token:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Missing token")
        return

    driver = await authenticate_driver_token(raw_token)
    if driver is None:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Invalid token")
        return

    if not await _route_exists(route_id):
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Route not found")
        return

    await websocket.accept()
    settings = get_settings()
    driver_id_str = str(driver.id)

    async def cluster_push_loop() -> None:
        while True:
            total_waiting, clusters = await get_waiting_clusters(route_id)
            msg = WaitingClustersMessage(
                route_id=route_id,
                server_time=datetime.now(timezone.utc),
                total_waiting=total_waiting,
                clusters=clusters,
            )
            await websocket.send_text(msg.model_dump_json())
            await asyncio.sleep(settings.WS_DRIVER_CLUSTER_PUSH_SECONDS)

    push_task = asyncio.create_task(cluster_push_loop())

    try:
        while True:
            raw_text = await websocket.receive_text()
            if raw_text.strip().lower() == "ping":
                await websocket.send_text(json.dumps({"type": "pong"}))
                continue

            try:
                telemetry = DriverTelemetryPayload.model_validate_json(raw_text)
            except ValidationError as exc:
                await websocket.send_text(
                    json.dumps({"type": "error", "detail": exc.errors(include_url=False)})
                )
                continue

            updated_at = (
                to_utc(telemetry.timestamp)
                if settings.is_simulation_mode
                else datetime.now(timezone.utc)
            )

            await upsert_jeepney_position(
                driver_id=driver_id_str,
                plate_number=driver.plate_number,
                route_id=route_id,
                lat=telemetry.lat,
                lng=telemetry.lng,
                heading=telemetry.heading,
                speed_kph=telemetry.speed_kph,
                updated_at=updated_at,
            )
    except WebSocketDisconnect:
        pass
    finally:
        push_task.cancel()
        try:
            await push_task
        except (asyncio.CancelledError, Exception):
            pass
        # Clean disconnect removes the jeepney immediately; abrupt drops expire via 60s TTL
        await remove_jeepney(driver_id_str, route_id)
