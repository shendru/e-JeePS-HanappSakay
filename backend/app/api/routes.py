"""Public routes endpoint returning PostGIS geometries + live active jeepney counts."""

import json

from fastapi import APIRouter, HTTPException

from app.core.database import get_db_pool
from app.core.redis_client import get_redis
from app.schemas.contracts import GeoJSONLineString, RouteListResponse, RouteSummary

router = APIRouter(prefix="/api/v1/routes", tags=["routes"])


@router.get("", response_model=RouteListResponse)
async def list_routes() -> RouteListResponse:
    pool = get_db_pool()
    redis = get_redis()

    rows = await pool.fetch(
        """
        SELECT
            id,
            code,
            name,
            color_hex,
            ROUND((ST_Length(geom::geography) / 1000.0)::numeric, 2) AS length_km,
            ST_AsGeoJSON(geom) AS geojson
        FROM routes
        WHERE is_active = TRUE
        ORDER BY id;
        """
    )

    items: list[RouteSummary] = []
    for row in rows:
        route_id = row["id"]
        # Live jeepney count from Redis geospatial set (0 until Phase 2 drivers connect)
        active_count = await redis.zcard(f"route:{route_id}:jeepneys")
        geom_dict = json.loads(row["geojson"])
        items.append(
            RouteSummary(
                id=route_id,
                code=row["code"],
                name=row["name"],
                color_hex=row["color_hex"],
                active_jeepneys=int(active_count or 0),
                length_km=float(row["length_km"]) if row["length_km"] is not None else None,
                geometry=GeoJSONLineString(**geom_dict),
            )
        )

    return RouteListResponse(routes=items)


@router.get("/{route_id}", response_model=RouteSummary)
async def get_route(route_id: int) -> RouteSummary:
    pool = get_db_pool()
    redis = get_redis()

    row = await pool.fetchrow(
        """
        SELECT
            id,
            code,
            name,
            color_hex,
            ROUND((ST_Length(geom::geography) / 1000.0)::numeric, 2) AS length_km,
            ST_AsGeoJSON(geom) AS geojson
        FROM routes
        WHERE id = $1 AND is_active = TRUE;
        """,
        route_id,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Route not found.")

    active_count = await redis.zcard(f"route:{route_id}:jeepneys")
    geom_dict = json.loads(row["geojson"])
    return RouteSummary(
        id=row["id"],
        code=row["code"],
        name=row["name"],
        color_hex=row["color_hex"],
        active_jeepneys=int(active_count or 0),
        length_km=float(row["length_km"]) if row["length_km"] is not None else None,
        geometry=GeoJSONLineString(**geom_dict),
    )
