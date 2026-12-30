/* Hardware-Accelerated Browser-Native MP4 Exporter (Phase 3 + Phase 4 Hardening).
   Uses WebCodecs (VideoEncoder + AudioEncoder) + mp4-muxer + Canvas 2D
   overlayRenderer.ts so final MP4 matches live preview 1:1.

   Phase 4 VFR-to-CFR & OOM hardening:
   - Strictly monotonic CFR 30 fps VideoFrame timestamps (frameIdx * Math.round(1_000_000 / fps))
   - Exact frame count synced to total offline-mixed audio sample duration (zero A/V drift)
   - 1500ms seeked timeout + single-retry guard for VFR / corrupted phone frames
   - Device-aware maxEdge cap (1080p budget mobile, up to 4K desktop Pro)
   - Explicit WebCodecsMidExportError for 1-click FFmpeg.wasm fallback UI
   - Releases canvas buffers (width=0, height=0), AudioBuffers, ObjectURLs, VideoFrame, AudioData */

import {
  ArrayBufferTarget,
  FileSystemWritableFileStreamTarget,
  Muxer,
} from "mp4-muxer";
import type {
  AIZoomPoint,
  BrollClip,
  CameraSegment,
  CaptionAnimationStyle,
  CaptionCue,
  CaptionTemplateId,
  ExportEncoderMode,
  FaceProfile,
  KeepSegment,
  MotionGraphicItem,
  Settings,
  VideoEffectItem,
} from "./types";
import { decodeAudio } from "./audio";
import { renderMixedAudio } from "./audioStudio";
import { buildSfxEvents } from "./sfxEngine";
import { createFastVideoFrameReader, type FastVideoFrameReader } from "./fastVideoDecoder";
import { hasActiveBehindWaveMotion, resolveMotionDisplayMode } from "./motionGraphics";
import {
  getSpeakerCropRectForSpotlight,
  releaseSegmentationScratch,
  segmentPersonCutout,
  segmentSingleSpeakerFrozenCutout,
} from "./personSegmentation";
import { getCameraTransformAtTime } from "./virtualCam";
import {
  buildZoomEvents,
  computeActiveBgBlurPx,
  ensureDevanagariFont,
  getOutputDims,
  getOutputDuration,
  renderVideoFrame,
  type ActiveBrollFrame,
} from "./overlayRenderer";

export interface WebCodecsExportOptions {
  keeps: KeepSegment[];
  settings: Settings;
  cues: CaptionCue[];
  aiZoomPoints: AIZoomPoint[];
  aiHookText?: string;
  brollClips?: BrollClip[];
  motionGraphics?: MotionGraphicItem[];
  motionAccentColor?: string;
  videoEffects?: VideoEffectItem[];
  effectsEnabled?: boolean;
  captionTemplateId?: CaptionTemplateId;
  captionAnimationStyle?: CaptionAnimationStyle;
  emphasisWords?: string[];
  cameraSegments?: CameraSegment[];
  faceProfile?: FaceProfile | null;
  virtualCamEnabled?: boolean;
  customMusicBuffer: AudioBuffer | null;
  showWatermark: boolean;
  fps?: number;
  maxEdge?: number; // from deviceGuardrails
  signal?: AbortSignal;
}

export interface WebCodecsExportResult {
  blob: Blob;
  mime: string;
  engine: "webcodecs";
  usedOpfs: boolean;
  width: number;
  height: number;
  durationSec: number;
  encoderLabel?: string;
}

export class WebCodecsMidExportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebCodecsMidExportError";
  }
}

const H264_CANDIDATES = [
  "avc1.640033", // High Profile Level 5.1 (4K)
  "avc1.640032", // High Profile Level 5.0 (4K/1080p60)
  "avc1.640028", // High Profile Level 4.0 (1080p)
  "avc1.4d002a", // Main Profile Level 4.2
  "avc1.4d0028", // Main Profile Level 4.0
  "avc1.42e01f", // Constrained Baseline Level 3.1
  "avc1.42001f", // Baseline Level 3.1
];

