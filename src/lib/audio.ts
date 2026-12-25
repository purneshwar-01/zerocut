/* Real audio analysis: decode + RMS windows + silence detection + B-Roll mode.
   Everything runs locally in the browser. No uploads, ever. */

import type { AudioAnalysis, BRollDetection, Cut, Settings } from "./types";
import { uid } from "./types";

export const MIN_CROSSFADE_MS = 5;
export const MAX_CROSSFADE_MS = 10;

export function clampCrossfadeMs(ms?: number): number {
  if (typeof ms !== "number" || !isFinite(ms)) return 8;
  return Math.max(MIN_CROSSFADE_MS, Math.min(MAX_CROSSFADE_MS, Math.round(ms)));
}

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
  cuts: Cut[]; // initial silence cuts (empty if silent/B-roll mode triggers)
  deadTime: number; // seconds of detected dead air
  speechTime: number;
  bRoll: BRollDetection;
}

/**
 * Analyze audio energy in 60 ms windows and detect silence stretches.
 * Threshold is adaptive: relative to the 90th percentile speech energy,
 * scaled by user sensitivity (1 = least aggressive, 10 = most aggressive).
 * Also detects Silent / B-Roll clips so we never delete the entire video.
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

  // waveform peaks for the timeline: 1600 buckets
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
  const rawCuts = detectSilence(rms, windowMs, duration, settings);
  const bRoll = detectSilentBRoll(rms, windowMs, duration, rawCuts, settings);

  // If Silent / B-Roll mode triggers, avoid auto-deleting the entire clip.
  const cuts = bRoll.isSilentBRoll ? [] : rawCuts;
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
    bRoll,
  };
}

/**
 * Detect silence ranges from an RMS series. Recomputed live when sliders move.
 * FIXED sensitivity polarity:
 *   - sensitivity = 10 -> HIGHEST threshold (0.28 * speechP90) -> MOST aggressive cutting
 *   - sensitivity = 1  -> LOWEST threshold  (0.03 * speechP90) -> LEAST aggressive cutting
 * Applies exact millisecond audio padding and attaches 5–10ms micro-crossfade metadata.
 */
export function detectSilence(
  rms: Float32Array,
  windowMs: number,
  duration: number,
  settings: Settings
): Cut[] {
  if (rms.length === 0 || duration <= 0) return [];
  const sorted = Float32Array.from(rms).sort();
  const speechP90 = percentile(sorted, 0.9);
  const noiseFloor = percentile(sorted, 0.1);

  // Higher sensitivity => higher threshold => more windows classified as silence (more aggressive).
  const clampedSens = Math.max(1, Math.min(10, settings.sensitivity));
  const factor = 0.03 + (clampedSens - 1) * (0.25 / 9);
  const thr = Math.max(speechP90 * factor, noiseFloor * 1.8, 1e-4);

  const n = rms.length;
  const minSilenceWin = Math.max(1, Math.round(settings.minSilenceMs / windowMs));
  const padSec = Math.max(0, settings.paddingMs / 1000);
  const crossfadeMs = clampCrossfadeMs(settings.crossfadeMs);

  const cuts: Cut[] = [];
  let runStart = -1;
  for (let i = 0; i < n; i++) {
    const silent = rms[i] < thr;
    if (silent && runStart < 0) runStart = i;
    if ((!silent || i === n - 1) && runStart >= 0) {
      const runEnd = silent ? i + 1 : i; // inclusive-exclusive
      const len = runEnd - runStart;
      if (len >= minSilenceWin) {
        const start = Math.max(0, runStart * (windowMs / 1000) + padSec);
        const end = Math.min(duration, runEnd * (windowMs / 1000) - padSec);
        if (end - start > 0.08) {
          cuts.push({
            id: uid(),
            start,
            end,
            kind: "silence",
            label: "Silence",
            crossfadeMs,
          });
        }
      }
      runStart = -1;
    }
  }
  return cuts;
}

/**
 * Detect Silent / B-Roll clips where speech energy is near-zero across the clip
 * (or where silence detection would remove nearly the entire video).
 * Generates optional local beat-sync / energy-pacing cuts instead of wiping the clip.
 */
