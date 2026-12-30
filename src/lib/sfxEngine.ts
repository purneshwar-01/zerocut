/* 100% Procedural WebAudio / DSP Auto-SFX Engine (ZeroCut V3.0B).
   Zero MP3 downloads, zero APIs. Deterministic Float32Array synthesis works identically
   in Node self-tests, live Studio playback, and offline WebCodecs MP4 export. */

import type { BrollClip, KeepSegment, MotionGraphicItem, Settings, VideoEffectItem } from "./types";

export type SfxKind = "whoosh" | "pop" | "tick_rise" | "shutter" | "riser" | "flash" | "thud";

export interface SfxEvent {
  time: number; // output (cut-adjusted) timeline seconds
  kind: SfxKind;
  gain?: number; // relative 0..1 multiplier (default 1)
}

/** Deterministic PRNG (Mulberry32) so SFX waveforms are 100% reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Pure DSP synthesizer returning a bounded mono `Float32Array` in `[-1, 1]`.
 * Zero DOM / AudioContext required — runs cleanly in Node or any Web Worker.
 */
export function synthesizeSfxSamples(kind: SfxKind, sampleRate = 48000): Float32Array {
  const sr = Math.max(8000, Math.round(sampleRate));
  const dur =
    kind === "whoosh"
      ? 0.32
      : kind === "pop"
        ? 0.11
        : kind === "tick_rise"
          ? 0.24
          : kind === "shutter"
            ? 0.09
            : kind === "riser"
              ? 0.45
              : kind === "thud"
                ? 0.28
                : 0.22; // flash
  const len = Math.max(1, Math.floor(dur * sr));
  const out = new Float32Array(len);
  const rand = mulberry32(
    kind === "whoosh" ? 101 : kind === "pop" ? 202 : kind === "tick_rise" ? 303 : kind === "shutter" ? 404 : kind === "riser" ? 505 : kind === "thud" ? 707 : 606
  );

  if (kind === "whoosh") {
    // Pink-ish noise through sweeping 2-pole bandpass (280 -> 1800 -> 400 Hz) + Hanning envelope
    let b0 = 0, b1 = 0, b2 = 0;
    let lp = 0, bp = 0;
    for (let i = 0; i < len; i++) {
      const p = i / (len - 1 || 1);
      const white = rand() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      const pink = (b0 + b1 + b2 + white * 0.18) * 1.4;

      // Smooth center frequency sweep: 280 -> 1800 -> 400 Hz
      const bell = Math.sin(Math.PI * p);
      const freq = p < 0.48 ? 280 + (1800 - 280) * (p / 0.48) : 1800 - (1800 - 400) * ((p - 0.48) / 0.52);
      const f = Math.min(0.45, (2 * Math.sin((Math.PI * freq) / sr)));
      const q = 0.42;
      const hp = pink - lp - q * bp;
      bp += f * hp;
      lp += f * bp;

      const hanning = 0.5 * (1 - Math.cos(2 * Math.PI * p));
      out[i] = Math.tanh(bp * hanning * bell * 2.2) * 0.72;
    }
  } else if (kind === "pop") {
    // Tight pitch-swept sine + triangle bubble pop (520 Hz -> 190 Hz)
    let phase = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const p = i / (len - 1 || 1);
      const freq = 520 - 330 * Math.pow(p, 0.65);
      phase += (2 * Math.PI * freq) / sr;
      const sine = Math.sin(phase);
      const tri = (2 / Math.PI) * Math.asin(Math.sin(phase));
      const env = Math.min(1, t / 0.004) * Math.exp(-t * 34);
      out[i] = Math.tanh((sine * 0.78 + tri * 0.22) * env * 1.15) * 0.7;
    }
  } else if (kind === "tick_rise") {
    // 5 ultra-subtle crisp high-passed clicks spaced along count-ups
    const tickTimes = [0.008, 0.056, 0.106, 0.158, 0.206];
    let hpPrev = 0;
    let prevRaw = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      let sample = 0;
      for (let k = 0; k < tickTimes.length; k++) {
        const dt = t - tickTimes[k];
        if (dt >= 0 && dt < 0.018) {
          const pitch = 1400 + k * 280;
          const env = Math.exp(-dt * 420);
          sample += (Math.sin(2 * Math.PI * pitch * dt) * 0.6 + (rand() * 2 - 1) * 0.4) * env;
        }
      }
      // 1-pole high-pass crispness
      hpPrev = 0.82 * (hpPrev + sample - prevRaw);
      prevRaw = sample;
      out[i] = Math.tanh(hpPrev * 1.1) * 0.55;
    }
  } else if (kind === "shutter") {
    // Clean short mechanical click transient
    let hpPrev = 0;
    let prevRaw = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const c1 = t < 0.022 ? Math.exp(-t * 360) * ((rand() * 2 - 1) * 0.65 + Math.sin(2 * Math.PI * 2400 * t) * 0.35) : 0;
      const c2 = t >= 0.032 && t < 0.068 ? Math.exp(-(t - 0.032) * 320) * ((rand() * 2 - 1) * 0.5 + Math.sin(2 * Math.PI * 1650 * (t - 0.032)) * 0.45) * 0.72 : 0;
      const raw = c1 + c2;
      hpPrev = 0.78 * (hpPrev + raw - prevRaw);
      prevRaw = raw;
      out[i] = Math.tanh(hpPrev * 1.35) * 0.65;
    }
  } else if (kind === "riser") {
    // Gentle low-passed warm synth swell into high-impact hook cards
    let phase1 = 0;
    let phase2 = 0;
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const p = i / (len - 1 || 1);
      const f1 = 110 + 185 * Math.pow(p, 1.7);
      const f2 = f1 * 1.5; // warm fifth harmonic
      phase1 += (2 * Math.PI * f1) / sr;
      phase2 += (2 * Math.PI * f2) / sr;
      const raw = Math.sin(phase1) * 0.62 + Math.sin(phase2) * 0.24 + (rand() * 2 - 1) * 0.14 * p;
      const alpha = 0.03 + 0.22 * p * p;
      lp += alpha * (raw - lp);
      const env = Math.pow(p, 1.45) * Math.min(1, (1 - p) / 0.14);
      out[i] = Math.tanh(lp * env * 1.75) * 0.62;
    }
  } else if (kind === "thud") {
    // Punchy sub-bass stamp slam (140 Hz -> 38 Hz pitch drop + tight damped impact transient)
    let phase = 0;
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const p = i / (len - 1 || 1);
      const freq = 38 + 102 * Math.exp(-t * 28);
      phase += (2 * Math.PI * freq) / sr;
      const body = Math.sin(phase) * Math.min(1, t / 0.003) * Math.exp(-t * 14);
      const click = (rand() * 2 - 1) * Math.exp(-t * 95) * 0.6;
      lp += 0.32 * (click - lp);
      const tail = Math.min(1, (1 - p) / 0.08);
      out[i] = Math.tanh((body * 1.15 + lp * 0.85) * tail) * 0.88;
    }
  } else {
    // legacy flash shimmer chirp
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const env = Math.exp(-t * 16) * Math.min(1, t / 0.01);
      const s =
        (Math.sin(2 * Math.PI * (880 + 1200 * (i / len)) * t) * 0.35 +
          Math.sin(2 * Math.PI * 1760 * t) * 0.15) *
        env;
      out[i] = Math.max(-1, Math.min(1, s));
    }
  }

  return out;
}