const SEEK_TIMEOUT_MS = 1500;

export function resolveVideoBitrateBps(settings: Settings): number {
  const preset = settings.exportBitratePreset ?? "high";
  const res = settings.exportResolution ?? "1080p";
  if (preset === "draft") return 4_000_000;
  if (preset === "balanced") return res === "4k" ? 22_000_000 : res === "720p" ? 8_000_000 : res === "480p" ? 4_000_000 : 12_000_000;
  if (preset === "high") return res === "4k" ? 32_000_000 : res === "720p" ? 10_000_000 : res === "480p" ? 5_000_000 : 16_000_000;
  if (preset === "master") return res === "4k" ? 40_000_000 : 24_000_000;
  if (preset === "custom") {
    const mbps = Math.max(2, Math.min(50, settings.exportCustomBitrateMbps ?? 16));
    return Math.round(mbps * 1_000_000);
  }
  return res === "4k" ? 32_000_000 : res === "720p" ? 10_000_000 : res === "480p" ? 5_000_000 : 16_000_000;
}

export function resolveResolutionMaxEdge(res: Settings["exportResolution"], fallbackMaxEdge: number): number {
  if (res === "480p") return 854;
  if (res === "720p") return 1280;
  if (res === "1080p") return 1920;
  if (res === "4k") return 3840;
  return fallbackMaxEdge;
}

export interface PickedEncoderConfig {
  config: VideoEncoderConfig;
  label: string;
}

function accelerationOrder(mode: ExportEncoderMode): HardwareAcceleration[] {
  if (mode === "software") return ["prefer-software", "no-preference"];
  if (mode === "hardware") return ["prefer-hardware", "no-preference"];
  return ["prefer-hardware", "no-preference", "prefer-software"];
}

export async function pickSupportedVideoEncoderConfig(
  width: number,
  height: number,
  framerate: number,
  bitrate: number,
  mode: ExportEncoderMode = "auto"
): Promise<PickedEncoderConfig | null> {
  const evenW = Math.max(2, Math.floor(width / 2) * 2);
  const evenH = Math.max(2, Math.floor(height / 2) * 2);
  const accels = accelerationOrder(mode);

  for (const hardwareAcceleration of accels) {
    for (const codec of H264_CANDIDATES) {
      for (const latencyMode of ["quality", "realtime"] as const) {
        const candidate: VideoEncoderConfig = {
          codec,
          width: evenW,
          height: evenH,
          framerate,
          bitrate,
          bitrateMode: "variable",
          latencyMode,
          hardwareAcceleration,
        };
        try {
          const check = await VideoEncoder.isConfigSupported(candidate);
          if (check.supported) {
            const hwTag =
              hardwareAcceleration === "prefer-hardware"
                ? "HW"
                : hardwareAcceleration === "prefer-software"
                  ? "SW"
                  : "Auto";
            return {
              config: check.config ?? candidate,
              label: `${codec} (${hwTag} · ${latencyMode === "quality" ? "HQ" : "RT"})`,
            };
          }
        } catch {
          /* try next codec/accel/latency combination */
        }
      }
    }
  }
  return null;
}

export async function isWebCodecsExportSupported(): Promise<boolean> {
  if (
    typeof VideoEncoder === "undefined" ||
    typeof AudioEncoder === "undefined" ||
    typeof VideoFrame === "undefined" ||
    typeof AudioData === "undefined"
  ) {
    return false;
  }
  try {
    const vSupport = await pickSupportedVideoEncoderConfig(1280, 720, 30, 8_000_000, "auto");
    if (!vSupport) return false;
    const aSupport = await AudioEncoder.isConfigSupported({
      codec: "mp4a.40.2",
      numberOfChannels: 2,
      sampleRate: 48000,
      bitrate: 192_000,
    });
    return aSupport.supported === true;
  } catch {
    return false;
  }
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const err = new Error("Export cancelled");
    err.name = "AbortError";
    throw err;
  }
}

