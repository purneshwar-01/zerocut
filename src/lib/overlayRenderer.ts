/* Unified Retention & Video Overlay Renderer (Phase 3).
   Single source of truth shared by BOTH live StudioPlayer preview AND
   WebCodecs MP4 Canvas export so preview matches export 1:1.

   - Kinetic word-by-word captions across Clean / Karaoke / Pop / Minimal
   - Full English + Hindi + Hinglish support (dynamically loads Noto Sans Devanagari
     ONLY when Devanagari characters appear — index.html / src/index.css stay untouched)
   - Smart center-subject Auto-Reframe (Original, 9:16, 1:1, 16:9) + horizontal offset
   - Smooth ease-in/out auto punch-in zooms (AI zoom_points or every 4s)
   - 3-second top Hook Banner
   - Reels/Shorts safe-zone positioning & guide geometry
   - Subtle Free-tier corner watermark ("ZeroCut") */

import type {
  AIWordTimestamp,
  AIZoomPoint,
  BrandFontWeight,
  BrollClip,
  CaptionCue,
  CaptionPos,
  CaptionStyleName,
  KeepSegment,
  Settings,
} from "./types";
import { normalizeCaptionPos } from "./types";

const DEVANAGARI_RE = /[\u0900-\u097F]/;
const NOTO_CSS_ID = "zerocut-noto-devanagari";
const NOTO_CSS_URL =
  "https://fonts.googleapis.com/css2?family=Noto+Sans+Devanagari:wght@400;700;900&display=swap";

let devanagariPromise: Promise<void> | null = null;

export function hasDevanagari(text: string): boolean {
  return DEVANAGARI_RE.test(text);
}

/** Lazily load Noto Sans Devanagari ONLY when Hindi/Devanagari captions are present. */
export function ensureDevanagariFont(sampleText: string): Promise<void> {
  if (!hasDevanagari(sampleText)) return Promise.resolve();
  if (devanagariPromise) return devanagariPromise;

  devanagariPromise = new Promise<void>((resolve) => {
    try {
      if (typeof document === "undefined") return resolve();
      if (!document.getElementById(NOTO_CSS_ID)) {
        const link = document.createElement("link");
        link.id = NOTO_CSS_ID;
        link.rel = "stylesheet";
        link.href = NOTO_CSS_URL;
        document.head.appendChild(link);
      }
      if ("fonts" in document && typeof document.fonts.load === "function") {
        void Promise.allSettled([
          document.fonts.load('700 40px "Noto Sans Devanagari"'),
          document.fonts.load('900 40px "Noto Sans Devanagari"'),
        ]).then(() => resolve());
      } else {
        resolve();
      }
    } catch {
      resolve();
    }
  });
  return devanagariPromise;
}

export function fontWeightNumber(w: BrandFontWeight | undefined): number {
  if (w === "normal") return 500;
  if (w === "black") return 900;
  return 700;
}

export function captionFontFamily(text: string): string {
  return hasDevanagari(text)
    ? '"Noto Sans Devanagari", "Inter", system-ui, sans-serif'
    : '"Inter", "Noto Sans Devanagari", system-ui, sans-serif';
}

/* ---------- Aspect ratio & Smart Auto-Reframe ---------- */

export interface CropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export function getOutputDims(
  srcW: number,
  srcH: number,
  ratio: Settings["ratio"],
  maxEdge = 1280
): { w: number; h: number } {
  const safeW = Math.max(2, srcW || 1280);
  const safeH = Math.max(2, srcH || 720);

  let targetW = safeW;
  let targetH = safeH;

  if (ratio !== "original") {
    const r = ratio === "9:16" ? 9 / 16 : ratio === "1:1" ? 1 : 16 / 9;
    if (safeW / safeH > r) {
      targetW = safeH * r;
      targetH = safeH;
    } else {
      targetW = safeW;
      targetH = safeW / r;
    }
  }

  // Cap largest dimension to keep encoding fast & low-RAM on 4GB devices
  const maxDim = Math.max(targetW, targetH);
  if (maxDim > maxEdge) {
    const scale = maxEdge / maxDim;
    targetW *= scale;
    targetH *= scale;
  }

  const w = Math.max(2, Math.floor(targetW / 2) * 2);
  const h = Math.max(2, Math.floor(targetH / 2) * 2);
  return { w, h };
}

