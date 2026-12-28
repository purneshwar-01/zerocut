/* Audio Studio Engine (Phase 3):
   - 1-Click Voice Polish: 80 Hz high-pass + light compressor + -14 LUFS loudness normalization
   - Built-in copyright-free mood music tracks (R2-configurable via VITE_ASSETS_BASE_URL,
     with zero-dependency procedural Web Audio synthesis fallback!) + custom upload support
   - Smooth auto-ducking (-22 dB during speech, raised during pauses)
   - Lightweight synthesized Auto SFX (whoosh / pop / flash) synced to zoom-ins & 3s hook
   - Offline mixdown with 5–10ms micro-crossfades across cut boundaries (zero clicks/pops) */

import type { KeepSegment, MusicTrackId, Settings } from "./types";
import type { ZoomEvent } from "./overlayRenderer";
import { clampCrossfadeMs } from "./audio";

export interface MusicTrackMeta {
  id: MusicTrackId;
  label: string;
  desc: string;
  assetPath?: string; // resolved under VITE_ASSETS_BASE_URL if set
}

export const MUSIC_TRACKS: MusicTrackMeta[] = [
  { id: "none", label: "None", desc: "Voice only" },
  { id: "lofi", label: "Chill Lo-Fi", desc: "Warm chords", assetPath: "music/chill-lofi.mp3" },
  { id: "upbeat", label: "Upbeat Creator", desc: "Crisp rhythm", assetPath: "music/upbeat-creator.mp3" },
  { id: "podcast", label: "Podcast Bed", desc: "Soft ambient", assetPath: "music/podcast-bed.mp3" },
  { id: "ad_pulse", label: "Ad Pulse", desc: "Punchy groove", assetPath: "music/ad-pulse.mp3" },
  { id: "custom", label: "Custom Upload", desc: "Your audio file" },
];

export const DUCK_GAIN = Math.pow(10, -22 / 20); // -22 dB ~= 0.0794
const TARGET_LUFS_RMS = Math.pow(10, -14 / 20); // -14 dBFS RMS approximation for -14 LUFS

/* ---------- Procedural Mood Music Synthesizer (works 100% offline) ---------- */

const synthCache = new Map<string, AudioBuffer>();

export async function loadMoodMusicBuffer(
  trackId: MusicTrackId,
  customBuffer: AudioBuffer | null,
  durationSec: number,
  sampleRate = 48000
): Promise<AudioBuffer | null> {
  if (trackId === "none") return null;
  if (trackId === "custom") return customBuffer;

  const meta = MUSIC_TRACKS.find((t) => t.id === trackId);
  const assetsBase = (import.meta.env.VITE_ASSETS_BASE_URL as string | undefined)?.replace(/\/+$/, "");
  if (assetsBase && meta?.assetPath) {
    try {
      const res = await fetch(`${assetsBase}/${meta.assetPath}`);
      if (res.ok) {
        const arr = await res.arrayBuffer();
        const ctx = new OfflineAudioContext(2, 1, sampleRate);
        return await ctx.decodeAudioData(arr);
      }
    } catch {
      /* gracefully fall back to built-in procedural loop */
    }
  }

  const key = `${trackId}:${sampleRate}`;
  let loop = synthCache.get(key);
  if (!loop) {
    loop = synthesizeMoodLoop(trackId, sampleRate);
    synthCache.set(key, loop);
  }
  void durationSec;
  return loop;
}