function loadVideoForExport(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.src = url;
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    v.crossOrigin = "anonymous";
    const onOk = () => {
      cleanup();
      resolve(v);
    };
    const onErr = () => {
      cleanup();
      reject(new Error("Could not load source video for WebCodecs export"));
    };
    const cleanup = () => {
      v.removeEventListener("loadeddata", onOk);
      v.removeEventListener("error", onErr);
    };
    v.addEventListener("loadeddata", onOk, { once: true });
    v.addEventListener("error", onErr, { once: true });
  });
}

function seekOnce(video: HTMLVideoElement, time: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const err = new Error("Export cancelled");
      err.name = "AbortError";
      return reject(err);
    }
    const clamped = Math.max(0, Math.min(Math.max(0, (video.duration || 0) - 0.002), time));
    if (Math.abs(video.currentTime - clamped) < 0.002 && video.readyState >= 2) {
      return resolve();
    }

    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("seek_timeout"));
    }, SEEK_TIMEOUT_MS);

    const onSeeked = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      const err = new Error("Export cancelled");
      err.name = "AbortError";
      reject(err);
    };
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener("seeked", onSeeked);
      signal?.removeEventListener("abort", onAbort);
    };
    video.addEventListener("seeked", onSeeked, { once: true });
    signal?.addEventListener("abort", onAbort, { once: true });
    video.currentTime = clamped;
  });
}

/** VFR-safe seek with 1500ms timeout and single-retry nudging past stuck keyframes. */
async function seekVideoWithRetry(
  video: HTMLVideoElement,
  time: number,
  signal?: AbortSignal
): Promise<void> {
  try {
    await seekOnce(video, time, signal);
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    // Single retry nudging forward by 1 frame (33ms) to step past a corrupted/VFR timestamp
    try {
      await seekOnce(video, time + 0.033, signal);
    } catch (retryErr) {
      if ((retryErr as Error).name === "AbortError") throw retryErr;
      // Keep rendering the last decoded frame rather than hanging export forever
    }
  }
}

async function waitForQueueDrain(encoder: VideoEncoder | AudioEncoder, maxQueue = 8): Promise<void> {
  while (encoder.encodeQueueSize > maxQueue && encoder.state === "configured") {
    await new Promise((r) => setTimeout(r, 4));
  }
}

/** Map a CFR output frame index onto its exact source timestamp across kept segments. */
function mapOutputFrameToSourceTime(outputTime: number, keeps: KeepSegment[]): number {
  let acc = 0;
  for (let i = 0; i < keeps.length; i++) {
    const k = keeps[i];
    const len = k.end - k.start;
    if (outputTime < acc + len || i === keeps.length - 1) {
      const local = Math.max(0, Math.min(len - 0.001, outputTime - acc));
      return k.start + local;
    }
    acc += len;
  }
  return keeps[0]?.start ?? 0;
}

async function loadBrollMedia(clip: BrollClip): Promise<HTMLVideoElement | HTMLImageElement | null> {
  if (!clip.url) return null;
  const TIMEOUT_MS = 6000;
  if (clip.mediaType === "image") {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      const timer = setTimeout(() => resolve(null), TIMEOUT_MS);
      img.onload = () => {
        clearTimeout(timer);
        resolve(img);
      };
      img.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
      img.src = clip.url;
    });
  }

  return new Promise((resolve) => {
    const v = document.createElement("video");
    v.crossOrigin = "anonymous";
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    const timer = setTimeout(() => {
      v.pause();
      v.removeAttribute("src");
      v.load();
      resolve(null);
    }, TIMEOUT_MS);
    const cleanup = () => {
      clearTimeout(timer);
      v.removeEventListener("loadeddata", onOk);
      v.removeEventListener("error", onErr);
    };
    const onOk = () => {
      cleanup();
      resolve(v);
    };
    const onErr = () => {
      cleanup();
      resolve(null);
    };
    v.addEventListener("loadeddata", onOk, { once: true });
    v.addEventListener("error", onErr, { once: true });
    v.src = clip.url;
  });
}

