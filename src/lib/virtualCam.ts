/* Auto 3-Camera Virtual Angle Switching (V2.2 Phase 2).
   100% browser-side active-speaker detection via @mediapipe/tasks-vision FaceLandmarker.
   - Zero server cost
   - Graceful offline/WASM fallback (never blocks AI Auto-Edit)
   - Mathematically zero black edges for both 16:9 and 9:16 targets */

import { FilesetResolver, FaceDetector, FaceLandmarker } from "@mediapipe/tasks-vision";
import type { AIWordTimestamp, CameraAngle, CameraSegment, FaceProfile, VideoArchetype } from "./types";
import { uid } from "./types";

const MEDIAPIPE_WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm";
const FACE_LANDMARKER_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const FACE_DETECTOR_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite";

const CLOSEUP_SCALE = 1.95;
const MAX_SAMPLES = 60;
const INFER_MAX_W = 320;
const MIN_SHOT_HOLD_SEC = 2.8;
const WIDE_BREATHER_SEC = 18;
const SEEK_TIMEOUT_MS = 1600;

let landmarkerPromise: Promise<FaceLandmarker | null> | null = null;
let detectorPromise: Promise<FaceDetector | null> | null = null;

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
        minFaceDetectionConfidence: 0.25,
        minFacePresenceConfidence: 0.25,
        minTrackingConfidence: 0.25,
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