function synthesizeMoodLoop(trackId: Exclude<MusicTrackId, "none" | "custom">, sr: number): AudioBuffer {
  const loopSec = trackId === "podcast" ? 8 : 6;
  const len = Math.floor(loopSec * sr);
  const ctx = new OfflineAudioContext(2, len, sr);
  const out = ctx.createBuffer(2, len, sr);
  const L = out.getChannelData(0);
  const R = out.getChannelData(1);

  const chords: Record<typeof trackId, number[][]> = {
    lofi: [
      [261.63, 311.13, 392.0, 466.16],
      [233.08, 293.66, 349.23, 440.0],
      [196.0, 246.94, 293.66, 349.23],
    ],
    upbeat: [
      [261.63, 329.63, 392.0],
      [220.0, 261.63, 329.63],
      [174.61, 220.0, 261.63],
      [196.0, 246.94, 293.66],
    ],
    podcast: [
      [146.83, 220.0, 293.66],
      [130.81, 196.0, 261.63],
    ],
    ad_pulse: [
      [110.0, 164.81, 220.0],
      [130.81, 196.0, 261.63],
      [146.83, 220.0, 293.66],
      [123.47, 185.0, 246.94],
    ],
  };

  const prog = chords[trackId];
  const segDur = loopSec / prog.length;
  const bpm = trackId === "upbeat" ? 116 : trackId === "ad_pulse" ? 124 : trackId === "lofi" ? 78 : 68;
  const beatSec = 60 / bpm;

  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const chordIdx = Math.min(prog.length - 1, Math.floor(t / segDur));
    const localT = t - chordIdx * segDur;
    const chord = prog[chordIdx];

    // Smooth pad envelope across chord boundaries
    const env = Math.min(1, localT / 0.18) * Math.min(1, (segDur - localT) / 0.25);

    let padL = 0;
    let padR = 0;
    for (let k = 0; k < chord.length; k++) {
      const f = chord[k];
      const detune = k % 2 === 0 ? 1.0018 : 0.9982;
      padL += Math.sin(2 * Math.PI * f * t) * 0.11;
      padR += Math.sin(2 * Math.PI * f * detune * t) * 0.11;
    }

    // Subtle rhythmic pulse for creator / ad tracks
    let pulse = 0;
    if (trackId === "upbeat" || trackId === "ad_pulse") {
      const bt = t % beatSec;
      const kickEnv = Math.exp(-bt * 24);
      const kickFreq = 52 + 85 * Math.exp(-bt * 38);
      pulse = Math.sin(2 * Math.PI * kickFreq * bt) * kickEnv * (trackId === "ad_pulse" ? 0.26 : 0.18);
    } else if (trackId === "lofi") {
      const bt = t % (beatSec * 2);
      pulse = Math.sin(2 * Math.PI * 58 * bt) * Math.exp(-bt * 18) * 0.11;
    }

    // Gentle high-cut warmth
    const sampleL = (padL * env + pulse) * 0.72;
    const sampleR = (padR * env + pulse) * 0.72;
    L[i] = Math.max(-0.9, Math.min(0.9, sampleL));
    R[i] = Math.max(-0.9, Math.min(0.9, sampleR));
  }

  return out;
}

/* ---------- Auto SFX Synthesizer (Whoosh / Pop / Flash) ---------- */

export type SfxKind = "whoosh" | "pop" | "flash";

export function synthesizeSfxBuffer(kind: SfxKind, sampleRate = 48000): AudioBuffer {
  const dur = kind === "whoosh" ? 0.28 : kind === "flash" ? 0.22 : 0.11;
  const len = Math.floor(dur * sampleRate);
  const ctx = new OfflineAudioContext(1, len, sampleRate);
  const buf = ctx.createBuffer(1, len, sampleRate);
  const data = buf.getChannelData(0);

  if (kind === "whoosh") {
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const p = i / len;
      const env = Math.sin(Math.PI * p);
      const noise = Math.random() * 2 - 1;
      const alpha = 0.04 + 0.35 * Math.sin(Math.PI * p);
      lp += alpha * (noise - lp);
      data[i] = lp * env * 0.75;
    }
  } else if (kind === "pop") {
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const env = Math.exp(-t * 36);
      const freq = 520 - 340 * (i / len);
      data[i] = Math.sin(2 * Math.PI * freq * t) * env * 0.65;
    }
  } else {
    // flash shimmer chirp
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const env = Math.exp(-t * 16) * Math.min(1, t / 0.01);
      data[i] =
        (Math.sin(2 * Math.PI * (880 + 1200 * (i / len)) * t) * 0.35 +
          Math.sin(2 * Math.PI * 1760 * t) * 0.15) *
        env;
    }
  }
  return buf;
}

