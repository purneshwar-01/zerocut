/* In-browser transcription via Whisper (transformers.js loaded from CDN at runtime).
   Runs on the user's device: free, private, no API keys. */

import type { CaptionCue, TranscriptSegment } from "./types";
import { uid } from "./types";

const CDN = "https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2";
let pipePromise: Promise<unknown> | null = null;
let activeModel = "";

export type WhisperModel = "tiny.en" | "base.en" | "tiny";

export const MODEL_INFO: Record<WhisperModel, { label: string; size: string; lang: string }> = {
  "tiny.en": { label: "Fast (English)", size: "~45 MB", lang: "English only" },
  "base.en": { label: "Better (English)", size: "~85 MB", lang: "English only" },
  tiny: { label: "Multilingual", size: "~45 MB", lang: "99 languages" },
};

interface WhisperChunk {
  timestamp: [number, number | null];
  text: string;
}

interface WhisperOutput {
  text: string;
  chunks?: WhisperChunk[];
}

/** Lazily import transformers.js from CDN (bypasses the bundler). */
async function getPipeline(model: WhisperModel): Promise<(
  audio: Float32Array,
  opts: Record<string, unknown>
) => Promise<WhisperOutput>> {
  const dynImport = new Function("u", "return import(u)") as (u: string) => Promise<unknown>;
  const mod = (await dynImport(`${CDN}/dist/transformers.min.js`)) as {
    pipeline: (task: string, modelId: string, opts?: Record<string, unknown>) => Promise<unknown>;
    env: { allowLocalModels: boolean };
  };
  mod.env.allowLocalModels = false;
  const modelId = model === "base.en" ? "Xenova/whisper-base.en" : model === "tiny" ? "Xenova/whisper-tiny" : "Xenova/whisper-tiny.en";
  if (!pipePromise || activeModel !== modelId) {
    activeModel = modelId;
    pipePromise = mod.pipeline("automatic-speech-recognition", modelId, { quantized: true });
  }
  return (await pipePromise) as (
    audio: Float32Array,
    opts: Record<string, unknown>
  ) => Promise<WhisperOutput>;
}

/** Resample any AudioBuffer to 16 kHz mono Float32 (Whisper requirement). */
export function toWhisperAudio(buffer: AudioBuffer, onProgress?: (pct: number) => void): Float32Array {
  const target = 16000;
  const n = Math.ceil(buffer.duration * target);
  const out = new Float32Array(n);
  const chans = buffer.numberOfChannels;
  const ratio = buffer.sampleRate / target;
  const data: Float32Array[] = [];
  for (let c = 0; c < chans; c++) data.push(buffer.getChannelData(c));
  for (let i = 0; i < n; i++) {
    const src = Math.floor(i * ratio);
    let sum = 0;
    for (let c = 0; c < chans; c++) sum += data[c][src] || 0;
    out[i] = sum / chans;
    if (onProgress && i % 48000 === 0) onProgress(Math.round((i / n) * 100));
  }
  return out;
}

export async function transcribe(
  audio16k: Float32Array,
  model: WhisperModel,
  language: string, // "auto" | "en" | "hi" ...
  onProgress?: (pct: number, stage: string) => void
): Promise<TranscriptSegment[]> {
  onProgress?.(2, "Loading model (cached after first run)…");
  const pipe = await getPipeline(model);
  onProgress?.(10, "Transcribing…");
  const out = await pipe(audio16k, {
    chunk_length_s: 30,
    stride_length_s: 5,
    return_timestamps: true,
    language: language === "auto" ? undefined : language,
    callback_function: (beams: unknown[]) => {
      // called during generation; we can't easily map to % so use a slow crawl
      void beams;
    },
  });
  const chunks = out.chunks ?? [];
  onProgress?.(98, "Done");
  return chunks
    .filter((c) => c.timestamp[1] !== null)
    .map((c) => ({
      start: c.timestamp[0] ?? 0,
      end: (c.timestamp[1] as number) ?? (c.timestamp[0] ?? 0) + 1,
      text: c.text.trim(),
      flagged: null,
    }))
    .filter((s) => s.text.length > 0);
}

/* ---------- caption cues ---------- */

const MAX_WORDS = 5;
const MAX_DUR = 2.4;

/** Turn transcript segments into short caption cues. */
export function cuesFromTranscript(transcript: TranscriptSegment[]): CaptionCue[] {
  const cues: CaptionCue[] = [];
  for (const seg of transcript) {
    const words = seg.text.trim().split(/\s+/);
    if (words.length === 0) continue;
    const dur = Math.max(0.4, seg.end - seg.start);
    const per = dur / words.length;
    let i = 0;
    while (i < words.length) {
      const group = words.slice(i, i + MAX_WORDS);
      const start = seg.start + i * per;
      const end = Math.min(seg.end, start + group.length * per);
      cues.push({
        id: uid(),
        start,
        end: Math.max(end, start + 0.3),
        text: group.join(" "),
      });
      i += MAX_WORDS;
    }
  }
  return cues;
}

/** Import cues from an SRT file's text content. */
export function parseSrt(content: string): CaptionCue[] {
  const cues: CaptionCue[] = [];
  const blocks = content.replace(/\r/g, "").split(/\n\n+/);
  const tc = /(\d{2}):(\d{2}):(\d{2})[,\.](\d{3})/;
  for (const block of blocks) {
    const lines = block.split("\n").filter(Boolean);
    if (lines.length < 2) continue;
    const m = lines[0].match(tc) ? lines[0] : lines[1];
    const idx = lines[0].match(tc) ? 1 : 2;
    const times = m.match(new RegExp(tc.source, "g"));
    if (!times || times.length < 2) continue;
    const parse = (s: string): number => {
      const g = s.match(tc)!;
      return +g[1] * 3600 + +g[2] * 60 + +g[3] + +g[4] / 1000;
    };
    cues.push({ id: uid(), start: parse(times[0]), end: parse(times[1]), text: lines.slice(idx).join(" ") });
  }
  return cues;
}

const srtTime = (s: number): string => {
  const ms = Math.floor((s % 1) * 1000);
  const sec = Math.floor(s) % 60;
  const min = Math.floor(s / 60) % 60;
  const hr = Math.floor(s / 3600);
  return `${String(hr).padStart(2, "0")}:${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
};

export function buildSrt(cues: CaptionCue[], cutsRemoved: { start: number; end: number }[]): string {
  // Shift cue times by removed cut time so the SRT matches the exported video.
  const shifted = cues.map((c) => {
    let s = c.start;
    let e = c.end;
    for (const cut of cutsRemoved) {
      if (cut.end <= s) { s -= cut.end - cut.start; e -= cut.end - cut.start; }
      else if (cut.start < e) { // partial overlap: clamp
        s = Math.max(cut.start, s - Math.max(0, cut.end - s));
        e = Math.max(s, Math.min(cut.start, e));
      }
    }
    return { ...c, start: Math.max(0, s), end: Math.max(0.2, e) };
  });
  return shifted
    .filter((c) => c.end > c.start && c.text.trim())
    .sort((a, b) => a.start - b.start)
    .map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`)
    .join("\n");
}

export function buildVtt(cues: CaptionCue[]): string {
  const srtTimeVtt = (s: number): string => srtTime(s).replace(",", ".");
  return (
    "WEBVTT\n\n" +
    cues
      .filter((c) => c.text.trim())
      .sort((a, b) => a.start - b.start)
      .map((c, i) => `${i + 1}\n${srtTimeVtt(c.start)} --> ${srtTimeVtt(c.end)}\n${c.text}\n`)
      .join("\n")
  );
}
