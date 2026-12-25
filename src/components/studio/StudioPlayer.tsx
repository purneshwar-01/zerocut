"use client";

/* Player with memoized cut-aware playback & 1:1 Retention Overlay Preview:
   - Zero-allocation requestAnimationFrame timestamp-skipping loop
   - Clear Before / After toggle + Safe-Zone Guide toggle
   - Live impact stats (Dead Air Removed, Retakes/Fillers Cut, Pacing Boost %)
   - Unified overlay math shared with WebCodecs export via overlayRenderer.ts:
     kinetic word-by-word EN/HI/Hinglish captions, smooth auto punch-in zooms,
     3s top hook banner, smart auto-reframe crop, and subtle watermark preview. */

import { useEffect, useMemo, useRef } from "react";
import { useStudio } from "./StudioApp";
import { keepSegments, mergeCuts } from "@/lib/cuts";
import { fmtTime } from "@/lib/types";
import type { CaptionStyleName } from "@/lib/types";
import {
  buildZoomEvents,
  captionAnchorYRatio,
  captionFontFamily,
  evaluateZoomScale,
  fontWeightNumber,
  getActiveHookText,
  resolveActiveCaption,
} from "@/lib/overlayRenderer";
import { playPreviewSfx } from "@/lib/audioStudio";

