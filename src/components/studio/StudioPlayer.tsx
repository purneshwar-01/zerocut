"use client";

/* Center Video Preview Pane (Sprint 1C):
   - CRITICAL FIX: reads real videoWidth / videoHeight AND container (stageW, stageH)
     via ResizeObserver so 9:16 vertical Reels, 1:1, 16:9, and Original frames ALWAYS
     render 100% uncropped top-to-bottom without clipping when splitters resize.
   - Single clean playback bar with Play/Pause, timecode, single Before/After toggle & Safe Zone toggle
   - Flashing corner pill ("⚡ Skipped silence") whenever After playback jumps over a cut
   - 1:1 Retention Overlay Preview synced with editable s.zoomPoints */

import { useEffect, useMemo, useRef, useState } from "react";
import { useStudio } from "./StudioApp";
import { keepSegments, mergeCuts } from "@/lib/cuts";
import { fmtTime, clampCaptionPos, normalizeCaptionPos } from "@/lib/types";
import type { BrollClip, CaptionCoords, CaptionStyleName } from "@/lib/types";
import {
  buildZoomEvents,
  captionFontFamily,
  evaluateZoomScale,
  fontWeightNumber,
  getActiveHookText,
  resolveActiveCaption,
} from "@/lib/overlayRenderer";
import { playPreviewSfx } from "@/lib/audioStudio";

