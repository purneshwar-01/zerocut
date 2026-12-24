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
    <section id="compare" className="py-24 px-5">
      <div className="max-w-5xl mx-auto">
        <h2 className="text-3xl md:text-5xl font-extrabold tracking-tight text-center">
          ZeroCut vs CutAI
        </h2>
        <p className="text-center text-zinc-500 mt-4 max-w-xl mx-auto">
          CutAI built a great product — then put it behind a paywall and an iPhone-only app.
          We took the same ideas and made them free, open and multiplatform.
        </p>
        <div className="mt-12 card overflow-hidden">
          <div className="grid grid-cols-[1fr_1fr_1fr] text-sm">
            <div className="px-4 py-4 text-zinc-500 font-medium border-b border-line">Feature</div>
            <div className="px-4 py-4 text-zinc-400 font-semibold border-b border-line bg-panel2/60">CutAI</div>
            <div className="px-4 py-4 font-bold border-b border-line bg-accent/10 text-accent">ZeroCut</div>
            {ROWS.map(([f, a, b], i) => (
              <div key={f} className="contents">
                <div className={`px-4 py-3.5 text-zinc-300 border-b border-line ${i === ROWS.length - 1 ? "" : ""}`}>
                  {f}
                </div>
                <div className={`px-4 py-3.5 text-zinc-500 bg-panel2/60 border-b border-line`}>{a}</div>
                <div className={`px-4 py-3.5 text-white bg-accent/[0.06] border-b border-line font-medium`}>{b}</div>
              </div>
            ))}
          </div>
        </div>
        <p className="text-xs text-zinc-600 mt-4 text-center">
          CutAI details from their public site (usecutai.com) as of December 2026. ZeroCut is an independent
          open-source project, not affiliated with CutAI.
        </p>
      </div>
    </section>
  );
}
