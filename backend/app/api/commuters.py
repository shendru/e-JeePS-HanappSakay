"""Anonymous zero-login commuter GPS ping ingestion endpoint."""

from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, status

from app.core.config import get_settings
from app.core.database import get_db_pool
from app.schemas.contracts import CommuterPingRequest, CommuterPingResponse
from app.services.geo_utils import to_utc
from app.services.hot_path import ingest_commuter_ping

router = APIRouter(prefix="/api/v1/commuters", tags=["commuters"])


@router.post("/ping", response_model=CommuterPingResponse)
async def post_commuter_ping(payload: CommuterPingRequest) -> CommuterPingResponse:
    settings = get_settings()
    pool = get_db_pool()

    # Validate route exists
    route_exists = await pool.fetchval(
        "SELECT 1 FROM routes WHERE id = $1 AND is_active = TRUE;",
        payload.route_id,
    )
    if not route_exists:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Route ID {payload.route_id} does not exist.",
        )

    # Simulation hook: honor client timestamp in simulation mode; enforce server NOW() in production
    if settings.is_simulation_mode:
        recorded_at = to_utc(payload.timestamp)
        is_simulated = True
    else:
        recorded_at = datetime.now(timezone.utc)
        is_simulated = False

    accepted, filtered_reason, h3_cell = await ingest_commuter_ping(
        session_id=str(payload.session_id),
        route_id=payload.route_id,
        lat=payload.lat,
        lng=payload.lng,
        recorded_at=recorded_at,
        is_simulated=is_simulated,
    )

    return CommuterPingResponse(
        accepted=accepted,
        filtered_reason=filtered_reason,
        h3_cell=h3_cell,
        recorded_at=recorded_at,
    )
