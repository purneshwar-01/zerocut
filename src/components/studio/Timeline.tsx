"use client";

/* Canvas timeline: waveform + kept/cut regions + transcript ticks.
   Click = seek, drag = create manual cut, double-click on a cut = remove it. */

import { useEffect, useRef, useState } from "react";
import { useStudio } from "./StudioApp";
import { keepSegments } from "@/lib/cuts";
import { fmtTime } from "@/lib/types";

export default function Timeline() {
  const { s, seek, addRegionCut, removeCut } = useStudio();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ x0: number; x1: number } | null>(null);
  const [dragPreview, setDragPreview] = useState<{ a: number; b: number } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const W = wrap.clientWidth;
      const H = 148;
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      canvas.style.width = `${W}px`;
      canvas.style.height = `${H}px`;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const dur = s.duration || 1;
      const x = (t: number) => (t / dur) * W;

      const waveTop = 12;
      const waveH = 64;
      const barTop = 84;
      const barH = 22;

      // background
      ctx.fillStyle = "#171410";
      ctx.fillRect(0, 0, W, H);

      // ruler
      ctx.font = "10px ui-monospace, monospace";
      ctx.fillStyle = "#7d745f";
      const tickCount = 8;
      for (let i = 0; i <= tickCount; i++) {
        const t = (dur * i) / tickCount;
        const px = x(t);
        ctx.fillRect(px, waveTop - 4, 1, 4);
        ctx.fillText(fmtTime(t), Math.min(px + 3, W - 34), waveTop - 4 + 2);
      }

      // waveform
      const peaks = s.analysis?.peaks;
      if (peaks && peaks.length) {
        ctx.fillStyle = "#857a63";
        const n = peaks.length;
        for (let px = 0; px < W; px++) {
          const idx = Math.floor((px / W) * n);
          const v = peaks[idx] ?? 0;
          const h = Math.max(1, v * waveH * 0.92);
          ctx.fillRect(px, waveTop + (waveH - h) / 2, 1, h);
        }
      } else if (s.duration > 0) {
        ctx.fillStyle = "#272318";
        ctx.fillRect(0, waveTop, W, waveH);
        ctx.fillStyle = "#7d745f";
        ctx.font = "11px ui-sans-serif, system-ui";
        ctx.fillText("Run Analyze to see the waveform", W / 2 - 78, waveTop + waveH / 2 + 4);
      }

      // cut regions on waveform
      const merged = s.cuts.filter((c) => !c.disabled);
      for (const c of merged) {
        const a = x(c.start);
        const b = x(c.end);
        ctx.fillStyle = "rgba(229, 72, 77, 0.28)";
        ctx.fillRect(a, waveTop, Math.max(1, b - a), waveH);
        ctx.strokeStyle = "rgba(229, 72, 77, 0.65)";
        ctx.strokeRect(a + 0.5, waveTop + 0.5, Math.max(1, b - a - 1), waveH - 1);
      }

      // keep/cut bars
      const keeps = keepSegments(s.cuts, s.duration);
      for (const k of keeps) {
        ctx.fillStyle = "#43a55c";
        ctx.fillRect(x(k.start), barTop, Math.max(1, x(k.end) - x(k.start)), barH);
      }
      ctx.fillStyle = "rgba(229,72,77,0.35)";
      let t = 0;
      for (const k of keeps) {
        if (k.start > t) ctx.fillRect(x(t), barTop, x(k.start) - x(t), barH);
        t = Math.max(t, k.end);
      }
      if (t < s.duration) ctx.fillRect(x(t), barTop, x(s.duration) - x(t), barH);
      ctx.strokeStyle = "#3a3427";
      ctx.strokeRect(0.5, barTop + 0.5, W - 1, barH - 1);

      // transcript ticks
      if (s.transcript.length) {
        ctx.fillStyle = "rgba(255, 90, 31, 0.9)";
        for (const seg of s.transcript) {
          ctx.fillRect(x(seg.start), barTop + barH + 4, Math.max(2, x(seg.end) - x(seg.start)), 3);
        }
      }

      // drag preview
      if (dragRef.current) {
        const a = Math.min(dragRef.current.x0, dragRef.current.x1);
        const b = Math.max(dragRef.current.x0, dragRef.current.x1);
        ctx.fillStyle = "rgba(229,72,77,0.35)";
        ctx.fillRect(a, waveTop - 6, b - a, waveH + 12);
      }

      // playhead
      const ph = x(s.currentTime);
      ctx.fillStyle = "#faf7ee";
      ctx.fillRect(ph - 1, 0, 2, H);
      ctx.beginPath();
      ctx.moveTo(ph - 5, 0);
      ctx.lineTo(ph + 5, 0);
      ctx.lineTo(ph, 7);
      ctx.closePath();
      ctx.fill();
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [s.analysis, s.cuts, s.currentTime, s.duration, s.transcript]);

  const timeAt = (clientX: number): number => {
    const wrap = wrapRef.current;
    if (!wrap) return 0;
    const rect = wrap.getBoundingClientRect();
    const px = Math.max(0, Math.min(rect.width, clientX - rect.left));
    return (px / rect.width) * (s.duration || 0);
  };

  return (
    <div ref={wrapRef} className="shrink-0 px-3 pb-3 bg-panel border-t border-line">
      <div className="flex items-center justify-between pt-2 pb-1.5">
        <span className="text-[11px] text-dune-500 font-medium">Timeline — click to seek · drag to cut · double-click red zone to un-cut</span>
        <span className="text-[11px] text-dune-600 font-mono">
          {fmtTime(s.currentTime, true)} / {fmtTime(s.duration)}
        </span>
      </div>
      <canvas
        ref={canvasRef}
        className="rounded-xl cursor-crosshair block w-full"
        onPointerDown={(e) => {
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          dragRef.current = { x0: e.clientX, x1: e.clientX };
        }}
        onPointerMove={(e) => {
          if (!dragRef.current) return;
          dragRef.current.x1 = e.clientX;
          const wrap = wrapRef.current;
          if (wrap) {
            const rect = wrap.getBoundingClientRect();
            const a = (Math.min(dragRef.current.x0, dragRef.current.x1) - rect.left) / rect.width;
            const b = (Math.max(dragRef.current.x0, dragRef.current.x1) - rect.left) / rect.width;
            setDragPreview({ a: a * s.duration, b: b * s.duration });
          }
        }}
        onPointerUp={(e) => {
          const wrap = wrapRef.current;
          const drag = dragRef.current;
          dragRef.current = null;
          setDragPreview(null);
          if (!wrap || !drag) return;
          const rect = wrap.getBoundingClientRect();
          const dist = Math.abs(drag.x1 - drag.x0);
          const t = timeAt(e.clientX);
          if (dist < 8) {
            seek(t);
          } else {
            const a = ((Math.min(drag.x0, drag.x1) - rect.left) / rect.width) * s.duration;
            const b = ((Math.max(drag.x0, drag.x1) - rect.left) / rect.width) * s.duration;
            if (b - a > 0.05) addRegionCut(a, b);
          }
        }}
        onDoubleClick={(e) => {
          const t = timeAt(e.clientX);
          const hit = s.cuts.filter((c) => !c.disabled && c.start <= t && c.end >= t).sort((a, b) => b.end - b.start - (a.end - a.start));
          if (hit[0]) removeCut(hit[0].id);
        }}
      />
      {dragPreview && (
        <div className="text-[11px] text-cut mt-1 font-mono">
          cutting {fmtTime(dragPreview.a, true)} → {fmtTime(dragPreview.b, true)} ({(dragPreview.b - dragPreview.a).toFixed(2)}s)
        </div>
      )}
    </div>
  );
}
