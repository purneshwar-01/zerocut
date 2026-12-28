/* Agency-Grade Motion Graphics Engine (V2.1 Step 2).
   8 deterministic frame(t) Canvas templates × 4 visual themes.
   Shared 1:1 between StudioPlayer live preview, TemplateFramePreview gallery,
   and WebCodecs MP4 export. */

import type { MotionGraphicItem, MotionGraphicKind, MotionThemeId } from "./types";
import {
  clamp01,
  easeOutCubic,
  easeOutExpo,
  fadeOutTail,
  formatAnimatedStat,
  springIn,
  staggerProgress,
} from "./motionMath";

export interface MotionThemePalette {
  id: MotionThemeId;
  name: string;
  bg: string;
  surface: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  shadow: string;
  dotOff: string;
}

export const MOTION_THEMES: Record<MotionThemeId, MotionThemePalette> = {
  paper_ink: {
    id: "paper_ink",
    name: "Paper & Ink",
    bg: "#faf7ee",
    surface: "#f2eee3",
    border: "#171410",
    text: "#171410",
    muted: "#574f40",
    accent: "#ff5a1f",
    shadow: "#171410",
    dotOff: "#d8d0bc",
  },
  dark_glass: {
    id: "dark_glass",
    name: "Dark Glass",
    bg: "rgba(23, 20, 16, 0.88)",
    surface: "rgba(39, 35, 24, 0.92)",
    border: "rgba(250, 247, 238, 0.22)",
    text: "#faf7ee",
    muted: "#b9b09a",
    accent: "#e8a33d",
    shadow: "rgba(0, 0, 0, 0.65)",
    dotOff: "rgba(250, 247, 238, 0.16)",
  },
  broadcast_white: {
    id: "broadcast_white",
    name: "Broadcast White",
    bg: "#ffffff",
    surface: "#f3f4f6",
    border: "#171410",
    text: "#171410",
    muted: "#52525b",
    accent: "#c63d0d",
    shadow: "rgba(23, 20, 16, 0.55)",
    dotOff: "#e4e4e7",
  },
  vibrant_creator: {
    id: "vibrant_creator",
    name: "Vibrant",
    bg: "#1e1b15",
    surface: "#272318",
    border: "#ff5a1f",
    text: "#faf7ee",
    muted: "#d2c9b4",
    accent: "#ff5a1f",
    shadow: "#0c0a08",
    dotOff: "#3a3427",
  },
};

export interface MotionCatalogEntry {
  kind: MotionGraphicKind;
  name: string;
  tagline: string;
  icon: string;
  defaultItem: Omit<MotionGraphicItem, "id" | "start" | "end" | "theme">;
}

