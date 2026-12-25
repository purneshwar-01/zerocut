"use client";

/* Player with memoized cut-aware playback:
   - Zero-allocation requestAnimationFrame timestamp-skipping loop
   - Clear Before / After toggle
   - Live impact stats (Dead Air Removed, Retakes/Fillers Cut, Pacing Boost %)
   - Styled caption overlay + subtle AI zoom preview */

import { useEffect, useMemo, useRef } from "react";
import { useStudio } from "./StudioApp";
import { keepSegments, mergeCuts } from "@/lib/cuts";
import { fmtTime } from "@/lib/types";
import type { CaptionStyleName } from "@/lib/types";

export default function StudioPlayer() {
  const { s, videoRef, seek, togglePlay, togglePreviewCuts, setPlaying, setCurrentTime } = useStudio();
  const rafRef = useRef(0);
  const lastUpdate = useRef(0);

  // Memoize merged cuts and keep segments so rAF never recomputes 60x/sec
  const merged = useMemo(() => mergeCuts(s.cuts), [s.cuts]);
  const keeps = useMemo(() => keepSegments(s.cuts, s.duration), [s.cuts, s.duration]);

  // Refs read inside rAF for zero-render timestamp-skip playback
  const mergedRef = useRef(merged);
  const keepsRef = useRef(keeps);
  const previewCutsRef = useRef(s.previewCuts);
  const durationRef = useRef(s.duration);

  mergedRef.current = merged;
  keepsRef.current = keeps;
  previewCutsRef.current = s.previewCuts;
  durationRef.current = s.duration;

  // Live impact stats (memoized)
  const stats = useMemo(() => {
    const active = s.cuts.filter((c) => !c.disabled);
    let deadAirSec = 0;
    let retakeFillerSec = 0;
    let retakeFillerCount = 0;
    for (const c of active) {
      const d = Math.max(0, c.end - c.start);
      if (c.kind === "silence") deadAirSec += d;
      else if (c.kind === "retake" || c.kind === "filler") {
        retakeFillerSec += d;
        retakeFillerCount++;
      }
    }
    const outputTotal = keeps.reduce((a, k) => a + (k.end - k.start), 0);
    const removedTotal = Math.max(0, s.duration - outputTotal);
    const pacingBoostPct = s.duration > 0 ? Math.round((removedTotal / s.duration) * 100) : 0;
    return { deadAirSec, retakeFillerSec, retakeFillerCount, outputTotal, pacingBoostPct };
  }, [s.cuts, s.duration, keeps]);

  // metadata
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onMeta = () => {
      if (v.duration && isFinite(v.duration)) {
        setCurrentTime(v.currentTime);
        window.dispatchEvent(new CustomEvent("zerocut:duration", { detail: v.duration }));
      }
    };
    v.addEventListener("loadedmetadata", onMeta);
    return () => v.removeEventListener("loadedmetadata", onMeta);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.videoUrl]);

  // Zero-allocation cut-aware playback loop
  useEffect(() => {
    const loop = () => {
      const v = videoRef.current;
      if (v && !v.paused) {
        const t = v.currentTime;
        const dur = durationRef.current;
        if (previewCutsRef.current && dur > 0) {
          const curMerged = mergedRef.current;
          const curKeeps = keepsRef.current;

          // Linear scan over pre-sorted non-overlapping merged cuts (fast & zero allocations)
          for (let i = 0; i < curMerged.length; i++) {
            const c = curMerged[i];
            if (t >= c.start && t < c.end) {
              const target = Math.min(dur, c.end + 0.005);
              if (curKeeps.length > 0 && target >= curKeeps[curKeeps.length - 1].end) {
                v.pause();
                v.currentTime = curKeeps[curKeeps.length - 1].end;
              } else {
                v.currentTime = target;
              }
              break;
            }
            if (c.start > t) break;
          }
        }
        const now = performance.now();
        if (now - lastUpdate.current > 40) {
          lastUpdate.current = now;
          setCurrentTime(v.currentTime);
        }
      }
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafRef.current);
  }, [setCurrentTime, videoRef]);

  const activeCue = useMemo(
    () =>
      s.captionsOn
        ? s.captions.find((c) => s.currentTime >= c.start && s.currentTime < c.end)
        : undefined,
    [s.captionsOn, s.captions, s.currentTime]
  );

  const activeZoom = useMemo(() => {
    if (!s.previewCuts || !s.aiBlueprint?.zoom_points?.length) return null;
    return (
      s.aiBlueprint.zoom_points.find(
        (z) => s.currentTime >= z.time && s.currentTime < z.time + z.duration
      ) ?? null
    );
  }, [s.previewCuts, s.aiBlueprint, s.currentTime]);

  const outputTime = useMemo(() => {
    let acc = 0;
    for (const k of keeps) {
      if (k.end <= s.currentTime) acc += k.end - k.start;
      else if (k.start < s.currentTime) acc += s.currentTime - k.start;
      else break;
    }
    return acc;
  }, [keeps, s.currentTime]);

  // jump prev/next cut boundary using memoized `merged`
  const jump = (dir: 1 | -1) => {
    const t = videoRef.current?.currentTime ?? 0;
    if (dir === 1) {
      const c = merged.find((cc) => cc.start > t + 0.05);
      if (c) seek(c.start);
    } else {
      for (let i = merged.length - 1; i >= 0; i--) {
        if (merged[i].end < t - 0.05) {
          seek(merged[i].start);
          break;
        }
      }
    }
  };

  return (
    <div className="h-[46vh] lg:h-auto lg:flex-1 lg:min-h-0 flex flex-col bg-black/40 min-w-0">
      {/* Live impact stats strip */}
      <div className="shrink-0 flex flex-wrap items-center gap-2 px-3 py-1.5 border-b border-line bg-panel text-[11px]">
        <div className="flex items-center gap-1.5 chip rounded-md px-2 py-0.5 font-mono tabular-nums" title="Silence removed">
          <span className="text-dune-500 font-sans">Dead Air Removed</span>
          <span className={stats.deadAirSec > 0 ? "text-cut font-bold" : "text-dune-300"}>
            {stats.deadAirSec.toFixed(1)}s
          </span>
        </div>
        <div className="flex items-center gap-1.5 chip rounded-md px-2 py-0.5 font-mono tabular-nums" title="AI or transcript retakes and filler words cut">
          <span className="text-dune-500 font-sans">Retakes/Fillers Cut</span>
          <span className={stats.retakeFillerCount > 0 ? "text-gold font-bold" : "text-dune-300"}>
            {stats.retakeFillerCount} ({stats.retakeFillerSec.toFixed(1)}s)
          </span>
        </div>
        <div className="flex items-center gap-1.5 chip rounded-md px-2 py-0.5 font-mono tabular-nums" title="Percentage of runtime tightened">
          <span className="text-dune-500 font-sans">Pacing Boost</span>
          <span className={stats.pacingBoostPct > 0 ? "text-keep font-bold" : "text-dune-300"}>
            {stats.pacingBoostPct}%
          </span>
        </div>
        {activeZoom && (
          <div className="flex items-center gap-1 rounded-md px-2 py-0.5 bg-gold/15 border border-gold/40 text-gold font-mono text-[10px]">
            ZOOM {activeZoom.scale.toFixed(2)}×
          </div>
        )}
        <div className="flex-1" />
        {/* Clear Before / After segmented toggle */}
        <div
          className="inline-flex rounded-lg border border-line bg-ink p-0.5"
          role="group"
          aria-label="Before and After preview toggle"
        >
          <button
            onClick={() => s.previewCuts && togglePreviewCuts()}
            aria-pressed={!s.previewCuts}
            className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold transition-colors ${
              !s.previewCuts ? "bg-panel2 text-cream" : "text-dune-500 hover:text-dune-300"
            }`}
          >
            Before
          </button>
          <button
            onClick={() => !s.previewCuts && togglePreviewCuts()}
            aria-pressed={s.previewCuts}
            className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold transition-colors ${
              s.previewCuts ? "bg-accent text-ink" : "text-dune-500 hover:text-dune-300"
            }`}
          >
            After
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 relative flex items-center justify-center bg-black overflow-hidden">
        <video
          ref={videoRef}
          src={s.videoUrl ?? undefined}
          className="max-h-full max-w-full transition-transform duration-200 ease-out"
          style={activeZoom ? { transform: `scale(${activeZoom.scale})` } : undefined}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onClick={togglePlay}
          playsInline
        />
        {activeCue && (
          <CaptionOverlay
            cue={activeCue}
            style={s.settings.captionStyle}
            pos={s.settings.captionPos}
            sizePct={s.settings.captionSize}
          />
        )}
      </div>

      <div className="shrink-0 h-14 flex items-center gap-2 px-3 border-t border-line bg-panel">
        <button
          onClick={togglePlay}
          aria-label={s.playing ? "Pause video (Space)" : "Play video (Space)"}
          className="w-9 h-9 rounded-full bg-cream text-ink font-bold hover:scale-105 transition-transform grid place-items-center"
          title="Play/Pause (Space)"
        >
          {s.playing ? "⏸" : "▶"}
        </button>
        <button
          onClick={() => jump(-1)}
          aria-label="Jump to previous cut"
          className="chip rounded-lg px-2.5 py-1.5 text-xs hover:border-accent"
          title="Previous cut"
        >
          ⏮ cut
        </button>
        <button
          onClick={() => jump(1)}
          aria-label="Jump to next cut"
          className="chip rounded-lg px-2.5 py-1.5 text-xs hover:border-accent"
          title="Next cut"
        >
          cut ⏭
        </button>
        <span className="text-xs text-dune-400 font-mono tabular-nums ml-1" title="source time">
          {fmtTime(s.currentTime, true)}
        </span>
        {s.previewCuts && (
          <span className="text-xs text-accent font-mono tabular-nums" title="output time with cuts applied">
            → out {fmtTime(outputTime, true)} / {fmtTime(stats.outputTotal)}
          </span>
        )}
        <div className="flex-1" />
        <span className="hidden md:inline text-[11px] text-dune-600">
          Space play · ←→ seek · C before/after · D jump cut · Z undo
        </span>
      </div>
    </div>
  );
}

