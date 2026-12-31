/* Agency-Grade Editorial Motion Graphics Engine (V2.2 Fix Sprint B).
   - 4 non-orange pro video palettes (editorial_cream, studio_white, midnight_slate, cinema_noir)
   - Legacy theme IDs mapped cleanly via resolveMotionPalette()
   - Optional custom accent override across preview, gallery, and WebCodecs MP4 export
   - Real animated line_chart, bar_chart, timeline_step, before_after, stat_counter, dot_matrix, quote_card */

import type {
  CameraAngle,
  FaceProfile,
  MotionChartPoint,
  MotionDisplayMode,
  MotionGraphicItem,
  MotionGraphicKind,
  MotionThemeId,
} from "./types";
import {
  clamp01,
  easeOutBack,
  easeOutCubic,
  easeOutExpo,
  fadeOutTail,
  formatAnimatedStat,
  staggerProgress,
} from "./motionMath";
import {
  drawAmbientBackdrop,
  formatAnimatedCounter,
  getImpactShake,
  spring,
  stagger,
} from "./motionPhysics";

import { isSignatureMotionKind, renderSignatureTemplate } from "./signatureMotion";

export interface MotionThemePalette {
  id: MotionThemeId;
  name: string;
  isLight: boolean;
  bg: string;
  bgEnd: string;
  surface: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  accentSecondary: string;
  accentText: string;
  danger: string;
  positive: string;
  grid: string;
  shadow: string;
  dotOff: string;
}

export const EDITORIAL_THEME_IDS: MotionThemeId[] = [
  "editorial_cream",
  "studio_white",
  "midnight_slate",
  "cinema_noir",
];

export const MOTION_ACCENT_SWATCHES: Array<{ hex: string; label: string }> = [
  { hex: "", label: "Auto" },
  { hex: "#F4E84A", label: "Highlighter Yellow" },
  { hex: "#2563EB", label: "Royal Blue" },
  { hex: "#10B981", label: "Emerald" },
  { hex: "#E11D48", label: "Crimson" },
  { hex: "#8B5CF6", label: "Violet" },
  { hex: "#F59E0B", label: "Gold" },
];

const EDITORIAL_CREAM: MotionThemePalette = {
  id: "editorial_cream",
  name: "Editorial Cream",
  isLight: true,
  bg: "#F6F4EF",
  bgEnd: "#ECE8DF",
  surface: "#FFFFFF",
  border: "#E2DDD3",
  text: "#111111",
  muted: "#5C5850",
  accent: "#F4E84A",
  accentSecondary: "#D9F99D",
  accentText: "#111111",
  danger: "#E11D48",
  positive: "#059669",
  grid: "rgba(17, 17, 17, 0.045)",
  shadow: "rgba(17, 17, 17, 0.14)",
  dotOff: "#DED9CE",
};

const STUDIO_WHITE: MotionThemePalette = {
  id: "studio_white",
  name: "Studio White",
  isLight: true,
  bg: "#FFFFFF",
  bgEnd: "#F4F5F7",
  surface: "#F8FAFC",
  border: "#E2E8F0",
  text: "#0F172A",
  muted: "#64748B",
  accent: "#2563EB",
  accentSecondary: "#DBEAFE",
  accentText: "#FFFFFF",
  danger: "#E11D48",
  positive: "#10B981",
  grid: "rgba(15, 23, 42, 0.05)",
  shadow: "rgba(15, 23, 42, 0.12)",
  dotOff: "#E2E8F0",
};

const MIDNIGHT_SLATE: MotionThemePalette = {
  id: "midnight_slate",
  name: "Midnight Slate",
  isLight: false,
  bg: "#0B1120",
  bgEnd: "#111827",
  surface: "rgba(255, 255, 255, 0.05)",
  border: "rgba(255, 255, 255, 0.10)",
  text: "#F8FAFC",
  muted: "#94A3B8",
  accent: "#38BDF8",
  accentSecondary: "#2DD4BF",
  accentText: "#0B1120",
  danger: "#F43F5E",
  positive: "#2DD4BF",
  grid: "rgba(248, 250, 252, 0.045)",
  shadow: "rgba(0, 0, 0, 0.45)",
  dotOff: "rgba(248, 250, 252, 0.14)",
};

const CINEMA_NOIR: MotionThemePalette = {
  id: "cinema_noir",
  name: "Cinema Noir",
  isLight: false,
  bg: "#09090B",
  bgEnd: "#141418",
  surface: "rgba(255, 255, 255, 0.04)",
  border: "rgba(250, 250, 250, 0.11)",
  text: "#FAFAFA",
  muted: "#A1A1AA",
  accent: "#F59E0B",
  accentSecondary: "#FDE68A",
  accentText: "#09090B",
  danger: "#F43F5E",
  positive: "#10B981",
  grid: "rgba(250, 250, 250, 0.035)",
  shadow: "rgba(0, 0, 0, 0.55)",
  dotOff: "rgba(250, 250, 250, 0.13)",
};

export const MOTION_THEMES: Record<MotionThemeId, MotionThemePalette> = {
  editorial_cream: EDITORIAL_CREAM,
  studio_white: STUDIO_WHITE,
  midnight_slate: MIDNIGHT_SLATE,
  cinema_noir: CINEMA_NOIR,
  // Legacy ID mappings -> clean editorial palettes
  paper_ink: EDITORIAL_CREAM,
  minimal_slate: STUDIO_WHITE,
  broadcast_white: STUDIO_WHITE,
  studio_gold: CINEMA_NOIR,
  vibrant_creator: CINEMA_NOIR,
  neon_editorial: MIDNIGHT_SLATE,
  dark_glass: MIDNIGHT_SLATE,
};

