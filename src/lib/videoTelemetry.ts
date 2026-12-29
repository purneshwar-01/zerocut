/* Local browser-side video telemetry & 3x2 contact sheet extractor.
   100% client-side, zero new dependencies, safe cleanup & graceful fallbacks. */

export interface TelemetryEnergyPeak {
  time: number;
  intensity: number; // normalized 0..1
}

export interface TelemetrySilenceGap {
  start: number;
  end: number;
}

export interface VideoTelemetryResult {
  duration: number;
  thumbnailDataUrl: string;
  contactSheetBase64: string; // raw JPEG base64 without data URL prefix
  energyPeaks: TelemetryEnergyPeak[];
  silenceGaps: TelemetrySilenceGap[];
  motionResets: number[];
}

export interface ExtractVideoTelemetryOptions {
  onProgress?: (stage: string) => void;
}

const CONTACT_SHEET_WIDTH = 768;
const CONTACT_SHEET_HEIGHT = 512;
const CONTACT_SHEET_COLS = 3;
const CONTACT_SHEET_ROWS = 2;
const CONTACT_SHEET_FRACTIONS = [0.1, 0.26, 0.42, 0.58, 0.74, 0.9] as const;
const MAX_CONTACT_SHEET_BASE64_CHARS = 210_000;
const THUMB_MAX_WIDTH = 480;
const MOTION_W = 64;
const MOTION_H = 36;
const SEEK_TIMEOUT_MS = 1600;
const MAX_ENERGY_PEAKS = 12;
const MIN_PEAK_SPACING_SEC = 2.5;
const MIN_SILENCE_GAP_SEC = 0.45;
const MAX_SILENCE_GAPS = 60;
const MAX_MOTION_RESETS = 12;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function formatPillTimestamp(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${String(sec).padStart(2, "0")}`;
}

function percentile(sorted: Float32Array, p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)));
  return sorted[idx];
}

function waitForEvent(target: EventTarget, eventName: string, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      target.removeEventListener(eventName, onOk);
      target.removeEventListener("error", onErr);
      resolve(ok);
    };
    const onOk = () => finish(true);
    const onErr = () => finish(false);
    const timer = window.setTimeout(() => finish(false), timeoutMs);
    target.addEventListener(eventName, onOk, { once: true });
    target.addEventListener("error", onErr, { once: true });
  });
}

async function seekVideo(video: HTMLVideoElement, targetTime: number): Promise<boolean> {
  const dur = isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
  const clamped = dur > 0 ? Math.max(0, Math.min(Math.max(0, dur - 0.05), targetTime)) : 0;
  if (Math.abs(video.currentTime - clamped) < 0.02 && video.readyState >= 2) {
    return true;
  }
  const promise = waitForEvent(video, "seeked", SEEK_TIMEOUT_MS);
  try {
    video.currentTime = clamped;
  } catch {
    return false;
  }
  const ok = await promise;
  if (ok) return true;
  // Single retry for sluggish VFR frames
  if (video.readyState >= 2) return true;
  return false;
}

/** Draw source video frame onto a destination rect using cover-crop framing. */
function drawCover(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number
): void {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (vw <= 0 || vh <= 0) return;

  const srcAspect = vw / vh;
  const dstAspect = dw / dh;
  let sx = 0;
  let sy = 0;
  let sw = vw;
  let sh = vh;

  if (srcAspect > dstAspect) {
    sw = vh * dstAspect;
    sx = (vw - sw) / 2;
  } else if (srcAspect < dstAspect) {
    sh = vw / dstAspect;
    // Slight upper-center bias keeps faces framed cleanly on vertical 9:16 videos
    sy = (vh - sh) * 0.25;
  }

  ctx.drawImage(video, sx, sy, sw, sh, dx, dy, dw, dh);
}

function drawTimestampPill(ctx: CanvasRenderingContext2D, label: string, x: number, y: number): void {
  ctx.save();
  ctx.font = "700 12px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
  const metrics = ctx.measureText(label);
  const padX = 7;
  const pillW = Math.ceil(metrics.width) + padX * 2;
  const pillH = 20;
  const r = 5;

  ctx.fillStyle = "rgba(17, 14, 10, 0.84)";
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + pillW - r, y);
  ctx.quadraticCurveTo(x + pillW, y, x + pillW, y + r);
  ctx.lineTo(x + pillW, y + pillH - r);
  ctx.quadraticCurveTo(x + pillW, y + pillH, x + pillW - r, y + pillH);
  ctx.lineTo(x + r, y + pillH);
  ctx.quadraticCurveTo(x, y + pillH, x, y + pillH - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#faf7ee";
  ctx.textBaseline = "middle";
  ctx.fillText(label, x + padX, y + pillH / 2 + 0.5);
  ctx.restore();
}

function computeLumaBuffer(ctx: CanvasRenderingContext2D, w: number, h: number): Uint8Array {
  const data = ctx.getImageData(0, 0, w, h).data;
  const out = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    out[p] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
  }
  return out;
}

function meanLuma(buf: Uint8Array): number {
  if (buf.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i];
  return sum / buf.length;
}

function meanAbsDiff(a: Uint8Array, b: Uint8Array): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let sum = 0;
  for (let i = 0; i < len; i++) {
    sum += Math.abs(a[i] - b[i]);
  }
  return sum / len;
}

async function extractAudioTelemetry(file: File): Promise<{
  duration: number;
  energyPeaks: TelemetryEnergyPeak[];
  silenceGaps: TelemetrySilenceGap[];
}> {
  const AC: typeof AudioContext | undefined =
    window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) {
    return { duration: 0, energyPeaks: [], silenceGaps: [] };
  }

  const ctx = new AC();
  try {
    const rawBuf = await file.arrayBuffer();
    const audio = await ctx.decodeAudioData(rawBuf);
    const sr = audio.sampleRate;
    const duration = isFinite(audio.duration) ? audio.duration : 0;
    const len = audio.length;
    const chans = audio.numberOfChannels;
    if (len === 0 || sr <= 0 || duration <= 0) {
      return { duration, energyPeaks: [], silenceGaps: [] };
    }

    // Mix down to mono Float32Array
    const mono = new Float32Array(len);
    for (let c = 0; c < chans; c++) {
      const ch = audio.getChannelData(c);
      for (let i = 0; i < len; i++) mono[i] += ch[i];
    }
    if (chans > 1) {
      const inv = 1 / chans;
      for (let i = 0; i < len; i++) mono[i] *= inv;
    }

    // 1) Energy peaks over 0.5s RMS windows (top 8-12 vocal emphasis spikes, spaced >= 2.5s)
    const peakWinSamples = Math.max(1, Math.round(sr * 0.5));
    const nPeakWins = Math.ceil(len / peakWinSamples);
    const peakRms = new Float32Array(nPeakWins);
    for (let w = 0; w < nPeakWins; w++) {
      const s = w * peakWinSamples;
      const e = Math.min(len, s + peakWinSamples);
      let sum = 0;
      for (let i = s; i < e; i++) {
        const v = mono[i];
        sum += v * v;
      }
      peakRms[w] = Math.sqrt(sum / Math.max(1, e - s));
    }

    const sortedPeakRms = Float32Array.from(peakRms).sort();
    const refPeak = Math.max(percentile(sortedPeakRms, 0.98), 1e-6);

    const candidates: TelemetryEnergyPeak[] = [];
    for (let w = 0; w < nPeakWins; w++) {
      const val = peakRms[w];
      const norm = Math.min(1, val / refPeak);
      if (norm < 0.25) continue;
      const prev = w > 0 ? peakRms[w - 1] : 0;
      const next = w + 1 < nPeakWins ? peakRms[w + 1] : 0;
      // Favor local emphasis peaks, or strong plateau windows
      if (val >= prev * 0.95 && val >= next * 0.95) {
        candidates.push({
          time: round2(Math.min(duration, (w + 0.5) * 0.5)),
          intensity: round2(norm),
        });
      }
    }

    candidates.sort((a, b) => b.intensity - a.intensity);
    const pickedPeaks: TelemetryEnergyPeak[] = [];
    for (const cand of candidates) {
      if (pickedPeaks.length >= MAX_ENERGY_PEAKS) break;
      const tooClose = pickedPeaks.some((p) => Math.abs(p.time - cand.time) < MIN_PEAK_SPACING_SEC);
      if (!tooClose) pickedPeaks.push(cand);
    }
    pickedPeaks.sort((a, b) => a.time - b.time);

    // 2) Silence gaps over 50ms speech-band RMS windows (>= 0.45s below rolling noise floor)
    // Light 1st-order 150 Hz high-pass suppresses hall/AC rumble so noise-floor stays accurate.
    const silWinSec = 0.05;
    const silWinSamples = Math.max(1, Math.round(sr * silWinSec));
    const nSilWins = Math.ceil(len / silWinSamples);
    const silRms = new Float32Array(nSilWins);
    const hpRc = 1 / (2 * Math.PI * 150);
    const hpAlpha = hpRc / (hpRc + 1 / sr);
    let hpPrevX = mono[0] ?? 0;
    let hpPrevY = 0;
    for (let w = 0; w < nSilWins; w++) {
      const s = w * silWinSamples;
      const e = Math.min(len, s + silWinSamples);
      let sum = 0;
      for (let i = s; i < e; i++) {
        const x = mono[i];
        const y = hpAlpha * (hpPrevY + x - hpPrevX);
        hpPrevX = x;
        hpPrevY = y;
        sum += y * y;
      }
      silRms[w] = Math.sqrt(sum / Math.max(1, e - s));
    }

    const sortedSilRms = Float32Array.from(silRms).sort();
    const p90 = percentile(sortedSilRms, 0.9);
    // Rolling 10th-percentile noise floor (±12s) computed on 1s blocks for O(n) speed
    const blockWins = Math.max(1, Math.round(1 / silWinSec));
    const nBlocks = Math.ceil(nSilWins / blockWins);
    const localP10 = new Float32Array(nBlocks);
    for (let b = 0; b < nBlocks; b++) {
      const s = Math.max(0, (b - 12) * blockWins);
      const e = Math.min(nSilWins, (b + 13) * blockWins);
      const slice = Float32Array.from(silRms.subarray(s, e)).sort();
      localP10[b] = percentile(slice, 0.1);
    }

    const silenceGaps: TelemetrySilenceGap[] = [];
    let gapStart: number | null = null;
    for (let w = 0; w < nSilWins; w++) {
      const blockFloor = localP10[Math.min(nBlocks - 1, Math.floor(w / blockWins))];
      const silenceThreshold = Math.max(0.006, blockFloor * 1.45, p90 * 0.1);
      const quiet = silRms[w] < silenceThreshold;
      if (quiet && gapStart === null) {
        gapStart = w * silWinSec;
      } else if (!quiet && gapStart !== null) {
        const gapEnd = w * silWinSec;
        if (gapEnd - gapStart >= MIN_SILENCE_GAP_SEC) {
          silenceGaps.push({ start: round2(gapStart), end: round2(Math.min(duration, gapEnd)) });
        }
        gapStart = null;
      }
    }
    if (gapStart !== null) {
      const gapEnd = duration;
      if (gapEnd - gapStart >= MIN_SILENCE_GAP_SEC) {
        silenceGaps.push({ start: round2(gapStart), end: round2(gapEnd) });
      }
    }

    return {
      duration: round2(duration),
      energyPeaks: pickedPeaks,
      silenceGaps: silenceGaps.slice(0, MAX_SILENCE_GAPS),
    };
  } finally {
    void ctx.close().catch(() => undefined);
  }
}

async function extractVisualTelemetry(
  file: File,
  onProgress?: (stage: string) => void
): Promise<{
  duration: number;
  thumbnailDataUrl: string;
  contactSheetBase64: string;
  motionResets: number[];
}> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.crossOrigin = "anonymous";

  const sheetCanvas = document.createElement("canvas");
  const thumbCanvas = document.createElement("canvas");
  const motionCanvas = document.createElement("canvas");

  try {
    const metaPromise = waitForEvent(video, "loadedmetadata", 5000);
    video.src = url;
    const loaded = await metaPromise;
    const duration = loaded && isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const vw = video.videoWidth;
    const vh = video.videoHeight;

    if (!loaded || duration <= 0 || vw <= 0 || vh <= 0) {
      return { duration, thumbnailDataUrl: "", contactSheetBase64: "", motionResets: [] };
    }

    // Prepare tiny 64x36 canvas for non-black checks & motion reset detection
    motionCanvas.width = MOTION_W;
    motionCanvas.height = MOTION_H;
    const mCtx = motionCanvas.getContext("2d", { willReadFrequently: true });

    // 1) Thumbnail (~1s or first non-black frame, max 480px wide)
    onProgress?.("Capturing preview frame…");
    let thumbnailDataUrl = "";
    const thumbScale = Math.min(1, THUMB_MAX_WIDTH / vw);
    thumbCanvas.width = Math.max(1, Math.round(vw * thumbScale));
    thumbCanvas.height = Math.max(1, Math.round(vh * thumbScale));
    const tCtx = thumbCanvas.getContext("2d");

    if (tCtx) {
      const thumbCandidates = [
        Math.min(1, Math.max(0.1, duration * 0.08)),
        duration * 0.16,
        duration * 0.3,
      ];
      let capturedThumb = false;
      for (const t of thumbCandidates) {
        if (!(await seekVideo(video, t))) continue;
        let isDark = false;
        if (mCtx) {
          mCtx.drawImage(video, 0, 0, MOTION_W, MOTION_H);
          isDark = meanLuma(computeLumaBuffer(mCtx, MOTION_W, MOTION_H)) < 14;
        }
        if (!isDark || t === thumbCandidates[thumbCandidates.length - 1]) {
          tCtx.drawImage(video, 0, 0, thumbCanvas.width, thumbCanvas.height);
          thumbnailDataUrl = thumbCanvas.toDataURL("image/jpeg", 0.82);
          capturedThumb = true;
          break;
        }
      }
      if (!capturedThumb && (await seekVideo(video, 0.05))) {
        tCtx.drawImage(video, 0, 0, thumbCanvas.width, thumbCanvas.height);
        thumbnailDataUrl = thumbCanvas.toDataURL("image/jpeg", 0.82);
      }
    }

    // 2) Single 768x512 3x2 contact sheet JPEG (6 evenly spaced frames + pill timestamps)
    onProgress?.("Building 3×2 visual storyboard…");
    let contactSheetBase64 = "";
    sheetCanvas.width = CONTACT_SHEET_WIDTH;
    sheetCanvas.height = CONTACT_SHEET_HEIGHT;
    const sCtx = sheetCanvas.getContext("2d");

    if (sCtx) {
      sCtx.fillStyle = "#171410";
      sCtx.fillRect(0, 0, CONTACT_SHEET_WIDTH, CONTACT_SHEET_HEIGHT);
      const tileW = CONTACT_SHEET_WIDTH / CONTACT_SHEET_COLS;
      const tileH = CONTACT_SHEET_HEIGHT / CONTACT_SHEET_ROWS;

      let drawnCount = 0;
      for (let i = 0; i < CONTACT_SHEET_FRACTIONS.length; i++) {
        const ts = Math.max(0, Math.min(Math.max(0, duration - 0.05), duration * CONTACT_SHEET_FRACTIONS[i]));
        if (!(await seekVideo(video, ts))) continue;
        const col = i % CONTACT_SHEET_COLS;
        const row = Math.floor(i / CONTACT_SHEET_COLS);
        const dx = Math.round(col * tileW);
        const dy = Math.round(row * tileH);
        const dw = Math.round(tileW);
        const dh = Math.round(tileH);

        sCtx.save();
        sCtx.beginPath();
        sCtx.rect(dx, dy, dw, dh);
        sCtx.clip();
        drawCover(sCtx, video, dx, dy, dw, dh);
        // Thin hairline divider between tiles
        sCtx.strokeStyle = "rgba(23, 20, 16, 0.9)";
        sCtx.lineWidth = 2;
        sCtx.strokeRect(dx, dy, dw, dh);
        drawTimestampPill(sCtx, formatPillTimestamp(ts), dx + 8, dy + 8);
        sCtx.restore();
        drawnCount++;
      }

      if (drawnCount > 0) {
        let dataUrl = sheetCanvas.toDataURL("image/jpeg", 0.72);
        let raw = dataUrl.replace(/^data:image\/jpeg;base64,/, "");
        if (raw.length > MAX_CONTACT_SHEET_BASE64_CHARS) {
          dataUrl = sheetCanvas.toDataURL("image/jpeg", 0.56);
          raw = dataUrl.replace(/^data:image\/jpeg;base64,/, "");
        }
        if (raw.length <= MAX_CONTACT_SHEET_BASE64_CHARS) {
          contactSheetBase64 = raw;
        }
      }
    }

    // 3) Lightweight motion reset detection on 64x36 canvas
    onProgress?.("Detecting motion resets…");
    const motionResets: number[] = [];
    if (mCtx && duration >= 2) {
      const sampleCount = Math.min(20, Math.max(8, Math.round(duration / 3)));
      const diffs: Array<{ time: number; diff: number }> = [];
      let prevBuf: Uint8Array | null = null;

      for (let i = 0; i < sampleCount; i++) {
        const ts = (duration * (i + 0.5)) / sampleCount;
        if (!(await seekVideo(video, ts))) continue;
        mCtx.drawImage(video, 0, 0, MOTION_W, MOTION_H);
        const curBuf = computeLumaBuffer(mCtx, MOTION_W, MOTION_H);
        if (prevBuf) {
          diffs.push({ time: round2(ts), diff: meanAbsDiff(prevBuf, curBuf) });
        }
        prevBuf = curBuf;
      }

      if (diffs.length >= 3) {
        const sortedDiffs = Float32Array.from(diffs.map((d) => d.diff)).sort();
        const median = Math.max(2, percentile(sortedDiffs, 0.5));
        const flagged: Array<{ time: number; score: number }> = [];

        for (let i = 0; i < diffs.length; i++) {
          const cur = diffs[i];
          const prev = i > 0 ? diffs[i - 1].diff : median;
          const isSpike = cur.diff > median * 1.9 && cur.diff > 10;
          const isSharpDrop = prev > median * 1.6 && cur.diff < prev * 0.45 && prev > 12;
          if (isSpike || isSharpDrop) {
            const score = isSpike ? cur.diff / median : prev / Math.max(1, cur.diff);
            flagged.push({ time: cur.time, score });
          }
        }

        flagged.sort((a, b) => b.score - a.score);
        for (const item of flagged) {
          if (motionResets.length >= MAX_MOTION_RESETS) break;
          if (!motionResets.some((t) => Math.abs(t - item.time) < 1.5)) {
            motionResets.push(item.time);
          }
        }
        motionResets.sort((a, b) => a - b);
      }
    }

    return {
      duration: round2(duration),
      thumbnailDataUrl,
      contactSheetBase64,
      motionResets,
    };
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
    sheetCanvas.width = 0;
    sheetCanvas.height = 0;
    thumbCanvas.width = 0;
    thumbCanvas.height = 0;
    motionCanvas.width = 0;
    motionCanvas.height = 0;
    URL.revokeObjectURL(url);
  }
}

/**
 * Extract lightweight browser-side video telemetry + one 768x512 3x2 JPEG contact sheet
 * for ZeroCut's single-shot multimodal AI Director. Never throws on weird codecs.
 */
export async function extractVideoTelemetry(
  file: File,
  options?: ExtractVideoTelemetryOptions
): Promise<VideoTelemetryResult> {
  const onProgress = options?.onProgress;

  onProgress?.("Reading audio energy & visual frames…");
  const [visualResult, audioResult] = await Promise.all([
    extractVisualTelemetry(file, onProgress).catch(() => ({
      duration: 0,
      thumbnailDataUrl: "",
      contactSheetBase64: "",
      motionResets: [] as number[],
    })),
    extractAudioTelemetry(file).catch(() => ({
      duration: 0,
      energyPeaks: [] as TelemetryEnergyPeak[],
      silenceGaps: [] as TelemetrySilenceGap[],
    })),
  ]);

  // Prefer real <video> element duration so padded AAC tracks never stretch timeline into a black tail
  const duration = round2(
    visualResult.duration > 0 ? visualResult.duration : audioResult.duration || 0
  );

  return {
    duration,
    thumbnailDataUrl: visualResult.thumbnailDataUrl,
    contactSheetBase64: visualResult.contactSheetBase64,
    energyPeaks: audioResult.energyPeaks,
    silenceGaps: audioResult.silenceGaps,
    motionResets: visualResult.motionResets,
  };
}

/**
 * Fast (<200ms) pure-PCM telemetry extractor computed straight from our single-pass
 * 16 kHz mono buffer — zero AudioContext re-decode, zero video storyboard seeks!
 */
export function computeTelemetryFromPcm16k(
  mono: Float32Array,
  durationSec: number,
  sr = 16000
): VideoTelemetryResult {
  const len = mono.length;
  const duration = isFinite(durationSec) && durationSec > 0 ? durationSec : len / Math.max(1, sr);
  if (len === 0 || sr <= 0 || duration <= 0) {
    return {
      duration: 0,
      thumbnailDataUrl: "",
      contactSheetBase64: "",
      energyPeaks: [],
      silenceGaps: [],
      motionResets: [],
    };
  }

  // Strided 0.5s RMS windows for instant energy peaks (<= 8 samples/window stride for huge videos)
  const peakWinSamples = Math.max(1, Math.round(sr * 0.5));
  const nPeakWins = Math.ceil(len / peakWinSamples);
  const peakRms = new Float32Array(nPeakWins);
  const stride = len > sr * 600 ? 4 : 1;
  for (let w = 0; w < nPeakWins; w++) {
    const s = w * peakWinSamples;
    const e = Math.min(len, s + peakWinSamples);
    let sum = 0;
    let cnt = 0;
    for (let i = s; i < e; i += stride) {
      const v = mono[i];
      sum += v * v;
      cnt++;
    }
    peakRms[w] = Math.sqrt(sum / Math.max(1, cnt));
  }

  const sortedPeakRms = Float32Array.from(peakRms).sort();
  const refPeak = Math.max(percentile(sortedPeakRms, 0.98), 1e-6);
  const candidates: TelemetryEnergyPeak[] = [];
  for (let w = 0; w < nPeakWins; w++) {
    const val = peakRms[w];
    const norm = Math.min(1, val / refPeak);
    if (norm < 0.25) continue;
    const prev = w > 0 ? peakRms[w - 1] : 0;
    const next = w + 1 < nPeakWins ? peakRms[w + 1] : 0;
    if (val >= prev * 0.95 && val >= next * 0.95) {
      candidates.push({ time: round2(Math.min(duration, (w + 0.5) * 0.5)), intensity: round2(norm) });
    }
  }
  candidates.sort((a, b) => b.intensity - a.intensity);
  const energyPeaks: TelemetryEnergyPeak[] = [];
  for (const cand of candidates) {
    if (energyPeaks.length >= MAX_ENERGY_PEAKS) break;
    if (!energyPeaks.some((p) => Math.abs(p.time - cand.time) < MIN_PEAK_SPACING_SEC)) {
      energyPeaks.push(cand);
    }
  }
  energyPeaks.sort((a, b) => a.time - b.time);

  // Fast 50ms RMS silence scan (audio is already 80Hz high-passed by preprocessNoisySpeech)
  const silWinSec = 0.05;
  const silWinSamples = Math.max(1, Math.round(sr * silWinSec));
  const nSilWins = Math.ceil(len / silWinSamples);
  const silRms = new Float32Array(nSilWins);
  for (let w = 0; w < nSilWins; w++) {
    const s = w * silWinSamples;
    const e = Math.min(len, s + silWinSamples);
    let sum = 0;
    let cnt = 0;
    for (let i = s; i < e; i += stride) {
      const v = mono[i];
      sum += v * v;
      cnt++;
    }
    silRms[w] = Math.sqrt(sum / Math.max(1, cnt));
  }
  const sortedSil = Float32Array.from(silRms).sort();
  const p90 = percentile(sortedSil, 0.9);
  const p10 = percentile(sortedSil, 0.1);
  const silenceThr = Math.max(0.006, p10 * 1.45, p90 * 0.1);

  const silenceGaps: TelemetrySilenceGap[] = [];
  let gapStart: number | null = null;
  for (let w = 0; w < nSilWins; w++) {
    const quiet = silRms[w] < silenceThr;
    if (quiet && gapStart === null) gapStart = w * silWinSec;
    else if (!quiet && gapStart !== null) {
      const gapEnd = w * silWinSec;
      if (gapEnd - gapStart >= MIN_SILENCE_GAP_SEC) {
        silenceGaps.push({ start: round2(gapStart), end: round2(Math.min(duration, gapEnd)) });
      }
      gapStart = null;
    }
  }
  if (gapStart !== null && duration - gapStart >= MIN_SILENCE_GAP_SEC) {
    silenceGaps.push({ start: round2(gapStart), end: round2(duration) });
  }

  return {
    duration: round2(duration),
    thumbnailDataUrl: "",
    contactSheetBase64: "",
    energyPeaks,
    silenceGaps: silenceGaps.slice(0, MAX_SILENCE_GAPS),
    motionResets: [],
  };
}
