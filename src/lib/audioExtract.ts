/* Lightweight client-side audio extractor for AI analysis.
   Resamples to 16 kHz mono WAV (compact 16-bit PCM, with 8-bit PCM fallback if
   needed to fit longer clips) and strictly caps payload at 15 MB so the full
   video is NEVER uploaded to any server. */

export const MAX_AUDIO_PAYLOAD_BYTES = 15 * 1024 * 1024; // 15 MB strict cap
export const TARGET_SAMPLE_RATE = 16000;

export interface ExtractedAudio {
  blob: Blob;
  mimeType: string;
  fileName: string;
  durationSec: number;
  sampleRate: number;
  sizeBytes: number;
  bitDepth: 8 | 16;
  fingerprint: string;
}

export class AudioExtractError extends Error {
  readonly code: "no_audio" | "too_large" | "decode_failed";
  constructor(code: "no_audio" | "too_large" | "decode_failed", message: string) {
    super(message);
    this.name = "AudioExtractError";
    this.code = code;
  }
}

/** Deterministic local fingerprint used to key IndexedDB AI blueprint cache. */
export function getFileFingerprint(file: Pick<File, "name" | "size" | "lastModified">): string {
  return `${file.name}::${file.size}::${file.lastModified}`;
}

/**
 * Decode a local video/audio file and extract a compact 16 kHz mono WAV blob
 * strictly <= 15 MB. Throws AudioExtractError with a clear user message if
 * oversized or undecodable.
 */
export async function extractAudioForAI(
  file: File,
  onProgress?: (pct: number, stage: string) => void
): Promise<ExtractedAudio> {
  const fingerprint = getFileFingerprint(file);
  onProgress?.(10, "Reading local audio track…");

  const AC: typeof AudioContext =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AC();
  let decoded: AudioBuffer;
  try {
    const raw = await file.arrayBuffer();
    decoded = await ctx.decodeAudioData(raw);
  } catch {
    throw new AudioExtractError(
      "decode_failed",
      "Could not decode audio from this video. Try an MP4, MOV, or WebM with an audio track."
    );
  } finally {
    void ctx.close();
  }

  if (!decoded.duration || decoded.duration <= 0.1 || decoded.numberOfChannels === 0) {
    throw new AudioExtractError(
      "no_audio",
      "This clip has no usable audio track for AI transcription."
    );
  }

  onProgress?.(45, "Resampling to 16 kHz mono…");
  const rawSamples = await resampleTo16kMono(decoded);
  onProgress?.(68, "Balancing quiet speech & cutting rumble…");
  const samples = preprocessNoisySpeech(rawSamples, TARGET_SAMPLE_RATE);

  // Check if 16-bit PCM WAV fits under 15 MB (~7.8 min at 16 kHz mono).
  const wav16Size = 44 + samples.length * 2;
  if (wav16Size <= MAX_AUDIO_PAYLOAD_BYTES) {
    onProgress?.(85, "Packaging compact audio…");
    const wav = encodeWav16kMono16Bit(samples, TARGET_SAMPLE_RATE);
    const blob = new Blob([wav], { type: "audio/wav" });
    onProgress?.(100, "Audio ready");
    return {
      blob,
      mimeType: "audio/wav",
      fileName: `${stripExt(file.name)}_16k.wav`,
      durationSec: decoded.duration,
      sampleRate: TARGET_SAMPLE_RATE,
      sizeBytes: blob.size,
      bitDepth: 16,
      fingerprint,
    };
  }

  // Fallback for longer clips (~7.8 to ~15.6 min): 8-bit unsigned mono WAV (half the size).
  const wav8Size = 44 + samples.length;
  if (wav8Size <= MAX_AUDIO_PAYLOAD_BYTES) {
    onProgress?.(85, "Compressing longer audio to fit 15 MB…");
    const wav = encodeWav16kMono8Bit(samples, TARGET_SAMPLE_RATE);
    const blob = new Blob([wav], { type: "audio/wav" });
    onProgress?.(100, "Audio ready");
    return {
      blob,
      mimeType: "audio/wav",
      fileName: `${stripExt(file.name)}_16k_compact.wav`,
      durationSec: decoded.duration,
      sampleRate: TARGET_SAMPLE_RATE,
      sizeBytes: blob.size,
      bitDepth: 8,
      fingerprint,
    };
  }

  const sizeMb = (wav8Size / (1024 * 1024)).toFixed(1);
  const mins = Math.ceil(decoded.duration / 60);
  throw new AudioExtractError(
    "too_large",
    `Audio is too long for AI Magic Cut (~${mins} min, ${sizeMb} MB compact — max 15 MB / ~15 min). Trim the clip first or use local silence cutting.`
  );
}

