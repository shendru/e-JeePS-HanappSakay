import { useEffect, useRef } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { GeoJSONSource, MapLayerMouseEvent, Marker } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import type {
  ActiveJeepney,
  AppMode,
  HeatmapCell,
  RouteSummary,
  WaitingCluster,
} from "../types/transit";
import type { GeoFix } from "../services/locationService";

maplibregl.setWorkerUrl(workerUrl);

const MAPTILER_KEY = (
  import.meta.env.VITE_MAPTILER_KEY as string | undefined
)?.trim();

// Keyless CARTO Positron vector fallback (minimalist grey-white look)
const POSITRON_FALLBACK_STYLE =
  "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";

// Minimalist light-grey styles with your existing MapTiler key:
// - "streets-v2-light" -> clean grey-white with crisp street names & major landmarks
// - "dataviz-v4-light" -> ultra-clean pale grey/white background behind routes & heatmaps
const ACTIVE_MAP_STYLE: string = MAPTILER_KEY
  ? `https://api.maptiler.com/maps/streets-v2-light/style.json?key=${MAPTILER_KEY}`
  : POSITRON_FALLBACK_STYLE;

interface ShowMapProps {
  mode: AppMode;
  visibleRoutes: RouteSummary[];
  jeepneys: ActiveJeepney[];
  currentDriverPlate?: string | null;
  routeColorById: Record<number, string>;
  waitingClusters: WaitingCluster[];
  heatmapCells: HeatmapCell[];
  showHeatmap: boolean;
  currentFix: GeoFix | null;
  destination: [number, number] | null;
  shortestPathCoords: [number, number][] | null;
  onMapTap: () => void;
}

interface AnimatedJeepMarker {
  marker: Marker;
  svgPathWrapper: HTMLDivElement;
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
  startTime: number;
  durationMs: number;
  plate: string;
  speedKph: number;
  color: string;
}

/** Exact legacy front-facing jeepney SVG asset */
function createLegacyJeepneySvg(fillColor: string, size = 26): string {
  return `
    <svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24"
      fill="${fillColor}" stroke="#ffffff" stroke-width="1.3"
      stroke-linecap="round" stroke-linejoin="round">
      <path d="M4 6 2 7" />
      <path d="M10 6h4" />
      <path d="M22 7l-2-1" />
      <rect width="16" height="16" x="4" y="3" rx="2" />
      <path d="M4 11h16" />
      <path d="M8 15h.01" />
      <path d="M16 15h.01" />
      <path d="M6 19v2" />
      <path d="M18 19v2" />
    </svg>
  `;
}

/** Distinct marker markup so the driver can immediately spot their own jeepney */
function createSelfJeepneyHtml(plateLabel?: string | null): string {
  const badgeText = plateLabel?.trim() ? `YOU · ${plateLabel.trim()}` : "YOU";
  return `
    <div class="relative flex flex-col items-center">
      <span class="mb-0.5 rounded-full bg-[#00B14F] px-2 py-0.5 text-[10px] font-extrabold tracking-wide text-white shadow-md ring-2 ring-white whitespace-nowrap">
        ${badgeText}
      </span>
      <div class="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500/20 ring-2 ring-[#00B14F]">
        ${createLegacyJeepneySvg("#00B14F", 28)}
      </div>
    </div>
  `;
}

/** Generate a smooth circular GeoJSON polygon (radius in meters) matching legacy turf.circle orange heatmaps */
function createCirclePolygon(
  lng: number,
  lat: number,
  radiusMeters: number,
  steps = 40,
): [number, number][] {
  const ring: [number, number][] = [];
  const dLat = radiusMeters / 111_320;
  const dLng =
    radiusMeters / (111_320 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * 2 * Math.PI;
    ring.push([lng + dLng * Math.cos(theta), lat + dLat * Math.sin(theta)]);
  }
  return ring;
}