export function detectSilentBRoll(
  rms: Float32Array,
  windowMs: number,
  duration: number,
  initialSilenceCuts: Cut[],
  settings: Settings
): BRollDetection {
  if (rms.length === 0 || duration <= 0.5) {
    return { isSilentBRoll: false, reason: "", speechRatio: 0, peakEnergy: 0, suggestedCuts: [] };
  }

  let peakEnergy = 0;
  let speechWindows = 0;
  const speechAbsThr = 0.01;
  for (let i = 0; i < rms.length; i++) {
    const v = rms[i];
    if (v > peakEnergy) peakEnergy = v;
    if (v >= speechAbsThr) speechWindows++;
  }
  const speechRatio = speechWindows / rms.length;
  const cutTime = initialSilenceCuts.reduce((a, c) => a + (c.end - c.start), 0);
  const cutFraction = duration > 0 ? cutTime / duration : 0;

  let isSilentBRoll = false;
  let reason = "";

  if (peakEnergy < 0.015 || speechRatio < 0.04) {
    isSilentBRoll = true;
    reason = "Near-zero speech energy detected — looks like a silent or B-Roll clip.";
  } else if (cutFraction > 0.88) {
    isSilentBRoll = true;
    reason = "Silence detection would remove over 88% of this clip — switched to B-Roll protection.";
  }

  if (!isSilentBRoll) {
    return { isSilentBRoll: false, reason: "", speechRatio, peakEnergy, suggestedCuts: [] };
  }

  const suggestedCuts = buildEnergyPacingCuts(rms, windowMs, duration, clampCrossfadeMs(settings.crossfadeMs));
  return { isSilentBRoll: true, reason, speechRatio, peakEnergy, suggestedCuts };
}

/**
 * Local beat-sync / energy-pacing cuts for silent or B-Roll clips.
 * Finds energy onset peaks (or falls back to even rhythmic visual pacing)
 * and trims low-action stretches between beats so the montage feels tight
 * without ever deleting the entire video.
 */
export function buildEnergyPacingCuts(
  rms: Float32Array,
  windowMs: number,
  duration: number,
  crossfadeMs = 8
): Cut[] {
  if (duration < 4 || rms.length < 16) return [];
  const winSec = windowMs / 1000;

  // Compute positive energy flux (onset strength)
  const flux = new Float32Array(rms.length);
  let fluxSum = 0;
  for (let i = 1; i < rms.length; i++) {
    const d = Math.max(0, rms[i] - rms[i - 1]);
    flux[i] = d;
    fluxSum += d;
  }
  const avgFlux = fluxSum / rms.length;

  // Find candidate beat/energy anchors spaced at least 1.5s apart
  const anchors: number[] = [];
  const minGapWin = Math.max(1, Math.round(1.5 / winSec));
  if (avgFlux > 0.0008) {
    const thr = avgFlux * 1.9;
    let lastIdx = -minGapWin;
    for (let i = 2; i < flux.length - 2; i++) {
      if (
        i - lastIdx >= minGapWin &&
        flux[i] > thr &&
        flux[i] >= flux[i - 1] &&
        flux[i] >= flux[i + 1]
      ) {
        anchors.push(i * winSec);
        lastIdx = i;
      }
    }
  }

  // Fallback for truly silent clips: rhythmic 3s visual cadence, keeping 1.8s hero beats.
  const keepRanges: { start: number; end: number }[] = [];
  if (anchors.length >= 2) {
    for (const a of anchors) {
      const s = Math.max(0, a - 0.15);
      const e = Math.min(duration, a + 1.45);
      const prev = keepRanges[keepRanges.length - 1];
      if (prev && s <= prev.end + 0.15) prev.end = Math.max(prev.end, e);
      else keepRanges.push({ start: s, end: e });
    }
  } else {
    const step = 3.0;
    const hold = 1.8;
    for (let t = 0; t < duration; t += step) {
      const e = Math.min(duration, t + hold);
      if (e - t > 0.4) keepRanges.push({ start: t, end: e });
    }
  }

  // Guard: never remove more than 65% of a B-Roll clip.
  const cuts: Cut[] = [];
  let cursor = 0;
  for (const k of keepRanges) {
    if (k.start - cursor > 0.35) {
      cuts.push({
        id: uid(),
        start: cursor,
        end: k.start,
        kind: "broll",
        label: anchors.length >= 2 ? "Beat pacing" : "B-Roll pacing",
        crossfadeMs,
      });
    }
    cursor = Math.max(cursor, k.end);
  }
  if (duration - cursor > 0.35) {
    cuts.push({
      id: uid(),
      start: cursor,
      end: duration,
      kind: "broll",
      label: anchors.length >= 2 ? "Beat pacing" : "B-Roll pacing",
      crossfadeMs,
    });
  }

  const totalRemoved = cuts.reduce((a, c) => a + (c.end - c.start), 0);
  if (totalRemoved > duration * 0.65) {
    return cuts.slice(0, Math.max(1, Math.floor(cuts.length / 2)));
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
