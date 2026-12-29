import { useEffect, useMemo, useState } from "react";

/* ZeroCut V2.6.1 Living Multi-Track Studio Timeline Showcase:
   - Zero cartoon/2D stick figures — authentic animated pro editor timeline
   - Preserves plug-and-play /samples/*.mp4 real <video> auto-slots via HEAD video/ check
   - Clean & readable on 390px mobile and desktop alike */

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

const RAW_WAVE = [
  66, 84, 72, 10, 8, 9, 10, 44, 38, 10, 9, 78, 94, 82, 68, 11, 8, 10, 86, 76, 95, 70, 36, 40, 9, 8, 10, 74, 88, 78, 62, 10, 8, 76, 90, 68,
];
const EDITED_WAVE = [
  74, 88, 78, 82, 95, 86, 72, 90, 78, 96, 84, 76, 88, 92, 80, 70, 86, 94, 74, 84, 90, 78, 82, 68,
];

interface CueBeat {
  from: number;
  to: number;
  lead: string;
  hero: string;
  tail: string;
  rawText: string;
}

const PODCAST_CUES: CueBeat[] = [
  {
    from: 0,
    to: 33,
    lead: "We went from",
    hero: "IDEA",
    tail: "to first 100 users",
    rawText: "um— basically we went from... like an idea to",
  },
  {
    from: 33,
    to: 66,
    lead: "and scaled",
    hero: "3.2×",
    tail: "without raising",
    rawText: "so basically we— sorry, wait— scaled faster without",
  },
  {
    from: 66,
    to: 100,
    lead: "every founder needs",
    hero: "SPEED",
    tail: "over perfection",
    rawText: "uh... matlab every founder needs speed over—",
  },
];

const REEL_CUES: CueBeat[] = [
  {
    from: 0,
    to: 34,
    lead: "Stop wasting",
    hero: "HOURS",
    tail: "cutting dead air",
    rawText: "so um stop wasting... [1.6s pause] hours cutting",
  },
  {
    from: 34,
    to: 67,
    lead: "ZeroCut turns",
    hero: "ONE",
    tail: "camera into three",
    rawText: "uh zerocut turns... wait— one camera into three",
  },
  {
    from: 67,
    to: 100,
    lead: "and ships in",
    hero: "4K 60",
    tail: "in minutes",
    rawText: "and yeah like ships in 4K... basically fast",
  },
];

function fmtDemoTime(progressPct: number, totalSec: number): string {
  const sec = Math.max(0, Math.min(totalSec, Math.floor((progressPct / 100) * totalSec)));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
}

