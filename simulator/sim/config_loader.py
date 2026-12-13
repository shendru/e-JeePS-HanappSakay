"""Defensive loader for simulator/config/hotspots.json and demand_curves.json."""

from dataclasses import dataclass
import json
import logging
from pathlib import Path
from typing import Any, Optional

from sim.geo import RoutePolyline, clamp_to_city, haversine_meters

logger = logging.getLogger("ejeeps.sim.config")

SIMULATOR_ROOT = Path(__file__).resolve().parents[1]
CONFIG_DIR = SIMULATOR_ROOT / "config"

# Realistic default Iligan City hourly demand curve (0..23h, peak at 7-8 AM & 5-6 PM)
DEFAULT_WEEKDAY_CURVE: dict[int, float] = {
    0: 0.05, 1: 0.03, 2: 0.03, 3: 0.05, 4: 0.12, 5: 0.35,
    6: 0.72, 7: 1.00, 8: 0.90, 9: 0.60, 10: 0.50, 11: 0.55,
    12: 0.65, 13: 0.55, 14: 0.50, 15: 0.62, 16: 0.80, 17: 1.00,
    18: 0.92, 19: 0.70, 20: 0.45, 21: 0.25, 22: 0.15, 23: 0.08,
}

DEFAULT_WEEKEND_CURVE: dict[int, float] = {
    0: 0.05, 1: 0.03, 2: 0.03, 3: 0.04, 4: 0.08, 5: 0.18,
    6: 0.35, 7: 0.52, 8: 0.68, 9: 0.75, 10: 0.80, 11: 0.78,
    12: 0.72, 13: 0.68, 14: 0.65, 15: 0.70, 16: 0.78, 17: 0.82,
    18: 0.75, 19: 0.58, 20: 0.40, 21: 0.25, 22: 0.14, 23: 0.08,
}


@dataclass
class Hotspot:
    name: str
    lat: float
    lng: float
    weight: float = 1.0
    radius_m: float = 40.0
    route_codes: tuple[str, ...] = ()


@dataclass
class SimRoute:
    id: int
    code: str
    name: str
    color_hex: str
    polyline: RoutePolyline
    hotspots: list[Hotspot]


def _extract_lat_lng(item: dict[str, Any]) -> Optional[tuple[float, float]]:
    if "lat" in item and "lng" in item:
        return float(item["lat"]), float(item["lng"])
    if "latitude" in item and "longitude" in item:
        return float(item["latitude"]), float(item["longitude"])
    if "lat" in item and "lon" in item:
        return float(item["lat"]), float(item["lon"])
    coords = item.get("coordinates") or item.get("location")
    if isinstance(coords, (list, tuple)) and len(coords) >= 2:
        a, b = float(coords[0]), float(coords[1])
        # Heuristic: Iligan latitude ~8.2, longitude ~124.2
        if abs(a) > 90:
            return b, a
        return a, b
    return None


def _parse_hotspots_json(raw: Any) -> list[Hotspot]:
    """Parse flexible hotspot JSON layouts into a normalized list of Hotspot objects."""
    parsed: list[Hotspot] = []

    def _add_entry(entry: dict[str, Any], default_route: Optional[str] = None) -> None:
        ll = _extract_lat_lng(entry)
        if ll is None:
            return
        lat, lng = clamp_to_city(ll[0], ll[1])
        name = str(entry.get("name") or entry.get("label") or entry.get("id") or "Hotspot")
        weight = float(entry.get("weight") or entry.get("intensity") or entry.get("demand_weight") or 1.0)
        radius_m = float(entry.get("radius_m") or entry.get("radius") or 40.0)

        codes: list[str] = []
        if default_route:
            codes.append(default_route.upper())
        for key in ("route_code", "route"):
            val = entry.get(key)
            if isinstance(val, str) and val.strip():
                codes.append(val.strip().upper())
        for key in ("route_codes", "routes"):
            val = entry.get(key)
            if isinstance(val, list):
                for c in val:
                    if isinstance(c, str) and c.strip():
                        codes.append(c.strip().upper())

        parsed.append(
            Hotspot(
                name=name,
                lat=lat,
                lng=lng,
                weight=max(0.1, weight),
                radius_m=max(10.0, min(150.0, radius_m)),
                route_codes=tuple(dict.fromkeys(codes)),
            )
        )

    if isinstance(raw, list):
        for item in raw:
            if isinstance(item, dict):
                _add_entry(item)
    elif isinstance(raw, dict):
        if "hotspots" in raw and isinstance(raw["hotspots"], list):
            for item in raw["hotspots"]:
                if isinstance(item, dict):
                    _add_entry(item)
        else:
            # Dict keyed by route code or hotspot name
            for key, value in raw.items():
                if isinstance(value, list):
                    for item in value:
                        if isinstance(item, dict):
                            _add_entry(item, default_route=str(key))
                elif isinstance(value, dict):
                    if _extract_lat_lng(value) is not None:
                        entry = {"name": key, **value}
                        _add_entry(entry)
                    elif "hotspots" in value and isinstance(value["hotspots"], list):
                        for item in value["hotspots"]:
                            if isinstance(item, dict):
                                _add_entry(item, default_route=str(key))

    return parsed


