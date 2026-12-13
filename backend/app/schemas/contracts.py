"""Frozen REST and WebSocket payload contracts shared across Web, Mobile, and Simulator."""

from datetime import datetime, timezone
from typing import Literal, Optional
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

from app.core.config import get_settings


def _validate_city_lat(value: float) -> float:
    settings = get_settings()
    if not (settings.CITY_MIN_LAT <= value <= settings.CITY_MAX_LAT):
        raise ValueError(
            f"Latitude {value} is outside service area "
            f"[{settings.CITY_MIN_LAT}, {settings.CITY_MAX_LAT}]."
        )
    return value


def _validate_city_lng(value: float) -> float:
    settings = get_settings()
    if not (settings.CITY_MIN_LNG <= value <= settings.CITY_MAX_LNG):
        raise ValueError(
            f"Longitude {value} is outside service area "
            f"[{settings.CITY_MIN_LNG}, {settings.CITY_MAX_LNG}]."
        )
    return value


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

class GeoJSONLineString(BaseModel):
    type: Literal["LineString"] = "LineString"
    coordinates: list[list[float]]  # GeoJSON order: [[lng, lat], ...]


class RouteSummary(BaseModel):
    id: int
    code: str
    name: str
    color_hex: str
    active_jeepneys: int = 0
    length_km: Optional[float] = None
    geometry: GeoJSONLineString


class RouteListResponse(BaseModel):
    routes: list[RouteSummary]


# ---------------------------------------------------------------------------
# Driver Auth & Profile
# ---------------------------------------------------------------------------

class DriverRegisterRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=64, pattern=r"^[a-zA-Z0-9_.-]+$")
    password: str = Field(..., min_length=6, max_length=72)
    plate_number: str = Field(..., min_length=3, max_length=20)
    jeepney_capacity: int = Field(default=18, ge=4, le=40)
    assigned_route_id: int = Field(..., ge=1)
    is_simulated: bool = False


class DriverLoginRequest(BaseModel):
    username: str
    password: str


class DriverProfile(BaseModel):
    id: UUID
    username: str
    plate_number: str
    jeepney_capacity: int
    assigned_route_id: Optional[int]
    is_verified: bool
    is_simulated: bool


class TokenResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    driver: DriverProfile


# ---------------------------------------------------------------------------
# Commuter Presence (Anonymous, Zero-Login)
# ---------------------------------------------------------------------------

class CommuterPingRequest(BaseModel):
    session_id: UUID
    route_id: int = Field(..., ge=1)
    lat: float
    lng: float
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    @field_validator("lat")
    @classmethod
    def check_lat(cls, v: float) -> float:
        return _validate_city_lat(v)

    @field_validator("lng")
    @classmethod
    def check_lng(cls, v: float) -> float:
        return _validate_city_lng(v)


class CommuterPingResponse(BaseModel):
    accepted: bool = True
    filtered_reason: Optional[str] = None
    h3_cell: Optional[str] = None
    recorded_at: datetime


# ---------------------------------------------------------------------------
# Real-Time WebSocket Contracts
# ---------------------------------------------------------------------------

class DriverTelemetryPayload(BaseModel):
    """Sent by Driver app or Simulator every 3-5s over WebSocket."""
    lat: float
    lng: float
    heading: float = Field(default=0.0, ge=0.0, lt=360.0)
    speed_kph: float = Field(default=0.0, ge=0.0, le=120.0)
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    @field_validator("lat")
    @classmethod
    def check_lat(cls, v: float) -> float:
        return _validate_city_lat(v)

    @field_validator("lng")
    @classmethod
    def check_lng(cls, v: float) -> float:
        return _validate_city_lng(v)


class ActiveJeepney(BaseModel):
    driver_id: str
    plate_number: str
    route_id: int
    lat: float
    lng: float
    heading: float
    speed_kph: float
    updated_at: datetime


class JeepneysSnapshotMessage(BaseModel):
    """Pushed by Server to subscribed Commuters every 2-3s."""
    type: Literal["jeepneys_snapshot"] = "jeepneys_snapshot"
    route_id: int
    server_time: datetime
    jeepneys: list[ActiveJeepney]


class WaitingCluster(BaseModel):
    """Anonymized H3 centroid cluster pushed to active Drivers."""
    h3_cell: str
    lat: float
    lng: float
    count: int


class WaitingClustersMessage(BaseModel):
    type: Literal["waiting_clusters"] = "waiting_clusters"
    route_id: int
    server_time: datetime
    total_waiting: int
    clusters: list[WaitingCluster]


# ---------------------------------------------------------------------------
# Historical Demand Heatmap Analytics
# ---------------------------------------------------------------------------

class HeatmapCell(BaseModel):
    h3_cell: str
    lat: float
    lng: float
    unique_commuters: int
    intensity: float = Field(..., ge=0.0, le=1.0)


class HeatmapResponse(BaseModel):
    route_id: int
    day_of_week: int = Field(..., ge=0, le=6)
    hour_of_day: int = Field(..., ge=0, le=23)
    is_simulated: bool
    cells: list[HeatmapCell]