/** Snap a [lng, lat] point to the closest point on any visible route polyline */
function snapPointToRoutes(
  lng: number,
  lat: number,
  routes: RouteSummary[],
): [number, number] {
  if (routes.length === 0) return [lng, lat];

  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  let bestLng = lng;
  let bestLat = lat;
  let minDistSq = Infinity;

  const checkLine = (coords: [number, number][]) => {
    for (let i = 0; i < coords.length - 1; i++) {
      const [ax, ay] = coords[i];
      const [bx, by] = coords[i + 1];

      const dx = (bx - ax) * cosLat;
      const dy = by - ay;
      const lenSq = dx * dx + dy * dy;

      let t = 0;
      if (lenSq > 0) {
        t = ((lng - ax) * cosLat * dx + (lat - ay) * dy) / lenSq;
        t = Math.max(0, Math.min(1, t));
      }

      const projLng = ax + (bx - ax) * t;
      const projLat = ay + (by - ay) * t;
      const distX = (lng - projLng) * cosLat;
      const distY = lat - projLat;
      const distSq = distX * distX + distY * distY;

      if (distSq < minDistSq) {
        minDistSq = distSq;
        bestLng = projLng;
        bestLat = projLat;
      }
    }
  };

  for (const r of routes) {
    const geom = r.geometry as {
      type: string;
      coordinates: unknown;
    };
    if (geom.type === "LineString") {
      checkLine(geom.coordinates as [number, number][]);
    } else if (geom.type === "MultiLineString") {
      for (const line of geom.coordinates as [number, number][][]) {
        checkLine(line);
      }
    }
  }

  return [bestLng, bestLat];
}