def _min_distance_to_polyline(lat: float, lng: float, poly: RoutePolyline) -> float:
    return min(haversine_meters(lat, lng, p_lat, p_lng) for p_lat, p_lng in poly.points)


def load_hotspots_for_routes(api_routes: list[dict[str, Any]]) -> list[SimRoute]:
    """Attach hotspots from simulator/config/hotspots.json to each route from GET /api/v1/routes."""
    hotspots_file = CONFIG_DIR / "hotspots.json"
    all_hotspots: list[Hotspot] = []

    if hotspots_file.exists():
        try:
            raw = json.loads(hotspots_file.read_text(encoding="utf-8"))
            all_hotspots = _parse_hotspots_json(raw)
            logger.info("Loaded %d hotspots from %s", len(all_hotspots), hotspots_file)
        except Exception as exc:
            logger.warning("Could not parse %s (%s); using route-sampled hotspots.", hotspots_file, exc)
    else:
        logger.info("No hotspots.json found at %s; using route-sampled hotspots.", hotspots_file)

    sim_routes: list[SimRoute] = []
    for r in api_routes:
        poly = RoutePolyline.from_geojson_coords(r["geometry"]["coordinates"])
        code = str(r["code"]).upper()

        # 1. Explicit route_code match
        matched = [h for h in all_hotspots if code in h.route_codes]

        # 2. Proximity match (within 350m of route line) for global hotspots without explicit route codes
        if not matched and all_hotspots:
            for h in all_hotspots:
                if not h.route_codes and _min_distance_to_polyline(h.lat, h.lng, poly) <= 350.0:
                    matched.append(h)

        # 3. Any hotspot within 250m of route even if tagged differently
        if not matched and all_hotspots:
            for h in all_hotspots:
                if _min_distance_to_polyline(h.lat, h.lng, poly) <= 250.0:
                    matched.append(h)

        # 4. Fallback: synthesize 6 evenly spaced stops along the route
        if not matched:
            sampled = poly.sample_points(6)
            matched = [
                Hotspot(
                    name=f"{code} Stop {idx + 1}",
                    lat=lat,
                    lng=lng,
                    weight=1.3 if idx in (1, 3, 4) else 0.9,
                    radius_m=35.0,
                    route_codes=(code,),
                )
                for idx, (lat, lng) in enumerate(sampled)
            ]

        sim_routes.append(
            SimRoute(
                id=int(r["id"]),
                code=code,
                name=str(r["name"]),
                color_hex=str(r.get("color_hex") or "#2563EB"),
                polyline=poly,
                hotspots=matched,
            )
        )

    return sim_routes


