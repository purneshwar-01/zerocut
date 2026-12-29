import { Suspense, lazy } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/lib/auth";

const BeforeAfterPreview = lazy(() => import("./BeforeAfterPreview"));

export default function Hero() {
  const { user, configured, signInWithGoogle } = useAuth();

  return (
    <section className="pt-32 md:pt-36 pb-20 px-5 bg-paper">
      <div className="max-w-6xl mx-auto text-center">
        <div className="inline-flex items-center gap-2.5 tag px-4 py-2 text-[12px] sm:text-[13px] text-ink mb-8">
          <span className="w-2.5 h-2.5 rounded-full bg-keep shrink-0" />
          Built for Talking-Head &amp; Podcast / Interview · Short &amp; Long
        </div>

        <h1 className="font-display font-extrabold leading-[0.95] text-[3rem] sm:text-7xl md:text-[6.1rem]">
          One camera in.
          <br />
          <span className="text-brand">A studio edit out.</span>
        </h1>

        <p className="mt-7 text-dune-600 text-base sm:text-lg md:text-xl max-w-2xl mx-auto leading-relaxed">
          Stop losing your evenings cutting awkward pauses, hunting stock B-roll, and keyframing
          captions one by one. Drop a single raw talking-head or 2-person interview clip and get a{" "}
          <span className="text-ink font-bold underline decoration-brand decoration-4 underline-offset-4">
            post-ready studio edit in minutes
          </span>
          .
        </p>

        <div className="mt-9 flex flex-wrap items-center justify-center gap-4">
          {user || !configured ? (
            <Link to="/studio" className="btn btn-primary px-8 py-4 text-base">
              {user ? "Open Studio →" : "Start editing free →"}
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => void signInWithGoogle("/studio")}
              className="btn btn-primary px-8 py-4 text-base"
            >
              Start editing free →
            </button>
          )}
          <Link to="/studio" className="btn btn-ghost px-7 py-4 text-base">
            Try Sample Clip
          </Link>
        </div>

        {/* 3 crisp single-line feature highlight cards (never wrap awkwardly to 2 lines) */}
        <div className="mt-12 grid sm:grid-cols-3 gap-3.5 max-w-3xl mx-auto">
          {[
            ["Virtual 3-Cam", "Auto Wide, Left & Right 1.95×"],
            ["Motion + B-Roll", "Charts, Waves & Stock Clips"],
            ["Speech-Shield", "Zero Clipped Words · 4K MP4"],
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