/** Smart center-subject crop with manual horizontal focus offset (-1..1). */
export function getCropRect(
  srcW: number,
  srcH: number,
  ratio: Settings["ratio"],
  offsetX = 0
): CropRect {
  if (ratio === "original" || srcW <= 0 || srcH <= 0) {
    return { sx: 0, sy: 0, sw: Math.max(1, srcW), sh: Math.max(1, srcH) };
  }
  const r = ratio === "9:16" ? 9 / 16 : ratio === "1:1" ? 1 : 16 / 9;
  let sw = srcW;
  let sh = srcH;
  if (srcW / srcH > r) {
    sw = srcH * r;
    sh = srcH;
  } else {
    sw = srcW;
    sh = srcW / r;
  }
  const slackX = Math.max(0, srcW - sw);
  const clampedOffset = Math.max(-1, Math.min(1, offsetX));
  const sx = slackX * (0.5 + clampedOffset * 0.5);
  const sy = Math.max(0, (srcH - sh) / 2);
  return { sx, sy, sw, sh };
}

/* ---------- Timeline mapping helper ---------- */

export function mapSourceToOutputTime(sourceTime: number, keeps: KeepSegment[]): number {
  let acc = 0;
  for (const k of keeps) {
    if (k.end <= sourceTime) {
      acc += k.end - k.start;
    } else if (k.start < sourceTime) {
      acc += sourceTime - k.start;
      break;
    } else {
      break;
    }
  }
  return acc;
}

export function getOutputDuration(keeps: KeepSegment[]): number {
  let total = 0;
  for (const k of keeps) total += Math.max(0, k.end - k.start);
  return total;
}

/* ---------- Auto Punch-In Zooms ---------- */

function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

export interface ZoomEvent {
  start: number; // output timeline seconds
  duration: number;
  scale: number;
}

export function buildZoomEvents(
  settings: Settings,
  aiZoomPoints: AIZoomPoint[],
  keeps: KeepSegment[]
): ZoomEvent[] {
  if (!settings.autoZoomEnabled) return [];
  const intensity = Math.max(1.02, Math.min(1.3, settings.autoZoomIntensity || 1.12));
  const outDur = getOutputDuration(keeps);
  const events: ZoomEvent[] = [];

  if (aiZoomPoints.length > 0 && !settings.autoZoomEvery4s) {
    for (const z of aiZoomPoints) {
      const outStart = mapSourceToOutputTime(z.time, keeps);
      const scale = z.scale > 1.01 ? Math.min(1.3, Math.max(intensity * 0.96, z.scale)) : intensity;
      events.push({ start: outStart, duration: Math.max(1.0, Math.min(4.5, z.duration || 2.0)), scale });
    }
  } else if (settings.autoZoomEvery4s || aiZoomPoints.length === 0) {
    // Periodic punch-in zoom every 4 seconds when enabled
    if (settings.autoZoomEvery4s) {
      for (let t = 3.2; t < outDur - 0.8; t += 4.0) {
        events.push({ start: t, duration: 2.0, scale: intensity });
      }
    }
  }

  return events.sort((a, b) => a.start - b.start);
}

