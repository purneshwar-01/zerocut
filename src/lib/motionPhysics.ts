/* Deterministic Agency Spring Physics, Stagger & Ambient Backdrop Engine (ZeroCut V3.0B).
   100% pure functions of timestamp `tSec` — zero jitter, 1:1 preview <-> MP4 export parity. */

import type { MotionThemePalette } from "./motionGraphics";

export interface SpringConfig {
  stiffness?: number;
  damping?: number;
  mass?: number;
}

export function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

export function easeOutExpo(x: number): number {
  const t = clamp01(x);
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

export function easeOutBack(x: number, overshoot = 1.45): number {
  const t = clamp01(x);
  const c1 = overshoot;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

export function easeInOutCubic(x: number): number {
  const t = clamp01(x);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Real analytical damped harmonic oscillator (`0 -> 1` with smooth agency overshoot).
 * Default tuning (stiffness 260, damping 18, mass 1) peaks gently around ~1.05 and settles cleanly.
 */
export function spring(tSec: number, config: SpringConfig = {}): number {
  if (!Number.isFinite(tSec) || tSec <= 0) return 0;
  const k = Math.max(1, config.stiffness ?? 260);
  const c = Math.max(0.1, config.damping ?? 18);
  const m = Math.max(0.1, config.mass ?? 1);

  const omega0 = Math.sqrt(k / m);
  const zeta = c / (2 * Math.sqrt(k * m));

  if (zeta < 1) {
    // Underdamped: natural agency overshoot
    const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
    const decay = Math.exp(-zeta * omega0 * tSec);
    const val = 1 - decay * (Math.cos(omegaD * tSec) + ((zeta * omega0) / omegaD) * Math.sin(omegaD * tSec));
    return Number.isFinite(val) ? val : 1;
  }
  if (Math.abs(zeta - 1) < 1e-4) {
    // Critically damped
    const val = 1 - Math.exp(-omega0 * tSec) * (1 + omega0 * tSec);
    return Number.isFinite(val) ? val : 1;
  }
  // Overdamped
  const r = Math.sqrt(zeta * zeta - 1);
  const s1 = -omega0 * (zeta - r);
  const s2 = -omega0 * (zeta + r);
  const val = 1 - (s2 * Math.exp(s1 * tSec) - s1 * Math.exp(s2 * tSec)) / (s2 - s1);
  return Number.isFinite(val) ? val : 1;
}

/** Staggered entrance progress returning spring-smoothed 0..~1.05 for item `index`. */
export function stagger(
  tSec: number,
  index: number,
  delaySec = 0.08,
  durationSec = 0.36
): number {
  const local = tSec - index * delaySec;
  if (local <= 0) return 0;
  return spring(local * (0.42 / Math.max(0.08, durationSec)), {
    stiffness: 280,
    damping: 19,
    mass: 1,
  });
}

/**
 * Animates the numeric portion inside strings like "$10,000", "300%", "5 Years", "12.5x",
 * preserving prefix (`$`, `₹`, `€`, `£`, `+`), commas, decimals, and trailing suffixes.
 */
export function formatAnimatedCounter(rawText: string, progress: number): string {
  const str = String(rawText ?? "");
  const m = str.match(/^([^0-9-]*)(-?\d[\d,]*(?:\.\d+)?)(.*)$/);
  if (!m) return str;

  const [, prefix, numToken, suffix] = m;
  const cleanNum = numToken.replace(/,/g, "");
  const target = parseFloat(cleanNum);
  if (!Number.isFinite(target)) return str;

  const hasCommas = numToken.includes(",");
  const decMatch = cleanNum.match(/\.(\d+)$/);
  const decimals = decMatch ? decMatch[1].length : 0;

  const eased = easeOutExpo(clamp01(progress));
  const current = target * eased;

  let formatted: string;
  if (decimals > 0) {
    const fixed = current.toFixed(decimals);
    if (hasCommas) {
      const [intPart, fracPart] = fixed.split(".");
      formatted = `${Number(intPart).toLocaleString("en-US")}.${fracPart}`;
    } else {
      formatted = fixed;
    }
  } else {
    const rounded = Math.round(current);
    formatted = hasCommas ? rounded.toLocaleString("en-US") : String(rounded);
  }
  return `${prefix}${formatted}${suffix}`;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return `rgba(56, 189, 248, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Sleek agency ambient canvas backdrop rendered behind full-screen motion cards:
 * - Soft gradient base (honors active export palette)
 * - Breathing radial accent glow orb
 * - Drifting dot-grid + subtle architectural hairline cross-lines
 * - Ultra-subtle deterministic film grain vignette
 */
export function drawAmbientBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  tSec: number,
  palette: MotionThemePalette
): void {
  const minD = Math.min(w, h);
  const safeT = Number.isFinite(tSec) ? tSec : 0;

  // 1) Base radial editorial gradient
  const grad = ctx.createRadialGradient(
    w * 0.5,
    h * 0.44,
    minD * 0.05,
    w * 0.5,
    h * 0.5,
    Math.max(w, h) * 0.74
  );
  grad.addColorStop(0, palette.bg);
  grad.addColorStop(1, palette.bgEnd);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // 2) Breathing radial glow orb tinted with active palette accent
  const orbX = w * (0.5 + Math.sin(safeT * 0.55) * 0.12);
  const orbY = h * (0.46 + Math.cos(safeT * 0.42) * 0.08);
  const orbR = Math.max(w, h) * (0.4 + Math.sin(safeT * 0.9) * 0.035);
  const accentHex = palette.accent.startsWith("#") ? palette.accent : "#38BDF8";
  const glow = ctx.createRadialGradient(orbX, orbY, 0, orbX, orbY, orbR);
  glow.addColorStop(0, hexToRgba(accentHex, palette.isLight ? 0.13 : 0.16));
  glow.addColorStop(0.55, hexToRgba(accentHex, palette.isLight ? 0.04 : 0.05));
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // 3) Subtle drifting dot-grid
  const gap = Math.max(22, Math.round(minD * 0.068));
  const dotR = Math.max(1, Math.round(minD * 0.0023));
  const driftX = (safeT * 8) % gap;
  const driftY = (safeT * 5) % gap;
  ctx.fillStyle = palette.grid;
  for (let y = -gap + Math.round(driftY); y < h + gap; y += gap) {
    for (let x = -gap + Math.round(driftX); x < w + gap; x += gap) {
      ctx.beginPath();
      ctx.arc(x, y, dotR, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 4) Fine architectural corner lines
  ctx.save();
  ctx.strokeStyle = palette.isLight ? "rgba(17,17,17,0.06)" : "rgba(255,255,255,0.07)";
  ctx.lineWidth = 1;
  const inset = Math.max(14, Math.round(minD * 0.045));
  const arm = Math.max(16, Math.round(minD * 0.055));
  // Top-left & bottom-right L brackets
  ctx.beginPath();
  ctx.moveTo(inset, inset + arm);
  ctx.lineTo(inset, inset);
  ctx.lineTo(inset + arm, inset);
  ctx.moveTo(w - inset - arm, h - inset);
  ctx.lineTo(w - inset, h - inset);
  ctx.lineTo(w - inset, h - inset - arm);
  ctx.stroke();

  // Horizontal subtle guide rail at upper/lower band
  ctx.globalAlpha = 0.5;
  ctx.beginPath();
  ctx.moveTo(inset, h * 0.09);
  ctx.lineTo(w - inset, h * 0.09);
  ctx.moveTo(inset, h * 0.91);
  ctx.lineTo(w - inset, h * 0.91);
  ctx.stroke();
  ctx.restore();

  // 5) Ultra-subtle deterministic vignette + micro grain dots
  const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, minD * 0.25, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
  vig.addColorStop(0, "rgba(0,0,0,0)");
  vig.addColorStop(1, palette.isLight ? "rgba(17,17,17,0.055)" : "rgba(0,0,0,0.34)");
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  const grainSeed = Math.floor(safeT * 12) + 1;
  ctx.fillStyle = palette.isLight ? "rgba(17,17,17,0.028)" : "rgba(255,255,255,0.032)";
  for (let i = 0; i < 42; i++) {
    const h1 = Math.sin((i + 1) * 12.9898 + grainSeed * 78.233) * 43758.5453;
    const h2 = Math.sin((i + 1) * 39.3468 + grainSeed * 19.191) * 24634.6345;
    const gx = (h1 - Math.floor(h1)) * w;
    const gy = (h2 - Math.floor(h2)) * h;
    ctx.fillRect(gx, gy, 1.5, 1.5);
  }
}

export type WhipDirection = "left" | "right" | "up" | "down";

/**
 * Lightweight multi-tap directional whip-pan motion blur + scale punch transition (0.18s ideal window).
 * Works cleanly on any 2D Canvas without WebGL shaders (1:1 preview <-> MP4 export parity).
 */
export function drawWhipPanTransition(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  drawPrev: () => void,
  drawNext: () => void,
  progress: number,
  direction: WhipDirection = "left"
): void {
  const p = clamp01(progress);
  const eased = easeInOutCubic(p);
  const bell = Math.sin(Math.PI * p); // peaks at mid-whip (p = 0.5)
  const dirX = direction === "left" ? -1 : direction === "right" ? 1 : 0;
  const dirY = direction === "up" ? -1 : direction === "down" ? 1 : 0;
  const smearDist = bell * Math.min(w, h) * 0.085;
  const scalePunch = 1 + bell * 0.065;
  const taps = [
    { off: -1.0, alpha: 0.14 },
    { off: -0.45, alpha: 0.24 },
    { off: 0, alpha: 0.56 },
    { off: 0.45, alpha: 0.22 },
  ];

  // Outgoing layer sweeping out
  if (p < 0.85) {
    const outSlideX = dirX * eased * w * 0.55;
    const outSlideY = dirY * eased * h * 0.55;
    const outAlpha = clamp01(1 - p * 1.18);
    for (const tap of taps) {
      ctx.save();
      ctx.globalAlpha = outAlpha * tap.alpha;
      ctx.translate(w / 2 + outSlideX + dirX * smearDist * tap.off, h / 2 + outSlideY + dirY * smearDist * tap.off);
      ctx.scale(scalePunch, scalePunch);
      ctx.translate(-w / 2, -h / 2);
      drawPrev();
      ctx.restore();
    }
  }

  // Incoming layer whipping into frame
  if (p > 0.12) {
    const inSlideX = -dirX * (1 - eased) * w * 0.55;
    const inSlideY = -dirY * (1 - eased) * h * 0.55;
    const inAlpha = clamp01((p - 0.12) / 0.88);
    for (const tap of taps) {
      ctx.save();
      ctx.globalAlpha = inAlpha * tap.alpha;
      ctx.translate(w / 2 + inSlideX + dirX * smearDist * tap.off, h / 2 + inSlideY + dirY * smearDist * tap.off);
      ctx.scale(scalePunch, scalePunch);
      ctx.translate(-w / 2, -h / 2);
      drawNext();
      ctx.restore();
    }
  }
}

export interface ImpactShakeOffset {
  x: number;
  y: number;
  rot: number;
}

/**
 * Damped high-frequency micro camera shake (±8px, 0.22s decay)
 * triggered on stamp_verdict slams, price/stat slashes, and hook hits.
 */
export function getImpactShake(
  tSec: number,
  hitTimeSec: number,
  intensity = 1.0
): ImpactShakeOffset {
  const dt = tSec - hitTimeSec;
  if (!Number.isFinite(dt) || dt < 0 || dt > 0.22) {
    return { x: 0, y: 0, rot: 0 };
  }
  const amp = Math.max(0, Math.min(2, intensity)) * 8.0;
  const decay = Math.exp(-dt * 18.0) * (1 - dt / 0.22);
  const x = Math.sin(dt * 175.0) * amp * decay;
  const y = Math.cos(dt * 210.0) * amp * 0.78 * decay;
  const rot = Math.sin(dt * 150.0) * 0.011 * Math.max(0, Math.min(2, intensity)) * decay;
  return {
    x: Number.isFinite(x) ? x : 0,
    y: Number.isFinite(y) ? y : 0,
    rot: Number.isFinite(rot) ? rot : 0,
  };
}
