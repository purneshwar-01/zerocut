import { useEffect, useState } from "react";

/* ZeroCut V2.6 Interactive Before / After Showcase:
   - 2 Niche Modes: Podcast / Interview (16:9) & Talking-Head Reel (9:16)
   - Plug-and-play real <video> auto-slots under /samples/*.mp4
     (checks Content-Type starts with "video/" so SPA HTML fallback never breaks)
   - Crisp animated Paper & Ink interactive simulator fallback until real MP4s exist. */

type NicheMode = "podcast" | "talking";
type EditMode = "before" | "after";

const SAMPLE_SLOTS: Record<NicheMode, { raw: string; edited: string }> = {
  podcast: {
    raw: "/samples/podcast-raw.mp4",
    edited: "/samples/podcast-edited.mp4",
  },
  talking: {
    raw: "/samples/talking-raw.mp4",
    edited: "/samples/talking-edited.mp4",
  },
};

const PODCAST_BARS = [
  58, 76, 68, 12, 10, 11, 38, 42, 82, 90, 74, 10, 12, 86, 78, 92, 64, 14, 10, 11, 70, 88, 76, 54,
];
const REEL_BARS = [
  74, 88, 82, 12, 10, 36, 94, 86, 90, 10, 12, 80, 92, 72, 11, 84, 96, 68,
];

function useVideoSlotAvailable(rawUrl: string, editedUrl: string): boolean {
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setAvailable(false);
    const probe = async (url: string) => {
      try {
        const res = await fetch(url, { method: "HEAD" });
        const ct = (res.headers.get("content-type") ?? "").toLowerCase();
        return res.ok && ct.includes("video/");
      } catch {
        return false;
      }
    };
    void Promise.all([probe(rawUrl), probe(editedUrl)]).then(([r, e]) => {
      if (!cancelled) setAvailable(r && e);
    });
    return () => {
      cancelled = true;
    };
  }, [rawUrl, editedUrl]);

  return available;
}

