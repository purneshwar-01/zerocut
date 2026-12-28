/* Auto 3-Camera Virtual Angle Switching (V2.2 Phase 2).
   100% browser-side active-speaker detection via @mediapipe/tasks-vision FaceLandmarker.
   - Zero server cost
   - Graceful offline/WASM fallback (never blocks AI Auto-Edit)
   - Mathematically zero black edges for both 16:9 and 9:16 targets */

import { FilesetResolver, FaceLandmarker } from "@mediapipe/tasks-vision";
import type { CameraAngle, CameraSegment, FaceProfile } from "./types";
import { uid } from "./types";

const MEDIAPIPE_WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm";
const FACE_LANDMARKER_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

const MAX_SAMPLES = 140;
const INFER_MAX_W = 320;
const MIN_SHOT_HOLD_SEC = 2.8;
const WIDE_BREATHER_SEC = 18;
const SEEK_TIMEOUT_MS = 1600;

let landmarkerPromise: Promise<FaceLandmarker | null> | null = null;

async function getFaceLandmarker(): Promise<FaceLandmarker | null> {
  if (landmarkerPromise) return landmarkerPromise;
  landmarkerPromise = (async () => {
    try {
      const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
      const lm = await FaceLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: FACE_LANDMARKER_MODEL_URL,
        },
        outputFaceBlendshapes: true,
        numFaces: 2,
        runningMode: "IMAGE",
      });
      return lm;
    } catch (err) {
      console.warn("[ZeroCut VirtualCam] FaceLandmarker unavailable, falling back to Wide shot:", err);
      return null;
    }
  })();
  return landmarkerPromise;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function easeOutCubic(x: number): number {
  const t = clamp(x, 0, 1);
  return 1 - Math.pow(1 - t, 3);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function waitForEvent(target: EventTarget, eventName: string, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      target.removeEventListener(eventName, onOk);
      target.removeEventListener("error", onErr);
      resolve(ok);
    };
    const onOk = () => done(true);
    const onErr = () => done(false);
    const timer = window.setTimeout(() => done(false), timeoutMs);
    target.addEventListener(eventName, onOk, { once: true });
    target.addEventListener("error", onErr, { once: true });
  });
}

async function seekVideo(video: HTMLVideoElement, targetTime: number): Promise<boolean> {
  const dur = isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
  const clamped = dur > 0 ? clamp(targetTime, 0, Math.max(0, dur - 0.04)) : 0;
  if (Math.abs(video.currentTime - clamped) < 0.03 && video.readyState >= 2) return true;
  const p = waitForEvent(video, "seeked", SEEK_TIMEOUT_MS);
  try {
    video.currentTime = clamped;
  } catch {
    return false;
  }
  const ok = await p;
  return ok || video.readyState >= 2;
}

function extractJawOpen(
  blendshapes: Array<{ categories?: Array<{ categoryName?: string; score?: number }> }> | undefined,
  faceIdx: number
): number {
  const cats = blendshapes?.[faceIdx]?.categories;
  if (!cats) return 0;
  for (let i = 0; i < cats.length; i++) {
    if (cats[i].categoryName === "jawOpen") {
      return cats[i].score ?? 0;
    }
  }
  return 0;
}

