/* Real Browser-Side Person Segmentation (V2.2 Phase 3).
   Lazy-loads MediaPipe ImageSegmenter (selfie_segmenter.tflite) with feathered
   alpha edges for smooth speaker cutouts at ₹0 server cost.
   Used identically by StudioPlayer preview (throttled ~12-15fps) and
   WebCodecs MP4 export (per-frame) for Spotlight Intros & Depth Captions. */

import { FilesetResolver, ImageSegmenter } from "@mediapipe/tasks-vision";
import type { FaceProfile } from "./types";

const MEDIAPIPE_WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm";
const SELFIE_SEGMENTER_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite";

const LIVE_MASK_INFER_W = 256;
const SPOTLIGHT_MASK_INFER_W = 448;
const LIVE_ALPHA_LOW = 0.45;
const LIVE_ALPHA_HIGH = 0.74;
const SPOTLIGHT_ALPHA_LOW = 0.55;
const SPOTLIGHT_ALPHA_HIGH = 0.80;

let segmenterPromise: Promise<ImageSegmenter | null> | null = null;

// Reusable scratch canvases for live depth segmentation + dedicated frozen spotlight cache
let inferCanvas: HTMLCanvasElement | null = null;
let maskCanvas: HTMLCanvasElement | null = null;
let cutoutCanvas: HTMLCanvasElement | null = null;
const frozenCutoutCache = new Map<string, HTMLCanvasElement>();

function ensureScratch(w: number, h: number, inferW: number, inferH: number) {
  if (!inferCanvas) inferCanvas = document.createElement("canvas");
  if (!maskCanvas) maskCanvas = document.createElement("canvas");
  if (!cutoutCanvas) cutoutCanvas = document.createElement("canvas");

  if (inferCanvas.width !== inferW || inferCanvas.height !== inferH) {
    inferCanvas.width = inferW;
    inferCanvas.height = inferH;
  }
  if (maskCanvas.width !== inferW || maskCanvas.height !== inferH) {
    maskCanvas.width = inferW;
    maskCanvas.height = inferH;
  }
  if (cutoutCanvas.width !== w || cutoutCanvas.height !== h) {
    cutoutCanvas.width = w;
    cutoutCanvas.height = h;
  }
  return { inferCanvas, maskCanvas, cutoutCanvas };
}

async function getSegmenter(): Promise<ImageSegmenter | null> {
  if (segmenterPromise) return segmenterPromise;
  segmenterPromise = (async () => {
    try {
      const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
      return await ImageSegmenter.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: SELFIE_SEGMENTER_MODEL_URL,
        },
        runningMode: "IMAGE",
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      });
    } catch (err) {
      console.warn("[ZeroCut Segmentation] ImageSegmenter unavailable, using fallback:", err);
      return null;
    }
  })();
  return segmenterPromise;
}

export interface SegmentationCropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/**
 * Compute a strict single-speaker crop rectangle for Spotlight intros so the
 * second speaker & surrounding chairs are excluded from the cutout.
 * Uses detected FaceProfile anchor X coordinates when available.
 */
