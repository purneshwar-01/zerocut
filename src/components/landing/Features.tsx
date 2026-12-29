import { useReveal } from "./useReveal";

const CORE_PILLARS = [
  [
    "01",
    "2-Engine Surgical Cuts",
    "Human-psychology Silence pacing plus True Retake false-start detection — preserving natural breathing pauses and rhetorical emphasis.",
  ],
  [
    "02",
    "Virtual 3-Cam Active Speaker",
    "Turn one wide camera into Wide, Left, and Right 1.95× angle switches automatically via browser-side active-speaker detection.",
  ],
  [
    "03",
    "Editorial Motion Graphics & 4 Palettes",
    "Full-screen charts, milestone paths, before/after cards, Spotlight cutouts, side slide-ins, and behind-speaker waves in 4 non-orange palettes.",
  ],
  [
    "04",
    "15 Kinetic & Hierarchy Captions",
    "English and Hinglish word-level captions including Small-Small-BIG editorial hierarchy templates with crisp spacing and live drag placement.",
  ],
  [
    "05",
    "Local B-Roll & Media Overlays",
    "Drop your own MP4, WebM, or image cutaways directly onto the timeline in Full, Split, or PiP layouts — instant playback with zero uploads.",
  ],
  [
    "06",
    "Client-Side WebCodecs MP4 Export",
    "Hardware-accelerated MP4 rendering with resilient software fallback, 1080p / 4K @ 60fps controls, bitrate presets, and live file size estimates.",
  ],
];

export default function Features() {
  const { ref, revealClass } = useReveal<HTMLDivElement>();
  return (
    <section id="features" className="py-24 px-5 bg-paper">
      <div ref={ref} className={`max-w-6xl mx-auto ${revealClass}`}>
        <div className="text-center">
          <div className="font-mono text-sm font-bold uppercase tracking-[0.25em] text-brand mb-4">
            Core Engine
          </div>
          <h2 className="font-display font-extrabold tracking-tight leading-[1.02] text-4xl md:text-6xl">
            Six production engines
            <br />
            <span className="text-dune-500">— zero bloat, zero fake fluff.</span>
          </h2>
        </div>

        <div className="mt-14 grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {CORE_PILLARS.map(([num, title, desc]) => (
            <div key={num} className="card-ink p-6 bg-cream flex flex-col">
              <div className="flex items-center justify-between mb-3">
                <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-ink text-cream">
                  {num}
                </span>
                <span className="w-2.5 h-2.5 rounded-[2px] bg-brand" aria-hidden="true" />
              </div>
              <h3 className="font-display font-bold text-lg text-ink leading-snug">{title}</h3>
              <p className="text-dune-600 text-[14px] leading-relaxed mt-2">{desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
