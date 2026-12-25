import { Link } from "react-router-dom";

export default function Hero() {
  return (
    <section className="pt-40 pb-16 px-5 bg-paper">
      <div className="max-w-6xl mx-auto text-center">
        <div className="inline-flex items-center gap-2.5 tag px-4 py-2 text-[13px] text-ink mb-8">
          <span className="w-2.5 h-2.5 rounded-full bg-keep" />
          100% on-device · no signup · no watermark · no limits
        </div>

        <h1 className="font-display font-extrabold leading-[0.95] text-[3.2rem] sm:text-7xl md:text-[6.5rem]">
          Your raw video in.
          <br />
          <span className="text-brand">A tight cut out.</span>
        </h1>

        <p className="mt-8 text-dune-600 text-lg md:text-xl max-w-2xl mx-auto leading-relaxed">
          ZeroCut finds every dead second — long pauses, “ums”, retakes — and cuts them
          for you. Add captions, review the timeline, export real MP4.
          It runs entirely in your browser, so it costs <span className="text-ink font-bold underline decoration-brand decoration-4 underline-offset-4">₹0 forever</span>.
        </p>

        <div className="mt-10 flex flex-wrap items-center justify-center gap-5">
          <Link to="/studio" className="btn btn-primary px-8 py-4 text-base">
            Start cutting — ₹0
          </Link>
          <a href="#how" className="btn btn-ghost px-8 py-4 text-base">
            See how it works
          </a>
        </div>

        <div className="mt-16 grid grid-cols-2 md:grid-cols-4 gap-4 max-w-4xl mx-auto">
          {[
            ["₹0", "forever, all features"],
            ["∞", "edits & exports"],
            ["0", "bytes uploaded"],
            ["4K", "in · MP4 + SRT out"],
          ].map(([big, small]) => (
            <div key={small} className="card-ink px-4 py-6">
              <div className="font-display font-extrabold text-4xl md:text-5xl text-ink">
                {big}
              </div>
              <div className="text-[13px] text-dune-600 mt-2 font-medium">{small}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
