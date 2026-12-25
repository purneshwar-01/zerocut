/* Hardware-Accelerated Browser-Native MP4 Exporter (Phase 3 Primary Engine).
   Uses WebCodecs (VideoEncoder + AudioEncoder) + mp4-muxer + Canvas 2D
   overlayRenderer.ts so final MP4 matches live preview 1:1.

   Strict OOM & resource hygiene:
   - CFR 30 fps frame stepping with encoder backpressure control
   - Calls frame.close() immediately after VideoEncoder.encode() on every frame
   - Calls audioData.close() immediately after AudioEncoder.encode() on every chunk
   - Uses OPFS FileSystemWritableFileStreamTarget when available (low RAM on 4GB devices)
   - Revokes ObjectURLs and removes temp OPFS file in finally
   - Supports instant Cancel via AbortSignal */

import {
  ArrayBufferTarget,
  FileSystemWritableFileStreamTarget,
  Muxer,
} from "mp4-muxer";
import type { AIZoomPoint, CaptionCue, KeepSegment, Settings } from "./types";
import { decodeAudio } from "./audio";
import { renderMixedAudio } from "./audioStudio";
import {
  buildZoomEvents,
  ensureDevanagariFont,
  getOutputDims,
  getOutputDuration,
  renderVideoFrame,
} from "./overlayRenderer";

export interface WebCodecsExportOptions {
  keeps: KeepSegment[];
  settings: Settings;
  cues: CaptionCue[];
  aiZoomPoints: AIZoomPoint[];
  aiHookText?: string;
  customMusicBuffer: AudioBuffer | null;
  showWatermark: boolean;
  fps?: number;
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
}

const H264_CANDIDATES = [
  "avc1.640028", // High Profile Level 4.0
  "avc1.4d0028", // Main Profile Level 4.0
  "avc1.42001f", // Baseline Profile Level 3.1 (broadest fallback)
];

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
    const vSupport = await pickVideoCodec(1280, 720, 30, 4_000_000);
    if (!vSupport) return false;
    const aSupport = await AudioEncoder.isConfigSupported({
      codec: "mp4a.40.2",
      numberOfChannels: 2,
      sampleRate: 48000,
      bitrate: 128_000,
    });
    return aSupport.supported === true;
  } catch {
    return false;
  }
}

async function pickVideoCodec(
  width: number,
  height: number,
  framerate: number,
  bitrate: number
): Promise<string | null> {
  for (const codec of H264_CANDIDATES) {
    try {
      const check = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        framerate,
        bitrate,
      });
      if (check.supported) return codec;
    } catch {
      /* try next profile */
    }
  }
  return null;
}

function crfToBitrate(crf: number, w: number, h: number): number {
  const pixels = w * h;
  // CRF 18..30 -> approx 0.14..0.045 bits/pixel/frame @ 30fps
  const t = Math.max(0, Math.min(1, (crf - 18) / 12));
  const bpp = 0.14 - t * 0.095;
  return Math.round(Math.max(800_000, Math.min(10_000_000, pixels * 30 * bpp)));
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

function seekVideo(video: HTMLVideoElement, time: number, signal?: AbortSignal): Promise<void> {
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
    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onAbort = () => {
      cleanup();
      const err = new Error("Export cancelled");
      err.name = "AbortError";
      reject(err);
    };
    const cleanup = () => {
      video.removeEventListener("seeked", onSeeked);
      signal?.removeEventListener("abort", onAbort);
    };
    video.addEventListener("seeked", onSeeked, { once: true });
    signal?.addEventListener("abort", onAbort, { once: true });
    video.currentTime = clamped;
  });
}

async function waitForQueueDrain(encoder: VideoEncoder | AudioEncoder, maxQueue = 8): Promise<void> {
  while (encoder.encodeQueueSize > maxQueue && encoder.state === "configured") {
    await new Promise((r) => setTimeout(r, 4));
  }
}

