import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Flame, Radio, Users } from "lucide-react";
import ShowMap from "../components/ShowMap";
import SideMenu from "../components/SideMenu";
import TermsModal from "../components/TermsModal";
import { getShortestRoute } from "../services/directions";
import {
  createBrowserLocationService,
  createIliganDemoLocationService,
} from "../services/locationService";
import type { GeoFix } from "../services/locationService";
import {
  connectDriverRoute,
  fetchHeatmap,
  sendCommuterPing,
  subscribeCommuterRoute,
} from "../services/transitApi";
import type {
  CommuterSocketHandle,
  DriverSocketHandle,
} from "../services/transitApi";
import { ScreenWakeLockController } from "../services/wakeLock";
import type {
  ActiveJeepney,
  AppMode,
  ConnectionStatus,
  DriverProfile,
  HeatmapCell,
  RouteSummary,
  WaitingCluster,
} from "../types/transit";

const DEFAULT_COMMUTER_POS = {
  lat: 8.247778,
  lng: 124.243541,
};

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

function formatHourLabel(hour: number): string {
  const normalized = ((hour % 24) + 24) % 24;
  const suffix = normalized >= 12 ? "PM" : "AM";
  const h12 = normalized % 12 === 0 ? 12 : normalized % 12;
  return `${h12}:00 ${suffix}`;
}

function getOrCreateEphemeralSessionId(): string {
  const key = "ejeeps_commuter_session_id";
  try {
    const existing = sessionStorage.getItem(key);
    if (existing) return existing;
    const created =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : "00000000-0000-4000-8000-" +
          Math.random().toString(16).slice(2).padEnd(12, "0").slice(0, 12);
    sessionStorage.setItem(key, created);
    return created;
  } catch {
    return "00000000-0000-4000-8000-123456789abc";
  }
}

function getDefaultManilaDayHour(): { day: number; hour: number } {
  const now = new Date();
  const manilaMs = now.getTime() + (8 * 60 + now.getTimezoneOffset()) * 60_000;
  const manila = new Date(manilaMs);
  return { day: manila.getDay(), hour: manila.getHours() };
}

function getRouteStartPoint(route: RouteSummary | null): {
  lat: number;
  lng: number;
} {
  if (!route) return DEFAULT_COMMUTER_POS;
  const geom = route.geometry as { type?: string; coordinates?: unknown };
  let firstCoord: [number, number] | undefined;

  if (geom.type === "LineString" && Array.isArray(geom.coordinates)) {
    firstCoord = geom.coordinates[0] as [number, number] | undefined;
  } else if (
    geom.type === "MultiLineString" &&
    Array.isArray(geom.coordinates) &&
    Array.isArray(geom.coordinates[0])
  ) {
    firstCoord = (geom.coordinates[0] as [number, number][])[0];
  }

  if (
    firstCoord &&
    firstCoord.length >= 2 &&
    Number.isFinite(firstCoord[0]) &&
    Number.isFinite(firstCoord[1])
  ) {
    return { lng: firstCoord[0], lat: firstCoord[1] };
  }

  return DEFAULT_COMMUTER_POS;
}

function isWithinIliganBounds(lat: number, lng: number): boolean {
  return lat >= 8.08 && lat <= 8.38 && lng >= 124.08 && lng <= 124.42;
}

interface MapViewProps {
  mode: AppMode;
  routes: RouteSummary[];
  driver: DriverProfile | null;
  driverToken: string | null;
  onOpenAuth: () => void;
  onLogout: () => void;
}

