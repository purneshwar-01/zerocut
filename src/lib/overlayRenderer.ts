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
  CameraAngle,
  CameraSegment,
  CaptionAnimationStyle,
  CaptionCue,
  CaptionPos,
  CaptionTemplateId,
  FaceProfile,
  KeepSegment,
  MotionGraphicItem,
  Settings,
  VideoEffectItem,
} from "./types";
import { normalizeCaptionPos } from "./types";
import { applyVideoEffectsOnCanvas, getEffectZoomScale } from "./effects";
import { normalizeEmphasisToken } from "./captionTemplates";
import {
  getActiveStampShake,
  hasActiveBehindWaveMotion,
  renderBehindWaveOnCanvas,
  renderMotionGraphicsOnCanvas,
  resolveMotionDisplayMode,
} from "./motionGraphics";
import { drawKenBurnsImage } from "./realBroll";
import { getCameraTransformAtTime } from "./virtualCam";
import { evaluateCameraKeyframe } from "./cameraKeyframes";
import { clamp01, easeOutCubic, springIn } from "./motionMath";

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
  cues: CaptionCue[],
  ratio?: Settings["ratio"]
): ActiveCaptionState | null {
  // Perceptual -0.03s lookahead so kinetic word pop lands right on the spoken beat
  const probeTime = sourceTime + 0.03;
  const cue = cues.find((c) => probeTime >= c.start && probeTime < c.end);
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
    if (probeTime >= words[i].start) activeWordIndex = i;
    else break;
  }

  // Crisp balanced chunking: 4 words in 9:16, 6 words in 16:9
  const MAX_CHUNK = ratio === "9:16" ? 4 : 6;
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
  motionGraphics?: MotionGraphicItem[];
  motionAccentColor?: string;
  captionTemplateId?: CaptionTemplateId;
  captionAnimationStyle?: CaptionAnimationStyle;
  emphasisWords?: string[];
  selectedMotionId?: string | null;
  cameraSegments?: CameraSegment[];
  faceProfile?: FaceProfile | null;
  virtualCamEnabled?: boolean;
  personCutoutCanvas?: HTMLCanvasElement | null;
  videoEffects?: VideoEffectItem[];
  effectsEnabled?: boolean;
  maxDuration?: number;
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

function resolveBrollDisplayMode(clip: BrollClip): "fullscreen" | "split" | "pip" {
  if (clip.displayMode) return clip.displayMode;
  return clip.layout === "card" ? "split" : "fullscreen";
}