export interface SfxTrigger {
  time: number; // output timeline seconds
  kind: SfxKind;
}

export function collectSfxTriggers(
  settings: Settings,
  zoomEvents: ZoomEvent[],
  hasHook: boolean
): SfxTrigger[] {
  if (!settings.sfxEnabled) return [];
  const triggers: SfxTrigger[] = [];
  if (hasHook) triggers.push({ time: 0.02, kind: "flash" });
  for (let i = 0; i < zoomEvents.length; i++) {
    triggers.push({
      time: zoomEvents[i].start,
      kind: i % 2 === 0 ? "whoosh" : "pop",
    });
  }
  return triggers;
}

/* ---------- Loudness Normalization Gain (-14 LUFS approx) ---------- */

export function computeNormalizeGain(buffer: AudioBuffer): number {
  const ch0 = buffer.getChannelData(0);
  const step = Math.max(1, Math.floor(ch0.length / 80_000));
  let sumSq = 0;
  let count = 0;
  for (let i = 0; i < ch0.length; i += step) {
    const v = ch0[i];
    if (Math.abs(v) > 0.008) {
      sumSq += v * v;
      count++;
    }
  }
  if (count === 0) return 1;
  const activeRms = Math.sqrt(sumSq / count);
  if (activeRms < 1e-4) return 1;
  const gain = TARGET_LUFS_RMS / activeRms;
  return Math.max(0.5, Math.min(2.6, gain));
}

/* ---------- Cut-Slicing with 35ms Smooth Cosine Crossfades (zero clicks/pops) ---------- */

export function sliceWithMicroCrossfades(
  src: AudioBuffer,
  keeps: KeepSegment[],
  crossfadeMs = 35
): AudioBuffer {
  const sr = src.sampleRate;
  const channels = Math.min(2, src.numberOfChannels);
  const safeMs = Math.max(35, clampCrossfadeMs(crossfadeMs));
  const cfSamples = Math.max(1, Math.round((safeMs / 1000) * sr));

  let totalSamples = 0;
  for (const k of keeps) {
    totalSamples += Math.max(0, Math.floor((k.end - k.start) * sr));
  }
  totalSamples = Math.max(1, totalSamples);

  const outCtx = new OfflineAudioContext(channels, totalSamples, sr);
  const out = outCtx.createBuffer(channels, totalSamples, sr);

  let writePos = 0;
  for (const k of keeps) {
    const s0 = Math.max(0, Math.min(src.length, Math.floor(k.start * sr)));
    const s1 = Math.max(s0, Math.min(src.length, Math.floor(k.end * sr)));
    const segLen = s1 - s0;
    if (segLen <= 0) continue;
    const fade = Math.min(cfSamples, Math.floor(segLen / 4));

    for (let ch = 0; ch < channels; ch++) {
      const srcData = src.getChannelData(Math.min(ch, src.numberOfChannels - 1));
      const dstData = out.getChannelData(ch);
      for (let i = 0; i < segLen && writePos + i < totalSamples; i++) {
        let g = 1;
        if (fade > 1 && i < fade) {
          g = 0.5 * (1 - Math.cos((Math.PI * i) / fade));
        } else if (fade > 1 && i >= segLen - fade) {
          g = 0.5 * (1 - Math.cos((Math.PI * (segLen - 1 - i)) / fade));
        }
        dstData[writePos + i] = srcData[s0 + i] * g;
      }
    }
    writePos += segLen;
  }

  return out;
}

/* ---------- Full Offline Audio Mix (used by WebCodecs Export) ---------- */