function computeFaceBox(landmarks: Array<{ x: number; y: number }>): {
  cx: number;
  cy: number;
  h: number;
} {
  let minX = 1;
  let maxX = 0;
  let minY = 1;
  let maxY = 0;
  for (let i = 0; i < landmarks.length; i++) {
    const p = landmarks[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return {
    cx: clamp((minX + maxX) / 2, 0.05, 0.95),
    cy: clamp((minY + maxY) / 2, 0.05, 0.95),
    h: Math.max(0.05, maxY - minY),
  };
}

function makeWideSegment(start: number, end: number, transition: "cut" | "smooth" = "cut"): CameraSegment {
  return {
    id: uid(),
    start: round2(start),
    end: round2(end),
    angle: "wide",
    focusX: 0.5,
    focusY: 0.5,
    scale: 1.0,
    transition,
    label: "Wide",
  };
}

interface FrameSample {
  time: number;
  faces: Array<{ cx: number; cy: number; h: number; jaw: number }>;
}

export interface VirtualCamAnalysisResult {
  cameraSegments: CameraSegment[];
  faceProfile: FaceProfile;
  fallbackUsed: boolean;
}

/**
 * Scan video frames locally with MediaPipe FaceLandmarker to detect 1 or 2 speakers
 * and generate broadcast-paced Virtual Camera Segments.
 * Never throws — gracefully falls back to a single Wide segment if WASM/model is unavailable.
 */
export async function analyzeVirtualCameras(
  videoUrl: string,
  durationSec: number,
  onProgress?: (pct: number, stage: string) => void,
  transition: "cut" | "smooth" = "cut"
): Promise<VirtualCamAnalysisResult> {
  const safeDur = Math.max(0.5, durationSec || 1);
  const fallback: VirtualCamAnalysisResult = {
    cameraSegments: [makeWideSegment(0, safeDur, transition)],
    faceProfile: { speakerCount: 0 },
    fallbackUsed: true,
  };

  if (!videoUrl || typeof document === "undefined") return fallback;

  onProgress?.(5, "Loading speaker detector…");
  const landmarker = await getFaceLandmarker();
  if (!landmarker) return fallback;

  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.crossOrigin = "anonymous";

  const canvas = document.createElement("canvas");
  const samples: FrameSample[] = [];

  try {
    const loadedPromise = waitForEvent(video, "loadedmetadata", 5000);
    video.src = videoUrl;
    const loaded = await loadedPromise;
    const realDur = loaded && isFinite(video.duration) && video.duration > 0 ? video.duration : safeDur;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!loaded || vw <= 0 || vh <= 0) return fallback;

    const cScale = Math.min(1, INFER_MAX_W / vw);
    canvas.width = Math.max(64, Math.round(vw * cScale));
    canvas.height = Math.max(36, Math.round(vh * cScale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return fallback;

    // Adaptive step: ~1.5-2 fps for short clips, capped at MAX_SAMPLES for long videos
    const targetFps = realDur <= 60 ? 1.8 : 1.0;
    const count = Math.min(MAX_SAMPLES, Math.max(6, Math.round(realDur * targetFps)));

    for (let i = 0; i < count; i++) {
      const t = (realDur * (i + 0.5)) / count;
      if (!(await seekVideo(video, t))) continue;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      try {
        const res = landmarker.detect(canvas);
        const lms = res.faceLandmarks ?? [];
        const bs = res.faceBlendshapes ?? [];
        const faces = lms
          .map((lm, idx) => {
            const box = computeFaceBox(lm);
            return { ...box, jaw: extractJawOpen(bs, idx) };
          })
          .sort((a, b) => a.cx - b.cx)
          .slice(0, 2);
        samples.push({ time: t, faces });
      } catch {
        // Skip single bad frame without failing scan
      }

      if (i % 6 === 0 || i === count - 1) {
        onProgress?.(10 + Math.round(((i + 1) / count) * 85), `Scanning faces ${i + 1}/${count}…`);
      }
    }

    if (samples.length === 0) {
      return {
        cameraSegments: [makeWideSegment(0, realDur, transition)],
        faceProfile: { speakerCount: 0 },
        fallbackUsed: false,
      };
    }

    const twoFaceSamples = samples.filter((s) => s.faces.length >= 2);
    const twoFaceRatio = twoFaceSamples.length / samples.length;

    // Case A: 2-Speaker Interview / Podcast (>= 30% of frames show 2 faces)
    if (twoFaceRatio >= 0.3 && twoFaceSamples.length >= 3) {
      const leftXs = twoFaceSamples.map((s) => s.faces[0].cx);
      const leftYs = twoFaceSamples.map((s) => s.faces[0].cy);
      const rightXs = twoFaceSamples.map((s) => s.faces[1].cx);
      const rightYs = twoFaceSamples.map((s) => s.faces[1].cy);

      const avg = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length);
      const leftAnchor = { x: clamp(avg(leftXs), 0.12, 0.48), y: clamp(avg(leftYs) - 0.04, 0.18, 0.72), scale: 1.7 };
      const rightAnchor = { x: clamp(avg(rightXs), 0.52, 0.88), y: clamp(avg(rightYs) - 0.04, 0.18, 0.72), scale: 1.7 };
      const splitX = (leftAnchor.x + rightAnchor.x) / 2;

      const faceProfile: FaceProfile = {
        left: leftAnchor,
        right: rightAnchor,
        speakerCount: 2,
      };

      // Assign raw mouth-open energy per frame to left vs right side
      const perSample = samples.map((s) => {
        let leftJaw = 0;
        let rightJaw = 0;
        if (s.faces.length >= 2) {
          leftJaw = s.faces[0].jaw;
          rightJaw = s.faces[1].jaw;
        } else if (s.faces.length === 1) {
          if (s.faces[0].cx < splitX) leftJaw = s.faces[0].jaw;
          else rightJaw = s.faces[0].jaw;
        }
        return { time: s.time, leftJaw, rightJaw };
      });

      // Rolling 1.8s mean + variance activity score per side
      const windowHalf = 0.9;
      const desiredAngles: Array<{ time: number; angle: CameraAngle }> = perSample.map((cur) => {
        const win = perSample.filter((p) => Math.abs(p.time - cur.time) <= windowHalf);
        const lVals = win.map((w) => w.leftJaw);
        const rVals = win.map((w) => w.rightJaw);
        const score = (vals: number[]) => {
          const m = avg(vals);
          const v = avg(vals.map((x) => (x - m) * (x - m)));
          return m + Math.sqrt(v) * 1.1;
        };
        const lScore = score(lVals);
        const rScore = score(rVals);

        // Opening establishing 2-shot
        if (cur.time < 3.0) return { time: cur.time, angle: "wide" };
        // Both talking / quiet differential -> wide shot
        const diff = Math.abs(lScore - rScore);
        if (diff < 0.035 || (lScore < 0.045 && rScore < 0.045)) {
          return { time: cur.time, angle: "wide" };
        }
        return { time: cur.time, angle: lScore > rScore ? "speaker_left" : "speaker_right" };
      });

      // Merge into broadcast-paced segments with min hold >= 2.8s & ~18s wide breathers
      const segments: CameraSegment[] = [];
      let curAngle: CameraAngle = "wide";
      let segStart = 0;

      const pushSeg = (angle: CameraAngle, start: number, end: number) => {
        if (end - start <= 0.1) return;
        const anchor = angle === "speaker_left" ? leftAnchor : angle === "speaker_right" ? rightAnchor : null;
        segments.push({
          id: uid(),
          start: round2(start),
          end: round2(end),
          angle,
          focusX: anchor ? round2(anchor.x) : 0.5,
          focusY: anchor ? round2(anchor.y) : 0.5,
          scale: anchor ? anchor.scale : 1.0,
          transition,
          label: angle === "speaker_left" ? "Left" : angle === "speaker_right" ? "Right" : "Wide",
        });
      };

      for (let i = 0; i < desiredAngles.length; i++) {
        const d = desiredAngles[i];
        const held = d.time - segStart;

        // Periodic ~18s breather back to wide during long close-ups
        if (curAngle !== "wide" && held >= WIDE_BREATHER_SEC) {
          pushSeg(curAngle, segStart, d.time);
          curAngle = "wide";
          segStart = d.time;
          continue;
        }

        if (d.angle !== curAngle && held >= MIN_SHOT_HOLD_SEC) {
          pushSeg(curAngle, segStart, d.time);
          curAngle = d.angle;
          segStart = d.time;
        }
      }
      pushSeg(curAngle, segStart, realDur);

      onProgress?.(100, `Detected 2 speakers · ${segments.length} camera cuts`);
      return { cameraSegments: segments, faceProfile, fallbackUsed: false };
    }

    // Case B: 1-Speaker Talking-Head -> subtle face-locked dynamic reframing (1.0x <-> 1.16x)
    const oneFaceSamples = samples.filter((s) => s.faces.length >= 1);
    if (oneFaceSamples.length >= 2) {
      const avg = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length);
      const cx = clamp(avg(oneFaceSamples.map((s) => s.faces[0].cx)), 0.15, 0.85);
      const cy = clamp(avg(oneFaceSamples.map((s) => s.faces[0].cy)) - 0.03, 0.18, 0.72);
      const faceProfile: FaceProfile = {
        left: { x: cx, y: cy, scale: 1.16 },
        speakerCount: 1,
      };

      const segments: CameraSegment[] = [];
      let t = 0;
      let zoomed = false;
      while (t < realDur - 0.2) {
        const step = zoomed ? 4.5 : 5.5;
        const end = Math.min(realDur, t + step);
        if (end - t < 1.2 && segments.length > 0) {
          segments[segments.length - 1].end = round2(realDur);
          break;
        }
        segments.push({
          id: uid(),
          start: round2(t),
          end: round2(end),
          angle: "wide",
          focusX: round2(cx),
          focusY: round2(cy),
          scale: zoomed ? 1.16 : 1.0,
          transition,
          label: zoomed ? "Close" : "Wide",
        });
        t = end;
        zoomed = !zoomed;
      }

      onProgress?.(100, `Detected 1 speaker · ${segments.length} reframe shots`);
      return { cameraSegments: segments, faceProfile, fallbackUsed: false };
    }

    return {
      cameraSegments: [makeWideSegment(0, realDur, transition)],
      faceProfile: { speakerCount: 0 },
      fallbackUsed: false,
    };
  } catch (err) {
    console.warn("[ZeroCut VirtualCam] Scan failed, falling back to Wide shot:", err);
    return fallback;
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
    canvas.width = 0;
    canvas.height = 0;
  }
}

export interface CameraTransformResult {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  scale: number;
  translateXPercent: number;
  translateYPercent: number;
  activeSegment: CameraSegment | null;
}

/**
 * Pure deterministic virtual camera transform evaluated identically by
 * BOTH StudioPlayer.tsx (CSS transform) AND webcodecsExport.ts (Canvas drawImage).
 * Guarantees ZERO black edges for any aspect ratio (16:9, 9:16, 1:1, original).
 */
export function getCameraTransformAtTime(
  time: number,
  cameraSegments: CameraSegment[],
  videoW: number,
  videoH: number,
  targetW: number,
  targetH: number
): CameraTransformResult {
  const safeVW = Math.max(1, videoW || 1280);
  const safeVH = Math.max(1, videoH || 720);
  const safeTW = Math.max(1, targetW || safeVW);
  const safeTH = Math.max(1, targetH || safeVH);

  const srcAspect = safeVW / safeVH;
  const dstAspect = safeTW / safeTH;

  // Base cover-fit source rectangle inside (safeVW, safeVH) matching target aspect
  let baseW = safeVW;
  let baseH = safeVH;
  if (srcAspect > dstAspect) {
    baseW = safeVH * dstAspect;
    baseH = safeVH;
  } else if (srcAspect < dstAspect) {
    baseW = safeVW;
    baseH = safeVW / dstAspect;
  }

  let focusX = 0.5;
  let focusY = 0.5;
  let scale = 1.0;
  let activeSegment: CameraSegment | null = null;

  if (cameraSegments && cameraSegments.length > 0) {
    let idx = cameraSegments.findIndex((seg) => time >= seg.start && time < seg.end);
    if (idx < 0) {
      if (time < cameraSegments[0].start) idx = 0;
      else idx = cameraSegments.length - 1;
    }
    const seg = cameraSegments[idx];
    activeSegment = seg;
    focusX = clamp(seg.focusX, 0, 1);
    focusY = clamp(seg.focusY, 0, 1);
    scale = clamp(seg.scale || 1.0, 1.0, 2.4);

    // Smooth 0.24s ease-out cubic pan when transition === "smooth"
    const PAN_DUR = 0.24;
    if (seg.transition === "smooth" && idx > 0 && time - seg.start < PAN_DUR && time >= seg.start) {
      const prev = cameraSegments[idx - 1];
      const p = easeOutCubic((time - seg.start) / PAN_DUR);
      const pX = clamp(prev.focusX, 0, 1);
      const pY = clamp(prev.focusY, 0, 1);
      const pS = clamp(prev.scale || 1.0, 1.0, 2.4);
      focusX = pX + (focusX - pX) * p;
      focusY = pY + (focusY - pY) * p;
      scale = pS + (scale - pS) * p;
    }
  }

  const sw = Math.min(safeVW, baseW / scale);
  const sh = Math.min(safeVH, baseH / scale);
  // Strictly clamp inside [0, videoW - sw] x [0, videoH - sh] -> ZERO black edges
  const sx = clamp(focusX * safeVW - sw / 2, 0, Math.max(0, safeVW - sw));
  const sy = clamp(focusY * safeVH - sh / 2, 0, Math.max(0, safeVH - sh));

  // Derive exact CSS translate(% of target box) + scale matching (sx, sy, sw, sh) 1:1
  const coverScale = Math.max(safeTW / safeVW, safeTH / safeVH);
  const coverW = safeVW * coverScale;
  const coverH = safeVH * coverScale;
  const maxTxPx = Math.max(0, (coverW * scale - safeTW) / 2);
  const maxTyPx = Math.max(0, (coverH * scale - safeTH) / 2);
  const cropCenterX = sx + sw / 2;
  const cropCenterY = sy + sh / 2;
  const rawTxPx = -(cropCenterX - safeVW / 2) * coverScale * scale;
  const rawTyPx = -(cropCenterY - safeVH / 2) * coverScale * scale;
  const txPx = clamp(rawTxPx, -maxTxPx, maxTxPx);
  const tyPx = clamp(rawTyPx, -maxTyPx, maxTyPx);

  return {
    sx,
    sy,
    sw,
    sh,
    scale,
    translateXPercent: (txPx / safeTW) * 100,
    translateYPercent: (tyPx / safeTH) * 100,
    activeSegment,
  };
}
