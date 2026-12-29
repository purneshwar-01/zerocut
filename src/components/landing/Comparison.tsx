import { useReveal } from "./useReveal";

const ROWS: Array<[string, string, string]> = [
  ["Cost", "$50–$150/video freelance or $29–$79/mo SaaS", "100% Free Forever ($0)"],
  ["Sign-up & Credit Walls", "Account + card / strict limits", "Zero Login · Unlimited Exports"],
  ["Watermarks", "Locked behind paid plans", "Zero Watermarks Ever"],
  ["Raw Video Privacy", "Uploaded to cloud servers", "100% On-Device · Never Uploaded"],
  ["Works Offline", "Requires constant server API", "Yes — after first AI model cache"],
  ["Virtual 3-Cam (1 camera)", "Not included", "Auto 1.95× Left / Right / Wide"],
  ["Speech-Shield Cuts", "Manual or cuts emphasis", "Local Silence + True Retake Engine"],
  ["Motion Graphs & Captions", "Hours in After Effects", "15 templates + 4 palettes auto-placed"],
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
            ZeroCut vs Paid Cloud Editors
          </h2>
          <p className="text-dune-600 mt-5 text-lg max-w-2xl mx-auto leading-relaxed">
            No monthly subscription tax, no cloud upload queues, and no accounts. Everything runs
            directly inside your browser.
          </p>
        </div>

        <div className="mt-12 rounded-2xl border-2 border-[#171410] overflow-hidden shadow-[6px_6px_0_0_#171410]">
          <div className="overflow-x-auto">
            <div className="min-w-[600px] grid grid-cols-[1.15fr_1fr_1.25fr] text-[14px]">
              <div className="px-5 py-4 font-mono text-xs font-bold uppercase tracking-widest text-[#5C5850] border-b-2 border-[#171410] bg-[#e7e1cf]">
                Capability
              </div>
              <div className="px-5 py-4 font-bold border-b-2 border-[#171410] border-l-2 bg-[#e7e1cf] text-[#5C5850]">
                Paid Cloud / Freelance
              </div>
              <div
                className="px-5 py-4 font-bold border-b-2 border-[#171410] border-l-2"
                style={{ backgroundColor: "#171410", color: "#faf7ee" }}
              >
                ZeroCut (On-Device)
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
      </div>
    </section>
  );
}