export async function renderMixedAudio(
  srcBuffer: AudioBuffer,
  keeps: KeepSegment[],
  settings: Settings,
  zoomEvents: ZoomEvent[],
  hasHook: boolean,
  customMusicBuffer: AudioBuffer | null,
  targetSampleRate = 48000
): Promise<AudioBuffer> {
  const cutVoice = sliceWithMicroCrossfades(srcBuffer, keeps, 35);
  const outDur = Math.max(0.1, cutVoice.duration);
  const channels = 2;
  const totalLen = Math.max(1, Math.ceil(outDur * targetSampleRate));

  const ctx = new OfflineAudioContext(channels, totalLen, targetSampleRate);

  // 1) Voice branch (+ optional Voice Polish: 80 Hz HPF + compressor + -14 LUFS gain)
  const voiceSrc = ctx.createBufferSource();
  voiceSrc.buffer = cutVoice;

  if (settings.voicePolish) {
    const hpf = ctx.createBiquadFilter();
    hpf.type = "highpass";
    hpf.frequency.value = 80;
    hpf.Q.value = 0.707;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 12;
    comp.ratio.value = 3;
    comp.attack.value = 0.008;
    comp.release.value = 0.16;

    const normGain = ctx.createGain();
    normGain.gain.value = computeNormalizeGain(cutVoice);

    // Gentle safety limiter ceiling at -1.0 dBFS
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -1.5;
    limiter.knee.value = 0;
    limiter.ratio.value = 16;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.06;

    voiceSrc.connect(hpf);
    hpf.connect(comp);
    comp.connect(normGain);
    normGain.connect(limiter);
    limiter.connect(ctx.destination);
  } else {
    voiceSrc.connect(ctx.destination);
  }
  voiceSrc.start(0);

  // 2) Background mood music with smooth -22 dB auto-ducking during speech
  const musicBuf = await loadMoodMusicBuffer(
    settings.musicTrackId,
    customMusicBuffer,
    outDur,
    targetSampleRate
  );
  if (musicBuf && settings.musicVolume > 0.001) {
    const musicSrc = ctx.createBufferSource();
    musicSrc.buffer = musicBuf;
    musicSrc.loop = true;

    const musicGain = ctx.createGain();
    const baseGain = Math.max(0, Math.min(1, settings.musicVolume)) * 0.55;
    musicGain.gain.setValueAtTime(baseGain, 0);

    if (settings.autoDucking) {
      scheduleAutoDucking(musicGain.gain, cutVoice, baseGain, outDur);
    }
    musicSrc.connect(musicGain);
    musicGain.connect(ctx.destination);
    musicSrc.start(0);
    musicSrc.stop(outDur);
  }

  // 3) Auto SFX Sync (whoosh / pop / flash on zoom-ins & 3s hook)
  const triggers = collectSfxTriggers(settings, zoomEvents, hasHook);
  if (triggers.length > 0 && settings.sfxVolume > 0.001) {
    const sfxBuffers: Record<SfxKind, AudioBuffer> = {
      whoosh: synthesizeSfxBuffer("whoosh", targetSampleRate),
      pop: synthesizeSfxBuffer("pop", targetSampleRate),
      flash: synthesizeSfxBuffer("flash", targetSampleRate),
    };
    const sfxMaster = ctx.createGain();
    sfxMaster.gain.value = Math.max(0, Math.min(1, settings.sfxVolume)) * 0.5;
    sfxMaster.connect(ctx.destination);

    for (const trig of triggers) {
      if (trig.time >= outDur - 0.02) continue;
      const node = ctx.createBufferSource();
      node.buffer = sfxBuffers[trig.kind];
      node.connect(sfxMaster);
      node.start(Math.max(0, trig.time));
    }
  }

  return ctx.startRendering();
}

