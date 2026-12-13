"""Driver historical demand heatmap analytics backed by H3 hourly rollups."""

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.api.deps import get_current_driver
from app.core.config import get_settings
from app.core.database import get_db_pool
from app.schemas.contracts import DriverProfile, HeatmapCell, HeatmapResponse
from app.services.cold_path_worker import flush_stream_batch_once
from app.services.geo_utils import h3_to_latlng

router = APIRouter(prefix="/api/v1/analytics", tags=["analytics"])


@router.get("/heatmap", response_model=HeatmapResponse)
async def get_route_heatmap(
    route_id: int = Query(..., ge=1),
    day_of_week: int = Query(..., ge=0, le=6, description="0=Sunday .. 6=Saturday"),
    hour_of_day: int = Query(..., ge=0, le=23, description="0..23 in Asia/Manila time"),
    include_simulated: Optional[bool] = Query(
        default=None,
        description="Only honored when APP_ENV=simulation; ignored in production.",
    ),
    _driver: DriverProfile = Depends(get_current_driver),
) -> HeatmapResponse:
    settings = get_settings()
    pool = get_db_pool()

    # Production strictly queries real data; simulation defaults to simulated rollups
    if settings.is_simulation_mode:
        use_simulated = True if include_simulated is None else bool(include_simulated)
    else:
        use_simulated = False

    rows = await pool.fetch(
        """
        SELECT h3_cell, unique_commuters
        FROM heatmap_hourly_rollups
        WHERE route_id = $1
          AND day_of_week = $2
          AND hour_of_day = $3
          AND is_simulated = $4
          AND unique_commuters > 0
        ORDER BY unique_commuters DESC;
        """,
        route_id,
        day_of_week,
        hour_of_day,
        use_simulated,
    )

    max_count = max((row["unique_commuters"] for row in rows), default=0)
    cells: list[HeatmapCell] = []
    for row in rows:
        lat, lng = h3_to_latlng(row["h3_cell"])
        count = int(row["unique_commuters"])
        intensity = round(count / max_count, 3) if max_count > 0 else 0.0
        cells.append(
            HeatmapCell(
                h3_cell=row["h3_cell"],
                lat=round(lat, 6),
                lng=round(lng, 6),
                unique_commuters=count,
                intensity=intensity,
            )
        )

    return HeatmapResponse(
        route_id=route_id,
        day_of_week=day_of_week,
        hour_of_day=hour_of_day,
        is_simulated=use_simulated,
        cells=cells,
    )


@router.post("/flush", tags=["simulation"])
async def force_flush_cold_path(
    _driver: DriverProfile = Depends(get_current_driver),
) -> dict:
    """Simulation-only helper to flush queued commuter pings to Postgres immediately."""
    settings = get_settings()
    if not settings.is_simulation_mode:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Manual flush is disabled outside simulation mode.",
        )
    inserted = await flush_stream_batch_once(consumer_name="manual-flush")
    return {"flushed_pings": inserted}