export default function BeforeAfterPreview() {
  const [niche, setNiche] = useState<NicheMode>("podcast");
  const [mode, setMode] = useState<EditMode>("after");
  const [playhead, setPlayhead] = useState(28);

  const slots = SAMPLE_SLOTS[niche];
  const hasRealVideos = useVideoSlotAvailable(slots.raw, slots.edited);

  // Smooth continuous playhead sweep
  useEffect(() => {
    if (hasRealVideos) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const speed = mode === "after" ? 11.5 : 8.5;
      setPlayhead((prev) => (prev + dt * speed) % 100);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [hasRealVideos, mode]);

  const cues = niche === "podcast" ? PODCAST_CUES : REEL_CUES;
  const activeCue = useMemo(
    () => cues.find((c) => playhead >= c.from && playhead <= c.to) ?? cues[0],
    [cues, playhead]
  );

  const totalSec = niche === "podcast" ? (mode === "after" ? 408 : 441) : mode === "after" ? 46 : 78;
  const wave = mode === "after" ? EDITED_WAVE : RAW_WAVE;

  const camTracks = [
    { label: "WIDE 1.0×", start: 0, end: 22, close: false },
    { label: "LEFT 1.95×", start: 22, end: 52, close: true },
    { label: "RIGHT 1.95×", start: 52, end: 80, close: true },
    { label: "WIDE 1.0×", start: 80, end: 100, close: false },
  ];
  const brollTracks = [
    { label: niche === "podcast" ? "startup office" : "coding laptop", start: 18, end: 36 },
    { label: niche === "podcast" ? "analytics screen" : "creator desk", start: 60, end: 78 },
  ];
  const motionTracks = [
    { label: niche === "podcast" ? "Career Path" : "Behind Wave", start: 34, end: 56 },
    { label: niche === "podcast" ? "3.2× Stat" : "Slide-In +3.2×", start: 74, end: 94 },
  ];

  return (
    <div className="mt-14 max-w-5xl mx-auto text-left">
      <div className="rounded-2xl border-2 border-ink bg-cream overflow-hidden shadow-[6px_6px_0_0_var(--color-ink)]">
        {/* Top Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-5 py-3.5 bg-sand border-b-2 border-ink">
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
                className={`px-2.5 sm:px-3 py-1 rounded-md font-mono text-[10px] sm:text-[11px] font-bold uppercase tracking-wider transition-colors ${
                  niche === "podcast" ? "bg-ink text-cream" : "text-dune-600 hover:text-ink"
                }`}
              >
                Podcast (16:9)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={niche === "talking"}
                onClick={() => setNiche("talking")}
                className={`px-2.5 sm:px-3 py-1 rounded-md font-mono text-[10px] sm:text-[11px] font-bold uppercase tracking-wider transition-colors ${
                  niche === "talking" ? "bg-ink text-cream" : "text-dune-600 hover:text-ink"
                }`}
              >
                Talking-Head (9:16)
              </button>
            </div>
            <span className="hidden sm:inline-block rounded-md border-2 border-ink bg-cream px-2.5 py-0.5 text-[11px] font-mono font-bold text-ink">
              {niche === "podcast" ? "7:21 → 6:48 · -0:33 trimmed" : "1:18 → 0:46 · -0:32 trimmed"}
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
              className={`px-3 py-1 rounded-md font-mono text-[10px] sm:text-[11px] font-bold uppercase tracking-wider transition-colors ${
                mode === "before" ? "bg-ink text-cream" : "text-dune-600 hover:text-ink"
              }`}
            >
              Raw
            </button>
            <button
              type="button"
              onClick={() => setMode("after")}
              aria-pressed={mode === "after"}
              className={`px-3 py-1 rounded-md font-mono text-[10px] sm:text-[11px] font-bold uppercase tracking-wider transition-colors ${
                mode === "after" ? "bg-brand text-cream" : "text-dune-600 hover:text-ink"
              }`}
            >
              ZeroCut Edited
            </button>
          </div>
        </div>

        {/* Studio Monitor Body */}
        <div className="bg-[#171410] text-[#faf7ee] px-4 sm:px-6 py-5 sm:py-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4 text-[10px] sm:text-[11px] font-mono">
            <span className={mode === "after" ? "text-[#43a55c] font-bold" : "text-[#e5484d] font-bold"}>
              {mode === "after" ? "● ZEROCUT EDITED" : "● RAW UNEDITED"} · {fmtDemoTime(playhead, totalSec)} / {fmtDemoTime(100, totalSec)}
            </span>
            <span className="text-[#c2b8a3]">
              {mode === "after"
                ? niche === "podcast"
                  ? "−0:33 trimmed · 3-Cam + Motion + B-Roll synced"
                  : "−0:32 trimmed · Hierarchy Caps + Wave + Punch Zoom"
                : "Dead air & aborted retakes highlighted"}
            </span>
          </div>

          {hasRealVideos ? (
            <div
              className={`mx-auto rounded-xl overflow-hidden border-2 border-[#3a3427] bg-black ${
                niche === "talking" ? "max-w-[280px] aspect-[9/16]" : "aspect-video w-full"
              }`}
            >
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
          ) : (
            <div className="space-y-4">
              {/* Live Caption Monitor Strip */}
              <div className="rounded-xl border border-[#3a3427] bg-[#1e1b15] px-4 py-5 text-center min-h-[104px] flex flex-col items-center justify-center">
                {mode === "after" ? (
                  <div className="leading-none">
                    <div className="text-[11px] sm:text-xs font-medium tracking-wide text-[#c2b8a3] mb-1">
                      {activeCue.lead}
                    </div>
                    <div className="font-display font-extrabold text-3xl sm:text-5xl tracking-tight text-[#ff5a1f] transition-all duration-200">
                      {activeCue.hero}
                    </div>
                    <div className="text-[11px] sm:text-xs font-medium text-[#faf7ee]/85 mt-1.5">
                      {activeCue.tail}
                    </div>
                  </div>
                ) : (
                  <div className="font-mono text-xs sm:text-sm text-[#a69b84] max-w-xl leading-relaxed">
                    <span className="line-through text-[#e8a33d] bg-[#e8a33d]/15 px-1 rounded mr-1">
                      {activeCue.rawText.split(" ").slice(0, 2).join(" ")}
                    </span>
                    {activeCue.rawText.split(" ").slice(2).join(" ")}
                  </div>
                )}
              </div>

              {/* Animated Multi-Track Timeline */}
              <div className="relative rounded-xl border border-[#3a3427] bg-[#1e1b15] p-3 sm:p-4 overflow-hidden">
                <div className="space-y-2.5 text-[9px] font-mono">
                  {/* Track: AUDIO / WAVEFORM */}
                  <div className="grid grid-cols-[54px_1fr] sm:grid-cols-[68px_1fr] gap-2 items-center">
                    <span className="text-[#c2b8a3] uppercase font-bold tracking-wider">Audio</span>
                    <div className="h-10 rounded-lg bg-[#171410] border border-[#3a3427] px-1.5 flex items-center gap-[2px] sm:gap-[3px] overflow-hidden">
                      {wave.map((h, i) => {
                        const isDead = mode === "before" && h < 16;
                        const isRetake = mode === "before" && h >= 32 && h <= 46;
                        const color = isDead
                          ? "bg-[#e5484d] animate-pulse"
                          : isRetake
                            ? "bg-[#e8a33d]"
                            : mode === "after"
                              ? "bg-[#43a55c]"
                              : "bg-[#857a63]";
                        return (
                          <div
                            key={`${mode}-${i}`}
                            className={`flex-1 rounded-[2px] transition-all duration-300 ${color}`}
                            style={{ height: `${Math.max(12, h)}%` }}
                          />
                        );
                      })}
                    </div>
                  </div>

                  {/* Track: CAM */}
                  <div className="grid grid-cols-[54px_1fr] sm:grid-cols-[68px_1fr] gap-2 items-center">
                    <span className="text-[#43a55c] uppercase font-bold tracking-wider">Cam</span>
                    <div className="relative h-7 rounded-lg bg-[#171410] border border-[#3a3427] overflow-hidden">
                      {mode === "after" ? (
                        camTracks.map((seg) => {
                          const hit = playhead >= seg.start && playhead <= seg.end;
                          return (
                            <div
                              key={seg.label + seg.start}
                              style={{ left: `${seg.start}%`, width: `${seg.end - seg.start - 0.5}%` }}
                              className={`absolute top-1 bottom-1 rounded flex items-center justify-center text-[8px] font-bold truncate px-1 transition-colors ${
                                hit
                                  ? "bg-[#43a55c] text-[#171410]"
                                  : seg.close
                                    ? "bg-[#43a55c]/45 text-[#faf7ee]"
                                    : "bg-[#272318] text-[#c2b8a3]"
                              }`}
                            >
                              {seg.label}
                            </div>
                          );
                        })
                      ) : (
                        <div className="absolute inset-1 rounded bg-[#272318] flex items-center justify-center text-[8px] text-[#857a63]">
                          STATIC WIDE · 1.0×
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Track: B-ROLL */}
                  <div className="grid grid-cols-[54px_1fr] sm:grid-cols-[68px_1fr] gap-2 items-center">
                    <span className="text-[#e8a33d] uppercase font-bold tracking-wider">B-Roll</span>
                    <div className="relative h-7 rounded-lg bg-[#171410] border border-[#3a3427] overflow-hidden">
                      {mode === "after" ? (
                        brollTracks.map((seg) => {
                          const hit = playhead >= seg.start && playhead <= seg.end;
                          return (
                            <div
                              key={seg.label}
                              style={{ left: `${seg.start}%`, width: `${seg.end - seg.start}%` }}
                              className={`absolute top-1 bottom-1 rounded flex items-center justify-center text-[8px] font-bold truncate px-1.5 transition-colors ${
                                hit ? "bg-[#e8a33d] text-[#171410]" : "bg-[#e8a33d]/35 text-[#faf7ee]"
                              }`}
                            >
                              {seg.label}
                            </div>
                          );
                        })
                      ) : (
                        <div className="h-full flex items-center px-2.5 text-[8px] text-[#6b624f]">
                          empty lane — manual stock search required
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Track: MOTION */}
                  <div className="grid grid-cols-[54px_1fr] sm:grid-cols-[68px_1fr] gap-2 items-center">
                    <span className="text-[#ff5a1f] uppercase font-bold tracking-wider">Motion</span>
                    <div className="relative h-7 rounded-lg bg-[#171410] border border-[#3a3427] overflow-hidden">
                      {mode === "after" ? (
                        motionTracks.map((seg) => {
                          const hit = playhead >= seg.start && playhead <= seg.end;
                          return (
                            <div
                              key={seg.label}
                              style={{ left: `${seg.start}%`, width: `${seg.end - seg.start}%` }}
                              className={`absolute top-1 bottom-1 rounded flex items-center justify-center text-[8px] font-bold truncate px-1.5 transition-colors ${
                                hit ? "bg-[#ff5a1f] text-[#171410]" : "bg-[#ff5a1f]/35 text-[#faf7ee]"
                              }`}
                            >
                              {seg.label}
                            </div>
                          );
                        })
                      ) : (
                        <div className="h-full flex items-center px-2.5 text-[8px] text-[#6b624f]">
                          empty lane — hours in After Effects
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Live Sweeping Playhead aligned across all track lanes */}
                <div
                  className="pointer-events-none absolute top-2 bottom-2 left-[66px] sm:left-[84px] right-3 sm:right-4"
                  aria-hidden="true"
                >
                  <div
                    className="absolute top-0 bottom-0 w-[2px] bg-[#faf7ee] shadow-[0_0_8px_rgba(255,255,255,0.45)]"
                    style={{ left: `${playhead}%` }}
                  >
                    <span className="block -ml-[4px] -mt-0.5 w-2.5 h-2.5 bg-[#ff5a1f] rounded-[2px] border border-[#171410]" />
                  </div>
                </div>
              </div>

              {/* Compact Bottom Status Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-[#c2b8a3]">
                <div className="flex flex-wrap items-center gap-3">
                  {mode === "after" ? (
                    <>
                      <span className="inline-flex items-center gap-1.5 text-[#43a55c] font-bold">
                        ✓ {niche === "podcast" ? "−0:33 trimmed" : "−0:32 trimmed"}
                      </span>
                      <span>35ms audio crossfade</span>
                    </>
                  ) : (
                    <>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-[2px] bg-[#e5484d]" /> DEAD AIR
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-[2px] bg-[#e8a33d]" /> ABORTED RETAKE
                      </span>
                    </>
                  )}
                </div>
                <span className="text-[#faf7ee] font-bold">
                  {mode === "after" ? "Export ready · 1080p / 4K 60fps" : "Click ZeroCut Edited to preview"}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
