import { CheckCircle2, Clock, MapPin, ShieldCheck } from "lucide-react";

interface TermsModalProps {
  onAgree: () => void;
}

export default function TermsModal({ onAgree }: TermsModalProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="terms-modal-title"
      className="fixed inset-0 z-[9999] flex items-end justify-center p-0 md:items-center md:p-4"
    >
      {/* Backdrop blur */}
      <div className="absolute inset-0 bg-slate-900/55 backdrop-blur-xs" />

      {/* Responsive Container: Mobile Bottom Sheet (< md) / Desktop Centered Modal (md+) */}
      <div className="relative z-10 flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white text-slate-900 shadow-2xl ring-1 ring-slate-900/10 md:max-w-lg md:rounded-3xl">
        {/* Mobile Sheet Handle */}
        <div className="flex justify-center pt-3 pb-1 md:hidden">
          <span className="h-1.5 w-11 rounded-full bg-slate-300" />
        </div>

        {/* Header */}
        <div className="flex items-start gap-3.5 px-6 pt-4 pb-3 md:pt-6">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-[#00B14F] ring-1 ring-emerald-200/80">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <h2
              id="terms-modal-title"
              className="text-lg font-extrabold tracking-tight text-slate-900"
            >
              📍 Data Collection Notice
            </h2>
            <p className="mt-0.5 text-xs font-medium text-slate-500">
              How e-JeePS uses anonymous location pings in Iligan City
            </p>
          </div>
        </div>

        {/* Key Data Highlights */}
        <div className="flex flex-wrap gap-2 px-6 pb-3">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-[11px] font-bold text-slate-700">
            <MapPin className="h-3.5 w-3.5 text-[#00B14F]" />
            Location (Lng, Lat)
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-[11px] font-bold text-slate-700">
            <Clock className="h-3.5 w-3.5 text-[#00B14F]" />
            Current Time
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-bold text-[#00B14F] ring-1 ring-emerald-200/70">
            <ShieldCheck className="h-3.5 w-3.5" />
            Anonymized
          </span>
        </div>

        {/* Body & Scrollable Notice */}
        <div className="flex-1 overflow-y-auto px-6 pb-4">
          <p className="mb-3 text-sm leading-relaxed text-slate-700">
            Our app collects your{" "}
            <span className="font-semibold text-slate-900">
              location (longitude, latitude)
            </span>{" "}
            and the{" "}
            <span className="font-semibold text-slate-900">current time</span>{" "}
            while using the service. This data is essential for improving
            commuter insights and transport efficiency.
          </p>

          <div className="space-y-2.5 rounded-2xl bg-slate-50 p-4 text-xs leading-relaxed text-slate-600 ring-1 ring-slate-200/80">
            <p>
              By using this application, you agree to the collection of the
              mentioned data for transportation analytics and service
              improvement. We ensure your data is anonymized and never shared
              with unauthorized parties.
            </p>
            <p>
              Your information helps operators optimize routes, reduce waiting
              times, and improve commuter safety. Data may be used in reports,
              heatmaps, and predictive models, but will not personally identify
              you.
            </p>
            <p>
              You have the right to stop using the service at any time if you do
              not agree with these terms. Continued use indicates acceptance.
            </p>
          </div>
        </div>

        {/* Sticky Footer CTA */}
        <div className="border-t border-slate-100 bg-white px-6 py-4">
          <button
            type="button"
            onClick={onAgree}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#00B14F] hover:bg-[#009944] py-3 px-4 text-sm font-bold text-white shadow-sm transition cursor-pointer"
          >
            <CheckCircle2 className="h-4 w-4" />I Agree &amp; Continue
          </button>
        </div>
      </div>
    </div>
  );
}
