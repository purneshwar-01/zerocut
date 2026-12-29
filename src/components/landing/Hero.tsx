import { Suspense, lazy } from "react";
import { Link } from "react-router-dom";

const BeforeAfterPreview = lazy(() => import("./BeforeAfterPreview"));

export default function Hero() {
  return (
    <section className="pt-32 md:pt-36 pb-20 px-5 bg-paper">
      <div className="max-w-6xl mx-auto text-center">
        <div className="inline-flex items-center gap-2.5 tag px-4 py-2 text-[12px] sm:text-[13px] text-ink mb-8">
          <span className="w-2.5 h-2.5 rounded-full bg-keep shrink-0" />
          100% Free Forever · No Sign-Up · On-Device Browser AI
        </div>

        <h1 className="font-display font-extrabold leading-[0.95] text-[3rem] sm:text-7xl md:text-[6.1rem]">
          One camera in.
          <br />
          <span className="text-brand">A studio edit out.</span>
        </h1>

        <p className="mt-7 text-dune-600 text-base sm:text-lg md:text-xl max-w-2xl mx-auto leading-relaxed">
          Stop losing evenings cutting pauses and keyframing captions. Drop one raw talking-head
          or 2-person interview clip and let{" "}
          <span className="text-ink font-bold underline decoration-brand decoration-4 underline-offset-4">
            100% on-device AI edit &amp; export unlimited MP4s free
          </span>
          — zero sign-up, zero uploads, zero watermarks.
        </p>

        <div className="mt-9 flex flex-wrap items-center justify-center gap-4">
          <Link to="/studio" className="btn btn-primary px-8 py-4 text-base">
            Open Studio — Free Forever →
          </Link>
          <Link to="/studio" className="btn btn-ghost px-7 py-4 text-base">
            Try Sample Clip
          </Link>
        </div>

        <div className="mt-12 grid sm:grid-cols-3 gap-3.5 max-w-3xl mx-auto">
          {[
            ["Virtual 3-Cam", "Auto Wide, Left & Right 1.95×"],
            ["On-Device AI", "Whisper + Smart Director · Local"],
            ["Free Forever", "No Login · Zero Watermarks"],
          ].map(([big, small]) => (
            <div
              key={big}
              className="rounded-2xl border-2 border-ink bg-cream px-4 py-5 shadow-[4px_4px_0_0_var(--color-ink)] transition-transform duration-200 hover:-translate-y-0.5"
            >
              <div className="font-display font-extrabold text-[1.4rem] md:text-[1.6rem] text-ink whitespace-nowrap tracking-tight leading-tight">
                {big}
              </div>
              <div className="text-[12px] text-dune-600 mt-1.5 font-medium whitespace-nowrap">
                {small}
              </div>
            </div>
          ))}
        </div>

        <Suspense
          fallback={
            <div className="mt-14 max-w-5xl mx-auto h-72 rounded-2xl border-2 border-ink bg-sand/50" />
          }
        >
          <BeforeAfterPreview />
        </Suspense>
      </div>
    </section>
  );
}
