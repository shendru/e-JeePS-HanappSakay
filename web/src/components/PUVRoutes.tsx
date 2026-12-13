import type { RouteSummary } from "../types/transit";

interface PUVRoutesProps {
  route: RouteSummary;
  isOn: boolean;
  liveCount: number;
  onToggle: (route: RouteSummary, checked: boolean) => void;
}

export default function PUVRoutes({
  route,
  isOn,
  liveCount,
  onToggle,
}: PUVRoutesProps) {
  const badgeColor = route.color_hex || "#0D9488";

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isOn}
      onClick={() => onToggle(route, !isOn)}
      className={`group flex w-full items-center justify-between gap-3 px-3.5 py-3 text-left transition cursor-pointer ${
        isOn ? "bg-teal-50/60" : "bg-white hover:bg-slate-50/90"
      }`}
    >
      <div className="flex items-center gap-3 min-w-0">
        {/* Route Code Color Badge */}
        <span
          className="flex h-9 min-w-10 shrink-0 items-center justify-center rounded-xl px-2 text-xs font-extrabold tracking-tight text-white shadow-xs ring-1 ring-black/10 [text-shadow:0_1px_1px_rgba(0,0,0,0.25)]"
          style={{ backgroundColor: badgeColor }}
        >
          {route.code}
        </span>

        {/* Route Name & Live Count */}
        <div className="min-w-0">
          <div
            className={`text-sm font-bold leading-tight truncate transition ${
              isOn ? "text-[#0B1528]" : "text-slate-800"
            }`}
          >
            {route.name}
          </div>

          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                liveCount > 0
                  ? isOn
                    ? "bg-[#0D9488] animate-pulse"
                    : "bg-teal-400"
                  : "bg-slate-300"
              }`}
            />
            <span className="truncate">
              {liveCount > 0
                ? `${liveCount} active ${liveCount === 1 ? "jeepney" : "jeepneys"}`
                : "No active jeepneys"}
            </span>
          </div>
        </div>
      </div>

      {/* Abyssal Indigo & Lagoon Aqua Toggle Switch */}
      <span
        aria-hidden="true"
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 ${
          isOn
            ? "bg-gradient-to-r from-[#0B1528] to-[#0E3F4A] ring-1 ring-[#0B1528]/15"
            : "bg-slate-200 group-hover:bg-slate-300/80"
        }`}
      >
        <span
          className={`inline-block h-5 w-5 rounded-full shadow-xs transition-transform duration-200 ${
            isOn ? "translate-x-5 bg-[#2BE4A7]" : "translate-x-0.5 bg-white"
          }`}
        />
      </span>
    </button>
  );
}
