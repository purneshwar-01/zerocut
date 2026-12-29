import { Suspense, lazy } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/lib/auth";

const BeforeAfterPreview = lazy(() => import("./BeforeAfterPreview"));

export default function Hero() {
  const { user, configured, signInWithGoogle } = useAuth();

  return (
    <section className="pt-36 pb-20 px-5 bg-paper">
      <div className="max-w-6xl mx-auto text-center">
        <div className="inline-flex items-center gap-2.5 tag px-4 py-2 text-[13px] text-ink mb-8">
          <span className="w-2.5 h-2.5 rounded-full bg-keep" />
          Built for Talking-Head &amp; Podcast / Interview · Short &amp; Long
        </div>

        <h1 className="font-display font-extrabold leading-[0.95] text-[3.2rem] sm:text-7xl md:text-[6.2rem]">
          One camera in.
          <br />
          <span className="text-brand">A studio edit out.</span>
        </h1>

        <p className="mt-8 text-dune-600 text-lg md:text-xl max-w-2xl mx-auto leading-relaxed">
          ZeroCut pairs <strong className="text-ink">Speech-Shield Cuts</strong> with{" "}
          <strong className="text-ink">Virtual 3-Cam switching</strong>, editorial motion graphics,
          kinetic captions, and auto B-Roll — taking solo talking-heads and 2-person interviews to{" "}
          <span className="text-ink font-bold underline decoration-brand decoration-4 underline-offset-4">
            post-ready MP4 in minutes
          </span>
          .
        </p>

        <div className="mt-10 flex flex-wrap items-center justify-center gap-5">
          {user || !configured ? (
            <Link to="/studio" className="btn btn-primary px-8 py-4 text-base">
              {user ? "Open Studio →" : "Start editing — free"}
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => void signInWithGoogle("/studio")}
              className="btn btn-primary px-8 py-4 text-base"
            >
              Open Studio →
            </button>
          )}
          <Link to="/studio" className="btn btn-ghost px-8 py-4 text-base">
            Try Sample Clip
          </Link>
        </div>

        <div className="mt-14 grid sm:grid-cols-3 gap-4 max-w-3xl mx-auto">
          {[
            ["Virtual 3-Cam", "Auto Wide, Left & Right Angles"],
            ["Motion + B-Roll", "Charts, Timelines & Stock Clips"],
            ["Speech-Shield", "Zero Clipped Words · 4K MP4"],
          ].map(([big, small]) => (
            <div key={small} className="card-ink px-5 py-6">
              <div className="font-display font-extrabold text-3xl md:text-4xl text-ink">
                {big}
              </div>
              <div className="text-[13px] text-dune-600 mt-2 font-medium">{small}</div>
            </div>
          ))}
        </div>

        <Suspense fallback={<div className="mt-14 max-w-5xl mx-auto h-64 rounded-2xl border-2 border-ink bg-sand/50" />}>
          <BeforeAfterPreview />
        </Suspense>
      </div>
    </section>
  );
}