function isLightHex(hex: string): boolean {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 155;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return `rgba(37, 99, 235, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function resolveMotionPalette(
  theme: MotionThemeId | undefined,
  customAccent?: string
): MotionThemePalette {
  const base = MOTION_THEMES[theme ?? "editorial_cream"] ?? EDITORIAL_CREAM;
  const clean = (customAccent ?? "").trim();
  if (!clean || !/^#[0-9a-fA-F]{6}$/.test(clean)) return base;
  return {
    ...base,
    accent: clean,
    accentSecondary: hexToRgba(clean, 0.24),
    accentText: isLightHex(clean) ? "#111111" : "#FFFFFF",
  };
}

export function resolveMotionDisplayMode(item: MotionGraphicItem): MotionDisplayMode {
  if (isSignatureMotionKind(item.kind)) return "no_bg_overlay";
  if (item.displayMode) return item.displayMode;
  if (item.kind === "behind_wave") return "behind_speaker";
  if (item.kind === "lower_third" || item.kind === "speaker_intro") return "spotlight";
  if (
    item.kind === "callout_pill" ||
    item.kind === "side_element" ||
    item.kind === "notification_pop" ||
    item.kind === "viewfinder_shot" ||
    item.kind === "color_reveal" ||
    item.kind === "stamp_verdict" ||
    item.kind === "orbit_cards"
  ) {
    return "no_bg_overlay";
  }
  return "full_screen";
}

export function getMotionFramingBadge(item: MotionGraphicItem): "NO-BG" | "FULL" | "SPLIT" | "DEPTH" | "SPOT" {
  const mode = resolveMotionDisplayMode(item);
  if (mode === "no_bg_overlay" || mode === "overlay") return "NO-BG";
  if (mode === "split_screen") return "SPLIT";
  if (mode === "behind_speaker" || mode === "behind") return "DEPTH";
  if (mode === "spotlight") return "SPOT";
  return "FULL";
}

export function hasActiveBehindWaveMotion(
  motionGraphics: MotionGraphicItem[] | undefined,
  currentTime: number
): boolean {
  if (!motionGraphics) return false;
  return motionGraphics.some((m) => {
    if (currentTime < m.start || currentTime > m.end) return false;
    const mode = resolveMotionDisplayMode(m);
    return mode === "behind" || mode === "behind_speaker";
  });
}

/** Return active damped impact shake offset from stamp_verdict slams or script slashes. */
export function getActiveStampShake(
  motionGraphics: MotionGraphicItem[] | undefined,
  currentTime: number
): { x: number; y: number; rot: number } {
  if (!motionGraphics || motionGraphics.length === 0) return { x: 0, y: 0, rot: 0 };
  let x = 0;
  let y = 0;
  let rot = 0;
  for (let i = 0; i < motionGraphics.length; i++) {
    const m = motionGraphics[i];
    if (m.kind === "stamp_verdict") {
      const s = getImpactShake(currentTime, m.start + 0.08, 1.0);
      x += s.x;
      y += s.y;
      rot += s.rot;
    } else if (m.kind === "script_rewrite" || m.kind === "before_after") {
      const s = getImpactShake(currentTime, m.start + 0.32, 0.55);
      x += s.x;
      y += s.y;
      rot += s.rot;
    }
  }
  return {
    x: Number.isFinite(x) ? x : 0,
    y: Number.isFinite(y) ? y : 0,
    rot: Number.isFinite(rot) ? rot : 0,
  };
}

export function hasActiveSpotlightMotion(
  motionGraphics: MotionGraphicItem[] | undefined,
  currentTime: number
): boolean {
  if (!motionGraphics) return false;
  return motionGraphics.some(
    (m) =>
      currentTime >= m.start &&
      currentTime <= m.end &&
      resolveMotionDisplayMode(m) === "spotlight"
  );
}

export interface MotionCatalogEntry {
  kind: MotionGraphicKind;
  name: string;
  tagline: string;
  icon: string;
  tier?: "signature" | "legacy";
  defaultItem: Omit<MotionGraphicItem, "id" | "start" | "end" | "theme">;
}

export const MOTION_GRAPHIC_CATALOG: MotionCatalogEntry[] = [
  {
    kind: "editorial_lower_third",
    name: "Editorial Lower-Third",
    tagline: "Frosted glass guest intro",
    icon: "◧",
    tier: "signature",
    defaultItem: {
      kind: "editorial_lower_third",
      title: "Alex Morgan",
      subtitle: "Founder · Studio Labs",
      icon: "briefcase",
      displayMode: "no_bg_overlay",
    },
  },
  {
    kind: "kinetic_stat_hero",
    name: "Kinetic Stat Hero",
    tagline: "Count-up + vector badge",
    icon: "↗",
    tier: "signature",
    defaultItem: {
      kind: "kinetic_stat_hero",
      title: "Years in Tech",
      fromValue: 0,
      value: 15,
      unit: "+",
      icon: "trending",
      displayMode: "no_bg_overlay",
    },
  },
  {
    kind: "journey_timeline",
    name: "Journey Timeline",
    tagline: "3-node glowing progression",
    icon: "⋯",
    tier: "signature",
    defaultItem: {
      kind: "journey_timeline",
      title: "Career Journey",
      steps: ["Developer", "Architect", "Founder"],
      icon: "rocket",
      displayMode: "no_bg_overlay",
    },
  },
  {
    kind: "insight_quote_card",
    name: "Insight Quote Card",
    tagline: "Glass card + word reveal",
    icon: "❝",
    tier: "signature",
    defaultItem: {
      kind: "insight_quote_card",
      title: "Clear positioning beats loud marketing",
      icon: "lightbulb",
      displayMode: "no_bg_overlay",
    },
  },
  {
    kind: "framework_checklist",
    name: "Framework Checklist",
    tagline: "3 rows + draw-on checks",
    icon: "☑",
    tier: "signature",
    defaultItem: {
      kind: "framework_checklist",
      title: "3-Step Framework",
      items: [
        { label: "Validate user pain first" },
        { label: "Ship one tight workflow" },
        { label: "Measure weekly retention" },
      ],
      icon: "check",
      displayMode: "no_bg_overlay",
    },
  },
  {
    kind: "stat_counter",
    name: "Stat Hero",
    tagline: "Bold metric + marker sweep",
    icon: "#",
    defaultItem: {
      kind: "stat_counter",
      title: "Years of Experience",
      subtitle: "Built across 3 startups",
      fromValue: 0,
      value: 15,
      unit: "Years",
      displayMode: "cutaway",
    },
  },
  {
    kind: "before_after",
    name: "Before / After",
    tagline: "Strikethrough + highlighter",
    icon: "⇄",
    defaultItem: {
      kind: "before_after",
      title: "The Shift",
      beforeText: "Manual Editing",
      afterText: "Automated Workflow",
      displayMode: "cutaway",
    },
  },
  {
    kind: "timeline_step",
    name: "Milestone Path",
    tagline: "Career or process journey",
    icon: "→",
    defaultItem: {
      kind: "timeline_step",
      title: "Career Journey",
      steps: ["Developer", "Tech Architect", "Founder"],
      displayMode: "cutaway",
    },
  },
  {
    kind: "line_chart",
    name: "Growth Curve",
    tagline: "Animated trend line graph",
    icon: "↗",
    defaultItem: {
      kind: "line_chart",
      title: "Audience Growth",
      subtitle: "Steady compounding reach",
      chartData: [
        { label: "Q1", value: 12 },
        { label: "Q2", value: 28 },
        { label: "Q3", value: 54 },
        { label: "Q4", value: 92, highlight: true },
      ],
      unit: "K",
      displayMode: "cutaway",
    },
  },
  {
    kind: "bar_chart",
    name: "Bar Chart",
    tagline: "Spring-rising comparison",
    icon: "▮",
    defaultItem: {
      kind: "bar_chart",
      title: "Watch Time Lift",
      chartData: [
        { label: "Raw", value: 38 },
        { label: "Trimmed", value: 64 },
        { label: "Edited", value: 89, highlight: true },
      ],
      unit: "%",
      displayMode: "cutaway",
    },
  },
  {
    kind: "dot_matrix",
    name: "Dot Matrix",
    tagline: "100-dot ratio reveal",
    icon: "▦",
    defaultItem: {
      kind: "dot_matrix",
      title: "Viewer Retention",
      subtitle: "Tighter intros hold attention",
      value: 74,
      unit: "%",
      displayMode: "cutaway",
    },
  },
  {
    kind: "quote_card",
    name: "Quote Stage",
    tagline: "Editorial pull-quote",
    icon: "“",
    defaultItem: {
      kind: "quote_card",
      title: "Clarity wins when you cut everything unnecessary.",
      subtitle: "Key Takeaway",
      displayMode: "cutaway",
    },
  },
  {
    kind: "speaker_intro",
    name: "Speaker Intro",
    tagline: "Cutout spotlight title",
    icon: "◧",
    defaultItem: {
      kind: "speaker_intro",
      title: "Guest Name",
      subtitle: "Founder · Host",
      displayMode: "spotlight",
      focusSide: "left",
    },
  },
  {
    kind: "chapter_slate",
    name: "Chapter Slate",
    tagline: "Long-form section divider",
    icon: "§",
    defaultItem: {
      kind: "chapter_slate",
      title: "The Growth Playbook",
      subtitle: "Part 02 · Distribution",
      displayMode: "cutaway",
    },
  },
  {
    kind: "side_element",
    name: "Side Slide-In",
    tagline: "Live slide-in metric card",
    icon: "◫",
    defaultItem: {
      kind: "side_element",
      title: "Growth Engine",
      subtitle: "MENTIONED",
      value: 3,
      unit: "x",
      side: "right",
      displayMode: "overlay",
    },
  },
  {
    kind: "behind_wave",
    name: "Behind Wave",
    tagline: "Animated speaker depth waves",
    icon: "〜",
    defaultItem: {
      kind: "behind_wave",
      title: "Kinetic Wave",
      displayMode: "behind",
    },
  },
  {
    kind: "callout_pill",
    name: "Callout Pill",
    tagline: "Compact floating context",
    icon: "●",
    defaultItem: {
      kind: "callout_pill",
      title: "Pro Tip",
      subtitle: "Keep pauses natural",
      position: "top",
      displayMode: "overlay",
    },
  },
  {
    kind: "news_highlight",
    name: "News Highlight",
    tagline: "Headline + highlighter sweep",
    icon: "▰",
    defaultItem: {
      kind: "news_highlight",
      title: "Short-form clarity beats long editing tricks every time",
      subtitle: "INDUSTRY BRIEF",
      displayMode: "cutaway",
    },
  },
  {
    kind: "notification_pop",
    name: "Notification Pop",
    tagline: "Top frosted alert banner",
    icon: "◔",
    defaultItem: {
      kind: "notification_pop",
      title: "Read this before posting",
      subtitle: "Cut dead air in the first 3 seconds",
      displayMode: "overlay",
    },
  },
  {
    kind: "social_card",
    name: "Social Post",
    tagline: "Verified post + ticking likes",
    icon: "✦",
    defaultItem: {
      kind: "social_card",
      title: "The best editors remove distractions instead of adding clutter.",
      subtitle: "Creator Note",
      value: 14200,
      unit: "",
      displayMode: "cutaway",
    },
  },
  {
    kind: "kinetic_counter",
    name: "Kinetic Counter",
    tagline: "Arc ring + animated stat",
    icon: "◎",
    defaultItem: {
      kind: "kinetic_counter",
      title: "Retention Lift",
      subtitle: "Average 30-second hold",
      value: 84,
      unit: "%",
      displayMode: "cutaway",
    },
  },
  {
    kind: "bento_grid",
    name: "Bento Grid",
    tagline: "Staggered 2×2 breakdown",
    icon: "⊞",
    defaultItem: {
      kind: "bento_grid",
      title: "Four Pillars",
      steps: ["Clear Hook", "Strong Pacing", "Visual Context", "Clean Ending"],
      displayMode: "cutaway",
    },
  },
  {
    kind: "odometer_roll",
    name: "Odometer Roll",
    tagline: "Spinning digits w/ motion smear",
    icon: "⇅",
    defaultItem: {
      kind: "odometer_roll",
      title: "Total Savings",
      subtitle: "Before vs ZeroCut",
      fromValue: 49494,
      value: 0,
      unit: "₹",
      displayMode: "full_screen",
    },
  },
  {
    kind: "script_rewrite",
    name: "Script Rewrite",
    tagline: "Cross out + live typewriter pill",
    icon: "✎",
    defaultItem: {
      kind: "script_rewrite",
      title: "The Rewrite",
      beforeText: "Hours of manual cutting",
      afterText: "One-click AI studio edit",
      displayMode: "full_screen",
    },
  },
  {
    kind: "viewfinder_shot",
    name: "Viewfinder Shot",
    tagline: "Cinema brackets + REC indicator",
    icon: "⌜⌝",
    defaultItem: {
      kind: "viewfinder_shot",
      title: "SHOT 04",
      subtitle: "REC · 24FPS",
      displayMode: "no_bg_overlay",
    },
  },
  {
    kind: "color_reveal",
    name: "Color Reveal",
    tagline: "B&W contrast to full color wipe",
    icon: "◐",
    defaultItem: {
      kind: "color_reveal",
      title: "Color Shift",
      subtitle: "BEFORE / AFTER",
      displayMode: "no_bg_overlay",
    },
  },
  {
    kind: "stamp_verdict",
    name: "Stamp Verdict",
    tagline: "Slamming rubber stamp + thud",
    icon: "◈",
    defaultItem: {
      kind: "stamp_verdict",
      title: "TRUE",
      subtitle: "VERDICT",
      displayMode: "no_bg_overlay",
    },
  },
  {
    kind: "orbit_cards",
    name: "Orbit Cards",
    tagline: "Mini cards popping on shoulders",
    icon: "◌",
    defaultItem: {
      kind: "orbit_cards",
      title: "Key Signals",
      steps: ["Fast Hook", "Clear Audio", "Sharp Cuts", "Clean B-Roll"],
      displayMode: "no_bg_overlay",
    },
  },
];

export function getMotionCatalogEntry(kind: MotionGraphicKind): MotionCatalogEntry {
  const alias: Partial<Record<MotionGraphicKind, MotionGraphicKind>> = {
    dot_grid: "dot_matrix",
    numbered_steps: "timeline_step",
    split_compare: "before_after",
    lower_third: "speaker_intro",
  };
  const target = alias[kind] ?? kind;
  return MOTION_GRAPHIC_CATALOG.find((e) => e.kind === target) ?? MOTION_GRAPHIC_CATALOG[0];
}

export interface MotionRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const TITLE_FONT = '"Bricolage Grotesque", "Inter", system-ui, sans-serif';
const BODY_FONT = '"Inter", "Noto Sans Devanagari", system-ui, sans-serif';
const MONO_FONT = '"JetBrains Mono", ui-monospace, monospace';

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

function truncateToWidth(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let s = text.trim();
  while (s.length > 3 && ctx.measureText(`${s}…`).width > maxW) {
    s = s.slice(0, -1).trimEnd();
  }
  return `${s}…`;
}

/** Auto-fit font size + wrap text cleanly so labels never clip off-canvas in 16:9 or 9:16. */
function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxW: number,
  startFs: number,
  minFs: number,
  fontSpec: (fs: number) => string
): number {
  let fs = startFs;
  while (fs > minFs) {
    ctx.font = fontSpec(fs);
    if (ctx.measureText(text).width <= maxW) return fs;
    fs = Math.max(minFs, Math.floor(fs * 0.92));
  }
  return minFs;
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
      if (lines.length === maxLines - 1) {
        const idx = words.indexOf(w);
        const tail = words.slice(idx).join(" ");
        lines.push(truncateToWidth(ctx, tail, maxW));
        return lines;
      }
    } else {
      cur = next;
    }
  }
  if (cur && lines.length < maxLines) {
    lines.push(truncateToWidth(ctx, cur, maxW));
  }
  return lines;
}

function formatAxisNum(n: number, unit = ""): string {
  const base = Math.abs(n) >= 1000 ? `${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}K` : String(Math.round(n));
  const u = unit.trim();
  if (!u) return base;
  if (u === "₹" || u === "$" || u === "€" || u === "£") return `${u}${base}`;
  if (/^[%°+]$/.test(u) || /^[kmbx]$/i.test(u)) return `${base}${u}`;
  return `${base} ${u}`;
}

/** Draw an editorial highlighter marker sweep behind text box. */
function drawHighlighterSweep(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  progress: number,
  color: string
): void {
  const p = easeOutExpo(progress);
  if (p <= 0.01) return;
  ctx.save();
  ctx.fillStyle = color;
  roundRect(ctx, x, y, w * p, h, Math.max(3, h * 0.14));
  ctx.fill();
  ctx.restore();
}

/**
 * Clean editorial backdrop for ALL full-screen cutaways:
 * smooth radial gradient + subtle 3%-5% dot-grid texture (zero harsh orange grid).
 */
function drawEditorialStage(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  theme: MotionThemePalette,
  tSec = 0
): void {
  drawAmbientBackdrop(ctx, w, h, tSec, theme);
}

function drawEyebrowPill(
  ctx: CanvasRenderingContext2D,
  label: string,
  cx: number,
  cy: number,
  minD: number,
  theme: MotionThemePalette
): void {
  const fs = Math.max(8, Math.round(minD * 0.028));
  ctx.save();
  ctx.font = `700 ${fs}px ${MONO_FONT}`;
  const text = label.toUpperCase();
  const tw = ctx.measureText(text).width;
  const px = fs * 1.1;
  const py = fs * 0.48;
  const bw = tw + px * 2;
  const bh = fs + py * 2;
  ctx.fillStyle = theme.surface;
  ctx.strokeStyle = theme.border;
  ctx.lineWidth = 1;
  roundRect(ctx, cx - bw / 2, cy - bh / 2, bw, bh, bh / 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = theme.muted;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, cx, cy + 0.5);
  ctx.restore();
}

function parseSteps(item: MotionGraphicItem): string[] {
  if (item.steps && item.steps.length > 0) return item.steps.slice(0, 5);
  if (item.items && item.items.length > 0) return item.items.map((i) => i.label).slice(0, 5);
  if (item.subtitle) {
    const parts = item.subtitle.split(/\s*(?:→|->|\||,)\s*/).map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 2) return parts.slice(0, 5);
  }
  return ["Start", "Build", "Scale"];
}

function parseChartData(item: MotionGraphicItem): MotionChartPoint[] {
  if (item.chartData && item.chartData.length >= 2) return item.chartData.slice(0, 7);
  if (item.items && item.items.length >= 2) {
    return item.items.slice(0, 6).map((it, idx, arr) => ({
      label: it.label,
      value: parseFloat((it.value ?? "").replace(/[^0-9.-]/g, "")) || (idx + 1) * 25,
      highlight: idx === arr.length - 1,
    }));
  }
  const peak = Math.max(10, item.value ?? 100);
  return [
    { label: "P1", value: Math.round(peak * 0.22) },
    { label: "P2", value: Math.round(peak * 0.44) },
    { label: "P3", value: Math.round(peak * 0.68) },
    { label: "Now", value: Math.round(peak), highlight: true },
  ];
}

function drawFullCutaway(
  ctx: CanvasRenderingContext2D,
  item: MotionGraphicItem,
  w: number,
  h: number,
  elapsed: number,
  remaining: number,
  theme: MotionThemePalette
): void {
  const exitP = fadeOutTail(remaining, 0.20);
  const fade = clamp01(elapsed / 0.15) * exitP;
  if (fade <= 0.01) return;

  const isVertical = h > w;
  const minD = Math.min(w, h);
  const safePad = Math.round(minD * 0.1);
  const enter = spring(elapsed, { stiffness: 250, damping: 18, mass: 1 });
  const cardScale = (0.94 + 0.06 * Math.min(1.06, enter)) * (0.96 + 0.04 * exitP);
  const floatY = Math.sin(elapsed * 2.1) * 3;
  const exitSlideY = (1 - exitP) * 14;

  ctx.save();
  ctx.globalAlpha = fade;
  drawEditorialStage(ctx, w, h, theme, elapsed);

  // Apply gentle spring scale + breathing parallax ONLY to foreground content
  ctx.translate(w / 2, h / 2 + floatY + exitSlideY);
  ctx.scale(cardScale, cardScale);
  ctx.translate(-w / 2, -h / 2);

  switch (item.kind) {
    case "stat_counter": {
      const target = item.value ?? 15;
      const from = item.fromValue ?? 0;
      const prog = easeOutExpo(elapsed / 0.9);
      const rawTarget = formatAnimatedStat(from, target, 1, item.unit ?? "");
      const statStr = from === 0 ? formatAnimatedCounter(rawTarget, prog) : formatAnimatedStat(from, target, prog, item.unit ?? "");

      drawEyebrowPill(ctx, "KEY STAT", w / 2, h * 0.24, minD, theme);

      const statFs = fitFontSize(
        ctx,
        formatAnimatedStat(from, target, 1, item.unit ?? ""),
        w - safePad * 2,
        Math.round(minD * (isVertical ? 0.2 : 0.24)),
        24,
        (fs) => `900 ${fs}px ${TITLE_FONT}`
      );
      ctx.font = `900 ${statFs}px ${TITLE_FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const statW = ctx.measureText(statStr).width;
      const statY = h * 0.47;

      // Subtle highlighter underline sweep under hero number
      const underH = Math.max(6, Math.round(statFs * 0.14));
      drawHighlighterSweep(
        ctx,
        w / 2 - statW / 2 - 6,
        statY + statFs * 0.28,
        statW + 12,
        underH,
        (elapsed - 0.18) / 0.48,
        theme.accent
      );

      ctx.fillStyle = theme.text;
      ctx.fillText(statStr, w / 2, statY);

      const titleFs = fitFontSize(
        ctx,
        item.title,
        w - safePad * 2,
        Math.round(minD * 0.068),
        14,
        (fs) => `800 ${fs}px ${TITLE_FONT}`
      );
      ctx.font = `800 ${titleFs}px ${TITLE_FONT}`;
      ctx.fillStyle = theme.text;
      ctx.fillText(truncateToWidth(ctx, item.title, w - safePad * 2), w / 2, h * 0.68);

      if (item.subtitle) {
        const subFs = Math.max(10, Math.round(titleFs * 0.56));
        ctx.font = `500 ${subFs}px ${BODY_FONT}`;
        ctx.fillStyle = theme.muted;
        ctx.fillText(truncateToWidth(ctx, item.subtitle, w - safePad * 2), w / 2, h * 0.77);
      }
      break;
    }

    case "before_after":
    case "split_compare": {
      const before =
        item.beforeText?.trim() ||
        item.items?.[0]?.value ||
        item.items?.[0]?.label ||
        "Old Way";
      const after =
        item.afterText?.trim() ||
        item.items?.[1]?.value ||
        item.items?.[1]?.label ||
        item.subtitle ||
        "New Way";

      drawEyebrowPill(ctx, item.title || "THE SHIFT", w / 2, h * 0.2, minD, theme);

      const maxPhraseW = w - safePad * 2.2;
      const beforeFs = fitFontSize(
        ctx,
        before,
        maxPhraseW,
        Math.round(minD * (isVertical ? 0.085 : 0.098)),
        15,
        (fs) => `700 ${fs}px ${TITLE_FONT}`
      );
      const afterFs = fitFontSize(
        ctx,
        after,
        maxPhraseW,
        Math.round(minD * (isVertical ? 0.095 : 0.115)),
        16,
        (fs) => `900 ${fs}px ${TITLE_FONT}`
      );

      // 1) Before phrase -> crimson strikethrough sweep (0.25s..0.65s) + dim to 45%
      const strikeP = easeOutCubic((elapsed - 0.25) / 0.4);
      const beforeAlpha = 1 - 0.55 * strikeP;
      const beforeY = h * 0.39;

      ctx.save();
      ctx.globalAlpha = fade * beforeAlpha;
      ctx.font = `700 ${beforeFs}px ${TITLE_FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = theme.text;
      const bStr = truncateToWidth(ctx, before, maxPhraseW);
      const bW = ctx.measureText(bStr).width;
      ctx.fillText(bStr, w / 2, beforeY);
      ctx.restore();

      if (strikeP > 0.01) {
        ctx.save();
        ctx.strokeStyle = theme.danger;
        ctx.lineWidth = Math.max(3, Math.round(beforeFs * 0.11));
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(w / 2 - bW / 2 - 8, beforeY + 2);
        ctx.lineTo(w / 2 - bW / 2 - 8 + (bW + 16) * strikeP, beforeY - 2);
        ctx.stroke();
        ctx.restore();
      }

      // Clean directional arrow
      const arrowP = easeOutCubic((elapsed - 0.52) / 0.24);
      if (arrowP > 0.01) {
        ctx.save();
        ctx.globalAlpha = fade * arrowP;
        ctx.strokeStyle = theme.muted;
        ctx.lineWidth = Math.max(2, Math.round(minD * 0.006));
        const ay = h * 0.52;
        const ah = Math.round(minD * 0.05);
        ctx.beginPath();
        ctx.moveTo(w / 2, ay - ah / 2);
        ctx.lineTo(w / 2, ay + ah / 2);
        ctx.moveTo(w / 2 - ah * 0.28, ay + ah * 0.2);
        ctx.lineTo(w / 2, ay + ah / 2);
        ctx.lineTo(w / 2 + ah * 0.28, ay + ah * 0.2);
        ctx.stroke();
        ctx.restore();
      }

      // 2) After phrase -> spring pop + yellow/accent highlighter marker sweep
      const afterP = clamp01((elapsed - 0.62) / 0.34);
      if (afterP > 0.01) {
        const pop = easeOutBack(afterP, 1.25);
        const sweepP = (elapsed - 0.72) / 0.42;
        const afterY = h * 0.69;

        ctx.save();
        ctx.translate(w / 2, afterY);
        ctx.scale(0.92 + 0.08 * pop, 0.92 + 0.08 * pop);
        ctx.font = `900 ${afterFs}px ${TITLE_FONT}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const aStr = truncateToWidth(ctx, after, maxPhraseW);
        const aW = ctx.measureText(aStr).width;
        const padX = Math.round(afterFs * 0.28);
        const padY = Math.round(afterFs * 0.16);
        drawHighlighterSweep(
          ctx,
          -aW / 2 - padX,
          -afterFs * 0.5 - padY * 0.5,
          aW + padX * 2,
          afterFs + padY,
          sweepP,
          theme.accent
        );
        ctx.fillStyle = sweepP > 0.3 ? theme.accentText : theme.text;
        ctx.fillText(aStr, 0, 1);
        ctx.restore();
      }
      break;
    }

    case "timeline_step":
    case "numbered_steps": {
      const steps = parseSteps(item);
      const count = steps.length;
      const tFs = fitFontSize(
        ctx,
        item.title,
        w - safePad * 2,
        Math.round(minD * 0.074),
        14,
        (fs) => `900 ${fs}px ${TITLE_FONT}`
      );
      ctx.font = `900 ${tFs}px ${TITLE_FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = theme.text;
      ctx.fillText(truncateToWidth(ctx, item.title, w - safePad * 2), w / 2, h * (isVertical ? 0.15 : 0.21));

      const lineP = easeOutExpo(elapsed / Math.max(0.5, 0.28 * count));
      if (!isVertical) {
        // Horizontal career / milestone path (16:9)
        const startX = safePad + w * 0.08;
        const endX = w - safePad - w * 0.08;
        const y = h * 0.54;
        const span = Math.max(1, endX - startX);

        // Background track
        ctx.strokeStyle = theme.dotOff;
        ctx.lineWidth = Math.max(3, Math.round(minD * 0.008));
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(startX, y);
        ctx.lineTo(endX, y);
        ctx.stroke();

        // Animated progress line
        ctx.strokeStyle = theme.accent;
        ctx.beginPath();
        ctx.moveTo(startX, y);
        ctx.lineTo(startX + span * lineP, y);
        ctx.stroke();

        steps.forEach((step, idx) => {
          const isLast = idx === count - 1;
          const x = count === 1 ? w / 2 : startX + (span * idx) / (count - 1);
          const p = staggerProgress(elapsed, idx, 0.22, 0.34);
          const r = Math.max(12, Math.round(minD * (isLast ? 0.068 : 0.05))) * clamp01(p);

          if (isLast && p > 0.2) {
            ctx.save();
            ctx.fillStyle = hexToRgba(theme.accent.startsWith("#") ? theme.accent : "#38BDF8", 0.24);
            ctx.beginPath();
            ctx.arc(x, y, r * 1.55, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          ctx.fillStyle = isLast ? theme.accent : theme.surface;
          ctx.strokeStyle = isLast ? theme.accent : theme.text;
          ctx.lineWidth = Math.max(2, Math.round(minD * 0.006));
          ctx.beginPath();
          ctx.arc(x, y, Math.max(1, r), 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          if (p > 0.3) {
            ctx.font = `800 ${Math.max(9, Math.round(r * 0.65))}px ${MONO_FONT}`;
            ctx.fillStyle = isLast ? theme.accentText : theme.text;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(`0${idx + 1}`, x, y + 0.5);

            const lFs = Math.max(10, Math.round(minD * (isLast ? 0.05 : 0.04)));
            ctx.font = `${isLast ? 900 : 700} ${lFs}px ${BODY_FONT}`;
            ctx.fillStyle = isLast ? theme.text : theme.muted;
            const maxLW = span / Math.max(1, count - 0.6);
            const lines = wrapText(ctx, step, maxLW, 2);
            lines.forEach((ln, li) => {
              ctx.fillText(ln, x, y + r + lFs * 1.15 + li * lFs * 1.18);
            });
          }
        });
      } else {
        // Vertical milestone path (9:16)
        const x = safePad + w * 0.14;
        const startY = h * 0.28;
        const endY = h * 0.82;
        const span = Math.max(1, endY - startY);

        ctx.strokeStyle = theme.dotOff;
        ctx.lineWidth = Math.max(3, Math.round(minD * 0.009));
        ctx.beginPath();
        ctx.moveTo(x, startY);
        ctx.lineTo(x, endY);
        ctx.stroke();

        ctx.strokeStyle = theme.accent;
        ctx.beginPath();
        ctx.moveTo(x, startY);
        ctx.lineTo(x, startY + span * lineP);
        ctx.stroke();

        steps.forEach((step, idx) => {
          const isLast = idx === count - 1;
          const y = count === 1 ? (startY + endY) / 2 : startY + (span * idx) / (count - 1);
          const p = staggerProgress(elapsed, idx, 0.2, 0.32);
          const r = Math.max(14, Math.round(minD * (isLast ? 0.068 : 0.052))) * clamp01(p);
          ctx.fillStyle = isLast ? theme.accent : theme.surface;
          ctx.strokeStyle = isLast ? theme.accent : theme.text;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(x, y, Math.max(1, r), 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          if (p > 0.3) {
            ctx.font = `800 ${Math.round(r * 0.65)}px ${MONO_FONT}`;
            ctx.fillStyle = isLast ? theme.accentText : theme.text;
            ctx.textAlign = "center";
            ctx.fillText(`0${idx + 1}`, x, y + 0.5);

            ctx.font = `${isLast ? 900 : 700} ${Math.round(minD * (isLast ? 0.062 : 0.052))}px ${BODY_FONT}`;
            ctx.fillStyle = theme.text;
            ctx.textAlign = "left";
            ctx.fillText(truncateToWidth(ctx, step, w - x - r - safePad), x + r + 18, y + 1);
          }
        });
      }
      break;
    }

    case "line_chart": {
      const data = parseChartData(item);
      const maxVal = Math.max(...data.map((d) => d.value), 1) * 1.18;
      const chartX = safePad + Math.round(minD * 0.09);
      const chartW = w - chartX - safePad;
      const chartTop = h * 0.3;
      const chartH = h * 0.48;
      const chartBot = chartTop + chartH;

      const tFs = fitFontSize(ctx, item.title, w - safePad * 2, Math.round(minD * 0.068), 14, (fs) => `900 ${fs}px ${TITLE_FONT}`);
      ctx.font = `900 ${tFs}px ${TITLE_FONT}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = theme.text;
      ctx.fillText(truncateToWidth(ctx, item.title, w - safePad * 2), safePad, h * 0.16);
      if (item.subtitle) {
        ctx.font = `500 ${Math.max(10, Math.round(tFs * 0.52))}px ${BODY_FONT}`;
        ctx.fillStyle = theme.muted;
        ctx.fillText(truncateToWidth(ctx, item.subtitle, w - safePad * 2), safePad, h * 0.23);
      }

      // Horizontal gridlines + Y ticks
      const tickFs = Math.max(8, Math.round(minD * 0.028));
      ctx.font = `600 ${tickFs}px ${MONO_FONT}`;
      ctx.textAlign = "right";
      for (let g = 0; g <= 3; g++) {
        const frac = g / 3;
        const gy = chartBot - chartH * frac;
        ctx.strokeStyle = theme.border;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(chartX, gy);
        ctx.lineTo(chartX + chartW, gy);
        ctx.stroke();

        ctx.fillStyle = theme.muted;
        ctx.fillText(formatAxisNum(maxVal * frac, item.unit), chartX - 10, gy + 1);
      }

      const pts = data.map((d, i) => ({
        x: chartX + (chartW * i) / Math.max(1, data.length - 1),
        y: chartBot - (d.value / maxVal) * chartH,
        ...d,
      }));
      const drawP = easeOutExpo(elapsed / 0.95);
      const clipW = chartW * drawP + 8;

      ctx.save();
      ctx.beginPath();
      ctx.rect(chartX - 4, chartTop - 24, clipW, chartH + 40);
      ctx.clip();

      // Area fill under curve
      const areaGrad = ctx.createLinearGradient(0, chartTop, 0, chartBot);
      const ac = theme.accent.startsWith("#") ? theme.accent : "#38BDF8";
      areaGrad.addColorStop(0, hexToRgba(ac, 0.28));
      areaGrad.addColorStop(1, hexToRgba(ac, 0.02));
      ctx.fillStyle = areaGrad;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, chartBot);
      pts.forEach((p) => ctx.lineTo(p.x, p.y));
      ctx.lineTo(pts[pts.length - 1].x, chartBot);
      ctx.closePath();
      ctx.fill();

      // Line stroke
      ctx.strokeStyle = theme.accent;
      ctx.lineWidth = Math.max(3, Math.round(minD * 0.009));
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.beginPath();
      pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
      ctx.restore();

      // Markers + X labels + Peak floating pill
      let peakIdx = pts.findIndex((p) => p.highlight);
      if (peakIdx < 0) {
        peakIdx = pts.reduce((best, cur, i) => (cur.value > pts[best].value ? i : best), 0);
      }

      pts.forEach((pt, i) => {
        const revealed = i / Math.max(1, pts.length - 1) <= drawP + 0.06;
        ctx.font = `700 ${tickFs}px ${MONO_FONT}`;
        ctx.textAlign = "center";
        ctx.fillStyle = i === peakIdx ? theme.text : theme.muted;
        ctx.fillText(truncateToWidth(ctx, pt.label, chartW / pts.length), pt.x, chartBot + tickFs * 1.45);

        if (!revealed) return;
        const r = Math.max(4, Math.round(minD * (i === peakIdx ? 0.017 : 0.011)));
        ctx.fillStyle = i === peakIdx ? theme.accent : theme.surface;
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        if (i === peakIdx) {
          const valLbl = formatAxisNum(pt.value, item.unit);
          const pFs = Math.max(9, Math.round(minD * 0.033));
          ctx.font = `800 ${pFs}px ${MONO_FONT}`;
          const pw = ctx.measureText(valLbl).width + pFs * 1.1;
          const ph = pFs * 1.65;
          const px = Math.max(safePad, Math.min(w - safePad - pw, pt.x - pw / 2));
          const py = Math.max(chartTop - ph * 0.6, pt.y - r - ph - 8);
          ctx.fillStyle = theme.accent;
          roundRect(ctx, px, py, pw, ph, ph / 2);
          ctx.fill();
          ctx.fillStyle = theme.accentText;
          ctx.textBaseline = "middle";
          ctx.fillText(valLbl, px + pw / 2, py + ph / 2 + 0.5);
        }
      });
      break;
    }

    case "bar_chart": {
      const data = parseChartData(item);
      const maxVal = Math.max(...data.map((d) => d.value), 1) * 1.15;
      const chartX = safePad;
      const chartW = w - safePad * 2;
      const chartTop = h * 0.3;
      const chartH = h * 0.48;
      const chartBot = chartTop + chartH;

      const tFs = fitFontSize(ctx, item.title, chartW, Math.round(minD * 0.072), 14, (fs) => `900 ${fs}px ${TITLE_FONT}`);
      ctx.font = `900 ${tFs}px ${TITLE_FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = theme.text;
      ctx.fillText(truncateToWidth(ctx, item.title, chartW), w / 2, h * 0.17);

      // Subtle horizontal gridlines
      for (let g = 0; g <= 3; g++) {
        const gy = chartBot - (chartH * g) / 3;
        ctx.strokeStyle = theme.border;
        ctx.lineWidth = g === 0 ? 1.5 : 1;
        ctx.beginPath();
        ctx.moveTo(chartX, gy);
        ctx.lineTo(chartX + chartW, gy);
        ctx.stroke();
      }

      const bestIdx = data.findIndex((d) => d.highlight);
      const winIdx = bestIdx >= 0 ? bestIdx : data.reduce((b, cur, i) => (cur.value > data[b].value ? i : b), 0);
      const slotW = chartW / data.length;
      const barW = Math.min(Math.round(slotW * 0.58), Math.round(minD * 0.22));
      const lblFs = Math.max(9, Math.round(minD * 0.032));

      data.forEach((d, idx) => {
        const p = staggerProgress(elapsed, idx, 0.1, 0.45);
        const cx = chartX + slotW * (idx + 0.5);
        const bh = Math.max(4, (d.value / maxVal) * chartH * clamp01(p));
        const by = chartBot - bh;
        const isWin = idx === winIdx;

        ctx.fillStyle = isWin ? theme.accent : theme.dotOff;
        roundRect(ctx, cx - barW / 2, by, barW, bh, Math.max(5, barW * 0.14));
        ctx.fill();

        ctx.font = `800 ${lblFs}px ${MONO_FONT}`;
        ctx.fillStyle = isWin ? theme.text : theme.muted;
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        ctx.fillText(formatAxisNum(d.value * clamp01(p), item.unit), cx, by - 6);

        ctx.font = `700 ${Math.max(8, Math.round(lblFs * 0.9))}px ${BODY_FONT}`;
        ctx.fillStyle = isWin ? theme.text : theme.muted;
        ctx.textBaseline = "top";
        ctx.fillText(truncateToWidth(ctx, d.label, slotW * 0.9), cx, chartBot + 10);
      });
      break;
    }

    case "dot_matrix":
    case "dot_grid": {
      const target = Math.max(1, Math.min(100, Math.round(item.value ?? 74)));
      const statFs = Math.round(minD * (isVertical ? 0.2 : 0.22));
      const titleFs = fitFontSize(
        ctx,
        item.title,
        isVertical ? w - safePad * 2 : w * 0.4,
        Math.round(minD * 0.068),
        13,
        (fs) => `800 ${fs}px ${TITLE_FONT}`
      );
      const gridSize = Math.round(minD * (isVertical ? 0.6 : 0.56));
      const gap = Math.max(4, Math.round(gridSize * 0.032));
      const dotR = (gridSize - gap * 9) / 20;

      const textX = isVertical ? w / 2 : safePad;
      const textY = isVertical ? h * 0.23 : h * 0.47;
      const gridX = isVertical ? (w - gridSize) / 2 : w - safePad - gridSize;
      const gridY = isVertical ? h * 0.4 : (h - gridSize) / 2;

      ctx.textAlign = isVertical ? "center" : "left";
      ctx.textBaseline = "middle";
      const valText = formatAnimatedStat(0, target, easeOutExpo(elapsed / 0.85), item.unit ?? "%");
      ctx.font = `900 ${statFs}px ${TITLE_FONT}`;
      ctx.fillStyle = theme.text;
      ctx.fillText(valText, textX, textY - statFs * 0.12);

      ctx.font = `800 ${titleFs}px ${TITLE_FONT}`;
      ctx.fillStyle = theme.text;
      ctx.fillText(truncateToWidth(ctx, item.title, isVertical ? w - safePad * 2 : w * 0.42), textX, textY + statFs * 0.46);
      if (item.subtitle) {
        ctx.font = `500 ${Math.max(10, Math.round(titleFs * 0.56))}px ${BODY_FONT}`;
        ctx.fillStyle = theme.muted;
        ctx.fillText(truncateToWidth(ctx, item.subtitle, isVertical ? w - safePad * 2 : w * 0.42), textX, textY + statFs * 0.46 + titleFs * 0.9);
      }

      for (let i = 0; i < 100; i++) {
        const col = i % 10;
        const row = Math.floor(i / 10);
        const cx = gridX + dotR + col * (dotR * 2 + gap);
        const cy = gridY + dotR + row * (dotR * 2 + gap);
        const lit = i < target;
        const p = staggerProgress(elapsed, i, 0.008, 0.22);
        const rScale = lit ? 0.45 + 0.55 * clamp01(p) : 1;
        ctx.fillStyle = lit && p > 0.05 ? theme.accent : theme.dotOff;
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(1.5, dotR * rScale), 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case "quote_card": {
      const qFs = Math.round(minD * (isVertical ? 0.088 : 0.095));
      ctx.font = `900 ${Math.round(qFs * 2.4)}px ${TITLE_FONT}`;
      ctx.fillStyle = hexToRgba(theme.accent.startsWith("#") ? theme.accent : "#F4E84A", theme.isLight ? 0.55 : 0.35);
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText("“", safePad, h * 0.14);

      ctx.font = `800 ${qFs}px ${TITLE_FONT}`;
      ctx.fillStyle = theme.text;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const lines = wrapText(ctx, item.title, w - safePad * 2.2, 4);
      const lh = qFs * 1.28;
      const startY = h * 0.49 - ((lines.length - 1) * lh) / 2;

      lines.forEach((ln, idx) => {
        const yOff = (1 - clamp01(staggerProgress(elapsed, idx, 0.08, 0.34))) * 16;
        const lw = ctx.measureText(ln).width;
        if (idx === lines.length - 1) {
          // Animated highlighter sweep on final punchline row
          drawHighlighterSweep(
            ctx,
            w / 2 - lw / 2 - 10,
            startY + idx * lh - qFs * 0.5 + yOff,
            lw + 20,
            qFs * 1.04,
            (elapsed - 0.35) / 0.42,
            theme.isLight ? theme.accent : hexToRgba(theme.accent.startsWith("#") ? theme.accent : "#F59E0B", 0.3)
          );
        }
        ctx.fillStyle = idx === lines.length - 1 && theme.isLight ? theme.accentText : theme.text;
        ctx.fillText(ln, w / 2, startY + idx * lh + yOff);
      });

      const ruleW = Math.round(minD * 0.16 * enter);
      ctx.fillStyle = theme.accent;
      ctx.fillRect(w / 2 - ruleW / 2, h * 0.77, ruleW, Math.max(3, Math.round(minD * 0.007)));

      if (item.subtitle) {
        ctx.font = `700 ${Math.max(9, Math.round(minD * 0.034))}px ${MONO_FONT}`;
        ctx.fillStyle = theme.muted;
        ctx.fillText(item.subtitle.toUpperCase(), w / 2, h * 0.83);
      }
      break;
    }

    case "chapter_slate":
    default: {
      if (item.subtitle) {
        drawEyebrowPill(ctx, item.subtitle, w / 2, h * 0.34, minD, theme);
      }
      const tFs = Math.round(minD * (isVertical ? 0.105 : 0.125));
      ctx.font = `900 ${tFs}px ${TITLE_FONT}`;
      ctx.fillStyle = theme.text;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const lines = wrapText(ctx, item.title, w - safePad * 2, 3);
      const lh = tFs * 1.15;
      const startY = h * 0.53 - ((lines.length - 1) * lh) / 2;
      lines.forEach((ln, idx) => {
        ctx.fillText(ln, w / 2, startY + idx * lh + (1 - enter) * 18);
      });
      const ruleW = Math.round(minD * 0.22 * enter);
      ctx.fillStyle = theme.accent;
      ctx.fillRect(w / 2 - ruleW / 2, startY + lines.length * lh * 0.68 + 8, ruleW, Math.max(4, Math.round(minD * 0.01)));
      break;
    }

    case "news_highlight": {
      const cardW = Math.min(w - safePad * 1.4, Math.round(w * (isVertical ? 0.88 : 0.72)));
      const cardH = Math.round(h * (isVertical ? 0.44 : 0.56));
      const cx = (w - cardW) / 2;
      const cy = (h - cardH) / 2;
      const pad = Math.round(minD * 0.055);
      const radius = Math.max(12, Math.round(minD * 0.028));

      ctx.shadowColor = theme.shadow;
      ctx.shadowBlur = Math.max(16, Math.round(minD * 0.05));
      ctx.shadowOffsetY = Math.round(minD * 0.018);
      ctx.fillStyle = theme.surface;
      roundRect(ctx, cx, cy, cardW, cardH, radius);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.strokeStyle = theme.border;
      ctx.lineWidth = 1.5;
      roundRect(ctx, cx, cy, cardW, cardH, radius);
      ctx.stroke();

      // Top editorial rule + category badge
      const tagFs = Math.max(9, Math.round(minD * 0.028));
      const tagText = (item.subtitle || "FEATURED INSIGHT").toUpperCase();
      ctx.font = `700 ${tagFs}px ${MONO_FONT}`;
      const tagW = ctx.measureText(tagText).width + tagFs * 1.4;
      const tagH = tagFs * 1.8;
      ctx.fillStyle = theme.accent;
      roundRect(ctx, cx + pad, cy + pad, tagW, tagH, 4);
      ctx.fill();
      ctx.fillStyle = theme.accentText;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(tagText, cx + pad + tagW / 2, cy + pad + tagH / 2 + 0.5);

      ctx.fillStyle = theme.muted;
      ctx.textAlign = "right";
      ctx.font = `600 ${tagFs}px ${MONO_FONT}`;
      ctx.fillText("BRIEF · 2026", cx + cardW - pad, cy + pad + tagH / 2 + 0.5);

      ctx.fillStyle = theme.border;
      ctx.fillRect(cx + pad, cy + pad + tagH + pad * 0.45, cardW - pad * 2, 1.5);

      // Headline with staggered translucent highlighter pen sweep behind lines
      const headline = item.title || "Key takeaway worth highlighting";
      const hFs = fitFontSize(
        ctx,
        headline,
        (cardW - pad * 2) * 2.1,
        Math.round(minD * (isVertical ? 0.072 : 0.076)),
        16,
        (fs) => `900 ${fs}px ${TITLE_FONT}`
      );
      ctx.font = `900 ${hFs}px ${TITLE_FONT}`;
      const lines = wrapText(ctx, headline, cardW - pad * 2, 3);
      const lh = hFs * 1.24;
      const bodyTop = cy + pad + tagH + pad * 0.95;
      const startY = bodyTop + (cy + cardH - pad - bodyTop - lines.length * lh) * 0.35;

      lines.forEach((ln, idx) => {
        const ly = startY + idx * lh;
        const lw = ctx.measureText(ln).width;
        const sweepP = clamp01((elapsed - 0.24 - idx * 0.22) / 0.52);
        const hiColor = theme.isLight ? hexToRgba(theme.accent.startsWith("#") ? theme.accent : "#F4E84A", 0.72) : hexToRgba(theme.accent.startsWith("#") ? theme.accent : "#38BDF8", 0.38);
        drawHighlighterSweep(ctx, cx + pad - 4, ly + hFs * 0.14, lw + 8, hFs * 0.88, sweepP, hiColor);

        ctx.fillStyle = theme.text;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(ln, cx + pad, ly);
      });
      break;
    }

    case "social_card": {
      const cardW = Math.min(w - safePad * 1.4, Math.round(w * (isVertical ? 0.88 : 0.66)));
      const cardH = Math.round(h * (isVertical ? 0.44 : 0.56));
      const cx = (w - cardW) / 2;
      const cy = (h - cardH) / 2;
      const pad = Math.round(minD * 0.055);
      const radius = Math.max(14, Math.round(minD * 0.032));

      ctx.shadowColor = theme.shadow;
      ctx.shadowBlur = Math.max(16, Math.round(minD * 0.055));
      ctx.shadowOffsetY = Math.round(minD * 0.018);
      ctx.fillStyle = theme.surface;
      roundRect(ctx, cx, cy, cardW, cardH, radius);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.strokeStyle = theme.border;
      ctx.lineWidth = 1.5;
      roundRect(ctx, cx, cy, cardW, cardH, radius);
      ctx.stroke();

      // Circular monogram avatar + verified badge
      const avR = Math.max(16, Math.round(minD * 0.052));
      const avX = cx + pad + avR;
      const avY = cy + pad + avR;
      ctx.fillStyle = theme.accent;
      ctx.beginPath();
      ctx.arc(avX, avY, avR, 0, Math.PI * 2);
      ctx.fill();
      const authorLabel = (item.subtitle || "Creator Note").trim();
      const initial = (authorLabel[0] || "C").toUpperCase();
      ctx.fillStyle = theme.accentText;
      ctx.font = `900 ${Math.round(avR * 0.92)}px ${TITLE_FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(initial, avX, avY + 1);

      const nameFs = Math.max(12, Math.round(minD * 0.038));
      const nameX = avX + avR + Math.round(minD * 0.025);
      const safeName = truncateToWidth(ctx, authorLabel, cardW - pad * 2 - avR * 3);
      ctx.fillStyle = theme.text;
      ctx.font = `800 ${nameFs}px ${TITLE_FONT}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "bottom";
      ctx.fillText(safeName, nameX, avY + 2);

      // Verified check circle vector
      const nameW = ctx.measureText(safeName).width;
      const badgeR = Math.max(6, Math.round(nameFs * 0.44));
      const badgeX = nameX + nameW + badgeR + 6;
      const badgeY = avY - nameFs * 0.34;
      ctx.fillStyle = "#2563EB";
      ctx.beginPath();
      ctx.arc(badgeX, badgeY, badgeR, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = Math.max(1.4, badgeR * 0.28);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(badgeX - badgeR * 0.42, badgeY + 0.5);
      ctx.lineTo(badgeX - badgeR * 0.08, badgeY + badgeR * 0.36);
      ctx.lineTo(badgeX + badgeR * 0.45, badgeY - badgeR * 0.34);
      ctx.stroke();

      ctx.fillStyle = theme.muted;
      ctx.font = `500 ${Math.max(9, Math.round(nameFs * 0.72))}px ${MONO_FONT}`;
      ctx.textBaseline = "top";
      ctx.fillText("@creator · verified", nameX, avY + 4);

      // Staggered post text reveal
      const bodyFs = fitFontSize(
        ctx,
        item.title,
        (cardW - pad * 2) * 2.2,
        Math.round(minD * (isVertical ? 0.06 : 0.062)),
        13,
        (fs) => `700 ${fs}px ${BODY_FONT}`
      );
      ctx.font = `700 ${bodyFs}px ${BODY_FONT}`;
      const lines = wrapText(ctx, item.title, cardW - pad * 2, 3);
      const lh = bodyFs * 1.32;
      const bodyY = avY + avR + Math.round(minD * 0.045);
      lines.forEach((ln, idx) => {
        const sp = stagger(elapsed, idx, 0.11, 0.34);
        ctx.save();
        ctx.globalAlpha *= clamp01(sp);
        ctx.fillStyle = theme.text;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(ln, cx + pad, bodyY + idx * lh + (1 - Math.min(1, sp)) * 14);
        ctx.restore();
      });

      // Bottom hairline + ticking like / repost micro-counters
      const footY = cy + cardH - pad;
      ctx.fillStyle = theme.border;
      ctx.fillRect(cx + pad, footY - Math.round(minD * 0.055), cardW - pad * 2, 1);

      const likeTarget = Math.max(120, Math.round(item.value ?? 14200));
      const repostTarget = Math.round(likeTarget * 0.24);
      const countP = easeOutExpo((elapsed - 0.18) / 1.05);
      const statFs = Math.max(10, Math.round(minD * 0.032));
      ctx.font = `700 ${statFs}px ${MONO_FONT}`;
      ctx.textBaseline = "bottom";
      ctx.textAlign = "left";
      ctx.fillStyle = theme.danger;
      ctx.fillText("♥", cx + pad, footY);
      ctx.fillStyle = theme.text;
      ctx.fillText(formatAnimatedCounter(likeTarget.toLocaleString("en-US"), countP), cx + pad + statFs * 1.1, footY);

      const repX = cx + pad + Math.round(cardW * 0.34);
      ctx.fillStyle = theme.positive;
      ctx.fillText("↻", repX, footY);
      ctx.fillStyle = theme.text;
      ctx.fillText(formatAnimatedCounter(repostTarget.toLocaleString("en-US"), countP), repX + statFs * 1.1, footY);
      break;
    }

    case "kinetic_counter": {
      const target = item.value ?? 84;
      const unit = item.unit ?? "%";
      const pctRatio = unit === "%" ? clamp01(target / 100) : 0.78;
      const prog = easeOutExpo(elapsed / 1.0);
      const ringR = Math.round(minD * (isVertical ? 0.22 : 0.24));
      const ringCx = w / 2;
      const ringCy = h * 0.48;
      const strokeW = Math.max(10, Math.round(ringR * 0.14));

      drawEyebrowPill(ctx, item.subtitle || "KEY METRIC", ringCx, h * 0.16, minD, theme);

      ctx.strokeStyle = theme.dotOff;
      ctx.lineWidth = strokeW;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(ringCx, ringCy, ringR, -Math.PI / 2, Math.PI * 1.5);
      ctx.stroke();

      const arcColor = theme.accent.startsWith("#") ? theme.accent : "#38BDF8";
      ctx.save();
      ctx.strokeStyle = arcColor;
      ctx.lineWidth = strokeW;
      ctx.lineCap = "round";
      ctx.shadowColor = hexToRgba(arcColor, 0.45);
      ctx.shadowBlur = Math.max(8, Math.round(strokeW * 0.9));
      ctx.beginPath();
      ctx.arc(ringCx, ringCy, ringR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pctRatio * prog);
      ctx.stroke();
      ctx.restore();

      const finalStr = formatAnimatedStat(0, target, 1, unit);
      const numStr = formatAnimatedCounter(finalStr, prog);
      const numFs = fitFontSize(
        ctx,
        finalStr,
        ringR * 1.62,
        Math.round(ringR * 0.56),
        18,
        (fs) => `900 ${fs}px ${TITLE_FONT}`
      );
      ctx.fillStyle = theme.text;
      ctx.font = `900 ${numFs}px ${TITLE_FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(numStr, ringCx, ringCy);

      const titleFs = fitFontSize(
        ctx,
        item.title,
        w - safePad * 2,
        Math.round(minD * 0.056),
        13,
        (fs) => `800 ${fs}px ${TITLE_FONT}`
      );
      ctx.font = `800 ${titleFs}px ${TITLE_FONT}`;
      ctx.fillStyle = theme.text;
      ctx.fillText(truncateToWidth(ctx, item.title, w - safePad * 2), ringCx, ringCy + ringR + titleFs * 1.15);
      break;
    }

    case "bento_grid": {
      const tiles = parseSteps(item).slice(0, 4);
      while (tiles.length < 4) tiles.push(`Point 0${tiles.length + 1}`);
      drawEyebrowPill(ctx, item.title || "BREAKDOWN", w / 2, h * 0.16, minD, theme);

      const gridW = Math.min(w - safePad * 1.6, Math.round(w * (isVertical ? 0.88 : 0.74)));
      const gridH = Math.round(h * (isVertical ? 0.52 : 0.58));
      const gx = (w - gridW) / 2;
      const gy = h * 0.25;
      const gap = Math.max(10, Math.round(minD * 0.032));
      const tileW = (gridW - gap) / 2;
      const tileH = (gridH - gap) / 2;
      const radius = Math.max(12, Math.round(minD * 0.03));

      tiles.forEach((label, idx) => {
        const sp = stagger(elapsed, idx, 0.12, 0.36);
        if (sp <= 0.01) return;
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const tx = gx + col * (tileW + gap);
        const ty = gy + row * (tileH + gap);
        const tcx = tx + tileW / 2;
        const tcy = ty + tileH / 2;

        ctx.save();
        ctx.globalAlpha *= clamp01(sp);
        ctx.translate(tcx, tcy);
        const sc = 0.86 + 0.14 * Math.min(1.06, sp);
        ctx.scale(sc, sc);
        ctx.translate(-tcx, -tcy);

        const isHeroTile = idx === 3;
        ctx.fillStyle = isHeroTile ? theme.accent : theme.surface;
        ctx.strokeStyle = isHeroTile ? theme.accent : theme.border;
        ctx.lineWidth = 1.5;
        roundRect(ctx, tx, ty, tileW, tileH, radius);
        ctx.fill();
        ctx.stroke();

        const pad = Math.round(Math.min(tileW, tileH) * 0.14);
        const pillFs = Math.max(9, Math.round(minD * 0.028));
        ctx.font = `800 ${pillFs}px ${MONO_FONT}`;
        const pw = pillFs * 2.1;
        const ph = pillFs * 1.45;
        ctx.fillStyle = isHeroTile ? theme.accentText : theme.accent;
        roundRect(ctx, tx + pad, ty + pad, pw, ph, ph / 2);
        ctx.fill();
        ctx.fillStyle = isHeroTile ? theme.accent : theme.accentText;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(`0${idx + 1}`, tx + pad + pw / 2, ty + pad + ph / 2 + 0.5);

        const lFs = fitFontSize(
          ctx,
          label,
          tileW - pad * 2,
          Math.round(minD * (isVertical ? 0.05 : 0.052)),
          12,
          (fs) => `800 ${fs}px ${TITLE_FONT}`
        );
        ctx.font = `800 ${lFs}px ${TITLE_FONT}`;
        ctx.fillStyle = isHeroTile ? theme.accentText : theme.text;
        ctx.textAlign = "left";
        ctx.textBaseline = "bottom";
        const wLines = wrapText(ctx, label, tileW - pad * 2, 2);
        wLines.forEach((ln, li) => {
          ctx.fillText(ln, tx + pad, ty + tileH - pad - (wLines.length - 1 - li) * (lFs * 1.15));
        });
        ctx.restore();
      });
      break;
    }

    case "odometer_roll": {
      const fromVal = Math.round(item.fromValue ?? 49494);
      const toVal = Math.round(item.value ?? 0);
      const unit = (item.unit ?? "").trim();
      const isPrefix = unit === "₹" || unit === "$" || unit === "€" || unit === "£";
      const rollP = easeOutExpo(Math.max(0, (elapsed - 0.12) / 1.15));
      const speedBlur = Math.max(0, Math.sin(Math.PI * clamp01((elapsed - 0.12) / 0.95)));

      drawEyebrowPill(ctx, item.subtitle || "PRICE SHIFT", w / 2, h * 0.22, minD, theme);

      const finalLabel = `${isPrefix ? unit : ""}${Math.max(Math.abs(fromVal), Math.abs(toVal)).toLocaleString("en-US")}${!isPrefix && unit ? unit : ""}`;
      const numFs = fitFontSize(
        ctx,
        finalLabel,
        w - safePad * 2,
        Math.round(minD * (isVertical ? 0.18 : 0.22)),
        24,
        (fs) => `900 ${fs}px ${TITLE_FONT}`
      );
      const slotH = Math.round(numFs * 1.12);
      const valY = h * 0.49;

      const curVal = fromVal + (toVal - fromVal) * rollP;
      const curStr = Math.round(curVal).toLocaleString("en-US");
      const fullStr = `${isPrefix ? unit : ""}${curStr}${!isPrefix && unit ? unit : ""}`;

      ctx.save();
      ctx.font = `900 ${numFs}px ${TITLE_FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const boxW = Math.min(w - safePad * 1.4, Math.max(ctx.measureText(finalLabel).width + numFs * 0.8, minD * 0.55));
      const boxX = (w - boxW) / 2;
      const boxY = valY - slotH / 2;

      // Subtle drum frame
      ctx.fillStyle = theme.surface;
      ctx.strokeStyle = theme.border;
      ctx.lineWidth = 1.5;
      roundRect(ctx, boxX, boxY, boxW, slotH, Math.max(12, Math.round(slotH * 0.16)));
      ctx.fill();
      ctx.stroke();

      ctx.save();
      roundRect(ctx, boxX, boxY, boxW, slotH, Math.max(12, Math.round(slotH * 0.16)));
      ctx.clip();

      // Render each digit spinning vertically with motion smear
      const totalChars = fullStr.length;
      const charW = numFs * 0.6;
      const startX = w / 2 - ((totalChars - 1) * charW) / 2;
      for (let i = 0; i < totalChars; i++) {
        const ch = fullStr[i];
        const cx = startX + i * charW;
        if (/\d/.test(ch)) {
          const digit = parseInt(ch, 10);
          const spinShift = (1 - rollP) * (i + 1) * 1.3;
          const frac = spinShift - Math.floor(spinShift);
          const offsetPx = frac * slotH * 0.42;
          // Vertical smear ghosts while moving fast
          if (speedBlur > 0.12) {
            ctx.fillStyle = hexToRgba(theme.text.startsWith("#") ? theme.text : "#111111", 0.2 * speedBlur);
            ctx.fillText(String((digit + 1) % 10), cx, valY - slotH * 0.52 + offsetPx);
            ctx.fillText(String((digit + 9) % 10), cx, valY + slotH * 0.52 + offsetPx);
          }
          ctx.fillStyle = toVal < fromVal && rollP > 0.7 ? theme.positive : theme.text;
          ctx.fillText(ch, cx, valY + offsetPx * 0.25);
        } else {
          ctx.fillStyle = theme.accent;
          ctx.fillText(ch, cx, valY);
        }
      }
      ctx.restore();

      // Title underneath
      const tFs = fitFontSize(ctx, item.title, w - safePad * 2, Math.round(minD * 0.062), 14, (fs) => `800 ${fs}px ${TITLE_FONT}`);
      ctx.font = `800 ${tFs}px ${TITLE_FONT}`;
      ctx.fillStyle = theme.text;
      ctx.fillText(truncateToWidth(ctx, item.title, w - safePad * 2), w / 2, h * 0.73);
      ctx.restore();
      break;
    }

    case "script_rewrite": {
      const oldClaim = item.beforeText?.trim() || "Old slow workflow";
      const newClaim = item.afterText?.trim() || "Instant kinetic edit";
      const cardW = Math.min(w - safePad * 1.4, Math.round(w * (isVertical ? 0.88 : 0.74)));
      const cardH = Math.round(h * (isVertical ? 0.48 : 0.58));
      const cx = (w - cardW) / 2;
      const cy = (h - cardH) / 2;
      const pad = Math.round(minD * 0.06);

      ctx.shadowColor = theme.shadow;
      ctx.shadowBlur = Math.max(14, Math.round(minD * 0.045));
      ctx.shadowOffsetY = 8;
      ctx.fillStyle = theme.surface;
      roundRect(ctx, cx, cy, cardW, cardH, Math.max(12, Math.round(minD * 0.03)));
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.strokeStyle = theme.border;
      ctx.lineWidth = 1.5;
      roundRect(ctx, cx, cy, cardW, cardH, Math.max(12, Math.round(minD * 0.03)));
      ctx.stroke();

      // Editorial header line
      const tagFs = Math.max(9, Math.round(minD * 0.027));
      ctx.font = `700 ${tagFs}px ${MONO_FONT}`;
      ctx.fillStyle = theme.muted;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText((item.title || "SCRIPT REWRITE").toUpperCase(), cx + pad, cy + pad * 0.78);

      // Old line + sweeping accent strikethrough
      const strikeP = easeOutExpo((elapsed - 0.25) / 0.45);
      const oldFs = fitFontSize(ctx, oldClaim, cardW - pad * 2, Math.round(minD * 0.065), 14, (fs) => `700 ${fs}px ${TITLE_FONT}`);
      ctx.font = `700 ${oldFs}px ${TITLE_FONT}`;
      const oldStr = truncateToWidth(ctx, oldClaim, cardW - pad * 2);
      const oldY = cy + cardH * 0.36;
      ctx.save();
      ctx.globalAlpha *= 1 - 0.48 * strikeP;
      ctx.fillStyle = theme.text;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(oldStr, cx + pad, oldY);
      ctx.restore();

      const oldW = ctx.measureText(oldStr).width;
      if (strikeP > 0.01) {
        ctx.strokeStyle = theme.danger;
        ctx.lineWidth = Math.max(3, Math.round(oldFs * 0.12));
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(cx + pad - 4, oldY + 2);
        ctx.lineTo(cx + pad - 4 + (oldW + 8) * strikeP, oldY - 2);
        ctx.stroke();
      }

      // New bold phrase typing in character-by-character with highlighted pill badge
      const typeP = clamp01((elapsed - 0.58) / 0.85);
      const shownChars = Math.max(0, Math.round(newClaim.length * typeP));
      const typed = newClaim.slice(0, shownChars);
      const newFs = fitFontSize(ctx, newClaim, cardW - pad * 2.4, Math.round(minD * 0.072), 14, (fs) => `900 ${fs}px ${TITLE_FONT}`);
      ctx.font = `900 ${newFs}px ${TITLE_FONT}`;
      const newY = cy + cardH * 0.67;

      if (typed.length > 0) {
        const tw = ctx.measureText(typed).width;
        const pH = newFs * 1.48;
        const pW = Math.min(cardW - pad * 1.6, tw + newFs * 0.55);
        ctx.fillStyle = theme.accent;
        roundRect(ctx, cx + pad - 8, newY - pH / 2, pW, pH, Math.max(8, pH * 0.2));
        ctx.fill();
        ctx.fillStyle = theme.accentText;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(typed, cx + pad + 4, newY + 1);
      }
      // Blinking caret
      if (Math.floor(elapsed * 4) % 2 === 0 && typeP < 1) {
        const tw = ctx.measureText(typed).width;
        ctx.fillStyle = theme.accentText;
        ctx.fillRect(cx + pad + 8 + tw, newY - newFs * 0.45, 3, newFs * 0.9);
      }
      break;
    }
  }

  ctx.restore();
}

/** 100% Opaque single-speaker Spotlight stage (zero messy room bleeding through). */
function drawSpotlightCutout(
  ctx: CanvasRenderingContext2D,
  item: MotionGraphicItem,
  w: number,
  h: number,
  elapsed: number,
  remaining: number,
  theme: MotionThemePalette,
  personCutout?: HTMLCanvasElement | null
): void {
  const fade = clamp01(elapsed / 0.2) * clamp01(remaining / 0.2);
  if (fade <= 0.01) return;

  const slide = easeOutExpo(elapsed / 0.48);
  const minD = Math.min(w, h);
  const isVertical = h > w;

  ctx.save();
  ctx.globalAlpha = fade;
  drawEditorialStage(ctx, w, h, theme);

  const hasCutout = Boolean(personCutout && personCutout.width > 0 && personCutout.height > 0);
  if (hasCutout && personCutout) {
    // Slightly larger studio-poster cutout (~56–60% vertical height, crisp grounding shadow + rim)
    const slotW = isVertical ? w * 0.9 : w * 0.48;
    const slotH = isVertical ? h * 0.62 : h * 0.96;
    const srcRatio = personCutout.width / Math.max(1, personCutout.height);
    let dw = slotW;
    let dh = dw / srcRatio;
    if (dh > slotH) {
      dh = slotH;
      dw = dh * srcRatio;
    }
    const targetX = isVertical ? (w - dw) / 2 : w * 0.015 + (slotW - dw) / 2;
    const drawX = targetX - (1 - slide) * w * 0.08;
    const drawY = h - dh;

    // Soft elliptical grounding shadow behind cutout base
    ctx.save();
    ctx.fillStyle = theme.isLight ? "rgba(17, 17, 17, 0.14)" : "rgba(0, 0, 0, 0.5)";
    ctx.beginPath();
    ctx.ellipse(drawX + dw * 0.5, h - 2, dw * 0.38, Math.max(8, dh * 0.04), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    // Crisp thin editorial rim outline so hair & shirt edges read razor-sharp
    ctx.shadowColor = theme.isLight ? "rgba(255, 255, 255, 0.85)" : hexToRgba(theme.accent.startsWith("#") ? theme.accent : "#38BDF8", 0.55);
    ctx.shadowBlur = Math.max(6, Math.round(minD * 0.018));
    ctx.shadowOffsetX = -2;
    ctx.shadowOffsetY = -1;
    ctx.drawImage(personCutout, drawX, drawY, dw, dh);
    // Soft ambient studio depth shadow
    ctx.shadowColor = theme.shadow;
    ctx.shadowBlur = Math.max(16, Math.round(minD * 0.05));
    ctx.shadowOffsetX = 8;
    ctx.shadowOffsetY = 4;
    ctx.drawImage(personCutout, drawX, drawY, dw, dh);
    ctx.restore();
  }

  const textX = hasCutout && !isVertical ? w * 0.49 : w / 2;
  const textAlign: CanvasTextAlign = hasCutout && !isVertical ? "left" : "center";
  const maxTW = hasCutout && !isVertical ? w * 0.46 : w * 0.84;
  const baseY = hasCutout && isVertical ? h * 0.22 : h * 0.47;
  const nameFs = fitFontSize(
    ctx,
    item.title.toUpperCase(),
    maxTW,
    Math.round(minD * (isVertical ? 0.105 : 0.12)),
    18,
    (fs) => `900 ${fs}px ${TITLE_FONT}`
  );

  ctx.textAlign = textAlign;
  ctx.textBaseline = "middle";

  const barW = Math.round(minD * 0.15 * slide);
  const barX = textAlign === "left" ? textX : textX - barW / 2;
  ctx.fillStyle = theme.accent;
  ctx.fillRect(barX, baseY - nameFs * 0.78, barW, Math.max(4, Math.round(minD * 0.011)));

  const slideTextX = (1 - slide) * 26;
  ctx.font = `900 ${nameFs}px ${TITLE_FONT}`;
  ctx.fillStyle = theme.text;
  ctx.fillText(truncateToWidth(ctx, item.title.toUpperCase(), maxTW), textX + slideTextX, baseY);

  if (item.subtitle) {
    const subFs = Math.max(10, Math.round(minD * 0.038));
    ctx.font = `700 ${subFs}px ${MONO_FONT}`;
    const subText = truncateToWidth(ctx, item.subtitle.toUpperCase(), maxTW - 20);
    const sw = ctx.measureText(subText).width + subFs * 1.1;
    const sh = subFs * 1.75;
    const sx = textAlign === "left" ? textX + slideTextX : textX + slideTextX - sw / 2;
    const sy = baseY + nameFs * 0.68;

    ctx.fillStyle = theme.accent;
    roundRect(ctx, sx, sy, sw, sh, Math.max(5, Math.round(sh * 0.2)));
    ctx.fill();
    ctx.fillStyle = theme.accentText;
    ctx.textAlign = "center";
    ctx.fillText(subText, sx + sw / 2, sy + sh / 2 + 1);
  }

  ctx.restore();
}

/** Single source-of-truth placement box for overlay mode cards (draggable). */
export function getMotionGraphicBounds(
  item: MotionGraphicItem,
  outW: number,
  outH: number
): MotionRect {
  const isVertical = outH > outW;
  const base = Math.min(outW, outH);

  if (item.kind === "notification_pop") {
    const w = Math.min(Math.round(outW * 0.92), Math.max(180, Math.round(isVertical ? outW * 0.88 : outW * 0.44)));
    const h = Math.min(Math.round(outH * 0.22), Math.max(54, Math.round(base * (isVertical ? 0.14 : 0.145))));
    if (typeof item.x === "number" && typeof item.y === "number") {
      const cx = Math.max(0.15, Math.min(0.85, item.x)) * outW;
      const cy = Math.max(0.08, Math.min(0.85, item.y)) * outH;
      return {
        x: Math.max(8, Math.min(outW - w - 8, Math.round(cx - w / 2))),
        y: Math.max(8, Math.min(outH - h - 8, Math.round(cy - h / 2))),
        w,
        h,
      };
    }
    return {
      x: Math.round((outW - w) / 2),
      y: Math.max(12, Math.round(outH * (isVertical ? 0.09 : 0.055))),
      w,
      h,
    };
  }

  if (item.kind === "side_element") {
    const w = Math.min(
      Math.round(outW * (isVertical ? 0.54 : 0.31)),
      Math.max(118, Math.round(base * (isVertical ? 0.54 : 0.48)))
    );
    const h = Math.min(
      Math.round(outH * 0.28),
      Math.max(58, Math.round(base * (isVertical ? 0.21 : 0.205)))
    );
    const safeX = Math.max(10, Math.round(outW * (isVertical ? 0.05 : 0.038)));
    if (typeof item.x === "number" && typeof item.y === "number") {
      const cx = Math.max(0.12, Math.min(0.88, item.x)) * outW;
      const cy = Math.max(0.14, Math.min(0.82, item.y)) * outH;
      return {
        x: Math.max(8, Math.min(outW - w - 8, Math.round(cx - w / 2))),
        y: Math.max(8, Math.min(outH - h - 8, Math.round(cy - h / 2))),
        w,
        h,
      };
    }
    const side = item.side ?? "right";
    return {
      x: side === "left" ? safeX : outW - w - safeX,
      y: Math.round(isVertical ? outH * 0.14 : outH * 0.24),
      w,
      h,
    };
  }

  const w = Math.min(Math.round(outW * 0.9), Math.max(110, Math.round(isVertical ? outW * 0.68 : outW * 0.34)));
  const h = Math.min(Math.round(outH * 0.4), Math.max(38, Math.round(base * 0.11)));

  if (typeof item.x === "number" && typeof item.y === "number") {
    const cx = Math.max(0.12, Math.min(0.88, item.x)) * outW;
    const cy = Math.max(0.12, Math.min(0.88, item.y)) * outH;
    return {
      x: Math.max(8, Math.min(outW - w - 8, Math.round(cx - w / 2))),
      y: Math.max(8, Math.min(outH - h - 8, Math.round(cy - h / 2))),
      w,
      h,
    };
  }
  return {
    x: Math.round((outW - w) / 2),
    y: Math.round(isVertical ? outH * 0.12 : outH * 0.08),
    w,
    h,
  };
}

export const getMotionGraphicRect = getMotionGraphicBounds;

/**
 * 2-3 layered smooth Bezier/sine editorial ribbons sweeping behind the speaker.
 * Uses active palette accent & secondary colors (never forces dark orange).
 * 0.4s draw-in/fade-in and 0.4s sweep-out/fade-out.
 */
function drawBehindSpeakerWave(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  elapsed: number,
  remaining: number,
  theme: MotionThemePalette
): void {
  const enter = easeOutCubic(clamp01(elapsed / 0.4));
  const exit = easeOutCubic(clamp01(remaining / 0.4));
  const alpha = enter * exit;
  if (alpha <= 0.01) return;

  const isVertical = h > w;
  const minD = Math.min(w, h);
  const phase = elapsed * 2.1;
  const clipW = w * (0.25 + 0.75 * enter);
  const clipX = (1 - exit) * w;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.rect(clipX, 0, Math.max(0, clipW - clipX), h);
  ctx.clip();

  const accentHex = theme.accent.startsWith("#") ? theme.accent : "#38BDF8";
  const secHex = theme.accentSecondary.startsWith("#") ? theme.accentSecondary : accentHex;
  const layers = [
    {
      yBase: isVertical ? h * 0.46 : h * 0.44,
      amp: minD * 0.065,
      freq: 2.1,
      speed: 1.0,
      stroke: hexToRgba(secHex, theme.isLight ? 0.42 : 0.34),
      width: Math.max(12, minD * 0.052),
      glow: false,
    },
    {
      yBase: isVertical ? h * 0.56 : h * 0.55,
      amp: minD * 0.055,
      freq: 2.6,
      speed: -0.82,
      stroke: hexToRgba(accentHex, theme.isLight ? 0.56 : 0.48),
      width: Math.max(7, minD * 0.028),
      glow: true,
    },
    {
      yBase: isVertical ? h * 0.51 : h * 0.50,
      amp: minD * 0.04,
      freq: 3.1,
      speed: 1.25,
      stroke: hexToRgba(accentHex, 0.92),
      width: Math.max(2.5, minD * 0.0085),
      glow: true,
    },
  ];

  const steps = 28;
  for (const ly of layers) {
    ctx.save();
    ctx.strokeStyle = ly.stroke;
    ctx.lineWidth = ly.width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (ly.glow) {
      ctx.shadowColor = hexToRgba(accentHex, 0.65);
      ctx.shadowBlur = Math.max(10, Math.round(minD * 0.036));
    }
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const px = -w * 0.04 + u * w * 1.08;
      const py =
        ly.yBase +
        Math.sin(u * Math.PI * ly.freq + phase * ly.speed) * ly.amp +
        Math.cos(u * Math.PI * 1.35 - phase * 0.5) * ly.amp * 0.28;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

/** Draw ONLY behind-speaker layers (wave OR giant bold kinetic word/stat behind foreground matte). */
export function renderBehindWaveOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  currentTime: number,
  motionGraphics: MotionGraphicItem[] | undefined,
  customAccent?: string,
  hasCutout = true
): void {
  if (!motionGraphics || motionGraphics.length === 0) return;
  for (let i = 0; i < motionGraphics.length; i++) {
    const item = motionGraphics[i];
    if (currentTime < item.start || currentTime > item.end) continue;
    const mode = resolveMotionDisplayMode(item);
    if (mode !== "behind" && mode !== "behind_speaker") continue;
    // If no segmentation matte is ready yet for a non-wave depth item, render cleanly in upper safe zone instead
    if (!hasCutout && item.kind !== "behind_wave") continue;
    const theme = resolveMotionPalette(item.theme, customAccent);
    const elapsed = currentTime - item.start;
    const remaining = item.end - currentTime;
    if (item.kind === "behind_wave") {
      drawBehindSpeakerWave(ctx, width, height, elapsed, remaining, theme);
    } else {
      drawBehindSpeakerHeadline(ctx, item, width, height, elapsed, remaining, theme);
    }
  }
}

/** Giant 140-200px 1-2 word chapter headline animated BEHIND speaker's head with directional vertical blur. */
function drawBehindSpeakerHeadline(
  ctx: CanvasRenderingContext2D,
  item: MotionGraphicItem,
  w: number,
  h: number,
  elapsed: number,
  remaining: number,
  theme: MotionThemePalette
): void {
  const enter = spring(elapsed, { stiffness: 230, damping: 18, mass: 1 });
  const exit = fadeOutTail(remaining, 0.24);
  const alpha = clamp01(enter) * exit;
  if (alpha <= 0.01) return;

  const isVertical = h > w;
  const minD = Math.min(w, h);
  const displayStr =
    typeof item.value === "number" && Number.isFinite(item.value)
      ? formatAnimatedCounter(formatAnimatedStat(0, item.value, 1, item.unit ?? ""), easeOutExpo(elapsed / 0.85))
      : (item.title || "ALONE.").split(/\s+/).slice(0, 2).join(" ").toUpperCase();

  ctx.save();
  const cy = isVertical ? h * 0.26 : h * 0.30;
  const scale = 0.86 + 0.14 * Math.min(1.06, enter);
  const slideY = (1 - Math.min(1.04, enter)) * minD * 0.08;
  const blurStrength = clamp01(1 - elapsed / 0.24);
  ctx.translate(w / 2, cy + slideY);
  ctx.scale(scale, scale);

  // Target giant 140-200px on 1080p, scaled cleanly to canvas dimensions
  const idealGiant = Math.round(minD * (isVertical ? 0.24 : 0.29));
  const fs = fitFontSize(
    ctx,
    displayStr,
    w * 0.92,
    Math.max(idealGiant, Math.round(Math.min(200, minD * 0.32))),
    32,
    (f) => `900 ${f}px ${TITLE_FONT}`
  );
  ctx.font = `900 ${fs}px ${TITLE_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(0,0,0,0.48)";
  ctx.shadowBlur = Math.max(12, Math.round(fs * 0.16));
  const color = theme.accent.startsWith("#") ? theme.accent : "#F4E84A";

  // Directional vertical motion blur smear during opening 0.24s slam
  if (blurStrength > 0.08) {
    const smear = blurStrength * fs * 0.14;
    ctx.fillStyle = hexToRgba(color, 0.24 * alpha * blurStrength);
    ctx.fillText(displayStr, 0, -smear);
    ctx.fillText(displayStr, 0, smear);
  }
  ctx.globalAlpha = alpha * 0.95;
  ctx.fillStyle = color;
  ctx.fillText(displayStr, 0, 0);
  ctx.restore();
}

/**
 * Pure transparent kinetic overlay (ZERO opaque box/rectangle/border!).
 * Renders crisp typography, animated counter, and accent underline over video
 * with soft dark text shadow only for readability.
 */
function resolveFaceSafeOverlayPos(
  item: MotionGraphicItem,
  isVertical: boolean,
  faceProfile?: FaceProfile | null
): { x: number; y: number } {
  if (typeof item.x === "number" && typeof item.y === "number") {
    return {
      x: Math.max(0.18, Math.min(0.82, item.x)),
      y: Math.max(0.1, Math.min(0.76, item.y)),
    };
  }
  if (faceProfile && faceProfile.speakerCount > 0) {
    const face = faceProfile.left ?? faceProfile.right;
    if (face) {
      // Single-speaker face near upper-middle: push overlay cleanly to opposite horizontal margin or upper/lower safe zone
      if (faceProfile.speakerCount === 1) {
        if (!isVertical) {
          return { x: face.x < 0.5 ? 0.72 : 0.28, y: 0.22 };
        }
        return { x: 0.5, y: face.y < 0.42 ? 0.72 : 0.14 };
      }
      // 2-speaker interview: center-top or lower-third clear of both faces
      return { x: 0.5, y: isVertical ? 0.12 : 0.14 };
    }
  }
  return { x: 0.5, y: isVertical ? 0.14 : 0.15 };
}

function drawNoBgOverlay(
  ctx: CanvasRenderingContext2D,
  item: MotionGraphicItem,
  w: number,
  h: number,
  elapsed: number,
  remaining: number,
  theme: MotionThemePalette,
  selected: boolean,
  faceProfile?: FaceProfile | null
): void {
  const enter = spring(elapsed, { stiffness: 290, damping: 19, mass: 1 });
  const exit = fadeOutTail(remaining, 0.20);
  const alpha = clamp01(enter) * exit;
  if (alpha <= 0.01) return;

  const isVertical = h > w;
  const minD = Math.min(w, h);
  const safeAnchor = resolveFaceSafeOverlayPos(item, isVertical, faceProfile);
  const cx = safeAnchor.x * w;
  const cy = safeAnchor.y * h;
  const floatY = Math.sin(elapsed * 2.0) * 2;
  const slideY = (1 - Math.min(1.05, enter)) * 18 + floatY;
  const maxTW = w * (isVertical ? 0.86 : 0.72);

  const hasStat = typeof item.value === "number" && Number.isFinite(item.value);
  const heroText = hasStat
    ? formatAnimatedCounter(formatAnimatedStat(0, item.value!, 1, item.unit ?? ""), easeOutExpo(elapsed / 0.8))
    : item.title || "";
  const subText = hasStat ? item.title : item.subtitle;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(cx, cy + slideY);

  // Ultra-soft radial readability tint behind text ONLY (no visible box or border!)
  const rad = ctx.createRadialGradient(0, 0, minD * 0.02, 0, 0, Math.max(w * 0.36, minD * 0.34));
  rad.addColorStop(0, "rgba(0,0,0,0.34)");
  rad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = rad;
  ctx.fillRect(-maxTW * 0.6, -minD * 0.16, maxTW * 1.2, minD * 0.32);

  const heroFs = fitFontSize(
    ctx,
    heroText,
    maxTW,
    Math.round(minD * (hasStat ? 0.125 : 0.072)),
    16,
    (f) => `900 ${f}px ${TITLE_FONT}`
  );
  ctx.font = `900 ${heroFs}px ${TITLE_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const heroW = ctx.measureText(truncateToWidth(ctx, heroText, maxTW)).width;

  // Crisp highlighter underline sweep under hero phrase
  const accentHex = theme.accent.startsWith("#") ? theme.accent : "#F4E84A";
  const lineW = heroW * easeOutExpo((elapsed - 0.14) / 0.42);
  ctx.fillStyle = accentHex;
  roundRect(ctx, -lineW / 2, heroFs * 0.46, lineW, Math.max(4, Math.round(heroFs * 0.1)), 3);
  ctx.fill();

  ctx.shadowColor = "rgba(0,0,0,0.72)";
  ctx.shadowBlur = Math.max(8, Math.round(heroFs * 0.25));
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = "#FFFFFF";
  ctx.fillText(truncateToWidth(ctx, heroText, maxTW), 0, 0);

  if (subText) {
    const subFs = Math.max(10, Math.round(minD * 0.032));
    ctx.font = `700 ${subFs}px ${MONO_FONT}`;
    ctx.fillStyle = accentHex;
    ctx.shadowBlur = 6;
    ctx.fillText(truncateToWidth(ctx, subText.toUpperCase(), maxTW), 0, heroFs * 0.72 + subFs * 0.55);
  }

  if (selected) {
    ctx.shadowBlur = 0;
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-Math.min(maxTW, heroW + 24) / 2, -heroFs * 0.65, Math.min(maxTW, heroW + 24), heroFs * 1.65);
    ctx.setLineDash([]);
  }
  ctx.restore();
}

/**
 * True 50/50 split-screen motion panel (Top 50% in 9:16, Right 50% in 16:9),
 * leaving the opposite 50% cleanly open for the live face-centered speaker,
 * separated by a sleek 3px accent divider wiping in with spring easing.
 */
function drawSplitScreenMotion(
  ctx: CanvasRenderingContext2D,
  item: MotionGraphicItem,
  w: number,
  h: number,
  elapsed: number,
  remaining: number,
  theme: MotionThemePalette,
  activeSpeakerAngle?: CameraAngle | null
): void {
  const exitP = fadeOutTail(remaining, 0.22);
  const enter = spring(elapsed, { stiffness: 250, damping: 19, mass: 1 });
  const alpha = clamp01(enter) * exitP;
  if (alpha <= 0.01) return;

  const isVertical = h > w;
  // Speaker-aware split: when right speaker talks -> place graphic on LEFT half; otherwise RIGHT half.
  const placeOnLeft = !isVertical && activeSpeakerAngle === "speaker_right";
  const px = isVertical ? 0 : placeOnLeft ? 0 : Math.round(w / 2);
  const py = 0;
  const pw = isVertical ? w : Math.round(w / 2);
  const ph = isVertical ? Math.round(h / 2) : h;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.rect(px, py, pw, ph);
  ctx.clip();

  // Render full editorial cutaway neatly scaled inside the 50% panel
  ctx.save();
  ctx.translate(px, py);
  drawFullCutaway(ctx, item, pw, ph, elapsed, remaining, theme);
  ctx.restore();
  ctx.restore();

  // Sleek 3px accent divider wiping in
  const wipe = easeOutExpo(elapsed / 0.36) * exitP;
  ctx.save();
  ctx.fillStyle = theme.accent.startsWith("#") ? theme.accent : "#F4E84A";
  if (isVertical) {
    const dw = w * wipe;
    ctx.fillRect((w - dw) / 2, ph - 1.5, dw, 3);
  } else {
    const dh = h * wipe;
    const divX = placeOnLeft ? pw - 1.5 : px - 1.5;
    ctx.fillRect(divX, (h - dh) / 2, 3, dh);
  }
  ctx.restore();
}

/**
 * Single shared Canvas entry point for BOTH live preview (StudioPlayer + gallery)
 * and WebCodecs MP4 export. Pass `selectedId` ONLY in interactive preview.
 * Honors all 4 pro framing modes (`no_bg_overlay`, `full_screen`, `split_screen`, `behind_speaker`).
 */
export function renderMotionGraphicsOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  currentTime: number,
  motionGraphics: MotionGraphicItem[] | undefined,
  selectedId?: string | null,
  personCutout?: HTMLCanvasElement | null,
  customAccent?: string,
  faceProfile?: FaceProfile | null,
  activeSpeakerAngle?: CameraAngle | null
): void {
  if (!motionGraphics || motionGraphics.length === 0) return;
  const hasCutout = Boolean(personCutout && personCutout.width > 0 && personCutout.height > 0);
  for (let i = 0; i < motionGraphics.length; i++) {
    const item = motionGraphics[i];
    if (currentTime < item.start || currentTime > item.end) continue;
    const mode = resolveMotionDisplayMode(item);
    const theme = resolveMotionPalette(item.theme, customAccent);
    const elapsed = currentTime - item.start;
    const remaining = item.end - currentTime;

    if (isSignatureMotionKind(item.kind)) {
      renderSignatureTemplate(
        ctx,
        item,
        width,
        height,
        elapsed,
        remaining,
        theme.accent,
        Boolean(selectedId && item.id === selectedId)
      );
      continue;
    }

    if (mode === "behind" || mode === "behind_speaker") {
      // Drawn earlier behind cutout via renderBehindWaveOnCanvas().
      // Graceful fallback: if segmentation matte isn't ready yet, render cleanly as no_bg_overlay!
      if (!hasCutout && item.kind !== "behind_wave") {
        drawNoBgOverlay(ctx, item, width, height, elapsed, remaining, theme, Boolean(selectedId && item.id === selectedId));
      }
      continue;
    }

    if (mode === "cutaway" || mode === "full_screen") {
      drawFullCutaway(ctx, item, width, height, elapsed, remaining, theme);
      continue;
    }
    if (mode === "split_screen") {
      drawSplitScreenMotion(ctx, item, width, height, elapsed, remaining, theme, activeSpeakerAngle);
      continue;
    }
    if (mode === "spotlight") {
      drawSpotlightCutout(ctx, item, width, height, elapsed, remaining, theme, personCutout);
      continue;
    }

    // no_bg_overlay / overlay: specialized kinetic overlays + pure borderless typography
    if (item.kind === "viewfinder_shot") {
      drawViewfinderShot(ctx, item, width, height, elapsed, remaining, theme);
      continue;
    }
    if (item.kind === "color_reveal") {
      drawColorRevealOverlay(ctx, item, width, height, elapsed, remaining, theme);
      continue;
    }
    if (item.kind === "stamp_verdict") {
      drawStampVerdict(ctx, item, width, height, elapsed, remaining, theme);
      continue;
    }
    if (item.kind === "orbit_cards") {
      drawOrbitCards(ctx, item, width, height, elapsed, remaining, theme);
      continue;
    }
    if (item.kind === "notification_pop") {
      const rect = getMotionGraphicBounds(item, width, height);
      drawNotificationPop(ctx, item, rect, elapsed, remaining, theme, Boolean(selectedId && item.id === selectedId));
      continue;
    }
    drawNoBgOverlay(
      ctx,
      item,
      width,
      height,
      elapsed,
      remaining,
      theme,
      Boolean(selectedId && item.id === selectedId),
      faceProfile
    );
  }
}

/** Cinema camera corner brackets ([  ]) + SHOT / REC indicator framing speaker. */
function drawViewfinderShot(
  ctx: CanvasRenderingContext2D,
  item: MotionGraphicItem,
  w: number,
  h: number,
  elapsed: number,
  remaining: number,
  theme: MotionThemePalette
): void {
  const enter = easeOutExpo(elapsed / 0.34);
  const exit = fadeOutTail(remaining, 0.22);
  const alpha = enter * exit;
  if (alpha <= 0.01) return;

  const minD = Math.min(w, h);
  const pad = Math.round(minD * 0.065 * (1.28 - 0.28 * enter));
  const arm = Math.max(20, Math.round(minD * 0.085));
  const lw = Math.max(2.5, Math.round(minD * 0.0065));
  const accentHex = theme.accent.startsWith("#") ? theme.accent : "#F4E84A";

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = "#FFFFFF";
  ctx.shadowColor = "rgba(0,0,0,0.65)";
  ctx.shadowBlur = 6;
  ctx.lineWidth = lw;
  ctx.lineCap = "square";

  // 4 Cinema L-brackets
  ctx.beginPath();
  // TL
  ctx.moveTo(pad, pad + arm);
  ctx.lineTo(pad, pad);
  ctx.lineTo(pad + arm, pad);
  // TR
  ctx.moveTo(w - pad - arm, pad);
  ctx.lineTo(w - pad, pad);
  ctx.lineTo(w - pad, pad + arm);
  // BL
  ctx.moveTo(pad, h - pad - arm);
  ctx.lineTo(pad, h - pad);
  ctx.lineTo(pad + arm, h - pad);
  // BR
  ctx.moveTo(w - pad - arm, h - pad);
  ctx.lineTo(w - pad, h - pad);
  ctx.lineTo(w - pad, h - pad - arm);
  ctx.stroke();

  // Subtle center focus crosshair
  const cross = Math.max(8, Math.round(minD * 0.02));
  ctx.lineWidth = 1.5;
  ctx.globalAlpha = alpha * 0.55;
  ctx.beginPath();
  ctx.moveTo(w / 2 - cross, h / 2);
  ctx.lineTo(w / 2 + cross, h / 2);
  ctx.moveTo(w / 2, h / 2 - cross);
  ctx.lineTo(w / 2, h / 2 + cross);
  ctx.stroke();

  // Top-left REC blinking dot + SHOT label
  ctx.globalAlpha = alpha;
  const fs = Math.max(10, Math.round(minD * 0.028));
  const recOn = Math.floor(elapsed * 2.5) % 2 === 0;
  ctx.fillStyle = recOn ? "#E11D48" : "rgba(225,29,72,0.35)";
  ctx.beginPath();
  ctx.arc(pad + fs * 0.9, pad + fs * 0.95, fs * 0.34, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = `700 ${fs}px ${MONO_FONT}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#FFFFFF";
  ctx.fillText(item.subtitle || "REC · 24FPS", pad + fs * 1.55, pad + fs * 0.95);

  ctx.textAlign = "right";
  ctx.fillStyle = accentHex;
  ctx.fillText(item.title || "SHOT 04", w - pad - fs * 0.6, pad + fs * 0.95);
  ctx.restore();
}

/** Angled monochrome-to-vibrant color wipe sweeping across the frame. */
function drawColorRevealOverlay(
  ctx: CanvasRenderingContext2D,
  item: MotionGraphicItem,
  w: number,
  h: number,
  elapsed: number,
  remaining: number,
  theme: MotionThemePalette
): void {
  const dur = Math.max(1.2, item.end - item.start);
  const exit = fadeOutTail(remaining, 0.25);
  const wipeP = easeOutExpo(Math.max(0, (elapsed - 0.18) / Math.min(1.1, dur * 0.52)));
  const alpha = clamp01(elapsed / 0.15) * exit;
  if (alpha <= 0.01) return;

  // Draw crisp angled B&W desaturation mask shrinking away from left->right
  const sweepX = w * wipeP;
  const skew = Math.min(w * 0.16, h * 0.16);
  const accentHex = theme.accent.startsWith("#") ? theme.accent : "#F4E84A";

  ctx.save();
  ctx.globalAlpha = alpha;
  if (wipeP < 0.995) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(sweepX + skew, 0);
    ctx.lineTo(w, 0);
    ctx.lineTo(w, h);
    ctx.lineTo(sweepX - skew, h);
    ctx.closePath();
    ctx.clip();
    // High-contrast monochrome film overlay via saturation blend
    ctx.fillStyle = "rgba(18, 18, 22, 0.85)";
    ctx.globalCompositeOperation = "saturation";
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "rgba(0, 0, 0, 0.14)";
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    // Glowing diagonal wipe divider line
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = Math.max(3, Math.round(Math.min(w, h) * 0.008));
    ctx.shadowColor = accentHex;
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.moveTo(sweepX + skew, 0);
    ctx.lineTo(sweepX - skew, h);
    ctx.stroke();
  }

  // Subtle corner tag
  if (elapsed > 0.25 && elapsed < dur - 0.25) {
    const fs = Math.max(10, Math.round(Math.min(w, h) * 0.028));
    ctx.shadowBlur = 4;
    ctx.font = `800 ${fs}px ${MONO_FONT}`;
    ctx.fillStyle = accentHex;
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillText((item.title || "COLOR REVEAL").toUpperCase(), w * 0.05, h * 0.92);
  }
  ctx.restore();
}

/** Giant angled rubber stamp (PASS / TRUE / WRONG / STOP / 100%) slamming with spring overshoot. */
function drawStampVerdict(
  ctx: CanvasRenderingContext2D,
  item: MotionGraphicItem,
  w: number,
  h: number,
  elapsed: number,
  remaining: number,
  theme: MotionThemePalette
): void {
  const exit = fadeOutTail(remaining, 0.22);
  const slamT = Math.max(0, elapsed - 0.04);
  const sp = spring(slamT, { stiffness: 420, damping: 18, mass: 1 });
  const alpha = clamp01(slamT / 0.08) * exit;
  if (alpha <= 0.01) return;

  const minD = Math.min(w, h);
  const label = (item.title || "TRUE").toUpperCase().slice(0, 12);
  const isNegative = /^(WRONG|NO|STOP|FAKE|FAIL|MYTH|SCAM)$/i.test(label);
  const isPositive = /^(TRUE|PASS|YES|WIN|REAL|100%|PROVEN)$/i.test(label);
  const stampColor = isNegative ? "#E11D48" : isPositive ? "#10B981" : theme.accent.startsWith("#") ? theme.accent : "#F4E84A";

  // Slam scale starts huge (2.1x) and snaps down to 1.0x with elastic overshoot
  const scale = Math.max(0.92, 2.1 - 1.1 * sp);
  const fs = fitFontSize(ctx, label, w * 0.64, Math.round(minD * 0.16), 24, (f) => `900 ${f}px ${TITLE_FONT}`);
  ctx.save();
  ctx.globalAlpha = alpha * 0.95;
  ctx.translate(w / 2, h * 0.48);
  ctx.rotate(-0.14);
  ctx.scale(scale, scale);

  ctx.font = `900 ${fs}px ${TITLE_FONT}`;
  const tw = ctx.measureText(label).width;
  const bw = tw + fs * 0.72;
  const bh = fs * 1.38;
  const borderW = Math.max(4, Math.round(fs * 0.09));

  // Translucent dark backing plate for razor legibility over busy video
  ctx.fillStyle = "rgba(12, 12, 14, 0.56)";
  roundRect(ctx, -bw / 2, -bh / 2, bw, bh, Math.max(8, fs * 0.14));
  ctx.fill();

  ctx.strokeStyle = stampColor;
  ctx.lineWidth = borderW;
  roundRect(ctx, -bw / 2, -bh / 2, bw, bh, Math.max(8, fs * 0.14));
  ctx.stroke();

  ctx.lineWidth = Math.max(1.5, borderW * 0.35);
  roundRect(ctx, -bw / 2 + borderW * 1.1, -bh / 2 + borderW * 1.1, bw - borderW * 2.2, bh - borderW * 2.2, Math.max(5, fs * 0.1));
  ctx.stroke();

  ctx.fillStyle = stampColor;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, 0, fs * 0.04);
  ctx.restore();
}

/** 4-6 sleek mini cards popping around speaker's left & right shoulders (never covering face center). */
function drawOrbitCards(
  ctx: CanvasRenderingContext2D,
  item: MotionGraphicItem,
  w: number,
  h: number,
  elapsed: number,
  remaining: number,
  theme: MotionThemePalette
): void {
  const labels = (item.steps && item.steps.length >= 2 ? item.steps : ["Fast Hook", "Clear Audio", "Smart Cuts", "Pro Color"]).slice(0, 6);
  const exit = fadeOutTail(remaining, 0.24);
  if (exit <= 0.01) return;

  const isVertical = h > w;
  const minD = Math.min(w, h);
  const slots: Array<{ x: number; y: number; side: "left" | "right" }> = isVertical
    ? [
        { x: w * 0.22, y: h * 0.20, side: "left" },
        { x: w * 0.78, y: h * 0.24, side: "right" },
        { x: w * 0.20, y: h * 0.42, side: "left" },
        { x: w * 0.80, y: h * 0.46, side: "right" },
        { x: w * 0.22, y: h * 0.62, side: "left" },
        { x: w * 0.78, y: h * 0.65, side: "right" },
      ]
    : [
        { x: w * 0.15, y: h * 0.26, side: "left" },
        { x: w * 0.85, y: h * 0.26, side: "right" },
        { x: w * 0.14, y: h * 0.50, side: "left" },
        { x: w * 0.86, y: h * 0.50, side: "right" },
        { x: w * 0.16, y: h * 0.73, side: "left" },
        { x: w * 0.84, y: h * 0.73, side: "right" },
      ];

  const cardFs = Math.max(10, Math.round(minD * (isVertical ? 0.036 : 0.034)));
  ctx.save();
  labels.forEach((lbl, idx) => {
    const sp = stagger(elapsed, idx, 0.11, 0.34);
    if (sp <= 0.01) return;
    const slot = slots[idx % slots.length];
    const drift = Math.sin(elapsed * 2.2 + idx * 1.4) * 4;
    const sc = 0.72 + 0.28 * Math.min(1.08, sp);
    const pushX = (1 - Math.min(1, sp)) * (slot.side === "left" ? -28 : 28);

    ctx.save();
    ctx.globalAlpha = clamp01(sp) * exit;
    ctx.translate(slot.x + pushX, slot.y + drift);
    ctx.scale(sc, sc);

    ctx.font = `800 ${cardFs}px ${BODY_FONT}`;
    const maxCW = w * (isVertical ? 0.36 : 0.24);
    const safeText = truncateToWidth(ctx, lbl, maxCW - cardFs * 1.6);
    const cw = Math.min(maxCW, ctx.measureText(safeText).width + cardFs * 2.1);
    const ch = cardFs * 2.15;

    ctx.shadowColor = "rgba(0,0,0,0.36)";
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 5;
    ctx.fillStyle = theme.isLight ? "rgba(255,255,255,0.94)" : "rgba(20,22,30,0.88)";
    roundRect(ctx, -cw / 2, -ch / 2, cw, ch, ch * 0.36);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    ctx.strokeStyle = idx % 2 === 0 ? theme.accent : theme.border;
    ctx.lineWidth = 1.5;
    roundRect(ctx, -cw / 2, -ch / 2, cw, ch, ch * 0.36);
    ctx.stroke();

    // Accent dot marker
    ctx.fillStyle = theme.accent.startsWith("#") ? theme.accent : "#F4E84A";
    ctx.beginPath();
    ctx.arc(-cw / 2 + cardFs * 0.78, 0, Math.max(3, cardFs * 0.22), 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = theme.text;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(safeText, -cw / 2 + cardFs * 1.32, 0.5);
    ctx.restore();
  });
  ctx.restore();
}

/**
 * Frosted-glass iOS/macOS style notification banner sliding in from the top third
 * with spring bounce — overlays cleanly without blocking the speaker's face.
 */
function drawNotificationPop(
  ctx: CanvasRenderingContext2D,
  item: MotionGraphicItem,
  rect: MotionRect,
  elapsed: number,
  remaining: number,
  theme: MotionThemePalette,
  selected: boolean
): void {
  const enter = spring(elapsed, { stiffness: 310, damping: 18, mass: 1 });
  const exit = fadeOutTail(remaining, 0.22);
  const alpha = clamp01(enter) * exit;
  if (alpha <= 0.01) return;

  const { x, y, w, h } = rect;
  const slideY = (1 - enter) * -(h + 24) - (1 - exit) * (h * 0.5);
  const radius = Math.max(12, Math.round(h * 0.24));

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(0, slideY);

  ctx.shadowColor = "rgba(0,0,0,0.34)";
  ctx.shadowBlur = Math.max(14, Math.round(h * 0.28));
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = theme.isLight ? "rgba(255, 255, 255, 0.90)" : "rgba(18, 22, 32, 0.86)";
  roundRect(ctx, x, y, w, h, radius);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  ctx.strokeStyle = theme.isLight ? "rgba(17,17,17,0.12)" : "rgba(255,255,255,0.16)";
  ctx.lineWidth = 1.25;
  roundRect(ctx, x, y, w, h, radius);
  ctx.stroke();

  const pad = Math.max(10, Math.round(h * 0.18));
  const iconSize = h - pad * 2;
  ctx.fillStyle = theme.accent;
  roundRect(ctx, x + pad, y + pad, iconSize, iconSize, Math.max(7, Math.round(iconSize * 0.24)));
  ctx.fill();

  const icx = x + pad + iconSize / 2;
  const icy = y + pad + iconSize / 2;
  const br = iconSize * 0.26;
  ctx.strokeStyle = theme.accentText;
  ctx.lineWidth = Math.max(1.6, iconSize * 0.065);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.arc(icx, icy - br * 0.18, br * 0.68, Math.PI, 0, false);
  ctx.lineTo(icx + br * 0.9, icy + br * 0.68);
  ctx.lineTo(icx - br * 0.9, icy + br * 0.68);
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(icx, icy + br * 0.92, br * 0.18, 0, Math.PI * 2);
  ctx.fillStyle = theme.accentText;
  ctx.fill();

  const tx = x + pad + iconSize + Math.max(10, Math.round(h * 0.18));
  const rightPad = pad + Math.round(h * 0.56);
  const maxTW = Math.max(40, x + w - tx - rightPad);

  const titleFs = Math.max(10, Math.round(h * 0.24));
  ctx.font = `800 ${titleFs}px ${TITLE_FONT}`;
  ctx.fillStyle = theme.text;
  ctx.textAlign = "left";
  ctx.textBaseline = item.subtitle ? "bottom" : "middle";
  ctx.fillText(truncateToWidth(ctx, item.title, maxTW), tx, item.subtitle ? y + h * 0.49 : y + h / 2);

  if (item.subtitle) {
    const subFs = Math.max(9, Math.round(h * 0.185));
    ctx.font = `500 ${subFs}px ${BODY_FONT}`;
    ctx.fillStyle = theme.muted;
    ctx.textBaseline = "top";
    ctx.fillText(truncateToWidth(ctx, item.subtitle, maxTW + Math.round(h * 0.36)), tx, y + h * 0.53);
  }

  ctx.font = `600 ${Math.max(8, Math.round(h * 0.165))}px ${MONO_FONT}`;
  ctx.fillStyle = theme.muted;
  ctx.textAlign = "right";
  ctx.textBaseline = "top";
  ctx.fillText("now", x + w - pad, y + pad + 2);

  if (selected) {
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = theme.accent;
    roundRect(ctx, x - 3, y - 3, w + 6, h + 6, radius + 3);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}
