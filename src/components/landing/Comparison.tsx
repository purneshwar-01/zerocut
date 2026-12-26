import { getPricingCopy } from "@/lib/locale";

export default function Comparison() {
  const pricing = getPricingCopy();

  const rows: [string, string, string][] = [
    ["Price", pricing.typicalEditorPrice, pricing.zeroCutPrice],
    ["Free AI Magic Cuts", "Trial wall or card required", "3 free on Google sign-in"],
    ["Raw video privacy", "Full raw shoot uploaded", "Stays private on your device"],
    ["Export speed", "Slow cloud render queue", "Instant watermark-free Pro MP4"],
    ["Platform", "Often iOS or desktop-locked", "Any modern browser + Android-ready"],
    ["Multilingual captions", "Basic or English-only", "Kinetic word-by-word captions"],
    ["Retakes & filler removal", "Yes (paid)", "Yes (3 free, 100/mo on Pro)"],
    ["Studio Audio + Ducking", "Separate tool needed", "Built-in voice polish, music & SFX"],
    ["3s hook & Copy Pack", "Rarely included", "Included with every AI Magic Cut"],
    ["Smart auto-reframe", "Paid add-on", "9:16 / 1:1 / 16:9 + focus offset"],
    ["SRT / VTT sidecar", "Limited", "Synced cut-aware export"],
    ["Watermark", "Large lock-in banner", "Clean Pro watermark-free export"],
  ];

  return (
    <section id="compare" className="py-28 px-5 bg-cream">
      <div className="max-w-5xl mx-auto">
        <div className="text-center">
          <div className="font-mono text-sm font-bold uppercase tracking-[0.25em] text-brand mb-4">Compare</div>
          <h2 className="font-display font-extrabold tracking-tight leading-[1.02] text-4xl md:text-6xl">
            ZeroCut vs Typical AI Editors
          </h2>
          <p className="text-dune-600 mt-6 text-lg max-w-2xl mx-auto leading-relaxed">
            Most AI editors upload your entire shoot to expensive cloud servers and pass the bill on
            to you. ZeroCut delivers studio pacing, sharp captions, and clean audio — at a fraction
            of the cost.
          </p>
        </div>

        <div className="mt-14 card-ink overflow-hidden !rounded-2xl">
          <div className="grid grid-cols-[1.1fr_1fr_1.2fr] text-[14px] md:text-[15px]">
            <div className="px-4 md:px-5 py-5 font-mono text-xs font-bold uppercase tracking-widest text-dune-600 border-b-2 border-ink bg-sand">
              Feature
            </div>
            <div className="px-4 md:px-5 py-5 font-bold border-b-2 border-ink border-l-2 bg-sand text-dune-600">
              Typical AI Editors
            </div>
            <div className="px-4 md:px-5 py-5 font-bold border-b-2 border-ink border-l-2 bg-ink text-cream">
              ZeroCut
            </div>
            {rows.map(([f, a, b], i) => (
              <div key={f} className="contents">
                <div className={`px-4 md:px-5 py-4 font-medium text-ink border-b border-dune-200 ${i % 2 ? "bg-paper" : "bg-cream"}`}>
                  {f}
                </div>
                <div className={`px-4 md:px-5 py-4 text-dune-600 border-b border-l-2 border-dune-200 border-l-ink/20 ${i % 2 ? "bg-paper" : "bg-cream"}`}>
                  {a}
                </div>
                <div className="px-4 md:px-5 py-4 font-semibold text-ink border-b border-l-2 border-dune-200 border-l-ink bg-paper">
                  {b}
                </div>
              </div>
            ))}
          </div>
        </div>
        <p className="text-[13px] text-dune-500 mt-5 text-center">
          Pricing localized automatically ({pricing.currency}).
        </p>
      </div>
    </section>
  );
}
