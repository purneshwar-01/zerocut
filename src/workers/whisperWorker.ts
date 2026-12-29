/* On-Device Browser AI Speech-to-Text Web Worker (ZeroCut V3.0A).
   Runs @huggingface/transformers v3+ completely inside the browser:
   - Default model: onnx-community/whisper-tiny (~40MB quantized, cached in Cache API)
   - HD option: onnx-community/whisper-base (~75MB quantized)
   - Auto-detects WebGPU (navigator.gpu) and seamlessly falls back to WASM CPU (q8)
   - Zero backend, zero API keys, zero uploads. */

import { env, pipeline } from "@huggingface/transformers";

// Allow loading quantized ONNX models exclusively from Hugging Face CDN + browser Cache API.
// Do NOT override env.backends.onnx.wasm.wasmPaths with a string — @huggingface/transformers v4
// automatically sets the exact matching { mjs, wasm } object for its bundled onnxruntime-web
// version (1.31.1) and caches both inside the browser Cache API!
env.allowLocalModels = false;
env.useBrowserCache = true;
if (env.backends?.onnx?.wasm && !self.crossOriginIsolated) {
  env.backends.onnx.wasm.numThreads = 1;
}

// Track last failing fetch URL + raw error AND force referrerPolicy: "no-referrer"
// (Hugging Face CloudFront returns 404 without ACAO when a workers.dev Referer is sent!).
// MUST hook env.fetch because transformers.web.js binds DEFAULT_FETCH before module body runs.
let lastFetchDiagnostic = "";
const _origFetch = self.fetch.bind(self);
const diagnosticFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const urlStr = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  let hostPath = urlStr;
  try {
    const u = new URL(urlStr, self.location.href);
    hostPath = `${u.hostname}${u.pathname}`;
  } catch {
    /* keep raw */
  }
  const mergedInit: RequestInit = {
    ...init,
    referrerPolicy: "no-referrer",
  };
  try {
    const res = await _origFetch(input, mergedInit);
    if (!res.ok && res.status !== 206) {
      lastFetchDiagnostic = `HTTP ${res.status} on ${hostPath}`;
    }
    return res;
  } catch (err) {
    const name = err instanceof Error ? err.name : "Error";
    const msg = err instanceof Error ? err.message : String(err);
    lastFetchDiagnostic = `${name}: ${msg} fetching ${hostPath}`;
    throw err;
  }
};
self.fetch = diagnosticFetch;
(env as unknown as { fetch: typeof diagnosticFetch }).fetch = diagnosticFetch;

export type LocalWhisperModelId =
  | "onnx-community/whisper-tiny"
  | "onnx-community/whisper-base";

type TranscribeInput = {
  type: "transcribe";
  requestId: string;
  modelId: LocalWhisperModelId;
  audio: Float32Array;
  language?: string; // "en", "hi", or undefined for auto/hinglish
  durationSec: number;
};

type LoadedPipeline = {
  modelId: LocalWhisperModelId;
  backend: "webgpu" | "wasm";
  transcriber: (
    audio: Float32Array,
    options?: Record<string, unknown>
  ) => Promise<{
    text?: string;
    chunks?: Array<{ text?: string; timestamp?: [number | null, number | null] }>;
  }>;
};

let active: LoadedPipeline | null = null;

async function detectWebGpuAvailable(): Promise<boolean> {
  try {
    const gpu = (self.navigator as unknown as { gpu?: { requestAdapter?: () => Promise<unknown> } })?.gpu;
    if (!gpu || typeof gpu.requestAdapter !== "function") return false;
    const adapter = await gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

function formatErrorMessage(err: unknown): string {
  const name = err instanceof Error ? err.name : "Error";
  const raw = err instanceof Error ? err.message : String(err ?? "On-device transcription failed.");
  const rawTag = `raw: ${name}: ${raw}`;
  const fetchTag = lastFetchDiagnostic ? ` | ${lastFetchDiagnostic}` : "";
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return `You appear to be offline. Connect once to download the Whisper model (~40 MB). [${rawTag}${fetchTag}]`;
  }
  return `${raw} [${rawTag}${fetchTag}]`;
}

async function loadPipelineWithCacheFallback(
  modelId: LocalWhisperModelId,
  options: Record<string, unknown>
): Promise<LoadedPipeline["transcriber"]> {
  try {
    return (await pipeline("automatic-speech-recognition", modelId, options)) as unknown as LoadedPipeline["transcriber"];
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // If Cache API throws in credentialless/restricted browser context, retry without Cache API
    if (env.useBrowserCache && /cache|quota|storage|security|access/i.test(msg)) {
      env.useBrowserCache = false;
      return (await pipeline("automatic-speech-recognition", modelId, options)) as unknown as LoadedPipeline["transcriber"];
    }
    throw err;
  }
}

async function withRetry<T>(fn: () => Promise<T>, attempts = 2, delayMs = 900): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (i < attempts - 1) {
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }
  throw lastErr;
}