export function getSpeakerCropRectForSpotlight(
  focusSide: "left" | "right" | "center",
  videoW: number,
  videoH: number,
  faceProfile?: FaceProfile | null
): SegmentationCropRect {
  const safeW = Math.max(1, videoW || 1280);
  const safeH = Math.max(1, videoH || 720);

  if (focusSide === "left") {
    const anchor = faceProfile?.left;
    const otherX = faceProfile?.right?.x;
    if (anchor && isFinite(anchor.x)) {
      const halfSpan = Math.max(0.2, Math.min(0.28, otherX ? Math.max(0.18, (otherX - anchor.x) * 0.48) : 0.24));
      const x0 = Math.max(0, anchor.x - halfSpan);
      const x1 = Math.min(otherX ? Math.min(0.54, otherX - 0.08) : 0.50, anchor.x + halfSpan);
      const sx = Math.round(x0 * safeW);
      const sw = Math.max(Math.round(safeW * 0.26), Math.round((x1 - x0) * safeW));
      return { sx, sy: 0, sw: Math.min(safeW - sx, sw), sh: safeH };
    }
    return { sx: 0, sy: 0, sw: Math.round(safeW * 0.48), sh: safeH };
  }

  if (focusSide === "right") {
    const anchor = faceProfile?.right;
    const otherX = faceProfile?.left?.x;
    if (anchor && isFinite(anchor.x)) {
      const halfSpan = Math.max(0.2, Math.min(0.28, otherX ? Math.max(0.18, (anchor.x - otherX) * 0.48) : 0.24));
      const x0 = Math.max(otherX ? Math.max(0.46, otherX + 0.08) : 0.50, anchor.x - halfSpan);
      const x1 = Math.min(1, anchor.x + halfSpan);
      const sx = Math.round(x0 * safeW);
      const sw = Math.max(Math.round(safeW * 0.26), Math.round((x1 - x0) * safeW));
      return { sx: Math.min(safeW - sw, sx), sy: 0, sw: Math.min(safeW, sw), sh: safeH };
    }
    const startX = Math.round(safeW * 0.52);
    return { sx: startX, sy: 0, sw: safeW - startX, sh: safeH };
  }

  const anchor = faceProfile?.left ?? faceProfile?.right;
  const cw = Math.round(safeW * (faceProfile && faceProfile.speakerCount >= 2 ? 0.5 : 0.62));
  const cx = anchor && isFinite(anchor.x) ? anchor.x * safeW : safeW / 2;
  const sx = Math.max(0, Math.min(safeW - cw, Math.round(cx - cw / 2)));
  return { sx, sy: 0, sw: cw, sh: safeH };
}

/** 1–2px radial morphological alpha erosion + 1px soft feather to drop stray chair/halo pixels. */
function erodeAndFeatherMask(alpha: Uint8Array, w: number, h: number): Uint8Array {
  const eroded = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let minA = alpha[row + x];
      if (minA === 0) continue;
      // 8-connected 1px radial erosion + cardinal 2px check removes thin chair edges
      if (x > 0) minA = Math.min(minA, alpha[row + x - 1]);
      if (x < w - 1) minA = Math.min(minA, alpha[row + x + 1]);
      if (y > 0) minA = Math.min(minA, alpha[row - w + x]);
      if (y < h - 1) minA = Math.min(minA, alpha[row + w + x]);
      if (x > 1) minA = Math.min(minA, alpha[row + x - 2]);
      if (x < w - 2) minA = Math.min(minA, alpha[row + x + 2]);
      if (y > 1) minA = Math.min(minA, alpha[row - 2 * w + x]);
      if (y < h - 2) minA = Math.min(minA, alpha[row + 2 * w + x]);
      if (x > 0 && y > 0) minA = Math.min(minA, alpha[row - w + x - 1]);
      if (x < w - 1 && y > 0) minA = Math.min(minA, alpha[row - w + x + 1]);
      if (x > 0 && y < h - 1) minA = Math.min(minA, alpha[row + w + x - 1]);
      if (x < w - 1 && y < h - 1) minA = Math.min(minA, alpha[row + w + x + 1]);
      eroded[row + x] = minA;
    }
  }
  // 1px soft 3x3 box feather after erosion for clean hair/shoulder edge
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      let count = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        const nrow = ny * w;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          const wt = dx === 0 && dy === 0 ? 4 : dx === 0 || dy === 0 ? 2 : 1;
          sum += eroded[nrow + nx] * wt;
          count += wt;
        }
      }
      out[y * w + x] = Math.round(sum / count);
    }
  }
  return out;
}

