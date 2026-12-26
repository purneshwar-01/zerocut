export default function Comparison() {
  const rows: [string, string, string][] = [
    ["Pricing model", "Pricey monthly subscriptions", "Start free with 3 edits"],
    ["Free AI Magic Cuts", "Trial wall or card required", "3 free on Google sign-in"],
    ["Raw video privacy", "Full raw shoot uploaded", "Stays private on your device"],
    ["Export speed", "Slow cloud render queue", "Fast MP4 export"],
    ["Platform", "Often iOS or desktop-locked", "Any modern browser + Android-ready"],
    ["Multilingual captions", "Basic or English-only", "Kinetic word-by-word captions"],
    ["Retakes & filler removal", "Yes (paid)", "Included in free edits"],
    ["Studio Audio + Ducking", "Separate tool needed", "Built-in voice polish, music & SFX"],
    ["Copy Pack & hooks", "Rarely included", "Included with every AI edit"],
    ["Smart auto-reframe", "Paid add-on", "9:16 / 1:1 / 16:9 + focus offset"],
    ["SRT / VTT sidecar", "Limited", "Synced cut-aware export"],
    ["Watermark", "Large lock-in banner", "Clean creator-first export"],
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
            Most AI editors upload your entire shoot to expensive cloud servers and lock basic cuts
            behind monthly paywalls. ZeroCut is built for solo creators — fast pacing, sharp
            captions, and clean audio.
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
          Simple creator plans coming soon.
        </p>
      </div>
    </section>
  );
}
