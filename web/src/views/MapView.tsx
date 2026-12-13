import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Flame,
  LocateFixed,
  LogIn,
  LogOut,
  MapPin,
  Radio,
  Users,
  X,
} from "lucide-react";
import ShowMap from "../components/ShowMap";
import SideMenu from "../components/SideMenu";
import TermsModal from "../components/TermsModal";
import { getShortestRoute } from "../services/directions";
import {
  createBrowserLocationService,
  createIliganDemoLocationService,
  createRouteDriveSimulatorService,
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
  const [useDemoGps, setUseDemoGps] = useState(false);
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
  const [useSimulatedDrive, setUseSimulatedDrive] = useState(true);
  const [driverWsStatus, setDriverWsStatus] =
    useState<ConnectionStatus>("disconnected");
  const [driverFix, setDriverFix] = useState<GeoFix | null>(null);
  const [driverNotice, setDriverNotice] = useState<string | null>(null);
  const [waitingClusters, setWaitingClusters] = useState<WaitingCluster[]>([]);
  const [totalWaiting, setTotalWaiting] = useState(0);
  const [wakeLockActive, setWakeLockActive] = useState(false);

  const initialTime = useRef(getDefaultManilaDayHour());
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [heatmapPanelOpen, setHeatmapPanelOpen] = useState(false);
  const [heatmapDay, setHeatmapDay] = useState(initialTime.current.day);
  const [heatmapHour, setHeatmapHour] = useState(initialTime.current.hour);
  const [heatmapCells, setHeatmapCells] = useState<HeatmapCell[]>([]);
  const [heatmapLoading, setHeatmapLoading] = useState(false);

  const sessionIdRef = useRef(getOrCreateEphemeralSessionId());
  const commuterFixRef = useRef<GeoFix | null>(null);
  const commuterSocketsRef = useRef(new Map<number, CommuterSocketHandle>());
  const driverSocketRef = useRef<DriverSocketHandle | null>(null);
  const wakeLockRef = useRef(new ScreenWakeLockController());

  useEffect(() => {
    commuterFixRef.current = commuterFix;
  }, [commuterFix]);

  // Close heatmap controls when leaving Driver mode
  useEffect(() => {
    if (mode !== "driver") {
      setHeatmapPanelOpen(false);
    }
  }, [mode]);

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
        // Skip server echo of the driver's own plate while online so only the distinct self marker shows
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

  // Opens the Demand Heatmap & its floating slider card (collapsing mobile bottom sheet for full map view)
  const handleToggleHeatmapButton = () => {
    if (!showHeatmap) {
      setShowHeatmap(true);
      setHeatmapPanelOpen(true);
      if (typeof window !== "undefined" && window.innerWidth < 768) {
        setSideMenuOpen(false);
      }
    } else if (!heatmapPanelOpen) {
      setHeatmapPanelOpen(true);
      if (typeof window !== "undefined" && window.innerWidth < 768) {
        setSideMenuOpen(false);
      }
    } else {
      setHeatmapPanelOpen(false);
      setShowHeatmap(false);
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

    // Close subscriptions for routes no longer needed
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

    // Open subscriptions for newly active routes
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

  // Close all route fleet sockets on unmount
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
        setCommuterStatusText(`${msg} Tap Demo GPS to simulate.`);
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

  // 5. Driver Mode: Live WebSocket Telemetry + Waiting Clusters + Wake Lock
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

    const activeRoute = routes.find((r) => r.id === driverRouteId);
    if (!activeRoute) return;

    setDriverNotice(null);
    void wakeLockRef.current.enable().then(setWakeLockActive);

    const wsHandle = connectDriverRoute(driverRouteId, driverToken, {
      onClusters: (msg) => {
        setWaitingClusters(msg.clusters);
        setTotalWaiting(msg.total_waiting);
      },
      onStatus: setDriverWsStatus,
      onError: (msg) => setDriverNotice(msg),
    });
    driverSocketRef.current = wsHandle;

    const locService = useSimulatedDrive
      ? createRouteDriveSimulatorService(activeRoute.geometry, 3000)
      : createBrowserLocationService();

    const stopWatch = locService.watchPosition({
      onFix: (fix) => {
        setDriverFix(fix);
        setDriverNotice(null);
        wsHandle.sendTelemetry({
          lat: Number(fix.lat.toFixed(6)),
          lng: Number(fix.lng.toFixed(6)),
          heading: Number(fix.heading.toFixed(1)),
          speed_kph: Number(fix.speedKph.toFixed(1)),
          timestamp: fix.timestamp,
        });
      },
      onError: (_reason, msg) => {
        setDriverNotice(`${msg} Enable "Simulate Route Drive" to test.`);
      },
    });

    return () => {
      stopWatch();
      wsHandle.close();
      driverSocketRef.current = null;
      void wakeLockRef.current.disable();
      setWakeLockActive(false);
    };
  }, [
    mode,
    isDriverOnline,
    driverToken,
    driverRouteId,
    useSimulatedDrive,
    routes,
  ]);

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
    // On mobile viewports, tapping the map collapses the bottom sheet cleanly;
    // keep the floating heatmap slider open so drivers can tap heatmap circles.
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
          heatmapCells={mode === "driver" && showHeatmap ? heatmapCells : []}
          showHeatmap={mode === "driver" && showHeatmap}
          currentFix={mode === "commuter" ? commuterFix : driverFix}
          destination={mode === "commuter" ? destination : null}
          shortestPathCoords={mode === "commuter" ? shortestPathCoords : null}
          onMapTap={handleMapTap}
        />
      </div>

      {/* Grab / JoyRide Style Floating Top Bar (Mobile App Header + Desktop Web Live Pill) */}
      <header
        className={`pointer-events-none absolute top-3 left-3 right-14 z-30 flex flex-col gap-2.5 transition-all duration-300 md:top-4 md:right-16 ${
          sideMenuOpen ? "md:left-[412px]" : "md:left-16"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          {/* Brand + Live Status Pill */}
          <div className="pointer-events-auto flex items-center gap-2.5 rounded-full bg-white/95 backdrop-blur-md px-3.5 py-2 shadow-lg ring-1 ring-slate-900/5 max-w-full">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#00B14F] text-white shadow-sm">
              <MapPin className="h-4 w-4" />
            </span>

            <div className="min-w-0 leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-extrabold tracking-tight text-slate-900">
                  e-JeePS
                </span>
                <span className="hidden sm:inline text-[11px] font-medium text-slate-400">
                  · Iligan City
                </span>
              </div>

              {mode === "commuter" ? (
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600 truncate">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      visibleJeepneys.length > 0
                        ? "bg-[#00B14F] animate-pulse"
                        : "bg-amber-400"
                    }`}
                  />
                  <span className="truncate">
                    {activeRouteIds.length === 0
                      ? "Tap a route to track"
                      : `${visibleJeepneys.length} live ${
                          visibleJeepneys.length === 1 ? "jeepney" : "jeepneys"
                        } · ${activeRouteIds.length} ${
                          activeRouteIds.length === 1 ? "route" : "routes"
                        }`}
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600 truncate">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      isDriverOnline
                        ? "bg-[#00B14F] animate-pulse"
                        : "bg-slate-400"
                    }`}
                  />
                  <span className="truncate">
                    {activeDriverRoute ? `${activeDriverRoute.code} · ` : ""}
                    {visibleJeepneys.length} other{" "}
                    {visibleJeepneys.length === 1 ? "jeep" : "jeeps"} ·{" "}
                    {isDriverOnline ? `${totalWaiting} waiting` : "Offline"}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Right Action Pill: Quick Driver Login / Sign Out */}
          <div className="pointer-events-auto flex items-center gap-2 shrink-0">
            {mode === "driver" && driver && (
              <div className="hidden sm:flex items-center gap-1.5 rounded-full bg-white/95 backdrop-blur-md px-3 py-2 text-xs font-bold text-slate-700 shadow-lg ring-1 ring-slate-900/5">
                <Users className="h-3.5 w-3.5 text-[#00B14F]" />
                <span>{totalWaiting}</span>
                <span className="text-slate-300">|</span>
                <span className="font-mono text-slate-800">
                  {driver.plate_number}
                </span>
              </div>
            )}

            {mode === "commuter" ? (
              <button
                type="button"
                onClick={onOpenAuth}
                className="flex h-10 items-center gap-1.5 rounded-full bg-white/95 backdrop-blur-md px-3.5 text-xs font-bold text-slate-800 shadow-lg ring-1 ring-slate-900/5 hover:bg-emerald-50 hover:text-[#00B14F] transition cursor-pointer"
                title="Driver Login"
              >
                <LogIn className="h-4 w-4 text-[#00B14F]" />
                <span className="hidden sm:inline">Driver Mode</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setIsDriverOnline(false);
                  setHeatmapPanelOpen(false);
                  setShowHeatmap(false);
                  onLogout();
                }}
                className="flex h-10 items-center gap-1.5 rounded-full bg-white/95 backdrop-blur-md px-3.5 text-xs font-bold text-slate-700 shadow-lg ring-1 ring-slate-900/5 hover:bg-red-50 hover:text-red-600 transition cursor-pointer"
                title="Sign Out"
              >
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile-Only Quick Swipeable Route Filter Chips (Commuter Mode) */}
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
                  className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold shadow-md transition cursor-pointer ${
                    isOn
                      ? "bg-[#00B14F] text-white ring-2 ring-white"
                      : "bg-white/95 text-slate-700 ring-1 ring-slate-900/5"
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full border border-white/80"
                    style={{ backgroundColor: route.color_hex || "#3b82f6" }}
                  />
                  <span>{route.code}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                      isOn
                        ? "bg-white/20 text-white"
                        : "bg-slate-100 text-slate-500"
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

      {/* Floating Map Action Buttons (Thumb-Friendly Right Edge) */}
      <div
        className={`pointer-events-none absolute right-3 z-30 flex flex-col items-end gap-2.5 transition-all duration-200 md:right-4 ${
          isHeatmapSliderVisible
            ? "bottom-52 md:bottom-52"
            : "bottom-28 md:bottom-6"
        }`}
      >
        {mode === "commuter" ? (
          <button
            type="button"
            onClick={() => setUseDemoGps((v) => !v)}
            title={
              useDemoGps ? "Demo Iligan GPS is ON" : "Switch to Demo Iligan GPS"
            }
            className={`pointer-events-auto flex h-11 items-center gap-2 rounded-full px-3.5 text-xs font-bold shadow-lg transition cursor-pointer ${
              useDemoGps
                ? "bg-[#00B14F] text-white ring-2 ring-white"
                : "bg-white/95 text-slate-700 ring-1 ring-slate-900/5 hover:bg-slate-50"
            }`}
          >
            <LocateFixed className="h-4 w-4" />
            <span className="hidden sm:inline">
              {useDemoGps ? "Demo GPS ON" : "Demo GPS"}
            </span>
          </button>
        ) : (
          <>
            {!isHeatmapSliderVisible && (
              <button
                type="button"
                onClick={handleToggleHeatmapButton}
                title="Open Demand Heatmap Controls"
                className={`pointer-events-auto flex h-11 items-center gap-2 rounded-full px-3.5 text-xs font-bold shadow-lg transition cursor-pointer ${
                  showHeatmap
                    ? "bg-orange-500 text-white ring-2 ring-white hover:bg-orange-600"
                    : "bg-white/95 text-slate-700 ring-1 ring-slate-900/5 hover:bg-orange-50 hover:text-orange-600"
                }`}
              >
                <Flame className="h-4 w-4" />
                <span>
                  {showHeatmap
                    ? `${DAY_LABELS[heatmapDay]} · ${formatHourLabel(heatmapHour)}`
                    : "Heatmap"}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsDriverOnline((v) => !v)}
              title={isDriverOnline ? "Stop Driving" : "Start Driving"}
              className={`pointer-events-auto flex h-11 items-center gap-2 rounded-full px-4 text-xs font-bold shadow-lg transition cursor-pointer ${
                isDriverOnline
                  ? "bg-[#00B14F] text-white ring-2 ring-white hover:bg-[#009944]"
                  : "bg-red-500 text-white ring-2 ring-white hover:bg-red-600"
              }`}
            >
              <Radio className="h-4 w-4" />
              <span>{isDriverOnline ? "Stop Driving" : "Start Driving"}</span>
            </button>
          </>
        )}
      </div>

      {/* Floating Demand Heatmap Time-Slider Overlay (Clear Map View While Sliding) */}
      {isHeatmapSliderVisible && (
        <section
          aria-label="Demand Heatmap Time Controls"
          className="fixed bottom-3 left-3 right-3 z-50 rounded-2xl bg-white/95 backdrop-blur-md p-3.5 shadow-2xl ring-1 ring-slate-900/10 md:bottom-6 md:left-auto md:right-4 md:w-[360px] lg:w-[380px]"
        >
          {/* Header Row */}
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-600 ring-1 ring-orange-200/80">
                <Flame className="h-4 w-4" />
              </span>
              <div className="min-w-0 leading-tight">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-extrabold text-slate-900">
                    Demand Heatmap
                  </span>
                  <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-extrabold text-orange-700">
                    {DAY_LABELS[heatmapDay]} · {formatHourLabel(heatmapHour)}
                  </span>
                </div>
                <div className="text-[11px] font-medium text-slate-500 truncate">
                  {heatmapLoading
                    ? "Loading hotspot zones..."
                    : `${heatmapCells.length} active ${
                        heatmapCells.length === 1 ? "zone" : "zones"
                      }${activeDriverRoute ? ` on ${activeDriverRoute.code}` : ""}`}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setHeatmapPanelOpen(false)}
                title="Hide controls & keep heatmap on map"
                className="flex h-8 items-center gap-1 rounded-lg bg-emerald-50 px-2.5 text-[11px] font-bold text-[#00B14F] ring-1 ring-emerald-200 hover:bg-emerald-100 transition cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Done</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setHeatmapPanelOpen(false);
                  setShowHeatmap(false);
                }}
                title="Turn off Demand Heatmap"
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-500 hover:bg-red-50 hover:text-red-600 transition cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Compact 7-Day Selector */}
          <div className="grid grid-cols-7 gap-1 mb-3">
            {DAY_LABELS.map((label, dayIndex) => {
              const active = heatmapDay === dayIndex;
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => setHeatmapDay(dayIndex)}
                  className={`rounded-lg py-1.5 text-[11px] font-bold transition cursor-pointer ${
                    active
                      ? "bg-orange-500 text-white shadow-xs"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200/80"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {/* 24-Hour Time Scrubber */}
          <div>
            <input
              type="range"
              min={0}
              max={23}
              step={1}
              value={heatmapHour}
              onChange={(e) => setHeatmapHour(Number(e.target.value))}
              aria-label="Select hour of day"
              className="ejeeps-slider w-full cursor-pointer"
            />
            <div className="mt-1 flex items-center justify-between text-[10px] font-semibold text-slate-400">
              <span>12 AM</span>
              <span>6 AM</span>
              <span>12 PM</span>
              <span>6 PM</span>
              <span>11 PM</span>
            </div>
          </div>
        </section>
      )}

      {/* Responsive Control Surface (Desktop Floating Card / Mobile Bottom Sheet via SideMenu) */}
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
              setHeatmapPanelOpen(false);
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
        useDemoGps={useDemoGps}
        onToggleDemoGps={() => setUseDemoGps((v) => !v)}
        driver={driver}
        driverRouteId={driverRouteId}
        onChangeDriverRoute={setDriverRouteId}
        isDriverOnline={isDriverOnline}
        onToggleDriverOnline={() => setIsDriverOnline((v) => !v)}
        driverWsStatus={driverWsStatus}
        totalWaiting={totalWaiting}
        useSimulatedDrive={useSimulatedDrive}
        onToggleSimulatedDrive={() => setUseSimulatedDrive((v) => !v)}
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
          setShowHeatmap(false);
          onLogout();
        }}
      />
    </div>
  );
}
