/* ZeroCut V5.0 — 5 Signature Designer-Grade Vector Motion Templates.
   60fps, zero external network dependencies, 1:1 parity across live <canvas> preview,
   gallery thumbnails, and WebCodecs MP4 export. */

import type { MotionGraphicItem, SignatureIconName } from "./types";

export const SIGNATURE_TEMPLATE_KINDS = [
  "editorial_lower_third",
  "kinetic_stat_hero",
  "journey_timeline",
  "insight_quote_card",
  "framework_checklist",
] as const;

export type SignatureTemplateKind = (typeof SIGNATURE_TEMPLATE_KINDS)[number];

export const SIGNATURE_ICON_NAMES: readonly SignatureIconName[] = [
  "briefcase",
  "trending",
  "award",
  "rocket",
  "users",
  "clock",
  "lightbulb",
  "check",
];

const SIGNATURE_SET = new Set<string>(SIGNATURE_TEMPLATE_KINDS);

export function isSignatureMotionKind(kind: string): kind is SignatureTemplateKind {
  return SIGNATURE_SET.has(kind);
}

const TITLE_FONT = '"Bricolage Grotesque", "Inter", system-ui, sans-serif';
const BODY_FONT = '"Inter", system-ui, sans-serif';

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
}

/** Smooth critically-damped spring overshoot (0 -> ~1.05 -> 1.0), always finite. */
export function signatureSpring(elapsed: number): number {
  const t = Math.max(0, Number.isFinite(elapsed) ? elapsed : 0);
  if (t <= 0) return 0;
  // Slightly underdamped harmonic envelope peaking ~1.05 around 0.22s
  const omega = 13.5;
  const zeta = 0.68;
  const wd = omega * Math.sqrt(1 - zeta * zeta);
  const env = Math.exp(-zeta * omega * t);
  const val = 1 - env * (Math.cos(wd * t) + ((zeta * omega) / wd) * Math.sin(wd * t));
  return Math.max(0, Math.min(1.08, Number.isFinite(val) ? val : 1));
}

function easeOutExpo(t: number): number {
  const x = clamp01(t);
  return x === 1 ? 1 : 1 - Math.pow(2, -10 * x);
}

function fadeOutTail(remaining: number, dur = 0.28): number {
  if (!Number.isFinite(remaining)) return 1;
  return clamp01(remaining / dur);
}

function rrect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const cr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + cr, y);
  ctx.lineTo(x + w - cr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + cr);
  ctx.lineTo(x + w, y + h - cr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - cr, y + h);
  ctx.lineTo(x + cr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - cr);
  ctx.lineTo(x, y + cr);
  ctx.quadraticCurveTo(x, y, x + cr, y);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (maxW <= 10 || ctx.measureText(text).width <= maxW) return text;
  let out = text;
  while (out.length > 2 && ctx.measureText(out + "…").width > maxW) {
    out = out.slice(0, -1);
  }
  return out.trim() + "…";
}

function drawGlassSurface(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  accent: string,
  withGlow = true
): void {
  ctx.save();
  if (withGlow) {
    ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
    ctx.shadowBlur = Math.max(12, Math.round(h * 0.28));
    ctx.shadowOffsetY = Math.max(4, Math.round(h * 0.08));
  }
  const grad = ctx.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, "rgba(22, 20, 17, 0.86)");
  grad.addColorStop(1, "rgba(13, 12, 10, 0.78)");
  rrect(ctx, x, y, w, h, radius);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();

  // Crisp subtle hairline + top specular edge
  ctx.save();
  rrect(ctx, x, y, w, h, radius);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  const glowGrad = ctx.createLinearGradient(x, y, x + w * 0.65, y);
  glowGrad.addColorStop(0, accent);
  glowGrad.addColorStop(1, "rgba(255,255,255,0)");
  ctx.strokeStyle = glowGrad;
  ctx.globalAlpha = 0.42;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x + radius, y + 0.8);
  ctx.lineTo(x + w - radius, y + 0.8);
  ctx.stroke();
  ctx.restore();
}