export default function StudioPlayer() {
  const { s, videoRef, seek, togglePlay, togglePreviewCuts, setSettings, setPlaying, setCurrentTime } = useStudio();
  const stageRef = useRef<HTMLDivElement>(null);
  const fittedBoxRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef(0);
  const lastUpdate = useRef(0);
  const lastZoomIdxRef = useRef<number>(-1);
  const skipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [skipFlashLabel, setSkipFlashLabel] = useState<string | null>(null);
  const [naturalDims, setNaturalDims] = useState<{ w: number; h: number }>({ w: 16, h: 9 });
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 640, h: 360 });

  const merged = useMemo(() => mergeCuts(s.cuts), [s.cuts]);
  const keeps = useMemo(() => keepSegments(s.cuts, s.duration), [s.cuts, s.duration]);

  const zoomEvents = useMemo(
    () => buildZoomEvents(s.settings, s.zoomPoints, keeps),
    [s.settings, s.zoomPoints, keeps]
  );

  const mergedRef = useRef(merged);
  const keepsRef = useRef(keeps);
  const previewCutsRef = useRef(s.previewCuts);
  const durationRef = useRef(s.duration);

  mergedRef.current = merged;
  keepsRef.current = keeps;
  previewCutsRef.current = s.previewCuts;
  durationRef.current = s.duration;

  useEffect(() => {
    return () => {
      if (skipTimerRef.current) clearTimeout(skipTimerRef.current);
    };
  }, []);

  // Measure available preview stage pixels so ANY aspect ratio (9:16, 1:1, 16:9, original)
  // always fits 100% uncropped with smooth resizing when dragging splitters.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const pad = 16;
      setStageSize({
        w: Math.max(120, Math.floor(r.width - pad)),
        h: Math.max(120, Math.floor(r.height - pad)),
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const flashSkip = (kind: string) => {
    const label =
      kind === "silence"
        ? "Skipped silence"
        : kind === "filler"
          ? "Skipped filler"
          : kind === "retake"
            ? "Skipped retake"
            : "Skipped cut";
    setSkipFlashLabel(label);
    if (skipTimerRef.current) clearTimeout(skipTimerRef.current);
    skipTimerRef.current = setTimeout(() => setSkipFlashLabel(null), 900);
  };

  // Capture real video dimensions (videoWidth / videoHeight) & duration on load
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const syncMeta = () => {
      if (v.videoWidth > 0 && v.videoHeight > 0) {
        setNaturalDims({ w: v.videoWidth, h: v.videoHeight });
      }
      if (v.duration && isFinite(v.duration)) {
        setCurrentTime(v.currentTime);
        window.dispatchEvent(new CustomEvent("zerocut:duration", { detail: v.duration }));
      }
    };
    if (v.readyState >= 1) syncMeta();
    v.addEventListener("loadedmetadata", syncMeta);
    v.addEventListener("resize", syncMeta);
    return () => {
      v.removeEventListener("loadedmetadata", syncMeta);
      v.removeEventListener("resize", syncMeta);
    };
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
              flashSkip(c.kind);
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

  const outputTotal = useMemo(
    () => keeps.reduce((a, k) => a + (k.end - k.start), 0),
    [keeps]
  );

  const activeZoomScale = useMemo(
    () => (s.previewCuts ? evaluateZoomScale(outputTime, zoomEvents) : 1),
    [s.previewCuts, outputTime, zoomEvents]
  );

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

  const activeBroll = useMemo(
    () =>
      s.previewCuts
        ? s.brollClips.find((b) => s.currentTime >= b.start && s.currentTime <= b.end) ?? null
        : null,
    [s.previewCuts, s.brollClips, s.currentTime]
  );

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

  // Exact aspect-ratio fitted preview box inside stageSize (ZERO clipping top/bottom or sides)
  const fittedBox = useMemo(() => {
    const naturalRatio = naturalDims.w / Math.max(1, naturalDims.h);
    const targetRatio =
      s.settings.ratio === "9:16"
        ? 9 / 16
        : s.settings.ratio === "1:1"
          ? 1
          : s.settings.ratio === "16:9"
            ? 16 / 9
            : naturalRatio;

    let w = stageSize.w;
    let h = w / targetRatio;
    if (h > stageSize.h) {
      h = stageSize.h;
      w = h * targetRatio;
    }
    return { w: Math.max(100, Math.floor(w)), h: Math.max(100, Math.floor(h)) };
  }, [naturalDims, s.settings.ratio, stageSize]);

  const objPosPct = Math.round(50 + Math.max(-1, Math.min(1, s.settings.reframeOffsetX)) * 50);
  const showWatermark = !(s.isPro && s.settings.hideWatermark);
  const isCropping = s.settings.ratio !== "original";

  return (
    <div className="h-[46vh] lg:h-full lg:flex-1 lg:min-h-0 flex flex-col bg-black/40 min-w-0">
      {/* Preview stage with ResizeObserver-measured pillarbox/letterbox viewport */}
      <div
        ref={stageRef}
        className="flex-1 min-h-0 relative flex items-center justify-center bg-black overflow-hidden p-2"
      >
        <div
          ref={fittedBoxRef}
          className="relative flex items-center justify-center overflow-hidden bg-black rounded-sm shrink-0"
          style={{ width: `${fittedBox.w}px`, height: `${fittedBox.h}px` }}
        >
          <video
            ref={videoRef}
            src={s.videoUrl ?? undefined}
            className={isCropping ? "w-full h-full object-cover" : "w-full h-full object-contain"}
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

          {/* Active B-Roll Cutaway / Floating Card (muted, captions sit ON TOP) */}
          {activeBroll && (
            <BrollPreviewLayer
              clip={activeBroll}
              currentTime={s.currentTime}
              playing={s.playing}
            />
          )}

          {/* Flashing skip feedback pill */}
          {skipFlashLabel && (
            <div
              className="absolute top-2.5 left-2.5 pointer-events-none px-2 py-0.5 rounded-md bg-ink/85 border border-accent text-accent font-mono text-[10px] font-bold"
              role="status"
              aria-live="polite"
            >
              ⚡ {skipFlashLabel}
            </div>
          )}

          {/* Active zoom badge */}
          {activeZoomScale > 1.01 && (
            <div className="absolute top-2.5 right-2.5 pointer-events-none px-1.5 py-0.5 rounded bg-ink/80 border border-gold/50 text-gold font-mono tabular-nums text-[10px] font-bold">
              {activeZoomScale.toFixed(2)}×
            </div>
          )}

          {/* 3-Second Top Hook Banner (default OFF; sleek compact 1-line translucent pill when enabled) */}
          {activeHook && (
            <div
              className="absolute left-1/2 -translate-x-1/2 pointer-events-none max-w-[84%] truncate whitespace-nowrap text-center px-3.5 py-1 rounded-full font-bold text-cream"
              style={{
                top: s.settings.ratio === "9:16" ? "6.5%" : "4.5%",
                background: "rgba(23, 20, 16, 0.78)",
                border: "1px solid rgba(250, 247, 238, 0.24)",
                fontFamily: captionFontFamily(activeHook),
                fontSize: `${Math.max(11, Math.round(fittedBox.h * 0.028))}px`,
              }}
            >
              {activeHook}
            </div>
          )}

          {/* Kinetic Word-by-Word Caption Overlay — directly draggable inside fittedBox */}
          {activeCaption && (
            <KineticCaptionOverlay
              words={activeCaption.words}
              activeWordIndex={activeCaption.activeWordIndex}
              style={s.settings.captionStyle}
              pos={s.settings.captionPos}
              sizePct={s.settings.captionSize}
              boxHeight={fittedBox.h}
              accent={s.settings.brandAccent}
              fontWeight={s.settings.brandFontWeight}
              ratio={s.settings.ratio === "original" && naturalDims.h > naturalDims.w ? "9:16" : s.settings.ratio}
              containerRef={fittedBoxRef}
              onMove={(next) => setSettings({ captionPos: next })}
            />
          )}

          {/* Reels / Shorts Safe-Zone Guide Overlay */}
          {s.settings.safeZoneGuide && (
            <SafeZoneOverlay
              ratio={s.settings.ratio === "original" && naturalDims.h > naturalDims.w ? "9:16" : s.settings.ratio}
            />
          )}

          {/* Free-tier subtle corner watermark */}
          {showWatermark && (
            <div className="absolute bottom-2 right-2 pointer-events-none px-1.5 py-0.5 rounded bg-ink/60 text-cream/70 font-mono font-bold text-[10px] tracking-wider">
              ZeroCut
            </div>
          )}
        </div>
      </div>

      {/* Single Clean Playback Bar */}
      <div className="shrink-0 h-11 flex items-center gap-2 px-3 border-t border-line bg-panel">
        <button
          onClick={togglePlay}
          aria-label={s.playing ? "Pause video (Space)" : "Play video (Space)"}
          className="w-8 h-8 rounded-full bg-cream text-ink font-bold text-xs hover:scale-105 transition-transform grid place-items-center shrink-0"
          title="Play/Pause (Space)"
        >
          {s.playing ? "⏸" : "▶"}
        </button>
        <button
          onClick={() => jump(-1)}
          aria-label="Previous cut"
          className="chip rounded-md px-2 py-1 text-[11px] hover:border-accent shrink-0"
          title="Previous cut"
        >
          ⏮
        </button>
        <button
          onClick={() => jump(1)}
          aria-label="Next cut"
          className="chip rounded-md px-2 py-1 text-[11px] hover:border-accent shrink-0"
          title="Next cut"
        >
          ⏭
        </button>
        <span className="text-[11px] text-dune-300 font-mono tabular-nums ml-1 shrink-0" title="source time">
          {fmtTime(s.currentTime, true)}
        </span>
        {s.previewCuts && (
          <span className="hidden sm:inline text-[11px] text-accent font-mono tabular-nums shrink-0" title="output time with cuts applied">
            → {fmtTime(outputTime, true)} / {fmtTime(outputTotal)}
          </span>
        )}
        <div className="flex-1" />

        <button
          onClick={() => setSettings({ safeZoneGuide: !s.settings.safeZoneGuide })}
          aria-pressed={s.settings.safeZoneGuide}
          className={`px-2 py-1 rounded-md text-[11px] font-semibold border transition-colors shrink-0 ${
            s.settings.safeZoneGuide
              ? "bg-gold/20 text-gold border-gold/50"
              : "chip text-dune-400 hover:text-cream"
          }`}
          title="Toggle Reels/Shorts safe-zone guide"
        >
          Safe Zone
        </button>

        <div
          className="inline-flex rounded-lg border border-line bg-ink p-0.5 shrink-0"
          role="group"
          aria-label="Before and After preview toggle"
        >
          <button
            onClick={() => s.previewCuts && togglePreviewCuts()}
            aria-pressed={!s.previewCuts}
            title="Show raw original (P)"
            className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold transition-colors ${
              !s.previewCuts ? "bg-panel2 text-cream" : "text-dune-500 hover:text-dune-300"
            }`}
          >
            Before
          </button>
          <button
            onClick={() => !s.previewCuts && togglePreviewCuts()}
            aria-pressed={s.previewCuts}
            title="Preview edited cuts (P)"
            className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold transition-colors ${
              s.previewCuts ? "bg-accent text-ink" : "text-dune-500 hover:text-dune-300"
            }`}
          >
            After
          </button>
        </div>
      </div>
    </div>
  );
}

