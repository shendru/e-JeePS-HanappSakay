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
  const routeColor = route.color_hex || "#00B14F";

  return (
    <label
      className={`flex items-center justify-between gap-3 px-3.5 py-3 cursor-pointer select-none transition ${
        isOn ? "bg-emerald-50/70" : "bg-white hover:bg-slate-50"
      }`}
    >
      {/* Left: Color Accent + Route Details */}
      <div className="flex items-center gap-3 min-w-0">
        {/* Route Color Badge */}
        <div
          className="flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-xl bg-slate-50 ring-1 ring-slate-200/80"
          style={
            isOn
              ? {
                  backgroundColor: `${routeColor}18`,
                  borderColor: `${routeColor}44`,
                }
              : undefined
          }
        >
          <span
            className="h-2.5 w-2.5 rounded-full shadow-xs ring-2 ring-white"
            style={{ backgroundColor: routeColor }}
          />
          <span className="mt-0.5 text-[10px] font-extrabold tracking-tight text-slate-900 leading-none">
            {route.code}
          </span>
        </div>

        {/* Route Name + Live Fleet Status */}
        <div className="min-w-0">
          <div className="text-sm font-bold text-slate-900 truncate leading-snug">
            {route.name}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                liveCount > 0 ? "bg-[#00B14F] animate-pulse" : "bg-slate-300"
              }`}
            />
            <span className="truncate">
              {liveCount > 0
                ? `${liveCount} live ${liveCount === 1 ? "jeepney" : "jeepneys"}`
                : "No active jeepneys"}
            </span>
          </div>
        </div>
      </div>

      {/* Right: Emerald Toggle Switch */}
      <div className="relative inline-flex items-center shrink-0">
        <input
          type="checkbox"
          checked={isOn}
          className="sr-only peer"
          onChange={(e) => onToggle(route, e.target.checked)}
        />
        <div className="h-6 w-11 rounded-full bg-slate-200 peer-focus-visible:ring-2 peer-focus-visible:ring-[#00B14F]/40 transition after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow-sm after:transition-all peer-checked:bg-[#00B14F] peer-checked:after:translate-x-full" />
      </div>
    </label>
  );
}