const ICON_SVG_PATHS: Record<SignatureIconName, string> = {
  briefcase: "M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2 M3 7h18v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z M3 13h18",
  trending: "M3 17l6-6 4 4 8-8 M15 7h6v6",
  award: "M12 15a5 5 0 1 0 0-10 5 5 0 0 0 0 10z M8.5 14L7 22l5-3 5 3-1.5-8",
  rocket: "M5 19c1-4 4-9 9-12 3-2 6-2 7-2 0 1 0 4-2 7-3 5-8 8-12 9l-2-2z M9 15l-4 4 M14 10h.01",
  users: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M22 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75",
  clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M12 6v6l4 2",
  lightbulb: "M9 18h6 M10 22h4 M12 2a7 7 0 0 0-4 12.7c.7.6 1 1.4 1 2.3h6c0-.9.3-1.7 1-2.3A7 7 0 0 0 12 2z",
  check: "M5 12.5l4.5 4.5L19 7.5",
};

export function drawSignatureIcon(
  ctx: CanvasRenderingContext2D,
  name: SignatureIconName,
  cx: number,
  cy: number,
  size: number,
  color: string,
  drawProgress = 1
): void {
  const prog = clamp01(drawProgress);
  if (prog <= 0.01) return;
  const s = size / 24;
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(s, s);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (prog < 0.99 && typeof ctx.setLineDash === "function") {
    const len = 40;
    ctx.setLineDash([len * prog, len]);
  }
  const d = ICON_SVG_PATHS[name] ?? ICON_SVG_PATHS.check;
  if (typeof Path2D !== "undefined") {
    const path = new Path2D(d);
    ctx.stroke(path);
  } else {
    // Graceful mock-canvas / non-Path2D fallback
    ctx.beginPath();
    if (name === "check") {
      ctx.moveTo(5, 12.5);
      ctx.lineTo(9.5, 17);
      ctx.lineTo(19, 7.5);
    } else {
      ctx.arc(12, 12, 8, 0, Math.PI * 2 * prog);
    }
    ctx.stroke();
  }
  if (typeof ctx.setLineDash === "function") ctx.setLineDash([]);
  ctx.restore();
}

function formatHeroStat(item: MotionGraphicItem, prog: number): string {
  const rawTarget = typeof item.value === "number" && Number.isFinite(item.value) ? item.value : 15;
  const from = typeof item.fromValue === "number" && Number.isFinite(item.fromValue) ? item.fromValue : 0;
  const cur = from + (rawTarget - from) * clamp01(prog);
  const isInt = Math.abs(rawTarget - Math.round(rawTarget)) < 0.01;
  const formatted = isInt ? String(Math.round(cur)) : cur.toFixed(1);
  const unit = (item.unit ?? "").trim();
  if (/^[$₹€£]/.test(unit)) return `${unit}${formatted}`;
  return `${formatted}${unit}`;
}

/** 1. Frosted dark-glass Lower-Third (vertical pill grows 0->100%, masked clip slide reveal). */
function drawEditorialLowerThird(
  ctx: CanvasRenderingContext2D,
  item: MotionGraphicItem,
  w: number,
  h: number,
  elapsed: number,
  remaining: number,
  accent: string
): void {
  const isVertical = h > w;
  const minD = Math.min(w, h);
  const exitP = fadeOutTail(remaining, 0.3);
  const barGrow = signatureSpring(elapsed / 0.9) * exitP;
  const textSlide = easeOutExpo((elapsed - 0.16) / 0.42) * exitP;
  if (barGrow <= 0.01 && textSlide <= 0.01) return;

  const boxW = Math.round(isVertical ? w * 0.82 : Math.min(w * 0.48, minD * 0.92));
  const boxH = Math.round(minD * (isVertical ? 0.115 : 0.14));
  const x = Math.round(w * 0.06);
  const y = Math.round(h - boxH - h * (isVertical ? 0.2 : 0.12));
  const radius = Math.round(boxH * 0.2);

  ctx.save();
  ctx.globalAlpha = clamp01(elapsed / 0.12) * exitP;
  drawGlassSurface(ctx, x, y, boxW, boxH, radius, accent);

  // Animated vertical accent pill grows 0 -> 100%
  const pillW = Math.max(4, Math.round(boxH * 0.085));
  const pillPad = Math.round(boxH * 0.22);
  const pillMaxH = boxH - pillPad * 2;
  const pillH = pillMaxH * clamp01(barGrow);
  ctx.fillStyle = accent;
  rrect(ctx, x + pillPad, y + (boxH - pillH) / 2, pillW, pillH, pillW / 2);
  ctx.fill();

  // Masked vertical clip reveal for Guest Name & Role/Company
  const textX = x + pillPad + pillW + Math.round(boxH * 0.22);
  const maxTW = boxW - (textX - x) - pillPad;
  ctx.save();
  ctx.beginPath();
  ctx.rect(textX - 4, y + 4, maxTW + 8, boxH - 8);
  ctx.clip();

  const slideOffset = (1 - textSlide) * -Math.round(boxW * 0.14);
  const nameFs = Math.max(14, Math.round(boxH * 0.34));
  ctx.font = `800 ${nameFs}px ${TITLE_FONT}`;
  ctx.fillStyle = "#FAF7EE";
  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  ctx.fillText(truncateText(ctx, item.title || "Guest Speaker", maxTW), textX + slideOffset, y + boxH * 0.52);

  if (item.subtitle) {
    const subSlide = easeOutExpo((elapsed - 0.26) / 0.42) * exitP;
    const subOffset = (1 - subSlide) * -Math.round(boxW * 0.12);
    const subFs = Math.max(10, Math.round(boxH * 0.19));
    ctx.font = `700 ${subFs}px ${BODY_FONT}`;
    ctx.fillStyle = accent;
    ctx.globalAlpha = clamp01(subSlide) * exitP;
    ctx.textBaseline = "top";
    ctx.fillText(truncateText(ctx, item.subtitle.toUpperCase(), maxTW), textX + subOffset, y + boxH * 0.58);
  }
  ctx.restore();
  ctx.restore();
}