export const MOTION_GRAPHIC_CATALOG: MotionCatalogEntry[] = [
  {
    kind: "dot_grid",
    name: "Dot Matrix",
    tagline: "100-dot ratio / % reveal",
    icon: "▦",
    defaultItem: {
      kind: "dot_grid",
      title: "Creator Retention",
      subtitle: "Skip intros longer than 5s",
      value: 72,
      unit: "%",
      position: "top",
    },
  },
  {
    kind: "stat_counter",
    name: "Stat Counter",
    tagline: "Animated count-up metric",
    icon: "#",
    defaultItem: {
      kind: "stat_counter",
      title: "Monthly Revenue",
      subtitle: "Grew after tightening cuts",
      fromValue: 0,
      value: 250,
      unit: "K",
      position: "top",
    },
  },
  {
    kind: "quote_card",
    name: "Quote Card",
    tagline: "Editorial pull-quote callout",
    icon: "“",
    defaultItem: {
      kind: "quote_card",
      title: "Editing removes everything that slows the story.",
      subtitle: "Key Takeaway",
      position: "center",
    },
  },
  {
    kind: "numbered_steps",
    name: "Steps List",
    tagline: "Sequential 01 / 02 / 03 reveal",
    icon: "≡",
    defaultItem: {
      kind: "numbered_steps",
      title: "3-Step Framework",
      items: [
        { label: "Hook in 2 seconds" },
        { label: "Cut dead air tight" },
        { label: "End with one CTA" },
      ],
      position: "top",
    },
  },
  {
    kind: "lower_third",
    name: "Lower Third",
    tagline: "Speaker / guest broadcast bar",
    icon: "▁",
    defaultItem: {
      kind: "lower_third",
      title: "Speaker Name",
      subtitle: "Founder · Host",
      position: "bottom",
    },
  },
  {
    kind: "chapter_slate",
    name: "Chapter Slate",
    tagline: "Long-form topic divider",
    icon: "§",
    defaultItem: {
      kind: "chapter_slate",
      title: "The Growth Playbook",
      subtitle: "Part 02 · Distribution",
      position: "center",
    },
  },
  {
    kind: "split_compare",
    name: "Split Compare",
    tagline: "Before vs After contrast card",
    icon: "⇄",
    defaultItem: {
      kind: "split_compare",
      title: "Old vs New Pace",
      items: [
        { label: "Before", value: "42% watch" },
        { label: "After", value: "78% watch" },
      ],
      position: "top",
    },
  },
  {
    kind: "callout_pill",
    name: "Callout Pill",
    tagline: "Compact pulsing context tag",
    icon: "●",
    defaultItem: {
      kind: "callout_pill",
      title: "Pro Tip",
      subtitle: "Keep pauses under 0.4s",
      position: "top",
    },
  },
];

export function getMotionCatalogEntry(kind: MotionGraphicKind): MotionCatalogEntry {
  return MOTION_GRAPHIC_CATALOG.find((e) => e.kind === kind) ?? MOTION_GRAPHIC_CATALOG[0];
}

export interface MotionRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawCardShell(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  theme: MotionThemePalette
): void {
  const shadowOff = Math.max(2, Math.round(Math.min(w, h) * 0.025));
  ctx.fillStyle = theme.shadow;
  roundRect(ctx, x + shadowOff, y + shadowOff, w, h, radius);
  ctx.fill();

  ctx.fillStyle = theme.bg;
  roundRect(ctx, x, y, w, h, radius);
  ctx.fill();

  ctx.lineWidth = Math.max(1.5, Math.min(3, w * 0.008));
  ctx.strokeStyle = theme.border;
  roundRect(ctx, x, y, w, h, radius);
  ctx.stroke();
}

function truncateToWidth(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let s = text.trim();
  while (s.length > 3 && ctx.measureText(`${s}…`).width > maxW) {
    s = s.slice(0, -1).trimEnd();
  }
  return `${s}…`;
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && ctx.measureText(next).width > maxW) {
      lines.push(cur);
      cur = w;
      if (lines.length === maxLines - 1) break;
    } else {
      cur = next;
    }
  }
  if (lines.length < maxLines) {
    const consumed = lines.join(" ").split(/\s+/).filter(Boolean).length;
    const tail = words.slice(consumed).join(" ");
    if (tail) lines.push(truncateToWidth(ctx, tail, maxW));
  }
  return lines;
}

/**
 * Single source-of-truth placement box for any motion graphic in 9:16 or 16:9.
 * Used identically by BOTH the Canvas renderer AND StudioPlayer pointer hit-testing.
 */
