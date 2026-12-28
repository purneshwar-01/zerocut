/* Real Browser-Side Person Segmentation (V2.2 Phase 3).
   Lazy-loads MediaPipe ImageSegmenter (selfie_segmenter.tflite) with feathered
   alpha edges for smooth speaker cutouts at ₹0 server cost.
   Used identically by StudioPlayer preview (throttled ~12-15fps) and
   WebCodecs MP4 export (per-frame) for Spotlight Intros & Depth Captions. */

import { FilesetResolver, ImageSegmenter } from "@mediapipe/tasks-vision";

const MEDIAPIPE_WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm";
const SELFIE_SEGMENTER_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite";

const MASK_INFER_W = 256;
const ALPHA_LOW = 0.38;
const ALPHA_HIGH = 0.68;

let segmenterPromise: Promise<ImageSegmenter | null> | null = null;

// Reusable scratch canvases to eliminate GC thrash during playback & export
let inferCanvas: HTMLCanvasElement | null = null;
let maskCanvas: HTMLCanvasElement | null = null;
let cutoutCanvas: HTMLCanvasElement | null = null;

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
 * Segment the speaker from a video/canvas frame and return a crisp feathered
 * foreground-only HTMLCanvasElement sized (targetW, targetH).
 * Returns null gracefully if MediaPipe isn't loaded yet or fails.
 */
export async function segmentPersonCutout(
  source: HTMLVideoElement | HTMLCanvasElement,
  targetW: number,
  targetH: number,
  cropRect?: SegmentationCropRect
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

  const inferW = Math.max(64, Math.min(MASK_INFER_W, targetW));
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

    // Feathered soft-edge alpha ramp (0.38..0.68) for clean hair & shoulders
    const imgData = mCtx.createImageData(mw, mh);
    const px = imgData.data;
    const span = ALPHA_HIGH - ALPHA_LOW;
    for (let i = 0; i < rawFloat.length; i++) {
      const conf = rawFloat[i];
      let a: number;
      if (conf <= ALPHA_LOW) a = 0;
      else if (conf >= ALPHA_HIGH) a = 255;
      else {
        const t = (conf - ALPHA_LOW) / span;
        // Smoothstep feathering
        a = Math.round(t * t * (3 - 2 * t) * 255);
      }
      const p = i * 4;
      px[p] = 255;
      px[p + 1] = 255;
      px[p + 2] = 255;
      px[p + 3] = a;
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
}
