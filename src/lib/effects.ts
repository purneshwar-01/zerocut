/* Deterministic frame(t) AI Video Effects & Transitions Engine (ZeroCut V2.3.2).
   Shared 1:1 between live StudioPlayer preview and WebCodecs MP4 export.
   Zero CSS-only hacks, zero lag, always safe inside try/catch. */

import type { VideoEffectItem, VideoEffectKind } from "./types";
import { clamp01, easeOutCubic, springIn } from "./motionMath";

export interface VideoEffectCatalogEntry {
  kind: VideoEffectKind;
  name: string;
  shortLabel: string;
  defaultDuration: number;
  defaultIntensity: number;
  description: string;
}

export const VIDEO_EFFECT_CATALOG: VideoEffectCatalogEntry[] = [
  {
    kind: "punch_zoom",
    name: "Punch Zoom",
    shortLabel: "Punch Zoom",
    defaultDuration: 1.2,
    defaultIntensity: 0.75,
    description: "Crisp 1.0 → 1.12 spring snap zoom",
  },
  {
    kind: "flash_cut",
    name: "Flash Cut",
    shortLabel: "Flash",
    defaultDuration: 0.2,
    defaultIntensity: 0.7,
    description: "Clean editorial flash hit",
  },
  {
    kind: "film_burn",
    name: "Film Burn",
    shortLabel: "Film Burn",
    defaultDuration: 0.65,
    defaultIntensity: 0.65,
    description: "Warm amber light-leak sweep",
  },
  {
    kind: "whip_blur",
    name: "Whip Blur",
    shortLabel: "Whip",
    defaultDuration: 0.34,
    defaultIntensity: 0.65,
    description: "Brief horizontal swoosh streak",
  },
  {
    kind: "vignette_focus",
    name: "Vignette Focus",
    shortLabel: "Vignette",
    defaultDuration: 2.2,
    defaultIntensity: 0.6,
    description: "Cinematic edge tighten on quotes",
  },
  {
    kind: "rgb_snap",
    name: "RGB Snap",
    shortLabel: "RGB Snap",
    defaultDuration: 0.2,
    defaultIntensity: 0.65,
    description: "Subtle chromatic edge micro-pop",
  },
];

export function getEffectCatalogEntry(kind: VideoEffectKind): VideoEffectCatalogEntry {
  return VIDEO_EFFECT_CATALOG.find((e) => e.kind === kind) ?? VIDEO_EFFECT_CATALOG[0];
}

/**
 * Returns additional multiplicative zoom scale driven by active `punch_zoom` effects.
 * Smooth spring snap-in to ~1.12x (scaled by intensity) and gentle settle out.
 */
export function getEffectZoomScale(
  effects: VideoEffectItem[] | undefined,
  currentTime: number,
  enabled = true
): number {
  if (!enabled || !effects || effects.length === 0) return 1;
  let maxScale = 1;
  for (let i = 0; i < effects.length; i++) {
    const ef = effects[i];
    if (ef.kind !== "punch_zoom") continue;
    if (currentTime < ef.start || currentTime > ef.end) continue;
    const dur = Math.max(0.25, ef.end - ef.start);
    const elapsed = currentTime - ef.start;
    const remaining = ef.end - currentTime;
    const enter = springIn(elapsed, Math.min(0.22, dur * 0.35));
    const exit = easeOutCubic(clamp01(remaining / Math.min(0.32, dur * 0.45)));
    const amp = 0.12 * Math.max(0.25, Math.min(1, ef.intensity || 0.75));
    const s = 1 + amp * clamp01(enter) * exit;
    if (s > maxScale) maxScale = s;
  }
  return maxScale;
}

/**
 * Render active visual effects/transitions onto the target 2D canvas context.
 * Caller should wrap in try/catch during playback loops so nothing can stall rAF.
 */