export default function ShowMap({
  mode,
  visibleRoutes,
  jeepneys,
  currentDriverPlate = null,
  routeColorById,
  waitingClusters,
  heatmapCells,
  showHeatmap,
  currentFix,
  destination,
  shortestPathCoords,
  onMapTap,
}: ShowMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const mapReadyRef = useRef(false);
  const onMapTapRef = useRef(onMapTap);

  const jeepMarkersRef = useRef(new Map<string, AnimatedJeepMarker>());
  const getJeepMarkers = () => {
    if (!jeepMarkersRef.current) {
      jeepMarkersRef.current = new Map();
    }
    return jeepMarkersRef.current;
  };

  const clusterMarkersRef = useRef<Marker[]>([]);
  const userMarkerRef = useRef<Marker | null>(null);
  const userPopupRef = useRef<maplibregl.Popup | null>(null);
  const destMarkerRef = useRef<Marker | null>(null);

  useEffect(() => {
    onMapTapRef.current = onMapTap;
  }, [onMapTap]);

  // 1. Initialize minimalist light MapLibre map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: ACTIVE_MAP_STYLE,
      center: [124.243, 8.228],
      zoom: 13.2,
      minZoom: 11,
      maxZoom: 18,
      maxBounds: [
        [124.08, 8.08], // Southwest Iligan boundary
        [124.42, 8.38], // Northeast Iligan boundary
      ],
      keyboard: false,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
    });

    // Silence harmless empty-space sprite IDs referenced by some vector styles
    map.on("styleimagemissing", (e) => {
      if (!e.id.trim() && !map.hasImage(e.id)) {
        map.addImage(e.id, {
          width: 1,
          height: 1,
          data: new Uint8Array(4),
        });
      }
    });

    map.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      "top-right",
    );

    map.on("click", () => {
      onMapTapRef.current();
    });

    map.on("load", () => {
      mapReadyRef.current = true;

      // Hide dense building polygon layers for a clean JoyRide-style grey-white canvas
      for (const layer of map.getStyle().layers) {
        if (
          layer.id.toLowerCase().includes("building") ||
          ("source-layer" in layer &&
            typeof layer["source-layer"] === "string" &&
            layer["source-layer"].toLowerCase().includes("building"))
        ) {
          map.setLayoutProperty(layer.id, "visibility", "none");
        }
      }

      // Active toggled route polylines
      map.addSource("active-routes-source", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });

      map.addLayer({
        id: "active-routes-casing",
        type: "line",
        source: "active-routes-source",
        layout: {
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": "#ffffff",
          "line-width": 7,
          "line-opacity": 0.9,
        },
      });

      map.addLayer({
        id: "active-routes-line",
        type: "line",
        source: "active-routes-source",
        layout: {
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": ["get", "color"],
          "line-width": 4,
          "line-opacity": 0.95,
        },
      });

      // Shortest Path line ("Plan Your Trip" in rgb(0, 191, 255))
      map.addSource("shortest-path-source", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });

      map.addLayer({
        id: "shortest-path-casing",
        type: "line",
        source: "shortest-path-source",
        layout: {
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": "#ffffff",
          "line-width": 7.5,
          "line-opacity": 0.9,
        },
      });

      map.addLayer({
        id: "shortest-path-line",
        type: "line",
        source: "shortest-path-source",
        layout: {
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": "rgb(0, 191, 255)",
          "line-width": 4.5,
          "line-dasharray": [2, 1.2],
        },
      });

      // Legacy-style orange translucent circle heatmap polygons
      map.addSource("heatmap-circles-source", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });

      map.addLayer({
        id: "heatmap-circles-fill",
        type: "fill",
        source: "heatmap-circles-source",
        paint: {
          "fill-color": "#f97316",
          "fill-opacity": [
            "interpolate",
            ["linear"],
            ["get", "intensity"],
            0,
            0.22,
            1,
            0.55,
          ],
        },
      });

      map.addLayer({
        id: "heatmap-circles-outline",
        type: "line",
        source: "heatmap-circles-source",
        paint: {
          "line-color": "#ea580c",
          "line-width": 1.2,
          "line-opacity": 0.7,
        },
      });

      map.on("click", "heatmap-circles-fill", (ev: MapLayerMouseEvent) => {
        const feat = ev.features?.[0];
        if (!feat) return;
        const count = Number(feat.properties?.unique_commuters ?? 0);
        const cell = String(feat.properties?.h3_cell ?? "");
        new maplibregl.Popup({ closeButton: false, offset: 8 })
          .setLngLat(ev.lngLat)
          .setHTML(
            `<div class="text-xs font-bold">${count} unique waiting commuters</div>
             <div class="text-[11px] text-gray-500">H3 zone ${cell.slice(0, 10)}...</div>`,
          )
          .addTo(map);
      });

      map.on("mouseenter", "heatmap-circles-fill", () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", "heatmap-circles-fill", () => {
        map.getCanvas().style.cursor = "";
      });
    });

    mapRef.current = map;

    return () => {
      const jeepMarkers = getJeepMarkers();
      for (const item of jeepMarkers.values()) {
        item.marker.remove();
      }
      jeepMarkers.clear();
      for (const m of clusterMarkersRef.current) {
        m.remove();
      }
      clusterMarkersRef.current = [];
      userPopupRef.current?.remove();
      userPopupRef.current = null;
      userMarkerRef.current?.remove();
      destMarkerRef.current?.remove();
      map.remove();
      mapRef.current = null;
      mapReadyRef.current = false;
    };
  }, []);

  // 2. Render toggled route polylines
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const apply = () => {
      const src = map.getSource("active-routes-source") as
        | GeoJSONSource
        | undefined;
      if (!src) return;
      src.setData({
        type: "FeatureCollection",
        features: visibleRoutes.map((r) => ({
          type: "Feature",
          properties: {
            id: r.id,
            name: r.name,
            code: r.code,
            color: r.color_hex || "#3b82f6",
          },
          geometry: r.geometry,
        })),
      });
    };

    if (mapReadyRef.current) apply();
    else map.once("load", apply);
  }, [visibleRoutes]);

  // 3. Render Shortest Path line
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const apply = () => {
      const src = map.getSource("shortest-path-source") as
        | GeoJSONSource
        | undefined;
      if (!src) return;
      src.setData({
        type: "FeatureCollection",
        features:
          shortestPathCoords && shortestPathCoords.length >= 2
            ? [
                {
                  type: "Feature",
                  properties: { name: "Shortest Path" },
                  geometry: {
                    type: "LineString",
                    coordinates: shortestPathCoords,
                  },
                },
              ]
            : [],
      });
    };

    if (mapReadyRef.current) apply();
    else map.once("load", apply);
  }, [shortestPathCoords]);

  // 4. Render Road-Snapped Orange Circle Heatmaps
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const apply = () => {
      const src = map.getSource("heatmap-circles-source") as
        | GeoJSONSource
        | undefined;
      if (!src) return;

      const features = showHeatmap
        ? heatmapCells.map((cell) => {
            const [snappedLng, snappedLat] = snapPointToRoutes(
              cell.lng,
              cell.lat,
              visibleRoutes,
            );
            // Tighter radius (45m–100m) so demand zones stay aligned along the road
            const radiusM = 45 + cell.intensity * 55;
            return {
              type: "Feature" as const,
              properties: {
                h3_cell: cell.h3_cell,
                unique_commuters: cell.unique_commuters,
                intensity: cell.intensity,
              },
              geometry: {
                type: "Polygon" as const,
                coordinates: [
                  createCirclePolygon(snappedLng, snappedLat, radiusM),
                ],
              },
            };
          })
        : [];

      src.setData({
        type: "FeatureCollection",
        features,
      });
    };

    if (mapReadyRef.current) apply();
    else map.once("load", apply);
  }, [heatmapCells, showHeatmap, visibleRoutes]);

  // 5. Render Road-Snapped Live Waiting Commuters (scattered along the road)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    for (const m of clusterMarkersRef.current) {
      m.remove();
    }
    clusterMarkersRef.current = [];

    if (mode !== "driver") return;

    const MAX_ICONS_PER_CLUSTER = 12;

    for (const cluster of waitingClusters) {
      const iconCount = Math.min(cluster.count, MAX_ICONS_PER_CLUSTER);

      for (let i = 0; i < iconCount; i++) {
        // Deterministic spread (~8m to ~32m) so icons don't jump on WebSocket refresh
        const seed =
          Math.sin(
            (cluster.lat * 1000 + cluster.lng * 1000 + i * 12.9898) * 78.233,
          ) * 43758.5453;
        const rand1 = seed - Math.floor(seed);
        const seed2 =
          Math.sin(
            (cluster.lng * 1000 - cluster.lat * 1000 + i * 4.1414) * 93.133,
          ) * 19283.1234;
        const rand2 = seed2 - Math.floor(seed2);

        const angle = rand1 * Math.PI * 2;
        const spreadMeters = iconCount === 1 ? 0 : 8 + rand2 * 24;
        const dLat = (spreadMeters * Math.sin(angle)) / 111_320;
        const dLng =
          (spreadMeters * Math.cos(angle)) /
          (111_320 * Math.max(0.2, Math.cos((cluster.lat * Math.PI) / 180)));

        // Snap the scattered point back onto the nearest road segment
        const [snappedLng, snappedLat] = snapPointToRoutes(
          cluster.lng + dLng,
          cluster.lat + dLat,
          visibleRoutes,
        );

        // Tiny ~3m sidewalk nudge so icons along straight roads don't stack identically
        const nudgeLat = ((rand1 - 0.5) * 6) / 111_320;
        const nudgeLng =
          ((rand2 - 0.5) * 6) /
          (111_320 * Math.max(0.2, Math.cos((snappedLat * Math.PI) / 180)));

        const el = document.createElement("div");
        el.className = "legacy-commuter-cluster";

        // If a cluster has more than MAX_ICONS_PER_CLUSTER, show the remainder on the last icon
        const overflow =
          i === iconCount - 1 && cluster.count > MAX_ICONS_PER_CLUSTER
            ? cluster.count - MAX_ICONS_PER_CLUSTER + 1
            : 0;

        el.innerHTML =
          overflow > 0
            ? `<span>🧍</span><span class="legacy-commuter-badge">+${overflow}</span>`
            : `<span>🧍</span>`;

        const popup = new maplibregl.Popup({
          closeButton: false,
          offset: 14,
        }).setHTML(
          `<div class="text-xs font-bold">${cluster.count} waiting ${cluster.count === 1 ? "commuter" : "commuters"} nearby</div>
           <div class="text-[11px] text-gray-500">Anonymized roadside area</div>`,
        );

        const marker = new maplibregl.Marker({ element: el, anchor: "center" })
          .setLngLat([snappedLng + nudgeLng, snappedLat + nudgeLat])
          .setPopup(popup)
          .addTo(map);

        clusterMarkersRef.current.push(marker);
      }
    }
  }, [mode, waitingClusters, visibleRoutes]);

  // 6. Render Current Position Marker (exact legacy 🧍 in Commuter mode; highlighted YOU jeepney in Driver mode)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    userPopupRef.current?.remove();
    userPopupRef.current = null;
    userMarkerRef.current?.remove();
    userMarkerRef.current = null;

    if (!currentFix) return;

    const el = document.createElement("div");
    if (mode === "commuter") {
      el.className = "text-xl font-bold select-none";
      el.style.filter = "drop-shadow(0 2px 4px rgba(0,0,0,0.45))";
      el.textContent = "🧍";
      el.title = currentFix.isSimulatedFix
        ? "Demo Location (Iligan)"
        : "Your Location";
    } else {
      el.className = "legacy-jeep-marker";
      el.innerHTML = createSelfJeepneyHtml(currentDriverPlate);
      el.title = currentDriverPlate
        ? `Your Jeepney (${currentDriverPlate})`
        : "Your Jeepney";

      const popup = new maplibregl.Popup({
        closeButton: false,
        offset: 18,
      }).setHTML(
        `<div class="text-xs font-extrabold text-[#00B14F]">Your Jeepney</div>
         <div class="text-[11px] font-semibold text-slate-600">${
           currentDriverPlate ? currentDriverPlate : "Active Unit"
         } · ${Math.round(currentFix.speedKph)} km/h</div>`,
      );
      userPopupRef.current = popup;

      el.addEventListener("click", (e) => {
        e.stopPropagation();
        popup.setLngLat([currentFix.lng, currentFix.lat]).addTo(map);
      });
    }

    userMarkerRef.current = new maplibregl.Marker({
      element: el,
      anchor: "center",
    })
      .setLngLat([currentFix.lng, currentFix.lat])
      .addTo(map);
  }, [currentFix, mode, currentDriverPlate]);

  // 7. Render Destination Marker (exact legacy 📍 pin)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    destMarkerRef.current?.remove();
    destMarkerRef.current = null;

    if (!destination) return;

    const el = document.createElement("div");
    el.className = "text-xl font-bold select-none";
    el.style.filter = "drop-shadow(0 2px 4px rgba(0,0,0,0.45))";
    el.textContent = "📍";

    destMarkerRef.current = new maplibregl.Marker({
      element: el,
      anchor: "bottom",
    })
      .setLngLat(destination)
      .addTo(map);
  }, [destination]);

  // 8. Smoothly Animate Live Jeepneys Using Exact Legacy SVG Asset
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const jeepMarkers = getJeepMarkers();
    const now = performance.now();
    const activeIds = new Set(jeepneys.map((j) => j.driver_id));

    for (const [driverId, item] of jeepMarkers.entries()) {
      if (!activeIds.has(driverId)) {
        item.marker.remove();
        jeepMarkers.delete(driverId);
      }
    }

    for (const j of jeepneys) {
      const color = routeColorById[j.route_id] || "#22c55e";
      const subtitle =
        mode === "driver"
          ? `Same route · ${Math.round(j.speed_kph)} km/h`
          : `${Math.round(j.speed_kph)} km/h`;
      const existing = jeepMarkers.get(j.driver_id);

      if (!existing) {
        const el = document.createElement("div");
        el.className = "legacy-jeep-marker";
        el.innerHTML = createLegacyJeepneySvg(color);

        const popup = new maplibregl.Popup({
          closeButton: false,
          offset: 14,
        }).setHTML(
          `<div class="text-xs font-bold">${j.plate_number}</div>
           <div class="text-[11px] text-gray-500">${subtitle}</div>`,
        );

        const marker = new maplibregl.Marker({ element: el, anchor: "center" })
          .setLngLat([j.lng, j.lat])
          .setPopup(popup)
          .addTo(map);

        jeepMarkers.set(j.driver_id, {
          marker,
          svgPathWrapper: el,
          fromLat: j.lat,
          fromLng: j.lng,
          toLat: j.lat,
          toLng: j.lng,
          startTime: now,
          durationMs: 1800,
          plate: j.plate_number,
          speedKph: j.speed_kph,
          color,
        });
      } else {
        const cur = existing.marker.getLngLat();
        existing.fromLat = cur.lat;
        existing.fromLng = cur.lng;
        existing.toLat = j.lat;
        existing.toLng = j.lng;
        existing.startTime = now;
        existing.durationMs = 1900;
        if (existing.color !== color) {
          existing.color = color;
          existing.svgPathWrapper.innerHTML = createLegacyJeepneySvg(color);
        }
        if (Math.round(existing.speedKph) !== Math.round(j.speed_kph)) {
          existing.speedKph = j.speed_kph;
          existing.marker.getPopup()?.setHTML(
            `<div class="text-xs font-bold">${j.plate_number}</div>
               <div class="text-[11px] text-gray-500">${subtitle}</div>`,
          );
        }
      }
    }

    let rafId = 0;
    const animate = (frameTime: number) => {
      let anyMoving = false;
      for (const item of jeepMarkers.values()) {
        const elapsed = frameTime - item.startTime;
        const rawT =
          item.durationMs > 0 ? Math.min(1, elapsed / item.durationMs) : 1;
        const t = 1 - Math.pow(1 - rawT, 3);
        const lat = item.fromLat + (item.toLat - item.fromLat) * t;
        const lng = item.fromLng + (item.toLng - item.fromLng) * t;
        item.marker.setLngLat([lng, lat]);
        if (rawT < 1) anyMoving = true;
      }
      if (anyMoving) {
        rafId = window.requestAnimationFrame(animate);
      }
    };

    if (jeepMarkers.size > 0) {
      rafId = window.requestAnimationFrame(animate);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [jeepneys, routeColorById, mode]);

  return (
    <div
      ref={containerRef}
      className="absolute inset-0 h-full w-full overflow-hidden touch-none select-none"
    />
  );
}