export default function MapView({
  mode,
  routes,
  driver,
  driverToken,
  onOpenAuth,
  onLogout,
}: MapViewProps) {
  // Desktop opens with the left web panel visible; mobile opens map-first (peek sheet)
  const [sideMenuOpen, setSideMenuOpen] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= 768 : true,
  );

  // Commuter: multi-route toggle state
  const [activeRouteIds, setActiveRouteIds] = useState<number[]>([]);
  const [jeepneysByRoute, setJeepneysByRoute] = useState<
    Record<number, ActiveJeepney[]>
  >({});

  // Commuter: TermsModal + GPS + Trip Planner
  const [termsAgreed, setTermsAgreed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("termsAgreed") === "true";
    } catch {
      return false;
    }
  });
  const [commuterFix, setCommuterFix] = useState<GeoFix | null>(null);
  // Demo Iligan GPS always ON for commuters
  const [useDemoGps] = useState(true);
  const [commuterStatusText, setCommuterStatusText] = useState(
    "Select a route to track live jeepneys",
  );
  const [destination, setDestination] = useState<[number, number] | null>(null);
  const [shortestPathCoords, setShortestPathCoords] = useState<
    [number, number][] | null
  >(null);

  // Driver: route, online toggle, clusters, heatmap
  const [driverRouteId, setDriverRouteId] = useState<number | null>(
    driver?.assigned_route_id ?? routes[0]?.id ?? null,
  );
  const [isDriverOnline, setIsDriverOnline] = useState(false);
  const [driverWsStatus, setDriverWsStatus] =
    useState<ConnectionStatus>("disconnected");
  const [driverFix, setDriverFix] = useState<GeoFix | null>(null);
  const [driverNotice, setDriverNotice] = useState<string | null>(null);
  const [waitingClusters, setWaitingClusters] = useState<WaitingCluster[]>([]);
  const [totalWaiting, setTotalWaiting] = useState(0);
  const [wakeLockActive, setWakeLockActive] = useState(false);

  const initialTime = useRef(getDefaultManilaDayHour());
  const [heatmapPanelOpen, setHeatmapPanelOpen] = useState(false);
  const [heatmapDay, setHeatmapDay] = useState(initialTime.current.day);
  const [heatmapHour, setHeatmapHour] = useState(initialTime.current.hour);
  const [heatmapCells, setHeatmapCells] = useState<HeatmapCell[]>([]);
  const [heatmapLoading, setHeatmapLoading] = useState(false);

  const showHeatmap = mode === "driver";

  const sessionIdRef = useRef(getOrCreateEphemeralSessionId());
  const commuterFixRef = useRef<GeoFix | null>(null);
  const routesRef = useRef<RouteSummary[]>(routes);
  const commuterSocketsRef = useRef(new Map<number, CommuterSocketHandle>());
  const driverSocketRef = useRef<DriverSocketHandle | null>(null);
  const wakeLockRef = useRef(new ScreenWakeLockController());

  useEffect(() => {
    commuterFixRef.current = commuterFix;
  }, [commuterFix]);

  useEffect(() => {
    routesRef.current = routes;
  }, [routes]);

  // Reset heatmap slider and snap to current time when switching roles
  useEffect(() => {
    setHeatmapPanelOpen(false);
    if (mode === "driver") {
      const current = getDefaultManilaDayHour();
      setHeatmapDay(current.day);
      setHeatmapHour(current.hour);
    }
  }, [mode]);

  // Keep the driver heatmap synced to the current Manila hour while the slider is closed
  useEffect(() => {
    if (mode !== "driver" || heatmapPanelOpen) return;

    const syncToCurrentTime = () => {
      const current = getDefaultManilaDayHour();
      setHeatmapDay((prev) => (prev === current.day ? prev : current.day));
      setHeatmapHour((prev) => (prev === current.hour ? prev : current.hour));
    };

    const interval = window.setInterval(syncToCurrentTime, 60_000);
    return () => window.clearInterval(interval);
  }, [mode, heatmapPanelOpen]);

  // Sync default driver route once routes/driver load
  useEffect(() => {
    if (mode === "driver") {
      setDriverRouteId(
        (prev) => prev ?? driver?.assigned_route_id ?? routes[0]?.id ?? null,
      );
    }
  }, [mode, driver, routes]);

  // Lookup map: routeId -> color_hex
  const routeColorById = useMemo(() => {
    const map: Record<number, string> = {};
    for (const r of routes) {
      map[r.id] = r.color_hex || "#3b82f6";
    }
    return map;
  }, [routes]);

  // Visible routes on map: toggled routes in Commuter mode, driver's route in Driver mode
  const visibleRoutes = useMemo(() => {
    if (mode === "driver") {
      return routes.filter((r) => r.id === driverRouteId);
    }
    return routes.filter((r) => activeRouteIds.includes(r.id));
  }, [mode, routes, activeRouteIds, driverRouteId]);

  const activeDriverRoute = useMemo(
    () => routes.find((r) => r.id === driverRouteId) ?? null,
    [routes, driverRouteId],
  );

  // Combined active jeepneys: toggled routes in Commuter mode, or same-route fleet in Driver mode
  const visibleJeepneys = useMemo(() => {
    const routeIds =
      mode === "commuter"
        ? activeRouteIds
        : mode === "driver" && driverRouteId != null
          ? [driverRouteId]
          : [];

    const normalizedSelfPlate = driver?.plate_number?.trim().toUpperCase();
    const list: ActiveJeepney[] = [];

    for (const id of routeIds) {
      const group = jeepneysByRoute[id];
      if (!group) continue;
      for (const jeep of group) {
        if (
          mode === "driver" &&
          isDriverOnline &&
          normalizedSelfPlate &&
          jeep.plate_number.trim().toUpperCase() === normalizedSelfPlate
        ) {
          continue;
        }
        list.push(jeep);
      }
    }
    return list;
  }, [
    mode,
    activeRouteIds,
    driverRouteId,
    jeepneysByRoute,
    driver,
    isDriverOnline,
  ]);

  const liveCountsByRoute = useMemo(() => {
    const counts: Record<number, number> = {};
    for (const [idStr, list] of Object.entries(jeepneysByRoute)) {
      counts[Number(idStr)] = list.length;
    }
    return counts;
  }, [jeepneysByRoute]);

  const handleToggleRoute = (route: RouteSummary, checked: boolean) => {
    setActiveRouteIds((prev) => {
      if (checked) {
        return prev.includes(route.id) ? prev : [...prev, route.id];
      }
      return prev.filter((id) => id !== route.id);
    });
  };

  // Close the slider and restore the current Manila day/hour and its heatmap
  const handleDoneHeatmap = () => {
    const current = getDefaultManilaDayHour();
    setHeatmapDay(current.day);
    setHeatmapHour(current.hour);
    setHeatmapPanelOpen(false);
  };

  // Opens the Demand Heatmap slider overlay (or closes & resets to current time if already open)
  const handleToggleHeatmapButton = () => {
    if (!heatmapPanelOpen) {
      setHeatmapPanelOpen(true);
      if (typeof window !== "undefined" && window.innerWidth < 768) {
        setSideMenuOpen(false);
      }
    } else {
      handleDoneHeatmap();
    }
  };

  // 1. Live Fleet WebSocket: subscribed routes in Commuter mode, or active route in Driver mode
  useEffect(() => {
    const sockets = commuterSocketsRef.current;

    const targetRouteIds =
      mode === "commuter"
        ? activeRouteIds
        : mode === "driver" && driverRouteId != null
          ? [driverRouteId]
          : [];

    if (targetRouteIds.length === 0) {
      for (const handle of sockets.values()) handle.close();
      sockets.clear();
      setJeepneysByRoute({});
      return;
    }

    const desired = new Set(targetRouteIds);

    for (const [routeId, handle] of sockets.entries()) {
      if (!desired.has(routeId)) {
        handle.close();
        sockets.delete(routeId);
        setJeepneysByRoute((prev) => {
          const next = { ...prev };
          delete next[routeId];
          return next;
        });
      }
    }

    for (const routeId of desired) {
      if (!sockets.has(routeId)) {
        const handle = subscribeCommuterRoute(routeId, {
          onSnapshot: (msg) => {
            setJeepneysByRoute((prev) => ({
              ...prev,
              [routeId]: msg.jeepneys,
            }));
          },
        });
        sockets.set(routeId, handle);
      }
    }
  }, [mode, activeRouteIds, driverRouteId]);

  useEffect(() => {
    const sockets = commuterSocketsRef.current;
    return () => {
      for (const handle of sockets.values()) handle.close();
      sockets.clear();
    };
  }, []);

  // 2. Commuter Mode: Watch GPS after Terms Agreement
  useEffect(() => {
    if (mode !== "commuter" || !termsAgreed) return;

    const service = useDemoGps
      ? createIliganDemoLocationService(DEFAULT_COMMUTER_POS)
      : createBrowserLocationService();

    const stopWatch = service.watchPosition({
      onFix: (fix) => {
        setCommuterFix(fix);
      },
      onError: (_reason, msg) => {
        setCommuterStatusText(msg);
      },
    });

    return () => stopWatch();
  }, [mode, termsAgreed, useDemoGps]);

  // 3. Commuter Mode: Send anonymous waiting ping every 7s for primary toggled route
  useEffect(() => {
    if (mode !== "commuter" || !termsAgreed) return;
    const primaryRouteId = activeRouteIds[activeRouteIds.length - 1];
    if (!primaryRouteId) {
      setCommuterStatusText("Select a route to track live jeepneys");
      return;
    }

    const sendPing = async () => {
      const fix = commuterFixRef.current;
      if (!fix) return;
      try {
        const res = await sendCommuterPing({
          session_id: sessionIdRef.current,
          route_id: primaryRouteId,
          lat: Number(fix.lat.toFixed(6)),
          lng: Number(fix.lng.toFixed(6)),
          timestamp: new Date().toISOString(),
        });
        if (res.accepted) {
          setCommuterStatusText(
            fix.isSimulatedFix
              ? "Sharing demo waiting location (Iligan)"
              : "Sharing anonymous waiting location",
          );
        } else {
          setCommuterStatusText("Moving (>10 km/h) — waiting ping paused");
        }
      } catch {
        setCommuterStatusText("Waiting ping offline — retrying...");
      }
    };

    const t = window.setTimeout(() => void sendPing(), 1000);
    const interval = window.setInterval(() => void sendPing(), 7000);
    return () => {
      window.clearTimeout(t);
      window.clearInterval(interval);
    };
  }, [mode, termsAgreed, activeRouteIds]);

  // 4. Plan Your Trip: Fetch shortest road path when destination changes
  useEffect(() => {
    if (!destination) {
      setShortestPathCoords(null);
      return;
    }
    const from: [number, number] = commuterFix
      ? [commuterFix.lng, commuterFix.lat]
      : [DEFAULT_COMMUTER_POS.lng, DEFAULT_COMMUTER_POS.lat];

    let cancelled = false;
    void getShortestRoute(from, destination).then((coords) => {
      if (!cancelled) setShortestPathCoords(coords);
    });
    return () => {
      cancelled = true;
    };
  }, [destination, commuterFix]);

  // 5. Driver Mode: Immediate Stationary YOU Marker + Live GPS Upgrade + Wake Lock
  useEffect(() => {
    if (
      mode !== "driver" ||
      !isDriverOnline ||
      !driverToken ||
      !driverRouteId
    ) {
      driverSocketRef.current?.close();
      driverSocketRef.current = null;
      setDriverWsStatus("disconnected");
      setWaitingClusters([]);
      setTotalWaiting(0);
      setDriverFix(null);
      void wakeLockRef.current.disable();
      setWakeLockActive(false);
      return;
    }

    const activeRoute =
      routesRef.current.find((r) => r.id === driverRouteId) ?? null;
    const startPoint = getRouteStartPoint(activeRoute);

    setDriverNotice(null);
    void wakeLockRef.current.enable().then(setWakeLockActive);

    let hasLiveGpsFix = false;
    let hasSetStationaryMarker = false;
    let stationaryFix: GeoFix | null = null;

    const sendFixTelemetry = (handle: DriverSocketHandle, fix: GeoFix) => {
      handle.sendTelemetry({
        lat: Number(fix.lat.toFixed(6)),
        lng: Number(fix.lng.toFixed(6)),
        heading: Number(fix.heading.toFixed(1)),
        speed_kph: Number(fix.speedKph.toFixed(1)),
        timestamp: new Date().toISOString(),
      });
    };

    const wsHandle = connectDriverRoute(driverRouteId, driverToken, {
      onClusters: (msg) => {
        setWaitingClusters(msg.clusters);
        setTotalWaiting(msg.total_waiting);
      },
      onStatus: (status) => {
        setDriverWsStatus(status);
        if (status === "connected" && !hasLiveGpsFix && stationaryFix) {
          sendFixTelemetry(wsHandle, stationaryFix);
        }
      },
      onError: (msg) => setDriverNotice(msg),
    });
    driverSocketRef.current = wsHandle;

    // Immediately show a stationary YOU jeepney on the active route
    const stationaryService = createIliganDemoLocationService(startPoint);
    const stopStationary = stationaryService.watchPosition({
      onFix: (fix) => {
        stationaryFix = fix;
        if (!hasLiveGpsFix) {
          if (!hasSetStationaryMarker) {
            hasSetStationaryMarker = true;
            setDriverFix(fix);
          }
          sendFixTelemetry(wsHandle, fix);
        }
      },
      onError: () => {
        // Stationary fallback stays silent
      },
    });

    // Keep stationary driver alive in Redis until a live Iligan GPS fix arrives
    const heartbeatInterval = window.setInterval(() => {
      if (!hasLiveGpsFix && stationaryFix) {
        sendFixTelemetry(wsHandle, stationaryFix);
      }
    }, 5000);

    // Automatically upgrade to live browser GPS if a valid Iligan City fix arrives
    const browserService = createBrowserLocationService();
    const stopBrowserWatch = browserService.watchPosition({
      onFix: (fix) => {
        if (!isWithinIliganBounds(fix.lat, fix.lng)) {
          return;
        }
        hasLiveGpsFix = true;
        stopStationary();
        setDriverFix(fix);
        setDriverNotice(null);
        sendFixTelemetry(wsHandle, fix);
      },
      onError: () => {
        // Keep the stationary YOU jeepney visible if browser GPS is unavailable
      },
    });

    return () => {
      window.clearInterval(heartbeatInterval);
      stopStationary();
      stopBrowserWatch();
      wsHandle.close();
      driverSocketRef.current = null;
      void wakeLockRef.current.disable();
      setWakeLockActive(false);
    };
  }, [mode, isDriverOnline, driverToken, driverRouteId]);

  // 6. Driver Mode: Historical Demand Heatmap Query
  useEffect(() => {
    if (mode !== "driver" || !showHeatmap || !driverToken || !driverRouteId) {
      setHeatmapCells([]);
      return;
    }

    let cancelled = false;
    setHeatmapLoading(true);

    fetchHeatmap(driverToken, {
      routeId: driverRouteId,
      dayOfWeek: heatmapDay,
      hourOfDay: heatmapHour,
    })
      .then((res) => {
        if (!cancelled) setHeatmapCells(res.cells);
      })
      .catch(() => {
        if (!cancelled) setHeatmapCells([]);
      })
      .finally(() => {
        if (!cancelled) setHeatmapLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [mode, showHeatmap, driverToken, driverRouteId, heatmapDay, heatmapHour]);

  const handleMapTap = () => {
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      setSideMenuOpen(false);
    }
  };

  const isHeatmapSliderVisible =
    mode === "driver" && showHeatmap && heatmapPanelOpen;

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-slate-100 text-slate-900">
      {/* TermsModal for first-time commuters */}
      {mode === "commuter" && !termsAgreed && (
        <TermsModal
          onAgree={() => {
            try {
              localStorage.setItem("termsAgreed", "true");
            } catch {
              // ignore
            }
            setTermsAgreed(true);
          }}
        />
      )}

      {/* Full-Bleed Interactive Map */}
      <div className="absolute inset-0 z-0">
        <ShowMap
          mode={mode}
          visibleRoutes={visibleRoutes}
          jeepneys={visibleJeepneys}
          currentDriverPlate={
            mode === "driver" ? (driver?.plate_number ?? null) : null
          }
          routeColorById={routeColorById}
          waitingClusters={
            mode === "driver" && isDriverOnline ? waitingClusters : []
          }
          heatmapCells={showHeatmap ? heatmapCells : []}
          showHeatmap={showHeatmap}
          currentFix={mode === "commuter" ? commuterFix : driverFix}
          destination={mode === "commuter" ? destination : null}
          shortestPathCoords={mode === "commuter" ? shortestPathCoords : null}
          onMapTap={handleMapTap}
        />
      </div>

      {/* Elevated Frosted Top Telemetry Bar */}
      <header
        className={`pointer-events-none absolute top-3 left-3 right-14 z-30 flex flex-col gap-2.5 transition-all duration-300 md:top-4 md:right-16 ${
          sideMenuOpen ? "md:left-[420px]" : "md:left-[72px]"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          {/* Frosted Route-Badge Telemetry Pill */}
          <div className="pointer-events-auto flex items-center gap-2.5 rounded-full bg-white/95 backdrop-blur-md shadow-lg ring-1 ring-slate-900/5 pl-2 pr-4 py-1.5 max-w-full">
            {mode === "driver" ? (
              <>
                <span
                  className="flex h-8 min-w-8 shrink-0 items-center justify-center rounded-full px-2 text-xs font-extrabold tracking-tight text-white shadow-xs ring-1 ring-black/10 [text-shadow:0_1px_1px_rgba(0,0,0,0.25)]"
                  style={{
                    backgroundColor: activeDriverRoute?.color_hex || "#0B1528",
                  }}
                >
                  {activeDriverRoute?.code ?? "--"}
                </span>

                <div className="min-w-0 leading-tight">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        isDriverOnline
                          ? "bg-[#0D9488] ring-4 ring-teal-100 animate-pulse"
                          : "bg-slate-300"
                      }`}
                    />
                    <span
                      className={`text-sm font-extrabold tracking-tight ${
                        isDriverOnline ? "text-slate-900" : "text-slate-500"
                      }`}
                    >
                      {isDriverOnline ? "Online" : "Offline"}
                    </span>
                  </div>

                  <div className="text-[11px] font-medium text-slate-500 truncate">
                    {visibleJeepneys.length} other{" "}
                    {visibleJeepneys.length === 1 ? "jeep" : "jeeps"}
                    {isDriverOnline ? ` · ${totalWaiting} waiting` : ""}
                  </div>
                </div>
              </>
            ) : (
              <>
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full shadow-xs ${
                    activeRouteIds.length > 0
                      ? "bg-gradient-to-br from-[#0B1528] to-[#0E3F4A] ring-1 ring-white/15"
                      : "bg-slate-100 ring-1 ring-slate-200/80"
                  }`}
                >
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${
                      activeRouteIds.length > 0
                        ? visibleJeepneys.length > 0
                          ? "bg-[#2BE4A7] animate-pulse"
                          : "bg-white/60"
                        : "bg-slate-400"
                    }`}
                  />
                </span>

                <div className="min-w-0 leading-tight">
                  <div className="text-sm font-extrabold tracking-tight text-slate-900 truncate">
                    {activeRouteIds.length === 0
                      ? "Live Map"
                      : `${visibleJeepneys.length} live ${
                          visibleJeepneys.length === 1 ? "jeepney" : "jeepneys"
                        }`}
                  </div>

                  <div className="text-[11px] font-medium text-slate-500 truncate">
                    {activeRouteIds.length === 0
                      ? "Tap a route to track"
                      : `Tracking ${visibleRoutes.map((r) => r.code).join(", ")}`}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Right Action Pill: Abyssal Indigo Driver Telemetry Badge */}
          {mode === "driver" && driver && (
            <div className="pointer-events-auto flex items-center gap-2 shrink-0">
              <div className="hidden sm:flex items-center gap-2 rounded-full bg-gradient-to-r from-[#0B1528] to-[#0E3F4A] px-3.5 py-2 text-xs font-bold text-white shadow-lg ring-1 ring-white/15">
                <Users className="h-3.5 w-3.5 text-[#2BE4A7]" />
                <span>{totalWaiting}</span>
                <span className="text-white/25">|</span>
                <span className="font-mono text-[#2BE4A7]">
                  {driver.plate_number}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Mobile-Only Swipeable Route Filter Chips (Commuter Mode) */}
        {mode === "commuter" && routes.length > 0 && (
          <div className="pointer-events-auto flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 md:hidden">
            {routes.map((route) => {
              const isOn = activeRouteIds.includes(route.id);
              const count =
                isOn && route.id in liveCountsByRoute
                  ? liveCountsByRoute[route.id]
                  : route.active_jeepneys;

              return (
                <button
                  key={route.id}
                  type="button"
                  onClick={() => handleToggleRoute(route, !isOn)}
                  className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                    isOn
                      ? "bg-gradient-to-r from-[#0B1528] to-[#0E3F4A] text-white shadow-md ring-1 ring-white/15"
                      : "bg-white/95 backdrop-blur-md text-slate-800 shadow-sm ring-1 ring-slate-900/10 hover:bg-white"
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full ring-1 ring-white/80"
                    style={{ backgroundColor: route.color_hex || "#3b82f6" }}
                  />
                  <span>{route.code}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                      isOn
                        ? "bg-[#2BE4A7] text-[#0B1528]"
                        : "bg-slate-100 text-slate-700"
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </header>

      {/* Elevated Floating Map Action Buttons (Driver Mode) */}
      <div
        className={`pointer-events-none absolute right-3 z-30 flex flex-col items-end gap-2.5 transition-all duration-200 md:right-4 ${
          isHeatmapSliderVisible
            ? "bottom-64 md:bottom-64"
            : "bottom-28 md:bottom-6"
        }`}
      >
        {mode === "driver" && (
          <>
            {!isHeatmapSliderVisible && (
              <button
                type="button"
                onClick={handleToggleHeatmapButton}
                title="Adjust Demand Heatmap Time"
                className="pointer-events-auto flex h-11 items-center gap-2 rounded-full bg-gradient-to-r from-[#0B1528] to-[#0E3F4A] hover:from-[#12223D] hover:to-[#11525E] px-4 text-xs font-bold text-white shadow-lg ring-1 ring-white/15 transition cursor-pointer"
              >
                <Flame className="h-4 w-4 text-[#2BE4A7]" />
                <span>
                  {DAY_LABELS[heatmapDay]} · {formatHourLabel(heatmapHour)}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsDriverOnline((v) => !v)}
              title={isDriverOnline ? "Stop Driving" : "Start Driving"}
              className={`pointer-events-auto mb-2 flex h-11 items-center gap-2 rounded-full px-4 text-xs font-extrabold shadow-lg transition cursor-pointer ${
                isDriverOnline
                  ? "bg-gradient-to-r from-[#0B1528] to-[#0E3F4A] hover:from-[#12223D] hover:to-[#11525E] text-white ring-1 ring-[#2BE4A7]/45"
                  : "bg-[#2BE4A7] hover:bg-[#22D39A] text-[#0B1528] ring-1 ring-[#0B1528]/10"
              }`}
            >
              <Radio
                className={`h-4 w-4 stroke-[2.5] ${
                  isDriverOnline ? "text-[#2BE4A7]" : "text-[#0B1528]"
                }`}
              />
              <span>{isDriverOnline ? "Stop Driving" : "Start Driving"}</span>
            </button>
          </>
        )}
      </div>

      {/* AuthView-Style Layered Demand Heatmap Time-Slider Card */}
      {isHeatmapSliderVisible && (
        <section
          aria-label="Demand Heatmap Time Controls"
          className="fixed bottom-3 left-3 right-3 z-50 overflow-hidden rounded-3xl bg-white shadow-2xl ring-1 ring-slate-900/10 md:bottom-6 md:left-auto md:right-4 md:w-[368px] lg:w-[388px]"
        >
          {/* Gradient Header Banner matching AuthView & SideMenu */}
          <div className="relative overflow-hidden bg-gradient-to-br from-[#0B1528] via-[#102642] to-[#0E434D] px-4 pt-3.5 pb-6 text-white">
            <div className="pointer-events-none absolute -top-10 -right-10 h-28 w-28 rounded-full bg-[#2BE4A7]/15" />

            <div className="relative z-10 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 backdrop-blur-sm ring-1 ring-white/20 text-[#2BE4A7]">
                  <Flame className="h-4 w-4" />
                </span>
                <div className="min-w-0 leading-tight">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-extrabold text-white">
                      Demand Heatmap
                    </span>
                    <span className="rounded-full bg-[#2BE4A7]/15 px-2 py-0.5 text-[10px] font-bold text-[#2BE4A7] ring-1 ring-[#2BE4A7]/30">
                      {DAY_LABELS[heatmapDay]} · {formatHourLabel(heatmapHour)}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] font-medium text-teal-100/80 truncate">
                    {heatmapLoading
                      ? "Loading hotspot zones..."
                      : `${heatmapCells.length} active ${
                          heatmapCells.length === 1 ? "zone" : "zones"
                        }${activeDriverRoute ? ` on ${activeDriverRoute.code}` : ""}`}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleDoneHeatmap}
                title="Close controls and return to current time heatmap"
                className="flex h-8 shrink-0 items-center gap-1 rounded-full bg-white/10 px-3 text-[11px] font-bold text-white ring-1 ring-white/15 hover:bg-[#2BE4A7] hover:text-[#0B1528] transition cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Done</span>
              </button>
            </div>
          </div>

          {/* Overlapping White Sheet */}
          <div className="relative z-10 -mt-3 rounded-t-2xl bg-white px-4 pt-3.5 pb-4 shadow-[0_-6px_18px_rgba(0,0,0,0.08)] space-y-3">
            <div className="grid grid-cols-7 gap-1">
              {DAY_LABELS.map((label, dayIndex) => {
                const active = heatmapDay === dayIndex;
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setHeatmapDay(dayIndex)}
                    className={`rounded-xl py-1.5 text-[11px] font-bold transition cursor-pointer ${
                      active
                        ? "bg-gradient-to-br from-[#0B1528] to-[#0E3F4A] text-[#2BE4A7] shadow-xs"
                        : "bg-slate-50 text-slate-700 ring-1 ring-slate-200/80 hover:bg-teal-50/70"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            <div className="rounded-xl bg-slate-50 px-3 py-2.5 ring-1 ring-slate-200/80">
              <input
                type="range"
                min={0}
                max={23}
                step={1}
                value={heatmapHour}
                onChange={(e) => setHeatmapHour(Number(e.target.value))}
                aria-label="Select hour of day"
                className="ejeeps-slider w-full cursor-pointer accent-[#0D9488]"
              />
              <div className="mt-1 flex items-center justify-between text-[10px] font-semibold text-slate-400">
                <span>12 AM</span>
                <span>6 AM</span>
                <span>12 PM</span>
                <span>6 PM</span>
                <span>11 PM</span>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Responsive Control Surface (Desktop Floating Card / Mobile Bottom Sheet) */}
      <SideMenu
        mode={mode}
        isOpen={sideMenuOpen}
        onToggleMenu={() =>
          setSideMenuOpen((prev) => {
            const next = !prev;
            if (
              next &&
              typeof window !== "undefined" &&
              window.innerWidth < 768
            ) {
              handleDoneHeatmap();
            }
            return next;
          })
        }
        routes={routes}
        activeRouteIds={activeRouteIds}
        liveCountsByRoute={liveCountsByRoute}
        onToggleRoute={handleToggleRoute}
        destination={destination}
        onSetDestination={setDestination}
        commuterStatusText={commuterStatusText}
        driver={driver}
        driverRouteId={driverRouteId}
        onChangeDriverRoute={setDriverRouteId}
        isDriverOnline={isDriverOnline}
        onToggleDriverOnline={() => setIsDriverOnline((v) => !v)}
        driverWsStatus={driverWsStatus}
        totalWaiting={totalWaiting}
        wakeLockActive={wakeLockActive}
        driverNotice={driverNotice}
        showHeatmap={showHeatmap}
        onToggleHeatmap={handleToggleHeatmapButton}
        heatmapDay={heatmapDay}
        onChangeHeatmapDay={setHeatmapDay}
        heatmapHour={heatmapHour}
        onChangeHeatmapHour={setHeatmapHour}
        heatmapLoading={heatmapLoading}
        heatmapCellCount={heatmapCells.length}
        onOpenAuth={onOpenAuth}
        onLogout={() => {
          setIsDriverOnline(false);
          setHeatmapPanelOpen(false);
          onLogout();
        }}
      />
    </div>
  );
}