function BrollPreviewLayer({
  clip,
  currentTime,
  playing,
}: {
  clip: BrollClip;
  currentTime: number;
  playing: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const localTime = Math.max(0, currentTime - clip.start);
  const dur = Math.max(0.5, clip.end - clip.start);
  const imgScale = 1 + Math.min(1, localTime / dur) * 0.07;

  useEffect(() => {
    const v = ref.current;
    if (!v || clip.mediaType !== "video") return;
    const sync = () => {
      const vDur = isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
      const target = vDur > 0 ? localTime % vDur : localTime;
      if (Math.abs(v.currentTime - target) > (playing ? 0.22 : 0.04)) {
        try {
          v.currentTime = target;
        } catch {
          /* ignore seek error before metadata */
        }
      }
      if (playing && v.paused) void v.play().catch(() => undefined);
      if (!playing && !v.paused) v.pause();
    };
    if (v.readyState >= 1) sync();
    else v.addEventListener("loadedmetadata", sync, { once: true });
    return () => v.removeEventListener("loadedmetadata", sync);
  }, [clip.id, clip.mediaType, localTime, playing]);

  const inner =
    clip.mediaType === "image" ? (
      <img
        crossOrigin="anonymous"
        src={clip.url}
        alt={clip.query || "B-roll"}
        className="w-full h-full object-cover pointer-events-none"
        style={{ transform: `scale(${imgScale})` }}
      />
    ) : (
      <video
        ref={ref}
        crossOrigin="anonymous"
        src={clip.url}
        muted
        playsInline
        loop
        className="w-full h-full object-cover pointer-events-none"
      />
    );

  if (clip.layout === "card") {
    return (
      <div
        className="absolute left-1/2 -translate-x-1/2 w-[74%] max-h-[42%] aspect-video rounded-xl overflow-hidden border-2 border-ink pointer-events-none"
        style={{ top: "10%", boxShadow: "4px 4px 0 0 #171410" }}
      >
        {inner}
      </div>
    );
  }

  return <div className="absolute inset-0 overflow-hidden pointer-events-none">{inner}</div>;
}

function SafeZoneOverlay({ ratio }: { ratio: "original" | "9:16" | "1:1" | "16:9" }) {
  const isVertical = ratio === "9:16";
  return (
    <div className="absolute inset-0 pointer-events-none select-none" aria-hidden="true">
      <div
        className="absolute right-0 bottom-[16%] top-[24%] border-l border-dashed border-gold/80 bg-gold/10 flex flex-col items-center justify-end gap-2 pb-2 text-[9px] font-mono text-gold"
        style={{ width: isVertical ? "17%" : "10%" }}
      >
        <span>♡</span>
        <span>💬</span>
        <span>↗</span>
      </div>
      <div
        className="absolute left-0 right-0 bottom-0 border-t border-dashed border-gold/80 bg-gold/10 px-2 py-1 flex items-start text-[9px] font-mono text-gold/90"
        style={{ height: isVertical ? "20%" : "12%" }}
      >
        <span>Description safe area</span>
      </div>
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
  boxHeight,
  accent,
  fontWeight,
  ratio,
  containerRef,
  onMove,
}: {
  words: { word: string; start: number; end: number }[];
  activeWordIndex: number;
  style: CaptionStyleName;
  pos: CaptionCoords;
  sizePct: number;
  boxHeight: number;
  accent: string;
  fontWeight: "normal" | "bold" | "black";
  ratio: "original" | "9:16" | "1:1" | "16:9";
  containerRef: React.RefObject<HTMLDivElement | null>;
  onMove: (next: CaptionCoords) => void;
}) {
  const [dragging, setDragging] = useState(false);
  const anchor = normalizeCaptionPos(pos);
  const rawText = words.map((w) => w.word).join(" ");
  const xPct = anchor.x * 100;
  const yPct = anchor.y * 100;
  const maxWidth = ratio === "9:16" ? "78%" : "84%";
  const isPop = style === "pop";
  const weight = isPop ? 900 : fontWeightNumber(fontWeight);
  const fontSize = `${Math.max(12, Math.round((sizePct / 100) * boxHeight * 0.72))}px`;

  const updateFromPointer = (clientX: number, clientY: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    onMove(
      clampCaptionPos({
        x: (clientX - rect.left) / rect.width,
        y: (clientY - rect.top) / rect.height,
      })
    );
  };

  return (
    <div
      role="group"
      aria-label="Draggable caption position overlay"
      title="Drag to reposition captions"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragging(true);
        updateFromPointer(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (!dragging) return;
        e.stopPropagation();
        updateFromPointer(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        if (!dragging) return;
        e.stopPropagation();
        e.currentTarget.releasePointerCapture(e.pointerId);
        setDragging(false);
      }}
      onPointerCancel={() => setDragging(false)}
      className={`absolute -translate-x-1/2 -translate-y-1/2 pointer-events-auto touch-none select-none text-center flex flex-wrap justify-center gap-x-[0.28em] gap-y-[0.12em] leading-[1.22] rounded-md transition-[border-color] ${
        dragging
          ? "cursor-grabbing border border-dashed border-accent/90"
          : "cursor-grab border border-dashed border-transparent hover:border-cream/55"
      }`}
      style={{
        left: `${xPct}%`,
        top: `${yPct}%`,
        maxWidth,
        fontFamily: captionFontFamily(rawText),
        fontSize,
        fontWeight: weight,
        padding: "0.14em 0.28em",
      }}
    >
      {dragging && (
        <span className="absolute -top-5 left-1/2 -translate-x-1/2 pointer-events-none px-1.5 py-0.5 rounded bg-ink/90 border border-accent/60 font-mono text-[9px] text-accent whitespace-nowrap">
          {Math.round(anchor.x * 100)}% · {Math.round(anchor.y * 100)}%
        </span>
      )}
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
              style={{
                color: isActive ? accent : "#faf7ee",
                textShadow:
                  "0 1.5px 0 rgba(17,14,10,0.92), 0 -1.5px 0 rgba(17,14,10,0.92), 1.5px 0 0 rgba(17,14,10,0.92), -1.5px 0 0 rgba(17,14,10,0.92), 0 3px 6px rgba(0,0,0,0.72)",
              }}
            >
              {text}
            </span>
          );
        }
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
