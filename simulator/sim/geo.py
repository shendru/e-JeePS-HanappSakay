"""Geospatial math, polyline traversal, bearing calculation, and bounded GPS jitter."""

from dataclasses import dataclass
import math
import random
from typing import Sequence

EARTH_RADIUS_M = 6_371_000.0

# Stay safely inside backend Iligan City bounding box [8.15..8.32, 124.18..124.33]
SAFE_MIN_LAT = 8.151
SAFE_MAX_LAT = 8.319
SAFE_MIN_LNG = 124.181
SAFE_MAX_LNG = 124.329


def haversine_meters(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)
    a = (
        math.sin(d_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2.0) ** 2
    )
    return 2.0 * EARTH_RADIUS_M * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def compute_bearing(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Return compass heading in [0.0, 360.0) degrees."""
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_lambda = math.radians(lng2 - lng1)

    y = math.sin(d_lambda) * math.cos(phi2)
    x = math.cos(phi1) * math.sin(phi2) - math.sin(phi1) * math.cos(phi2) * math.cos(d_lambda)
    if abs(x) < 1e-12 and abs(y) < 1e-12:
        return 0.0
    bearing = (math.degrees(math.atan2(y, x)) + 360.0) % 360.0
    # Avoid floating-point edge case where bearing == 360.0 (contract requires < 360.0)
    return 0.0 if bearing >= 359.999 else bearing


def clamp_to_city(lat: float, lng: float) -> tuple[float, float]:
    return (
        max(SAFE_MIN_LAT, min(SAFE_MAX_LAT, lat)),
        max(SAFE_MIN_LNG, min(SAFE_MAX_LNG, lng)),
    )


def add_gps_jitter(lat: float, lng: float, sigma_meters: float = 4.0) -> tuple[float, float]:
    """Add realistic Gaussian GPS noise (meters) clamped to the service area."""
    if sigma_meters <= 0:
        return clamp_to_city(lat, lng)
    d_north = random.gauss(0.0, sigma_meters)
    d_east = random.gauss(0.0, sigma_meters)

    d_lat = d_north / 111_320.0
    cos_lat = max(0.2, math.cos(math.radians(lat)))
    d_lng = d_east / (111_320.0 * cos_lat)
    return clamp_to_city(lat + d_lat, lng + d_lng)


@dataclass
class RoutePolyline:
    """Arc-length parameterized GeoJSON LineString for smooth vehicle traversal."""

    points: list[tuple[float, float]]  # [(lat, lng), ...]
    cum_distances: list[float]  # cumulative meters from start
    total_length_m: float
    is_loop: bool

    @classmethod
    def from_geojson_coords(cls, coords: Sequence[Sequence[float]]) -> "RoutePolyline":
        # GeoJSON coordinates are [lng, lat]
        pts: list[tuple[float, float]] = []
        for coord in coords:
            if len(coord) < 2:
                continue
            lng, lat = float(coord[0]), float(coord[1])
            if not pts or (abs(pts[-1][0] - lat) > 1e-7 or abs(pts[-1][1] - lng) > 1e-7):
                pts.append((lat, lng))

        if len(pts) < 2:
            raise ValueError("Route geometry must contain at least 2 distinct points.")

        cum = [0.0]
        for i in range(1, len(pts)):
            seg = haversine_meters(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1])
            cum.append(cum[-1] + seg)

        # Treat as closed loop if endpoints are within 120m of each other
        endpoint_gap = haversine_meters(pts[0][0], pts[0][1], pts[-1][0], pts[-1][1])
        is_loop = endpoint_gap <= 120.0

        return cls(
            points=pts,
            cum_distances=cum,
            total_length_m=max(cum[-1], 1.0),
            is_loop=is_loop,
        )

    def interpolate(self, distance_m: float, direction: int = 1) -> tuple[float, float, float]:
        """Return (lat, lng, heading) at distance_m along the route.

        direction: +1 for forward traversal, -1 for return trip on non-loop routes.
        """
        clamped = max(0.0, min(self.total_length_m, distance_m))

        # Binary search for segment
        lo, hi = 0, len(self.cum_distances) - 1
        while lo + 1 < hi:
            mid = (lo + hi) // 2
            if self.cum_distances[mid] <= clamped:
                lo = mid
            else:
                hi = mid

        seg_start = self.cum_distances[lo]
        seg_end = self.cum_distances[hi]
        seg_len = max(seg_end - seg_start, 1e-6)
        t = max(0.0, min(1.0, (clamped - seg_start) / seg_len))

        lat1, lng1 = self.points[lo]
        lat2, lng2 = self.points[hi]

        lat = lat1 + (lat2 - lat1) * t
        lng = lng1 + (lng2 - lng1) * t

        if direction >= 0:
            heading = compute_bearing(lat1, lng1, lat2, lng2)
        else:
            heading = compute_bearing(lat2, lng2, lat1, lng1)

        return lat, lng, heading

    def sample_points(self, count: int) -> list[tuple[float, float]]:
        """Sample evenly spaced points along the polyline (fallback hotspots)."""
        if count <= 1:
            lat, lng, _ = self.interpolate(self.total_length_m * 0.5)
            return [(lat, lng)]
        results: list[tuple[float, float]] = []
        for i in range(count):
            frac = (i + 0.5) / count
            lat, lng, _ = self.interpolate(self.total_length_m * frac)
            results.append((lat, lng))
        return results
