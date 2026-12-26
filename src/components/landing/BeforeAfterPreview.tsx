import { useEffect, useState } from "react";

/* Interactive Paper & Ink editorial Before / After mini-preview.
   Zero gradients, solid ink borders, hard offset shadows, zero heavy media. */

interface Bar {
  h: number; // 10..100
  kind: "keep" | "dead" | "filler";
}

const RAW_BARS: Bar[] = [
  { h: 64, kind: "keep" }, { h: 82, kind: "keep" }, { h: 74, kind: "keep" }, { h: 56, kind: "keep" },
  { h: 12, kind: "dead" }, { h: 10, kind: "dead" }, { h: 14, kind: "dead" }, { h: 10, kind: "dead" },
  { h: 36, kind: "filler" }, { h: 42, kind: "filler" }, { h: 28, kind: "filler" },
  { h: 78, kind: "keep" }, { h: 92, kind: "keep" }, { h: 86, kind: "keep" }, { h: 68, kind: "keep" },
  { h: 10, kind: "dead" }, { h: 10, kind: "dead" }, { h: 12, kind: "dead" },
  { h: 88, kind: "keep" }, { h: 72, kind: "keep" }, { h: 95, kind: "keep" }, { h: 80, kind: "keep" },
  { h: 40, kind: "filler" }, { h: 34, kind: "filler" },
  { h: 10, kind: "dead" }, { h: 12, kind: "dead" }, { h: 10, kind: "dead" }, { h: 10, kind: "dead" },
  { h: 66, kind: "keep" }, { h: 84, kind: "keep" }, { h: 90, kind: "keep" }, { h: 72, kind: "keep" },
  { h: 14, kind: "dead" }, { h: 10, kind: "dead" },
  { h: 76, kind: "keep" }, { h: 88, kind: "keep" }, { h: 62, kind: "keep" }, { h: 54, kind: "keep" },
];

const AFTER_BARS = RAW_BARS.filter((b) => b.kind === "keep");

const BEFORE_WORDS = ["So", "um,", "today", "…", "basically", "we", "ship", "faster"];
const AFTER_WORDS = ["Today", "we", "ship", "10×", "faster."];

export default function BeforeAfterPreview() {
  const [mode, setMode] = useState<"before" | "after">("after");
  const [wordIdx, setWordIdx] = useState(0);

  const words = mode === "before" ? BEFORE_WORDS : AFTER_WORDS;

  useEffect(() => {
    setWordIdx(0);
    const id = window.setInterval(() => {
      setWordIdx((prev) => (prev + 1) % words.length);
    }, mode === "before" ? 560 : 380);
    return () => window.clearInterval(id);
  }, [mode, words.length]);

  const bars = mode === "before" ? RAW_BARS : AFTER_BARS;

  return (
    <div className="mt-14 max-w-4xl mx-auto text-left">
      <div className="card-ink bg-cream overflow-hidden !rounded-2xl shadow-[6px_6px_0_0_var(--color-ink)] hover:transform-none hover:shadow-[6px_6px_0_0_var(--color-ink)]">
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-sand border-b-2 border-ink">
          <div className="flex items-center gap-2.5">
            <span className="font-mono text-[11px] font-bold uppercase tracking-widest text-ink">
              Interactive Preview
            </span>
            <span className="tag px-2.5 py-0.5 text-[11px] font-mono text-ink bg-cream">
              1:18 → 0:46 · 41% tighter
            </span>
          </div>

          <div
            className="inline-flex rounded-lg border-2 border-ink bg-cream p-0.5"
            role="group"
            aria-label="Toggle raw before and edited after preview"
          >
            <button
              type="button"
              onClick={() => setMode("before")}
              aria-pressed={mode === "before"}
              className={`px-3.5 py-1 rounded-md font-mono text-[11px] font-bold uppercase tracking-wider transition-colors ${
                mode === "before" ? "bg-ink text-cream" : "text-dune-600 hover:text-ink"
              }`}
            >
              Before · Raw
            </button>
            <button
              type="button"
              onClick={() => setMode("after")}
              aria-pressed={mode === "after"}
              className={`px-3.5 py-1 rounded-md font-mono text-[11px] font-bold uppercase tracking-wider transition-colors ${
                mode === "after" ? "bg-brand text-cream" : "text-dune-600 hover:text-ink"
              }`}
            >
              After · Cut
            </button>
          </div>
        </div>

        {/* Simulated Studio Monitor + Kinetic Caption */}
        <div className="bg-ink text-cream px-5 py-7 md:px-8">
          <div className="flex items-center justify-between mb-4 text-[11px] font-mono">
            <span className={mode === "after" ? "text-keep font-bold" : "text-cut font-bold"}>
              {mode === "after" ? "● TIGHT EDIT · 0:46" : "● RAW RECORDING · 1:18"}
            </span>
            <span className="text-dune-400">
              {mode === "after"
                ? "11 pauses + 2 fillers cut · zooms & hook synced"
                : "dead air & fillers highlighted in red / gold"}
            </span>
          </div>

          {/* Animated kinetic caption line */}
          <div className="min-h-[54px] flex flex-wrap items-center justify-center gap-x-2 gap-y-1.5 mb-7 px-3 py-3 rounded-xl bg-panel border border-line">
            {words.map((w, i) => {
              const active = i === wordIdx;
              const isJunk = mode === "before" && (w === "um," || w === "…" || w === "basically");
              return (
                <span
                  key={`${mode}-${i}-${w}`}
                  className={`font-display font-extrabold text-xl md:text-2xl px-1.5 py-0.5 rounded-md transition-colors ${
                    mode === "after" && active
                      ? "bg-accent text-ink"
                      : isJunk
                        ? "line-through text-gold bg-gold/15"
                        : active
                          ? "text-cream underline decoration-accent decoration-2 underline-offset-4"
                          : "text-dune-300"
                  }`}
                >
                  {w}
                </span>
              );
            })}
          </div>

          {/* Stylized audio waveform timeline */}
          <div className="rounded-xl bg-panel border border-line p-4">
            <div className="h-20 flex items-center gap-[3px] md:gap-1" aria-hidden="true">
              {bars.map((bar, idx) => {
                const bg =
                  bar.kind === "keep"
                    ? mode === "after"
                      ? "bg-keep"
                      : "bg-dune-300"
                    : bar.kind === "filler"
                      ? "bg-gold"
                      : "bg-cut";
                return (
                  <div
                    key={`${mode}-${idx}`}
                    className={`flex-1 rounded-sm transition-all duration-200 ${bg} ${
                      bar.kind !== "keep" ? "opacity-85" : ""
                    }`}
                    style={{ height: `${bar.h}%` }}
                  />
                );
              })}
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-dune-400">
              <div className="flex items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span className={`w-2.5 h-2.5 rounded-[2px] ${mode === "after" ? "bg-keep" : "bg-dune-300"}`} />
                  Kept speech
                </span>
                {mode === "before" && (
                  <>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-[2px] bg-cut" />
                      Dead air cut
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-[2px] bg-gold" />
                      Filler / retake
                    </span>
                  </>
                )}
              </div>
              <span className="text-cream font-bold">
                {mode === "after" ? "Ready for MP4 export" : "Click After to see the cut"}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
