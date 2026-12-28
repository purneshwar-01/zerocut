"use client";

/* Multi-Track Visual Timeline (Sprint 2B):
   - Top Time Ruler + draggable Playhead Handle ALWAYS scrub
   - Tool Mode toggle: Scrub (V) vs Cut (C) — or Shift+Drag
   - Timeline Zoom slider (1x–6x) + "+ Zoom"
   - 4 synced tracks:
     1. Video + Waveform + Kept/Cut regions + draggable gold diamond Zoom keyframes
     2. B-ROLL (warm gold #e8a33d blocks with thumbnail, click for Layout/Swap/Trim/Delete popover)
     3. Captions (clickable pill blocks -> seeks & opens Step 2 Captions)
     4. Audio & SFX (background music bar + SFX tick markers)
   - Bottom minimal CapCut-style "+ Add" bar: "+ Add B-Roll" (Stock Pexels / Upload Local) & "+ Add Audio" */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useStudio } from "./StudioApp";
import { keepSegments } from "@/lib/cuts";
import { fmtTime, uid } from "@/lib/types";
import type { BrollStockItem } from "@/lib/types";
import { MUSIC_TRACKS } from "@/lib/audioStudio";
import { getMotionCatalogEntry } from "@/lib/motionGraphics";
import { getProxiedBrollUrl, searchBrollStock } from "@/lib/aiClient";