function scheduleAutoDucking(
  gainParam: AudioParam,
  voiceBuf: AudioBuffer,
  baseGain: number,
  outDur: number
): void {
  const sr = voiceBuf.sampleRate;
  const data = voiceBuf.getChannelData(0);
  const winSec = 0.08;
  const winSamples = Math.max(1, Math.floor(winSec * sr));
  const ducked = baseGain * DUCK_GAIN; // -22 dB
  const speechThr = 0.015;

  let prevSpeaking = false;
  for (let i = 0; i < data.length; i += winSamples) {
    const end = Math.min(data.length, i + winSamples);
    let sum = 0;
    for (let j = i; j < end; j++) {
      const v = data[j];
      sum += v * v;
    }
    const rms = Math.sqrt(sum / Math.max(1, end - i));
    const speaking = rms >= speechThr;
    const t = Math.min(outDur, i / sr);

    if (speaking !== prevSpeaking) {
      prevSpeaking = speaking;
      const ramp = speaking ? 0.08 : 0.32; // fast duck attack, smooth release
      gainParam.setTargetAtTime(speaking ? ducked : baseGain, t, ramp / 3);
    }
  }
}

/* ---------- Lightweight Live Preview SFX helper ---------- */

let liveCtx: AudioContext | null = null;
const liveSfxCache = new Map<SfxKind, AudioBuffer>();

export function playPreviewSfx(kind: SfxKind, volume: number): void {
  if (volume <= 0.01 || typeof window === "undefined") return;
  try {
    const AC: typeof AudioContext =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!liveCtx) liveCtx = new AC();
    if (liveCtx.state === "suspended") void liveCtx.resume();
    let buf = liveSfxCache.get(kind);
    if (!buf) {
      buf = synthesizeSfxBuffer(kind, liveCtx.sampleRate);
      liveSfxCache.set(kind, buf);
    }
    const src = liveCtx.createBufferSource();
    src.buffer = buf;
    const g = liveCtx.createGain();
    g.gain.value = Math.min(1, volume) * 0.45;
    src.connect(g);
    g.connect(liveCtx.destination);
    src.start();
  } catch {
    /* audio autoplay blocked or unavailable */
  }
}

let activeMusicSrc: AudioBufferSourceNode | null = null;
let activeMusicTimer: ReturnType<typeof setTimeout> | null = null;

export function stopPreviewMusic(): void {
  if (activeMusicTimer) {
    clearTimeout(activeMusicTimer);
    activeMusicTimer = null;
  }
  if (activeMusicSrc) {
    try {
      activeMusicSrc.stop();
    } catch {
      /* already stopped */
    }
    try {
      activeMusicSrc.disconnect();
    } catch {
      /* ignore */
    }
    activeMusicSrc = null;
  }
}

export function playPreviewMusicNote(
  trackId: MusicTrackId,
  volume: number,
  onEnded?: () => void
): void {
  stopPreviewMusic();
  if (trackId === "none" || trackId === "custom" || volume <= 0.01) {
    onEnded?.();
    return;
  }
  const PREVIEW_MS = 2500;
  void (async () => {
    try {
      const AC: typeof AudioContext =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!liveCtx) liveCtx = new AC();
      if (liveCtx.state === "suspended") await liveCtx.resume();
      const buf = await loadMoodMusicBuffer(trackId, null, 3, liveCtx.sampleRate);
      if (!buf) {
        onEnded?.();
        return;
      }
      const src = liveCtx.createBufferSource();
      src.buffer = buf;
      const g = liveCtx.createGain();
      g.gain.value = Math.min(1, volume) * 0.35;
      src.connect(g);
      g.connect(liveCtx.destination);
      activeMusicSrc = src;
      src.start(0);
      src.stop(liveCtx.currentTime + PREVIEW_MS / 1000);
      activeMusicTimer = setTimeout(() => {
        if (activeMusicSrc === src) activeMusicSrc = null;
        activeMusicTimer = null;
        onEnded?.();
      }, PREVIEW_MS);
    } catch {
      onEnded?.();
    }
  })();
}