/** Returns smooth current scale factor (1.0 when idle, eased toward target inside zoom windows). */
export function evaluateZoomScale(outputTime: number, events: ZoomEvent[]): number {
  let maxScale = 1;
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (outputTime >= ev.start && outputTime <= ev.start + ev.duration) {
      const elapsed = outputTime - ev.start;
      const rampIn = Math.min(0.28, ev.duration * 0.25);
      const rampOut = Math.min(0.32, ev.duration * 0.25);
      let envelope = 1;
      if (elapsed < rampIn) envelope = easeInOutCubic(elapsed / rampIn);
      else if (elapsed > ev.duration - rampOut) {
        envelope = easeInOutCubic((ev.duration - elapsed) / rampOut);
      }
      const s = 1 + (ev.scale - 1) * envelope;
      if (s > maxScale) maxScale = s;
    }
  }
  return maxScale;
}

/* ---------- 3-Second Top Hook Banner ---------- */

export function getActiveHookText(
  outputTime: number,
  settings: Settings,
  aiHookText?: string
): string | null {
  if (!settings.hookEnabled) return null;
  if (outputTime < 0 || outputTime >= 3.0) return null;
  const text = (settings.hookText || aiHookText || "").trim();
  return text || null;
}

/* ---------- Kinetic Word-by-Word Caption Resolution ---------- */

export interface ActiveCaptionState {
  cue: CaptionCue;
  words: AIWordTimestamp[];
  activeWordIndex: number;
}

export function resolveActiveCaption(
  sourceTime: number,
  cues: CaptionCue[]
): ActiveCaptionState | null {
  const cue = cues.find((c) => sourceTime >= c.start && sourceTime < c.end);
  if (!cue || !cue.text.trim()) return null;

  let words: AIWordTimestamp[];
  if (cue.words && cue.words.length > 0) {
    words = cue.words;
  } else {
    // Graceful uniform interpolation fallback for SRT/segment cues without word timestamps
    const tokens = cue.text.trim().split(/\s+/).filter(Boolean);
    const dur = Math.max(0.2, cue.end - cue.start);
    const per = dur / Math.max(1, tokens.length);
    words = tokens.map((word, idx) => ({
      word,
      start: cue.start + idx * per,
      end: cue.start + (idx + 1) * per,
    }));
  }

  let activeWordIndex = 0;
  for (let i = 0; i < words.length; i++) {
    if (sourceTime >= words[i].start) activeWordIndex = i;
    else break;
  }

  // Keep kinetic captions crisp: max 4 words visible per chunk around the active word.
  const MAX_CHUNK = 4;
  if (words.length > MAX_CHUNK) {
    const chunkIdx = Math.floor(activeWordIndex / MAX_CHUNK);
    const startIdx = chunkIdx * MAX_CHUNK;
    const chunkWords = words.slice(startIdx, startIdx + MAX_CHUNK);
    return {
      cue,
      words: chunkWords,
      activeWordIndex: Math.max(0, Math.min(chunkWords.length - 1, activeWordIndex - startIdx)),
    };
  }
  return { cue, words, activeWordIndex };
}

/* ---------- Safe-Zone Geometry ---------- */

export function captionAnchorCoords(pos: CaptionPos | unknown): { x: number; y: number } {
  return normalizeCaptionPos(pos);
}

/* ---------- Unified Canvas 2D Frame Renderer (used by WebCodecs Export) ---------- */

export interface ActiveBrollFrame {
  clip: BrollClip;
  media: HTMLVideoElement | HTMLImageElement;
  localTime: number;
}

export interface RenderFrameParams {
  sourceTime: number;
  outputTime: number;
  settings: Settings;
  cues: CaptionCue[];
  zoomEvents: ZoomEvent[];
  aiHookText?: string;
  showWatermark: boolean;
  activeBroll?: ActiveBrollFrame | null;
}