// Single source-of-truth pixel heights shared by left labels AND right scrollable track lanes
const TRACK_H = {
  ruler: 24,
  video: 44,
  cam: 30,
  broll: 32,
  motion: 32,
  caps: 30,
  audio: 30,
} as const;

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
    setSelectedBrollId,
    addBrollClip,
    updateBrollClip,
    removeBrollClip,
    addLocalBrollFile,
    setSelectedMotionId,
    updateMotionGraphic,
    removeMotionGraphic,
    setSelectedCameraId,
    updateCameraSegment,
    deleteCameraSegment,
    uploadCustomMusic,
    setActiveStep,
    addZoomAt,
    updateZoomTime,
    removeZoom,
    showToast,
  } = useStudio();

  const innerRef = useRef<HTMLDivElement>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const [cutDrag, setCutDrag] = useState<{ aPct: number; bPct: number; aSec: number; bSec: number } | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [swapOpen, setSwapOpen] = useState(false);
  const scrubbingRef = useRef(false);
  const cutDragStartRef = useRef<number | null>(null);
  const draggingZoomIdxRef = useRef<number | null>(null);
  const motionDragRef = useRef<{
    id: string;
    mode: "move" | "trim-start" | "trim-end";
    originTime: number;
    initStart: number;
    initEnd: number;
  } | null>(null);
  const camDragRef = useRef<{
    id: string;
    mode: "move" | "trim-start" | "trim-end";
    originTime: number;
    initStart: number;
    initEnd: number;
  } | null>(null);

  const dur = Math.max(0.1, s.duration || 0);
  const pct = (t: number) => Math.max(0, Math.min(100, (t / dur) * 100));

  const keeps = useMemo(() => keepSegments(s.cuts, s.duration), [s.cuts, s.duration]);
  const activeCuts = useMemo(() => s.cuts.filter((c) => !c.disabled), [s.cuts]);
  const activeMusic = useMemo(
    () => MUSIC_TRACKS.find((t) => t.id === s.settings.musicTrackId),
    [s.settings.musicTrackId]
  );
  const selectedBroll = useMemo(
    () => s.brollClips.find((b) => b.id === s.selectedBrollId) ?? null,
    [s.brollClips, s.selectedBrollId]
  );
  const selectedMotion = useMemo(
    () => s.motionGraphics.find((m) => m.id === s.selectedMotionId) ?? null,
    [s.motionGraphics, s.selectedMotionId]
  );
  const selectedCam = useMemo(
    () => s.cameraSegments.find((c) => c.id === s.selectedCameraId) ?? null,
    [s.cameraSegments, s.selectedCameraId]
  );

  useEffect(() => {
    setSwapOpen(false);
  }, [s.selectedBrollId]);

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

  const drawWaveform = useCallback(() => {
    const canvas = waveCanvasRef.current;
    const inner = innerRef.current;
    if (!canvas || !inner) return;
    const dpr = window.devicePixelRatio || 1;
    const W = Math.max(1, inner.clientWidth);
    const H = Math.max(1, canvas.clientHeight || 48);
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

    for (const k of keeps) {
      const x0 = (k.start / dur) * W;
      const x1 = (k.end / dur) * W;
      ctx.fillStyle = "rgba(67, 165, 92, 0.16)";
      ctx.fillRect(x0, 0, Math.max(1, x1 - x0), H);
    }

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

    for (const c of activeCuts) {
      const x0 = (c.start / dur) * W;
      const x1 = (c.end / dur) * W;
      const segW = Math.max(2, x1 - x0);
      const isRetake = c.kind === "retake" || c.reason === "retake";
      if (isRetake) {
        ctx.fillStyle = "rgba(255, 90, 31, 0.42)";
        ctx.strokeStyle = "rgba(255, 90, 31, 0.95)";
      } else if (c.kind === "broll" || c.kind === "filler") {
        ctx.fillStyle = "rgba(232, 163, 61, 0.28)";
        ctx.strokeStyle = "rgba(232, 163, 61, 0.85)";
      } else {
        ctx.fillStyle = "rgba(229, 72, 77, 0.34)";
        ctx.strokeStyle = "rgba(229, 72, 77, 0.85)";
      }
      ctx.fillRect(x0, 0, segW, H);
      ctx.strokeRect(x0 + 0.5, 0.5, Math.max(1, segW - 1), H - 1);
      if (segW >= 34) {
        ctx.fillStyle = isRetake ? "#fff7ed" : "#faf7ee";
        ctx.font = "bold 8px ui-monospace, monospace";
        ctx.fillText(isRetake ? "RETAKE" : c.kind === "silence" ? "SILENCE" : c.kind.toUpperCase(), x0 + 3, 10);
      }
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

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (scrubbingRef.current) {
        seek(timeFromClientX(e.clientX));
      } else if (draggingZoomIdxRef.current !== null) {
        updateZoomTime(draggingZoomIdxRef.current, timeFromClientX(e.clientX));
      } else if (motionDragRef.current) {
        const md = motionDragRef.current;
        const curT = timeFromClientX(e.clientX);
        const dt = curT - md.originTime;
        const maxDur = s.duration > 0 ? s.duration : Math.max(md.initEnd + 10, 60);
        if (md.mode === "move") {
          const span = Math.max(1.0, md.initEnd - md.initStart);
          const nextStart = Math.max(0, Math.min(maxDur - span, md.initStart + dt));
          updateMotionGraphic(md.id, {
            start: Math.round(nextStart * 100) / 100,
            end: Math.round((nextStart + span) * 100) / 100,
          });
        } else if (md.mode === "trim-start") {
          const nextStart = Math.max(0, Math.min(md.initEnd - 1.0, md.initStart + dt));
          updateMotionGraphic(md.id, { start: Math.round(nextStart * 100) / 100 });
        } else {
          const nextEnd = Math.max(md.initStart + 1.0, Math.min(maxDur, md.initEnd + dt));
          updateMotionGraphic(md.id, { end: Math.round(nextEnd * 100) / 100 });
        }
      } else if (camDragRef.current) {
        const cd = camDragRef.current;
        const curT = timeFromClientX(e.clientX);
        const dt = curT - cd.originTime;
        const maxDur = s.duration > 0 ? s.duration : Math.max(cd.initEnd + 10, 60);
        if (cd.mode === "move") {
          const span = Math.max(1.0, cd.initEnd - cd.initStart);
          const nextStart = Math.max(0, Math.min(maxDur - span, cd.initStart + dt));
          updateCameraSegment(cd.id, {
            start: Math.round(nextStart * 100) / 100,
            end: Math.round((nextStart + span) * 100) / 100,
          });
        } else if (cd.mode === "trim-start") {
          const nextStart = Math.max(0, Math.min(cd.initEnd - 1.0, cd.initStart + dt));
          updateCameraSegment(cd.id, { start: Math.round(nextStart * 100) / 100 });
        } else {
          const nextEnd = Math.max(cd.initStart + 1.0, Math.min(maxDur, cd.initEnd + dt));
          updateCameraSegment(cd.id, { end: Math.round(nextEnd * 100) / 100 });
        }
      }
    };
    const onUp = () => {
      scrubbingRef.current = false;
      draggingZoomIdxRef.current = null;
      motionDragRef.current = null;
      camDragRef.current = null;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [seek, timeFromClientX, updateZoomTime, updateMotionGraphic, updateCameraSegment, s.duration]);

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
    if (b - a > 0.08) addRegionCut(a, b);
    else seek(end);
  };

  const onTrack1DoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const t = timeFromClientX(e.clientX);
    const hit = activeCuts
      .filter((c) => c.start <= t && c.end >= t)
      .sort((a, b) => b.end - b.start - (a.end - a.start));
    if (hit[0]) removeCut(hit[0].id);
  };

  const orientation = s.settings.ratio === "16:9" ? "landscape" : "portrait";

  return (
    <div className="shrink-0 h-full min-h-[210px] flex flex-col bg-panel border-t border-line select-none overflow-hidden relative">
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

      {/* Selected B-Roll Compact Inspector Strip */}
      {selectedBroll && (
        <div className="shrink-0 flex flex-wrap items-center gap-2 px-3 py-1.5 border-b border-gold/40 bg-panel2 text-[11px]">
          <span className="font-mono font-bold text-gold uppercase tracking-wider text-[10px] truncate max-w-[140px]">
            B-ROLL: {selectedBroll.query || "clip"}
          </span>
          <div className="inline-flex rounded border border-line bg-ink p-0.5">
            {(["full", "card"] as const).map((layout) => (
              <button
                key={layout}
                type="button"
                onClick={() => updateBrollClip(selectedBroll.id, { layout })}
                className={`px-2 py-0.5 rounded text-[10px] font-bold capitalize ${
                  selectedBroll.layout === layout ? "bg-gold text-ink" : "text-dune-400 hover:text-cream"
                }`}
              >
                {layout}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1 text-dune-400 font-mono text-[10px]">
            In
            <input
              type="number"
              step="0.1"
              min={0}
              max={Math.max(0, selectedBroll.end - 0.5)}
              value={selectedBroll.start.toFixed(1)}
              onChange={(e) =>
                updateBrollClip(selectedBroll.id, {
                  start: Math.max(0, Math.min(selectedBroll.end - 0.5, +e.target.value)),
                })
              }
              className="w-12 bg-ink border border-line rounded px-1 py-0.5 text-cream"
            />
          </label>
          <label className="flex items-center gap-1 text-dune-400 font-mono text-[10px]">
            Out
            <input
              type="number"
              step="0.1"
              min={selectedBroll.start + 0.5}
              max={Math.max(selectedBroll.start + 0.5, s.duration || selectedBroll.end + 10)}
              value={selectedBroll.end.toFixed(1)}
              onChange={(e) =>
                updateBrollClip(selectedBroll.id, {
                  end: Math.max(selectedBroll.start + 0.5, +e.target.value),
                })
              }
              className="w-12 bg-ink border border-line rounded px-1 py-0.5 text-cream"
            />
          </label>
          <button
            type="button"
            onClick={() => setSwapOpen(true)}
            className="chip rounded px-2 py-0.5 text-[10px] font-semibold hover:border-gold text-cream"
          >
            Swap clip
          </button>
          <div className="flex-1" />
          <button
            type="button"
            onClick={() => removeBrollClip(selectedBroll.id)}
            className="text-cut font-bold text-[10px] hover:underline"
          >
            Delete
          </button>
          <button
            type="button"
            onClick={() => setSelectedBrollId(null)}
            className="text-dune-400 hover:text-cream text-xs px-1"
            aria-label="Close B-roll inspector"
          >
            ✕
          </button>
        </div>
      )}

      {/* Selected Motion Graphic Compact Strip */}
      {!selectedBroll && selectedMotion && (
        <div className="shrink-0 flex flex-wrap items-center gap-2 px-3 py-1.5 border-b border-accent/40 bg-panel2 text-[11px]">
          <span className="font-mono font-bold text-accent uppercase tracking-wider text-[10px] truncate max-w-[180px]">
            {getMotionCatalogEntry(selectedMotion.kind).icon} {selectedMotion.title}
          </span>
          <span className="font-mono text-[10px] text-dune-400 tabular-nums">
            {fmtTime(selectedMotion.start, true)}–{fmtTime(selectedMotion.end, true)}
          </span>
          <button
            type="button"
            onClick={() => setActiveStep("motion")}
            className="chip rounded px-2 py-0.5 text-[10px] font-semibold hover:border-accent text-cream"
          >
            Edit card
          </button>
          <div className="flex-1" />
          <button
            type="button"
            onClick={() => removeMotionGraphic(selectedMotion.id)}
            className="text-cut font-bold text-[10px] hover:underline"
          >
            Delete
          </button>
          <button
            type="button"
            onClick={() => setSelectedMotionId(null)}
            className="text-dune-400 hover:text-cream text-xs px-1"
            aria-label="Close motion inspector"
          >
            ✕
          </button>
        </div>
      )}

      {/* Selected Camera Segment Compact Strip */}
      {!selectedBroll && !selectedMotion && selectedCam && (
        <div className="shrink-0 flex flex-wrap items-center gap-2 px-3 py-1.5 border-b border-keep/40 bg-panel2 text-[11px]">
          <span className="font-mono font-bold text-keep uppercase tracking-wider text-[10px]">
            CAM: {selectedCam.angle === "speaker_left" ? "LEFT" : selectedCam.angle === "speaker_right" ? "RIGHT" : "WIDE"} ({selectedCam.scale.toFixed(2)}×)
          </span>
          <span className="font-mono text-[10px] text-dune-400 tabular-nums">
            {fmtTime(selectedCam.start, true)}–{fmtTime(selectedCam.end, true)}
          </span>
          <button
            type="button"
            onClick={() => setActiveStep("zoom")}
            className="chip rounded px-2 py-0.5 text-[10px] font-semibold hover:border-keep text-cream"
          >
            Edit cam
          </button>
          <div className="flex-1" />
          <button
            type="button"
            onClick={() => deleteCameraSegment(selectedCam.id)}
            className="text-cut font-bold text-[10px] hover:underline"
          >
            Delete
          </button>
          <button
            type="button"
            onClick={() => setSelectedCameraId(null)}
            className="text-dune-400 hover:text-cream text-xs px-1"
            aria-label="Close camera inspector"
          >
            ✕
          </button>
        </div>
      )}

      {/* Multi-Track Scrollable Timeline (pixel-locked shared heights) */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Track Labels Column */}
        <div className="w-16 shrink-0 border-r border-line bg-ink/80 flex flex-col text-[9px] font-mono uppercase tracking-wider text-dune-500">
          <div style={{ height: TRACK_H.ruler }} className="box-border shrink-0 border-b border-line flex items-center justify-center">Time</div>
          <div style={{ height: TRACK_H.video }} className="box-border shrink-0 border-b border-line/60 flex flex-col items-center justify-center gap-0.5 text-dune-300">
            <span>Video</span>
            <span className="text-[8px] text-gold">◆ Zoom</span>
          </div>
          <div style={{ height: TRACK_H.cam }} className="box-border shrink-0 border-b border-line/60 flex items-center justify-center text-keep font-bold">
            CAM
          </div>
          <div style={{ height: TRACK_H.broll }} className="box-border shrink-0 border-b border-line/60 flex items-center justify-center text-gold font-bold">
            B-ROLL
          </div>
          <div style={{ height: TRACK_H.motion }} className="box-border shrink-0 border-b border-line/60 flex items-center justify-center text-accent font-bold">
            MOTION
          </div>
          <div style={{ height: TRACK_H.caps }} className="box-border shrink-0 border-b border-line/60 flex items-center justify-center text-dune-300">
            Caps
          </div>
          <div style={{ height: TRACK_H.audio }} className="box-border shrink-0 border-b border-line/60 flex items-center justify-center text-keep">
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
            {/* Time Ruler */}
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
              style={{ height: TRACK_H.ruler }}
              className="relative box-border shrink-0 border-b border-line bg-panel cursor-ew-resize"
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

            {/* Track 1: Video + Waveform + Cuts + Zoom Keyframes */}
            <div
              onPointerDown={onTrack1PointerDown}
              onPointerMove={onTrack1PointerMove}
              onPointerUp={onTrack1PointerUp}
              onDoubleClick={onTrack1DoubleClick}
              style={{ height: TRACK_H.video }}
              className={`relative box-border shrink-0 border-b border-line/60 ${
                s.timelineTool === "cut" ? "cursor-crosshair" : "cursor-ew-resize"
              }`}
            >
              <canvas ref={waveCanvasRef} className="w-full h-full block pointer-events-none" />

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

            {/* Track 2: CAM Virtual Angle blocks (emerald #43a55c) */}
            <div style={{ height: TRACK_H.cam }} className="relative box-border shrink-0 border-b border-line/60 bg-panel/30">
              {s.cameraSegments.map((c) => {
                const left = pct(c.start);
                const width = Math.max(1.5, pct(c.end) - left);
                const selected = s.selectedCameraId === c.id;
                const tag = c.angle === "speaker_left" ? "LEFT" : c.angle === "speaker_right" ? "RIGHT" : "WIDE";
                return (
                  <div
                    key={c.id}
                    role="button"
                    tabIndex={0}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      seek(c.start);
                      setSelectedBrollId(null);
                      setSelectedMotionId(null);
                      setSelectedCameraId(c.id);
                      setActiveStep("zoom");
                      camDragRef.current = {
                        id: c.id,
                        mode: "move",
                        originTime: timeFromClientX(e.clientX),
                        initStart: c.start,
                        initEnd: c.end,
                      };
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Delete" || e.key === "Backspace") {
                        e.preventDefault();
                        deleteCameraSegment(c.id);
                      }
                    }}
                    title={`CAM ${tag} (${c.scale.toFixed(2)}×) · ${fmtTime(c.start, true)}–${fmtTime(c.end, true)}`}
                    className={`absolute top-0.5 bottom-0.5 rounded px-1 flex items-center justify-center overflow-hidden border text-[8px] font-mono font-bold cursor-grab active:cursor-grabbing ${
                      selected
                        ? "bg-keep text-ink border-cream z-20"
                        : c.angle === "wide"
                          ? "bg-keep/25 text-keep border-keep/60 hover:bg-keep/40 z-10"
                          : "bg-keep/75 text-ink border-ink/80 hover:bg-keep z-10"
                    }`}
                    style={{ left: `${left}%`, width: `${width}%` }}
                  >
                    <span
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setSelectedBrollId(null);
                        setSelectedMotionId(null);
                        setSelectedCameraId(c.id);
                        camDragRef.current = {
                          id: c.id,
                          mode: "trim-start",
                          originTime: timeFromClientX(e.clientX),
                          initStart: c.start,
                          initEnd: c.end,
                        };
                      }}
                      aria-hidden="true"
                      className="absolute left-0 inset-y-0 w-1.5 cursor-ew-resize hover:bg-cream/60"
                    />
                    <span className="truncate">{tag}</span>
                    <span
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setSelectedBrollId(null);
                        setSelectedMotionId(null);
                        setSelectedCameraId(c.id);
                        camDragRef.current = {
                          id: c.id,
                          mode: "trim-end",
                          originTime: timeFromClientX(e.clientX),
                          initStart: c.start,
                          initEnd: c.end,
                        };
                      }}
                      aria-hidden="true"
                      className="absolute right-0 inset-y-0 w-1.5 cursor-ew-resize hover:bg-cream/60"
                    />
                  </div>
                );
              })}
            </div>

            {/* Track 3: B-ROLL blocks in warm gold #e8a33d */}
            <div style={{ height: TRACK_H.broll }} className="relative box-border shrink-0 border-b border-line/60 bg-panel/30">
              {s.brollClips.map((b) => {
                const left = pct(b.start);
                const width = Math.max(1.2, pct(b.end) - left);
                const selected = s.selectedBrollId === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => {
                      seek(b.start);
                      setSelectedMotionId(null);
                      setSelectedBrollId(selected ? null : b.id);
                    }}
                    title={`${b.query || "B-roll"} (${b.layout}) · ${fmtTime(b.start, true)}–${fmtTime(b.end, true)}`}
                    className={`absolute top-1 bottom-1 rounded px-1 flex items-center gap-1 overflow-hidden border text-[9px] font-mono font-bold transition-colors ${
                      selected
                        ? "bg-gold text-ink border-cream z-20"
                        : "bg-gold/80 text-ink border-ink/80 hover:bg-gold z-10"
                    }`}
                    style={{ left: `${left}%`, width: `${width}%` }}
                  >
                    {b.thumbnail && (
                      <img
                        src={b.thumbnail}
                        alt=""
                        className="w-3.5 h-3.5 rounded-[2px] object-cover shrink-0 border border-ink/40"
                      />
                    )}
                    <span className="truncate">{b.query || "B-roll"}</span>
                  </button>
                );
              })}
            </div>

            {/* Track 3: MOTION blocks (click to select, drag body to move, drag edges to trim) */}
            <div style={{ height: TRACK_H.motion }} className="relative box-border shrink-0 border-b border-line/60 bg-panel/25">
              {s.motionGraphics.map((m) => {
                const left = pct(m.start);
                const width = Math.max(1.8, pct(m.end) - left);
                const selected = s.selectedMotionId === m.id;
                const entry = getMotionCatalogEntry(m.kind);
                return (
                  <div
                    key={m.id}
                    role="button"
                    tabIndex={0}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      seek(m.start);
                      setSelectedBrollId(null);
                      setSelectedMotionId(m.id);
                      setActiveStep("motion");
                      motionDragRef.current = {
                        id: m.id,
                        mode: "move",
                        originTime: timeFromClientX(e.clientX),
                        initStart: m.start,
                        initEnd: m.end,
                      };
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Delete" || e.key === "Backspace") {
                        e.preventDefault();
                        removeMotionGraphic(m.id);
                      }
                    }}
                    title={`${entry.name}: ${m.title} · ${fmtTime(m.start, true)}–${fmtTime(m.end, true)} (drag to move, edges to trim)`}
                    className={`group absolute top-1 bottom-1 rounded px-1.5 flex items-center gap-1 overflow-hidden border text-[9px] font-mono font-bold cursor-grab active:cursor-grabbing ${
                      selected
                        ? "bg-accent text-ink border-cream z-20"
                        : "bg-accent/35 text-cream border-accent/80 hover:bg-accent/55 z-10"
                    }`}
                    style={{ left: `${left}%`, width: `${width}%` }}
                  >
                    <span
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setSelectedBrollId(null);
                        setSelectedMotionId(m.id);
                        motionDragRef.current = {
                          id: m.id,
                          mode: "trim-start",
                          originTime: timeFromClientX(e.clientX),
                          initStart: m.start,
                          initEnd: m.end,
                        };
                      }}
                      aria-hidden="true"
                      className="absolute left-0 inset-y-0 w-1.5 cursor-ew-resize hover:bg-cream/60"
                    />
                    <span className="shrink-0 leading-none">{entry.icon}</span>
                    <span className="truncate">{m.title}</span>
                    <span
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setSelectedBrollId(null);
                        setSelectedMotionId(m.id);
                        motionDragRef.current = {
                          id: m.id,
                          mode: "trim-end",
                          originTime: timeFromClientX(e.clientX),
                          initStart: m.start,
                          initEnd: m.end,
                        };
                      }}
                      aria-hidden="true"
                      className="absolute right-0 inset-y-0 w-1.5 cursor-ew-resize hover:bg-cream/60"
                    />
                  </div>
                );
              })}
            </div>

            {/* Track 4: Captions */}
            <div style={{ height: TRACK_H.caps }} className="relative box-border shrink-0 border-b border-line/60 bg-panel/40">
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

            {/* Track 5: Audio Music Bed + SFX Ticks */}
            <div style={{ height: TRACK_H.audio }} className="relative box-border shrink-0 border-b border-line/60 bg-panel/25">
              {s.settings.musicTrackId !== "none" && s.duration > 0 && (
                <div className="absolute inset-x-0 top-1.5 bottom-1.5 rounded bg-keep/25 border border-keep/60 px-2 flex items-center text-[9px] font-mono text-keep truncate pointer-events-none">
                  ♪ {activeMusic?.label ?? "Music"} ({Math.round(s.settings.musicVolume * 100)}%{s.settings.autoDucking ? " · -22dB duck" : ""})
                </div>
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

            {/* Playhead */}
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

      {/* Minimal CapCut-style "+ Add" Bar */}
      <div className="shrink-0 h-8 flex items-center gap-2 px-3 border-t border-line bg-panel2/80">
        <button
          type="button"
          onClick={() => setAddModalOpen(true)}
          className="chip rounded-md px-2.5 py-0.5 text-[10px] font-mono font-bold text-gold hover:border-gold"
        >
          + Add B-Roll
        </button>
        <button
          type="button"
          onClick={() => audioInputRef.current?.click()}
          className="chip rounded-md px-2.5 py-0.5 text-[10px] font-mono font-bold text-keep hover:border-keep"
        >
          + Add Audio
        </button>
        <input
          ref={audioInputRef}
          type="file"
          accept=".mp3,.wav,.m4a,.ogg,audio/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void uploadCustomMusic(f);
            e.target.value = "";
          }}
        />
        <div className="flex-1" />
        <span className="text-[10px] font-mono text-dune-500">
          {s.brollClips.length} B-roll
        </span>
      </div>

      {/* Add B-Roll Modal (Stock Pexels + Upload Local) */}
      {addModalOpen && (
        <BrollPickerModal
          title="Add B-Roll at Playhead"
          orientation={orientation}
          allowLocal
          onClose={() => setAddModalOpen(false)}
          onPickStock={(item, query) => {
            const start = Math.max(0, s.currentTime);
            const maxEnd = s.duration > start + 0.5 ? Math.min(s.duration, start + 3.5) : start + 3.5;
            addBrollClip({
              id: uid(),
              start: Math.round(start * 100) / 100,
              end: Math.round(Math.max(start + 0.5, maxEnd) * 100) / 100,
              source: "pexels",
              mediaType: "video",
              url: getProxiedBrollUrl(item.videoUrl),
              thumbnail: item.thumbnail,
              query,
              layout: "full",
              author: item.author,
            });
            setAddModalOpen(false);
          }}
          onPickLocal={(file) => {
            addLocalBrollFile(file, s.currentTime);
            setAddModalOpen(false);
          }}
        />
      )}

      {/* Swap B-Roll Modal */}
      {swapOpen && selectedBroll && (
        <BrollPickerModal
          title="Swap B-Roll Clip"
          initialQuery={selectedBroll.query ?? ""}
          orientation={orientation}
          allowLocal={false}
          onClose={() => setSwapOpen(false)}
          onPickStock={(item, query) => {
            updateBrollClip(selectedBroll.id, {
              source: "pexels",
              mediaType: "video",
              url: getProxiedBrollUrl(item.videoUrl),
              thumbnail: item.thumbnail,
              query,
              author: item.author,
            });
            showToast(`Swapped B-roll to "${query}"`);
            setSwapOpen(false);
          }}
        />
      )}
    </div>
  );
}