export interface AudioChunk {
  blob: Blob;
  fileName: string;
  offsetSeconds: number;
  durationSec: number;
  index: number;
  total: number;
}

/**
 * Decode a local video/audio file into sequential 120-second 16 kHz mono 16-bit WAV chunks
 * (~3.84 MB each, strictly under /api/transcribe-chunk's 6 MB limit) for long videos.
 */
export async function extractAudioChunksForAI(
  file: File,
  chunkSeconds = 120,
  onProgress?: (pct: number, stage: string) => void
): Promise<{ chunks: AudioChunk[]; durationSec: number; fingerprint: string }> {
  const fingerprint = getFileFingerprint(file);
  onProgress?.(10, "Decoding audio for chunked transcription…");

  const AC: typeof AudioContext =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AC();
  let decoded: AudioBuffer;
  try {
    const raw = await file.arrayBuffer();
    decoded = await ctx.decodeAudioData(raw);
  } catch {
    throw new AudioExtractError(
      "decode_failed",
      "Could not decode audio from this video. Try an MP4, MOV, or WebM with an audio track."
    );
  } finally {
    void ctx.close();
  }

  if (!decoded.duration || decoded.duration <= 0.1 || decoded.numberOfChannels === 0) {
    throw new AudioExtractError(
      "no_audio",
      "This clip has no usable audio track for AI transcription."
    );
  }

  onProgress?.(40, "Resampling to 16 kHz mono…");
  const rawSamples = await resampleTo16kMono(decoded);
  onProgress?.(65, "Balancing quiet speech & cutting rumble…");
  const samples = preprocessNoisySpeech(rawSamples, TARGET_SAMPLE_RATE);
  const safeChunkSec = Math.max(30, Math.min(150, chunkSeconds));
  const chunkLen = Math.round(safeChunkSec * TARGET_SAMPLE_RATE);
  const total = Math.max(1, Math.ceil(samples.length / chunkLen));
  const baseName = stripExt(file.name);
  const chunks: AudioChunk[] = [];

  for (let i = 0; i < total; i++) {
    const startSample = i * chunkLen;
    const endSample = Math.min(samples.length, startSample + chunkLen);
    const slice = samples.subarray(startSample, endSample);
    if (slice.length === 0) continue;
    const wav = encodeWav16kMono16Bit(slice, TARGET_SAMPLE_RATE);
    const blob = new Blob([wav], { type: "audio/wav" });
    chunks.push({
      blob,
      fileName: `${baseName}_chunk${i + 1}of${total}.wav`,
      offsetSeconds: Math.round((startSample / TARGET_SAMPLE_RATE) * 1000) / 1000,
      durationSec: Math.round((slice.length / TARGET_SAMPLE_RATE) * 1000) / 1000,
      index: i,
      total,
    });
  }

  onProgress?.(100, "Audio chunks ready");
  return { chunks, durationSec: decoded.duration, fingerprint };
}

/** High-quality anti-aliased mono resampling to 16 kHz via OfflineAudioContext. */
async function resampleTo16kMono(buffer: AudioBuffer): Promise<Float32Array> {
  const targetLen = Math.max(1, Math.ceil(buffer.duration * TARGET_SAMPLE_RATE));
  if (typeof OfflineAudioContext !== "undefined") {
    const offline = new OfflineAudioContext(1, targetLen, TARGET_SAMPLE_RATE);
    const src = offline.createBufferSource();
    src.buffer = buffer;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    return rendered.getChannelData(0);
  }
  // Fallback linear mixdown & resample
  const out = new Float32Array(targetLen);
  const chans = buffer.numberOfChannels;
  const ratio = buffer.sampleRate / TARGET_SAMPLE_RATE;
  const data: Float32Array[] = [];
  for (let c = 0; c < chans; c++) data.push(buffer.getChannelData(c));
  for (let i = 0; i < targetLen; i++) {
    const idx = Math.min(buffer.length - 1, Math.floor(i * ratio));
    let sum = 0;
    for (let c = 0; c < chans; c++) sum += data[c][idx];
    out[i] = sum / chans;
  }
  return out;
}

