import { Link } from "react-router-dom";
import BeforeAfterPreview from "./BeforeAfterPreview";

export default function Hero() {
  return (
    <section className="pt-36 pb-20 px-5 bg-paper">
      <div className="max-w-6xl mx-auto text-center">
        <div className="inline-flex items-center gap-2.5 tag px-4 py-2 text-[13px] text-ink mb-8">
          <span className="w-2.5 h-2.5 rounded-full bg-keep" />
          3 Free AI Magic Cuts on sign-in · Video stays on your device
        </div>

        <h1 className="font-display font-extrabold leading-[0.95] text-[3.2rem] sm:text-7xl md:text-[6.2rem]">
          Your raw video in.
          <br />
          <span className="text-brand">A tight cut out.</span>
        </h1>

        <p className="mt-8 text-dune-600 text-lg md:text-xl max-w-2xl mx-auto leading-relaxed">
          ZeroCut removes dead air, filler words, and retakes — then adds EN / HI / Hinglish
          kinetic captions, auto punch-in zooms, a 3s hook, Audio Studio polish, and a ready-to-post
          Copy Pack. Your video file stays on your device; rendering &amp; MP4 export run{" "}
          <span className="text-ink font-bold underline decoration-brand decoration-4 underline-offset-4">
            100% locally in your browser
          </span>
          .
        </p>

        <div className="mt-10 flex flex-wrap items-center justify-center gap-5">
          <Link to="/studio" className="btn btn-primary px-8 py-4 text-base">
            Start editing — free
          </Link>
          <a href="#how" className="btn btn-ghost px-8 py-4 text-base">
            See how it works
          </a>
        </div>

        <div className="mt-14 grid grid-cols-2 md:grid-cols-4 gap-4 max-w-4xl mx-auto">
          {[
            ["3 Free", "AI Magic Cuts on sign-in"],
            ["Local", "rendering & MP4 export"],
            ["≤15 MB", "audio only for AI pass"],
            ["EN·HI", "Hinglish kinetic captions"],
          ].map(([big, small]) => (
            <div key={small} className="card-ink px-4 py-6">
              <div className="font-display font-extrabold text-3xl md:text-4xl text-ink">
                {big}
              </div>
              <div className="text-[13px] text-dune-600 mt-2 font-medium">{small}</div>
            </div>
          ))}
        </div>

        <BeforeAfterPreview />
      </div>
    </section>
  );
}