/** Trim empty outer transparent bounds around the segmented speaker cutout. */
function trimTransparentBounds(src: HTMLCanvasElement): HTMLCanvasElement {
  const w = src.width;
  const h = src.height;
  const ctx = src.getContext("2d");
  if (!ctx || w <= 2 || h <= 2) return src;
  const data = ctx.getImageData(0, 0, w, h).data;
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[row + x * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX || maxY <= minY) return src;
  const pad = 4;
  const tx = Math.max(0, minX - pad);
  const ty = Math.max(0, minY - pad);
  // Keep bottom anchored flush to source floor so shoulders sit cleanly on frame bottom
  const tw = Math.min(w - tx, maxX - tx + pad + 1);
  const th = Math.min(h - ty, maxY - ty + 1);
  if (tw < 40 || th < 40) return src;
  const out = document.createElement("canvas");
  out.width = tw;
  out.height = th;
  const oCtx = out.getContext("2d");
  if (!oCtx) return src;
  oCtx.drawImage(src, tx, ty, tw, th, 0, 0, tw, th);
  return out;
}

/**
 * Segment ONE clean single-speaker frame at 448px internal width, apply hard
 * alpha threshold + erosion + feather + outer-bound trim, and cache per cacheKey
 * so Spotlight intros render at 60fps with ZERO lag and ZERO background clutter.
 */
export async function segmentSingleSpeakerFrozenCutout(
  source: HTMLVideoElement | HTMLCanvasElement,
  speakerCropRect: SegmentationCropRect,
  cacheKey: string
): Promise<HTMLCanvasElement | null> {
  const cached = frozenCutoutCache.get(cacheKey);
  if (cached && cached.width > 0 && cached.height > 0) return cached;

  const targetW = Math.max(64, Math.min(720, Math.round(speakerCropRect.sw)));
  const targetH = Math.max(64, Math.round((targetW * speakerCropRect.sh) / Math.max(1, speakerCropRect.sw)));
  const scratch = await segmentPersonCutout(source, targetW, targetH, speakerCropRect, {
    inferWidth: SPOTLIGHT_MASK_INFER_W,
    hardCutout: true,
  });
  if (!scratch) return null;

  // Clone into a dedicated canvas & trim stray outer transparent margin
  const cloned = document.createElement("canvas");
  cloned.width = scratch.width;
  cloned.height = scratch.height;
  const ctx = cloned.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(scratch, 0, 0);
  const trimmed = trimTransparentBounds(cloned);
  if (trimmed !== cloned) {
    cloned.width = 0;
    cloned.height = 0;
  }
  frozenCutoutCache.set(cacheKey, trimmed);
  return trimmed;
}

export function clearFrozenCutoutCache(cacheKey?: string): void {
  if (cacheKey) {
    const c = frozenCutoutCache.get(cacheKey);
    if (c) {
      c.width = 0;
      c.height = 0;
    }
    frozenCutoutCache.delete(cacheKey);
    return;
  }
  for (const c of frozenCutoutCache.values()) {
    c.width = 0;
    c.height = 0;
  }
  frozenCutoutCache.clear();
}

export interface SegmentationOptions {
  inferWidth?: number;
  hardCutout?: boolean;
}

/**
 * Segment the speaker from a video/canvas frame and return a crisp feathered
 * foreground-only HTMLCanvasElement sized (targetW, targetH).
 * Returns null gracefully if MediaPipe isn't loaded yet or fails.
 */