export function getMotionGraphicBounds(
  item: MotionGraphicItem,
  outW: number,
  outH: number
): MotionRect {
  const isVertical = outH > outW;
  const base = Math.min(outW, outH);

  let w: number;
  let h: number;

  switch (item.kind) {
    case "dot_grid":
      w = Math.round(isVertical ? outW * 0.72 : outW * 0.34);
      h = Math.round(w * 0.78);
      break;
    case "stat_counter":
      w = Math.round(isVertical ? outW * 0.7 : outW * 0.33);
      h = Math.round(w * 0.56);
      break;
    case "quote_card":
      w = Math.round(isVertical ? outW * 0.8 : outW * 0.46);
      h = Math.round(w * 0.48);
      break;
    case "numbered_steps": {
      const count = Math.max(2, Math.min(4, item.items?.length ?? 3));
      w = Math.round(isVertical ? outW * 0.78 : outW * 0.38);
      h = Math.round(base * (0.14 + count * 0.088));
      break;
    }
    case "lower_third":
      w = Math.round(isVertical ? outW * 0.72 : outW * 0.38);
      h = Math.round(Math.max(46, base * 0.125));
      break;
    case "chapter_slate":
      w = Math.round(isVertical ? outW * 0.82 : outW * 0.5);
      h = Math.round(Math.max(66, base * 0.24));
      break;
    case "split_compare":
      w = Math.round(isVertical ? outW * 0.8 : outW * 0.44);
      h = Math.round(w * 0.48);
      break;
    case "callout_pill":
    default:
      w = Math.round(isVertical ? outW * 0.68 : outW * 0.34);
      h = Math.round(Math.max(38, base * 0.105));
      break;
  }

  // Clamp comfortably inside canvas bounds
  w = Math.min(Math.round(outW * 0.9), Math.max(80, w));
  h = Math.min(Math.round(outH * 0.68), Math.max(34, h));

  // Optional drag override (normalized center coordinates)
  if (typeof item.x === "number" && typeof item.y === "number") {
    const cx = Math.max(0.12, Math.min(0.88, item.x)) * outW;
    const cy = Math.max(0.12, Math.min(0.88, item.y)) * outH;
    const x = Math.max(8, Math.min(outW - w - 8, Math.round(cx - w / 2)));
    const y = Math.max(8, Math.min(outH - h - 8, Math.round(cy - h / 2)));
    return { x, y, w, h };
  }

  // Default smart safe-zone positions
  if (item.kind === "lower_third") {
    const x = Math.round(outW * 0.05);
    const y = Math.round(isVertical ? outH * 0.62 - h / 2 : outH * 0.72 - h / 2);
    return { x, y, w, h };
  }

  const pos = item.position ?? (item.kind === "quote_card" || item.kind === "chapter_slate" ? "center" : "top");
  const x = Math.round((outW - w) / 2);
  let y: number;
  if (pos === "center") {
    y = Math.round((outH - h) / 2 - outH * 0.04);
  } else if (pos === "bottom") {
    y = Math.round(outH * 0.64 - h / 2);
  } else {
    y = Math.round(isVertical ? outH * 0.12 : outH * 0.09);
  }
  y = Math.max(8, Math.min(outH - h - 8, y));
  return { x, y, w, h };
}

