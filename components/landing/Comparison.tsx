const ROWS: [string, string, string][] = [
  ["Price", "$19.99–$89.99 / month", "₹0 — forever"],
  ["Editing limits", "100–unlimited edits / month", "Unlimited"],
  ["Where your video goes", "Uploaded to their servers", "Nowhere — stays on your device"],
  ["Signup", "Account required", "None"],
  ["Watermark", "None (paid)", "None (all plans = the only plan)"],
  ["Platform", "iPhone / iPad only", "Any browser, any OS"],
  ["Auto cut silences", "Yes", "Yes"],
  ["Filler-word removal", "Yes", "Yes"],
  ["Retake detection", "Yes", "Yes"],
  ["Highlights", "Yes", "Yes + you set the target length"],
  ["Captions", "Auto, restyle in app", "Auto + 4 styles + SRT/VTT sidecar"],
  ["Aspect-ratio export", "—", "9:16 / 1:1 / 16:9 center crop"],
  ["Batch queue", "Up to 10", "Unlimited, on-device"],
  ["Transparency", "Closed source", "MIT open source on GitHub"],
];

export default function Comparison() {
  return (
    <section id="compare" className="py-28 px-5 bg-cream">
      <div className="max-w-5xl mx-auto">
        <div className="text-center">
          <div className="font-mono text-sm font-bold uppercase tracking-[0.25em] text-brand mb-4">Compare</div>
          <h2 className="font-display font-extrabold tracking-tight leading-[1.02] text-4xl md:text-6xl">
            ZeroCut vs CutAI
          </h2>
          <p className="text-dune-600 mt-6 text-lg max-w-2xl mx-auto leading-relaxed">
            CutAI built a great product — then put it behind a paywall and an iPhone-only app.
            We took the same ideas and made them free, open and multiplatform.
          </p>
        </div>

        <div className="mt-14 card-ink overflow-hidden !rounded-2xl">
          <div className="grid grid-cols-[1.1fr_1fr_1.1fr] text-[15px]">
            <div className="px-5 py-5 font-mono text-xs font-bold uppercase tracking-widest text-dune-600 border-b-2 border-ink bg-sand">
              Feature
            </div>
            <div className="px-5 py-5 font-bold border-b-2 border-ink border-l-2 bg-sand text-dune-600">
              CutAI
            </div>
            <div className="px-5 py-5 font-bold border-b-2 border-ink border-l-2 bg-ink text-cream">
              ZeroCut
            </div>
            {ROWS.map(([f, a, b], i) => (
              <div key={f} className="contents">
                <div className={`px-5 py-4 font-medium text-ink border-b border-dune-200 ${i % 2 ? "bg-paper" : "bg-cream"}`}>
                  {f}
                </div>
                <div className={`px-5 py-4 text-dune-600 border-b border-l-2 border-dune-200 border-l-ink/20 ${i % 2 ? "bg-paper" : "bg-cream"}`}>
                  {a}
                </div>
                <div className={`px-5 py-4 font-semibold text-ink border-b border-l-2 border-dune-200 border-l-ink bg-paper`}>
                  {b}
                </div>
              </div>
            ))}
          </div>
        </div>
        <p className="text-[13px] text-dune-500 mt-5 text-center">
          CutAI details from their public site (usecutai.com) as of December 2026. ZeroCut is an independent
          open-source project, not affiliated with CutAI.
        </p>
      </div>
    </section>
  );
}