async function getFaceDetector(): Promise<FaceDetector | null> {
  if (detectorPromise) return detectorPromise;
  detectorPromise = (async () => {
    try {
      const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
      return await FaceDetector.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: FACE_DETECTOR_MODEL_URL,
        },
        minDetectionConfidence: 0.25,
        runningMode: "IMAGE",
      });
    } catch (err) {
      console.warn("[ZeroCut VirtualCam] FaceDetector fallback unavailable:", err);
      return null;
    }
  })();
  return detectorPromise;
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
  transition: "cut" | "smooth" = "cut",
  archetypeHint?: VideoArchetype | null
): Promise<VirtualCamAnalysisResult> {
  const safeDur = Math.max(0.5, durationSec || 1);
  const fallback: VirtualCamAnalysisResult = {
    cameraSegments: [makeWideSegment(0, safeDur, transition)],
    faceProfile: { speakerCount: 0 },
    fallbackUsed: true,
  };

  if (!videoUrl || typeof document === "undefined") return fallback;

  onProgress?.(5, "Loading speaker detector…");
  const [landmarker, detector] = await Promise.all([getFaceLandmarker(), getFaceDetector()]);
  if (!landmarker && !detector) return fallback;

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

    // Sparse low-load sampling: ~1.0s for podcast, ~1.5-2.0s for talking-head (capped at MAX_SAMPLES)
    const stepSec = archetypeHint === "podcast_interview" ? 1.0 : realDur <= 60 ? 1.5 : 2.0;
    const count = Math.min(MAX_SAMPLES, Math.max(6, Math.round(realDur / stepSec)));

    for (let i = 0; i < count; i++) {
      const t = (realDur * (i + 0.5)) / count;
      if (!(await seekVideo(video, t))) continue;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      try {
        const faces: Array<{ cx: number; cy: number; h: number; jaw: number }> = [];
        if (landmarker) {
          const res = landmarker.detect(canvas);
          const lms = res.faceLandmarks ?? [];
          const bs = res.faceBlendshapes ?? [];
          for (let idx = 0; idx < lms.length; idx++) {
            const box = computeFaceBox(lms[idx]);
            faces.push({ ...box, jaw: extractJawOpen(bs, idx) });
          }
        }
        // Side-profile fallback: if FaceLandmarker found < 2 faces, run BlazeFace FaceDetector
        if (faces.length < 2 && detector) {
          const dRes = detector.detect(canvas);
          const dets = dRes.detections ?? [];
          for (const det of dets) {
            const bb = det.boundingBox;
            if (!bb) continue;
            const cx = clamp((bb.originX + bb.width / 2) / canvas.width, 0.05, 0.95);
            const cy = clamp((bb.originY + bb.height / 2) / canvas.height, 0.05, 0.95);
            const h = Math.max(0.05, bb.height / canvas.height);
            // Skip duplicates overlapping an already-landmarked face
            if (faces.some((f) => Math.abs(f.cx - cx) < 0.14 && Math.abs(f.cy - cy) < 0.18)) continue;
            faces.push({ cx, cy, h, jaw: 0 });
          }
        }
        faces.sort((a, b) => a.cx - b.cx);
        samples.push({ time: t, faces: faces.slice(0, 2) });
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
    const onePlusSamples = samples.filter((s) => s.faces.length >= 1);
    const forceTwoSpeaker = archetypeHint === "podcast_interview" && onePlusSamples.length >= 2;

    // Case A: 2-Speaker Interview / Podcast (>= 20% 2-face frames OR podcast_interview archetype with >=1 face)
    if ((twoFaceRatio >= 0.2 && twoFaceSamples.length >= 2) || forceTwoSpeaker) {
      const avg = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length);
      let leftAnchor = { x: 0.28, y: 0.38, scale: CLOSEUP_SCALE };
      let rightAnchor = { x: 0.72, y: 0.38, scale: CLOSEUP_SCALE };

      if (twoFaceSamples.length >= 2) {
        leftAnchor = {
          x: clamp(avg(twoFaceSamples.map((s) => s.faces[0].cx)), 0.12, 0.48),
          y: clamp(avg(twoFaceSamples.map((s) => s.faces[0].cy)) - 0.04, 0.18, 0.72),
          scale: CLOSEUP_SCALE,
        };
        rightAnchor = {
          x: clamp(avg(twoFaceSamples.map((s) => s.faces[1].cx)), 0.52, 0.88),
          y: clamp(avg(twoFaceSamples.map((s) => s.faces[1].cy)) - 0.04, 0.18, 0.72),
          scale: CLOSEUP_SCALE,
        };
      } else {
        // Only 1 face visible (other speaker fully in profile): place detected face + mirrored opposite half
        const fx = avg(onePlusSamples.map((s) => s.faces[0].cx));
        const fy = clamp(avg(onePlusSamples.map((s) => s.faces[0].cy)) - 0.04, 0.18, 0.72);
        if (fx < 0.5) {
          leftAnchor = { x: clamp(fx, 0.12, 0.46), y: fy, scale: CLOSEUP_SCALE };
          rightAnchor = { x: 0.72, y: 0.38, scale: CLOSEUP_SCALE };
        } else {
          leftAnchor = { x: 0.28, y: 0.38, scale: CLOSEUP_SCALE };
          rightAnchor = { x: clamp(fx, 0.54, 0.88), y: fy, scale: CLOSEUP_SCALE };
        }
      }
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

/**
 * Build rhythmic, cinematic Virtual 3-Cam segments from Deepgram diarized words
 * mapped onto Left/Right detected speaker anchors (zero per-frame ML load).
 * - Smooth intro (wide 0..3s) and outro (wide final 4s)
 * - Periodic wide establishing breathers every ~24s
 * - Rapid <2s back-and-forth interjections hold wide instead of jittering
 * - Minimum 3.2s hold floor for close-ups
 */
export function buildCameraSegmentsFromDiarization(
  words: AIWordTimestamp[],
  faceProfile: FaceProfile | null | undefined,
  durationSec: number,
  transition: "cut" | "smooth" = "smooth"
): CameraSegment[] {
  const safeDur = Math.max(0.5, durationSec || 1);
  const diarized = words.filter((w) => typeof w.speaker === "number" && w.start < safeDur);
  const uniqueSpeakers = Array.from(new Set(diarized.map((w) => w.speaker!))).sort((a, b) => a - b);
  if (diarized.length === 0 || uniqueSpeakers.length < 2) {
    return [makeWideSegment(0, safeDur, transition)];
  }

  const leftAnchor = faceProfile?.left ?? { x: 0.28, y: 0.38, scale: CLOSEUP_SCALE };
  const rightAnchor = faceProfile?.right ?? { x: 0.72, y: 0.38, scale: CLOSEUP_SCALE };
  const map: Record<number, "left" | "right"> = faceProfile?.speakerIdToSide ?? {
    [uniqueSpeakers[0]]: "left",
    [uniqueSpeakers[1]]: "right",
  };
  const DIARIZED_MIN_HOLD_SEC = 3.2;
  const BREATHER_INTERVAL_SEC = 24.0;
  const BREATHER_DUR_SEC = 4.0;
  const INTRO_WIDE_SEC = Math.min(3.0, safeDur * 0.12);
  const OUTRO_WIDE_START = safeDur > 16 ? safeDur - 4.0 : safeDur;

  // Group contiguous word turns by speaker ID
  const rawTurns: Array<{ start: number; end: number; angle: CameraAngle }> = [];
  for (let i = 0; i < diarized.length; i++) {
    const w = diarized[i];
    const side = map[w.speaker!] ?? (w.speaker! % 2 === 0 ? "left" : "right");
    const angle: CameraAngle = side === "left" ? "speaker_left" : "speaker_right";
    const last = rawTurns[rawTurns.length - 1];
    if (last && last.angle === angle) {
      last.end = Math.min(safeDur, Math.max(last.end, w.end));
    } else {
      rawTurns.push({ start: Math.max(0, w.start), end: Math.min(safeDur, Math.max(w.start + 0.3, w.end)), angle });
    }
  }

  if (rawTurns.length === 0) return [makeWideSegment(0, safeDur, transition)];

  const segs: CameraSegment[] = [];
  const push = (angle: CameraAngle, start: number, end: number) => {
    const s0 = round2(Math.max(0, start));
    const s1 = round2(Math.min(safeDur, end));
    if (s1 - s0 <= 0.15) return;
    const prev = segs[segs.length - 1];
    if (prev && prev.angle === angle) {
      prev.end = s1;
      return;
    }
    const anchor = angle === "speaker_left" ? leftAnchor : angle === "speaker_right" ? rightAnchor : null;
    segs.push({
      id: uid(),
      start: s0,
      end: s1,
      angle,
      focusX: anchor ? round2(anchor.x) : 0.5,
      focusY: anchor ? round2(anchor.y) : 0.5,
      scale: anchor ? anchor.scale : 1.0,
      transition,
      label: angle === "speaker_left" ? "Left" : angle === "speaker_right" ? "Right" : "Wide",
    });
  };

  if (INTRO_WIDE_SEC > 0.2) {
    push("wide", 0, INTRO_WIDE_SEC);
  }
  let lastWideAt = 0;

  for (let i = 0; i < rawTurns.length; i++) {
    const turn = rawTurns[i];
    const nextStart = i < rawTurns.length - 1 ? rawTurns[i + 1].start : OUTRO_WIDE_START;
    const tStart = Math.max(INTRO_WIDE_SEC, turn.start);
    const tEnd = Math.min(OUTRO_WIDE_START, nextStart);
    const turnDur = tEnd - tStart;
    if (turnDur <= 0.15) continue;

    // Rapid <2s back-and-forth interjections -> hold wide instead of jumpy cuts
    if (turnDur < 2.0) {
      push("wide", tStart, tEnd);
      lastWideAt = tEnd;
      continue;
    }

    // Periodic wide establishing breather every ~24s
    if (tStart - lastWideAt >= BREATHER_INTERVAL_SEC && turnDur >= 8.0) {
      push("wide", tStart, Math.min(tEnd, tStart + BREATHER_DUR_SEC));
      lastWideAt = Math.min(tEnd, tStart + BREATHER_DUR_SEC);
      push(turn.angle, lastWideAt, tEnd);
      continue;
    }

    const prev = segs[segs.length - 1];
    if (prev && prev.angle !== "wide" && prev.angle !== turn.angle && prev.end - prev.start < DIARIZED_MIN_HOLD_SEC) {
      push("wide", tStart, tEnd);
      lastWideAt = tEnd;
    } else {
      push(turn.angle, tStart, tEnd);
    }
  }

  if (OUTRO_WIDE_START < safeDur - 0.2) {
    push("wide", OUTRO_WIDE_START, safeDur);
  }
  return segs.length > 0 ? segs : [makeWideSegment(0, safeDur, transition)];
}

/**
 * Safety-net rhythmic 3-Cam generator for 2-person videos when MediaPipe detects
 * Left + Right faces but transcript lacks diarized speaker IDs (e.g. Groq failover).
 * Aligns switches to natural sentence/pause boundaries (4s-8s holds), intro/outro wide.
 */
export function buildRhythmicFallbackCamSegments(
  words: AIWordTimestamp[],
  faceProfile: FaceProfile | null | undefined,
  durationSec: number,
  transition: "cut" | "smooth" = "smooth"
): CameraSegment[] {
  const safeDur = Math.max(0.5, durationSec || 1);
  if (safeDur < 8) return [makeWideSegment(0, safeDur, transition)];

  const leftAnchor = faceProfile?.left ?? { x: 0.28, y: 0.38, scale: CLOSEUP_SCALE };
  const rightAnchor = faceProfile?.right ?? { x: 0.72, y: 0.38, scale: CLOSEUP_SCALE };
  const introEnd = Math.min(3.0, safeDur * 0.1);
  const outroStart = safeDur > 18 ? safeDur - 4.0 : safeDur;

  // Natural pause/sentence break timestamps spaced inside [introEnd, outroStart]
  const breaks: number[] = [];
  for (let i = 1; i < words.length; i++) {
    const prev = words[i - 1];
    const cur = words[i];
    if (cur.start <= introEnd + 2 || cur.start >= outroStart - 2) continue;
    if (cur.start - prev.end >= 0.38 || /[.!?।]$/.test(prev.word)) {
      breaks.push(cur.start);
    }
  }

  const segs: CameraSegment[] = [];
  const push = (angle: CameraAngle, start: number, end: number) => {
    const s0 = round2(Math.max(0, start));
    const s1 = round2(Math.min(safeDur, end));
    if (s1 - s0 <= 0.2) return;
    const prev = segs[segs.length - 1];
    if (prev && prev.angle === angle) {
      prev.end = s1;
      return;
    }
    const anchor = angle === "speaker_left" ? leftAnchor : angle === "speaker_right" ? rightAnchor : null;
    segs.push({
      id: uid(),
      start: s0,
      end: s1,
      angle,
      focusX: anchor ? round2(anchor.x) : 0.5,
      focusY: anchor ? round2(anchor.y) : 0.5,
      scale: anchor ? anchor.scale : 1.0,
      transition,
      label: angle === "speaker_left" ? "Left" : angle === "speaker_right" ? "Right" : "Wide",
    });
  };

  push("wide", 0, introEnd);
  const cycle: CameraAngle[] = ["speaker_left", "speaker_right", "wide", "speaker_right", "speaker_left", "wide"];
  let t = introEnd;
  let step = 0;
  while (t < outroStart - 1.5) {
    const targetHold = cycle[step % cycle.length] === "wide" ? 4.0 : 6.0;
    const targetEnd = Math.min(outroStart, t + targetHold);
    const snap = breaks.find((b) => b >= t + 4.0 && b <= Math.min(outroStart, t + 8.0));
    const end = snap ?? targetEnd;
    push(cycle[step % cycle.length], t, end);
    t = end;
    step++;
  }
  if (outroStart < safeDur - 0.2) {
    push("wide", outroStart, safeDur);
  }
  return segs.length > 0 ? segs : [makeWideSegment(0, safeDur, transition)];
}

export interface NormalizedFaceBox {
  x: number; // normalized center X (0..1)
  y: number; // normalized center Y (0..1)
  scale?: number;
}

/**
 * Mean absolute grayscale pixel difference inside the inner lower-third mouth ROI
 * of a detected face box (tightened to avoid forehead/shoulder nod motion).
 */
export function computeMouthRoiMotionDelta(
  prevGray: Uint8Array,
  nextGray: Uint8Array,
  width: number,
  height: number,
  faceCenter: NormalizedFaceBox
): number {
  if (width <= 0 || height <= 0 || prevGray.length !== nextGray.length) return 0;
  const roiHalfW = Math.max(3, Math.round(width * 0.055));
  const roiHalfH = Math.max(2, Math.round(height * 0.042));
  const cx = Math.round(clamp(faceCenter.x, 0.08, 0.92) * width);
  // Inner lower-third mouth crop sits below face center
  const cy = Math.round(clamp(faceCenter.y + 0.105, 0.12, 0.94) * height);

  const x0 = Math.max(0, cx - roiHalfW);
  const x1 = Math.min(width - 1, cx + roiHalfW);
  const y0 = Math.max(0, cy - roiHalfH);
  const y1 = Math.min(height - 1, cy + roiHalfH);

  let sum = 0;
  let count = 0;
  for (let y = y0; y <= y1; y++) {
    const rowOff = y * width;
    for (let x = x0; x <= x1; x++) {
      const idx = rowOff + x;
      sum += Math.abs(nextGray[idx] - prevGray[idx]);
      count++;
    }
  }
  return count > 0 ? sum / count : 0;
}

/**
 * Differential lower-mouth activity resolver (V5.1).
 * Subtracts each speaker's silent-turn baseline energy from their active-turn energy
 * so listener head-nods / body sway cancel out cleanly:
 *   leftSpk0Score  = spk0Left  - spk1Left
 *   rightSpk0Score = spk0Right - spk1Right
 */
export function resolveSpeakerSideFromMouthMotion(
  spk0LeftDelta: number,
  spk0RightDelta: number,
  spk1LeftDelta: number,
  spk1RightDelta: number,
  silentLeftBaseline = 0,
  silentRightBaseline = 0
): Record<number, "left" | "right"> {
  const s0L = Math.max(0, spk0LeftDelta - silentLeftBaseline);
  const s0R = Math.max(0, spk0RightDelta - silentRightBaseline);
  const s1L = Math.max(0, spk1LeftDelta - silentLeftBaseline);
  const s1R = Math.max(0, spk1RightDelta - silentRightBaseline);
  // Differential net gain: speaker 0 active-minus-silent energy on Right vs Left
  const spk0OnRightGain = (s0R - s1R) - (s0L - s1L);
  return spk0OnRightGain > 0
    ? { 0: "right", 1: "left" }
    : { 0: "left", 1: "right" };
}

function findFirstSpeakerWindow(
  words: AIWordTimestamp[],
  speakerId: number,
  durationSec: number,
  minDurSec = 1.5
): { start: number; end: number } | null {
  let runStart: number | null = null;
  let runEnd = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w.start >= durationSec) break;
    if (w.speaker === speakerId) {
      if (runStart === null) {
        runStart = Math.max(0, w.start);
        runEnd = Math.min(durationSec, w.end);
      } else if (w.start - runEnd <= 1.2) {
        runEnd = Math.min(durationSec, Math.max(runEnd, w.end));
      } else {
        if (runEnd - runStart >= minDurSec) {
          return { start: runStart, end: Math.min(runEnd, runStart + 4.0) };
        }
        runStart = Math.max(0, w.start);
        runEnd = Math.min(durationSec, w.end);
      }
    } else if (runStart !== null) {
      if (runEnd - runStart >= minDurSec) {
        return { start: runStart, end: Math.min(runEnd, runStart + 4.0) };
      }
      runStart = null;
    }
  }
  if (runStart !== null && runEnd - runStart >= minDurSec) {
    return { start: runStart, end: Math.min(runEnd, runStart + 4.0) };
  }
  return null;
}

/**
 * Lightweight lip-motion auto-calibration (6 tiny frames x 2 speakers, <1.5s cap).
 * Fixes Deepgram's first-speaker-is-0 inversion when the Host sits on the RIGHT.
 */
export async function calibrateSpeakerSidesByLipMotion(
  videoUrl: string,
  words: AIWordTimestamp[],
  faceProfile: FaceProfile | null | undefined,
  durationSec: number
): Promise<Record<number, "left" | "right"> | null> {
  if (!videoUrl || typeof document === "undefined") return null;
  const leftFace = faceProfile?.left ?? { x: 0.28, y: 0.38, scale: CLOSEUP_SCALE };
  const rightFace = faceProfile?.right ?? { x: 0.72, y: 0.38, scale: CLOSEUP_SCALE };
  const w0 = findFirstSpeakerWindow(words, 0, durationSec, 1.5);
  const w1 = findFirstSpeakerWindow(words, 1, durationSec, 1.5);
  if (!w0 || !w1) return null;

  const CALIB_W = 240;
  const CALIB_FRAMES = 6;
  const CALIB_BUDGET_MS = 1450;

  const work = async (): Promise<Record<number, "left" | "right"> | null> => {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.crossOrigin = "anonymous";
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;

    try {
      video.src = videoUrl;
      const metaOk = await waitForEvent(video, "loadedmetadata", 600);
      if (!metaOk || video.videoWidth <= 0 || video.videoHeight <= 0) return null;
      const cw = CALIB_W;
      const ch = Math.max(60, Math.round((CALIB_W * video.videoHeight) / video.videoWidth));
      canvas.width = cw;
      canvas.height = ch;

      const sampleWindow = async (win: { start: number; end: number }) => {
        let prevGray: Uint8Array | null = null;
        let leftSum = 0;
        let rightSum = 0;
        const step = (win.end - win.start) / Math.max(1, CALIB_FRAMES - 1);
        for (let i = 0; i < CALIB_FRAMES; i++) {
          const ts = win.start + i * step;
          const ok = await seekVideo(video, ts);
          if (!ok) continue;
          ctx.drawImage(video, 0, 0, cw, ch);
          const rgba = ctx.getImageData(0, 0, cw, ch).data;
          const gray = new Uint8Array(cw * ch);
          for (let p = 0; p < gray.length; p++) {
            const j = p * 4;
            gray[p] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
          }
          if (prevGray) {
            leftSum += computeMouthRoiMotionDelta(prevGray, gray, cw, ch, leftFace);
            rightSum += computeMouthRoiMotionDelta(prevGray, gray, cw, ch, rightFace);
          }
          prevGray = gray;
        }
        return { leftSum, rightSum };
      };

      const d0 = await sampleWindow(w0);
      const d1 = await sampleWindow(w1);
      if (d0.leftSum + d0.rightSum + d1.leftSum + d1.rightSum <= 0.1) return null;
      return resolveSpeakerSideFromMouthMotion(d0.leftSum, d0.rightSum, d1.leftSum, d1.rightSum);
    } catch {
      return null;
    } finally {
      video.pause();
      video.removeAttribute("src");
      video.load();
      canvas.width = 0;
      canvas.height = 0;
    }
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    work(),
    new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), CALIB_BUDGET_MS);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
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