export function applyVideoEffectsOnCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  currentTime: number,
  effects: VideoEffectItem[] | undefined,
  enabled = true
): void {
  if (!enabled || !effects || effects.length === 0 || w <= 0 || h <= 0) return;

  for (let i = 0; i < effects.length; i++) {
    const ef = effects[i];
    if (currentTime < ef.start || currentTime > ef.end) continue;
    const dur = Math.max(0.12, ef.end - ef.start);
    const elapsed = currentTime - ef.start;
    const remaining = ef.end - currentTime;
    const p = clamp01(elapsed / dur);
    const power = Math.max(0.2, Math.min(1, ef.intensity || 0.65));

    ctx.save();
    switch (ef.kind) {
      case "flash_cut": {
        const bell = Math.sin(p * Math.PI);
        const alpha = bell * bell * 0.72 * power;
        if (alpha > 0.01) {
          ctx.globalCompositeOperation = "screen";
          ctx.fillStyle = `rgba(255, 248, 232, ${alpha.toFixed(3)})`;
          ctx.fillRect(0, 0, w, h);
        }
        break;
      }

      case "film_burn": {
        const env = Math.sin(p * Math.PI);
        const sweepX = w * (-0.25 + p * 1.5);
        const radius = Math.max(w, h) * 0.72;
        const grad = ctx.createRadialGradient(sweepX, h * 0.35, 0, sweepX, h * 0.35, radius);
        grad.addColorStop(0, `rgba(255, 196, 86, ${(0.55 * env * power).toFixed(3)})`);
        grad.addColorStop(0.4, `rgba(234, 88, 12, ${(0.34 * env * power).toFixed(3)})`);
        grad.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.globalCompositeOperation = "screen";
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
        break;
      }

      case "whip_blur": {
        const env = Math.sin(p * Math.PI);
        ctx.globalAlpha = env * power * 0.55;
        // Directional horizontal motion-streak bars
        const streakCount = 7;
        for (let s = 0; s < streakCount; s++) {
          const sy = ((s + 0.5) / streakCount) * h;
          const sh = Math.max(2, h * 0.018);
          const dir = s % 2 === 0 ? 1 : -1;
          const sx = dir > 0 ? w * (-0.3 + p * 0.9) : w * (0.4 - p * 0.9);
          const sw = w * 0.7;
          const g = ctx.createLinearGradient(sx, sy, sx + sw, sy);
          g.addColorStop(0, "rgba(255,255,255,0)");
          g.addColorStop(0.5, "rgba(255,250,240,0.42)");
          g.addColorStop(1, "rgba(255,255,255,0)");
          ctx.fillStyle = g;
          ctx.fillRect(sx, sy - sh / 2, sw, sh);
        }
        // Subtle swoosh side vignette
        const vig = ctx.createLinearGradient(0, 0, w, 0);
        vig.addColorStop(0, `rgba(10,10,12,${(0.35 * env * power).toFixed(3)})`);
        vig.addColorStop(0.25, "rgba(0,0,0,0)");
        vig.addColorStop(0.75, "rgba(0,0,0,0)");
        vig.addColorStop(1, `rgba(10,10,12,${(0.35 * env * power).toFixed(3)})`);
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, w, h);
        break;
      }

      case "vignette_focus": {
        const inA = easeOutCubic(clamp01(elapsed / Math.min(0.35, dur * 0.35)));
        const outA = easeOutCubic(clamp01(remaining / Math.min(0.35, dur * 0.35)));
        const env = inA * outA;
        const rInner = Math.min(w, h) * 0.34;
        const rOuter = Math.max(w, h) * 0.72;
        const grad = ctx.createRadialGradient(w / 2, h / 2, rInner, w / 2, h / 2, rOuter);
        grad.addColorStop(0, "rgba(0, 0, 0, 0)");
        grad.addColorStop(1, `rgba(8, 8, 12, ${(0.62 * env * power).toFixed(3)})`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
        break;
      }

      case "rgb_snap": {
        const env = Math.sin(p * Math.PI);
        const offset = Math.max(4, Math.round(w * 0.016 * env * power));
        ctx.globalCompositeOperation = "screen";
        ctx.fillStyle = `rgba(56, 189, 248, ${(0.28 * env * power).toFixed(3)})`;
        ctx.fillRect(0, 0, offset * 2.2, h);
        ctx.fillStyle = `rgba(244, 63, 94, ${(0.28 * env * power).toFixed(3)})`;
        ctx.fillRect(w - offset * 2.2, 0, offset * 2.2, h);
        // Quick scanline pop
        ctx.fillStyle = `rgba(255, 255, 255, ${(0.14 * env * power).toFixed(3)})`;
        ctx.fillRect(0, Math.round(h * p), w, Math.max(2, Math.round(h * 0.012)));
        break;
      }

      case "punch_zoom": {
        // Subtle crisp vignette pulse accompanying the zoom snap
        const env = Math.sin(p * Math.PI) * 0.28 * power;
        const grad = ctx.createRadialGradient(
          w / 2,
          h / 2,
          Math.min(w, h) * 0.42,
          w / 2,
          h / 2,
          Math.max(w, h) * 0.78
        );
        grad.addColorStop(0, "rgba(0,0,0,0)");
        grad.addColorStop(1, `rgba(10, 10, 12, ${env.toFixed(3)})`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
        break;
      }
    }
    ctx.restore();
  }
}