export async function exportWithWebCodecs(
  file: Blob,
  opts: WebCodecsExportOptions,
  onProgress?: (pct: number, stage: string) => void
): Promise<WebCodecsExportResult> {
  const fps = opts.settings.exportFps ?? opts.fps ?? 30;
  const desiredEdge = resolveResolutionMaxEdge(opts.settings.exportResolution, opts.maxEdge ?? 1920);
  const maxEdge = opts.maxEdge ? Math.min(opts.maxEdge, desiredEdge) : desiredEdge;
  const encoderMode: ExportEncoderMode = opts.settings.exportEncoderMode ?? "auto";
  const audioBitrateBps = (opts.settings.exportAudioBitrateKbps ?? 192) * 1000;
  const keeps = opts.keeps.filter((k) => k.end - k.start > 0.02);
  if (!keeps.length) throw new Error("Nothing to export — all segments are cut");

  const videoUrl = URL.createObjectURL(file);
  let opfsDir: FileSystemDirectoryHandle | null = null;
  let opfsFileName: string | null = null;
  let writable: FileSystemWritableFileStream | null = null;
  let videoEncoder: VideoEncoder | null = null;
  let audioEncoder: AudioEncoder | null = null;
  let video: HTMLVideoElement | null = null;
  let fastReader: FastVideoFrameReader | null = null;
  let segScratchCanvas: HTMLCanvasElement | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let mixedAudio: AudioBuffer | null = null;
  const brollMediaMap = new Map<string, HTMLVideoElement | HTMLImageElement>();

  try {
    throwIfAborted(opts.signal);
    onProgress?.(2, "Preparing WebCodecs renderer…");

    const allText =
      opts.cues.map((c) => c.text).join(" ") +
      " " +
      (opts.settings.hookText || opts.aiHookText || "");
    await ensureDevanagariFont(allText);

    video = await loadVideoForExport(videoUrl);
    const realVideoDur = isFinite(video.duration) && video.duration > 0 ? video.duration : Infinity;
    // Clamp keeps strictly inside real <video> duration to guarantee zero black tail frames
    const clampedKeeps = keeps
      .map((k) => ({ start: Math.max(0, Math.min(realVideoDur, k.start)), end: Math.max(0, Math.min(realVideoDur, k.end)) }))
      .filter((k) => k.end - k.start > 0.02);
    if (!clampedKeeps.length) throw new Error("Nothing to export — kept segments fall outside video duration");
    keeps.length = 0;
    keeps.push(...clampedKeeps);
    const rawDims = getOutputDims(
      video.videoWidth,
      video.videoHeight,
      opts.settings.ratio,
      maxEdge
    );
    const outW = Math.max(2, Math.floor(rawDims.w / 2) * 2);
    const outH = Math.max(2, Math.floor(rawDims.h / 2) * 2);
    const bitrate = resolveVideoBitrateBps(opts.settings);
    const pickedEncoder = await pickSupportedVideoEncoderConfig(outW, outH, fps, bitrate, encoderMode);
    if (!pickedEncoder) {
      throw new WebCodecsMidExportError(
        `No supported H.264 WebCodecs profile found for ${outW}×${outH} @ ${fps}fps (${encoderMode}). Try 720p/1080p or FFmpeg fallback.`
      );
    }
    onProgress?.(3, `Encoder ready: ${pickedEncoder.label} · ${outW}×${outH} @ ${fps}fps`);

    const keepsDur = getOutputDuration(keeps);
    const frameDurUs = Math.round(1_000_000 / fps);
    const zoomEvents = buildZoomEvents(opts.settings, opts.aiZoomPoints, keeps);
    const hasHook = Boolean(
      opts.settings.hookEnabled && (opts.settings.hookText || opts.aiHookText || "").trim()
    );

    // Preload B-roll media (skip any clip that fails cleanly without crashing export)
    const activeClips = (opts.brollClips ?? []).filter((b) => b.end > b.start + 0.1 && b.url);
    if (activeClips.length > 0) {
      onProgress?.(4, `Preloading ${activeClips.length} B-roll clip${activeClips.length === 1 ? "" : "s"}…`);
      await Promise.all(
        activeClips.map(async (clip) => {
          const loaded = await loadBrollMedia(clip);
          if (loaded) brollMediaMap.set(clip.id, loaded);
        })
      );
    }

    // 1) Decode & mix audio offline with micro-crossfades, Voice Polish, ducked music & SFX
    throwIfAborted(opts.signal);
    onProgress?.(6, "Mixing audio (crossfades + voice polish)…");
    try {
      const srcAudio = await decodeAudio(file);
      const sfxEvents = buildSfxEvents({
        settings: opts.settings,
        keeps,
        zoomEvents,
        motionGraphics: opts.motionGraphics,
        brollClips: opts.brollClips,
        videoEffects: opts.effectsEnabled ? opts.videoEffects : [],
        hasHook,
      });
      mixedAudio = await renderMixedAudio(
        srcAudio,
        keeps,
        opts.settings,
        zoomEvents,
        hasHook,
        opts.customMusicBuffer,
        48000,
        sfxEvents
      );
    } catch {
      mixedAudio = null;
    }

    // Lock CFR total duration precisely to min(mixedAudio, realVideoDur) — ZERO black tail frames!
    const rawMixedDur = mixedAudio ? mixedAudio.length / mixedAudio.sampleRate : keepsDur;
    const exactDurationSec = Math.min(rawMixedDur, keepsDur, realVideoDur);
    const totalFrames = Math.max(1, Math.round(exactDurationSec * fps));

    // 2) Create mp4-muxer target (prefer OPFS streaming to keep RAM low on 4GB devices)
    let target: ArrayBufferTarget | FileSystemWritableFileStreamTarget;
    let usedOpfs = false;
    try {
      if (typeof navigator !== "undefined" && navigator.storage?.getDirectory) {
        opfsDir = await navigator.storage.getDirectory();
        opfsFileName = `zerocut_export_${Date.now()}.mp4`;
        const handle = await opfsDir.getFileHandle(opfsFileName, { create: true });
        writable = await handle.createWritable();
        target = new FileSystemWritableFileStreamTarget(writable);
        usedOpfs = true;
      } else {
        target = new ArrayBufferTarget();
      }
    } catch {
      opfsDir = null;
      opfsFileName = null;
      writable = null;
      target = new ArrayBufferTarget();
      usedOpfs = false;
    }

    const muxer = new Muxer({
      target,
      video: { codec: "avc", width: outW, height: outH, frameRate: fps },
      audio: mixedAudio
        ? { codec: "aac", numberOfChannels: 2, sampleRate: mixedAudio.sampleRate }
        : undefined,
      fastStart: usedOpfs ? false : "in-memory",
    });

    // 3) Configure VideoEncoder & AudioEncoder with explicit mid-export error reporting
    let encoderError: WebCodecsMidExportError | null = null;

    videoEncoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (err) => {
        encoderError = new WebCodecsMidExportError(
          `VideoEncoder failed: ${err instanceof Error ? err.message : String(err)}`
        );
      },
    });
    videoEncoder.configure(pickedEncoder.config);

    if (mixedAudio) {
      audioEncoder = new AudioEncoder({
        output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
        error: (err) => {
          encoderError = new WebCodecsMidExportError(
            `AudioEncoder failed: ${err instanceof Error ? err.message : String(err)}`
          );
        },
      });
      audioEncoder.configure({
        codec: "mp4a.40.2",
        numberOfChannels: 2,
        sampleRate: mixedAudio.sampleRate,
        bitrate: audioBitrateBps,
      });
    }

    // 4) Canvas 2D renderer (shared 1:1 with StudioPlayer preview)
    canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("Canvas 2D context unavailable");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    // Try 15x-25x faster Hardware MP4Box + VideoDecoder reader FIRST!
    fastReader = await createFastVideoFrameReader(file, keeps).catch(() => null);
    const decodeModeLabel = fastReader ? "Fast Hardware Decoder" : "Compatibility Fallback";
    const encodeStartMs = performance.now();

    // 5) Strictly monotonic CFR loop matched to exact mixed audio duration
    onProgress?.(12, `${decodeModeLabel} · 0/${totalFrames} frames…`);

    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      throwIfAborted(opts.signal);
      if (encoderError) throw encoderError;

      const outputTime = frameIdx / fps;
      const sourceTime = mapOutputFrameToSourceTime(outputTime, keeps);

      let drawSource: HTMLVideoElement | VideoFrame = video;
      let usedFastFrame = false;
      if (fastReader) {
        const hwFrame = await fastReader.getFrameAt(sourceTime);
        if (hwFrame) {
          drawSource = hwFrame;
          usedFastFrame = true;
        } else {
          await seekVideoWithRetry(video, sourceTime, opts.signal);
        }
      } else {
        await seekVideoWithRetry(video, sourceTime, opts.signal);
      }

      let activeBroll: ActiveBrollFrame | null = null;
      if (brollMediaMap.size > 0 && activeClips.length > 0) {
        const hit = activeClips.find((b) => sourceTime >= b.start && sourceTime <= b.end);
        if (hit) {
          const media = brollMediaMap.get(hit.id);
          if (media) {
            const localTime = Math.max(0, sourceTime - hit.start);
            if (media instanceof HTMLVideoElement) {
              const bDur = isFinite(media.duration) && media.duration > 0 ? media.duration : 0;
              const seekT = bDur > 0 ? localTime % bDur : localTime;
              await seekVideoWithRetry(media, seekT, opts.signal);
            }
            activeBroll = { clip: hit, media, localTime };
          }
        }
      }

      // Skip MediaPipe ImageSegmenter completely on normal frames (5x extra speedup!)
      const activeSpotlight = opts.motionGraphics?.find(
        (m) =>
          sourceTime >= m.start &&
          sourceTime <= m.end &&
          resolveMotionDisplayMode(m) === "spotlight"
      );
      const needsDepthCutout =
        opts.cues.length > 0 &&
        (opts.captionTemplateId ?? opts.settings.captionTemplateId) === "depth_behind";
      const needsBehindWave = hasActiveBehindWaveMotion(opts.motionGraphics, sourceTime);
      const needsBokehCutout =
        computeActiveBgBlurPx(opts.settings.bgBlurMode, sourceTime, opts.motionGraphics) > 0.25;

      let personCutoutCanvas: HTMLCanvasElement | null = null;
      if (activeSpotlight || needsDepthCutout || needsBehindWave || needsBokehCutout) {
        // When using fast VideoDecoder, copy the active frame onto a tiny reusable canvas for segmentation
        let segSource: HTMLVideoElement | HTMLCanvasElement = video;
        const srcVW =
          drawSource instanceof HTMLVideoElement
            ? drawSource.videoWidth || outW
            : drawSource.displayWidth || drawSource.codedWidth || outW;
        const srcVH =
          drawSource instanceof HTMLVideoElement
            ? drawSource.videoHeight || outH
            : drawSource.displayHeight || drawSource.codedHeight || outH;
        if (usedFastFrame && !(drawSource instanceof HTMLVideoElement)) {
          if (!segScratchCanvas) segScratchCanvas = document.createElement("canvas");
          if (segScratchCanvas.width !== srcVW || segScratchCanvas.height !== srcVH) {
            segScratchCanvas.width = srcVW;
            segScratchCanvas.height = srcVH;
          }
          const sCtx = segScratchCanvas.getContext("2d");
          if (sCtx) {
            sCtx.drawImage(drawSource, 0, 0, srcVW, srcVH);
            segSource = segScratchCanvas;
          }
        }
        if (activeSpotlight) {
          const focusSide =
            activeSpotlight.focusSide ??
            (opts.faceProfile && opts.faceProfile.speakerCount >= 2 ? "left" : "center");
          const speakerCrop = getSpeakerCropRectForSpotlight(
            focusSide,
            srcVW,
            srcVH,
            opts.faceProfile
          );
          personCutoutCanvas = await segmentSingleSpeakerFrozenCutout(
            segSource as HTMLVideoElement,
            speakerCrop,
            `export-${activeSpotlight.id}`
          );
        } else {
          let segCrop: { sx: number; sy: number; sw: number; sh: number } | undefined;
          if (opts.virtualCamEnabled && opts.cameraSegments?.length) {
            const cam = getCameraTransformAtTime(
              sourceTime,
              opts.cameraSegments,
              srcVW,
              srcVH,
              outW,
              outH
            );
            segCrop = { sx: cam.sx, sy: cam.sy, sw: cam.sw, sh: cam.sh };
          }
          personCutoutCanvas = await segmentPersonCutout(segSource as HTMLVideoElement, outW, outH, segCrop);
        }
      }

      renderVideoFrame(ctx, drawSource, outW, outH, {
        sourceTime,
        outputTime,
        settings: opts.settings,
        cues: opts.cues,
        zoomEvents,
        aiHookText: opts.aiHookText,
        showWatermark: opts.showWatermark,
        activeBroll,
        motionGraphics: opts.motionGraphics,
        motionAccentColor: opts.motionAccentColor,
        videoEffects: opts.videoEffects,
        effectsEnabled: opts.effectsEnabled,
        captionTemplateId: opts.captionTemplateId,
        captionAnimationStyle: opts.captionAnimationStyle ?? opts.settings.captionAnimationStyle ?? "spring_pop",
        emphasisWords: opts.emphasisWords,
        cameraSegments: opts.cameraSegments,
        faceProfile: opts.faceProfile,
        virtualCamEnabled: opts.virtualCamEnabled,
        personCutoutCanvas,
        maxDuration: realVideoDur,
      });

      await waitForQueueDrain(videoEncoder, 8);
      throwIfAborted(opts.signal);
      if (encoderError) throw encoderError;

      // Strictly monotonic CFR timestamp & exact duration
      const timestampUs = frameIdx * frameDurUs;
      const isLast = frameIdx === totalFrames - 1;
      const durationUs = isLast
        ? Math.max(frameDurUs, Math.round(exactDurationSec * 1_000_000) - timestampUs)
        : frameDurUs;

      const frame = new VideoFrame(canvas, {
        timestamp: timestampUs,
        duration: durationUs,
      });
      try {
        videoEncoder.encode(frame, { keyFrame: frameIdx % (fps * 2) === 0 });
      } finally {
        frame.close();
      }

      if ((frameIdx + 1) % 8 === 0 || isLast) {
        const doneFrames = frameIdx + 1;
        const pct = 12 + Math.round((doneFrames / totalFrames) * 70);
        const elapsedSec = Math.max(0.1, (performance.now() - encodeStartMs) / 1000);
        const curFps = Math.round(doneFrames / elapsedSec);
        const remSec = Math.max(0, Math.round((totalFrames - doneFrames) / Math.max(1, curFps)));
        const etaLabel = remSec >= 60 ? `${Math.floor(remSec / 60)}m ${remSec % 60}s` : `${remSec}s`;
        onProgress?.(
          Math.min(82, pct),
          `${decodeModeLabel} · ${curFps} fps · ETA ${etaLabel} (${doneFrames}/${totalFrames})`
        );
      }
    }

    // 6) Encode mixed audio in 1024-sample AAC frames with strict AudioData.close()
    if (mixedAudio && audioEncoder) {
      onProgress?.(85, "Encoding mixed audio (AAC)…");
      const sr = mixedAudio.sampleRate;
      const totalSamples = mixedAudio.length;
      const ch0 = mixedAudio.getChannelData(0);
      const ch1 = mixedAudio.numberOfChannels > 1 ? mixedAudio.getChannelData(1) : ch0;
      const chunkFrames = 1024;

      for (let offset = 0; offset < totalSamples; offset += chunkFrames) {
        throwIfAborted(opts.signal);
        if (encoderError) throw encoderError;

        const size = Math.min(chunkFrames, totalSamples - offset);
        const planar = new Float32Array(size * 2);
        planar.set(ch0.subarray(offset, offset + size), 0);
        planar.set(ch1.subarray(offset, offset + size), size);

        await waitForQueueDrain(audioEncoder, 12);
        const audioData = new AudioData({
          format: "f32-planar",
          sampleRate: sr,
          numberOfFrames: size,
          numberOfChannels: 2,
          timestamp: Math.round((offset / sr) * 1_000_000),
          data: planar,
        });
        try {
          audioEncoder.encode(audioData);
        } finally {
          audioData.close();
        }
      }
    }

    // 7) Flush encoders & finalize MP4
    onProgress?.(94, "Finalizing MP4…");
    await videoEncoder.flush();
    if (audioEncoder) await audioEncoder.flush();
    if (encoderError) throw encoderError;

    muxer.finalize();

    let outBlob: Blob;
    if (usedOpfs && opfsDir && opfsFileName) {
      if (writable) {
        await writable.close();
        writable = null;
      }
      const handle = await opfsDir.getFileHandle(opfsFileName);
      const diskFile = await handle.getFile();
      outBlob = new Blob([await diskFile.arrayBuffer()], { type: "video/mp4" });
    } else {
      outBlob = new Blob([(target as ArrayBufferTarget).buffer], { type: "video/mp4" });
    }

    onProgress?.(100, "Done");
    return {
      blob: outBlob,
      mime: "video/mp4",
      engine: "webcodecs",
      usedOpfs,
      width: outW,
      height: outH,
      durationSec: exactDurationSec,
      encoderLabel: pickedEncoder.label,
    };
  } finally {
    // Strict RAM cleanup so 3+ consecutive exports never leak memory
    mixedAudio = null;
    if (fastReader) {
      fastReader.close();
      fastReader = null;
    }
    if (segScratchCanvas) {
      segScratchCanvas.width = 0;
      segScratchCanvas.height = 0;
      segScratchCanvas = null;
    }
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
      canvas = null;
    }
    try {
      if (videoEncoder && videoEncoder.state !== "closed") videoEncoder.close();
    } catch {
      /* noop */
    }
    try {
      if (audioEncoder && audioEncoder.state !== "closed") audioEncoder.close();
    } catch {
      /* noop */
    }
    try {
      if (writable) await writable.close();
    } catch {
      /* noop */
    }
    if (opfsDir && opfsFileName) {
      try {
        await opfsDir.removeEntry(opfsFileName);
      } catch {
        /* noop */
      }
    }
    if (video) {
      video.pause();
      video.removeAttribute("src");
      video.load();
    }
    for (const m of brollMediaMap.values()) {
      if (m instanceof HTMLVideoElement) {
        m.pause();
        m.removeAttribute("src");
        m.load();
      }
    }
    brollMediaMap.clear();
    releaseSegmentationScratch();
    URL.revokeObjectURL(videoUrl);
  }
}
