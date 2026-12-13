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
        <section className="relative overflow-hidden bg-gradient-to-br from-[#0B1528] via-[#102642] to-[#0E434D] px-6 pt-5 pb-9 text-white md:flex md:w-[44%] md:flex-col md:justify-between md:p-10">
          {/* Centered radial glow matching the symmetric lockup */}
          <div className="pointer-events-none absolute top-5 left-1/2 h-44 w-44 -translate-x-1/2 rounded-full bg-[#2BE4A7]/12 blur-2xl" />

          <div className="relative z-10">
            {/* Centered Logo + Integrated e-JeePS Wordmark Lockup */}
            <div className="flex flex-col items-center text-center">
              <img
                src="/images/ejeeps-logo.png"
                alt="e-JeePS Logo"
                className="h-36 w-36 -mt-3 -mb-5 object-contain mix-blend-screen select-none drop-shadow-[0_6px_18px_rgba(43,228,167,0.24)] md:h-48 md:w-48 md:-mt-4 md:-mb-7"
              />
              <h1 className="relative z-10 text-[2rem] font-black tracking-[-0.03em] leading-none drop-shadow-[0_4px_14px_rgba(43,228,167,0.18)] md:text-4xl">
                <span className="text-[#2BE4A7]">e-</span>
                <span className="text-white">JeePS</span>
              </h1>
              <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-3 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-teal-100/90 ring-1 ring-white/10">
                <span>Iligan City Live Transit</span>
              </div>
            </div>

            <p className="mx-auto mt-3 max-w-xs text-center text-xs leading-relaxed text-teal-50/80 md:mt-5 md:text-sm">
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

          <div className="relative z-10 mt-8 hidden items-center justify-center gap-2 text-xs font-medium text-teal-100/80 md:flex">
            <span className="h-2 w-2 rounded-full bg-[#2BE4A7] animate-pulse" />
            <span>Serving Iligan City Commuters &amp; Drivers</span>
          </div>
        </section>

        {/* Bottom Mobile Sheet / Right Desktop Action Panel */}
        <section className="relative z-10 -mt-5 flex flex-1 flex-col rounded-t-3xl bg-white px-5 pt-7 pb-8 shadow-[0_-8px_24px_rgba(0,0,0,0.1)] md:mt-0 md:justify-center md:rounded-none md:px-9 md:py-10 md:shadow-none">
          {/* Option 1: Zero-Login Commuter Quick Entry Card */}
          <button
            type="button"
            onClick={onCommuterEnter}
            className="group flex w-full items-center justify-between gap-3 rounded-2xl border border-teal-300/80 bg-gradient-to-r from-teal-50 via-emerald-50/60 to-teal-50/90 px-4 py-5 text-left shadow-xs hover:border-teal-400 hover:bg-teal-100/70 transition cursor-pointer"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0B1528] to-[#0E3F4A] text-[#2BE4A7] shadow-sm">
                <MapPin className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-extrabold text-slate-900">
                    Continue as Commuter
                  </span>
                  <span className="rounded-full bg-[#0B1528] px-2 py-0.5 text-[10px] font-bold text-[#2BE4A7]">
                    No Login
                  </span>
                </div>
                <div className="mt-1 text-xs font-medium text-slate-600 truncate">
                  Track live jeepneys across Iligan routes
                </div>
              </div>
            </div>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#0B1528] shadow-xs ring-1 ring-teal-300/70 group-hover:translate-x-0.5 transition">
              <ArrowRight className="h-4 w-4" />
            </span>
          </button>

          {/* Balanced Divider */}
          <div className="relative mt-6 mb-5 flex items-center justify-center">
            <div className="w-full border-t border-slate-200" />
            <span className="shrink-0 bg-white px-3 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Driver Partner Portal
            </span>
            <div className="w-full border-t border-slate-200" />
          </div>

          {/* Option 2: Framed Driver Login / Registration Card */}
          <div className="rounded-2xl border border-slate-200/90 bg-slate-50/75 p-4 shadow-2xs">
            {/* Segmented Mode Tabs: Sign In / Sign Up */}
            <div className="mb-4 grid grid-cols-2 rounded-xl bg-slate-200/75 p-1">
              <button
                type="button"
                onClick={() => {
                  setIsRegister(false);
                  setError(null);
                }}
                className={`rounded-lg py-2 text-xs font-bold transition cursor-pointer ${
                  !isRegister
                    ? "bg-white text-[#0B1528] shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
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
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Register Jeepney
              </button>
            </div>

            {/* Driver Form */}
            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div>
                <label
                  htmlFor="driver-username"
                  className="block text-xs font-bold text-slate-700 mb-1"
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
                    className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-3.5 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#2BE4A7]/25 transition"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="driver-password"
                  className="block text-xs font-bold text-slate-700 mb-1"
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
                    className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-10 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#2BE4A7]/25 transition"
                  />
                  <button
                    type="button"
                    aria-label={
                      showPassword ? "Hide password" : "Show password"
                    }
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
                        className="block text-xs font-bold text-slate-700 mb-1"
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
                        className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold uppercase text-slate-900 placeholder:text-slate-400 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#2BE4A7]/25 transition"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="driver-capacity"
                        className="block text-xs font-bold text-slate-700 mb-1"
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
                        className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#2BE4A7]/25 transition"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="driver-route"
                      className="block text-xs font-bold text-slate-700 mb-1"
                    >
                      Assigned Route
                    </label>
                    <select
                      id="driver-route"
                      value={assignedRouteId || routes[0]?.id || 1}
                      onChange={(e) =>
                        setAssignedRouteId(Number(e.target.value))
                      }
                      className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#2BE4A7]/25 transition"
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
            {/* {!isRegister && (
              <div className="mt-3.5 flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 ring-1 ring-slate-200/80">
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
                  className="shrink-0 rounded-lg bg-teal-50/80 px-2.5 py-1 text-[11px] font-bold text-[#0D9488] ring-1 ring-teal-200 hover:bg-teal-100/70 transition cursor-pointer"
                >
                  Auto-fill
                </button>
              </div>
            )} */}
          </div>
        </section>
      </div>
    </div>
  );
}
