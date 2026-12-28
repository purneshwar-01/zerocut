/* Real audio analysis: decode + RMS windows + silence detection + B-Roll mode.
   Everything runs locally in the browser. No uploads, ever. */

import type { AIWordTimestamp, AudioAnalysis, BRollDetection, Cut, Settings } from "./types";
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
  onProgress?: (pct: number, stage: string) => void,
  options?: DetectSilenceOptions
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
  const rawCuts = detectSilence(rms, windowMs, duration, settings, options);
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

export interface DetectSilenceOptions {
  words?: AIWordTimestamp[];
  padMs?: number;
  shieldPadSec?: number;
  minCutSec?: number;
}

/**
 * Hard Transcript Speech-Shield:
 * Subtracts merged protected speech intervals [word.start - shieldPadSec, word.end + shieldPadSec]
 * from every candidate silence cut so NO silence cut can ever clip a spoken word.
 * Enforces minCutSec AFTER subtraction so choppy fragments are dropped cleanly.
 */
export function shieldCutsFromWords(
  cuts: Cut[],
  words: AIWordTimestamp[],
  shieldPadSec = 0.24,
  minCutSec = 0.55
): Cut[] {
  if (cuts.length === 0 || words.length === 0) return cuts;

  // Build merged protected speech intervals
  const rawSpans = words
    .map((w) => ({
      start: Math.max(0, w.start - shieldPadSec),
      end: Math.max(w.start, w.end) + shieldPadSec,
    }))
    .sort((a, b) => a.start - b.start);

  const shielded: Array<{ start: number; end: number }> = [];
  for (const sp of rawSpans) {
    const prev = shielded[shielded.length - 1];
    if (prev && sp.start <= prev.end) {
      prev.end = Math.max(prev.end, sp.end);
    } else {
      shielded.push({ start: sp.start, end: sp.end });
    }
  }

  const out: Cut[] = [];
  for (const cut of cuts) {
    let cursor = cut.start;
    for (const sp of shielded) {
      if (sp.end <= cursor) continue;
      if (sp.start >= cut.end) break;
      if (sp.start > cursor) {
        const segEnd = sp.start;
        if (segEnd - cursor >= minCutSec) {
          out.push({ ...cut, id: uid(), start: cursor, end: segEnd });
        }
      }
      cursor = Math.max(cursor, sp.end);
      if (cursor >= cut.end) break;
    }
    if (cut.end - cursor >= minCutSec) {
      out.push({ ...cut, id: uid(), start: cursor, end: cut.end });
    }
  }
  return out;
}

/**
 * Detect silence ranges from an RMS series using a rolling 10th-percentile local
 * noise-floor estimator so noisy hall/event interviews stay surgical instead of choppy.
 * Sensitivity polarity:
 *   - sensitivity = 10 -> HIGHEST threshold -> MOST aggressive cutting
 *   - sensitivity = 1  -> LOWEST threshold  -> LEAST aggressive cutting
 */
export function detectSilence(
  rms: Float32Array,
  windowMs: number,
  duration: number,
  settings: Settings,
  options?: DetectSilenceOptions
): Cut[] {
  if (rms.length === 0 || duration <= 0) return [];
  const sorted = Float32Array.from(rms).sort();
  const speechP90 = percentile(sorted, 0.9);

  // Higher sensitivity => higher threshold => more windows classified as silence (more aggressive).
  const clampedSens = Math.max(1, Math.min(10, settings.sensitivity));
  const factor = 0.03 + (clampedSens - 1) * (0.25 / 9);
  const globalThr = speechP90 * factor;

  const n = rms.length;
  // Rolling local 10th-percentile noise floor (±12s) in 1s coarse blocks
  const blockWins = Math.max(1, Math.round(1000 / Math.max(1, windowMs)));
  const nBlocks = Math.ceil(n / blockWins);
  const localP10 = new Float32Array(nBlocks);
  for (let b = 0; b < nBlocks; b++) {
    const s = Math.max(0, (b - 12) * blockWins);
    const e = Math.min(n, (b + 13) * blockWins);
    const slice = Float32Array.from(rms.subarray(s, e)).sort();
    localP10[b] = percentile(slice, 0.1);
  }

  const minSilenceSec = Math.max(0.2, settings.minSilenceMs / 1000);
  const minSilenceWin = Math.max(1, Math.round(settings.minSilenceMs / windowMs));
  const padSec = Math.max(0, (options?.padMs ?? settings.paddingMs) / 1000);
  const crossfadeMs = clampCrossfadeMs(settings.crossfadeMs);

  const rawCuts: Cut[] = [];
  let runStart = -1;
  for (let i = 0; i < n; i++) {
    const blockFloor = localP10[Math.min(nBlocks - 1, Math.floor(i / blockWins))];
    const thr = Math.max(globalThr, blockFloor * 1.45, 1e-4);
    const silent = rms[i] < thr;
    if (silent && runStart < 0) runStart = i;
    if ((!silent || i === n - 1) && runStart >= 0) {
      const runEnd = silent ? i + 1 : i; // inclusive-exclusive
      const len = runEnd - runStart;
      if (len >= minSilenceWin) {
        const start = Math.max(0, runStart * (windowMs / 1000) + padSec);
        const end = Math.min(duration, runEnd * (windowMs / 1000) - padSec);
        if (end - start >= Math.max(0.15, options?.minCutSec ?? minSilenceSec * 0.55)) {
          rawCuts.push({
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

  if (options?.words && options.words.length > 0) {
    return shieldCutsFromWords(
      rawCuts,
      options.words,
      options.shieldPadSec ?? 0.24,
      options.minCutSec ?? minSilenceSec
    );
  }
  return rawCuts;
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