/** Map a source-video timestamp onto the cut-adjusted output timeline (or null if cut out). */
export function mapSourceTimeToOutput(srcTime: number, keeps: KeepSegment[]): number | null {
  if (!keeps || keeps.length === 0) return Math.max(0, srcTime);
  let acc = 0;
  for (const k of keeps) {
    if (srcTime < k.start) return null;
    if (srcTime <= k.end) return acc + (srcTime - k.start);
    acc += k.end - k.start;
  }
  return null;
}

export interface BuildSfxInput {
  settings: Pick<Settings, "sfxEnabled">;
  keeps?: KeepSegment[];
  zoomEvents?: Array<{ start: number }>;
  motionGraphics?: MotionGraphicItem[];
  brollClips?: BrollClip[];
  videoEffects?: VideoEffectItem[];
  hasHook?: boolean;
}

/**
 * Deterministic timeline SFX scheduler mapped to cut-adjusted output timestamps.
 * Deduplicates overlapping bursts so sound design always stays clean and tasteful.
 */
export function buildSfxEvents(input: BuildSfxInput): SfxEvent[] {
  if (!input.settings.sfxEnabled) return [];
  const keeps = input.keeps && input.keeps.length > 0 ? input.keeps : null;
  const toOut = (srcT: number): number | null => (keeps ? mapSourceTimeToOutput(srcT, keeps) : Math.max(0, srcT));
  const raw: SfxEvent[] = [];

  if (input.hasHook) {
    raw.push({ time: 0.02, kind: "riser", gain: 0.8 });
  }

  // Motion graphic entrances (+ tick_rise / staggered pops for rich templates)
  for (const m of input.motionGraphics ?? []) {
    const outT = toOut(m.start);
    if (outT === null) continue;
    if (m.kind === "notification_pop" || m.kind === "side_element" || m.kind === "callout_pill") {
      raw.push({ time: outT, kind: "pop", gain: 0.85 });
    } else if (m.kind === "bento_grid") {
      raw.push({ time: outT, kind: "whoosh", gain: 0.7 });
      raw.push({ time: outT + 0.14, kind: "pop", gain: 0.45 });
    } else if (m.kind === "kinetic_counter" || m.kind === "stat_counter") {
      raw.push({ time: outT, kind: "whoosh", gain: 0.75 });
      raw.push({ time: outT + 0.18, kind: "tick_rise", gain: 0.65 });
    } else if (m.kind === "stamp_verdict") {
      raw.push({ time: outT + 0.08, kind: "thud", gain: 0.92 });
    } else if (m.kind === "script_rewrite" || m.kind === "before_after") {
      raw.push({ time: outT, kind: "whoosh", gain: 0.65 });
      raw.push({ time: outT + 0.32, kind: "thud", gain: 0.55 });
    } else if (m.kind === "odometer_roll") {
      raw.push({ time: outT, kind: "whoosh", gain: 0.65 });
      raw.push({ time: outT + 0.14, kind: "tick_rise", gain: 0.72 });
    } else if (m.kind === "viewfinder_shot") {
      raw.push({ time: outT, kind: "shutter", gain: 0.78 });
    } else if (m.kind === "color_reveal") {
      raw.push({ time: outT, kind: "whoosh", gain: 0.8 });
    } else if (m.kind === "orbit_cards") {
      raw.push({ time: outT, kind: "pop", gain: 0.72 });
      raw.push({ time: outT + 0.14, kind: "pop", gain: 0.55 });
      raw.push({ time: outT + 0.28, kind: "pop", gain: 0.45 });
    } else if (m.kind === "news_highlight" || m.kind === "social_card" || m.kind === "quote_card") {
      raw.push({ time: outT, kind: outT < 3.5 ? "riser" : "whoosh", gain: 0.72 });
    } else if (m.kind !== "behind_wave") {
      raw.push({ time: outT, kind: "whoosh", gain: 0.68 });
    }
  }

  // B-Roll cutaways
  for (const b of input.brollClips ?? []) {
    const outT = toOut(b.start);
    if (outT !== null) raw.push({ time: outT, kind: "whoosh", gain: 0.55 });
  }

  // Video effects
  for (const ef of input.videoEffects ?? []) {
    const outT = toOut(ef.start);
    if (outT === null) continue;
    if (ef.kind === "punch_zoom" || ef.kind === "flash_cut") {
      raw.push({ time: outT, kind: "shutter", gain: 0.68 });
    } else if (ef.kind === "whip_blur") {
      raw.push({ time: outT, kind: "whoosh", gain: 0.72 });
    }
  }

  // Zoom keyframes (already in output time from buildZoomEvents)
  for (let i = 0; i < (input.zoomEvents ?? []).length; i++) {
    const z = input.zoomEvents![i];
    raw.push({ time: z.start, kind: i % 2 === 0 ? "shutter" : "pop", gain: 0.42 });
  }

  // Sort & deduplicate identical-window bursts (keep strongest per 0.18s bucket)
  raw.sort((a, b) => a.time - b.time || (b.gain ?? 1) - (a.gain ?? 1));
  const deduped: SfxEvent[] = [];
  for (const ev of raw) {
    if (!Number.isFinite(ev.time) || ev.time < 0) continue;
    const prev = deduped[deduped.length - 1];
    if (prev && Math.abs(ev.time - prev.time) < 0.18 && ev.kind === prev.kind) continue;
    deduped.push({ time: Math.round(ev.time * 1000) / 1000, kind: ev.kind, gain: ev.gain ?? 1 });
  }
  return deduped;
}

