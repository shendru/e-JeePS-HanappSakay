import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Flame,
  Loader2,
  LocateFixed,
  LogIn,
  LogOut,
  MapPin,
  Menu,
  Navigation,
  Power,
  Search,
  SlidersHorizontal,
  UserRound,
  X,
} from "lucide-react";
import PUVRoutes from "./PUVRoutes";
import {
  filterLocalPlaces,
  parseCoordinateInput,
  searchIliganPlaces,
} from "../services/geocoding";
import type { PlaceSuggestion } from "../services/geocoding";
import type {
  AppMode,
  ConnectionStatus,
  DriverProfile,
  RouteSummary,
} from "../types/transit";

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function formatHour(hour: number): string {
  const period = hour >= 12 ? "PM" : "AM";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:00 ${period}`;
}

interface SideMenuProps {
  mode: AppMode;
  isOpen: boolean;
  onToggleMenu: () => void;
  routes: RouteSummary[];
  activeRouteIds: number[];
  liveCountsByRoute: Record<number, number>;
  onToggleRoute: (route: RouteSummary, checked: boolean) => void;
  // Commuter trip planner + GPS
  destination: [number, number] | null;
  onSetDestination: (coords: [number, number] | null) => void;
  commuterStatusText: string;
  useDemoGps: boolean;
  onToggleDemoGps: () => void;
  // Driver controls
  driver: DriverProfile | null;
  driverRouteId: number | null;
  onChangeDriverRoute: (routeId: number) => void;
  isDriverOnline: boolean;
  onToggleDriverOnline: () => void;
  driverWsStatus: ConnectionStatus;
  totalWaiting: number;
  useSimulatedDrive: boolean;
  onToggleSimulatedDrive: () => void;
  wakeLockActive: boolean;
  driverNotice: string | null;
  // Heatmap controls (slider panel lives in MapView.tsx)
  showHeatmap: boolean;
  onToggleHeatmap: () => void;
  heatmapDay: number;
  onChangeHeatmapDay?: (day: number) => void;
  heatmapHour: number;
  onChangeHeatmapHour?: (hour: number) => void;
  heatmapLoading: boolean;
  heatmapCellCount: number;
  // Auth navigation
  onOpenAuth: () => void;
  onLogout: () => void;
}

export default function SideMenu({
  mode,
  isOpen,
  onToggleMenu,
  routes,
  activeRouteIds,
  liveCountsByRoute,
  onToggleRoute,
  destination,
  onSetDestination,
  commuterStatusText,
  useDemoGps,
  onToggleDemoGps,
  driver,
  driverRouteId,
  onChangeDriverRoute,
  isDriverOnline,
  onToggleDriverOnline,
  driverWsStatus,
  totalWaiting,
  useSimulatedDrive,
  onToggleSimulatedDrive,
  wakeLockActive,
  driverNotice,
  showHeatmap,
  onToggleHeatmap,
  heatmapDay,
  heatmapHour,
  heatmapLoading,
  heatmapCellCount,
  onOpenAuth,
  onLogout,
}: SideMenuProps) {
  const [to, setTo] = useState("");
  const [selectedLabel, setSelectedLabel] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [searchError, setSearchError] = useState<string | null>(null);

  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const skipNextFetchRef = useRef(false);

  // Close autocomplete dropdown when clicking outside the search box
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        searchBoxRef.current &&
        !searchBoxRef.current.contains(event.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Debounced live autocomplete search for Iligan City places
  useEffect(() => {
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }

    const trimmed = to.trim();
    if (!trimmed || parseCoordinateInput(trimmed)) {
      setSuggestions([]);
      setIsSearching(false);
      setActiveIndex(-1);
      return;
    }

    // Show local Iligan transit matches immediately (0ms)
    const instantLocal = filterLocalPlaces(trimmed);
    setSuggestions(instantLocal);
    setActiveIndex(instantLocal.length > 0 ? 0 : -1);

    if (trimmed.length < 2) {
      setIsSearching(false);
      return;
    }

    const controller = new AbortController();
    setIsSearching(true);

    const timer = window.setTimeout(async () => {
      try {
        const results = await searchIliganPlaces(trimmed, controller.signal);
        if (!controller.signal.aborted) {
          setSuggestions(results);
          setActiveIndex(results.length > 0 ? 0 : -1);
          setIsSearching(false);
        }
      } catch {
        if (!controller.signal.aborted) {
          setIsSearching(false);
        }
      }
    }, 280);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [to]);

  const collapseOnMobile = () => {
    if (typeof window !== "undefined" && window.innerWidth < 768 && isOpen) {
      onToggleMenu();
    }
  };

  const applySelectedPlace = (place: PlaceSuggestion) => {
    skipNextFetchRef.current = true;
    setTo(place.name);
    setSelectedLabel(place.name);
    setSuggestions([]);
    setDropdownOpen(false);
    setActiveIndex(-1);
    setSearchError(null);
    onSetDestination(place.coords);
    collapseOnMobile();
  };

  const handleClearDestination = () => {
    skipNextFetchRef.current = true;
    setTo("");
    setSelectedLabel(null);
    setSuggestions([]);
    setDropdownOpen(false);
    setActiveIndex(-1);
    setSearchError(null);
    onSetDestination(null);
  };

  const handleSearch = async () => {
    setSearchError(null);
    const trimmed = to.trim();
    if (!trimmed) {
      setSearchError("Type a destination in Iligan City");
      return;
    }

    // 1. Direct coordinate entry still works ("lng, lat" or "lat, lng")
    const parsedCoords = parseCoordinateInput(trimmed);
    if (parsedCoords) {
      setSelectedLabel(trimmed);
      setDropdownOpen(false);
      onSetDestination(parsedCoords);
      collapseOnMobile();
      return;
    }

    // 2. Pick highlighted or top dropdown suggestion if available
    if (suggestions.length > 0) {
      const picked =
        activeIndex >= 0 && activeIndex < suggestions.length
          ? suggestions[activeIndex]
          : suggestions[0];
      applySelectedPlace(picked);
      return;
    }

    // 3. Otherwise perform a one-shot search and plot the top Iligan match
    setIsSearching(true);
    try {
      const results = await searchIliganPlaces(trimmed);
      setIsSearching(false);
      if (results.length > 0) {
        applySelectedPlace(results[0]);
      } else {
        setSearchError(
          "No matching place found in Iligan City. Try a landmark or barangay.",
        );
      }
    } catch {
      setIsSearching(false);
      setSearchError("Location search is currently unavailable. Try again.");
    }
  };

  const handleQuickLandmark = (name: string, coords: [number, number]) => {
    skipNextFetchRef.current = true;
    setTo(name);
    setSelectedLabel(name);
    setSuggestions([]);
    setDropdownOpen(false);
    setActiveIndex(-1);
    setSearchError(null);
    onSetDestination(coords);
    collapseOnMobile();
  };

  return (
    <>
      {/* Desktop-Only Floating Reopen Button when side panel is collapsed */}
      {!isOpen && (
        <button
          type="button"
          aria-label="Open menu panel"
          onClick={onToggleMenu}
          className="hidden md:flex fixed top-4 left-4 z-40 h-11 w-11 items-center justify-center rounded-full bg-white text-slate-800 shadow-lg ring-1 ring-slate-900/10 hover:bg-emerald-50 hover:text-[#00B14F] transition cursor-pointer"
        >
          <Menu className="h-5 w-5" />
        </button>
      )}

      {/* Responsive Container: Mobile Bottom Sheet (< md) -> Desktop Floating Side Card (md+) */}
      <aside
        className={`fixed inset-x-0 bottom-0 z-40 flex flex-col bg-white text-slate-900 rounded-t-3xl shadow-[0_-12px_36px_-8px_rgba(15,23,42,0.22)] ring-1 ring-slate-900/5 transition-all duration-300 md:inset-x-auto md:top-4 md:bottom-4 md:left-4 md:w-[380px] md:h-auto md:max-h-none md:rounded-2xl md:shadow-2xl ${
          isOpen
            ? "h-[76dvh] max-h-[82dvh] md:translate-x-0 md:opacity-100"
            : "h-auto md:-translate-x-[420px] md:opacity-0 md:pointer-events-none"
        }`}
      >
        {/* Mobile Drag Handle Bar */}
        <button
          type="button"
          aria-label={isOpen ? "Collapse sheet" : "Expand sheet"}
          onClick={onToggleMenu}
          className="flex w-full flex-col items-center pt-2.5 pb-1.5 cursor-pointer md:hidden"
        >
          <span className="h-1.5 w-11 rounded-full bg-slate-300" />
        </button>

        {/* Mobile Collapsed Peek Bar (Grab "Where to?" / Driver Live Bar) */}
        {!isOpen && (
          <div className="px-4 pb-4 pt-1 md:hidden">
            {mode === "commuter" ? (
              <button
                type="button"
                onClick={onToggleMenu}
                className="flex w-full items-center gap-3 rounded-2xl bg-slate-100 hover:bg-slate-200/80 px-4 py-3 text-left transition cursor-pointer"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#00B14F]/15 text-[#00B14F]">
                  <Search className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-slate-900 truncate">
                    {destination
                      ? selectedLabel
                        ? `Trip to ${selectedLabel}`
                        : "Trip plotted on map"
                      : "Where to in Iligan?"}
                  </div>
                  <div className="text-[11px] font-medium text-slate-500 truncate">
                    {activeRouteIds.length > 0
                      ? `${activeRouteIds.length} ${
                          activeRouteIds.length === 1 ? "route" : "routes"
                        } active · Tap for routes & planner`
                      : "Tap to toggle jeepney routes or plan a trip"}
                  </div>
                </div>
                <ChevronUp className="h-5 w-5 shrink-0 text-slate-400" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onToggleMenu}
                className="flex w-full items-center justify-between gap-3 rounded-2xl bg-slate-100 hover:bg-slate-200/80 px-4 py-3 text-left transition cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                      isDriverOnline
                        ? "bg-blue-100 text-[#2563EB]"
                        : "bg-slate-200 text-slate-600"
                    }`}
                  >
                    <UserRound className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900">
                      {totalWaiting} waiting{" "}
                      {totalWaiting === 1 ? "commuter" : "commuters"}
                    </div>
                    <div className="text-[11px] font-medium text-slate-500 truncate">
                      {isDriverOnline
                        ? "Online · Tap for route & drive controls"
                        : "Offline · Tap to start driving"}
                    </div>
                  </div>
                </div>
                <ChevronUp className="h-5 w-5 shrink-0 text-slate-400" />
              </button>
            )}
          </div>
        )}

        {/* Panel Header (Desktop Always / Mobile When Expanded) */}
        <div
          className={`items-center justify-between px-5 py-3.5 border-b border-slate-100 shrink-0 ${
            isOpen ? "flex" : "hidden md:flex"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#00B14F] text-white shadow-sm">
              <MapPin className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-extrabold tracking-tight text-slate-900 leading-tight">
                e-JeePS
              </h1>
              <p className="text-[11px] font-medium text-slate-500 truncate">
                {mode === "driver" && driver
                  ? `Driver · ${driver.plate_number}`
                  : "Iligan City Live Transit"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                mode === "driver"
                  ? "bg-emerald-50 text-[#00B14F] ring-1 ring-emerald-200"
                  : "bg-sky-50 text-sky-700 ring-1 ring-sky-200"
              }`}
            >
              {mode === "driver" ? "Partner" : "Commuter"}
            </span>

            {/* Collapse Button (ChevronLeft on desktop, ChevronDown on mobile) */}
            <button
              type="button"
              aria-label="Collapse panel"
              onClick={onToggleMenu}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200 transition cursor-pointer"
            >
              <ChevronLeft className="hidden md:block h-4 w-4" />
              <ChevronDown className="md:hidden h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Panel Body */}
        <div
          className={`flex-1 overflow-y-auto px-4 py-4 space-y-5 ${
            isOpen ? "block" : "hidden md:block"
          }`}
        >
          {mode === "commuter" ? (
            <>
              {/* Grab-Style Origin -> Destination "Plan Your Trip" Card */}
              <section className="rounded-2xl bg-slate-50 p-3.5 ring-1 ring-slate-200/80 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Plan Your Trip
                  </h2>
                  {destination && (
                    <button
                      type="button"
                      onClick={handleClearDestination}
                      className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-600 hover:bg-red-100 transition cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                      Clear
                    </button>
                  )}
                </div>

                <div className="flex gap-3">
                  {/* Vertical Route Connector */}
                  <div className="flex flex-col items-center pt-2.5 pb-2.5 shrink-0">
                    <span className="h-3 w-3 rounded-full bg-[#00B14F] ring-4 ring-emerald-100" />
                    <span className="my-1 flex-1 w-0.5 border-l-2 border-dashed border-slate-300" />
                    <span className="h-3 w-3 rounded-full bg-orange-500 ring-4 ring-orange-100" />
                  </div>

                  {/* Origin & Destination Inputs */}
                  <div className="flex-1 space-y-2 min-w-0">
                    <div className="rounded-xl bg-white px-3 py-2 ring-1 ring-slate-200/80">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Pickup
                      </div>
                      <div className="text-xs font-bold text-slate-800 truncate">
                        Your Current Location
                      </div>
                    </div>

                    {/* Live Place Autocomplete Box */}
                    <div ref={searchBoxRef} className="relative">
                      <input
                        type="text"
                        role="combobox"
                        aria-expanded={dropdownOpen && suggestions.length > 0}
                        aria-autocomplete="list"
                        placeholder="Where to in Iligan? (e.g. MSU-IIT)"
                        value={to}
                        onFocus={() => {
                          if (to.trim().length > 0) setDropdownOpen(true);
                        }}
                        onChange={(e) => {
                          setTo(e.target.value);
                          setSelectedLabel(null);
                          setSearchError(null);
                          setDropdownOpen(true);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "ArrowDown") {
                            e.preventDefault();
                            if (suggestions.length > 0) {
                              setDropdownOpen(true);
                              setActiveIndex((prev) =>
                                prev < suggestions.length - 1 ? prev + 1 : 0,
                              );
                            }
                          } else if (e.key === "ArrowUp") {
                            e.preventDefault();
                            if (suggestions.length > 0) {
                              setDropdownOpen(true);
                              setActiveIndex((prev) =>
                                prev > 0 ? prev - 1 : suggestions.length - 1,
                              );
                            }
                          } else if (e.key === "Escape") {
                            setDropdownOpen(false);
                          } else if (e.key === "Enter") {
                            e.preventDefault();
                            void handleSearch();
                          }
                        }}
                        className="w-full rounded-xl bg-white pl-3 pr-9 py-2.5 text-sm font-medium text-slate-900 placeholder:text-slate-400 ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-[#00B14F] transition"
                      />

                      {/* Inline Loading Spinner or Clear Text Button */}
                      <div className="absolute inset-y-0 right-2.5 flex items-center">
                        {isSearching ? (
                          <Loader2 className="h-4 w-4 animate-spin text-[#00B14F]" />
                        ) : to ? (
                          <button
                            type="button"
                            aria-label="Clear search"
                            onClick={handleClearDestination}
                            className="rounded-full p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        ) : (
                          <Search className="h-4 w-4 text-slate-400 pointer-events-none" />
                        )}
                      </div>

                      {/* Autocomplete Suggestions Dropdown */}
                      {dropdownOpen &&
                        (suggestions.length > 0 ||
                          (isSearching && to.trim().length >= 2)) && (
                          <div
                            role="listbox"
                            className="absolute left-0 right-0 top-full z-50 mt-1.5 max-h-60 overflow-y-auto rounded-xl bg-white py-1 shadow-xl ring-1 ring-slate-900/10"
                          >
                            {suggestions.length === 0 && isSearching ? (
                              <div className="flex items-center gap-2 px-3 py-2.5 text-xs font-medium text-slate-500">
                                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#00B14F]" />
                                <span>Searching Iligan City...</span>
                              </div>
                            ) : (
                              suggestions.map((place, index) => {
                                const isActive = index === activeIndex;
                                return (
                                  <button
                                    key={place.id}
                                    type="button"
                                    role="option"
                                    aria-selected={isActive}
                                    onMouseEnter={() => setActiveIndex(index)}
                                    onMouseDown={(e) => {
                                      // Prevent input blur before selection fires
                                      e.preventDefault();
                                      applySelectedPlace(place);
                                    }}
                                    className={`flex w-full items-start gap-2.5 px-3 py-2 text-left transition cursor-pointer ${
                                      isActive
                                        ? "bg-emerald-50 text-slate-900"
                                        : "hover:bg-slate-50 text-slate-800"
                                    }`}
                                  >
                                    <span
                                      className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                                        place.source === "preset"
                                          ? "bg-orange-100 text-orange-600"
                                          : "bg-emerald-100 text-[#00B14F]"
                                      }`}
                                    >
                                      <MapPin className="h-3.5 w-3.5" />
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <div className="text-xs font-bold text-slate-900 truncate">
                                        {place.name}
                                      </div>
                                      <div className="text-[11px] text-slate-500 truncate">
                                        {place.subtitle}
                                      </div>
                                    </div>
                                  </button>
                                );
                              })
                            )}
                          </div>
                        )}
                    </div>
                  </div>
                </div>

                {/* Quick Landmark Pills */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-slate-400 mr-0.5">
                    Popular:
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      handleQuickLandmark("MSU-IIT", [124.24351, 8.24158])
                    }
                    className="rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-emerald-50 hover:text-[#00B14F] hover:ring-emerald-200 transition cursor-pointer"
                  >
                    MSU-IIT
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleQuickLandmark(
                        "Robinsons Place Iligan",
                        [124.2409, 8.2181],
                      )
                    }
                    className="rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-emerald-50 hover:text-[#00B14F] hover:ring-emerald-200 transition cursor-pointer"
                  >
                    Robinsons
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleQuickLandmark(
                        "Gaisano Mall Iligan",
                        [124.24139, 8.23075],
                      )
                    }
                    className="rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-emerald-50 hover:text-[#00B14F] hover:ring-emerald-200 transition cursor-pointer"
                  >
                    Gaisano
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleQuickLandmark(
                        "Iligan City Hospital",
                        [124.2545, 8.2267],
                      )
                    }
                    className="rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-emerald-50 hover:text-[#00B14F] hover:ring-emerald-200 transition cursor-pointer"
                  >
                    City Hospital
                  </button>
                </div>

                {searchError && (
                  <p className="text-xs font-medium text-red-600">
                    {searchError}
                  </p>
                )}

                <button
                  type="button"
                  onClick={() => void handleSearch()}
                  disabled={isSearching}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#00B14F] hover:bg-[#009944] disabled:opacity-60 py-2.5 px-4 text-sm font-bold text-white shadow-sm transition cursor-pointer"
                >
                  {isSearching ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Navigation className="h-4 w-4" />
                  )}
                  Search Shortest Route
                </button>
              </section>

              {/* Iligan City Jeepney Routes List */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Iligan Jeepney Routes
                  </h2>
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-[#00B14F]">
                    {activeRouteIds.length} selected
                  </span>
                </div>

                <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200/80 divide-y divide-slate-100">
                  {routes.map((route) => {
                    const isOn = activeRouteIds.includes(route.id);
                    const liveCount =
                      isOn && route.id in liveCountsByRoute
                        ? liveCountsByRoute[route.id]
                        : route.active_jeepneys;
                    return (
                      <PUVRoutes
                        key={route.id}
                        route={route}
                        isOn={isOn}
                        liveCount={liveCount}
                        onToggle={onToggleRoute}
                      />
                    );
                  })}
                </div>
              </section>

              {/* Anonymous GPS Status & Demo Toggle */}
              <section className="rounded-2xl bg-slate-50 p-3.5 ring-1 ring-slate-200/80 space-y-2.5">
                <div className="flex items-start gap-2 text-xs font-medium text-slate-600">
                  <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#00B14F]" />
                  <span>{commuterStatusText}</span>
                </div>
                <button
                  type="button"
                  onClick={onToggleDemoGps}
                  className={`flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-bold transition cursor-pointer ${
                    useDemoGps
                      ? "bg-[#00B14F] text-white shadow-sm"
                      : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"
                  }`}
                >
                  <LocateFixed className="h-3.5 w-3.5" />
                  {useDemoGps ? "Demo Iligan GPS: ON" : "Use Demo Iligan GPS"}
                </button>
              </section>
            </>
          ) : (
            /* Driver Partner Controls (Grab Driver Style) */
            <div className="space-y-4">
              {/* Active Route Selector */}
              <section className="rounded-2xl bg-slate-50 p-3.5 ring-1 ring-slate-200/80 space-y-3">
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Active Route
                  </label>
                  <select
                    value={driverRouteId ?? ""}
                    onChange={(e) =>
                      onChangeDriverRoute(Number(e.target.value))
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00B14F]"
                  >
                    {routes.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.code} — {r.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Primary Start / Stop Driving Button */}
                <button
                  type="button"
                  onClick={onToggleDriverOnline}
                  className={`flex w-full items-center justify-center gap-2 rounded-xl py-3 px-4 text-sm font-bold text-white shadow-sm transition cursor-pointer ${
                    isDriverOnline
                      ? "bg-[#00B14F] hover:bg-[#009944]"
                      : "bg-red-500 hover:bg-red-600"
                  }`}
                >
                  <Power className="h-4 w-4" />
                  {isDriverOnline ? "Stop Driving" : "Start Driving"}
                </button>
              </section>

              {/* Live Metrics Grid */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-2xl bg-slate-50 p-3.5 ring-1 ring-slate-200/80">
                  <div className="text-[11px] font-semibold text-slate-500">
                    Waiting Now
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-xl font-extrabold text-slate-900">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-blue-100 text-[#2563EB]">
                      <UserRound className="h-4 w-4" />
                    </span>
                    <span>{totalWaiting}</span>
                  </div>
                </div>

                <div className="rounded-2xl bg-slate-50 p-3.5 ring-1 ring-slate-200/80 flex flex-col justify-between">
                  <div className="text-[11px] font-semibold text-slate-500">
                    Telemetry
                  </div>
                  <div className="mt-1">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold capitalize ${
                        isDriverOnline
                          ? "bg-emerald-100 text-[#00B14F]"
                          : "bg-slate-200 text-slate-600"
                      }`}
                    >
                      <span
                        className={`h-2 w-2 rounded-full ${
                          isDriverOnline
                            ? "bg-[#00B14F] animate-pulse"
                            : "bg-slate-400"
                        }`}
                      />
                      {isDriverOnline ? driverWsStatus : "offline"}
                    </span>
                  </div>
                </div>
              </div>

              {/* Wake Lock Warning */}
              {isDriverOnline && (
                <div className="flex items-start gap-2.5 rounded-2xl bg-amber-50 p-3 ring-1 ring-amber-200 text-xs font-medium text-amber-900">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                  <span>
                    Keep screen active while driving.{" "}
                    {wakeLockActive ? "(Wake Lock active)" : ""}
                  </span>
                </div>
              )}

              {driverNotice && (
                <div className="rounded-2xl bg-slate-100 p-3 text-xs font-medium text-slate-700 ring-1 ring-slate-200">
                  {driverNotice}
                </div>
              )}

              {/* Desktop Route Drive Simulator Switch */}
              <label className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50 p-3.5 ring-1 ring-slate-200/80 cursor-pointer">
                <div>
                  <div className="text-xs font-bold text-slate-900">
                    Simulate Route Drive
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Test GPS telemetry on desktop
                  </div>
                </div>
                <div className="relative inline-flex items-center shrink-0">
                  <input
                    type="checkbox"
                    checked={useSimulatedDrive}
                    onChange={onToggleSimulatedDrive}
                    className="sr-only peer"
                  />
                  <div className="h-6 w-11 rounded-full bg-slate-300 peer-checked:bg-[#00B14F] transition after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-all peer-checked:after:translate-x-full" />
                </div>
              </label>

              {/* Single Demand Heatmap Action Button (Opens Floating Slider Overlay on Map) */}
              <button
                type="button"
                onClick={onToggleHeatmap}
                className={`flex w-full items-center justify-between gap-3 rounded-2xl p-3.5 text-left transition cursor-pointer ${
                  showHeatmap
                    ? "bg-orange-50 ring-1 ring-orange-300 hover:bg-orange-100/80"
                    : "bg-slate-50 ring-1 ring-slate-200/80 hover:bg-orange-50/60 hover:ring-orange-200"
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition ${
                      showHeatmap
                        ? "bg-orange-500 text-white shadow-sm"
                        : "bg-orange-100 text-orange-600"
                    }`}
                  >
                    <Flame className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900">
                      Demand Heatmap
                    </div>
                    <div className="text-[11px] font-medium text-slate-500 truncate">
                      {showHeatmap
                        ? `${DAY_LABELS[heatmapDay]} · ${formatHour(heatmapHour)} · ${
                            heatmapLoading
                              ? "Loading..."
                              : `${heatmapCellCount} ${
                                  heatmapCellCount === 1 ? "zone" : "zones"
                                }`
                          }`
                        : "View peak waiting zones by day & hour"}
                    </div>
                  </div>
                </div>

                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                    showHeatmap
                      ? "bg-orange-500 text-white"
                      : "bg-white text-slate-700 ring-1 ring-slate-200"
                  }`}
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  <span>{showHeatmap ? "Adjust" : "Open"}</span>
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Sticky Panel Footer */}
        <div
          className={`p-4 border-t border-slate-100 bg-white/95 shrink-0 md:rounded-b-2xl ${
            isOpen ? "block" : "hidden md:block"
          }`}
        >
          {mode === "commuter" ? (
            <button
              type="button"
              onClick={onOpenAuth}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 hover:bg-slate-800 py-2.5 px-4 text-sm font-bold text-white transition cursor-pointer"
            >
              <LogIn className="h-4 w-4 text-[#00B14F]" />
              Driver Partner Login
            </button>
          ) : (
            <button
              type="button"
              onClick={onLogout}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-100 hover:bg-red-50 hover:text-red-600 py-2.5 px-4 text-sm font-bold text-slate-700 transition cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
              Sign Out
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
