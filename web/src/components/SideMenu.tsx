import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Flame,
  Loader2,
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

function getDriverDisplayName(driver: DriverProfile | null): string {
  if (!driver) return "Partner";
  const profile = driver as DriverProfile & {
    username?: string;
    full_name?: string;
    name?: string;
  };
  return (
    profile.username || profile.full_name || profile.name || driver.plate_number
  );
}

/** Matching front-facing jeepney emblem from AuthView */
function JeepneyEmblem() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="#2BE4A7"
      stroke="#ffffff"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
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
  );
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
  // Driver controls
  driver: DriverProfile | null;
  driverRouteId: number | null;
  onChangeDriverRoute: (routeId: number) => void;
  isDriverOnline: boolean;
  onToggleDriverOnline: () => void;
  driverWsStatus: ConnectionStatus;
  totalWaiting: number;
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
  driver,
  driverRouteId,
  onChangeDriverRoute,
  isDriverOnline,
  onToggleDriverOnline,
  driverWsStatus,
  totalWaiting,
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

  const driverDisplayName = getDriverDisplayName(driver);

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

    const parsedCoords = parseCoordinateInput(trimmed);
    if (parsedCoords) {
      setSelectedLabel(trimmed);
      setDropdownOpen(false);
      onSetDestination(parsedCoords);
      collapseOnMobile();
      return;
    }

    if (suggestions.length > 0) {
      const picked =
        activeIndex >= 0 && activeIndex < suggestions.length
          ? suggestions[activeIndex]
          : suggestions[0];
      applySelectedPlace(picked);
      return;
    }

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
      {/* Desktop-Only Floating Reopen Button */}
      {!isOpen && (
        <button
          type="button"
          aria-label="Open menu panel"
          onClick={onToggleMenu}
          className="hidden md:flex fixed top-4 left-4 z-40 h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-[#0B1528] to-[#0E3F4A] text-[#2BE4A7] shadow-lg ring-1 ring-white/15 hover:scale-105 transition cursor-pointer"
        >
          <Menu className="h-5 w-5" />
        </button>
      )}

      {/* AuthView-Style Elevated Card Container (Gradient Banner + Overlapping White Sheet) */}
      <aside
        className={`fixed inset-x-0 bottom-0 z-40 flex flex-col overflow-hidden bg-white text-slate-900 rounded-t-3xl shadow-[0_-10px_30px_rgba(11,21,40,0.16)] ring-1 ring-slate-900/5 transition-all duration-300 md:inset-x-auto md:top-4 md:bottom-4 md:left-4 md:w-[388px] md:h-auto md:max-h-none md:rounded-3xl md:shadow-2xl md:ring-1 md:ring-slate-900/5 ${
          isOpen
            ? "h-[80dvh] max-h-[85dvh] md:translate-x-0 md:opacity-100"
            : "h-auto md:-translate-x-[430px] md:opacity-0 md:pointer-events-none"
        }`}
      >
        {/* Mobile Collapsed Peek Sheet */}
        {!isOpen && (
          <div className="bg-white md:hidden">
            <button
              type="button"
              aria-label="Expand sheet"
              onClick={onToggleMenu}
              className="flex w-full flex-col items-center pt-2.5 pb-1.5 cursor-pointer"
            >
              <span className="h-1.5 w-11 rounded-full bg-slate-200" />
            </button>

            <div className="px-4 pb-4 pt-1">
              {mode === "commuter" ? (
                <button
                  type="button"
                  onClick={onToggleMenu}
                  className="group flex w-full items-center justify-between gap-3 rounded-2xl bg-teal-50/80 p-3.5 text-left ring-1 ring-teal-200/90 hover:bg-teal-50 transition cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0B1528] to-[#0E3F4A] text-[#2BE4A7] shadow-sm">
                      <Search className="h-4 w-4 stroke-[2.5]" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-extrabold text-slate-900 truncate">
                        {destination
                          ? selectedLabel
                            ? `Trip to ${selectedLabel}`
                            : "Trip plotted on map"
                          : "Where to in Iligan?"}
                      </div>
                      <div className="text-xs font-medium text-slate-600 truncate">
                        {activeRouteIds.length > 0
                          ? `${activeRouteIds.length} ${
                              activeRouteIds.length === 1 ? "route" : "routes"
                            } active · Tap for routes & planner`
                          : "Tap to toggle jeepney routes or plan a trip"}
                      </div>
                    </div>
                  </div>
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-[#0B1528] shadow-xs">
                    <ChevronUp className="h-4 w-4" />
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onToggleMenu}
                  className="group flex w-full items-center justify-between gap-3 rounded-2xl bg-teal-50/80 p-3.5 text-left ring-1 ring-teal-200/90 hover:bg-teal-50 transition cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl shadow-sm ${
                        isDriverOnline
                          ? "bg-gradient-to-br from-[#0B1528] to-[#0E3F4A] text-[#2BE4A7]"
                          : "bg-slate-200 text-slate-600"
                      }`}
                    >
                      <UserRound className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-extrabold text-slate-900">
                        {totalWaiting} waiting{" "}
                        {totalWaiting === 1 ? "commuter" : "commuters"}
                      </div>
                      <div className="text-xs font-medium text-slate-600 truncate">
                        {isDriverOnline
                          ? "Online · Tap for route & drive controls"
                          : "Offline · Tap to start driving"}
                      </div>
                    </div>
                  </div>
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-[#0B1528] shadow-xs">
                    <ChevronUp className="h-4 w-4" />
                  </span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* AuthView-Style Gradient Brand Header (with subtle decorative rings) */}
        <section
          className={`relative shrink-0 overflow-hidden bg-gradient-to-br from-[#0B1528] via-[#102642] to-[#0E434D] px-5 pt-3 pb-8 text-white md:pt-5 ${
            isOpen ? "block" : "hidden md:block"
          }`}
        >
          {/* Subtle decorative rings matching AuthView */}
          <div className="pointer-events-none absolute -top-12 -right-12 h-36 w-36 rounded-full bg-[#2BE4A7]/12" />
          <div className="pointer-events-none absolute -bottom-16 -left-10 h-36 w-36 rounded-full bg-white/5" />

          {/* Mobile Drag Handle inside Banner */}
          <button
            type="button"
            aria-label="Collapse sheet"
            onClick={onToggleMenu}
            className="relative z-10 mb-2.5 flex w-full justify-center cursor-pointer md:hidden"
          >
            <span className="h-1.5 w-11 rounded-full bg-white/30" />
          </button>

          <div className="relative z-10 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 backdrop-blur-sm ring-1 ring-white/20 shadow-sm">
                <JeepneyEmblem />
              </div>
              <div className="min-w-0">
                {mode === "driver" ? (
                  <>
                    <h1 className="text-base font-extrabold tracking-tight leading-tight text-white truncate">
                      {driverDisplayName}
                    </h1>
                    <p className="mt-0.5 text-[11px] font-medium text-teal-100/80 truncate">
                      {driver && driverDisplayName !== driver.plate_number
                        ? `Plate · ${driver.plate_number}`
                        : "Iligan Driver Partner"}
                    </p>
                  </>
                ) : (
                  <>
                    <h1 className="text-base font-extrabold tracking-tight leading-tight text-white truncate">
                      e-JeePS
                    </h1>
                    <p className="mt-0.5 text-[11px] font-medium text-teal-100/80 truncate">
                      Routes &amp; Trip Planner
                    </p>
                  </>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#2BE4A7]/15 px-2.5 py-1 text-[11px] font-bold text-[#2BE4A7] ring-1 ring-[#2BE4A7]/30">
                <span className="h-1.5 w-1.5 rounded-full bg-[#2BE4A7] animate-pulse" />
                {mode === "driver" ? "Partner" : "Commuter"}
              </span>

              <button
                type="button"
                aria-label="Collapse panel"
                onClick={onToggleMenu}
                className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20 transition cursor-pointer"
              >
                <ChevronLeft className="hidden md:block h-4 w-4" />
                <ChevronDown className="md:hidden h-4 w-4" />
              </button>
            </div>
          </div>
        </section>

        {/* Overlapping White Content Sheet (signature AuthView curve & shadow) */}
        <div
          className={`relative z-10 -mt-4 flex-1 overflow-y-auto rounded-t-3xl bg-white px-5 pt-5 pb-6 shadow-[0_-8px_24px_rgba(0,0,0,0.1)] space-y-5 ${
            isOpen ? "block" : "hidden md:block"
          }`}
        >
          {mode === "commuter" ? (
            <>
              {/* Plan Your Trip — AuthView-Style Clean Form Section */}
              <section className="space-y-3.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-teal-50 text-[#0D9488] ring-1 ring-teal-200/80">
                      <Navigation className="h-3.5 w-3.5" />
                    </span>
                    <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                      Plan Your Trip
                    </h2>
                  </div>
                  {destination && (
                    <button
                      type="button"
                      onClick={handleClearDestination}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-200 transition cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                      Clear
                    </button>
                  )}
                </div>

                <div className="flex gap-3">
                  {/* Vertical Route Connector */}
                  <div className="flex flex-col items-center pt-3 pb-3 shrink-0">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#0D9488] ring-4 ring-teal-100" />
                    <span className="my-1 flex-1 w-0.5 border-l-2 border-dashed border-slate-200" />
                    <span className="h-2.5 w-2.5 rounded-full bg-[#0B1528] ring-4 ring-slate-100" />
                  </div>

                  {/* Origin & Destination Fields */}
                  <div className="flex-1 space-y-2.5 min-w-0">
                    <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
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
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-3.5 pr-9 py-2.5 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#2BE4A7]/25 transition"
                      />

                      <div className="absolute inset-y-0 right-3 flex items-center">
                        {isSearching ? (
                          <Loader2 className="h-4 w-4 animate-spin text-[#0D9488]" />
                        ) : to ? (
                          <button
                            type="button"
                            aria-label="Clear search"
                            onClick={handleClearDestination}
                            className="rounded-full p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 transition cursor-pointer"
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
                                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0D9488]" />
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
                                      e.preventDefault();
                                      applySelectedPlace(place);
                                    }}
                                    className={`flex w-full items-start gap-2.5 px-3 py-2 text-left transition cursor-pointer ${
                                      isActive
                                        ? "bg-teal-50 text-slate-900"
                                        : "hover:bg-slate-50 text-slate-900"
                                    }`}
                                  >
                                    <span
                                      className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
                                        place.source === "preset"
                                          ? "bg-[#0B1528] text-[#2BE4A7]"
                                          : "bg-teal-100 text-[#0D9488]"
                                      }`}
                                    >
                                      <MapPin className="h-3.5 w-3.5" />
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <div className="text-xs font-bold text-slate-900 truncate">
                                        {place.name}
                                      </div>
                                      <div className="text-[11px] font-medium text-slate-500 truncate">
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
                  <span className="text-[11px] font-semibold text-slate-400 mr-0.5">
                    Popular:
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      handleQuickLandmark("MSU-IIT", [124.24351, 8.24158])
                    }
                    className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-teal-50 hover:text-[#0D9488] hover:ring-1 hover:ring-teal-200 transition cursor-pointer"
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
                    className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-teal-50 hover:text-[#0D9488] hover:ring-1 hover:ring-teal-200 transition cursor-pointer"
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
                    className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-teal-50 hover:text-[#0D9488] hover:ring-1 hover:ring-teal-200 transition cursor-pointer"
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
                    className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-teal-50 hover:text-[#0D9488] hover:ring-1 hover:ring-teal-200 transition cursor-pointer"
                  >
                    City Hospital
                  </button>
                </div>

                {searchError && (
                  <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs font-semibold text-red-700">
                    {searchError}
                  </div>
                )}

                {/* Primary CTA matching AuthView Submit Button */}
                <button
                  type="button"
                  onClick={() => void handleSearch()}
                  disabled={isSearching}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#0B1528] to-[#0E3F4A] hover:from-[#12223D] hover:to-[#11525E] disabled:opacity-60 py-3 px-4 text-sm font-bold text-white shadow-sm transition cursor-pointer"
                >
                  {isSearching ? (
                    <Loader2 className="h-4 w-4 animate-spin text-[#2BE4A7]" />
                  ) : (
                    <Navigation className="h-4 w-4 text-[#2BE4A7]" />
                  )}
                  Search Shortest Route
                </button>
              </section>

              {/* AuthView-Style Centered Section Divider */}
              <div className="relative flex items-center justify-center">
                <div className="w-full border-t border-slate-200" />
                <span className="shrink-0 bg-white px-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Iligan Jeepney Routes · {activeRouteIds.length} active
                </span>
                <div className="w-full border-t border-slate-200" />
              </div>

              {/* Clean Routes Container */}
              <section>
                <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200/90 divide-y divide-slate-100">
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

              {/* Subtle Status Bar (mirrors AuthView's bottom helper strip) */}
              <section className="rounded-xl bg-slate-50 px-3.5 py-2.5 ring-1 ring-slate-200/80">
                <div className="flex items-center gap-2.5 text-xs font-semibold text-slate-600">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[#0D9488] ring-4 ring-teal-100" />
                  <span>{commuterStatusText}</span>
                </div>
              </section>

              {/* AuthView-Style Quick-Entry Card for Driver Login */}
              <section>
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="group flex w-full items-center justify-between gap-3 rounded-2xl bg-teal-50/80 p-4 text-left ring-1 ring-teal-200/90 hover:bg-teal-100/70 transition cursor-pointer"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0B1528] to-[#0E3F4A] text-[#2BE4A7] shadow-sm">
                      <LogIn className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-extrabold text-slate-900">
                        Driving a jeepney?
                      </div>
                      <div className="text-xs font-medium text-slate-600 truncate">
                        Back to Login / Driver Mode
                      </div>
                    </div>
                  </div>
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-[#0B1528] shadow-xs group-hover:translate-x-0.5 transition">
                    <ArrowRight className="h-4 w-4" />
                  </span>
                </button>
              </section>
            </>
          ) : (
            /* Driver Partner Controls — AuthView-Inspired Elevated White Layout */
            <>
              {/* Active Route & Primary Shift Control */}
              <section className="space-y-3.5">
                <div>
                  <label
                    htmlFor="driver-active-route"
                    className="block text-xs font-bold text-slate-600 mb-1.5"
                  >
                    Active Route
                  </label>
                  <select
                    id="driver-active-route"
                    value={driverRouteId ?? ""}
                    onChange={(e) =>
                      onChangeDriverRoute(Number(e.target.value))
                    }
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#2BE4A7]/25 transition"
                  >
                    {routes.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.code} — {r.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Primary Start / Stop Driving CTA */}
                <button
                  type="button"
                  onClick={onToggleDriverOnline}
                  className={`flex w-full items-center justify-center gap-2 rounded-xl py-3 px-4 text-sm font-bold shadow-sm transition cursor-pointer ${
                    isDriverOnline
                      ? "bg-[#0B1528] text-white hover:bg-[#162544]"
                      : "bg-[#2BE4A7] text-[#0B1528] hover:bg-[#22D39A]"
                  }`}
                >
                  <Power className="h-4 w-4 stroke-[2.5]" />
                  {isDriverOnline ? "Stop Driving" : "Start Driving"}
                </button>
              </section>

              {/* AuthView-Style Centered Divider */}
              <div className="relative flex items-center justify-center">
                <div className="w-full border-t border-slate-200" />
                <span className="shrink-0 bg-white px-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Live Telemetry
                </span>
                <div className="w-full border-t border-slate-200" />
              </div>

              {/* Clean Metric Tiles */}
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-slate-50 p-3.5 ring-1 ring-slate-200/80">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-500">
                      Waiting Now
                    </span>
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-teal-50 text-[#0D9488] ring-1 ring-teal-200/80">
                      <UserRound className="h-3.5 w-3.5" />
                    </span>
                  </div>
                  <div className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900">
                    {totalWaiting}
                  </div>
                </div>

                <div className="rounded-2xl bg-slate-50 p-3.5 ring-1 ring-slate-200/80 flex flex-col justify-between">
                  <span className="text-[11px] font-bold text-slate-500">
                    Connection
                  </span>
                  <div className="mt-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold capitalize ring-1 ${
                        isDriverOnline
                          ? "bg-teal-50 text-[#0F766E] ring-teal-200"
                          : "bg-white text-slate-500 ring-slate-200"
                      }`}
                    >
                      <span
                        className={`h-2 w-2 rounded-full ${
                          isDriverOnline
                            ? "bg-[#0D9488] animate-pulse"
                            : "bg-slate-300"
                        }`}
                      />
                      {isDriverOnline ? driverWsStatus : "offline"}
                    </span>
                  </div>
                </div>
              </div>

              {/* Wake Lock Notice */}
              {isDriverOnline && (
                <div className="flex items-start gap-2.5 rounded-xl bg-amber-50 px-3.5 py-2.5 border border-amber-200 text-xs font-semibold text-amber-800">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                  <span>
                    Keep screen active while driving.{" "}
                    {wakeLockActive ? "(Wake Lock active)" : ""}
                  </span>
                </div>
              )}

              {driverNotice && (
                <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-600 ring-1 ring-slate-200/80">
                  {driverNotice}
                </div>
              )}

              {/* Demand Heatmap Quick-Entry Card (mirrors AuthView's highlight card) */}
              <button
                type="button"
                onClick={onToggleHeatmap}
                className="group flex w-full items-center justify-between gap-3 rounded-2xl bg-teal-50/80 p-4 text-left ring-1 ring-teal-200/90 hover:bg-teal-100/70 transition cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0B1528] to-[#0E3F4A] text-[#2BE4A7] shadow-sm">
                    <Flame className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold text-slate-900">
                      Demand Heatmap
                    </div>
                    <div className="text-xs font-medium text-slate-600 truncate">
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

                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-3 py-1.5 text-[11px] font-bold text-[#0B1528] shadow-xs ring-1 ring-teal-200/80 group-hover:translate-x-0.5 transition">
                  <SlidersHorizontal className="h-3 w-3 text-[#0D9488]" />
                  <span>{showHeatmap ? "Adjust" : "Open"}</span>
                </span>
              </button>

              {/* AuthView-Style Centered Divider */}
              <div className="relative flex items-center justify-center">
                <div className="w-full border-t border-slate-200" />
                <span className="shrink-0 bg-white px-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Driver Mode
                </span>
                <div className="w-full border-t border-slate-200" />
              </div>

              {/* Option 4: Casual & Friendly Exit Card */}
              <section className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200/80 space-y-3">
                <div className="space-y-0.5">
                  <div className="text-xs font-extrabold text-slate-900">
                    Not driving today?
                  </div>
                  <p className="text-xs font-medium text-slate-500">
                    Head back to the start screen to track routes as a commuter
                    or sign in to a different account.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onLogout}
                  className="group flex w-full items-center justify-center gap-2 rounded-xl bg-white hover:bg-red-50 py-2.5 px-4 text-xs font-bold text-slate-700 hover:text-red-600 ring-1 ring-slate-200 hover:ring-red-200 shadow-xs transition cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5 text-slate-400 group-hover:text-red-500 transition" />
                  <span>Exit Driver Mode</span>
                </button>
              </section>
            </>
          )}
        </div>
      </aside>
    </>
  );
}