function drawMediaCover(
  ctx: CanvasRenderingContext2D,
  media: HTMLVideoElement | HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  zoom = 1
): void {
  const mw = media instanceof HTMLVideoElement ? media.videoWidth : media.naturalWidth;
  const mh = media instanceof HTMLVideoElement ? media.videoHeight : media.naturalHeight;
  if (mw <= 0 || mh <= 0) return;

  const srcAspect = mw / mh;
  const dstAspect = dw / dh;
  let sw = mw;
  let sh = mh;
  let sx = 0;
  let sy = 0;
  if (srcAspect > dstAspect) {
    sw = mh * dstAspect;
    sx = (mw - sw) / 2;
  } else if (srcAspect < dstAspect) {
    sh = mw / dstAspect;
    sy = (mh - sh) / 2;
  }

  ctx.save();
  if (zoom > 1.001) {
    ctx.translate(dx + dw / 2, dy + dh / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-(dx + dw / 2), -(dy + dh / 2));
  }
  ctx.drawImage(media, sx, sy, sw, sh, dx, dy, dw, dh);
  ctx.restore();
}

function drawBrollOverlay(
  ctx: CanvasRenderingContext2D,
  outW: number,
  outH: number,
  active: ActiveBrollFrame
): void {
  const { clip, media, localTime } = active;
  const dur = Math.max(0.5, clip.end - clip.start);
  const progress = Math.max(0, Math.min(1, localTime / dur));
  const imgZoom = clip.mediaType === "image" ? 1 + progress * 0.07 : 1;

  if (clip.layout === "card") {
    let cardW = Math.round(outW * 0.74);
    let cardH = Math.round((cardW * 9) / 16);
    const maxCardH = Math.round(outH * 0.42);
    if (cardH > maxCardH) {
      cardH = maxCardH;
      cardW = Math.round((cardH * 16) / 9);
    }
    const cardX = Math.round((outW - cardW) / 2);
    const cardY = Math.round(outH * 0.1);
    const radius = Math.max(10, Math.round(Math.min(cardW, cardH) * 0.06));

    ctx.save();
    // Hard Paper & Ink offset shadow
    ctx.fillStyle = "#171410";
    roundRectPath(ctx, cardX + 4, cardY + 4, cardW, cardH, radius);
    ctx.fill();

    ctx.save();
    roundRectPath(ctx, cardX, cardY, cardW, cardH, radius);
    ctx.clip();
    drawMediaCover(ctx, media, cardX, cardY, cardW, cardH, imgZoom);
    ctx.restore();

    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#171410";
    roundRectPath(ctx, cardX, cardY, cardW, cardH, radius);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Full-screen B-roll cutaway
  ctx.save();
  drawMediaCover(ctx, media, 0, 0, outW, outH, imgZoom);
  ctx.restore();
}

export function renderVideoFrame(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  outW: number,
  outH: number,
  params: RenderFrameParams
): void {
  const { sourceTime, outputTime, settings, cues, zoomEvents, aiHookText, showWatermark, activeBroll } = params;

  ctx.save();
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, outW, outH);

  // 1) Smart Auto-Reframe Crop + Smooth Auto Punch-In Zoom
  const crop = getCropRect(
    video.videoWidth || outW,
    video.videoHeight || outH,
    settings.ratio,
    settings.reframeOffsetX
  );
  const zoom = evaluateZoomScale(outputTime, zoomEvents);

  if (zoom > 1.001) {
    ctx.translate(outW / 2, outH / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-outW / 2, -outH / 2);
  }
  ctx.drawImage(video, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, outW, outH);
  ctx.restore();

  // 1b) Active B-Roll Cutaway / Floating Card (drawn below captions & watermark)
  if (activeBroll) {
    drawBrollOverlay(ctx, outW, outH, activeBroll);
  }

  // 2) 3-Second Top Hook Banner (only when user manually enables it — sleek translucent pill)
  const hook = getActiveHookText(outputTime, settings, aiHookText);
  if (hook) {
    drawHookBanner(ctx, outW, outH, hook, settings.ratio, outputTime);
  }

  // 3) Kinetic Word-by-Word Caption (EN / HI / Hinglish)
  const cap = resolveActiveCaption(sourceTime, cues);
  if (cap) {
    drawKineticCaption(
      ctx,
      outW,
      outH,
      cap,
      settings.captionStyle,
      settings.captionPos,
      settings.captionSize,
      settings.brandAccent,
      settings.brandFontWeight,
      settings.ratio
    );
  }

  // 4) Subtle Free-Tier Corner Watermark ("ZeroCut")
  if (showWatermark) {
    drawWatermark(ctx, outW, outH);
  }
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  words: AIWordTimestamp[],
  maxWidth: number
): Array<{ indices: number[]; width: number }> {
  const spaceW = ctx.measureText(" ").width;
  const lines: Array<{ indices: number[]; width: number }> = [];
  let curIndices: number[] = [];
  let curWidth = 0;

  for (let i = 0; i < words.length; i++) {
    const ww = ctx.measureText(words[i].word).width;
    const nextW = curIndices.length === 0 ? ww : curWidth + spaceW + ww;
    if (curIndices.length > 0 && nextW > maxWidth) {
      lines.push({ indices: curIndices, width: curWidth });
      curIndices = [i];
      curWidth = ww;
    } else {
      curIndices.push(i);
      curWidth = nextW;
    }
  }
  if (curIndices.length > 0) lines.push({ indices: curIndices, width: curWidth });
  return lines;
}

