/**
 * Pluggable LocationService interface for Web-to-Mobile parity.
 * Web uses navigator.geolocation; Mobile (Capacitor) swaps in @capacitor/geolocation
 * or a native background GPS plugin without changing any UI component.
 */

import type { GeoJSONLineString } from "../types/transit";

export interface GeoFix {
  lat: number;
  lng: number;
  heading: number;
  speedKph: number;
  accuracyM: number | null;
  timestamp: string;
  isSimulatedFix: boolean;
}

export type LocationErrorReason = "permission_denied" | "unavailable" | "outside_city";

export interface LocationWatchCallbacks {
  onFix: (fix: GeoFix) => void;
  onError: (reason: LocationErrorReason, message: string) => void;
}

export interface LocationService {
  watchPosition: (callbacks: LocationWatchCallbacks) => () => void;
}

// Iligan City service bounding box matching backend/app/core/config.py
export const ILIGAN_BOUNDS = {
  minLat: 8.15,
  maxLat: 8.32,
  minLng: 124.18,
  maxLng: 124.33,
  center: { lat: 8.228, lng: 124.2452 },
} as const;

export function isInsideIligan(lat: number, lng: number): boolean {
  return (
    lat >= ILIGAN_BOUNDS.minLat &&
    lat <= ILIGAN_BOUNDS.maxLat &&
    lng >= ILIGAN_BOUNDS.minLng &&
    lng <= ILIGAN_BOUNDS.maxLng
  );
}

export function computeBearingDeg(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const rad = Math.PI / 180;
  const p1 = lat1 * rad;
  const p2 = lat2 * rad;
  const dL = (lng2 - lng1) * rad;
  const y = Math.sin(dL) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dL);
  if (Math.abs(x) < 1e-12 && Math.abs(y) < 1e-12) return 0;
  const deg = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return deg >= 359.9 ? 0 : deg;
}

/** Standard Web Geolocation implementation */
export function createBrowserLocationService(): LocationService {
  return {
    watchPosition(callbacks: LocationWatchCallbacks): () => void {
      if (!("geolocation" in navigator)) {
        callbacks.onError("unavailable", "Browser geolocation is not supported on this device.");
        return () => {};
      }

      const watchId = navigator.geolocation.watchPosition(
        (pos) => {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          if (!isInsideIligan(lat, lng)) {
            callbacks.onError(
              "outside_city",
              `Your GPS (${lat.toFixed(4)}, ${lng.toFixed(4)}) is outside Iligan City service bounds.`,
            );
            return;
          }
          const speedMps = pos.coords.speed ?? 0;
          const rawHeading = pos.coords.heading;
          const heading =
            rawHeading !== null && !Number.isNaN(rawHeading) && rawHeading >= 0 && rawHeading < 360
              ? rawHeading
              : 0;

          callbacks.onFix({
            lat,
            lng,
            heading,
            speedKph: Math.max(0, speedMps * 3.6),
            accuracyM: pos.coords.accuracy ?? null,
            timestamp: new Date(pos.timestamp || Date.now()).toISOString(),
            isSimulatedFix: false,
          });
        },
        (err) => {
          if (err.code === err.PERMISSION_DENIED) {
            callbacks.onError("permission_denied", "Location permission denied.");
          } else {
            callbacks.onError("unavailable", err.message || "Unable to acquire GPS fix.");
          }
        },
        {
          enableHighAccuracy: true,
          maximumAge: 4000,
          timeout: 12000,
        },
      );

      return () => {
        navigator.geolocation.clearWatch(watchId);
      };
    },
  };
}

/**
 * Simulated stationary Iligan City GPS for desktop testing when a laptop has no GPS
 * or is outside Iligan City bounds.
 */
export function createIliganDemoLocationService(anchor: {
  lat: number;
  lng: number;
}): LocationService {
  return {
    watchPosition(callbacks: LocationWatchCallbacks): () => void {
      const emit = () => {
        // Tiny realistic GPS drift (~2m) so speed stays well below the 10 kph filter
        const jitterLat = (Math.random() - 0.5) * 0.00003;
        const jitterLng = (Math.random() - 0.5) * 0.00003;
        callbacks.onFix({
          lat: anchor.lat + jitterLat,
          lng: anchor.lng + jitterLng,
          heading: 0,
          speedKph: 0.4,
          accuracyM: 6,
          timestamp: new Date().toISOString(),
          isSimulatedFix: true,
        });
      };

      emit();
      const timer = window.setInterval(emit, 5000);
      return () => window.clearInterval(timer);
    },
  };
}

/**
 * Simulated moving Driver GPS along a route LineString for testing "Go Online / Start Driving"
 * directly from a desktop browser without driving a real jeepney.
 */
export function createRouteDriveSimulatorService(
  geometry: GeoJSONLineString,
  intervalMs = 3000,
): LocationService {
  return {
    watchPosition(callbacks: LocationWatchCallbacks): () => void {
      const coords = geometry.coordinates;
      if (coords.length < 2) {
        callbacks.onError("unavailable", "Route has insufficient geometry points.");
        return () => {};
      }

      let idx = 0;
      let dir = 1;

      const emit = () => {
        const current = coords[idx];
        const nextIdx = idx + dir;
        const clampedNext = Math.max(0, Math.min(coords.length - 1, nextIdx));
        const next = coords[clampedNext];

        const heading = computeBearingDeg(current[1], current[0], next[1], next[0]);
        callbacks.onFix({
          lat: current[1],
          lng: current[0],
          heading,
          speedKph: 24.0,
          accuracyM: 5,
          timestamp: new Date().toISOString(),
          isSimulatedFix: true,
        });

        idx += dir;
        if (idx >= coords.length - 1) {
          idx = coords.length - 1;
          dir = -1;
        } else if (idx <= 0) {
          idx = 0;
          dir = 1;
        }
      };

      emit();
      const timer = window.setInterval(emit, intervalMs);
      return () => window.clearInterval(timer);
    },
  };
}
