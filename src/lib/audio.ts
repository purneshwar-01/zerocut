/* Real audio analysis: decode + RMS windows + silence detection.
   Everything runs locally in the browser. No uploads, ever. */

import type { AudioAnalysis, Cut, Settings } from "./types";
import { uid } from "./types";

export async function decodeAudio(file: Blob): Promise<AudioBuffer> {
  const AC: typeof AudioContext =
    window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AC();
  try {
    const buf = await file.arrayBuffer();
    const audio = await ctx.decodeAudioData(buf);
    return audio;
  } finally {
    void ctx.close();
  }
}

/** Mix all channels down to mono. */
function toMono(buffer: AudioBuffer): Float32Array {
  const n = buffer.length;
  const out = new Float32Array(n);
  const chans = buffer.numberOfChannels;
  for (let c = 0; c < chans; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < n; i++) out[i] += data[i];
  }
  if (chans > 1) for (let i = 0; i < n; i++) out[i] /= chans;
  return out;
}

function percentile(sorted: Float32Array, p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)));
  return sorted[idx];
}

export interface AnalyzeResult extends AudioAnalysis {
  cuts: Cut[]; // initial silence cuts
  deadTime: number; // seconds of detected dead air
  speechTime: number;
}

/**
 * Analyze audio energy in ~60 ms windows and detect silence stretches.
 * Threshold is adaptive: relative to the 90th percentile speech energy,
 * scaled by user sensitivity.
 */
export async function analyzeAudio(
  file: Blob,
  settings: Settings,
  onProgress?: (pct: number, stage: string) => void
): Promise<AnalyzeResult> {
  onProgress?.(5, "Reading file…");
  const buffer = await decodeAudio(file);
  onProgress?.(45, "Decoding audio…");

  const mono = toMono(buffer);
  const sr = buffer.sampleRate;
  const duration = buffer.duration;
  const windowMs = 60;
  const win = Math.max(1, Math.round((sr * windowMs) / 1000));
  const nWin = Math.ceil(mono.length / win);
  const rms = new Float32Array(nWin);

  for (let w = 0; w < nWin; w++) {
    const s = w * win;
    const e = Math.min(mono.length, s + win);
    let sum = 0;
    for (let i = s; i < e; i++) {
      const v = mono[i];
      sum += v * v;
    }
    rms[w] = Math.sqrt(sum / Math.max(1, e - s));
    if (w % 4096 === 0) onProgress?.(45 + Math.round((45 * w) / nWin), "Scanning energy…");
  }

  // waveform peaks for the timeline: 1600 buckets of [min,max]
  const buckets = 1600;
  const peaks = new Float32Array(buckets);
  const step = mono.length / buckets;
  for (let b = 0; b < buckets; b++) {
    const s = Math.floor(b * step);
    const e = Math.min(mono.length, Math.floor((b + 1) * step));
    let max = 0;
    for (let i = s; i < e; i += 4) {
      const v = Math.abs(mono[i]);
      if (v > max) max = v;
    }
    peaks[b] = max;
  }

  onProgress?.(95, "Detecting silences…");
  const cuts = detectSilence(rms, windowMs, duration, settings);
  const deadTime = cuts.reduce((a, c) => a + (c.end - c.start), 0);

  return {
    duration,
    rms,
    windowMs,
    peaks,
    sampleRate: sr,
    cuts,
    deadTime,
    speechTime: Math.max(0, duration - deadTime),
  };
}

/** Detect silence ranges from an RMS series. Recomputed live when sliders move. */
export function detectSilence(
  rms: Float32Array,
  windowMs: number,
  duration: number,
  settings: Settings
): Cut[] {
  const sorted = Float32Array.from(rms).sort();
  const speechP90 = percentile(sorted, 0.9);
  const noiseFloor = percentile(sorted, 0.1);

  // sensitivity 1..10 -> threshold factor 0.25..0.02 of speech level
  const factor = 0.25 - (settings.sensitivity - 1) * (0.23 / 9);
  const thr = Math.max(speechP90 * factor, noiseFloor * 2, 1e-4);

  const n = rms.length;
  const minSilenceWin = Math.max(1, Math.round(settings.minSilenceMs / windowMs));
  const padWin = Math.max(0, Math.round(settings.paddingMs / windowMs));

  const cuts: Cut[] = [];
  let runStart = -1;
  for (let i = 0; i < n; i++) {
    const silent = rms[i] < thr;
    if (silent && runStart < 0) runStart = i;
    if ((!silent || i === n - 1) && runStart >= 0) {
      const runEnd = silent ? i + 1 : i; // inclusive-exclusive
      const len = runEnd - runStart;
      if (len >= minSilenceWin) {
        const start = Math.max(0, (runStart + padWin) * (windowMs / 1000));
        const end = Math.min(duration, (runEnd - padWin) * (windowMs / 1000));
        if (end - start > 0.08) {
          cuts.push({ id: uid(), start, end, kind: "silence", label: "Silence" });
        }
      }
      runStart = -1;
    }
  }
  return cuts;
}

export function extractPeaks(buffer: AudioBuffer, buckets = 1600): Float32Array {
  const mono = toMono(buffer);
  const peaks = new Float32Array(buckets);
  const step = mono.length / buckets;
  for (let b = 0; b < buckets; b++) {
    const s = Math.floor(b * step);
    const e = Math.min(mono.length, Math.floor((b + 1) * step));
    let max = 0;
    for (let i = s; i < e; i += 4) {
      const v = Math.abs(mono[i]);
      if (v > max) max = v;
    }
    peaks[b] = max;
  }
  return peaks;
}
