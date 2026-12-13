import { useState } from "react";
import type { FormEvent } from "react";
import {
  ArrowRight,
  Eye,
  EyeOff,
  Flame,
  Lock,
  MapPin,
  Radio,
  User,
} from "lucide-react";
import { ApiError, loginDriver, registerDriver } from "../services/transitApi";
import type { DriverProfile, RouteSummary } from "../types/transit";

interface AuthViewProps {
  routes: RouteSummary[];
  onCommuterEnter: () => void;
  onDriverAuthenticated: (token: string, driver: DriverProfile) => void;
}

/** Matching front-facing jeepney SVG asset in Lagoon Aqua */
function JeepneyEmblem() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="26"
      height="26"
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

export default function AuthView({
  routes,
  onCommuterEnter,
  onDriverAuthenticated,
}: AuthViewProps) {
  const [isRegister, setIsRegister] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [plateNumber, setPlateNumber] = useState("");
  const [capacity, setCapacity] = useState(18);
  const [assignedRouteId, setAssignedRouteId] = useState<number>(
    routes[0]?.id ?? 1,
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      if (!isRegister) {
        const res = await loginDriver({ username: username.trim(), password });
        onDriverAuthenticated(res.access_token, res.driver);
      } else {
        const res = await registerDriver({
          username: username.trim(),
          password,
          plate_number: plateNumber.trim().toUpperCase(),
          jeepney_capacity: capacity,
          assigned_route_id: assignedRouteId || routes[0]?.id || 1,
        });
        onDriverAuthenticated(res.access_token, res.driver);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.detail);
      } else {
        setError("Cannot connect to backend API on port 8000.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="h-dvh w-full overflow-y-auto bg-[#F2F7F6] md:flex md:items-center md:justify-center md:p-6">
      <div className="flex min-h-dvh w-full flex-col bg-[#0B1528] md:min-h-0 md:max-w-4xl md:flex-row md:overflow-hidden md:rounded-3xl md:bg-white md:shadow-2xl md:ring-1 md:ring-slate-900/5">
        {/* Top Mobile Banner / Left Desktop Brand Showcase */}
        <section className="relative overflow-hidden bg-gradient-to-br from-[#0B1528] via-[#102642] to-[#0E434D] px-6 pt-8 pb-11 text-white md:flex md:w-[44%] md:flex-col md:justify-between md:p-10">
          {/* Subtle decorative rings */}
          <div className="pointer-events-none absolute -top-16 -right-16 h-52 w-52 rounded-full bg-[#2BE4A7]/12" />
          <div className="pointer-events-none absolute -bottom-20 -left-16 h-56 w-56 rounded-full bg-white/5" />

          <div className="relative z-10">
            <div className="inline-flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 backdrop-blur-sm ring-1 ring-white/20 shadow-sm">
                <JeepneyEmblem />
              </div>
              <div>
                <h1 className="text-2xl font-extrabold tracking-tight leading-none">
                  e-JeePS
                </h1>
                <p className="mt-1 text-xs font-medium text-teal-100/80">
                  Iligan City Live Jeepney Tracker
                </p>
              </div>
            </div>

            <p className="mt-5 text-sm leading-relaxed text-teal-50/90 md:mt-8 md:text-base">
              Track live jeepneys across Iligan routes in real time, plan
              shorter trips, and view commuter demand zones.
            </p>

            {/* Desktop-only feature list */}
            <div className="mt-8 hidden space-y-3.5 md:block">
              <div className="flex items-start gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15">
                  <Radio className="h-4 w-4 text-[#2BE4A7]" />
                </span>
                <div>
                  <div className="text-sm font-bold">Real-Time Fleet Map</div>
                  <div className="text-xs text-teal-100/80">
                    Follow active jeepneys across multiple routes
                    simultaneously.
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15">
                  <MapPin className="h-4 w-4 text-[#2BE4A7]" />
                </span>
                <div>
                  <div className="text-sm font-bold">Zero-Login Commuting</div>
                  <div className="text-xs text-teal-100/80">
                    Open the map instantly—no account required for riders.
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15">
                  <Flame className="h-4 w-4 text-[#2BE4A7]" />
                </span>
                <div>
                  <div className="text-sm font-bold">
                    Driver Demand Insights
                  </div>
                  <div className="text-xs text-teal-100/80">
                    See anonymized waiting clusters and peak-hour heatmaps.
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="relative z-10 mt-8 hidden items-center gap-2 text-xs font-medium text-teal-100/80 md:flex">
            <span className="h-2 w-2 rounded-full bg-[#2BE4A7] animate-pulse" />
            <span>Serving Iligan City Commuters &amp; Drivers</span>
          </div>
        </section>

        {/* Bottom Mobile Sheet / Right Desktop Action Panel */}
        <section className="relative z-10 -mt-5 flex flex-1 flex-col rounded-t-3xl bg-white px-5 pt-6 pb-8 shadow-[0_-8px_24px_rgba(0,0,0,0.1)] md:mt-0 md:rounded-none md:p-9 md:shadow-none">
          {/* Zero-Login Commuter Quick Entry Card */}
          <button
            type="button"
            onClick={onCommuterEnter}
            className="group flex w-full items-center justify-between gap-3 rounded-2xl bg-teal-50/80 p-4 text-left ring-1 ring-teal-200/90 hover:bg-teal-100/70 transition cursor-pointer"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0B1528] to-[#0E3F4A] text-[#2BE4A7] shadow-sm">
                <MapPin className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-slate-900">
                  Continue as Commuter
                </div>
                <div className="text-xs font-medium text-slate-600 truncate">
                  Track live jeepneys · No login required
                </div>
              </div>
            </div>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#0B1528] shadow-xs ring-1 ring-teal-200/60 group-hover:translate-x-0.5 transition">
              <ArrowRight className="h-4 w-4" />
            </span>
          </button>

          {/* Divider */}
          <div className="relative my-6 flex items-center justify-center">
            <div className="w-full border-t border-slate-200" />
            <span className="shrink-0 bg-white px-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Driver Partner Portal
            </span>
            <div className="w-full border-t border-slate-200" />
          </div>

          {/* Segmented Mode Tabs: Sign In / Sign Up */}
          <div className="mb-5 grid grid-cols-2 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => {
                setIsRegister(false);
                setError(null);
              }}
              className={`rounded-lg py-2 text-xs font-bold transition cursor-pointer ${
                !isRegister
                  ? "bg-white text-[#0B1528] shadow-xs"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              Driver Login
            </button>
            <button
              type="button"
              onClick={() => {
                setIsRegister(true);
                setError(null);
              }}
              className={`rounded-lg py-2 text-xs font-bold transition cursor-pointer ${
                isRegister
                  ? "bg-white text-[#0B1528] shadow-xs"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              Register Jeepney
            </button>
          </div>

          {/* Driver Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="driver-username"
                className="block text-xs font-bold text-slate-600 mb-1.5"
              >
                Username
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="driver-username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter driver username"
                  required
                  minLength={3}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-3.5 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#2BE4A7]/25 transition"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="driver-password"
                className="block text-xs font-bold text-slate-600 mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="driver-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={
                    isRegister ? "new-password" : "current-password"
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  required
                  minLength={6}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-10 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#2BE4A7]/25 transition"
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {isRegister && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="driver-plate"
                      className="block text-xs font-bold text-slate-600 mb-1.5"
                    >
                      Plate Number
                    </label>
                    <input
                      id="driver-plate"
                      type="text"
                      value={plateNumber}
                      onChange={(e) => setPlateNumber(e.target.value)}
                      placeholder="ILG-1234"
                      required
                      minLength={3}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold uppercase text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#2BE4A7]/25 transition"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="driver-capacity"
                      className="block text-xs font-bold text-slate-600 mb-1.5"
                    >
                      Seat Capacity
                    </label>
                    <input
                      id="driver-capacity"
                      type="number"
                      value={capacity}
                      onChange={(e) => setCapacity(Number(e.target.value))}
                      min={4}
                      max={40}
                      required
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#2BE4A7]/25 transition"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="driver-route"
                    className="block text-xs font-bold text-slate-600 mb-1.5"
                  >
                    Assigned Route
                  </label>
                  <select
                    id="driver-route"
                    value={assignedRouteId || routes[0]?.id || 1}
                    onChange={(e) => setAssignedRouteId(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#2BE4A7]/25 transition"
                  >
                    {routes.length > 0 ? (
                      routes.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.code} — {r.name}
                        </option>
                      ))
                    ) : (
                      <option value={1}>Loading Iligan routes...</option>
                    )}
                  </select>
                </div>
              </>
            )}

            {error && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-gradient-to-r from-[#0B1528] to-[#0E3F4A] hover:from-[#12223D] hover:to-[#11525E] py-3 px-4 text-sm font-bold text-white shadow-sm transition disabled:opacity-50 cursor-pointer"
            >
              {submitting
                ? "Please wait..."
                : isRegister
                  ? "Create Driver Account"
                  : "Sign In as Driver"}
            </button>
          </form>

          {/* One-Tap Simulator Test Credentials Helper */}
          {!isRegister && (
            <div className="mt-5 flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5 ring-1 ring-slate-200/80">
              <div className="text-[11px] text-slate-500 min-w-0 truncate">
                Simulator driver:{" "}
                <span className="font-mono font-semibold text-slate-700">
                  sim_jeep_7c_01
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setUsername("sim_jeep_7c_01");
                  setPassword("simpass123");
                  setError(null);
                }}
                className="shrink-0 rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-[#0D9488] ring-1 ring-teal-200 hover:bg-teal-50 transition cursor-pointer"
              >
                Auto-fill
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
