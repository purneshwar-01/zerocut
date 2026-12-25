/* ZeroCut shared types */

export type CutKind = "silence" | "filler" | "retake" | "manual" | "highlight";

export interface Cut {
  id: string;
  start: number; // seconds
  end: number; // seconds
  kind: CutKind;
  label?: string;
  disabled?: boolean; // user can toggle a cut off without deleting it
}

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
  flagged?: "filler" | "retake" | null;
  matchedWith?: number; // index of the similar (kept) segment for retakes
}

export interface CaptionCue {
  id: string;
  start: number;
  end: number;
  text: string;
}

export type CaptionStyleName = "clean" | "karaoke" | "pop" | "minimal";
export type CaptionPos = "bottom" | "center" | "top";

export interface Settings {
  // silence detection
  sensitivity: number; // 1..10 (higher = more aggressive cutting)
  minSilenceMs: number;
  paddingMs: number;
  // transcript features
  fillerWords: string[];
  retakeSimilarity: number; // 0..1
  // captions
  captionStyle: CaptionStyleName;
  captionPos: CaptionPos;
  captionSize: number; // % of video height
  // export
  ratio: "original" | "9:16" | "1:1" | "16:9";
  crf: number;
  fastMode: boolean;
  burnCaptions: boolean;
  highlightSeconds: number;
}

export const DEFAULT_SETTINGS: Settings = {
  sensitivity: 6,
  minSilenceMs: 600,
  paddingMs: 120,
  fillerWords: ["um", "uh", "erm", "hmm", "mmm", "umm", "uhh", "you know", "like"],
  retakeSimilarity: 0.72,
  captionStyle: "clean",
  captionPos: "bottom",
  captionSize: 7,
  ratio: "original",
  crf: 23,
  fastMode: false,
  burnCaptions: false,
  highlightSeconds: 30,
};

export interface AudioAnalysis {
  duration: number;
  rms: Float32Array; // one value per window
  windowMs: number;
  peaks: Float32Array; // downsampled min/max pair buckets for waveform
  sampleRate: number;
}

export interface ProjectMeta {
  id: string;
  name: string;
  fileName: string;
  fileSize: number;
  duration: number;
  createdAt: number;
  updatedAt: number;
  cuts: Cut[];
  transcript: TranscriptSegment[];
  captions: CaptionCue[];
  settings: Settings;
  hasVideo: boolean; // video blob stored (small files)
  analyzeDone: boolean;
  transcribeDone: boolean;
}

export interface KeepSegment {
  start: number;
  end: number;
}

export const fmtTime = (s: number, showMs = false): string => {
  if (!isFinite(s) || s < 0) s = 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  const ms = Math.floor((s % 1) * 1000);
  const base = h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`
    : `${m}:${String(sec).padStart(2, "0")}`;
  return showMs ? `${base}.${String(ms).padStart(3, "0")}` : base;
};

export const fmtBytes = (b: number): string => {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
};

export const uid = (): string =>
  Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
