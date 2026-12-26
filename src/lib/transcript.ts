/* In-browser transcription via Whisper (transformers.js loaded from CDN at runtime).
   Runs on the user's device: free, private, no API keys. */

import type { AIWordTimestamp, CaptionCue, TranscriptSegment } from "./types";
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

/**
 * Build continuous 2-4 word caption cues across ALL non-cut words in transcript.words
 * so every spoken second has synced kinetic captions with zero gaps.
 */
export function cuesFromWords(
  words: AIWordTimestamp[],
  cuts: { start: number; end: number; disabled?: boolean }[] = [],
  maxWords = 3
): CaptionCue[] {
  if (!words.length) return [];
  const activeCuts = cuts.filter((c) => !c.disabled && c.end > c.start);
  const kept = words.filter((w) => {
    const text = w.word.trim();
    if (!text) return false;
    const mid = (w.start + Math.max(w.start, w.end)) / 2;
    return !activeCuts.some((c) => mid >= c.start && mid <= c.end);
  });
  const source = kept.length > 0 ? kept : words.filter((w) => w.word.trim().length > 0);
  if (!source.length) return [];

  const target = Math.max(2, Math.min(4, maxWords));
  const cues: CaptionCue[] = [];
  let chunk: AIWordTimestamp[] = [];

  const flush = () => {
    if (!chunk.length) return;
    const start = Math.max(0, chunk[0].start);
    const lastEnd = Math.max(start, chunk[chunk.length - 1].end);
    cues.push({
      id: uid(),
      start,
      end: Math.max(lastEnd, start + 0.18),
      text: chunk.map((w) => w.word.trim()).join(" "),
      words: chunk.map((w) => ({
        word: w.word.trim(),
        start: Math.max(0, w.start),
        end: Math.max(Math.max(0, w.start), w.end),
      })),
    });
    chunk = [];
  };

  for (let i = 0; i < source.length; i++) {
    const w = source[i];
    if (chunk.length > 0) {
      const prev = chunk[chunk.length - 1];
      const gap = w.start - Math.max(prev.start, prev.end);
      if (gap > 0.65 || chunk.length >= target) flush();
    }
    chunk.push(w);
    if (chunk.length >= 2 && /[.!?।]$/.test(w.word.trim())) flush();
  }
  flush();
  return cues;
}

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
  const safe = Math.max(0, s);
  const ms = Math.floor((safe % 1) * 1000);
  const sec = Math.floor(safe) % 60;
  const min = Math.floor(safe / 60) % 60;
  const hr = Math.floor(safe / 3600);
  return `${String(hr).padStart(2, "0")}:${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
};

/** Merge & sort unshifted cut intervals so projection has zero drift. */
function normalizeCutIntervals(cuts: { start: number; end: number }[]): { start: number; end: number }[] {
  const sorted = cuts
    .filter((c) => isFinite(c.start) && isFinite(c.end) && c.end > c.start)
    .map((c) => ({ start: Math.max(0, c.start), end: Math.max(0, c.end) }))
    .sort((a, b) => a.start - b.start);
  const merged: { start: number; end: number }[] = [];
  for (const c of sorted) {
    const last = merged[merged.length - 1];
    if (last && c.start <= last.end + 0.001) {
      if (c.end > last.end) last.end = c.end;
    } else {
      merged.push(c);
    }
  }
  return merged;
}

/** Map an original timeline timestamp onto the exported (cut-removed) timeline. */
function projectTimestamp(t: number, mergedCuts: { start: number; end: number }[]): number {
  let removed = 0;
  for (const cut of mergedCuts) {
    if (cut.end <= t) {
      removed += cut.end - cut.start;
    } else if (cut.start < t) {
      removed += t - cut.start;
      break;
    } else {
      break;
    }
  }
  return Math.max(0, t - removed);
}

/** Shift caption cues accurately against original unshifted cut intervals (zero progressive drift). */
export function shiftCuesForCuts(
  cues: CaptionCue[],
  cutsRemoved: { start: number; end: number }[]
): CaptionCue[] {
  const merged = normalizeCutIntervals(cutsRemoved);
  const shifted: CaptionCue[] = [];
  for (const c of cues) {
    if (!c.text.trim()) continue;
    const start = merged.length ? projectTimestamp(c.start, merged) : Math.max(0, c.start);
    const end = merged.length ? projectTimestamp(c.end, merged) : Math.max(0, c.end);
    // Drop cues fully deleted by cuts (or collapsing under 50ms)
    if (end - start < 0.05) continue;
    shifted.push({ ...c, start, end });
  }
  return shifted.sort((a, b) => a.start - b.start);
}

export function buildSrt(cues: CaptionCue[], cutsRemoved: { start: number; end: number }[] = []): string {
  const shifted = shiftCuesForCuts(cues, cutsRemoved);
  return shifted
    .map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`)
    .join("\n");
}

export function buildVtt(cues: CaptionCue[], cutsRemoved: { start: number; end: number }[] = []): string {
  const srtTimeVtt = (s: number): string => srtTime(s).replace(",", ".");
  const shifted = shiftCuesForCuts(cues, cutsRemoved);
  return (
    "WEBVTT\n\n" +
    shifted
      .map((c, i) => `${i + 1}\n${srtTimeVtt(c.start)} --> ${srtTimeVtt(c.end)}\n${c.text}\n`)
      .join("\n")
  );
}
