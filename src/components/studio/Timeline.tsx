"use client";

/* Multi-Track Visual Timeline (Sprint 1B):
   - Fixes Playhead Bug: dedicated Top Time Ruler + draggable Playhead Handle ALWAYS scrub
   - Tool Mode toggle: Scrub / Select (V) default vs Cut / Razor (C) — or Shift+Drag
   - Timeline Zoom slider (1x–6x) with smooth horizontal scrolling + "+ Zoom" button
   - 3 synced interactive tracks:
     1. Video + Waveform + Kept/Cut regions + draggable gold diamond Zoom keyframes
     2. Captions (clickable pill blocks -> seeks & opens Step 2 Captions)
     3. Audio & SFX (background music bar + SFX tick markers aligned with zoom/hook) */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useStudio } from "./StudioApp";
import { keepSegments } from "@/lib/cuts";
import { fmtTime } from "@/lib/types";
import { MUSIC_TRACKS } from "@/lib/audioStudio";

export default function Timeline() {
  const {
    s,
    seek,
    addRegionCut,
    removeCut,
    setTimelineTool,
    setTimelineZoom,
    setSelectedCueId,
    setSelectedZoomIdx,
    setActiveStep,
    addZoomAt,
    updateZoomTime,
    removeZoom,
  } = useStudio();

  const innerRef = useRef<HTMLDivElement>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement>(null);
  const [cutDrag, setCutDrag] = useState<{ aPct: number; bPct: number; aSec: number; bSec: number } | null>(null);
  const scrubbingRef = useRef(false);
  const cutDragStartRef = useRef<number | null>(null);
  const draggingZoomIdxRef = useRef<number | null>(null);

  const dur = Math.max(0.1, s.duration || 0);
  const pct = (t: number) => Math.max(0, Math.min(100, (t / dur) * 100));

  const keeps = useMemo(() => keepSegments(s.cuts, s.duration), [s.cuts, s.duration]);
  const activeCuts = useMemo(() => s.cuts.filter((c) => !c.disabled), [s.cuts]);
  const activeMusic = useMemo(
    () => MUSIC_TRACKS.find((t) => t.id === s.settings.musicTrackId),
    [s.settings.musicTrackId]
  );

  // Convert clientX anywhere inside innerRef into timeline seconds
  const timeFromClientX = useCallback(
    (clientX: number): number => {
      const el = innerRef.current;
      if (!el || s.duration <= 0) return 0;
      const rect = el.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      return ratio * s.duration;
    },
    [s.duration]
  );

  // Draw crisp waveform + cut/keep tint inside Track 1 canvas
  const drawWaveform = useCallback(() => {
    const canvas = waveCanvasRef.current;
    const inner = innerRef.current;
    if (!canvas || !inner) return;
    const dpr = window.devicePixelRatio || 1;
    const W = Math.max(1, inner.clientWidth);
    const H = Math.max(1, canvas.clientHeight || 52);
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    ctx.fillStyle = "#171410";
    ctx.fillRect(0, 0, W, H);

    // Subtle green kept background strip
    for (const k of keeps) {
      const x0 = (k.start / dur) * W;
      const x1 = (k.end / dur) * W;
      ctx.fillStyle = "rgba(67, 165, 92, 0.16)";
      ctx.fillRect(x0, 0, Math.max(1, x1 - x0), H);
    }

    // Waveform peaks
    const peaks = s.analysis?.peaks;
    if (peaks && peaks.length > 0) {
      ctx.fillStyle = "#857a63";
      const n = peaks.length;
      for (let px = 0; px < W; px += 2) {
        const idx = Math.min(n - 1, Math.floor((px / W) * n));
        const v = peaks[idx] ?? 0;
        const h = Math.max(2, v * H * 0.82);
        ctx.fillRect(px, (H - h) / 2, 1.5, h);
      }
    } else if (s.duration > 0) {
      ctx.fillStyle = "#7d745f";
      ctx.font = "11px ui-monospace, monospace";
      ctx.fillText("Run Smart Cut (Step 1) to render audio waveform", 14, H / 2 + 4);
    }

    // Red / gold cut overlays
    for (const c of activeCuts) {
      const x0 = (c.start / dur) * W;
      const x1 = (c.end / dur) * W;
      if (c.kind === "broll" || c.kind === "filler") {
        ctx.fillStyle = "rgba(232, 163, 61, 0.28)";
        ctx.strokeStyle = "rgba(232, 163, 61, 0.85)";
      } else {
        ctx.fillStyle = "rgba(229, 72, 77, 0.34)";
        ctx.strokeStyle = "rgba(229, 72, 77, 0.85)";
      }
      ctx.fillRect(x0, 0, Math.max(2, x1 - x0), H);
      ctx.strokeRect(x0 + 0.5, 0.5, Math.max(1, x1 - x0 - 1), H - 1);
    }
  }, [activeCuts, dur, keeps, s.analysis?.peaks, s.duration]);

  useEffect(() => {
    drawWaveform();
    const el = innerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(drawWaveform);
    ro.observe(el);
    return () => ro.disconnect();
  }, [drawWaveform, s.timelineZoom]);

  // Global pointer handlers for ruler scrubbing & zoom diamond dragging
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (scrubbingRef.current) {
        seek(timeFromClientX(e.clientX));
      } else if (draggingZoomIdxRef.current !== null) {
        updateZoomTime(draggingZoomIdxRef.current, timeFromClientX(e.clientX));
      }
    };
    const onUp = () => {
      scrubbingRef.current = false;
      draggingZoomIdxRef.current = null;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [seek, timeFromClientX, updateZoomTime]);

  // Tick marks along ruler
  const ticks = useMemo(() => {
    if (s.duration <= 0) return [];
    const count = Math.max(6, Math.round(8 * s.timelineZoom));
    const arr: number[] = [];
    for (let i = 0; i <= count; i++) {
      arr.push((s.duration * i) / count);
    }
    return arr;
  }, [s.duration, s.timelineZoom]);

  const onTrack1PointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Only create cuts when Cut (C) tool is active OR Shift+Drag! Otherwise scrub cleanly.
    const wantsCut = s.timelineTool === "cut" || e.shiftKey;
    const t = timeFromClientX(e.clientX);
    if (!wantsCut) {
      scrubbingRef.current = true;
      seek(t);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    cutDragStartRef.current = t;
    setCutDrag({ aPct: pct(t), bPct: pct(t), aSec: t, bSec: t });
  };

  const onTrack1PointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (cutDragStartRef.current === null) return;
    const t = timeFromClientX(e.clientX);
    const a = Math.min(cutDragStartRef.current, t);
    const b = Math.max(cutDragStartRef.current, t);
    setCutDrag({ aPct: pct(a), bPct: pct(b), aSec: a, bSec: b });
  };

  const onTrack1PointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = cutDragStartRef.current;
    cutDragStartRef.current = null;
    setCutDrag(null);
    if (start === null) return;
    const end = timeFromClientX(e.clientX);
    const a = Math.min(start, end);
    const b = Math.max(start, end);
    if (b - a > 0.08) {
      addRegionCut(a, b);
    } else {
      seek(end);
    }
  };

  const onTrack1DoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const t = timeFromClientX(e.clientX);
    const hit = activeCuts
      .filter((c) => c.start <= t && c.end >= t)
      .sort((a, b) => b.end - b.start - (a.end - a.start));
    if (hit[0]) removeCut(hit[0].id);
  };

  return (
    <div className="shrink-0 h-full min-h-[175px] flex flex-col bg-panel border-t border-line select-none overflow-hidden">
      {/* Compact Timeline Toolbar */}
      <div className="shrink-0 h-9 flex items-center gap-2 px-3 border-b border-line bg-panel2/60">
        <div
          className="inline-flex rounded-md border border-line bg-ink p-0.5"
          role="group"
          aria-label="Timeline tool mode"
        >
          <button
            type="button"
            onClick={() => setTimelineTool("scrub")}
            aria-pressed={s.timelineTool === "scrub"}
            title="Scrub / Select tool (V)"
            className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold transition-colors ${
              s.timelineTool === "scrub" ? "bg-accent text-ink" : "text-dune-400 hover:text-cream"
            }`}
          >
            Scrub (V)
          </button>
          <button
            type="button"
            onClick={() => setTimelineTool("cut")}
            aria-pressed={s.timelineTool === "cut"}
            title="Cut / Razor tool (C) — drag on video track to cut"
            className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold transition-colors ${
              s.timelineTool === "cut" ? "bg-cut text-cream" : "text-dune-400 hover:text-cream"
            }`}
          >
            Cut (C)
          </button>
        </div>

        <button
          type="button"
          disabled={!s.duration}
          onClick={() => addZoomAt(s.currentTime)}
          className="chip rounded-md px-2 py-0.5 text-[11px] font-mono font-bold text-gold hover:border-gold disabled:opacity-40"
          title="Drop a zoom keyframe at the current playhead"
        >
          + Zoom
        </button>

        {s.selectedZoomIdx !== null && s.zoomPoints[s.selectedZoomIdx] && (
          <button
            type="button"
            onClick={() => removeZoom(s.selectedZoomIdx!)}
            className="rounded-md px-2 py-0.5 text-[10px] font-mono bg-cut/20 text-cut border border-cut/40 hover:bg-cut/30"
          >
            Delete zoom
          </button>
        )}

        <div className="hidden md:block text-[10px] text-dune-500 ml-1 truncate">
          {s.timelineTool === "cut"
            ? "Drag video track to cut · double-click red zone to restore"
            : "Click/drag ruler or playhead to scrub · Shift+drag to cut"}
        </div>

        <div className="flex-1" />

        {/* Zoom slider (1x–6x) */}
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[10px] font-mono text-dune-500">Zoom</span>
          <input
            type="range"
            min={1}
            max={6}
            step={0.25}
            value={s.timelineZoom}
            onChange={(e) => setTimelineZoom(+e.target.value)}
            aria-label="Timeline zoom level"
            className="w-20"
          />
          <span className="text-[10px] font-mono text-accent tabular-nums w-7 text-right">
            {s.timelineZoom.toFixed(1)}×
          </span>
        </div>
      </div>

      {/* Multi-Track Scrollable Timeline */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Track Labels Column */}
        <div className="w-16 shrink-0 border-r border-line bg-ink/80 flex flex-col text-[9px] font-mono uppercase tracking-wider text-dune-500">
          <div className="h-6 border-b border-line/60 flex items-center justify-center">Time</div>
          <div className="h-[54px] border-b border-line/60 flex flex-col items-center justify-center gap-0.5 text-dune-300">
            <span>Video</span>
            <span className="text-[8px] text-gold">◆ Zoom</span>
          </div>
          <div className="h-7 border-b border-line/60 flex items-center justify-center text-accent">
            Caps
          </div>
          <div className="h-7 flex items-center justify-center text-keep">
            Audio
          </div>
        </div>

        {/* Scrollable Tracks */}
        <div className="flex-1 min-w-0 overflow-x-auto overflow-y-hidden bg-ink">
          <div
            ref={innerRef}
            className="relative min-w-full flex flex-col"
            style={{ width: `${s.timelineZoom * 100}%` }}
          >
            {/* Dedicated Top Time Ruler — ALWAYS scrubs, NEVER cuts */}
            <div
              onPointerDown={(e) => {
                scrubbingRef.current = true;
                seek(timeFromClientX(e.clientX));
              }}
              role="slider"
              aria-label="Timeline playhead ruler"
              aria-valuemin={0}
              aria-valuemax={Math.round(s.duration)}
              aria-valuenow={Math.round(s.currentTime)}
              className="relative h-6 border-b border-line bg-panel cursor-ew-resize"
            >
              {ticks.map((t, i) => (
                <div
                  key={i}
                  className="absolute top-0 bottom-0 border-l border-line/70 pl-1 pt-0.5 text-[9px] font-mono text-dune-500 pointer-events-none tabular-nums"
                  style={{ left: `${pct(t)}%` }}
                >
                  {i < ticks.length - 1 ? fmtTime(t) : ""}
                </div>
              ))}
            </div>

            {/* Track 1: Video + Waveform + Cuts + Gold Diamond Zoom Keyframes */}
            <div
              onPointerDown={onTrack1PointerDown}
              onPointerMove={onTrack1PointerMove}
              onPointerUp={onTrack1PointerUp}
              onDoubleClick={onTrack1DoubleClick}
              className={`relative h-[54px] border-b border-line/60 ${
                s.timelineTool === "cut" ? "cursor-crosshair" : "cursor-ew-resize"
              }`}
            >
              <canvas ref={waveCanvasRef} className="w-full h-full block pointer-events-none" />

              {/* Cut drag preview */}
              {cutDrag && (
                <div
                  className="absolute inset-y-0 bg-cut/45 border-x-2 border-cut pointer-events-none flex items-center justify-center"
                  style={{
                    left: `${cutDrag.aPct}%`,
                    width: `${Math.max(0.4, cutDrag.bPct - cutDrag.aPct)}%`,
                  }}
                >
                  <span className="text-[9px] font-mono font-bold text-cream bg-ink/80 px-1 rounded">
                    {(cutDrag.bSec - cutDrag.aSec).toFixed(2)}s
                  </span>
                </div>
              )}

              {/* Gold diamond Zoom keyframes (hover scale, click select, drag to move) */}
              {s.zoomPoints.map((z, idx) => {
                const selected = s.selectedZoomIdx === idx;
                return (
                  <button
                    key={`${idx}-${z.reason ?? "z"}`}
                    type="button"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setSelectedZoomIdx(idx);
                      setActiveStep("zoom");
                      draggingZoomIdxRef.current = idx;
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      removeZoom(idx);
                    }}
                    title={`Zoom ${z.scale.toFixed(2)}× at ${fmtTime(z.time, true)} — drag to move, double-click to delete`}
                    aria-label={`Zoom keyframe at ${fmtTime(z.time)}`}
                    className={`absolute top-1.5 -translate-x-1/2 w-3.5 h-3.5 rotate-45 border transition-transform cursor-grab active:cursor-grabbing ${
                      selected
                        ? "bg-cream border-accent scale-125 z-20"
                        : "bg-gold border-ink hover:scale-125 z-10"
                    }`}
                    style={{ left: `${pct(z.time)}%` }}
                  />
                );
              })}
            </div>

            {/* Track 2: Captions (clickable pill blocks) */}
            <div className="relative h-7 border-b border-line/60 bg-panel/40">
              {s.captions.map((c) => {
                const left = pct(c.start);
                const width = Math.max(0.6, pct(c.end) - left);
                const isSelected = s.selectedCueId === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      seek(c.start);
                      setSelectedCueId(c.id);
                      setActiveStep("captions");
                    }}
                    title={c.text}
                    className={`absolute top-1 bottom-1 rounded px-1.5 text-[9px] font-medium truncate text-left border transition-colors ${
                      isSelected
                        ? "bg-accent text-ink border-cream font-bold z-10"
                        : "bg-accent/25 text-cream border-accent/60 hover:bg-accent/45"
                    }`}
                    style={{ left: `${left}%`, width: `${width}%` }}
                  >
                    {c.text}
                  </button>
                );
              })}
            </div>

            {/* Track 3: Audio Music Bed + SFX Ticks */}
            <div className="relative h-7 bg-panel/25">
              {s.settings.musicTrackId !== "none" && s.duration > 0 && (
                <div
                  className="absolute inset-x-0 top-1.5 bottom-1.5 rounded bg-keep/25 border border-keep/60 px-2 flex items-center text-[9px] font-mono text-keep truncate pointer-events-none"
                >
                  ♪ {activeMusic?.label ?? "Music"} ({Math.round(s.settings.musicVolume * 100)}%{s.settings.autoDucking ? " · -22dB duck" : ""})
                </div>
              )}
              {s.settings.sfxEnabled && s.settings.hookEnabled && (s.settings.hookText || s.aiBlueprint?.hook_text) && (
                <span
                  className="absolute top-1 bottom-1 w-[3px] rounded bg-gold pointer-events-none"
                  style={{ left: "0.2%" }}
                  title="SFX: flash (3s hook)"
                />
              )}
              {s.settings.sfxEnabled &&
                s.zoomPoints.map((z, i) => (
                  <span
                    key={`sfx-${i}`}
                    className="absolute top-1 bottom-1 w-[3px] rounded bg-gold/80 pointer-events-none"
                    style={{ left: `${pct(z.time)}%` }}
                    title={`SFX: ${i % 2 === 0 ? "whoosh" : "pop"} at ${fmtTime(z.time, true)}`}
                  />
                ))}
            </div>

            {/* Global Playhead + Draggable Handle */}
            <div
              className="absolute top-0 bottom-0 w-[2px] bg-cream pointer-events-none z-30"
              style={{ left: `${pct(s.currentTime)}%` }}
            >
              <button
                type="button"
                aria-label="Drag playhead"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  scrubbingRef.current = true;
                }}
                className="pointer-events-auto absolute -top-0.5 -translate-x-1/2 w-3.5 h-3.5 bg-cream border-2 border-ink rounded-sm cursor-ew-resize"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