function roundRectPath(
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

function drawKineticCaption(
  ctx: CanvasRenderingContext2D,
  outW: number,
  outH: number,
  cap: ActiveCaptionState,
  style: CaptionStyleName,
  pos: CaptionPos,
  sizePct: number,
  accent: string,
  weightPref: BrandFontWeight,
  ratio: Settings["ratio"]
): void {
  const rawText = cap.words.map((w) => w.word).join(" ");
  const isPop = style === "pop";
  const fontSize = Math.max(18, Math.round((sizePct / 100) * outH * 0.78));
  const weight = isPop ? 900 : fontWeightNumber(weightPref);
  const family = captionFontFamily(rawText);
  const displayWords = isPop
    ? cap.words.map((w) => ({ ...w, word: w.word.toUpperCase() }))
    : cap.words;

  ctx.save();
  ctx.font = `${weight} ${fontSize}px ${family}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";

  // Keep caption well inside safe horizontal bounds around user's normalized anchor
  const anchor = normalizeCaptionPos(pos);
  const maxWidth = outW * (ratio === "9:16" ? 0.78 : 0.84);
  const lines = wrapLines(ctx, displayWords, maxWidth);
  const lineHeight = fontSize * 1.28;
  const totalH = lines.length * lineHeight;
  const centerY = outH * anchor.y;
  const startY = centerY - totalH / 2 + lineHeight / 2;
  const centerX = outW * anchor.x;
  const spaceW = ctx.measureText(" ").width;

  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    let x = centerX - line.width / 2;
    const y = startY + li * lineHeight;

    for (let k = 0; k < line.indices.length; k++) {
      const idx = line.indices[k];
      const w = displayWords[idx].word;
      const ww = ctx.measureText(w).width;
      const isActive = idx === cap.activeWordIndex;

      if (style === "karaoke" && isActive) {
        ctx.fillStyle = accent;
        roundRectPath(ctx, x - fontSize * 0.18, y - fontSize * 0.62, ww + fontSize * 0.36, fontSize * 1.24, fontSize * 0.25);
        ctx.fill();
        ctx.fillStyle = "#171410";
        ctx.fillText(w, x, y);
      } else if (style === "pop") {
        ctx.save();
        if (isActive) {
          ctx.translate(x + ww / 2, y);
          ctx.scale(1.08, 1.08);
          ctx.translate(-(x + ww / 2), -y);
        }
        ctx.lineJoin = "round";
        ctx.lineWidth = Math.max(3, fontSize * 0.14);
        ctx.strokeStyle = "#171410";
        ctx.strokeText(w, x, y);
        ctx.fillStyle = isActive ? accent : "#faf7ee";
        ctx.fillText(w, x, y);
        ctx.restore();
      } else if (style === "clean") {
        // Backgroundless high-contrast kinetic text: crisp dark stroke + subtle drop shadow
        ctx.save();
        ctx.lineJoin = "round";
        ctx.lineWidth = Math.max(3, fontSize * 0.13);
        ctx.strokeStyle = "rgba(17, 14, 10, 0.92)";
        ctx.shadowColor = "rgba(0, 0, 0, 0.72)";
        ctx.shadowBlur = Math.max(3, fontSize * 0.14);
        ctx.shadowOffsetY = 2;
        ctx.strokeText(w, x, y);
        ctx.fillStyle = isActive ? accent : "#faf7ee";
        ctx.fillText(w, x, y);
        ctx.restore();
      } else {
        // minimal
        ctx.shadowColor = "rgba(0,0,0,0.92)";
        ctx.shadowBlur = Math.max(4, fontSize * 0.18);
        ctx.shadowOffsetY = 2;
        ctx.fillStyle = isActive ? accent : "#ffffff";
        ctx.fillText(w, x, y);
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
      }

      x += ww + spaceW;
    }
  }
  ctx.restore();
}

function drawHookBanner(
  ctx: CanvasRenderingContext2D,
  outW: number,
  outH: number,
  text: string,
  ratio: Settings["ratio"],
  outputTime: number
): void {
  const alpha = outputTime > 2.65 ? Math.max(0, (3.0 - outputTime) / 0.35) : Math.min(1, outputTime / 0.18);
  const fontSize = Math.max(14, Math.round(outH * (ratio === "9:16" ? 0.025 : 0.032)));
  const family = captionFontFamily(text);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `700 ${fontSize}px ${family}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";

  // Keep hook banner strictly a compact 1-line translucent dark pill near top safe margin
  const maxTextW = outW * 0.8;
  let label = text.trim();
  if (ctx.measureText(label).width > maxTextW) {
    while (label.length > 4 && ctx.measureText(`${label}…`).width > maxTextW) {
      label = label.slice(0, -1).trimEnd();
    }
    label = `${label}…`;
  }

  const textW = ctx.measureText(label).width;
  const padX = fontSize * 0.9;
  const padY = fontSize * 0.42;
  const boxW = textW + padX * 2;
  const boxH = fontSize + padY * 2;
  const topY = Math.round(outH * (ratio === "9:16" ? 0.065 : 0.045));
  const boxX = (outW - boxW) / 2;

  ctx.fillStyle = "rgba(23, 20, 16, 0.78)";
  roundRectPath(ctx, boxX, topY, boxW, boxH, boxH / 2);
  ctx.fill();

  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(250, 247, 238, 0.24)";
  roundRectPath(ctx, boxX, topY, boxW, boxH, boxH / 2);
  ctx.stroke();

  ctx.fillStyle = "#faf7ee";
  ctx.fillText(label, outW / 2, topY + boxH / 2 + 0.5);
  ctx.restore();
}

function drawWatermark(ctx: CanvasRenderingContext2D, outW: number, outH: number): void {
  const fs = Math.max(12, Math.round(outH * 0.02));
  const pad = Math.round(outW * 0.028);
  ctx.save();
  ctx.globalAlpha = 0.6;
  ctx.font = `700 ${fs}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.textBaseline = "bottom";
  ctx.textAlign = "right";
  const label = "ZeroCut";
  const tw = ctx.measureText(label).width;
  ctx.fillStyle = "rgba(23, 20, 16, 0.55)";
  roundRectPath(ctx, outW - pad - tw - 12, outH - pad - fs - 8, tw + 16, fs + 10, 6);
  ctx.fill();
  ctx.fillStyle = "#faf7ee";
  ctx.fillText(label, outW - pad - 4, outH - pad - 2);
  ctx.restore();
}
