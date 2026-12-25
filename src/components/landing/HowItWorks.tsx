const STEPS = [
  {
    n: "01",
    title: "Drop your raw video",
    body: "Talking head, vlog, UGC, product shoot — whatever you filmed. Your file never leaves your device; there is no server to upload to.",
    tag: "works up to 4K",
  },
  {
    n: "02",
    title: "ZeroCut scans it",
    body: "The audio engine maps every pause and the speech engine finds filler words and retakes. You get a cut list in seconds — with sliders to control how aggressive it is.",
    tag: "real algorithms, not vibes",
  },
  {
    n: "03",
    title: "Review, caption, export",
    body: "Preview the edit instantly by watching only the kept segments. Style your captions, crop for 9:16, and export a real MP4 — with an SRT file if you want it.",
    tag: "no watermark, ever",
  },
];

export default function HowItWorks() {
  return (
    <section id="how" className="py-28 px-5 bg-cream">
      <div className="max-w-6xl mx-auto">
        <div className="text-center">
          <div className="font-mono text-sm font-bold uppercase tracking-[0.25em] text-brand mb-4">How it works</div>
          <h2 className="font-display font-extrabold tracking-tight leading-[1.02] text-4xl md:text-6xl">
            Three steps. Zero money.
          </h2>
          <p className="text-dune-600 mt-6 text-lg max-w-2xl mx-auto leading-relaxed">
            Other editors charge ₹1,600–₹7,500 a month for this. ZeroCut does the heavy lifting on
            your own device with Web Audio, Whisper and ffmpeg.wasm — so there is nothing to bill.
          </p>
        </div>
        <div className="mt-16 grid md:grid-cols-3 gap-6">
          {STEPS.map((s, i) => (
            <div key={s.n} className="card-ink p-8 relative overflow-hidden">
              <div className="absolute -top-7 -right-3 font-display font-extrabold text-[110px] leading-none text-ink/[0.06] select-none">
                {s.n}
              </div>
              <div className="inline-block bg-ink text-cream font-mono text-[11px] font-bold uppercase tracking-widest px-3 py-1.5 rounded-lg mb-5">
                {s.tag}
              </div>
              <h3 className="font-display font-bold text-2xl mb-3">{s.title}</h3>
              <p className="text-dune-600 text-base leading-relaxed">{s.body}</p>
              <div className="mt-6 h-1.5 rounded-full bg-ink" style={{ width: `${(i + 1) * 33}%` }} />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