export async function segmentPersonCutout(
  source: HTMLVideoElement | HTMLCanvasElement,
  targetW: number,
  targetH: number,
  cropRect?: SegmentationCropRect,
  options?: SegmentationOptions
): Promise<HTMLCanvasElement | null> {
  if (typeof document === "undefined" || targetW <= 0 || targetH <= 0) return null;

  const srcW = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
  const srcH = source instanceof HTMLVideoElement ? source.videoHeight : source.height;
  if (srcW <= 0 || srcH <= 0) return null;

  const segmenter = await getSegmenter();
  if (!segmenter) return null;

  const sx = cropRect ? Math.max(0, cropRect.sx) : 0;
  const sy = cropRect ? Math.max(0, cropRect.sy) : 0;
  const sw = cropRect ? Math.max(1, Math.min(srcW - sx, cropRect.sw)) : srcW;
  const sh = cropRect ? Math.max(1, Math.min(srcH - sy, cropRect.sh)) : srcH;

  const hardCutout = Boolean(options?.hardCutout);
  const inferCap = options?.inferWidth ?? LIVE_MASK_INFER_W;
  const alphaLow = hardCutout ? SPOTLIGHT_ALPHA_LOW : LIVE_ALPHA_LOW;
  const alphaHigh = hardCutout ? SPOTLIGHT_ALPHA_HIGH : LIVE_ALPHA_HIGH;

  const inferW = Math.max(64, Math.min(inferCap, targetW));
  const inferH = Math.max(36, Math.round((inferW * targetH) / Math.max(1, targetW)));
  const { inferCanvas: ic, maskCanvas: mc, cutoutCanvas: cc } = ensureScratch(
    targetW,
    targetH,
    inferW,
    inferH
  );

  const iCtx = ic.getContext("2d");
  const mCtx = mc.getContext("2d");
  const cCtx = cc.getContext("2d");
  if (!iCtx || !mCtx || !cCtx) return null;

  try {
    iCtx.clearRect(0, 0, inferW, inferH);
    iCtx.drawImage(source, sx, sy, sw, sh, 0, 0, inferW, inferH);

    const result = segmenter.segment(ic);
    const mask = result.confidenceMasks?.[0];
    if (!mask) {
      result.close();
      return null;
    }

    const rawFloat = mask.getAsFloat32Array();
    const mw = mask.width;
    const mh = mask.height;
    if (mc.width !== mw || mc.height !== mh) {
      mc.width = mw;
      mc.height = mh;
    }

    // Smoothstep foreground alpha ramp (0.55..0.80 + radial erosion for clean spotlight cutouts)
    const rawAlpha = new Uint8Array(mw * mh);
    const span = alphaHigh - alphaLow;
    for (let i = 0; i < rawFloat.length; i++) {
      const conf = rawFloat[i];
      if (conf <= alphaLow) rawAlpha[i] = 0;
      else if (conf >= alphaHigh) rawAlpha[i] = 255;
      else {
        const t = (conf - alphaLow) / span;
        rawAlpha[i] = Math.round(t * t * (3 - 2 * t) * 255);
      }
    }
    const finalAlpha = hardCutout ? erodeAndFeatherMask(rawAlpha, mw, mh) : rawAlpha;

    const imgData = mCtx.createImageData(mw, mh);
    const px = imgData.data;
    for (let i = 0; i < finalAlpha.length; i++) {
      const p = i * 4;
      px[p] = 255;
      px[p + 1] = 255;
      px[p + 2] = 255;
      px[p + 3] = finalAlpha[i];
    }
    mCtx.putImageData(imgData, 0, 0);
    result.close();

    // Composite full-resolution foreground cutout
    cCtx.save();
    cCtx.globalCompositeOperation = "source-over";
    cCtx.clearRect(0, 0, targetW, targetH);
    cCtx.drawImage(source, sx, sy, sw, sh, 0, 0, targetW, targetH);
    cCtx.globalCompositeOperation = "destination-in";
    cCtx.imageSmoothingEnabled = true;
    cCtx.imageSmoothingQuality = "high";
    cCtx.drawImage(mc, 0, 0, mw, mh, 0, 0, targetW, targetH);
    cCtx.restore();

    return cc;
  } catch (err) {
    console.warn("[ZeroCut Segmentation] Frame segmentation failed:", err);
    return null;
  }
}

/** Release scratch canvases cleanly on export end / unmount. */
export function releaseSegmentationScratch(): void {
  if (inferCanvas) {
    inferCanvas.width = 0;
    inferCanvas.height = 0;
    inferCanvas = null;
  }
  if (maskCanvas) {
    maskCanvas.width = 0;
    maskCanvas.height = 0;
    maskCanvas = null;
  }
  if (cutoutCanvas) {
    cutoutCanvas.width = 0;
    cutoutCanvas.height = 0;
    cutoutCanvas = null;
  }
  clearFrozenCutoutCache();
}