export default function StudioPlayer() {
  const { s, videoRef, seek, togglePlay, togglePreviewCuts, setSettings, setPlaying, setCurrentTime } = useStudio();
  const rafRef = useRef(0);
  const lastUpdate = useRef(0);
  const lastZoomIdxRef = useRef<number>(-1);

  // Memoize merged cuts and keep segments so rAF never recomputes 60x/sec
  const merged = useMemo(() => mergeCuts(s.cuts), [s.cuts]);
  const keeps = useMemo(() => keepSegments(s.cuts, s.duration), [s.cuts, s.duration]);

  const zoomEvents = useMemo(
    () => buildZoomEvents(s.settings, s.aiBlueprint?.zoom_points ?? [], keeps),
    [s.settings, s.aiBlueprint?.zoom_points, keeps]
  );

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

  const outputTime = useMemo(() => {
    let acc = 0;
    for (const k of keeps) {
      if (k.end <= s.currentTime) acc += k.end - k.start;
      else if (k.start < s.currentTime) acc += s.currentTime - k.start;
      else break;
    }
    return acc;
  }, [keeps, s.currentTime]);

  const activeZoomScale = useMemo(
    () => (s.previewCuts ? evaluateZoomScale(outputTime, zoomEvents) : 1),
    [s.previewCuts, outputTime, zoomEvents]
  );

  // Play subtle preview SFX on entering a zoom event while playing
  useEffect(() => {
    if (!s.playing || !s.previewCuts || !s.settings.sfxEnabled) {
      lastZoomIdxRef.current = -1;
      return;
    }
    const idx = zoomEvents.findIndex(
      (ev) => outputTime >= ev.start && outputTime < ev.start + 0.25
    );
    if (idx >= 0 && idx !== lastZoomIdxRef.current) {
      lastZoomIdxRef.current = idx;
      playPreviewSfx(idx % 2 === 0 ? "whoosh" : "pop", s.settings.sfxVolume);
    } else if (idx < 0) {
      lastZoomIdxRef.current = -1;
    }
  }, [s.playing, s.previewCuts, s.settings.sfxEnabled, s.settings.sfxVolume, outputTime, zoomEvents]);

  const activeCaption = useMemo(
    () => (s.captionsOn ? resolveActiveCaption(s.currentTime, s.captions) : null),
    [s.captionsOn, s.captions, s.currentTime]
  );

  const activeHook = useMemo(
    () => (s.previewCuts ? getActiveHookText(outputTime, s.settings, s.aiBlueprint?.hook_text) : null),
    [s.previewCuts, outputTime, s.settings, s.aiBlueprint?.hook_text]
  );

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

  // Aspect-ratio preview frame classes matching smart auto-reframe
  const frameStyle: React.CSSProperties =
    s.settings.ratio === "9:16"
      ? { aspectRatio: "9 / 16", height: "100%", maxHeight: "100%", maxWidth: "100%" }
      : s.settings.ratio === "1:1"
        ? { aspectRatio: "1 / 1", height: "100%", maxHeight: "100%", maxWidth: "100%" }
        : s.settings.ratio === "16:9"
          ? { aspectRatio: "16 / 9", width: "100%", maxHeight: "100%", maxWidth: "100%" }
          : { maxHeight: "100%", maxWidth: "100%" };

  const objPosPct = Math.round(50 + Math.max(-1, Math.min(1, s.settings.reframeOffsetX)) * 50);
  const showWatermark = !(s.isPro && s.settings.hideWatermark);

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
        <div className="flex items-center gap-1.5 chip rounded-md px-2 py-0.5 font-mono tabular-nums" title="Retakes and filler words cut">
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
        {activeZoomScale > 1.01 && (
          <div className="flex items-center gap-1 rounded-md px-2 py-0.5 bg-gold/15 border border-gold/40 text-gold font-mono tabular-nums text-[10px]">
            ZOOM {activeZoomScale.toFixed(2)}×
          </div>
        )}
        <div className="flex-1" />
        {/* Safe-zone guide toggle */}
        <button
          onClick={() => setSettings({ safeZoneGuide: !s.settings.safeZoneGuide })}
          aria-pressed={s.settings.safeZoneGuide}
          className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border transition-colors ${
            s.settings.safeZoneGuide
              ? "bg-gold/20 text-gold border-gold/50"
              : "chip text-dune-400 hover:text-cream"
          }`}
          title="Show Reels/Shorts safe-zone guide"
        >
          Safe Zone
        </button>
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

      {/* Preview stage with aspect-ratio frame matching export */}
      <div className="flex-1 min-h-0 relative flex items-center justify-center bg-black overflow-hidden p-1">
        <div
          className="relative flex items-center justify-center overflow-hidden bg-black rounded-sm"
          style={frameStyle}
        >
          <video
            ref={videoRef}
            src={s.videoUrl ?? undefined}
            className={s.settings.ratio === "original" ? "max-h-full max-w-full" : "w-full h-full object-cover"}
            style={{
              objectPosition: `${objPosPct}% 50%`,
              transform: activeZoomScale > 1.001 ? `scale(${activeZoomScale})` : undefined,
              transformOrigin: "center center",
              willChange: "transform",
            }}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onClick={togglePlay}
            playsInline
          />

          {/* 3-Second Top Hook Banner */}
          {activeHook && (
            <div
              className="absolute left-1/2 -translate-x-1/2 pointer-events-none max-w-[84%] text-center px-3 py-1.5 rounded-lg font-extrabold text-ink border-2 border-ink"
              style={{
                top: s.settings.ratio === "9:16" ? "7.5%" : "5.5%",
                background: s.settings.brandAccent,
                boxShadow: "3px 3px 0 0 #171410",
                fontFamily: captionFontFamily(activeHook),
                fontSize: "clamp(12px, 2.1vh, 22px)",
              }}
            >
              {activeHook}
            </div>
          )}

          {/* Kinetic Word-by-Word Caption Overlay */}
          {activeCaption && (
            <KineticCaptionOverlay
              words={activeCaption.words}
              activeWordIndex={activeCaption.activeWordIndex}
              style={s.settings.captionStyle}
              pos={s.settings.captionPos}
              sizePct={s.settings.captionSize}
              accent={s.settings.brandAccent}
              fontWeight={s.settings.brandFontWeight}
              ratio={s.settings.ratio}
            />
          )}

          {/* Reels / Shorts Safe-Zone Guide Overlay */}
          {s.settings.safeZoneGuide && <SafeZoneOverlay ratio={s.settings.ratio} />}

          {/* Free-tier subtle corner watermark preview */}
          {showWatermark && (
            <div className="absolute bottom-2 right-2 pointer-events-none px-1.5 py-0.5 rounded bg-ink/60 text-cream/70 font-mono font-bold text-[10px] tracking-wider">
              ZeroCut
            </div>
          )}
        </div>
      </div>

      {/* Transport controls */}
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

function SafeZoneOverlay({ ratio }: { ratio: "original" | "9:16" | "1:1" | "16:9" }) {
  const isVertical = ratio === "9:16";
  return (
    <div className="absolute inset-0 pointer-events-none select-none" aria-hidden="true">
      {/* Right-side Reels/Shorts engagement icons rail */}
      <div
        className="absolute right-0 bottom-[16%] top-[24%] border-l border-dashed border-gold/80 bg-gold/10 flex flex-col items-center justify-end gap-2 pb-2 text-[9px] font-mono text-gold"
        style={{ width: isVertical ? "17%" : "10%" }}
      >
        <span>♡</span>
        <span>💬</span>
        <span>↗</span>
      </div>
      {/* Bottom description / handle / audio bar safe area */}
      <div
        className="absolute left-0 right-0 bottom-0 border-t border-dashed border-gold/80 bg-gold/10 px-2 py-1 flex items-start text-[9px] font-mono text-gold/90"
        style={{ height: isVertical ? "20%" : "12%" }}
      >
        <span>Reels / Shorts description safe area</span>
      </div>
      {/* Top status bar area */}
      <div
        className="absolute left-0 right-0 top-0 border-b border-dashed border-gold/60 bg-gold/5"
        style={{ height: isVertical ? "6%" : "4%" }}
      />
    </div>
  );
}

function KineticCaptionOverlay({
  words,
  activeWordIndex,
  style,
  pos,
  sizePct,
  accent,
  fontWeight,
  ratio,
}: {
  words: { word: string; start: number; end: number }[];
  activeWordIndex: number;
  style: CaptionStyleName;
  pos: "bottom" | "center" | "top";
  sizePct: number;
  accent: string;
  fontWeight: "normal" | "bold" | "black";
  ratio: "original" | "9:16" | "1:1" | "16:9";
}) {
  const rawText = words.map((w) => w.word).join(" ");
  const yPct = captionAnchorYRatio(pos, ratio) * 100;
  const xPct = ratio === "9:16" ? 46 : 50;
  const maxWidth = ratio === "9:16" ? "74%" : "84%";
  const isPop = style === "pop";
  const weight = isPop ? 900 : fontWeightNumber(fontWeight);
  const fontSize = `clamp(14px, calc(${sizePct} * 0.5vh), 44px)`;

  return (
    <div
      className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none text-center flex flex-wrap justify-center gap-x-[0.28em] gap-y-[0.12em] leading-[1.22]"
      style={{
        left: `${xPct}%`,
        top: `${yPct}%`,
        maxWidth,
        fontFamily: captionFontFamily(rawText),
        fontSize,
        fontWeight: weight,
        background: style === "clean" ? "rgba(23, 20, 16, 0.82)" : undefined,
        padding: style === "clean" ? "0.28em 0.56em" : undefined,
        borderRadius: style === "clean" ? "0.35em" : undefined,
      }}
    >
      {words.map((w, idx) => {
        const isActive = idx === activeWordIndex;
        const text = isPop ? w.word.toUpperCase() : w.word;
        if (style === "karaoke") {
          return (
            <span
              key={`${idx}-${w.start}`}
              className="px-[0.16em] py-[0.04em] rounded-[0.22em] transition-colors duration-75"
              style={
                isActive
                  ? { background: accent, color: "#171410" }
                  : { color: "#faf7ee", textShadow: "0 1px 3px rgba(0,0,0,0.9)" }
              }
            >
              {text}
            </span>
          );
        }
        if (style === "pop") {
          return (
            <span
              key={`${idx}-${w.start}`}
              className="inline-block transition-transform duration-75"
              style={{
                color: isActive ? accent : "#faf7ee",
                transform: isActive ? "scale(1.09)" : "scale(1)",
                textShadow:
                  "0 2px 0 #171410, 0 -2px 0 #171410, 2px 0 0 #171410, -2px 0 0 #171410, 2px 2px 0 #171410, -2px -2px 0 #171410",
              }}
            >
              {text}
            </span>
          );
        }
        if (style === "clean") {
          return (
            <span
              key={`${idx}-${w.start}`}
              className="transition-colors duration-75"
              style={{ color: isActive ? accent : "#faf7ee" }}
            >
              {text}
            </span>
          );
        }
        // minimal
        return (
          <span
            key={`${idx}-${w.start}`}
            className="transition-colors duration-75"
            style={{
              color: isActive ? accent : "#ffffff",
              textShadow: "0 1px 4px rgba(0,0,0,0.95)",
            }}
          >
            {text}
          </span>
        );
      })}
    </div>
  );
}