function CaptionOverlay({
  cue,
  style,
  pos,
  sizePct,
}: {
  cue: { text: string };
  style: CaptionStyleName;
  pos: "bottom" | "center" | "top";
  sizePct: number;
}) {
  const base = "absolute left-1/2 -translate-x-1/2 max-w-[86%] text-center pointer-events-none whitespace-pre-wrap";
  const posCls = pos === "bottom" ? "bottom-[6%]" : pos === "center" ? "top-1/2 -translate-y-1/2" : "top-[8%]";
  const fontSize = `calc(${sizePct} * 1vh * 0.55)`;
  const styles: Record<CaptionStyleName, React.CSSProperties> = {
    clean: {
      fontSize,
      fontWeight: 700,
      color: "#fff",
      background: "rgba(23, 20, 16, 0.78)",
      padding: "0.35em 0.7em",
      borderRadius: "0.5em",
      lineHeight: 1.25,
    },
    karaoke: {
      fontSize,
      fontWeight: 800,
      color: "#171410",
      background: "#ff5a1f",
      padding: "0.3em 0.8em",
      borderRadius: "999px",
      lineHeight: 1.2,
    },
    pop: {
      fontSize,
      fontWeight: 900,
      color: "#fff",
      textTransform: "uppercase",
      textShadow: "0 0 6px rgba(0,0,0,0.9), 0 2px 0 #000, -2px 0 0 #ff5a1f, 2px 0 0 #e8a33d",
      lineHeight: 1.15,
    },
    minimal: {
      fontSize,
      fontWeight: 600,
      color: "#fff",
      textShadow: "0 1px 3px rgba(0,0,0,0.95)",
      lineHeight: 1.3,
    },
  };
  return (
    <div className={`${base} ${posCls}`} style={styles[style]}>
      {cue.text}
    </div>
  );
}