function drawBrollOverlay(
  ctx: CanvasRenderingContext2D,
  outW: number,
  outH: number,
  active: ActiveBrollFrame,
  accentColor = "#ff5a1f",
  activeSpeakerAngle?: CameraAngle | null
): void {
  const { clip, media, localTime } = active;
  const dur = Math.max(0.5, clip.end - clip.start);
  const progress = Math.max(0, Math.min(1, localTime / dur));
  const mode = resolveBrollDisplayMode(clip);
  const fadeIn = Math.min(1, localTime / 0.35);
  const fadeOut = Math.min(1, Math.max(0, dur - localTime) / 0.35);
  const alpha = Math.max(0, Math.min(1, fadeIn * fadeOut));
  const isImage = media instanceof HTMLImageElement;
  const srcW = isImage ? media.naturalWidth : media.videoWidth;
  const srcH = isImage ? media.naturalHeight : media.videoHeight;
  const panDir = clip.id.length % 2 === 0 ? 1 : -1;
  const drawSlot = (dx: number, dy: number, dw: number, dh: number) => {
    if (isImage && srcW > 0 && srcH > 0) {
      drawKenBurnsImage(ctx, media, srcW, srcH, dx, dy, dw, dh, progress, panDir);
    } else {
      drawMediaCover(ctx, media, dx, dy, dw, dh, 1 + progress * 0.1);
    }
  };

  if (mode === "split") {
    const isVertical = outH > outW;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (isVertical) {
      const splitH = Math.round(outH / 2);
      drawSlot(0, 0, outW, splitH);
      ctx.fillStyle = accentColor;
      ctx.fillRect(0, splitH - 1.5, outW, 3);
    } else {
      // Speaker-aware B-roll split: cover silent listener's half, keep active speaker visible
      const placeOnLeft = activeSpeakerAngle === "speaker_right";
      const splitW = Math.round(outW / 2);
      const sx = placeOnLeft ? 0 : splitW;
      drawSlot(sx, 0, splitW, outH);
      ctx.fillStyle = accentColor;
      ctx.fillRect(placeOnLeft ? splitW - 1.5 : splitW - 1.5, 0, 3, outH);
    }
    ctx.restore();
    return;
  }

  if (mode === "pip") {
    let cardW = Math.round(outW * 0.38);
    let cardH = Math.round((cardW * 9) / 16);
    const maxCardH = Math.round(outH * 0.34);
    if (cardH > maxCardH) {
      cardH = maxCardH;
      cardW = Math.round((cardH * 16) / 9);
    }
    const margin = Math.max(12, Math.round(Math.min(outW, outH) * 0.035));
    const cardX = outW - cardW - margin;
    const cardY = margin;
    const radius = Math.max(8, Math.round(Math.min(cardW, cardH) * 0.08));

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.shadowColor = "rgba(0, 0, 0, 0.5)";
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = "#171410";
    roundRectPath(ctx, cardX, cardY, cardW, cardH, radius);
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.save();
    roundRectPath(ctx, cardX, cardY, cardW, cardH, radius);
    ctx.clip();
    drawSlot(cardX, cardY, cardW, cardH);
    ctx.restore();

    ctx.lineWidth = 2;
    ctx.strokeStyle = "#faf7ee";
    roundRectPath(ctx, cardX, cardY, cardW, cardH, radius);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Full-screen B-roll cutaway with cinematic Ken Burns 1.00x -> 1.12x motion
  ctx.save();
  ctx.globalAlpha = alpha;
  drawSlot(0, 0, outW, outH);
  ctx.restore();
}

export function getVideoEnhanceCssFilter(mode: Settings["videoEnhanceMode"]): string {
  const m = mode ?? "studio_crisp";
  if (m === "off") return "none";
  if (m === "cinema_pop") return "contrast(1.14) saturate(1.15) brightness(1.02)";
  return "contrast(1.09) saturate(1.09) brightness(1.025)";
}

/**
 * Compute live DSLR background bokeh blur radius (0..10px) for the active frame.
 * - "off": always 0
 * - "always_bokeh" / "studio_backdrop": steady 10px
 * - "smart_beats": smoothly ramps 0 -> 10px on emphasis beats, behind_speaker, orbit_cards, stamp_verdict
 */
export function computeActiveBgBlurPx(
  bgBlurMode: Settings["bgBlurMode"],
  sourceTime: number,
  motionGraphics: MotionGraphicItem[] | undefined
): number {
  const mode = bgBlurMode ?? "smart_beats";
  if (mode === "off") return 0;
  if (mode === "always_bokeh" || mode === "studio_backdrop") return 10;
  if (!motionGraphics || motionGraphics.length === 0) return 0;

  let peak = 0;
  for (let i = 0; i < motionGraphics.length; i++) {
    const m = motionGraphics[i];
    const dm = resolveMotionDisplayMode(m);
    const triggers =
      dm === "behind_speaker" ||
      dm === "behind" ||
      m.kind === "orbit_cards" ||
      m.kind === "stamp_verdict" ||
      m.kind === "viewfinder_shot";
    if (!triggers) continue;
    if (sourceTime >= m.start - 0.12 && sourceTime <= m.end + 0.12) {
      const rampIn = clamp01((sourceTime - (m.start - 0.12)) / 0.28);
      const rampOut = clamp01(((m.end + 0.12) - sourceTime) / 0.28);
      const level = Math.min(rampIn, rampOut) * 10;
      if (level > peak) peak = level;
    }
  }
  return Number.isFinite(peak) ? Math.max(0, Math.min(10, peak)) : 0;
}

/**
 * Return true when the active camera frame is a 2-person wide shot.
 * Used to strictly disable heavy per-frame MediaPipe bokeh/masking on wide shots (zero lag).
 */
export function isTwoPersonWideShot(
  sourceTime: number,
  cameraSegments: CameraSegment[] | undefined,
  faceProfile: FaceProfile | null | undefined
): boolean {
  if (!faceProfile || faceProfile.speakerCount < 2) return false;
  if (!cameraSegments || cameraSegments.length === 0) return true;
  const active = cameraSegments.find((c) => sourceTime >= c.start && sourceTime < c.end);
  if (!active) return true;
  return active.angle === "wide" && (active.scale ?? 1) <= 1.2;
}

export function renderVideoFrame(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement | VideoFrame,
  outW: number,
  outH: number,
  params: RenderFrameParams
): void {
  const { sourceTime: rawSrcT, outputTime, settings, cues, zoomEvents, aiHookText, showWatermark, activeBroll } = params;
  const maxDur = params.maxDuration && Number.isFinite(params.maxDuration) && params.maxDuration > 0 ? params.maxDuration : Infinity;
  const sourceTime = Math.max(0, Math.min(maxDur, rawSrcT));
  const atOrPastEnd = sourceTime >= maxDur - 0.02;
  const srcW =
    video instanceof HTMLVideoElement
      ? video.videoWidth || outW
      : video.displayWidth || video.codedWidth || outW;
  const srcH =
    video instanceof HTMLVideoElement
      ? video.videoHeight || outH
      : video.displayHeight || video.codedHeight || outH;
  const videoFilter = getVideoEnhanceCssFilter(settings.videoEnhanceMode);
  const bgBlurMode = settings.bgBlurMode ?? "smart_beats";
  const wideTwoPerson = isTwoPersonWideShot(sourceTime, params.cameraSegments, params.faceProfile);
  const activeCamSeg = params.cameraSegments?.find((c) => sourceTime >= c.start && sourceTime < c.end);
  const activeSpeakerAngle: CameraAngle | null = activeCamSeg?.angle ?? null;
  // Strictly disable DSLR bokeh / segmentation on 2-person wide shots (zero lag, zero ghost/sliced faces)
  const bgBlurPx = wideTwoPerson ? 0 : computeActiveBgBlurPx(bgBlurMode, sourceTime, params.motionGraphics);
  const hasCutoutForBlur = !wideTwoPerson && Boolean(params.personCutoutCanvas && params.personCutoutCanvas.width > 0);
  const shake = getActiveStampShake(params.motionGraphics, sourceTime);
  const kf = evaluateCameraKeyframe(sourceTime, {
    cameraSegments: params.cameraSegments,
    motionGraphics: params.motionGraphics,
    enableHookPush: true,
    enableBreathing: true,
  });

  // Subtle 0.18s horizontal whip-pan smear punch on major motion/B-Roll entry boundaries
  let whipBell = 0;
  if (activeBroll && activeBroll.localTime < 0.18) {
    whipBell = Math.sin((activeBroll.localTime / 0.18) * Math.PI);
  } else if (params.motionGraphics) {
    for (let i = 0; i < params.motionGraphics.length; i++) {
      const m = params.motionGraphics[i];
      const dt = sourceTime - m.start;
      const dm = resolveMotionDisplayMode(m);
      if (dt >= 0 && dt < 0.18 && (dm === "full_screen" || dm === "cutaway" || dm === "split_screen")) {
        whipBell = Math.sin((dt / 0.18) * Math.PI);
        break;
      }
    }
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  ctx.save();
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, outW, outH);

  // Compose base filter (HD clarity + optional DSLR bokeh / focus-rack blur)
  const parts: string[] = [];
  if (videoFilter !== "none") parts.push(videoFilter);
  const totalBlur = hasCutoutForBlur && bgBlurPx > 0.25 ? bgBlurPx : kf.focusRackBlur;
  if (totalBlur > 0.25) parts.push(`blur(${totalBlur.toFixed(1)}px)`);
  if (parts.length > 0) ctx.filter = parts.join(" ");

  // 1) Virtual Multi-Cam crop (priority when enabled) OR Smart Auto-Reframe + Smooth Keyframes + Shake
  const efZoom = getEffectZoomScale(params.videoEffects, sourceTime, params.effectsEnabled !== false);
  const drawBaseVideo = (offsetX = 0, extraScale = 1) => {
    ctx.save();
    if (Math.abs(shake.x) > 0.05 || Math.abs(shake.y) > 0.05 || Math.abs(offsetX) > 0.05) {
      ctx.translate(shake.x + offsetX, shake.y);
    }
    if (Math.abs(shake.rot) > 0.0001) {
      ctx.translate(outW / 2, outH / 2);
      ctx.rotate(shake.rot);
      ctx.translate(-outW / 2, -outH / 2);
    }
    const useVirtualCam =
      Boolean(params.virtualCamEnabled) &&
      Boolean(params.cameraSegments && params.cameraSegments.length > 0);
    if (useVirtualCam) {
      const cam = getCameraTransformAtTime(
        sourceTime,
        params.cameraSegments!,
        srcW,
        srcH,
        outW,
        outH
      );
      const totalZ = efZoom * extraScale * (1 + Math.max(0, kf.scale - 1) * 0.45);
      if (totalZ > 1.001 || Math.abs(kf.panX) > 0.001 || Math.abs(kf.panY) > 0.001) {
        ctx.translate(outW / 2 + kf.panX * outW, outH / 2 + kf.panY * outH);
        ctx.scale(totalZ, totalZ);
        ctx.translate(-outW / 2, -outH / 2);
      }
      ctx.drawImage(video as CanvasImageSource, cam.sx, cam.sy, cam.sw, cam.sh, 0, 0, outW, outH);
    } else {
      const crop = getCropRect(
        srcW,
        srcH,
        settings.ratio,
        settings.reframeOffsetX
      );
      const zoom = Math.max(evaluateZoomScale(outputTime, zoomEvents), kf.scale) * efZoom * extraScale;
      if (zoom > 1.001 || Math.abs(kf.panX) > 0.001 || Math.abs(kf.panY) > 0.001) {
        ctx.translate(outW / 2 + kf.panX * outW, outH / 2 + kf.panY * outH);
        ctx.scale(zoom, zoom);
        ctx.translate(-outW / 2, -outH / 2);
      }
      ctx.drawImage(video as CanvasImageSource, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, outW, outH);
    }
    ctx.restore();
  };

  if (bgBlurMode === "studio_backdrop" && hasCutoutForBlur) {
    // Sleek editorial blurred studio gradient backdrop behind crisp foreground speaker
    const bgGrad = ctx.createRadialGradient(outW * 0.5, outH * 0.35, outW * 0.05, outW * 0.5, outH * 0.5, Math.max(outW, outH) * 0.78);
    bgGrad.addColorStop(0, "#262834");
    bgGrad.addColorStop(1, "#0D0E12");
    ctx.filter = "none";
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, outW, outH);
  } else if (whipBell > 0.14) {
    const smear = whipBell * Math.min(outW, outH) * 0.045;
    const punch = 1 + whipBell * 0.04;
    ctx.globalAlpha = 0.45;
    drawBaseVideo(-smear, punch);
    ctx.globalAlpha = 0.55;
    drawBaseVideo(smear, punch);
    ctx.globalAlpha = 1;
    drawBaseVideo(0, punch);
  } else {
    drawBaseVideo(0, 1);
  }
  ctx.filter = "none";
  ctx.restore();

  // Re-composite razor-sharp foreground speaker cutout over blurred DSLR bokeh / studio backdrop
  if (hasCutoutForBlur && bgBlurPx > 0.25 && params.personCutoutCanvas && !hasActiveBehindWaveMotion(params.motionGraphics, sourceTime)) {
    ctx.drawImage(params.personCutoutCanvas, 0, 0, outW, outH);
  }

  // 1b) Active B-Roll Cutaway / Speaker-Aware Split (drawn below captions & watermark)
  if (activeBroll) {
    drawBrollOverlay(ctx, outW, outH, activeBroll, params.motionAccentColor || settings.brandAccent || "#ff5a1f", activeSpeakerAngle);
  }

  // 1b-fx) Deterministic AI Video Effects & Transitions (flash, film burn, whip, vignette, rgb snap)
  if (params.effectsEnabled !== false && params.videoEffects && params.videoEffects.length > 0) {
    try {
      applyVideoEffectsOnCanvas(ctx, outW, outH, sourceTime, params.videoEffects, true);
    } catch {
      /* never stall frame export */
    }
  }

  // 1c) Behind-Speaker Wave Layer (strictly suppressed at/past video duration to prevent black-tail waves)
  if (!atOrPastEnd && params.motionGraphics && params.motionGraphics.length > 0) {
    const waveActive = hasActiveBehindWaveMotion(params.motionGraphics, sourceTime);
    if (waveActive) {
      const hasCutout = Boolean(params.personCutoutCanvas && params.personCutoutCanvas.width > 0);
      renderBehindWaveOnCanvas(
        ctx,
        outW,
        outH,
        sourceTime,
        params.motionGraphics,
        params.motionAccentColor,
        hasCutout
      );
      if (hasCutout && params.personCutoutCanvas) {
        ctx.drawImage(params.personCutoutCanvas, 0, 0, outW, outH);
      }
    }
  }

  // 2) Active Motion Graphics Layer (face-safe placement, speaker-aware split, clamped to video duration)
  if (!atOrPastEnd && params.motionGraphics && params.motionGraphics.length > 0) {
    renderMotionGraphicsOnCanvas(
      ctx,
      outW,
      outH,
      sourceTime,
      params.motionGraphics,
      params.selectedMotionId,
      wideTwoPerson ? null : params.personCutoutCanvas,
      params.motionAccentColor,
      params.faceProfile,
      activeSpeakerAngle
    );
  }

  // 2b) 3-Second Top Hook Banner (only when user manually enables it — sleek translucent pill)
  const hook = getActiveHookText(outputTime, settings, aiHookText);
  if (hook) {
    drawHookBanner(ctx, outW, outH, hook, settings.ratio, outputTime);
  }

  // 3) 12-Template Kinetic Word-by-Word Caption with Semantic Power-Word Emphasis & Depth Cutout
  const cap = resolveActiveCaption(sourceTime, cues, settings.ratio);
  if (cap) {
    const tplId: CaptionTemplateId =
      params.captionTemplateId ?? settings.captionTemplateId ?? "raj_editorial";
    renderCaptionTemplateOnCanvas(ctx, outW, outH, {
      words: cap.words,
      activeWordIndex: cap.activeWordIndex,
      wordElapsed: Math.max(0, sourceTime - (cap.words[cap.activeWordIndex]?.start ?? sourceTime)),
      cueElapsed: Math.max(0, sourceTime - cap.cue.start),
      templateId: tplId,
      animationStyle: params.captionAnimationStyle ?? settings.captionAnimationStyle ?? "spring_pop",
      pos: settings.captionPos,
      sizePct: settings.captionSize,
      accent: settings.brandAccent,
      weightPref: settings.brandFontWeight,
      ratio: settings.ratio,
      emphasisWords: params.emphasisWords,
      personCutoutCanvas: params.personCutoutCanvas,
    });
  }

  // 4) Subtle Free-Tier Corner Watermark ("ZeroCut")
  if (showWatermark) {
    drawWatermark(ctx, outW, outH);
  }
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

export interface RenderCaptionParams {
  words: AIWordTimestamp[];
  activeWordIndex: number;
  wordElapsed: number;
  cueElapsed: number;
  templateId: CaptionTemplateId;
  animationStyle?: CaptionAnimationStyle;
  pos: CaptionPos;
  sizePct: number;
  accent: string;
  weightPref: BrandFontWeight;
  ratio: Settings["ratio"];
  emphasisWords?: string[];
  personCutoutCanvas?: HTMLCanvasElement | null;
  /** Override computed font size (px) for compact mini-frame gallery cards. */
  fontSizeOverride?: number;
}

/**
 * Shared 10-template semantic caption Canvas renderer used 1:1 by:
 * - StudioPlayer live overlay canvas
 * - TemplateFramePreview gallery cards
 * - WebCodecs MP4 export
 */
export function renderCaptionTemplateOnCanvas(
  ctx: CanvasRenderingContext2D,
  outW: number,
  outH: number,
  p: RenderCaptionParams
): void {
  if (!p.words.length) return;
  const tpl = p.templateId;
  const rawText = p.words.map((w) => w.word).join(" ");
  const isUpper = tpl === "hormozi_punch";
  const fontSize =
    p.fontSizeOverride ??
    Math.max(16, Math.round((p.sizePct / 100) * outH * (outH > outW ? 0.56 : 0.72)));

  const isDevanagari = hasDevanagari(rawText);
  const family =
    tpl === "studio_serif" && !isDevanagari
      ? '"Bricolage Grotesque", Georgia, serif'
      : tpl === "hormozi_punch" && !isDevanagari
        ? '"Bricolage Grotesque", "Inter", system-ui, sans-serif'
        : captionFontFamily(rawText);

  const baseWeight =
    tpl === "hormozi_punch"
      ? 900
      : tpl === "whisper_minimal" || tpl === "docu_lower"
        ? 500
        : fontWeightNumber(p.weightPref);

  const emphasisSet = new Set(
    (p.emphasisWords ?? []).map(normalizeEmphasisToken).filter(Boolean)
  );
  const isPowerWord = (word: string): boolean => {
    const norm = normalizeEmphasisToken(word);
    if (!norm) return false;
    if (emphasisSet.has(norm)) return true;
    // Highlight obvious numeric stats / currency / percentages even if omitted from list
    return /[%₹$]|\d+(?:\.\d+)?[kmbx]?$/i.test(norm);
  };

  const displayWords = p.words.map((w) => ({
    ...w,
    word: isUpper ? w.word.toUpperCase() : w.word,
    power: isPowerWord(w.word),
  }));

  const wordSpring = springIn(p.wordElapsed, 0.19);
  const animStyle: CaptionAnimationStyle = p.animationStyle ?? "spring_pop";
  const cueFade = clamp01(p.cueElapsed / 0.12);
  const wordEase = easeOutCubic(clamp01(p.wordElapsed / 0.16));
  const accent = p.accent || "#ff5a1f";
  const anchor = normalizeCaptionPos(p.pos);
  const maxWidth = outW * (p.ratio === "9:16" ? 0.8 : 0.86);

  // Compact single-line Agency Pill caption preset (dark #171410 rounded pill + 1 active spoken word in accent)
  if (tpl === "agency_pill") {
    const fs = p.fontSizeOverride
      ? Math.max(11, Math.round(p.fontSizeOverride * 0.82))
      : Math.max(15, Math.round(fontSize * 0.78));
    const activeIdx = Math.max(0, Math.min(displayWords.length - 1, p.activeWordIndex));
    const pillWords = displayWords.slice(0, 5);
    const pillActive = Math.min(pillWords.length - 1, activeIdx);

    ctx.save();
    ctx.globalAlpha = cueFade;
    ctx.font = `700 ${fs}px ${family}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const spW = Math.max(ctx.measureText(" ").width, fs * 0.28);
    const widths = pillWords.map((w) => ctx.measureText(w.word).width);
    const totalTextW = widths.reduce((a, b) => a + b, 0) + spW * Math.max(0, pillWords.length - 1);
    const padX = Math.round(fs * 0.92);
    const padY = Math.round(fs * 0.48);
    const maxPillW = outW * 0.9;
    const scaleFit = totalTextW + padX * 2 > maxPillW ? maxPillW / (totalTextW + padX * 2) : 1;

    const cx = outW * anchor.x;
    const cy = Math.min(outH * 0.91, Math.max(outH * 0.72, outH * anchor.y));
    const bounceY = (1 - Math.min(1, wordSpring)) * 3;
    ctx.translate(cx, cy + bounceY);
    if (scaleFit < 1) ctx.scale(scaleFit, scaleFit);

    const bw = totalTextW + padX * 2;
    const bh = fs + padY * 2;
    ctx.shadowColor = "rgba(0,0,0,0.48)";
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 5;
    ctx.fillStyle = "rgba(23, 20, 16, 0.94)";
    roundRectPath(ctx, -bw / 2, -bh / 2, bw, bh, bh / 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.lineWidth = 1;
    roundRectPath(ctx, -bw / 2, -bh / 2, bw, bh, bh / 2);
    ctx.stroke();

    let x = -totalTextW / 2;
    for (let i = 0; i < pillWords.length; i++) {
      ctx.fillStyle = i === pillActive ? accent : "#FFFFFF";
      ctx.fillText(pillWords[i].word, x, 0.5);
      x += widths[i] + spW;
    }
    ctx.restore();
    return;
  }

  // Special 3-layer compositing template: Behind-The-Speaker Depth Captions
  if (tpl === "depth_behind") {
    const heroWord =
      displayWords.find((w) => w.power)?.word ??
      displayWords[Math.min(p.activeWordIndex, displayWords.length - 1)]?.word ??
      "";
    const heroUpper = heroWord.toUpperCase();
    const heroFs = Math.round(outH * (p.fontSizeOverride ? 0.28 : 0.175));
    const heroY = Math.round(outH * 0.34);

    ctx.save();
    // 1) Giant bold hook typography + curved accent arc BEHIND speaker
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `900 ${heroFs}px "Bricolage Grotesque", "Inter", system-ui, sans-serif`;
    const maxHeroW = outW * 0.92;
    const fittedFs =
      ctx.measureText(heroUpper).width > maxHeroW
        ? Math.max(20, Math.floor((heroFs * maxHeroW) / ctx.measureText(heroUpper).width))
        : heroFs;
    ctx.font = `900 ${fittedFs}px "Bricolage Grotesque", "Inter", system-ui, sans-serif`;

    // Curved accent arc behind hero word
    ctx.save();
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.85 * cueFade;
    ctx.lineWidth = Math.max(3, Math.round(fittedFs * 0.08));
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(outW / 2, heroY + fittedFs * 0.16, Math.min(outW * 0.34, fittedFs * 1.4), Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
    ctx.restore();

    const slam = animStyle === "kinetic_slam" ? 1.35 - 0.35 * wordEase : 0.92 + 0.08 * wordSpring;
    const slideY = animStyle === "slide_up" ? (1 - wordEase) * fittedFs * 0.35 : 0;
    ctx.save();
    ctx.translate(outW / 2, heroY + slideY);
    ctx.scale(slam, slam);
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(3, fittedFs * 0.06);
    ctx.strokeStyle = "rgba(17,14,10,0.6)";
    ctx.strokeText(heroUpper, 0, 0);
    ctx.fillStyle = "#faf7ee";
    ctx.fillText(heroUpper, 0, 0);
    ctx.restore();

    // 2) Composite segmented person cutout ON TOP so giant text sits behind speaker
    if (p.personCutoutCanvas && p.personCutoutCanvas.width > 0) {
      ctx.drawImage(p.personCutoutCanvas, 0, 0, outW, outH);
    }

    // 3) Clean small readable subtitle line at bottom safe zone
    const subFs = p.fontSizeOverride ? Math.max(11, Math.round(p.fontSizeOverride * 0.58)) : Math.max(14, Math.round(fontSize * 0.72));
    ctx.font = `700 ${subFs}px ${family}`;
    const lineText = displayWords.map((w) => w.word).join(" ");
    const subY = Math.round(outH * 0.86);
    ctx.fillStyle = "rgba(23,20,16,0.78)";
    const subW = Math.min(outW * 0.9, ctx.measureText(lineText).width + subFs * 1.2);
    roundRectPath(ctx, outW / 2 - subW / 2, subY - subFs * 0.82, subW, subFs * 1.64, Math.max(5, subFs * 0.32));
    ctx.fill();
    ctx.fillStyle = "#faf7ee";
    ctx.fillText(lineText, outW / 2, subY + 1);
    ctx.restore();
    return;
  }

  // Special stacked multi-size kinetic template
  if (tpl === "kinetic_stage") {
    const powerWord = displayWords.find((w) => w.power)?.word ?? displayWords[0]?.word ?? "";
    const subWords = displayWords.filter((w) => w.word !== powerWord).map((w) => w.word).join(" ");
    const heroFs = Math.round(fontSize * 1.48);
    const smallFs = Math.round(fontSize * 0.74);
    const cy = outH * anchor.y;
    const cx = outW * anchor.x;
    const enter = easeOutCubic(clamp01(p.cueElapsed / 0.28));

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (subWords) {
      ctx.font = `700 ${smallFs}px ${family}`;
      ctx.fillStyle = "rgba(250,247,238,0.92)";
      ctx.shadowColor = "rgba(0,0,0,0.85)";
      ctx.shadowBlur = 6;
      ctx.fillText(subWords.toUpperCase(), cx + (1 - enter) * -18, cy - heroFs * 0.56);
    }
    ctx.font = `900 ${heroFs}px "Bricolage Grotesque", "Inter", system-ui, sans-serif`;
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(3, heroFs * 0.1);
    ctx.strokeStyle = "#171410";
    const s = 0.88 + 0.12 * springIn(p.cueElapsed, 0.32);
    ctx.translate(cx + (1 - enter) * 18, cy + smallFs * 0.25);
    ctx.scale(s, s);
    ctx.strokeText(powerWord.toUpperCase(), 0, 0);
    ctx.fillStyle = accent;
    ctx.fillText(powerWord.toUpperCase(), 0, 0);
    ctx.restore();
    return;
  }

  // 3 new "Small-Small-BIG" mixed-hierarchy templates
  if (
    tpl === "editorial_hierarchy" ||
    tpl === "luxury_serif_stack" ||
    tpl === "viral_impact_mix"
  ) {
    const heroIdx = (() => {
      const pIdx = displayWords.findIndex((w) => w.power);
      if (pIdx >= 0) return pIdx;
      const aIdx = Math.min(displayWords.length - 1, Math.max(0, p.activeWordIndex));
      return aIdx;
    })();
    const heroWordRaw = displayWords[heroIdx]?.word ?? "";
    const leadWords = displayWords.slice(0, heroIdx).map((w) => w.word).join(" ");
    const tailWords = displayWords.slice(heroIdx + 1).map((w) => w.word).join(" ");

    const heroBaseFs = Math.round(
      fontSize * (tpl === "viral_impact_mix" ? 1.56 : tpl === "editorial_hierarchy" ? 1.48 : 1.42)
    );
    const smallFs = Math.max(10, Math.round(fontSize * 0.62));
    const heroDisplay =
      tpl === "luxury_serif_stack" ? heroWordRaw : heroWordRaw.toUpperCase();
    const heroFontSpec = (fs: number) =>
      tpl === "luxury_serif_stack"
        ? `italic 700 ${fs}px "Georgia", "Times New Roman", "Noto Sans Devanagari", serif`
        : tpl === "editorial_hierarchy"
          ? `900 ${fs}px "Bricolage Grotesque", "Inter", "Noto Sans Devanagari", sans-serif`
          : `900 ${fs}px "Inter", "Noto Sans Devanagari", system-ui, sans-serif`;

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.globalAlpha = cueFade;

    const cx = outW * anchor.x;
    const cy = outH * anchor.y;

    // Fit hero word cleanly inside safe width
    ctx.font = heroFontSpec(heroBaseFs);
    const maxHeroW = outW * (p.ratio === "9:16" ? 0.86 : 0.84);
    const heroFs =
      ctx.measureText(heroDisplay).width > maxHeroW
        ? Math.max(16, Math.floor((heroBaseFs * maxHeroW) / ctx.measureText(heroDisplay).width))
        : heroBaseFs;

    const heroY = cy + (leadWords ? smallFs * 0.34 : 0) - (tailWords ? smallFs * 0.24 : 0);

    // Top small context line (muted tracked sans)
    if (leadWords) {
      const leadText = tpl === "luxury_serif_stack" ? leadWords.toUpperCase() : leadWords;
      ctx.font = `${tpl === "luxury_serif_stack" ? "500" : "600"} ${smallFs}px ${family}`;
      ctx.fillStyle = tpl === "editorial_hierarchy" ? "rgba(250, 247, 238, 0.82)" : "rgba(250, 247, 238, 0.88)";
      ctx.shadowColor = "rgba(0,0,0,0.85)";
      ctx.shadowBlur = Math.max(4, smallFs * 0.24);
      ctx.shadowOffsetY = 1.5;
      ctx.fillText(leadText, cx, heroY - heroFs * 0.56 - smallFs * 0.42);
    }

    // Center MASSIVE hero emphasis word
    const pop = animStyle === "kinetic_slam" ? 1.3 - 0.3 * wordEase : 0.9 + 0.1 * springIn(p.wordElapsed, 0.28);
    ctx.save();
    ctx.translate(cx, heroY);
    ctx.scale(pop, pop);
    ctx.font = heroFontSpec(heroFs);
    if (tpl === "viral_impact_mix") {
      ctx.lineJoin = "round";
      ctx.lineWidth = Math.max(3.5, heroFs * 0.12);
      ctx.strokeStyle = "#171410";
      ctx.shadowColor = "rgba(0,0,0,0.8)";
      ctx.shadowBlur = 0;
      ctx.shadowOffsetX = 2;
      ctx.shadowOffsetY = 4;
      ctx.strokeText(heroDisplay, 0, 0);
      ctx.fillStyle = accent;
      ctx.fillText(heroDisplay, 0, 0);
    } else if (tpl === "luxury_serif_stack") {
      ctx.shadowColor = "rgba(0,0,0,0.78)";
      ctx.shadowBlur = Math.max(6, heroFs * 0.22);
      ctx.shadowOffsetY = 3;
      ctx.fillStyle = "#faf7ee";
      ctx.fillText(heroDisplay, 0, 0);
      // Subtle hairline rule below luxury serif word
      const hw = Math.min(outW * 0.4, ctx.measureText(heroDisplay).width * 0.55);
      ctx.fillStyle = "#e8a33d";
      ctx.fillRect(-hw / 2, heroFs * 0.48, hw, Math.max(1.5, heroFs * 0.045));
    } else {
      // editorial_hierarchy
      ctx.lineJoin = "round";
      ctx.lineWidth = Math.max(3, heroFs * 0.09);
      ctx.strokeStyle = "rgba(17,14,10,0.9)";
      ctx.shadowColor = "rgba(0,0,0,0.72)";
      ctx.shadowBlur = Math.max(5, heroFs * 0.18);
      ctx.shadowOffsetY = 3;
      ctx.strokeText(heroDisplay, 0, 0);
      ctx.fillStyle = p.activeWordIndex === heroIdx ? accent : "#f4e84a";
      ctx.fillText(heroDisplay, 0, 0);
    }
    ctx.restore();

    // Optional trailing small context word(s)
    if (tailWords) {
      ctx.font = `600 ${smallFs}px ${family}`;
      ctx.fillStyle = "rgba(250, 247, 238, 0.85)";
      ctx.shadowColor = "rgba(0,0,0,0.85)";
      ctx.shadowBlur = Math.max(4, smallFs * 0.24);
      ctx.shadowOffsetY = 1.5;
      ctx.fillText(tailWords, cx, heroY + heroFs * 0.56 + smallFs * 0.42);
    }

    ctx.restore();
    return;
  }

  // Measure each word with its template-specific font so wrapping & centering match perfectly
  const fontFor = (power: boolean, active: boolean): string => {
    if (tpl === "kinetic_split" && power) {
      return `900 ${Math.round(fontSize * 1.28)}px ${family}`;
    }
    if (tpl === "studio_serif" && power) {
      return `italic 800 ${Math.round(fontSize * 1.06)}px ${family}`;
    }
    if (tpl === "whisper_minimal" && (active || power)) {
      return `700 ${fontSize}px ${family}`;
    }
    return `${baseWeight} ${fontSize}px ${family}`;
  };

  ctx.save();
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  if (tpl === "docu_lower") ctx.globalAlpha = cueFade;

  // Explicitly measure base space width (prevents COMPANYEPICRON / SALESFORCEECOSYSTEM collisions)
  ctx.font = `${baseWeight} ${fontSize}px ${family}`;
  const spaceW = Math.max(ctx.measureText(" ").width * 1.15, fontSize * 0.34);

  // Build wrapped lines respecting per-word font widths + generous scale/stroke clearance
  const measured = displayWords.map((dw, idx) => {
    const isActive = idx === p.activeWordIndex;
    const f = fontFor(dw.power, isActive);
    ctx.font = f;
    const extraPad =
      tpl === "news_contrast" && dw.power
        ? fontSize * 0.36
        : tpl === "hormozi_punch" || tpl === "kinetic_split"
          ? fontSize * 0.1
          : dw.power || isActive
            ? fontSize * 0.06
            : 0;
    return {
      ...dw,
      idx,
      isActive,
      font: f,
      w: ctx.measureText(dw.word).width + extraPad,
      padX: extraPad / 2,
    };
  });
  const lines: Array<{ items: typeof measured; width: number }> = [];
  let cur: typeof measured = [];
  let curW = 0;
  for (const m of measured) {
    const nextW = cur.length === 0 ? m.w : curW + spaceW + m.w;
    if (cur.length > 0 && nextW > maxWidth) {
      lines.push({ items: cur, width: curW });
      cur = [m];
      curW = m.w;
    } else {
      cur.push(m);
      curW = nextW;
    }
  }
  if (cur.length > 0) lines.push({ items: cur, width: curW });

  const lineHeight = fontSize * (tpl === "kinetic_split" ? 1.4 : 1.32);
  const totalH = lines.length * lineHeight;
  const centerY = outH * anchor.y;
  const startY = centerY - totalH / 2 + lineHeight / 2;
  const centerX = outW * anchor.x;
  const widest = Math.max(...lines.map((l) => l.width));

  // Optional template-specific backdrop bar
  if (tpl === "podcast_broadcast") {
    const padX = fontSize * 0.65;
    const padY = fontSize * 0.32;
    const bx = centerX - widest / 2 - padX;
    const by = startY - lineHeight / 2 - padY + fontSize * 0.04;
    const bw = widest + padX * 2;
    const bh = totalH + padY * 2 - fontSize * 0.08;
    ctx.fillStyle = "rgba(23, 20, 16, 0.84)";
    roundRectPath(ctx, bx, by, bw, bh, Math.max(5, fontSize * 0.2));
    ctx.fill();
    ctx.fillStyle = accent;
    roundRectPath(ctx, bx, by, Math.max(3.5, fontSize * 0.14), bh, 2);
    ctx.fill();
  } else if (tpl === "docu_lower") {
    const padX = fontSize * 0.55;
    const padY = fontSize * 0.22;
    ctx.fillStyle = "rgba(0, 0, 0, 0.42)";
    roundRectPath(
      ctx,
      centerX - widest / 2 - padX,
      startY - lineHeight / 2 - padY,
      widest + padX * 2,
      totalH + padY * 2,
      Math.max(4, fontSize * 0.16)
    );
    ctx.fill();
  }

  // Draw each word
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    let x = centerX - line.width / 2;
    const y = startY + li * lineHeight;

    for (const m of line.items) {
      const wcx = x + m.w / 2;
      const isSpoken = m.idx <= p.activeWordIndex;
      ctx.save();
      ctx.font = m.font;

      let scale = 1;
      let yOff = 0;
      let wordAlpha = 1;
      if (animStyle === "type_reveal" && !isSpoken) {
        wordAlpha = 0.08;
      } else if (animStyle === "slide_up" && m.isActive) {
        yOff = (1 - wordEase) * fontSize * 0.45;
        wordAlpha = 0.45 + 0.55 * wordEase;
      } else if (animStyle === "kinetic_slam" && m.isActive) {
        scale = 1.38 - 0.38 * wordEase;
        wordAlpha = 0.6 + 0.4 * wordEase;
      } else if (tpl === "raj_editorial" && (m.power || m.isActive)) {
        scale = m.isActive ? 1 + 0.08 * wordSpring : 1.04;
      } else if (tpl === "hormozi_punch" && m.isActive) {
        scale = 1 + 0.16 * wordSpring;
      } else if (tpl === "kinetic_split" && m.power) {
        scale = m.isActive ? 0.92 + 0.12 * wordSpring : 1.0;
      } else if (tpl === "whisper_minimal" && m.isActive) {
        yOff = -fontSize * 0.06 * wordSpring;
      }

      if (wordAlpha < 0.99) ctx.globalAlpha *= wordAlpha;

      if (scale !== 1 || yOff !== 0) {
        ctx.translate(wcx, y + yOff);
        ctx.scale(scale, scale);
        ctx.translate(-wcx, -(y + yOff));
      }

      if (tpl === "hinglish_bold") {
        if (m.isActive) {
          ctx.fillStyle = accent;
          roundRectPath(
            ctx,
            x - fontSize * 0.16,
            y - fontSize * 0.62,
            m.w + fontSize * 0.32,
            fontSize * 1.24,
            fontSize * 0.28
          );
          ctx.fill();
          ctx.fillStyle = "#171410";
          ctx.fillText(m.word, x, y);
        } else {
          ctx.lineJoin = "round";
          ctx.lineWidth = Math.max(2.5, fontSize * 0.13);
          ctx.strokeStyle = "rgba(17, 14, 10, 0.92)";
          ctx.strokeText(m.word, x, y);
          ctx.fillStyle = m.power ? "#e8a33d" : "#faf7ee";
          ctx.fillText(m.word, x, y);
        }
      } else if (tpl === "news_contrast") {
        if (m.power) {
          ctx.fillStyle = "#faf7ee";
          roundRectPath(
            ctx,
            x,
            y - fontSize * 0.58,
            m.w,
            fontSize * 1.16,
            Math.max(3, fontSize * 0.14)
          );
          ctx.fill();
          ctx.fillStyle = "#171410";
          ctx.fillText(m.word, x + m.padX, y);
        } else {
          ctx.shadowColor = "rgba(0,0,0,0.85)";
          ctx.shadowBlur = Math.max(3, fontSize * 0.14);
          ctx.shadowOffsetY = 2;
          ctx.fillStyle = m.isActive ? accent : "#ffffff";
          ctx.fillText(m.word, x + m.padX, y);
        }
      } else if (tpl === "hormozi_punch") {
        ctx.lineJoin = "round";
        ctx.lineWidth = Math.max(3.5, fontSize * 0.18);
        ctx.strokeStyle = "#171410";
        ctx.shadowColor = "#171410";
        ctx.shadowBlur = 0;
        ctx.shadowOffsetX = 2;
        ctx.shadowOffsetY = 3;
        ctx.strokeText(m.word, x, y);
        ctx.fillStyle = m.power ? "#facc15" : m.isActive ? accent : "#faf7ee";
        ctx.fillText(m.word, x, y);
      } else if (tpl === "neon_pop") {
        const glowColor = m.power ? "#38bdf8" : m.isActive ? accent : "#ffffff";
        ctx.shadowColor = m.power ? "rgba(56,189,248,0.85)" : m.isActive ? "rgba(255,90,31,0.85)" : "rgba(0,0,0,0.7)";
        ctx.shadowBlur = Math.max(6, fontSize * 0.34);
        ctx.fillStyle = glowColor;
        ctx.fillText(m.word, x, y);
      } else if (tpl === "whisper_minimal") {
        ctx.globalAlpha = isSpoken ? 1 : 0.52;
        ctx.shadowColor = "rgba(0,0,0,0.8)";
        ctx.shadowBlur = Math.max(3, fontSize * 0.15);
        ctx.fillStyle = m.power ? "#e8a33d" : "#faf7ee";
        ctx.fillText(m.word, x, y);
      } else if (tpl === "studio_serif") {
        ctx.shadowColor = "rgba(0,0,0,0.78)";
        ctx.shadowBlur = Math.max(4, fontSize * 0.18);
        ctx.shadowOffsetY = 2;
        ctx.fillStyle = m.power ? "#e8a33d" : m.isActive ? "#faf7ee" : "rgba(250,247,238,0.92)";
        ctx.fillText(m.word, x, y);
      } else if (tpl === "docu_lower") {
        ctx.fillStyle = m.power ? "#e8a33d" : "#faf7ee";
        ctx.fillText(m.word, x, y);
      } else if (tpl === "podcast_broadcast") {
        ctx.fillStyle = m.power ? "#e8a33d" : m.isActive ? accent : "#faf7ee";
        ctx.fillText(m.word, x, y);
      } else if (tpl === "kinetic_split") {
        ctx.lineJoin = "round";
        ctx.lineWidth = Math.max(2.5, fontSize * 0.14);
        ctx.strokeStyle = "rgba(17,14,10,0.9)";
        ctx.shadowColor = "rgba(0,0,0,0.72)";
        ctx.shadowBlur = Math.max(3, fontSize * 0.14);
        ctx.shadowOffsetY = 2;
        ctx.strokeText(m.word, x, y);
        ctx.fillStyle = m.power ? accent : "#faf7ee";
        ctx.fillText(m.word, x, y);
      } else {
        // raj_editorial (default)
        ctx.lineJoin = "round";
        ctx.lineWidth = Math.max(2.5, fontSize * 0.12);
        ctx.strokeStyle = "rgba(17, 14, 10, 0.86)";
        ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
        ctx.shadowBlur = Math.max(4, fontSize * 0.16);
        ctx.shadowOffsetY = 2;
        ctx.strokeText(m.word, x, y);
        ctx.fillStyle = m.power ? "#f4b942" : m.isActive ? accent : "#faf7ee";
        ctx.fillText(m.word, x, y);
      }

      ctx.restore();
      x += m.w + spaceW;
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
