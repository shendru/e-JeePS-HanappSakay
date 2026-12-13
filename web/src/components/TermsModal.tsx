import { Check, EyeOff, MapPin, Radio, ShieldCheck } from "lucide-react";

interface TermsModalProps {
  onAgree: () => void;
}

export default function TermsModal({ onAgree }: TermsModalProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="terms-modal-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#0B1528]/60 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div className="flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl ring-1 ring-slate-900/10 sm:max-w-md sm:rounded-3xl">
        {/* Layered Gradient Header matching AuthView & SideMenu */}
        <section className="relative shrink-0 overflow-hidden bg-gradient-to-br from-[#0B1528] via-[#102642] to-[#0E434D] px-6 pt-6 pb-9 text-white">
          <div className="pointer-events-none absolute -top-12 -right-12 h-36 w-36 rounded-full bg-[#2BE4A7]/15" />
          <div className="pointer-events-none absolute -bottom-16 -left-10 h-36 w-36 rounded-full bg-white/5" />

          <div className="relative z-10 flex items-center gap-3.5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/10 backdrop-blur-sm ring-1 ring-white/20 text-[#2BE4A7] shadow-sm">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2
                id="terms-modal-title"
                className="text-lg font-extrabold tracking-tight leading-tight text-white"
              >
                Location &amp; Privacy Notice
              </h2>
              <p className="mt-0.5 text-xs font-medium text-teal-100/80">
                e-JeePS · Iligan City Commuter Mode
              </p>
            </div>
          </div>
        </section>

        {/* Overlapping White Sheet */}
        <section className="relative z-10 -mt-4 flex-1 overflow-y-auto rounded-t-3xl bg-white px-6 pt-6 pb-6 shadow-[0_-8px_24px_rgba(0,0,0,0.1)] space-y-5">
          <p className="text-xs leading-relaxed text-slate-600">
            To help Iligan jeepney drivers spot waiting commuters along active
            routes, e-JeePS uses lightweight, anonymous location updates while
            you wait for a ride.
          </p>

          <div className="space-y-2.5">
            <div className="flex items-start gap-3 rounded-2xl bg-slate-50 p-3.5 ring-1 ring-slate-200/80">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-[#0D9488] ring-1 ring-teal-200/80">
                <EyeOff className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-slate-900">
                  Anonymous &amp; No Account Needed
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                  Your session uses a temporary browser ID—no name, phone
                  number, or personal profile is collected.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-2xl bg-slate-50 p-3.5 ring-1 ring-slate-200/80">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-[#0D9488] ring-1 ring-teal-200/80">
                <MapPin className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-slate-900">
                  Grouped Into Waiting Clusters
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                  Drivers only see aggregated waiting counts and peak-hour
                  demand zones on their assigned route.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-2xl bg-slate-50 p-3.5 ring-1 ring-slate-200/80">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-[#0D9488] ring-1 ring-teal-200/80">
                <Radio className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-slate-900">
                  Auto-Pauses Once You Board
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                  Waiting pings pause automatically when your movement exceeds
                  10 km/h and stop as soon as you close the tab.
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              onClick={onAgree}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#0B1528] to-[#0E3F4A] hover:from-[#12223D] hover:to-[#11525E] py-3 px-4 text-sm font-bold text-white shadow-sm transition cursor-pointer"
            >
              <Check className="h-4 w-4 text-[#2BE4A7] stroke-[2.5]" />
              <span>Agree &amp; Continue to Map</span>
            </button>

            <p className="text-center text-[11px] text-slate-400">
              By continuing, you consent to anonymous waiting-location sharing
              for live jeepney demand tracking.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
