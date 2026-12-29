/* Crystal-Clear Broadcast Studio Voice DSP Enhancer (ZeroCut V3.2).
   100% browser-native, zero-API, pure Float32Array DSP (runs identically in Node tests
   and offline WebCodecs MP4 export in < 1-2s even for 10-minute videos):
   1) 85 Hz High-Pass Biquad (removes AC hum, fan rumble, wind, mic thumps)
   2) Smooth Adaptive Noise Reducer / Soft Gate (10th-pct noise floor, -14 dB floor, 12ms/140ms)
   3) Broadcast Podcast 4-Band Biquad EQ (150Hz warmth, 360Hz mud cut, 3.2kHz presence, 9.5kHz air)
   4) Smooth Vocal Compressor + -14 LUFS Normalization + -1 dBTP Math.tanh True-Peak Limiter */

import type { VoiceEnhanceStrength } from "./types";

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function makeHighPass(sr: number, freq: number, Q = 0.707): BiquadCoeffs {
  const w0 = (2 * Math.PI * freq) / sr;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const alpha = sin / (2 * Q);
  const a0 = 1 + alpha;
  return {
    b0: (1 + cos) / 2 / a0,
    b1: -(1 + cos) / a0,
    b2: (1 + cos) / 2 / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha) / a0,
  };
}

function makePeaking(sr: number, freq: number, gainDb: number, Q: number): BiquadCoeffs {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * freq) / sr;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const alpha = sin / (2 * Q);
  const a0 = 1 + alpha / A;
  return {
    b0: (1 + alpha * A) / a0,
    b1: (-2 * cos) / a0,
    b2: (1 - alpha * A) / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha / A) / a0,
  };
}

function makeHighShelf(sr: number, freq: number, gainDb: number): BiquadCoeffs {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * freq) / sr;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const sqrtA2 = 2 * Math.sqrt(A) * (sin / Math.SQRT2);
  const a0 = A + 1 - (A - 1) * cos + sqrtA2;
  return {
    b0: (A * (A + 1 + (A - 1) * cos + sqrtA2)) / a0,
    b1: (-2 * A * (A - 1 + (A + 1) * cos)) / a0,
    b2: (A * (A + 1 + (A - 1) * cos - sqrtA2)) / a0,
    a1: (2 * (A - 1 - (A + 1) * cos)) / a0,
    a2: (A + 1 - (A - 1) * cos - sqrtA2) / a0,
  };
}

function applyBiquadInPlace(data: Float32Array, c: BiquadCoeffs): void {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  const { b0, b1, b2, a1, a2 } = c;
  for (let i = 0; i < data.length; i++) {
    const x0 = data[i];
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = Number.isFinite(y0) ? y0 : 0;
    data[i] = y1;
  }
}

function estimateNoiseFloorRms(data: Float32Array, sr: number): number {
  const win = Math.max(1, Math.round(sr * 0.03)); // 30ms frames
  const frameCount = Math.floor(data.length / win);
  if (frameCount < 4) return 0.002;
  const step = Math.max(1, Math.floor(frameCount / 400));
  const vals: number[] = [];
  for (let f = 0; f < frameCount; f += step) {
    const start = f * win;
    let sum = 0;
    for (let i = 0; i < win; i++) {
      const v = data[start + i];
      sum += v * v;
    }
    vals.push(Math.sqrt(sum / win));
  }
  vals.sort((a, b) => a - b);
  const idx = Math.max(0, Math.min(vals.length - 1, Math.floor(vals.length * 0.1)));
  return Math.max(0.0005, vals[idx]);
}

/**
 * Pure deterministic Broadcast Studio Voice DSP Enhancer.
 * Returns a new clip-proof (`[-0.99, 0.99]`) Float32Array — safe for Node tests and WebCodecs export.
 */
