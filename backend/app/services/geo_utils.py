"""Geospatial math, H3 indexing (v3/v4 safe), and timezone helpers."""

from datetime import datetime, timedelta, timezone
import math
from typing import Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import h3

from app.core.config import get_settings


def get_local_tz():
    """Return configured ZoneInfo, falling back to UTC+8 on Windows without tzdata."""
    settings = get_settings()
    try:
        return ZoneInfo(settings.APP_TIMEZONE)
    except ZoneInfoNotFoundError:
        return timezone(timedelta(hours=8))


def to_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def extract_local_dow_hour(dt: datetime) -> tuple[int, int]:
    """Return (day_of_week [0=Sun..6=Sat], hour_of_day [0..23]) matching Postgres EXTRACT(DOW)."""
    local_dt = to_utc(dt).astimezone(get_local_tz())
    # Python weekday(): Mon=0..Sun=6 -> Postgres EXTRACT(DOW): Sun=0, Mon=1..Sat=6
    pg_dow = (local_dt.weekday() + 1) % 7
    return pg_dow, local_dt.hour


def haversine_meters(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    earth_radius_m = 6_371_000.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)

    a = (
        math.sin(d_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2.0) ** 2
    )
    return 2.0 * earth_radius_m * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def compute_speed_kph(
    lat1: float,
    lng1: float,
    ts1: datetime,
    lat2: float,
    lng2: float,
    ts2: datetime,
) -> Optional[float]:
    dt_seconds = (to_utc(ts2) - to_utc(ts1)).total_seconds()
    if dt_seconds <= 0.5:
        return None
    distance_m = haversine_meters(lat1, lng1, lat2, lng2)
    return (distance_m / dt_seconds) * 3.6


def latlng_to_h3(lat: float, lng: float, resolution: int) -> str:
    """Support both h3-py v4 (latlng_to_cell) and v3 (geo_to_h3)."""
    if hasattr(h3, "latlng_to_cell"):
        return str(h3.latlng_to_cell(lat, lng, resolution))
    return str(h3.geo_to_h3(lat, lng, resolution))


def h3_to_latlng(cell: str) -> tuple[float, float]:
    """Return (lat, lng) centroid for an H3 cell (supports both h3-py v4 and v3)."""
    if hasattr(h3, "cell_to_latlng"):
        lat, lng = h3.cell_to_latlng(cell)
    else:
        lat, lng = h3.h3_to_geo(cell)
    return float(lat), float(lng)
