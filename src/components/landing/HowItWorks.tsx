import { useReveal } from "./useReveal";

const STEPS = [
  {
    n: "01",
    title: "Drop your raw camera file",
    body: "Solo talking-head or 2-person podcast/interview (short or long). Your footage stays completely private on your device while ZeroCut maps speech energy and speakers.",
    tag: "fast & private",
  },
  {
    n: "02",
    title: "AI Director builds the edit",
    body: "One click runs Speech-Shield silence pacing, true retake removal, Virtual 3-Cam active-speaker switching, editorial motion graphics, auto B-roll, and 15 caption styles.",
    tag: "1 free AI cut",
  },
  {
    n: "03",
    title: "Tweak & export crisp 4K MP4",
    body: "Fine-tune directly on the multi-track timeline or transcript, pick your bitrate preset and resolution, and export locally with smooth audio crossfades.",
    tag: "post-ready output",
  },
];

export default function HowItWorks() {
  const { ref, revealClass } = useReveal<HTMLDivElement>();

  return (
    <section id="how" className="py-24 px-5 bg-cream">
      <div ref={ref} className={`max-w-6xl mx-auto ${revealClass}`}>
        <div className="text-center">
          <div className="font-mono text-sm font-bold uppercase tracking-[0.25em] text-brand mb-4">
            How it works
          </div>
          <h2 className="font-display font-extrabold tracking-tight leading-[1.02] text-4xl md:text-6xl">
            Three steps. Studio pace.
          </h2>
          <p className="text-dune-600 mt-6 text-lg max-w-2xl mx-auto leading-relaxed">
            Built exclusively for Talking-Head creators and Podcast / Interview shows — start free
            with 1 full AI Auto-Edit and upgrade only when you ship daily.
          </p>
        </div>
        <div className="mt-14 grid md:grid-cols-3 gap-6">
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
