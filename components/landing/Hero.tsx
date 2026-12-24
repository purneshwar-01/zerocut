export default function Hero() {
  return (
    <section className="grid-bg pt-36 pb-20 px-5">
      <div className="max-w-6xl mx-auto text-center">
        <div className="inline-flex items-center gap-2 chip rounded-full px-4 py-1.5 text-xs text-zinc-300 mb-7">
          <span className="w-2 h-2 rounded-full bg-keep animate-pulse" />
          100% on-device · no signup · no watermark · no limits
        </div>
        <h1 className="text-4xl sm:text-6xl md:text-7xl font-extrabold tracking-tight leading-[1.05]">
          Your raw video in.
          <br />
          <span className="bg-clip-text text-transparent bg-gradient-to-r from-accent via-indigo-400 to-accent2">
            A tight cut out.
          </span>
        </h1>
        <p className="mt-6 text-zinc-400 text-lg max-w-2xl mx-auto leading-relaxed">
          ZeroCut finds every dead second — long pauses, “ums”, retakes — and cuts them
          for you. Add captions, review the timeline, export real MP4.
          It runs entirely in your browser, so it costs <span className="text-white font-semibold">₹0 forever</span>.
        </p>
        <div className="mt-9 flex flex-wrap items-center justify-center gap-4">
          <a
            href="/studio"
            className="btn-primary text-white font-semibold px-7 py-3.5 rounded-2xl text-base"
          >
            Start cutting — ₹0
          </a>
          <a
            href="#how"
            className="chip px-7 py-3.5 rounded-2xl font-semibold text-zinc-200 hover:border-accent transition-colors"
          >
            See how it works
          </a>
        </div>
        <div className="mt-14 grid grid-cols-2 md:grid-cols-4 gap-3 max-w-3xl mx-auto">
          {[
            ["₹0", "forever, all features"],
            ["∞", "edits & exports"],
            ["0", "bytes uploaded"],
            ["4K", "in · MP4 + SRT out"],
          ].map(([big, small]) => (
            <div key={small} className="card px-4 py-5">
              <div className="text-2xl md:text-3xl font-extrabold bg-clip-text text-transparent bg-gradient-to-r from-accent to-accent2">
                {big}
              </div>
              <div className="text-xs text-zinc-500 mt-1.5">{small}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