/**
 * Noisy-audio pre-processing before STT:
 * 1) 1st-order 80 Hz high-pass filter cuts hall rumble / wind
 * 2) 400 ms RMS windowed soft-AGC (max +14 dB on quiet speech above noise floor)
 * 3) Soft tanh limiter at 0.92 so sudden loud peaks never clip
 */
export function preprocessNoisySpeech(input: Float32Array, sampleRate: number): Float32Array {
  const n = input.length;
  if (n === 0 || sampleRate <= 0) return input;

  // 1) 1st-order 80 Hz high-pass filter
  const out = new Float32Array(n);
  const rc = 1 / (2 * Math.PI * 80);
  const dt = 1 / sampleRate;
  const alpha = rc / (rc + dt);
  let prevX = input[0];
  let prevY = 0;
  for (let i = 0; i < n; i++) {
    const x = input[i];
    const y = alpha * (prevY + x - prevX);
    out[i] = y;
    prevX = x;
    prevY = y;
  }

  // 2) 400 ms RMS envelope for soft-AGC
  const winLen = Math.max(1, Math.round(sampleRate * 0.4));
  const nWins = Math.ceil(n / winLen);
  const winRms = new Float32Array(nWins);
  for (let w = 0; w < nWins; w++) {
    const s = w * winLen;
    const e = Math.min(n, s + winLen);
    let sum = 0;
    for (let i = s; i < e; i++) sum += out[i] * out[i];
    winRms[w] = Math.sqrt(sum / Math.max(1, e - s));
  }

  const sorted = Float32Array.from(winRms).sort();
  const noiseFloor = sorted[Math.floor((sorted.length - 1) * 0.1)] || 0;
  const speechGate = Math.max(0.004, noiseFloor * 1.45);
  const targetRms = 0.14;
  const maxGain = Math.pow(10, 14 / 20); // +14 dB (~5.01x)

  // Compute smoothed per-window target gain (fast attack, gentle release)
  const targetGain = new Float32Array(nWins);
  let curGain = 1;
  for (let w = 0; w < nWins; w++) {
    const rms = winRms[w];
    let desired = 1;
    if (rms > speechGate) {
      desired = Math.min(maxGain, Math.max(0.75, targetRms / rms));
    }
    const coeff = desired < curGain ? 0.55 : 0.25;
    curGain = curGain + (desired - curGain) * coeff;
    targetGain[w] = curGain;
  }

  // Apply linearly interpolated window gain + soft limiter at 0.92
  const knee = 0.7;
  const limit = 0.92;
  const headroom = limit - knee;
  for (let w = 0; w < nWins; w++) {
    const s = w * winLen;
    const e = Math.min(n, s + winLen);
    const g0 = w === 0 ? targetGain[0] : targetGain[w - 1];
    const g1 = targetGain[w];
    const span = Math.max(1, e - s);
    for (let i = s; i < e; i++) {
      const t = (i - s) / span;
      let v = out[i] * (g0 + (g1 - g0) * t);
      const av = Math.abs(v);
      if (av > knee) {
        const compressed = knee + headroom * Math.tanh((av - knee) / headroom);
        v = v < 0 ? -compressed : compressed;
      }
      out[i] = v;
    }
  }

  return out;
}

function encodeWav16kMono16Bit(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const dataLen = samples.length * 2;
  const buf = new ArrayBuffer(44 + dataLen);
  const view = new DataView(buf);
  writeWavHeader(view, sampleRate, 16, dataLen);
  let offset = 44;
  for (let i = 0; i < samples.length; i++, offset += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buf;
}

function encodeWav16kMono8Bit(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const dataLen = samples.length;
  const buf = new ArrayBuffer(44 + dataLen);
  const view = new DataView(buf);
  writeWavHeader(view, sampleRate, 8, dataLen);
  const bytes = new Uint8Array(buf, 44);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    bytes[i] = Math.round((s * 0.5 + 0.5) * 255);
  }
  return buf;
}

function writeWavHeader(
  view: DataView,
  sampleRate: number,
  bitsPerSample: 8 | 16,
  dataLen: number
): void {
  const channels = 1;
  const blockAlign = channels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;
  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataLen, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, dataLen, true);
}

function writeAscii(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function stripExt(name: string): string {
  return name.replace(/\.[^.]+$/, "") || "audio";
}
