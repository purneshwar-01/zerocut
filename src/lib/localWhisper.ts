/* Client Wrapper for On-Device Browser AI Speech-to-Text (ZeroCut V3.0A).
   Extracts 16kHz mono Float32Array PCM directly in browser via AudioContext
   and dispatches to src/workers/whisperWorker.ts (zero UI freeze, zero backend). */

import type { AIWordTimestamp, CaptionLanguage } from "./types";
import { extractFastAudio16kMono, type FastAudioResult } from "./fastAudioExtract";
import type { LocalWhisperModelId } from "../workers/whisperWorker";

export type { FastAudioResult, LocalWhisperModelId };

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

/** Extract 16 kHz mono Float32Array PCM using streaming MP4 WebCodecs demux (with fast JS fallback). */
export async function extractPcm16kMono(file: File): Promise<FastAudioResult> {
  return extractFastAudio16kMono(file);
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