function BrollPickerModal({
  title,
  initialQuery = "",
  orientation,
  allowLocal,
  onClose,
  onPickStock,
  onPickLocal,
}: {
  title: string;
  initialQuery?: string;
  orientation: "portrait" | "landscape" | "square";
  allowLocal: boolean;
  onClose: () => void;
  onPickStock: (item: BrollStockItem, query: string) => void;
  onPickLocal?: (file: File) => void;
}) {
  const [tab, setTab] = useState<"stock" | "local">("stock");
  const [query, setQuery] = useState(initialQuery);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [configured, setConfigured] = useState(true);
  const [items, setItems] = useState<BrollStockItem[]>([]);
  const localRef = useRef<HTMLInputElement>(null);

  const runSearch = useCallback(
    async (qRaw: string) => {
      const q = qRaw.trim();
      if (!q) return;
      setLoading(true);
      setError("");
      try {
        const res = await searchBrollStock(q, orientation, 6);
        setConfigured(res.configured);
        setItems(res.items);
        if (res.configured && res.items.length === 0) {
          setError("No stock clips matched that query.");
        }
      } catch (e) {
        setError((e as Error).message || "Search failed.");
      } finally {
        setLoading(false);
      }
    },
    [orientation]
  );

  useEffect(() => {
    if (initialQuery.trim()) void runSearch(initialQuery);
  }, [initialQuery, runSearch]);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-panel border-2 border-line shadow-[6px_6px_0_0_#0b0a08] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-line bg-panel2">
          <h3 className="font-display font-bold text-sm text-cream">{title}</h3>
          <button type="button" onClick={onClose} className="text-dune-400 hover:text-cream text-sm px-1">
            ✕
          </button>
        </div>

        {allowLocal && (
          <div className="flex border-b border-line text-xs font-bold">
            <button
              type="button"
              onClick={() => setTab("stock")}
              className={`flex-1 py-2 ${tab === "stock" ? "bg-panel text-gold border-b-2 border-gold" : "text-dune-400 hover:text-cream"}`}
            >
              Stock (Pexels)
            </button>
            <button
              type="button"
              onClick={() => setTab("local")}
              className={`flex-1 py-2 ${tab === "local" ? "bg-panel text-accent border-b-2 border-accent" : "text-dune-400 hover:text-cream"}`}
            >
              Upload Local
            </button>
          </div>
        )}

        <div className="p-4">
          {tab === "stock" ? (
            <div className="space-y-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runSearch(query);
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search Pexels (e.g. coffee desk, coding laptop)…"
                  className="flex-1 bg-ink border border-line rounded-lg px-3 py-2 text-xs text-cream focus:outline-none focus:border-gold"
                />
                <button
                  type="submit"
                  disabled={loading || !query.trim()}
                  className="btn-accent rounded-lg px-3.5 py-2 text-xs disabled:opacity-40"
                >
                  {loading ? "…" : "Search"}
                </button>
              </form>

              {!configured && (
                <p className="text-xs text-gold bg-gold/10 border border-gold/40 rounded-lg p-2.5">
                  Pexels stock search isn&apos;t configured yet on the server. Use Upload Local to add B-roll now.
                </p>
              )}
              {error && <p className="text-xs text-cut">{error}</p>}

              <div className="grid grid-cols-3 gap-2 max-h-[260px] overflow-y-auto">
                {items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onPickStock(item, query.trim())}
                    className="group relative aspect-video rounded-lg overflow-hidden border-2 border-line hover:border-gold bg-ink text-left"
                  >
                    <img
                      src={item.thumbnail}
                      alt={item.author}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                    />
                    <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-ink/85 text-[9px] font-mono text-cream">
                      {Math.round(item.duration)}s
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="py-6 text-center space-y-3">
              <input
                ref={localRef}
                type="file"
                accept=".mp4,.webm,.mov,.jpg,.jpeg,.png,.webp,video/*,image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f && onPickLocal) onPickLocal(f);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => localRef.current?.click()}
                className="btn-accent rounded-xl px-5 py-2.5 text-xs"
              >
                Choose video or image
              </button>
              <p className="text-[11px] font-mono text-dune-500">
                MP4, WebM, MOV, JPG, PNG, WebP · inserts 3.5s at playhead
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