/** 2. Kinetic Stat Hero (tabular count-up + Path2D icon badge + draw-on underline + glass pill). */
function drawKineticStatHero(
  ctx: CanvasRenderingContext2D,
  item: MotionGraphicItem,
  w: number,
  h: number,
  elapsed: number,
  remaining: number,
  accent: string
): void {
  const isVertical = h > w;
  const minD = Math.min(w, h);
  const exitP = fadeOutTail(remaining, 0.28);
  const enter = signatureSpring(elapsed / 0.9);
  const alpha = clamp01(elapsed / 0.16) * exitP;
  if (alpha <= 0.01) return;

  const pillW = Math.round(isVertical ? w * 0.78 : Math.min(w * 0.5, minD * 0.9));
  const pillH = Math.round(minD * (isVertical ? 0.22 : 0.27));
  const x = Math.round((w - pillW) / 2);
  const y = Math.round(h * (isVertical ? 0.34 : 0.3));
  const radius = Math.round(pillH * 0.18);

  ctx.save();
  ctx.globalAlpha = alpha;
  const scale = (0.9 + 0.1 * enter) * (0.96 + 0.04 * exitP);
  ctx.translate(w / 2, y + pillH / 2);
  ctx.scale(scale, scale);
  ctx.translate(-w / 2, -(y + pillH / 2));

  drawGlassSurface(ctx, x, y, pillW, pillH, radius, accent);

  // Crisp circular Path2D icon badge
  const badgeR = Math.max(16, Math.round(pillH * 0.18));
  const badgeCx = x + Math.round(pillW * 0.14);
  const badgeCy = y + pillH / 2;
  ctx.save();
  ctx.fillStyle = "rgba(255,255,255,0.08)";
  ctx.beginPath();
  ctx.arc(badgeCx, badgeCy, badgeR, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  drawSignatureIcon(ctx, item.icon ?? "trending", badgeCx, badgeCy, Math.round(badgeR * 1.1), accent, easeOutExpo((elapsed - 0.08) / 0.5));
  ctx.restore();

  const textX = badgeCx + badgeR + Math.round(pillW * 0.055);
  const maxTW = x + pillW - textX - Math.round(pillW * 0.07);
  const numStr = formatHeroStat(item, easeOutExpo(elapsed / 0.85));
  const numFs = Math.max(24, Math.round(pillH * 0.44));
  ctx.font = `900 ${numFs}px ${TITLE_FONT}`;
  ctx.fillStyle = "#FAF7EE";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const numY = y + pillH * 0.39;
  ctx.fillText(truncateText(ctx, numStr, maxTW), textX, numY);

  // Animated left-to-right draw-on underline (setLineDash)
  const ulW = Math.min(maxTW, Math.max(48, ctx.measureText(numStr).width));
  const ulProg = easeOutExpo((elapsed - 0.18) / 0.46);
  ctx.save();
  ctx.strokeStyle = accent;
  ctx.lineWidth = Math.max(3, Math.round(pillH * 0.032));
  ctx.lineCap = "round";
  if (typeof ctx.setLineDash === "function") {
    ctx.setLineDash([ulW * ulProg, ulW]);
  }
  ctx.beginPath();
  ctx.moveTo(textX, numY + numFs * 0.44);
  ctx.lineTo(textX + ulW, numY + numFs * 0.44);
  ctx.stroke();
  if (typeof ctx.setLineDash === "function") ctx.setLineDash([]);
  ctx.restore();

  const labelFs = Math.max(11, Math.round(pillH * 0.165));
  ctx.font = `700 ${labelFs}px ${BODY_FONT}`;
  ctx.fillStyle = "rgba(250, 247, 238, 0.86)";
  ctx.textBaseline = "top";
  ctx.fillText(truncateText(ctx, item.title || "Key Metric", maxTW), textX, y + pillH * 0.67);
  ctx.restore();
}

/** 3. Journey Timeline (3 horizontal nodes + glowing draw-on progress line + staggered springs). */
function drawJourneyTimeline(
  ctx: CanvasRenderingContext2D,
  item: MotionGraphicItem,
  w: number,
  h: number,
  elapsed: number,
  remaining: number,
  accent: string
): void {
  const isVertical = h > w;
  const minD = Math.min(w, h);
  const exitP = fadeOutTail(remaining, 0.28);
  const alpha = clamp01(elapsed / 0.16) * exitP;
  if (alpha <= 0.01) return;

  const steps = (item.steps && item.steps.length >= 2 ? item.steps : ["Start", "Build", "Scale"]).slice(0, 3);
  const cardW = Math.round(isVertical ? w * 0.88 : Math.min(w * 0.72, minD * 1.25));
  const cardH = Math.round(minD * (isVertical ? 0.24 : 0.28));
  const x = Math.round((w - cardW) / 2);
  const y = Math.round(h * (isVertical ? 0.34 : 0.32));
  const radius = Math.round(cardH * 0.16);

  ctx.save();
  ctx.globalAlpha = alpha;
  drawGlassSurface(ctx, x, y, cardW, cardH, radius, accent);

  if (item.title) {
    const hdrFs = Math.max(10, Math.round(cardH * 0.125));
    ctx.font = `700 ${hdrFs}px ${BODY_FONT}`;
    ctx.fillStyle = accent;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(truncateText(ctx, item.title.toUpperCase(), cardW - 36), w / 2, y + Math.round(cardH * 0.14));
  }

  const nodeY = y + Math.round(cardH * 0.52);
  const padX = Math.round(cardW * 0.16);
  const spanX = cardW - padX * 2;
  const xs = steps.map((_, idx) =>
    steps.length === 1 ? w / 2 : x + padX + (spanX * idx) / (steps.length - 1)
  );
  const nodeR = Math.max(10, Math.round(cardH * 0.1));

  // Background track
  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.lineWidth = Math.max(2, Math.round(cardH * 0.024));
  ctx.beginPath();
  ctx.moveTo(xs[0], nodeY);
  ctx.lineTo(xs[xs.length - 1], nodeY);
  ctx.stroke();

  // Animated glowing progress line draw-on
  const lineLen = xs[xs.length - 1] - xs[0];
  const lineProg = easeOutExpo((elapsed - 0.08) / 0.72);
  ctx.save();
  ctx.strokeStyle = accent;
  ctx.shadowColor = accent;
  ctx.shadowBlur = 10;
  ctx.lineWidth = Math.max(2.5, Math.round(cardH * 0.028));
  if (typeof ctx.setLineDash === "function") {
    ctx.setLineDash([lineLen * lineProg, lineLen]);
  }
  ctx.beginPath();
  ctx.moveTo(xs[0], nodeY);
  ctx.lineTo(xs[xs.length - 1], nodeY);
  ctx.stroke();
  if (typeof ctx.setLineDash === "function") ctx.setLineDash([]);
  ctx.restore();

  // Staggered spring nodes (0ms, 220ms, 440ms)
  steps.forEach((label, idx) => {
    const sProg = signatureSpring((elapsed - idx * 0.22) / 0.85);
    if (sProg <= 0.01) return;
    ctx.save();
    ctx.translate(xs[idx], nodeY);
    ctx.scale(sProg, sProg);
    ctx.fillStyle = idx === steps.length - 1 ? accent : "#171410";
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, nodeR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = idx === steps.length - 1 ? "#171410" : "#FAF7EE";
    ctx.font = `800 ${Math.max(9, Math.round(nodeR * 0.95))}px ${BODY_FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(idx + 1), 0, 0.5);
    ctx.restore();

    const lblFs = Math.max(10, Math.round(cardH * 0.13));
    ctx.font = `700 ${lblFs}px ${TITLE_FONT}`;
    ctx.fillStyle = "#FAF7EE";
    ctx.globalAlpha = clamp01(sProg) * alpha;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(truncateText(ctx, label, Math.round(spanX / steps.length) + 24), xs[idx], nodeY + nodeR + Math.round(cardH * 0.09));
  });
  ctx.restore();
}

/** 4. Insight Quote Card (frosted dark glass + accent bar + word-by-word masked reveal + sweep). */
function drawInsightQuoteCard(
  ctx: CanvasRenderingContext2D,
  item: MotionGraphicItem,
  w: number,
  h: number,
  elapsed: number,
  remaining: number,
  accent: string
): void {
  const isVertical = h > w;
  const minD = Math.min(w, h);
  const exitP = fadeOutTail(remaining, 0.3);
  const enter = signatureSpring(elapsed / 0.85);
  const alpha = clamp01(elapsed / 0.16) * exitP;
  if (alpha <= 0.01) return;

  const words = (item.title || "Focus beats loud marketing").trim().split(/\s+/).slice(0, 8);
  const cardW = Math.round(isVertical ? w * 0.84 : Math.min(w * 0.64, minD * 1.12));
  const cardH = Math.round(minD * (isVertical ? 0.2 : 0.24));
  const x = Math.round((w - cardW) / 2);
  const y = Math.round(h * (isVertical ? 0.36 : 0.33));
  const radius = Math.round(cardH * 0.16);

  ctx.save();
  ctx.globalAlpha = alpha;
  const sc = (0.94 + 0.06 * enter) * (0.97 + 0.03 * exitP);
  ctx.translate(w / 2, y + cardH / 2);
  ctx.scale(sc, sc);
  ctx.translate(-w / 2, -(y + cardH / 2));

  drawGlassSurface(ctx, x, y, cardW, cardH, radius, accent);

  // Animated vertical accent quote bar
  const barX = x + Math.round(cardW * 0.06);
  const barMaxH = cardH - Math.round(cardH * 0.36);
  const barH = barMaxH * clamp01(easeOutExpo(elapsed / 0.32));
  ctx.fillStyle = accent;
  rrect(ctx, barX, y + (cardH - barH) / 2, Math.max(4, Math.round(cardW * 0.01)), barH, 3);
  ctx.fill();

  const textLeft = barX + Math.round(cardW * 0.045);
  const maxTW = x + cardW - textLeft - Math.round(cardW * 0.06);
  const fs = Math.max(15, Math.round(cardH * (words.length <= 5 ? 0.23 : 0.19)));
  ctx.font = `800 ${fs}px ${TITLE_FONT}`;

  // Simple 2-line wrap
  const lines: string[][] = [[]];
  for (const word of words) {
    const cur = lines[lines.length - 1];
    const test = [...cur, word].join(" ");
    if (cur.length > 0 && ctx.measureText(test).width > maxTW && lines.length < 2) {
      lines.push([word]);
    } else {
      cur.push(word);
    }
  }

  // Subtle highlight sweep on the final line behind text
  const sweepProg = easeOutExpo((elapsed - 0.38) / 0.48);
  const lineH = fs * 1.3;
  const startY = y + cardH / 2 - ((lines.length - 1) * lineH) / 2;
  if (sweepProg > 0.01) {
    const lastLineText = lines[lines.length - 1].join(" ");
    const lw = Math.min(maxTW, ctx.measureText(lastLineText).width);
    const ly = startY + (lines.length - 1) * lineH;
    ctx.save();
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.28 * alpha;
    rrect(ctx, textLeft - 4, ly - fs * 0.56, (lw + 8) * sweepProg, fs * 1.12, 6);
    ctx.fill();
    ctx.restore();
  }

  // Word-by-word masked reveal
  ctx.save();
  ctx.beginPath();
  ctx.rect(textLeft - 6, y + 6, maxTW + 12, cardH - 12);
  ctx.clip();
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  let wordIdx = 0;
  for (let li = 0; li < lines.length; li++) {
    let cx = textLeft;
    const ly = startY + li * lineH;
    for (const word of lines[li]) {
      const wp = easeOutExpo((elapsed - wordIdx * 0.075) / 0.32);
      ctx.globalAlpha = wp * alpha;
      ctx.fillStyle = "#FAF7EE";
      ctx.fillText(word, cx, ly + (1 - wp) * 10);
      cx += ctx.measureText(word + " ").width;
      wordIdx++;
    }
  }
  ctx.restore();
  ctx.restore();
}

/** 5. Framework Checklist (3 staggered glass rows + draw-on Path2D checkmarks). */
function drawFrameworkChecklist(
  ctx: CanvasRenderingContext2D,
  item: MotionGraphicItem,
  w: number,
  h: number,
  elapsed: number,
  remaining: number,
  accent: string
): void {
  const isVertical = h > w;
  const minD = Math.min(w, h);
  const exitP = fadeOutTail(remaining, 0.28);
  const alpha = clamp01(elapsed / 0.14) * exitP;
  if (alpha <= 0.01) return;

  const rows =
    item.items && item.items.length > 0
      ? item.items.slice(0, 3).map((it) => it.label)
      : item.steps && item.steps.length > 0
        ? item.steps.slice(0, 3)
        : ["Define the problem", "Build fast prototypes", "Measure retention"];

  const cardW = Math.round(isVertical ? w * 0.8 : Math.min(w * 0.56, minD * 1.0));
  const rowH = Math.round(minD * (isVertical ? 0.075 : 0.088));
  const gap = Math.round(rowH * 0.22);
  const headerH = item.title ? Math.round(rowH * 0.55) : 0;
  const totalH = headerH + rows.length * rowH + (rows.length - 1) * gap;
  const x = Math.round((w - cardW) / 2);
  const startY = Math.round(h * (isVertical ? 0.34 : 0.3) + (minD * 0.24 - totalH) / 2);

  ctx.save();
  ctx.globalAlpha = alpha;
  if (item.title) {
    const hdrFs = Math.max(10, Math.round(rowH * 0.32));
    ctx.font = `800 ${hdrFs}px ${BODY_FONT}`;
    ctx.fillStyle = accent;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(truncateText(ctx, item.title.toUpperCase(), cardW), x + 4, startY);
  }

  rows.forEach((label, idx) => {
    const rowEnter = signatureSpring((elapsed - idx * 0.22) / 0.78);
    if (rowEnter <= 0.01) return;
    const ry = startY + headerH + idx * (rowH + gap);
    const slideX = (1 - Math.min(1, rowEnter)) * -18;
    ctx.save();
    ctx.globalAlpha = clamp01(rowEnter) * alpha;
    drawGlassSurface(ctx, x + slideX, ry, cardW, rowH, Math.round(rowH * 0.24), accent, false);

    // Checkmark circle + left-to-right Path2D stroke draw-on
    const cx = x + slideX + Math.round(rowH * 0.52);
    const cy = ry + rowH / 2;
    const cr = Math.max(9, Math.round(rowH * 0.28));
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, cr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const checkProg = easeOutExpo((elapsed - idx * 0.22 - 0.14) / 0.34);
    drawSignatureIcon(ctx, "check", cx, cy, Math.round(cr * 1.25), accent, checkProg);

    const tx = cx + cr + Math.round(rowH * 0.28);
    const maxTW = x + slideX + cardW - tx - 14;
    const fs = Math.max(11, Math.round(rowH * 0.36));
    ctx.font = `700 ${fs}px ${TITLE_FONT}`;
    ctx.fillStyle = "#FAF7EE";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(truncateText(ctx, label, maxTW), tx, cy);
    ctx.restore();
  });
  ctx.restore();
}

export function renderSignatureTemplate(
  ctx: CanvasRenderingContext2D,
  item: MotionGraphicItem,
  width: number,
  height: number,
  elapsed: number,
  remaining: number,
  accentColor = "#F4E84A",
  selected = false
): void {
  const accent = accentColor || "#F4E84A";
  switch (item.kind) {
    case "editorial_lower_third":
      drawEditorialLowerThird(ctx, item, width, height, elapsed, remaining, accent);
      break;
    case "kinetic_stat_hero":
      drawKineticStatHero(ctx, item, width, height, elapsed, remaining, accent);
      break;
    case "journey_timeline":
      drawJourneyTimeline(ctx, item, width, height, elapsed, remaining, accent);
      break;
    case "insight_quote_card":
      drawInsightQuoteCard(ctx, item, width, height, elapsed, remaining, accent);
      break;
    case "framework_checklist":
      drawFrameworkChecklist(ctx, item, width, height, elapsed, remaining, accent);
      break;
    default:
      break;
  }
  if (selected) {
    ctx.save();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    if (typeof ctx.setLineDash === "function") ctx.setLineDash([6, 4]);
    ctx.strokeRect(10, 10, Math.max(10, width - 20), Math.max(10, height - 20));
    if (typeof ctx.setLineDash === "function") ctx.setLineDash([]);
    ctx.restore();
  }
}