/**
 * Mix scheduled SFX directly into target PCM channels with soft-clipping `Math.tanh` safety limiter.
 * Works identically for mono/stereo Float32Arrays in Node tests and offline MP4 export.
 */
export function mixSfxIntoPcm(
  channels: Float32Array[],
  sampleRate: number,
  events: SfxEvent[],
  sfxVolume: number
): void {
  if (!channels.length || !events.length || sfxVolume <= 0.001) return;
  const master = Math.max(0, Math.min(1, sfxVolume)) * 0.48;
  const cache = new Map<SfxKind, Float32Array>();
  const totalLen = channels[0].length;

  for (const ev of events) {
    const startIdx = Math.floor(ev.time * sampleRate);
    if (startIdx < 0 || startIdx >= totalLen) continue;
    let buf = cache.get(ev.kind);
    if (!buf) {
      buf = synthesizeSfxSamples(ev.kind, sampleRate);
      cache.set(ev.kind, buf);
    }
    const g = master * Math.max(0, Math.min(1, ev.gain ?? 1));
    const endIdx = Math.min(totalLen, startIdx + buf.length);
    for (let ch = 0; ch < channels.length; ch++) {
      const dst = channels[ch];
      for (let i = startIdx, j = 0; i < endIdx; i++, j++) {
        dst[i] = Math.tanh(dst[i] + buf[j] * g);
      }
    }
  }
}