export function enhanceVoicePcm(
  input: Float32Array,
  sampleRate = 48000,
  strength: VoiceEnhanceStrength = "podcast_pro"
): Float32Array {
  const sr = Math.max(8000, Math.round(sampleRate));
  const out = new Float32Array(input);
  if (out.length === 0) return out;

  const isPro = strength === "podcast_pro";
  const eqScale = isPro ? 1.0 : 0.6;

  // 1) 85 Hz High-Pass Biquad (second cascade stage on pro for crisp rumble cut)
  const hpf = makeHighPass(sr, 85, 0.707);
  applyBiquadInPlace(out, hpf);
  if (isPro) applyBiquadInPlace(out, hpf);

  // 2) Smooth Adaptive Noise Reducer / Soft Gate (-14 dB floor, 12ms attack / 140ms release)
  const noiseFloor = estimateNoiseFloorRms(out, sr);
  const openThr = Math.max(0.006, noiseFloor * (isPro ? 2.4 : 1.9));
  const floorGain = Math.pow(10, (isPro ? -14 : -9) / 20);
  const attackCoef = 1 - Math.exp(-1 / Math.max(1, sr * 0.012));
  const releaseCoef = 1 - Math.exp(-1 / Math.max(1, sr * 0.14));
  let env = 0;
  let gateGain = 1;
  const envAtk = 1 - Math.exp(-1 / Math.max(1, sr * 0.008));
  const envRel = 1 - Math.exp(-1 / Math.max(1, sr * 0.08));
  for (let i = 0; i < out.length; i++) {
    const absV = Math.abs(out[i]);
    env += (absV - env) * (absV > env ? envAtk : envRel);
    const targetG = env >= openThr ? 1 : floorGain + (1 - floorGain) * (env / openThr);
    gateGain += (targetG - gateGain) * (targetG > gateGain ? attackCoef : releaseCoef);
    out[i] *= gateGain;
  }

  // 3) Broadcast Podcast 4-Band Biquad EQ
  applyBiquadInPlace(out, makePeaking(sr, 150, 1.8 * eqScale, 0.9)); // warmth body
  applyBiquadInPlace(out, makePeaking(sr, 360, -3.0 * eqScale, 1.2)); // mud / boxiness cut
  applyBiquadInPlace(out, makePeaking(sr, 3200, 3.0 * eqScale, 1.0)); // vocal clarity & presence
  if (sr > 20000) {
    applyBiquadInPlace(out, makeHighShelf(sr, 9500, 1.5 * eqScale)); // studio air
  }

  // 4) Smooth Vocal Compressor (gentle 3:1 above -18 dBFS)
  const compThr = Math.pow(10, (isPro ? -18 : -15) / 20);
  const ratio = isPro ? 3.2 : 2.2;
  const cAtk = 1 - Math.exp(-1 / Math.max(1, sr * 0.008));
  const cRel = 1 - Math.exp(-1 / Math.max(1, sr * 0.14));
  let compEnv = 0;
  for (let i = 0; i < out.length; i++) {
    const absV = Math.abs(out[i]);
    compEnv += (absV - compEnv) * (absV > compEnv ? cAtk : cRel);
    if (compEnv > compThr) {
      const overDb = 20 * Math.log10(compEnv / compThr);
      const reducedDb = overDb * (1 - 1 / ratio);
      out[i] *= Math.pow(10, -reducedDb / 20);
    }
  }

  // 5) -14 LUFS Integrated Loudness Normalization (active speech RMS approximation)
  const targetRms = Math.pow(10, -14 / 20); // ~0.1995
  let sumSq = 0;
  let activeCount = 0;
  const stride = Math.max(1, Math.floor(out.length / 120_000));
  for (let i = 0; i < out.length; i += stride) {
    const v = out[i];
    if (Math.abs(v) > 0.009) {
      sumSq += v * v;
      activeCount++;
    }
  }
  const activeRms = activeCount > 0 ? Math.sqrt(sumSq / activeCount) : 0;
  const normGain =
    activeRms > 1e-4 ? Math.max(0.45, Math.min(3.5, targetRms / activeRms)) : 1.0;

  // 6) -1 dBTP Math.tanh True-Peak Limiter (guaranteed strictly within [-0.99, 0.99])
  const ceiling = 0.891; // -1.0 dBTP
  for (let i = 0; i < out.length; i++) {
    const s = out[i] * normGain;
    const limited = Number.isFinite(s) ? Math.tanh(s / ceiling) * ceiling : 0;
    out[i] = Math.max(-0.99, Math.min(0.99, limited));
  }

  return out;
}