function drawMotionItem(
  ctx: CanvasRenderingContext2D,
  item: MotionGraphicItem,
  rect: MotionRect,
  elapsed: number,
  remaining: number,
  selected: boolean
): void {
  const theme = MOTION_THEMES[item.theme] ?? MOTION_THEMES.paper_ink;
  const enter = springIn(elapsed, 0.36);
  const exit = fadeOutTail(remaining, 0.22);
  const alpha = clamp01(enter) * exit;
  if (alpha <= 0.01) return;

  const scale = (0.9 + 0.1 * enter) * (0.95 + 0.05 * exit);
  const { x, y, w, h } = rect;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const pad = Math.max(8, Math.round(Math.min(w, h) * 0.11));
  const radius = Math.max(6, Math.round(Math.min(w, h) * 0.08));
  const titleFont = '"Bricolage Grotesque", "Inter", system-ui, sans-serif';
  const bodyFont = '"Inter", "Noto Sans Devanagari", system-ui, sans-serif';
  const monoFont = '"JetBrains Mono", ui-monospace, monospace';

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.translate(-cx, -cy);

  switch (item.kind) {
    case "dot_grid": {
      drawCardShell(ctx, x, y, w, h, radius, theme);
      const pct = Math.max(1, Math.min(100, Math.round(item.value ?? 64)));
      const headSize = Math.max(10, Math.round(w * 0.072));
      ctx.font = `800 ${headSize}px ${titleFont}`;
      ctx.fillStyle = theme.text;
      ctx.textBaseline = "top";
      ctx.textAlign = "left";
      ctx.fillText(truncateToWidth(ctx, item.title, w - pad * 2.8), x + pad, y + pad * 0.78);

      ctx.font = `700 ${Math.round(headSize * 1.1)}px ${monoFont}`;
      ctx.fillStyle = theme.accent;
      ctx.textAlign = "right";
      const valText = formatAnimatedStat(0, pct, easeOutExpo(elapsed / 0.9), item.unit ?? "%");
      ctx.fillText(valText, x + w - pad, y + pad * 0.72);

      // 10 x 10 = 100 dot matrix
      const gridTop = y + pad * 0.9 + headSize * 1.45;
      const subH = item.subtitle ? headSize * 1.55 : 0;
      const gridH = Math.max(20, y + h - pad * 0.85 - subH - gridTop);
      const gridW = w - pad * 2;
      const cell = Math.min(gridW / 10, gridH / 10);
      const gx = x + (w - cell * 10) / 2;
      const gy = gridTop + (gridH - cell * 10) / 2;
      const dotR = Math.max(1.5, cell * 0.34);

      for (let i = 0; i < 100; i++) {
        const col = i % 10;
        const row = Math.floor(i / 10);
        const dx = gx + (col + 0.5) * cell;
        const dy = gy + (row + 0.5) * cell;
        const active = i < pct;
        const p = active ? staggerProgress(elapsed, Math.floor(i / 2), 0.016, 0.22) : 1;
        ctx.fillStyle = active ? theme.accent : theme.dotOff;
        ctx.beginPath();
        ctx.arc(dx, dy, Math.max(0.5, dotR * Math.max(0.25, p)), 0, Math.PI * 2);
        ctx.fill();
      }

      if (item.subtitle) {
        ctx.font = `500 ${Math.max(8, Math.round(headSize * 0.68))}px ${bodyFont}`;
        ctx.fillStyle = theme.muted;
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        ctx.fillText(truncateToWidth(ctx, item.subtitle, w - pad * 2), cx, y + h - pad * 0.6);
      }
      break;
    }

    case "stat_counter": {
      drawCardShell(ctx, x, y, w, h, radius, theme);
      const target = typeof item.value === "number" ? item.value : 100;
      const from = typeof item.fromValue === "number" ? item.fromValue : 0;
      const p = clamp01(elapsed / 0.85);
      const labelFs = Math.max(9, Math.round(h * 0.11));
      const statFs = Math.max(16, Math.round(h * 0.36));

      ctx.font = `700 ${labelFs}px ${monoFont}`;
      ctx.fillStyle = theme.muted;
      ctx.textBaseline = "top";
      ctx.textAlign = "left";
      ctx.fillText(truncateToWidth(ctx, item.title.toUpperCase(), w - pad * 2), x + pad, y + pad * 0.78);

      ctx.font = `800 ${statFs}px ${titleFont}`;
      ctx.fillStyle = theme.accent;
      ctx.textBaseline = "middle";
      ctx.fillText(formatAnimatedStat(from, target, p, item.unit ?? ""), x + pad, y + h * 0.5);

      if (item.subtitle) {
        ctx.font = `500 ${Math.max(8, Math.round(h * 0.095))}px ${bodyFont}`;
        ctx.fillStyle = theme.text;
        ctx.textBaseline = "bottom";
        ctx.fillText(truncateToWidth(ctx, item.subtitle, w - pad * 2), x + pad, y + h - pad * 0.95);
      }

      // Animated accent progress bar
      const barH = Math.max(3, Math.round(h * 0.04));
      const barY = y + h - pad * 0.48 - barH;
      const barW = w - pad * 2;
      ctx.fillStyle = theme.dotOff;
      roundRect(ctx, x + pad, barY, barW, barH, barH / 2);
      ctx.fill();
      ctx.fillStyle = theme.accent;
      roundRect(ctx, x + pad, barY, Math.max(barH, barW * easeOutExpo(p)), barH, barH / 2);
      ctx.fill();
      break;
    }

    case "quote_card": {
      drawCardShell(ctx, x, y, w, h, radius, theme);
      const wipe = easeOutCubic(elapsed / 0.4);
      const barW = Math.max(3, Math.round(w * 0.015));
      ctx.fillStyle = theme.accent;
      roundRect(ctx, x + pad * 0.85, y + pad * 0.85, barW, (h - pad * 1.7) * wipe, barW / 2);
      ctx.fill();

      const textX = x + pad * 1.25 + barW;
      const maxTW = x + w - pad - textX;
      const qFs = Math.max(11, Math.round(Math.min(w * 0.064, h * 0.165)));
      ctx.font = `800 ${Math.round(qFs * 2.1)}px Georgia, serif`;
      ctx.fillStyle = theme.accent;
      ctx.textBaseline = "top";
      ctx.textAlign = "left";
      ctx.fillText("“", textX - qFs * 0.1, y + pad * 0.42);

      ctx.font = `700 ${qFs}px ${titleFont}`;
      ctx.fillStyle = theme.text;
      const lines = wrapText(ctx, item.title, maxTW, 3);
      const lh = qFs * 1.22;
      let ty = y + pad * 0.85 + qFs * 0.55;
      for (const ln of lines) {
        ctx.fillText(ln, textX, ty);
        ty += lh;
      }

      if (item.subtitle) {
        ctx.font = `700 ${Math.max(8, Math.round(qFs * 0.58))}px ${monoFont}`;
        ctx.fillStyle = theme.muted;
        ctx.textBaseline = "bottom";
        ctx.fillText(`— ${truncateToWidth(ctx, item.subtitle.toUpperCase(), maxTW)}`, textX, y + h - pad * 0.65);
      }
      break;
    }

    case "numbered_steps": {
      drawCardShell(ctx, x, y, w, h, radius, theme);
      const steps = (item.items && item.items.length > 0
        ? item.items
        : [{ label: "Hook in 2s" }, { label: "Cut dead air" }, { label: "Ship fast" }]
      ).slice(0, 4);
      const headFs = Math.max(10, Math.round(w * 0.066));
      ctx.font = `800 ${headFs}px ${titleFont}`;
      ctx.fillStyle = theme.text;
      ctx.textBaseline = "top";
      ctx.textAlign = "left";
      ctx.fillText(truncateToWidth(ctx, item.title, w - pad * 2), x + pad, y + pad * 0.72);

      const listTop = y + pad * 0.9 + headFs * 1.35;
      const rowH = (y + h - pad * 0.6 - listTop) / steps.length;
      const badgeSize = Math.max(14, Math.round(Math.min(rowH * 0.72, headFs * 1.45)));
      const itemFs = Math.max(9, Math.round(Math.min(headFs * 0.82, rowH * 0.48)));

      for (let i = 0; i < steps.length; i++) {
        const p = staggerProgress(elapsed, i, 0.09, 0.28);
        if (p <= 0.01) continue;
        const slideX = (1 - Math.min(1, p)) * 14;
        const ry = listTop + i * rowH + rowH / 2;

        ctx.save();
        ctx.globalAlpha = alpha * clamp01(p);
        ctx.fillStyle = theme.accent;
        roundRect(ctx, x + pad + slideX, ry - badgeSize / 2, badgeSize, badgeSize, Math.max(3, badgeSize * 0.25));
        ctx.fill();

        ctx.font = `700 ${Math.max(7, Math.round(badgeSize * 0.52))}px ${monoFont}`;
        ctx.fillStyle = "#171410";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(i + 1).padStart(2, "0"), x + pad + slideX + badgeSize / 2, ry + 0.5);

        ctx.font = `600 ${itemFs}px ${bodyFont}`;
        ctx.fillStyle = theme.text;
        ctx.textAlign = "left";
        const labelX = x + pad + slideX + badgeSize + 8;
        ctx.fillText(truncateToWidth(ctx, steps[i].label, x + w - pad - labelX), labelX, ry + 0.5);
        ctx.restore();
      }
      break;
    }

    case "lower_third": {
      drawCardShell(ctx, x, y, w, h, Math.max(5, Math.round(h * 0.14)), theme);
      const wipe = easeOutCubic(elapsed / 0.3);
      const stripeW = Math.max(4, Math.round(w * 0.02));
      ctx.fillStyle = theme.accent;
      roundRect(ctx, x, y + (h * (1 - wipe)) / 2, stripeW, h * wipe, 3);
      ctx.fill();

      const tx = x + stripeW + Math.max(8, Math.round(w * 0.045));
      const maxTW = x + w - tx - 10;
      const tFs = Math.max(10, Math.round(h * 0.34));
      ctx.font = `800 ${tFs}px ${titleFont}`;
      ctx.fillStyle = theme.text;
      ctx.textBaseline = item.subtitle ? "bottom" : "middle";
      ctx.textAlign = "left";
      ctx.fillText(truncateToWidth(ctx, item.title, maxTW), tx, item.subtitle ? cy + 1 : cy);

      if (item.subtitle) {
        ctx.font = `600 ${Math.max(8, Math.round(h * 0.22))}px ${monoFont}`;
        ctx.fillStyle = theme.muted;
        ctx.textBaseline = "top";
        ctx.fillText(truncateToWidth(ctx, item.subtitle, maxTW), tx, cy + 3);
      }
      break;
    }

    case "chapter_slate": {
      drawCardShell(ctx, x, y, w, h, radius, theme);
      const ruleW = (w - pad * 2.4) * easeOutExpo(elapsed / 0.45);
      const eyeFs = Math.max(7, Math.round(h * 0.1));
      const tFs = Math.max(11, Math.round(Math.min(w * 0.075, h * 0.28)));

      ctx.font = `700 ${eyeFs}px ${monoFont}`;
      ctx.fillStyle = theme.accent;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillText("CHAPTER", cx, y + pad * 0.72);

      ctx.font = `800 ${tFs}px ${titleFont}`;
      ctx.fillStyle = theme.text;
      ctx.textBaseline = "middle";
      ctx.fillText(truncateToWidth(ctx, item.title, w - pad * 2), cx, cy - h * 0.02);

      ctx.fillStyle = theme.accent;
      const ruleH = Math.max(2, Math.round(h * 0.032));
      ctx.fillRect(cx - ruleW / 2, cy + tFs * 0.62, ruleW, ruleH);

      if (item.subtitle) {
        ctx.font = `500 ${Math.max(8, Math.round(h * 0.12))}px ${bodyFont}`;
        ctx.fillStyle = theme.muted;
        ctx.textBaseline = "bottom";
        ctx.fillText(truncateToWidth(ctx, item.subtitle, w - pad * 2), cx, y + h - pad * 0.55);
      }
      break;
    }

    case "split_compare": {
      drawCardShell(ctx, x, y, w, h, radius, theme);
      const left = item.items?.[0] ?? { label: "Before", value: "Low" };
      const right = item.items?.[1] ?? { label: "After", value: "High" };
      const headFs = Math.max(9, Math.round(w * 0.056));
      ctx.font = `800 ${headFs}px ${titleFont}`;
      ctx.fillStyle = theme.text;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillText(truncateToWidth(ctx, item.title, w - pad * 2), cx, y + pad * 0.65);

      const boxTop = y + pad * 0.8 + headFs * 1.35;
      const boxH = Math.max(24, y + h - pad * 0.7 - boxTop);
      const gap = Math.max(6, Math.round(w * 0.035));
      const colW = (w - pad * 2 - gap) / 2;
      const p = easeOutExpo(elapsed / 0.5);

      // Left (muted)
      ctx.fillStyle = theme.surface;
      roundRect(ctx, x + pad, boxTop, colW, boxH, Math.max(4, radius * 0.65));
      ctx.fill();
      ctx.strokeStyle = theme.dotOff;
      ctx.lineWidth = 1;
      roundRect(ctx, x + pad, boxTop, colW, boxH, Math.max(4, radius * 0.65));
      ctx.stroke();

      // Right (accent highlight)
      ctx.fillStyle = theme.accent;
      roundRect(ctx, x + pad + colW + gap, boxTop, colW, boxH, Math.max(4, radius * 0.65));
      ctx.fill();

      const lblFs = Math.max(7, Math.round(boxH * 0.22));
      const valFs = Math.max(9, Math.round(boxH * 0.34));
      const lcx = x + pad + colW / 2;
      const rcx = x + pad + colW + gap + colW / 2;

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `700 ${lblFs}px ${monoFont}`;
      ctx.fillStyle = theme.muted;
      ctx.fillText(truncateToWidth(ctx, left.label.toUpperCase(), colW - 8), lcx, boxTop + boxH * 0.33);
      ctx.fillStyle = "#171410";
      ctx.fillText(truncateToWidth(ctx, right.label.toUpperCase(), colW - 8), rcx, boxTop + boxH * 0.33);

      ctx.font = `800 ${valFs}px ${titleFont}`;
      ctx.fillStyle = theme.text;
      if (left.value) ctx.fillText(truncateToWidth(ctx, left.value, colW - 8), lcx, boxTop + boxH * 0.66);
      ctx.fillStyle = "#171410";
      if (right.value) ctx.fillText(truncateToWidth(ctx, right.value, colW - 8), rcx, boxTop + boxH * 0.66);

      // Subtle animated underline on winning right side
      ctx.fillStyle = "rgba(23,20,16,0.35)";
      ctx.fillRect(rcx - (colW * 0.35 * p), boxTop + boxH - 6, colW * 0.7 * p, 2.5);
      break;
    }

    case "callout_pill":
    default: {
      drawCardShell(ctx, x, y, w, h, h / 2, theme);
      const pulse = 0.78 + 0.22 * Math.sin(elapsed * 6.5);
      const dotR = Math.max(3, Math.round(h * 0.13));
      const dotX = x + Math.max(12, Math.round(h * 0.42));
      ctx.fillStyle = theme.accent;
      ctx.beginPath();
      ctx.arc(dotX, cy, dotR * pulse, 0, Math.PI * 2);
      ctx.fill();

      const tx = dotX + dotR + Math.max(7, Math.round(h * 0.22));
      const maxTW = x + w - tx - 12;
      const tFs = Math.max(9, Math.round(h * 0.34));
      ctx.font = `800 ${tFs}px ${titleFont}`;
      ctx.fillStyle = theme.text;
      ctx.textBaseline = item.subtitle ? "bottom" : "middle";
      ctx.textAlign = "left";
      ctx.fillText(truncateToWidth(ctx, item.title, maxTW), tx, item.subtitle ? cy + 1 : cy + 0.5);

      if (item.subtitle) {
        ctx.font = `500 ${Math.max(7, Math.round(h * 0.24))}px ${bodyFont}`;
        ctx.fillStyle = theme.muted;
        ctx.textBaseline = "top";
        ctx.fillText(truncateToWidth(ctx, item.subtitle, maxTW), tx, cy + 2);
      }
      break;
    }
  }

  // Preview-only dashed selection frame (never drawn during MP4 export!)
  if (selected) {
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#ff5a1f";
    roundRect(ctx, x - 3, y - 3, w + 6, h + 6, radius + 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.restore();
}

/** Backwards-compatible alias for getMotionGraphicBounds. */
export const getMotionGraphicRect = getMotionGraphicBounds;

/**
 * Single shared Canvas entry point for BOTH live preview (StudioPlayer + gallery)
 * and WebCodecs MP4 export. Pass `selectedId` ONLY in interactive preview.
 */
export function renderMotionGraphicsOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  currentTime: number,
  motionGraphics: MotionGraphicItem[] | undefined,
  selectedId?: string | null
): void {
  if (!motionGraphics || motionGraphics.length === 0) return;
  for (let i = 0; i < motionGraphics.length; i++) {
    const item = motionGraphics[i];
    if (currentTime < item.start || currentTime > item.end) continue;
    const rect = getMotionGraphicBounds(item, width, height);
    drawMotionItem(
      ctx,
      item,
      rect,
      currentTime - item.start,
      item.end - currentTime,
      Boolean(selectedId && item.id === selectedId)
    );
  }
}