async function getTranscriber(
  modelId: LocalWhisperModelId,
  requestId: string
): Promise<LoadedPipeline> {
  if (active && active.modelId === modelId) {
    self.postMessage({
      type: "status",
      requestId,
      stage: `Loaded ${modelId.replace("onnx-community/", "")} from browser cache (${active.backend.toUpperCase()})`,
      fromCache: true,
      backend: active.backend,
    });
    return active;
  }

  let sawDownload = false;
  let lastReportMs = 0;
  const progress_callback = (ev: {
    status?: string;
    progress?: number;
    file?: string;
    loaded?: number;
    total?: number;
  }) => {
    if (ev.status === "progress" && typeof ev.progress === "number") {
      sawDownload = true;
      const now = Date.now();
      const pct = Math.max(0, Math.min(100, Math.round(ev.progress)));
      if (pct < 100 && now - lastReportMs < 220) return;
      lastReportMs = now;
      const fileShort = (ev.file ?? "").split("/").pop() ?? "";
      const loadedMB = typeof ev.loaded === "number" ? ev.loaded / (1024 * 1024) : undefined;
      const totalMB = typeof ev.total === "number" && ev.total > 0 ? ev.total / (1024 * 1024) : undefined;
      self.postMessage({
        type: "download_progress",
        requestId,
        pct,
        file: fileShort,
        loadedMB: loadedMB !== undefined ? Math.round(loadedMB * 10) / 10 : undefined,
        totalMB: totalMB !== undefined ? Math.round(totalMB * 10) / 10 : undefined,
      });
    } else if (ev.status === "ready") {
      self.postMessage({
        type: "status",
        requestId,
        stage: sawDownload
          ? `Model cached locally (${modelId.replace("onnx-community/", "")})`
          : `Loaded from browser cache (${modelId.replace("onnx-community/", "")})`,
        fromCache: !sawDownload,
      });
    }
  };

  const canWebGpu = await detectWebGpuAvailable();
  if (canWebGpu) {
    try {
      self.postMessage({
        type: "status",
        requestId,
        stage: `Initializing ${modelId.replace("onnx-community/", "")} on WebGPU…`,
        backend: "webgpu",
      });
      const transcriber = await withRetry(
        () =>
          loadPipelineWithCacheFallback(modelId, {
            device: "webgpu",
            dtype: { encoder_model: "fp32", decoder_model_merged: "q4" },
            progress_callback,
          }),
        2,
        800
      );
      active = { modelId, backend: "webgpu", transcriber };
      return active;
    } catch {
      self.postMessage({
        type: "status",
        requestId,
        stage: "WebGPU unavailable — falling back to WASM CPU (q8)…",
        backend: "wasm",
      });
    }
  } else {
    self.postMessage({
      type: "status",
      requestId,
      stage: `Loading ${modelId.replace("onnx-community/", "")} on WASM CPU (q8)…`,
      backend: "wasm",
    });
  }

  const transcriber = await withRetry(
    () =>
      loadPipelineWithCacheFallback(modelId, {
        device: "wasm",
        dtype: "q8",
        progress_callback,
      }),
    2,
    900
  );
  active = { modelId, backend: "wasm", transcriber };
  return active;
}

function interpolateWords(
  chunks: Array<{ text?: string; timestamp?: [number | null, number | null] }>,
  fallbackText: string,
  durationSec: number
): Array<{ word: string; start: number; end: number }> {
  const out: Array<{ word: string; start: number; end: number }> = [];

  for (const ch of chunks) {
    const raw = (ch.text ?? "").trim();
    if (!raw) continue;
    const tokens = raw.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;
    const s = typeof ch.timestamp?.[0] === "number" && isFinite(ch.timestamp[0]) ? Math.max(0, ch.timestamp[0]) : out[out.length - 1]?.end ?? 0;
    const eRaw = typeof ch.timestamp?.[1] === "number" && isFinite(ch.timestamp[1]) ? ch.timestamp[1] : Math.min(durationSec, s + Math.max(0.25, tokens.length * 0.28));
    const e = Math.max(s + 0.08 * tokens.length, eRaw);
    const step = (e - s) / tokens.length;
    for (let i = 0; i < tokens.length; i++) {
      out.push({
        word: tokens[i],
        start: Math.round((s + i * step) * 1000) / 1000,
        end: Math.round((s + (i + 1) * step) * 1000) / 1000,
      });
    }
  }

  if (out.length === 0 && fallbackText.trim()) {
    const tokens = fallbackText.trim().split(/\s+/).filter(Boolean);
    const step = Math.max(0.12, durationSec / Math.max(1, tokens.length));
    for (let i = 0; i < tokens.length; i++) {
      out.push({
        word: tokens[i],
        start: Math.round(i * step * 1000) / 1000,
        end: Math.round(Math.min(durationSec, (i + 1) * step) * 1000) / 1000,
      });
    }
  }

  return out;
}

self.addEventListener("message", async (event: MessageEvent<TranscribeInput>) => {
  const msg = event.data;
  if (!msg || msg.type !== "transcribe") return;

  try {
    lastFetchDiagnostic = "";
    const loaded = await getTranscriber(msg.modelId, msg.requestId);
    self.postMessage({
      type: "status",
      requestId: msg.requestId,
      stage: `Transcribing locally on ${loaded.backend.toUpperCase()}…`,
      backend: loaded.backend,
    });

    const opts: Record<string, unknown> = {
      chunk_length_s: 30,
      stride_length_s: 5,
      return_timestamps: "word",
      task: "transcribe",
    };
    if (msg.language === "en" || msg.language === "hi") {
      opts.language = msg.language;
    }

    let result: {
      text?: string;
      chunks?: Array<{ text?: string; timestamp?: [number | null, number | null] }>;
    };
    try {
      result = await loaded.transcriber(msg.audio, opts);
    } catch {
      // Fallback to chunk timestamps if a model build rejects word-level cross-attention
      result = await loaded.transcriber(msg.audio, {
        ...opts,
        return_timestamps: true,
      });
    }

    const fullText = (result.text ?? "").trim();
    const words = interpolateWords(result.chunks ?? [], fullText, msg.durationSec);

    self.postMessage({
      type: "done",
      requestId: msg.requestId,
      text: fullText || words.map((w) => w.word).join(" "),
      words,
      backend: loaded.backend,
      modelId: msg.modelId,
    });
  } catch (err) {
    self.postMessage({
      type: "error",
      requestId: msg.requestId,
      message: formatErrorMessage(err),
    });
  }
});