class DemandCurve:
    """Provides demand multipliers [0.0..1.0+] by (day_of_week [0=Sun..6=Sat], hour [0..23])."""

    def __init__(
        self,
        weekday: dict[int, float],
        weekend: dict[int, float],
        by_day: Optional[dict[int, dict[int, float]]] = None,
    ) -> None:
        self.weekday = weekday
        self.weekend = weekend
        self.by_day = by_day or {}

    @staticmethod
    def _coerce_hour_map(obj: Any, fallback: dict[int, float]) -> dict[int, float]:
        result = dict(fallback)
        if isinstance(obj, list) and len(obj) == 24:
            for h, val in enumerate(obj):
                try:
                    result[h] = max(0.0, float(val))
                except (TypeError, ValueError):
                    pass
        elif isinstance(obj, dict):
            for k, val in obj.items():
                try:
                    h = int(str(k).split(":")[0])
                    if 0 <= h <= 23:
                        result[h] = max(0.0, float(val))
                except (TypeError, ValueError):
                    pass
        return result

    @classmethod
    def load(cls) -> "DemandCurve":
        curves_file = CONFIG_DIR / "demand_curves.json"
        if not curves_file.exists():
            logger.info("No demand_curves.json at %s; using default Iligan rush-hour curve.", curves_file)
            return cls(DEFAULT_WEEKDAY_CURVE, DEFAULT_WEEKEND_CURVE)

        try:
            raw = json.loads(curves_file.read_text(encoding="utf-8"))
        except Exception as exc:
            logger.warning("Could not parse %s (%s); using default curve.", curves_file, exc)
            return cls(DEFAULT_WEEKDAY_CURVE, DEFAULT_WEEKEND_CURVE)

        weekday = dict(DEFAULT_WEEKDAY_CURVE)
        weekend = dict(DEFAULT_WEEKEND_CURVE)
        by_day: dict[int, dict[int, float]] = {}

        if isinstance(raw, list) and len(raw) == 24:
            weekday = cls._coerce_hour_map(raw, DEFAULT_WEEKDAY_CURVE)
            weekend = {h: round(v * 0.8, 3) for h, v in weekday.items()}
        elif isinstance(raw, dict):
            # Support nested {"curves": {...}} or {"hourly": {...}}
            container = raw.get("curves") if isinstance(raw.get("curves"), dict) else raw

            if "weekday" in container:
                weekday = cls._coerce_hour_map(container["weekday"], DEFAULT_WEEKDAY_CURVE)
            elif "weekdays" in container:
                weekday = cls._coerce_hour_map(container["weekdays"], DEFAULT_WEEKDAY_CURVE)
            elif "hourly" in container:
                weekday = cls._coerce_hour_map(container["hourly"], DEFAULT_WEEKDAY_CURVE)
            elif any(str(h) in container for h in range(24)):
                weekday = cls._coerce_hour_map(container, DEFAULT_WEEKDAY_CURVE)

            if "weekend" in container:
                weekend = cls._coerce_hour_map(container["weekend"], DEFAULT_WEEKEND_CURVE)
            elif "weekends" in container:
                weekend = cls._coerce_hour_map(container["weekends"], DEFAULT_WEEKEND_CURVE)

            # Optional day-specific curves (e.g. "0".."6" or "monday".."sunday")
            day_name_map = {
                "sunday": 0, "sun": 0,
                "monday": 1, "mon": 1,
                "tuesday": 2, "tue": 2,
                "wednesday": 3, "wed": 3,
                "thursday": 4, "thu": 4,
                "friday": 5, "fri": 5,
                "saturday": 6, "sat": 6,
            }
            for k, val in container.items():
                k_low = str(k).lower()
                if k_low in day_name_map and isinstance(val, (dict, list)):
                    dow = day_name_map[k_low]
                    fb = DEFAULT_WEEKEND_CURVE if dow in (0, 6) else weekday
                    by_day[dow] = cls._coerce_hour_map(val, fb)

        # Normalize peak to ~1.0 if values were stored on a 0-100 scale
        all_vals = list(weekday.values()) + list(weekend.values())
        peak = max(all_vals) if all_vals else 1.0
        if peak > 2.5:
            weekday = {h: round(v / peak, 3) for h, v in weekday.items()}
            weekend = {h: round(v / peak, 3) for h, v in weekend.items()}
            for dow, hmap in by_day.items():
                by_day[dow] = {h: round(v / peak, 3) for h, v in hmap.items()}

        logger.info("Loaded demand curves from %s", curves_file)
        return cls(weekday=weekday, weekend=weekend, by_day=by_day)

    def multiplier(self, day_of_week: int, hour_of_day: int) -> float:
        """day_of_week: 0=Sunday .. 6=Saturday; hour_of_day: 0..23."""
        if day_of_week in self.by_day:
            return self.by_day[day_of_week].get(hour_of_day, 0.2)
        if day_of_week in (0, 6):
            return self.weekend.get(hour_of_day, 0.2)
        return self.weekday.get(hour_of_day, 0.2)
