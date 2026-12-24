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
    <section id="how" className="py-24 px-5">
      <div className="max-w-6xl mx-auto">
        <h2 className="text-3xl md:text-5xl font-extrabold tracking-tight text-center">
          Three steps. Zero money.
        </h2>
        <p className="text-center text-zinc-500 mt-4 max-w-xl mx-auto">
          Other editors charge ₹1,600–₹7,500 a month for this. ZeroCut does the heavy lifting on
          your own device with Web Audio, Whisper and ffmpeg.wasm — so there is nothing to bill.
        </p>
        <div className="mt-14 grid md:grid-cols-3 gap-5">
          {STEPS.map((s) => (
            <div key={s.n} className="card p-7 relative overflow-hidden">
              <div className="absolute -top-6 -right-2 text-[88px] font-black text-white/[0.04] select-none">
                {s.n}
              </div>
              <div className="text-xs font-mono text-accent mb-3">{s.tag}</div>
              <h3 className="text-xl font-bold mb-3">{s.title}</h3>
              <p className="text-zinc-400 text-sm leading-relaxed">{s.body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
