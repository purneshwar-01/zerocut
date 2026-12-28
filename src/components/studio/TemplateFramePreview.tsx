/* Live Mini-Frame Canvas Preview Card (V2.1 Step 2).
   Draws a sleek dark studio backdrop + minimal speaker silhouette and invokes
   the EXACT real caption or motion-graphic Canvas renderer:
   - Idle: renders a crisp static hero keyframe (t = 1.4s) once (0 idle CPU)
   - Hover: plays a smooth 3.0s rAF animation loop right inside the card */

import { useCallback, useEffect, useRef, useState } from "react";
import type { CaptionAnimationStyle, CaptionTemplateId, MotionGraphicKind, MotionThemeId } from "@/lib/types";
import { getCaptionTemplate } from "@/lib/captionTemplates";
import {
  getMotionCatalogEntry,
  renderBehindWaveOnCanvas,
  renderMotionGraphicsOnCanvas,
  resolveMotionDisplayMode,
} from "@/lib/motionGraphics";
import { renderCaptionTemplateOnCanvas } from "@/lib/overlayRenderer";

interface BaseProps {
  selected?: boolean;
  recommended?: boolean;
  label: string;
  tagline: string;
  badge?: string;
  onClick: () => void;
}

export type TemplateFramePreviewProps =
  | (BaseProps & {
      mode: "caption";
      templateId: CaptionTemplateId;
      accent?: string;
      animationStyle?: CaptionAnimationStyle;
    })
  | (BaseProps & {
      mode: "motion";
      kind: MotionGraphicKind;
      themeId: MotionThemeId;
      customAccent?: string;
    });

const CANVAS_W = 280;
const CANVAS_H = 158;
const HERO_T = 1.4;
const LOOP_DUR = 3.0;

let previewSilhouetteCanvas: HTMLCanvasElement | null = null;

function getPreviewSilhouette(): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  if (previewSilhouetteCanvas) return previewSilhouetteCanvas;
  const c = document.createElement("canvas");
  c.width = CANVAS_W;
  c.height = CANVAS_H;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#2b251c";
  ctx.beginPath();
  ctx.ellipse(CANVAS_W * 0.5, CANVAS_H * 1.0, CANVAS_W * 0.24, CANVAS_H * 0.38, 0, Math.PI, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(CANVAS_W * 0.5, CANVAS_H * 0.44, CANVAS_H * 0.165, 0, Math.PI * 2);
  ctx.fill();
  // Subtle warm rim highlight on shoulders/head so depth previews read cleanly
  ctx.strokeStyle = "rgba(255, 90, 31, 0.35)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(CANVAS_W * 0.5, CANVAS_H * 0.44, CANVAS_H * 0.165, Math.PI * 1.1, Math.PI * 1.9);
  ctx.stroke();
  previewSilhouetteCanvas = c;
  return c;
}

function drawStudioBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  // Subtle dark studio vignette backdrop (solid fill + soft concentric rim glow)
  ctx.fillStyle = "#14120e";
  ctx.fillRect(0, 0, w, h);

  const grad = ctx.createRadialGradient(w * 0.5, h * 0.42, 10, w * 0.5, h * 0.45, w * 0.62);
  grad.addColorStop(0, "rgba(64, 54, 40, 0.45)");
  grad.addColorStop(1, "rgba(18, 15, 11, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Stylized speaker silhouette (head + shoulders) so previews feel like real video frames
  ctx.fillStyle = "rgba(42, 37, 29, 0.72)";
  ctx.beginPath();
  ctx.ellipse(w * 0.5, h * 0.98, w * 0.24, h * 0.34, 0, Math.PI, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.48, h * 0.145, 0, Math.PI * 2);
  ctx.fill();
}