export default function BeforeAfterPreview() {
  const [niche, setNiche] = useState<NicheMode>("podcast");
  const [mode, setMode] = useState<EditMode>("after");
  const [tick, setTick] = useState(0);

  const slots = SAMPLE_SLOTS[niche];
  const hasRealVideos = useVideoSlotAvailable(slots.raw, slots.edited);

  useEffect(() => {
    if (hasRealVideos) return;
    const id = window.setInterval(() => setTick((n) => (n + 1) % 12), 480);
    return () => window.clearInterval(id);
  }, [hasRealVideos]);

  const bars = niche === "podcast" ? PODCAST_BARS : REEL_BARS;
  const shownBars = mode === "after" ? bars.filter((b) => b >= 50) : bars;
  const activeStep = tick % 3;

  return (
    <div className="mt-14 max-w-5xl mx-auto text-left">
      <div className="card-ink bg-cream overflow-hidden !rounded-2xl shadow-[6px_6px_0_0_var(--color-ink)] hover:transform-none hover:shadow-[6px_6px_0_0_var(--color-ink)]">
        {/* Top Controls: Niche Mode Switch + Raw vs ZeroCut Edited Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-sand border-b-2 border-ink">
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex rounded-lg border-2 border-ink bg-cream p-0.5"
              role="tablist"
              aria-label="Choose video format preview"
            >
              <button
                type="button"
                role="tab"
                aria-selected={niche === "podcast"}
                onClick={() => setNiche("podcast")}
                className={`px-3 py-1 rounded-md font-mono text-[11px] font-bold uppercase tracking-wider transition-colors ${
                  niche === "podcast" ? "bg-ink text-cream" : "text-dune-600 hover:text-ink"
                }`}
              >
                Podcast / Interview
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={niche === "talking"}
                onClick={() => setNiche("talking")}
                className={`px-3 py-1 rounded-md font-mono text-[11px] font-bold uppercase tracking-wider transition-colors ${
                  niche === "talking" ? "bg-ink text-cream" : "text-dune-600 hover:text-ink"
                }`}
              >
                Talking-Head Reel
              </button>
            </div>

            <span className="hidden sm:inline-block tag px-2.5 py-0.5 text-[11px] font-mono text-ink bg-cream">
              {niche === "podcast" ? "16:9 · 7:21 → 6:48" : "9:16 · 1:18 → 0:46"}
            </span>
          </div>

          <div
            className="inline-flex rounded-lg border-2 border-ink bg-cream p-0.5"
            role="group"
            aria-label="Toggle raw before and ZeroCut edited preview"
          >
            <button
              type="button"
              onClick={() => setMode("before")}
              aria-pressed={mode === "before"}
              className={`px-3.5 py-1 rounded-md font-mono text-[11px] font-bold uppercase tracking-wider transition-colors ${
                mode === "before" ? "bg-ink text-cream" : "text-dune-600 hover:text-ink"
              }`}
            >
              Raw
            </button>
            <button
              type="button"
              onClick={() => setMode("after")}
              aria-pressed={mode === "after"}
              className={`px-3.5 py-1 rounded-md font-mono text-[11px] font-bold uppercase tracking-wider transition-colors ${
                mode === "after" ? "bg-brand text-cream" : "text-dune-600 hover:text-ink"
              }`}
            >
              ZeroCut Edited
            </button>
          </div>
        </div>

        {/* Stage Body */}
        <div className="bg-ink text-cream px-5 py-6 md:px-8">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4 text-[11px] font-mono">
            <span className={mode === "after" ? "text-keep font-bold" : "text-cut font-bold"}>
              {mode === "after"
                ? niche === "podcast"
                  ? "● STUDIO EDIT · VIRTUAL 3-CAM + MOTION + B-ROLL"
                  : "● REEL EDIT · HIERARCHY CAPS + WAVE + PUNCH ZOOM"
                : "● RAW RECORDING · STATIC FRAME + DEAD AIR"}
            </span>
            <span className="text-dune-400">
              {hasRealVideos
                ? "Real sample video"
                : "Interactive studio simulator"}
            </span>
          </div>

          {/* Plug-and-play real <video> auto-slot when sample MP4s exist */}
          {hasRealVideos ? (
            <div className={`mx-auto rounded-xl overflow-hidden border-2 border-line bg-black ${niche === "talking" ? "max-w-[280px] aspect-[9/16]" : "aspect-video w-full"}`}>
              <video
                key={`${niche}-${mode}`}
                src={mode === "before" ? slots.raw : slots.edited}
                autoPlay
                loop
                muted
                playsInline
                className="w-full h-full object-cover"
              />
            </div>
          ) : niche === "podcast" ? (
            /* Podcast / Interview (16:9) Animated Simulator */
            <div className="grid md:grid-cols-12 gap-4 items-stretch">
              <div className="md:col-span-8 relative aspect-video rounded-xl border-2 border-line bg-panel overflow-hidden p-4 flex flex-col justify-between">
                {/* Frame badge */}
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span className={`px-2 py-0.5 rounded border ${mode === "after" ? "bg-keep/20 text-keep border-keep/60 font-bold" : "bg-ink/80 text-dune-400 border-line"}`}>
                    {mode === "after" ? "CAM · 1.95× ACTIVE SPEAKER" : "WIDE STATIC · 1.00×"}
                  </span>
                  {mode === "after" ? (
                    <span className="px-2 py-0.5 rounded bg-accent text-ink font-bold">
                      -3 Retakes · -6 Pauses
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded bg-cut/25 text-cut border border-cut/60">
                      Dead air 1.8s
                    </span>
                  )}
                </div>

                {/* Stylized 2-speaker studio illustration */}
                <div className="flex-1 flex items-center justify-center gap-6 my-2">
                  {mode === "before" ? (
                    <>
                      <div className="flex flex-col items-center opacity-70">
                        <div className="w-12 h-12 rounded-full bg-panel2 border border-line" />
                        <div className="w-20 h-10 rounded-t-2xl bg-panel2 border border-line mt-1" />
                        <span className="font-mono text-[9px] text-dune-500 mt-1">Host</span>
                      </div>
                      <div className="flex flex-col items-center opacity-70">
                        <div className="w-12 h-12 rounded-full bg-panel2 border border-line" />
                        <div className="w-20 h-10 rounded-t-2xl bg-panel2 border border-line mt-1" />
                        <span className="font-mono text-[9px] text-dune-500 mt-1">Guest</span>
                      </div>
                    </>
                  ) : (
                    <div className="flex items-center gap-5 w-full max-w-md justify-center">
                      {/* Zoomed active speaker cutout */}
                      <div className="relative flex flex-col items-center">
                        <div className="w-20 h-20 rounded-full bg-cream border-[3px] border-accent shadow-[0_0_0_4px_rgba(255,90,31,0.2)] grid place-items-center font-display font-extrabold text-ink text-xl">
                          A
                        </div>
                        <div className="w-28 h-12 rounded-t-3xl bg-cream border-x-[3px] border-t-[3px] border-accent mt-1" />
                      </div>
                      {/* Editorial Cream Career Path card */}
                      <div className="rounded-xl bg-[#F6F4EF] text-[#111111] border-2 border-[#E2DDD3] px-3.5 py-2.5 shadow-[4px_4px_0_0_#0b0a08] min-w-[165px]">
                        <div className="font-mono text-[8px] font-bold uppercase tracking-widest text-[#5C5850]">
                          Career Path
                        </div>
                        <div className="mt-1.5 space-y-1 text-[10px] font-bold">
                          {["Engineer", "Architect", "Founder"].map((step, idx) => (
                            <div
                              key={step}
                              className={`flex items-center gap-1.5 rounded px-1.5 py-0.5 ${
                                idx === activeStep ? "bg-[#F4E84A] text-[#111111]" : "text-[#5C5850]"
                              }`}
                            >
                              <span className="font-mono text-[9px]">0{idx + 1}</span>
                              <span>{step}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Caption line */}
                <div className="text-center">
                  {mode === "after" ? (
                    <div className="inline-flex flex-wrap items-center justify-center gap-1.5 px-3 py-1 rounded-lg bg-ink/90 border border-line text-sm md:text-base font-display font-extrabold">
                      <span className="text-dune-300">Yeh</span>
                      <span className={tick % 4 === 1 ? "text-accent" : "text-cream"}>product</span>
                      <span className={tick % 4 === 2 ? "bg-accent text-ink px-1.5 rounded" : "text-gold"}>10×</span>
                      <span className="text-cream">scale hua.</span>
                    </div>
                  ) : (
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-ink/70 border border-line text-xs font-mono text-dune-400">
                      <span className="line-through text-gold">um matlab</span>
                      <span>yeh... product scale hua</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Right editorial readout */}
              <div className="md:col-span-4 rounded-xl border border-line bg-panel p-4 flex flex-col justify-between gap-3">
                <div>
                  <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-accent mb-2">
                    {mode === "after" ? "Applied Layers" : "Raw Issues Found"}
                  </div>
                  <ul className="space-y-2 text-xs font-mono">
                    {mode === "after" ? (
                      <>
                        <li className="flex justify-between text-cream"><span>Silence Cuts</span><span className="text-keep font-bold">✓ 6 cuts</span></li>
                        <li className="flex justify-between text-cream"><span>True Retakes</span><span className="text-keep font-bold">✓ 3 cuts</span></li>
                        <li className="flex justify-between text-cream"><span>Virtual 3-Cam</span><span className="text-keep font-bold">1.95×</span></li>
                        <li className="flex justify-between text-cream"><span>Editorial Motion</span><span className="text-accent font-bold">12 cards</span></li>
                        <li className="flex justify-between text-cream"><span>Stock B-Roll</span><span className="text-gold font-bold">10 clips</span></li>
                      </>
                    ) : (
                      <>
                        <li className="flex justify-between text-dune-300"><span>Dead air gaps</span><span className="text-cut font-bold">6 found</span></li>
                        <li className="flex justify-between text-dune-300"><span>Aborted retakes</span><span className="text-gold font-bold">3 found</span></li>
                        <li className="flex justify-between text-dune-300"><span>Camera angles</span><span className="text-dune-500">1 static</span></li>
                        <li className="flex justify-between text-dune-300"><span>Visual pacing</span><span className="text-dune-500">No B-Roll</span></li>
                      </>
                    )}
                  </ul>
                </div>
                <div className="pt-2 border-t border-line font-mono text-[10px] text-dune-400">
                  {mode === "after" ? "4 non-orange editorial palettes ready" : "Toggle ZeroCut Edited to compare"}
                </div>
              </div>
            </div>
          ) : (
            /* Talking-Head Reel (9:16) Animated Simulator */
            <div className="grid md:grid-cols-12 gap-5 items-center">
              <div className="md:col-span-5 flex justify-center">
                <div className="relative w-[220px] aspect-[9/16] rounded-2xl border-2 border-line bg-panel overflow-hidden p-3 flex flex-col justify-between">
                  {/* Top Pill / B-Roll Split card */}
                  <div className="flex items-center justify-between text-[8px] font-mono">
                    <span className={`px-1.5 py-0.5 rounded ${mode === "after" ? "bg-accent text-ink font-bold" : "bg-cut/25 text-cut border border-cut/60"}`}>
                      {mode === "after" ? "PUNCH ZOOM 1.12×" : "RAW TAKE"}
                    </span>
                    {mode === "after" && (
                      <span className="px-1.5 py-0.5 rounded bg-gold text-ink font-bold">B-ROLL SPLIT</span>
                    )}
                  </div>

                  {/* Behind-Speaker Wave + Speaker Silhouette + Side Slide-In */}
                  <div className="relative flex-1 flex items-center justify-center my-2">
                    {mode === "after" && (
                      <svg viewBox="0 0 200 100" className="absolute inset-x-0 top-1/2 -translate-y-1/2 w-full h-24 opacity-80" aria-hidden="true">
                        <path
                          d="M0 55 Q 50 18, 100 55 T 200 55"
                          fill="none"
                          stroke="#38BDF8"
                          strokeWidth="7"
                          strokeLinecap="round"
                        />
                        <path
                          d="M0 68 Q 50 32, 100 68 T 200 68"
                          fill="none"
                          stroke="#2DD4BF"
                          strokeWidth="3"
                          strokeLinecap="round"
                        />
                      </svg>
                    )}

                    <div className={`relative z-10 flex flex-col items-center transition-transform duration-300 ${mode === "after" && tick % 4 === 2 ? "scale-110" : "scale-100"}`}>
                      <div className={`w-14 h-14 rounded-full border-2 ${mode === "after" ? "bg-cream border-accent" : "bg-panel2 border-line opacity-75"}`} />
                      <div className={`w-24 h-16 rounded-t-3xl border-x-2 border-t-2 mt-1 ${mode === "after" ? "bg-cream border-accent" : "bg-panel2 border-line opacity-75"}`} />
                    </div>

                    {mode === "after" && (
                      <div className="z-20 absolute right-0 top-5 rounded-lg bg-[#F6F4EF] text-[#111111] border border-[#E2DDD3] px-2 py-1 shadow-[2px_2px_0_0_#0b0a08]">
                        <div className="font-mono text-[6px] font-bold uppercase text-[#5C5850]">Metric</div>
                        <div className="font-display font-extrabold text-xs leading-none">3.2×</div>
                      </div>
                    )}
                  </div>

                  {/* Small-Small-BIG Hierarchy Captions */}
                  <div className="text-center pb-2">
                    {mode === "after" ? (
                      <div className="leading-none">
                        <div className="font-sans text-[10px] font-semibold text-dune-300">We scaled</div>
                        <div className="font-display font-extrabold text-3xl text-accent tracking-tight my-0.5">
                          FASTER
                        </div>
                        <div className="font-sans text-[10px] font-semibold text-dune-300">with zero bloat</div>
                      </div>
                    ) : (
                      <div className="text-[10px] font-mono text-dune-400">
                        so uh we scaled <span className="text-cut">[pause]</span> faster
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="md:col-span-7 rounded-xl border border-line bg-panel p-5 space-y-3">
                <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-accent">
                  {mode === "after" ? "Vertical Reel Pipeline" : "Unedited Vertical Take"}
                </div>
                <h3 className="font-display font-extrabold text-xl text-cream">
                  {mode === "after"
                    ? "Small-Small-BIG captions + living depth layers"
                    : "Static take with long breath gaps"}
                </h3>
                <p className="text-xs text-dune-300 leading-relaxed">
                  {mode === "after"
                    ? "Behind-speaker animated waves, side metric slide-ins, split-screen B-Roll, and spring punch zooms keep every second of your Reel engaging — exported straight to 1080p/4K MP4."
                    : "Switch to ZeroCut Edited to preview hierarchy typography, behind-speaker waves, slide-in callouts, and surgical dead-air trimming."}
                </p>
              </div>
            </div>
          )}

          {/* Stylized audio waveform strip */}
          <div className="mt-5 rounded-xl bg-panel border border-line px-4 py-3">
            <div className="h-12 flex items-center gap-[3px]" aria-hidden="true">
              {shownBars.map((h, idx) => {
                const bg =
                  h < 20 ? "bg-cut" : h < 46 ? "bg-gold" : mode === "after" ? "bg-keep" : "bg-dune-300";
                return (
                  <div
                    key={`${niche}-${mode}-${idx}`}
                    className={`flex-1 rounded-sm transition-all duration-200 ${bg}`}
                    style={{ height: `${h}%` }}
                  />
                );
              })}
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-dune-400">
              <span>{mode === "after" ? "Kept speech · 35ms smooth crossfade" : "Red = dead air · Gold = filler/retake"}</span>
              <span className="text-cream font-bold">
                {mode === "after" ? "Ready for MP4 export" : "Click ZeroCut Edited to compare"}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
