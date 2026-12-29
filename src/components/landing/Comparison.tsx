import { useReveal } from "./useReveal";

const ROWS: Array<[string, string, string]> = [
  ["Cost per month", "$50–$150/video freelance or $49+/mo cloud", "$29/mo Creator Pro (unlimited up to 30 min)"],
  ["Virtual 3-Cam (1 camera)", "Not included", "Auto 1.95× Left / Right / Wide"],
  ["True Retake vs Style Repeat", "Cuts emphasis or manual timeline", "2-Engine Speech-Shield Cuts"],
  ["Editorial Graphs & Waves", "Hours in After Effects", "Auto-placed in seconds (4 palettes)"],
  ["B-Roll & Auto-Effects", "Manual stock search & keyframes", "Auto Pexels / Pixabay + 6 effects"],
  ["Captions & Hierarchy", "Basic single-line subtitles", "15 kinetic & Small-Small-BIG templates"],
  ["Privacy & Export Speed", "Slow cloud upload queues", "100% local 4K 60fps WebCodecs MP4"],
  ["Audio Polish & Crossfade", "Separate DAW / harsh jump cuts", "Voice polish, auto-ducking & 35ms fade"],
];

export default function Comparison() {
  const { ref, revealClass } = useReveal<HTMLDivElement>();

  return (
    <section id="compare" className="py-24 px-5 bg-cream">
      <div ref={ref} className={`max-w-5xl mx-auto ${revealClass}`}>
        <div className="text-center">
          <div className="font-mono text-sm font-bold uppercase tracking-[0.25em] text-brand mb-4">
            Compare
          </div>
          <h2 className="font-display font-extrabold tracking-tight leading-[1.02] text-4xl md:text-6xl">
            ZeroCut vs Freelance Editors
            <br />
            <span className="text-dune-500">&amp; Typical AI Tools</span>
          </h2>
          <p className="text-dune-600 mt-5 text-lg max-w-2xl mx-auto leading-relaxed">
            Most AI editors stop at basic trims and upload gigabytes to slow cloud queues. ZeroCut
            gives you a full multi-cam, motion-graphics, and B-roll edit privately in your browser.
          </p>
        </div>

        <div className="mt-12 rounded-2xl border-2 border-[#171410] overflow-hidden shadow-[6px_6px_0_0_#171410]">
          <div className="overflow-x-auto">
            <div className="min-w-[600px] grid grid-cols-[1.15fr_1fr_1.25fr] text-[14px]">
              <div className="px-5 py-4 font-mono text-xs font-bold uppercase tracking-widest text-[#5C5850] border-b-2 border-[#171410] bg-[#e7e1cf]">
                Capability
              </div>
              <div className="px-5 py-4 font-bold border-b-2 border-[#171410] border-l-2 bg-[#e7e1cf] text-[#5C5850]">
                Freelance / Typical AI
              </div>
              <div
                className="px-5 py-4 font-bold border-b-2 border-[#171410] border-l-2"
                style={{ backgroundColor: "#171410", color: "#faf7ee" }}
              >
                ZeroCut Studio
              </div>
              {ROWS.map(([feature, other, ours], i) => {
                const bg = i % 2 === 0 ? "#faf7ee" : "#f2eee3";
                return (
                  <div key={feature} className="contents">
                    <div
                      className="px-5 py-3.5 font-semibold text-[#171410] border-b border-[#e2ddd3]"
                      style={{ backgroundColor: bg }}
                    >
                      {feature}
                    </div>
                    <div
                      className="px-5 py-3.5 text-[#5C5850] border-b border-l-2 border-[#e2ddd3] border-l-[#171410]/20 flex items-center gap-2"
                      style={{ backgroundColor: bg }}
                    >
                      <span className="text-[#e5484d] font-bold shrink-0" aria-hidden="true">✕</span>
                      <span>{other}</span>
                    </div>
                    <div
                      className="px-5 py-3.5 font-bold text-[#171410] border-b border-l-2 border-[#e2ddd3] border-l-[#171410] flex items-center gap-2"
                      style={{ backgroundColor: "#f6f4ef" }}
                    >
                      <span className="text-[#43a55c] font-bold shrink-0" aria-hidden="true">✓</span>
                      <span>{ours}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        <p className="text-[12px] font-mono text-[#5C5850] mt-5 text-center">
          No credit card required to start · Try 1 full AI Auto-Edit free on sign-in
        </p>
      </div>
    </section>
  );
}