export default function TemplateFramePreview(props: TemplateFramePreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hovering, setHovering] = useState(false);

  const drawAt = useCallback(
    (t: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
      drawStudioBackdrop(ctx, CANVAS_W, CANVAS_H);

      if (props.mode === "caption") {
        const meta = getCaptionTemplate(props.templateId);
        const words = meta.sampleWords.map((word, idx) => ({
          word,
          start: idx * 0.55,
          end: (idx + 1) * 0.55,
        }));
        const activeIdx = Math.min(words.length - 1, Math.floor((t % 2.4) / 0.55));
        const wordElapsed = Math.max(0, (t % 2.4) - activeIdx * 0.55);

        renderCaptionTemplateOnCanvas(ctx, CANVAS_W, CANVAS_H, {
          words,
          activeWordIndex: activeIdx,
          wordElapsed,
          cueElapsed: t,
          templateId: props.templateId,
          animationStyle: props.animationStyle ?? "spring_pop",
          pos: { x: 0.5, y: 0.64 },
          sizePct: 12,
          accent: props.accent ?? "#ff5a1f",
          weightPref: "bold",
          ratio: "16:9",
          emphasisWords: meta.sampleEmphasis,
          personCutoutCanvas: props.templateId === "depth_behind" ? getPreviewSilhouette() : null,
          fontSizeOverride: 21,
        });
      } else {
        const entry = getMotionCatalogEntry(props.kind);
        const sampleItem = {
          ...entry.defaultItem,
          id: "preview",
          theme: props.themeId,
          start: 0,
          end: LOOP_DUR,
          position: "center" as const,
        };
        const displayMode = resolveMotionDisplayMode(sampleItem);
        if (displayMode === "behind") {
          renderBehindWaveOnCanvas(
            ctx,
            CANVAS_W,
            CANVAS_H,
            t,
            [sampleItem],
            props.customAccent
          );
          const sil = getPreviewSilhouette();
          if (sil) ctx.drawImage(sil, 0, 0, CANVAS_W, CANVAS_H);
        } else if (displayMode === "overlay") {
          const isSide = sampleItem.kind === "side_element";
          if (isSide) {
            renderMotionGraphicsOnCanvas(
              ctx,
              CANVAS_W,
              CANVAS_H,
              t,
              [sampleItem],
              null,
              null,
              props.customAccent
            );
          } else {
            ctx.save();
            ctx.translate(CANVAS_W / 2, CANVAS_H / 2);
            ctx.scale(1.18, 1.18);
            ctx.translate(-CANVAS_W / 2, -CANVAS_H / 2);
            renderMotionGraphicsOnCanvas(
              ctx,
              CANVAS_W,
              CANVAS_H,
              t,
              [sampleItem],
              null,
              null,
              props.customAccent
            );
            ctx.restore();
          }
        } else {
          renderMotionGraphicsOnCanvas(
            ctx,
            CANVAS_W,
            CANVAS_H,
            t,
            [sampleItem],
            null,
            displayMode === "spotlight" ? getPreviewSilhouette() : null,
            props.customAccent
          );
        }
      }
    },
    [
      props.mode,
      props.mode === "caption" ? props.templateId : props.kind,
      props.mode === "caption" ? props.accent : props.themeId,
      props.mode === "caption" ? props.animationStyle : props.customAccent,
    ]
  );

  // Render crisp hero keyframe on mount / prop change
  useEffect(() => {
    drawAt(HERO_T);
  }, [drawAt]);

  // Play live spring loop ONLY while hovered
  useEffect(() => {
    if (!hovering) {
      drawAt(HERO_T);
      return;
    }
    let raf = 0;
    const startTs = performance.now();
    const tick = (now: number) => {
      const t = ((now - startTs) / 1000) % LOOP_DUR;
      drawAt(t);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [hovering, drawAt]);

  return (
    <button
      type="button"
      onClick={props.onClick}
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
      onFocus={() => setHovering(true)}
      onBlur={() => setHovering(false)}
      aria-pressed={props.selected}
      className={`group relative rounded-xl overflow-hidden border-2 text-left transition-colors bg-ink ${
        props.selected
          ? "border-accent shadow-[2px_2px_0_0_#ff5a1f]"
          : "border-line hover:border-dune-400"
      }`}
    >
      <div className="relative aspect-[16/9] w-full bg-ink overflow-hidden">
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          className="w-full h-full block"
        />
        {props.recommended && (
          <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-accent text-ink font-mono font-bold text-[8px] uppercase tracking-wider border border-ink">
            AI Recommended
          </span>
        )}
        {!props.recommended && props.badge && (
          <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-ink/85 text-dune-300 font-mono text-[8px] uppercase tracking-wider border border-line">
            {props.badge}
          </span>
        )}
        {props.selected && (
          <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-accent text-ink grid place-items-center text-[9px] font-bold">
            ✓
          </span>
        )}
      </div>
      <div className="px-2 py-1.5 bg-panel2/80 border-t border-line/70">
        <div className="text-[11px] font-bold text-cream truncate leading-tight">
          {props.label}
        </div>
        <div className="text-[9px] text-dune-400 truncate mt-0.5 leading-tight">
          {props.tagline}
        </div>
      </div>
    </button>
  );
}
