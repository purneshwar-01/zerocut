/* Client Wrapper for On-Device Browser AI Speech-to-Text (ZeroCut V3.0A).
   Extracts 16kHz mono Float32Array PCM directly in browser via AudioContext
   and dispatches to src/workers/whisperWorker.ts (zero UI freeze, zero backend). */

import type { AIWordTimestamp, CaptionLanguage } from "./types";
import { preprocessNoisySpeech } from "./audioExtract";
import type { LocalWhisperModelId } from "../workers/whisperWorker";

export type { LocalWhisperModelId };

export const LOCAL_WHISPER_MODELS: Array<{
  id: LocalWhisperModelId;
  label: string;
  sizeNote: string;
}> = [
  { id: "onnx-community/whisper-tiny", label: "Fast (Tiny)", sizeNote: "~40 MB · cached once" },
  { id: "onnx-community/whisper-base", label: "HD (Base)", sizeNote: "~75 MB · sharper accuracy" },
];

export interface LocalWhisperProgress {
  stage: string;
  downloadPct?: number;
  file?: string;
  loadedMB?: number;
  totalMB?: number;
  backend?: "webgpu" | "wasm";
  fromCache?: boolean;
}

export interface LocalWhisperResult {
  text: string;
  words: AIWordTimestamp[];
  durationSec: number;
  backend: "webgpu" | "wasm";
  modelId: LocalWhisperModelId;
}

let workerRef: Worker | null = null;

function getWorker(): Worker {
  if (!workerRef) {
    workerRef = new Worker(new URL("../workers/whisperWorker.ts", import.meta.url), {
      type: "module",
    });
  }
  return workerRef;
}

/** Extract 16 kHz mono Float32Array PCM directly inside the browser (never uploaded). */
export async function extractPcm16kMono(file: File): Promise<{ pcm: Float32Array; durationSec: number }> {
  const AC: typeof AudioContext =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AC();
  let decoded: AudioBuffer;
  try {
    const raw = await file.arrayBuffer();
    decoded = await ctx.decodeAudioData(raw);
  } finally {
    void ctx.close();
  }

  const targetSr = 16000;
  const targetLen = Math.max(1, Math.ceil(decoded.duration * targetSr));
  let mono: Float32Array;

  if (typeof OfflineAudioContext !== "undefined") {
    const offline = new OfflineAudioContext(1, targetLen, targetSr);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    mono = rendered.getChannelData(0);
  } else {
    mono = new Float32Array(targetLen);
    const chans = decoded.numberOfChannels;
    const ratio = decoded.sampleRate / targetSr;
    const buffers: Float32Array[] = [];
    for (let c = 0; c < chans; c++) buffers.push(decoded.getChannelData(c));
    for (let i = 0; i < targetLen; i++) {
      const idx = Math.min(decoded.length - 1, Math.floor(i * ratio));
      let sum = 0;
      for (let c = 0; c < chans; c++) sum += buffers[c][idx];
      mono[i] = sum / chans;
    }
  }

  // Reuse noisy-audio high-pass + soft-AGC so quiet off-mic voices transcribe accurately
  const cleaned = preprocessNoisySpeech(mono, targetSr);
  return { pcm: cleaned, durationSec: decoded.duration };
}

/** Transcribe a local video/audio file completely on-device inside the Web Worker. */
export async function transcribeLocally(
  file: File,
  options: {
    modelId?: LocalWhisperModelId;
    captionLanguage?: CaptionLanguage;
    predecodedPcm?: Float32Array;
    durationSec?: number;
    onProgress?: (p: LocalWhisperProgress) => void;
  } = {}
): Promise<LocalWhisperResult> {
  const modelId: LocalWhisperModelId = options.modelId ?? "onnx-community/whisper-tiny";

  let pcm: Float32Array;
  let durationSec: number;
  if (options.predecodedPcm && options.durationSec && options.durationSec > 0) {
    pcm = options.predecodedPcm;
    durationSec = options.durationSec;
  } else {
    options.onProgress?.({ stage: "Extracting 16 kHz local audio…" });
    const decoded = await extractPcm16kMono(file);
    pcm = decoded.pcm;
    durationSec = decoded.durationSec;
  }
  // Clone into a transferable ArrayBuffer so zero RAM is duplicated and caller retains its buffer
  const transferBuf = new Float32Array(pcm);

  const worker = getWorker();
  const requestId = `lw-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const lang =
    options.captionLanguage === "en"
      ? "en"
      : options.captionLanguage === "hi"
        ? "hi"
        : undefined;

  return new Promise<LocalWhisperResult>((resolve, reject) => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: string;
        requestId?: string;
        pct?: number;
        file?: string;
        loadedMB?: number;
        totalMB?: number;
        stage?: string;
        backend?: "webgpu" | "wasm";
        fromCache?: boolean;
        text?: string;
        words?: AIWordTimestamp[];
        message?: string;
      };
      if (!data || data.requestId !== requestId) return;

      if (data.type === "download_progress") {
        const sizeLabel =
          data.loadedMB !== undefined && data.totalMB !== undefined
            ? ` · ${data.loadedMB.toFixed(1)} / ${data.totalMB.toFixed(1)} MB`
            : "";
        const filePart = data.file ? ` ${data.file}` : "";
        options.onProgress?.({
          stage: `Downloading${filePart} (${data.pct ?? 0}%${sizeLabel})`,
          downloadPct: data.pct ?? 0,
          file: data.file,
          loadedMB: data.loadedMB,
          totalMB: data.totalMB,
        });
      } else if (data.type === "status") {
        options.onProgress?.({
          stage: data.stage ?? "Running on-device AI…",
          backend: data.backend,
          fromCache: data.fromCache,
        });
      } else if (data.type === "done") {
        worker.removeEventListener("message", onMessage);
        worker.removeEventListener("error", onError);
        resolve({
          text: data.text ?? "",
          words: Array.isArray(data.words) ? data.words : [],
          durationSec,
          backend: data.backend ?? "wasm",
          modelId,
        });
      } else if (data.type === "error") {
        worker.removeEventListener("message", onMessage);
        worker.removeEventListener("error", onError);
        reject(new Error(data.message || "On-device Whisper failed."));
      }
    };

    const onError = (err: ErrorEvent) => {
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
      reject(new Error(err.message || "Whisper Web Worker crashed."));
    };

    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", onError);

    worker.postMessage(
      {
        type: "transcribe",
        requestId,
        modelId,
        audio: transferBuf,
        language: lang,
        durationSec,
      },
      [transferBuf.buffer]
    );
  });
}

export function terminateLocalWhisper(): void {
  if (workerRef) {
    workerRef.terminate();
    workerRef = null;
  }
}
