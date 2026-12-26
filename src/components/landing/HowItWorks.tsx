import { getPricingCopy } from "@/lib/locale";

const STEPS = [
  {
    n: "01",
    title: "Drop your raw video",
    body: "Talking head, reel, podcast, or UGC clip. Your raw video file never leaves your device — only a compact 16 kHz audio clip (max 15 MB) is sent when you run AI Magic Cut.",
    tag: "video stays local",
  },
  {
    n: "02",
    title: "AI Magic Cut + Preset Vibes",
    body: "Detect dead air, English & Hinglish fillers, and repeated retakes in one click. Pick Clean Creator, Fast Hormozi, Podcast Chill, or UGC Ad with zero extra API calls.",
    tag: "3 free AI cuts",
  },
  {
    n: "03",
    title: "Polish & export MP4",
    body: "Edit directly from words, add kinetic captions, 3s hook, zooms, Audio Studio voice polish & auto-ducked music, then export CFR MP4 locally with your ready-to-post Copy Pack.",
    tag: "hardware-accelerated",
  },
];

export default function HowItWorks() {
  const pricing = getPricingCopy();

  return (
    <section id="how" className="py-28 px-5 bg-cream">
      <div className="max-w-6xl mx-auto">
        <div className="text-center">
          <div className="font-mono text-sm font-bold uppercase tracking-[0.25em] text-brand mb-4">How it works</div>
          <h2 className="font-display font-extrabold tracking-tight leading-[1.02] text-4xl md:text-6xl">
            Three steps. Studio pace.
          </h2>
          <p className="text-dune-600 mt-6 text-lg max-w-2xl mx-auto leading-relaxed">
            Typical AI video editors charge {pricing.typicalMonthlyRange} and upload your entire
            raw shoot. ZeroCut keeps heavy rendering and MP4 export inside your browser — free to
            start, {pricing.proMonthly} when you scale.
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