export async function exportWithWebCodecs(
  file: Blob,
  opts: WebCodecsExportOptions,
  onProgress?: (pct: number, stage: string) => void
): Promise<WebCodecsExportResult> {
  const fps = opts.fps ?? 30;
  const keeps = opts.keeps.filter((k) => k.end - k.start > 0.02);
  if (!keeps.length) throw new Error("Nothing to export — all segments are cut");

  const videoUrl = URL.createObjectURL(file);
  let opfsDir: FileSystemDirectoryHandle | null = null;
  let opfsFileName: string | null = null;
  let writable: FileSystemWritableFileStream | null = null;
  let videoEncoder: VideoEncoder | null = null;
  let audioEncoder: AudioEncoder | null = null;
  let video: HTMLVideoElement | null = null;

  try {
    throwIfAborted(opts.signal);
    onProgress?.(2, "Preparing WebCodecs renderer…");

    // Preload Devanagari font if any caption or hook uses Hindi script
    const allText =
      opts.cues.map((c) => c.text).join(" ") +
      " " +
      (opts.settings.hookText || opts.aiHookText || "");
    await ensureDevanagariFont(allText);

    video = await loadVideoForExport(videoUrl);
    const { w: outW, h: outH } = getOutputDims(
      video.videoWidth,
      video.videoHeight,
      opts.settings.ratio,
      1280
    );
    const bitrate = crfToBitrate(opts.settings.crf, outW, outH);
    const videoCodec = await pickVideoCodec(outW, outH, fps, bitrate);
    if (!videoCodec) {
      throw new Error("Hardware H.264 WebCodecs profile unavailable on this device");
    }

    const totalDur = getOutputDuration(keeps);
    const totalFrames = Math.max(1, Math.ceil(totalDur * fps));
    const frameDurUs = Math.round(1_000_000 / fps);
    const zoomEvents = buildZoomEvents(opts.settings, opts.aiZoomPoints, keeps);
    const hasHook = Boolean(
      opts.settings.hookEnabled && (opts.settings.hookText || opts.aiHookText || "").trim()
    );

    // 1) Decode & mix audio offline with micro-crossfades, Voice Polish, ducked music & SFX
    throwIfAborted(opts.signal);
    onProgress?.(6, "Mixing audio (crossfades + voice polish)…");
    let mixedAudio: AudioBuffer | null = null;
    try {
      const srcAudio = await decodeAudio(file);
      mixedAudio = await renderMixedAudio(
        srcAudio,
        keeps,
        opts.settings,
        zoomEvents,
        hasHook,
        opts.customMusicBuffer,
        48000
      );
    } catch {
      // Clip may have no audio track — continue video-only cleanly
      mixedAudio = null;
    }

    // 2) Create mp4-muxer target (prefer OPFS streaming on supporting browsers to save RAM)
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

    // 3) Configure VideoEncoder & AudioEncoder
    let encoderError: Error | null = null;

    videoEncoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (err) => {
        encoderError = err instanceof Error ? err : new Error(String(err));
      },
    });
    videoEncoder.configure({
      codec: videoCodec,
      width: outW,
      height: outH,
      bitrate,
      framerate: fps,
    });

    if (mixedAudio) {
      audioEncoder = new AudioEncoder({
        output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
        error: (err) => {
          encoderError = err instanceof Error ? err : new Error(String(err));
        },
      });
      audioEncoder.configure({
        codec: "mp4a.40.2",
        numberOfChannels: 2,
        sampleRate: mixedAudio.sampleRate,
        bitrate: 128_000,
      });
    }

    // 4) Canvas 2D renderer (shared 1:1 with StudioPlayer preview)
    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("Canvas 2D context unavailable");

    // 5) Encode CFR 30fps frames across kept segments
    onProgress?.(12, `Encoding ${totalFrames} frames (WebCodecs ${fps}fps)…`);
    let frameIndex = 0;

    for (const seg of keeps) {
      const segDur = seg.end - seg.start;
      const segFrames = Math.max(1, Math.round(segDur * fps));

      for (let i = 0; i < segFrames; i++) {
        throwIfAborted(opts.signal);
        if (encoderError) throw encoderError;

        const sourceTime = Math.min(seg.end - 0.001, seg.start + i / fps);
        const outputTime = frameIndex / fps;

        await seekVideo(video, sourceTime, opts.signal);
        renderVideoFrame(ctx, video, outW, outH, {
          sourceTime,
          outputTime,
          settings: opts.settings,
          cues: opts.cues,
          zoomEvents,
          aiHookText: opts.aiHookText,
          showWatermark: opts.showWatermark,
        });

        await waitForQueueDrain(videoEncoder, 8);
        throwIfAborted(opts.signal);

        const timestampUs = frameIndex * frameDurUs;
        const frame = new VideoFrame(canvas, {
          timestamp: timestampUs,
          duration: frameDurUs,
        });
        try {
          videoEncoder.encode(frame, { keyFrame: frameIndex % (fps * 2) === 0 });
        } finally {
          // Strict OOM hygiene: immediately release every single VideoFrame
          frame.close();
        }

        frameIndex++;
        if (frameIndex % 5 === 0 || frameIndex >= totalFrames) {
          const pct = 12 + Math.round((Math.min(frameIndex, totalFrames) / totalFrames) * 70);
          onProgress?.(Math.min(82, pct), `Encoding frame ${frameIndex}/${totalFrames}…`);
        }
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
        // f32-planar layout: channel 0 followed by channel 1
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
          // Strict OOM hygiene: immediately release every single AudioData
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
      // Copy into Blob before deleting temporary OPFS handle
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
      durationSec: frameIndex / fps,
    };
  } finally {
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
    URL.revokeObjectURL(videoUrl);
  }
}
