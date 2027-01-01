/* Client helper for ZeroCut Worker POST /api/ai/analyze.
   Sends ONLY extracted 16 kHz mono audio (<= 15 MB) — never the video file.
   No provider keys are bundled in frontend code. */

import type {
  AIBlueprint,
  AIWordTimestamp,
  BrollStockItem,
  CaptionLanguage,
  DirectorVibe,
  PacingIntensity,
  TranscriptSegment,
  VideoArchetype,
  VideoAspect,
} from "./types";
import type { AudioChunk, ExtractedAudio } from "./audioExtract";
import type { VideoTelemetryResult } from "./videoTelemetry";
import { hasActiveByok, readByokKeys } from "./byok";
import { getSupabase } from "./supabase";

export type AIRequestTelemetry = Omit<
  VideoTelemetryResult,
  "thumbnailDataUrl" | "contactSheetBase64"
>;

export interface PrecomputedTranscript {
  text: string;
  language?: string;
  words: AIWordTimestamp[];
}

export interface AIAnalyzeOptions {
  captionLanguage?: CaptionLanguage;
  vibe?: DirectorVibe;
  pacingIntensity?: PacingIntensity;
  archetypeHint?: "auto" | VideoArchetype;
  videoAspect?: VideoAspect;
  durationSec?: number;
  precomputedTranscript?: PrecomputedTranscript;
  telemetry?: AIRequestTelemetry;
  contactSheetBase64?: string;
}

export interface AIAnalyzeResponse {
  ok: true;
  provider: string;
  debug?: {
    agent2b?: {
      provider?: string;
      httpStatus?: number | string | null;
      rawLength?: number;
      parseError?: string | null;
      rawCount?: number;
      keptCount?: number;
      rejectedReasons?: string[];
    };
  };
  agentTelemetry?: {
    choreographerProvider: string;
    brollProvider: string;
    elapsedMs: number;
    totalMs?: number;
    payloadBytes?: number;
    authMs?: number;
    creditMs?: number;
    hinglishMs?: number;
    agent2Ms?: number;
    agent3Ms?: number;
    deadlineHit?: boolean;
    fallback?: boolean;
    providerAttempts?: Array<{ provider: string; model: string; status: number | string; ms: number }>;
  };
  byok: boolean;
  creditsRemaining: number | null;
  audioSec: number;
  language?: string;
  captionLanguage?: CaptionLanguage;
  vibe?: DirectorVibe;
  transcript: {
    text: string;
    segments: TranscriptSegment[];
    words: AIWordTimestamp[];
  };
  blueprint: AIBlueprint;
}

export class AIAnalyzeError extends Error {
  readonly code:
    | "not_configured"
    | "unauthorized"
    | "insufficient_credits"
    | "too_large"
    | "rate_limited"
    | "ai_unavailable"
    | "network_error";
  readonly status: number;
  readonly refunded?: boolean;

  constructor(
    code: AIAnalyzeError["code"],
    message: string,
    status: number,
    refunded?: boolean
  ) {
    super(message);
    this.name = "AIAnalyzeError";
    this.code = code;
    this.status = status;
    this.refunded = refunded;
  }
}

const CHUNK_TIMEOUT_MS = 25_000;
const ANALYZE_TIMEOUT_MS = 60_000;
const BROLL_TIMEOUT_MS = 8_000;

export interface AuthSessionDeps {
  getSession: () => Promise<{ access_token?: string | null; expires_at?: number | null } | null>;
  refreshSession: () => Promise<string | null>;
  nowSec?: () => number;
  fetchImpl?: typeof fetch;
}

const AUTH_SESSION_TIMEOUT_MS = 4_000;
const MAX_CLIENT_METADATA_BYTES = 120_000;

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<T>((resolve) => {
      timer = setTimeout(() => resolve(fallback), ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function defaultAuthDeps(): AuthSessionDeps {
  return {
    getSession: async () => {
      const sb = getSupabase();
      if (!sb) return null;
      return withTimeout(
        sb.auth.getSession().then(({ data }) => data.session ?? null),
        AUTH_SESSION_TIMEOUT_MS,
        null
      );
    },
    refreshSession: async () => {
      const sb = getSupabase();
      if (!sb) return null;
      return withTimeout(
        sb.auth.refreshSession().then(({ data, error }) =>
          error || !data.session?.access_token ? null : data.session.access_token
        ),
        AUTH_SESSION_TIMEOUT_MS,
        null
      );
    },
  };
}

function compactTranscriptForUpload(tx: PrecomputedTranscript, maxBytes = 110_000): string {
  const full = JSON.stringify(tx);
  if (full.length <= maxBytes) return full;
  // Compact word timings to 2 decimals & omit redundant full text string
  const compactWords = tx.words.map((w) => ({
    word: w.word,
    start: Math.round(w.start * 100) / 100,
    end: Math.round(w.end * 100) / 100,
    ...(typeof w.speaker === "number" ? { speaker: w.speaker } : {}),
  }));
  const trimmed = JSON.stringify({
    text: "",
    language: tx.language,
    words: compactWords,
  });
  if (trimmed.length <= maxBytes) return trimmed;
  // Last-resort stride cap for extremely long recordings (>1h) so upload stays < 120 KB
  const ratio = Math.ceil(trimmed.length / maxBytes);
  return JSON.stringify({
    text: "",
    language: tx.language,
    words: compactWords.filter((_, idx) => idx % ratio === 0),
  });
}

/** Proactively validate Supabase JWT and refresh if missing or expiring within minTtlSec. */
export async function ensureFreshAccessToken(
  minTtlSec = 120,
  deps?: AuthSessionDeps
): Promise<string | null> {
  const d = deps ?? defaultAuthDeps();
  const nowSec = d.nowSec ? d.nowSec() : Math.floor(Date.now() / 1000);
  try {
    const session = await d.getSession();
    const token = session?.access_token ?? null;
    const expiresAt = typeof session?.expires_at === "number" ? session.expires_at : null;
    if (!token || (expiresAt !== null && expiresAt - nowSec <= minTtlSec)) {
      return await d.refreshSession();
    }
    return token;
  } catch {
    try {
      return await d.refreshSession();
    } catch {
      return null;
    }
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  fetchImpl: typeof fetch = fetch
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Execute an authenticated request; on HTTP 401, call refreshSession() ONCE and
 * retry with the refreshed Bearer token before surfacing the 401 response.
 */
export async function fetchWithAuthRetry(
  url: string,
  buildInit: (token: string) => RequestInit,
  timeoutMs: number,
  initialToken: string,
  deps?: AuthSessionDeps
): Promise<{ res: Response; token: string }> {
  const d = deps ?? defaultAuthDeps();
  const fetchFn = d.fetchImpl ?? fetch;
  let token = initialToken;
  let res = await fetchWithTimeout(url, buildInit(token), timeoutMs, fetchFn);
  if (res.status !== 401) {
    return { res, token };
  }
  const refreshed = await d.refreshSession().catch(() => null);
  if (!refreshed) {
    return { res, token };
  }
  token = refreshed;
  res = await fetchWithTimeout(url, buildInit(token), timeoutMs, fetchFn);
  return { res, token };
}

export async function transcribeAudioChunk(
  chunk: AudioChunk,
  accessToken: string,
  options?: { captionLanguage?: CaptionLanguage; language?: string; archetypeHint?: "auto" | VideoArchetype }
): Promise<{ text: string; language?: string; words: AIWordTimestamp[]; sttProvider: string }> {
  const base = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, "");
  if (!base) {
    throw new AIAnalyzeError("not_configured", "AI API URL is not configured yet.", 0);
  }

  const byok = readByokKeys();
  const extraHeaders: Record<string, string> = {};
  if (hasActiveByok(byok)) {
    extraHeaders["X-User-Groq-Key"] = byok.groqKey;
  }

  const buildForm = () => {
    const form = new FormData();
    form.append("audio", chunk.blob, chunk.fileName);
    form.append("offsetSeconds", String(chunk.offsetSeconds));
    if (options?.captionLanguage) {
      form.append("captionLanguage", options.captionLanguage);
    }
    if (options?.language && options.language !== "auto") {
      form.append("language", options.language);
    }
    if (options?.archetypeHint) {
      form.append("archetypeHint", options.archetypeHint);
    }
    return form;
  };

  let activeToken = accessToken;
  let lastErr: AIAnalyzeError | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    let res: Response;
    try {
      const outcome = await fetchWithAuthRetry(
        `${base}/api/transcribe-chunk`,
        (tok) => ({
          method: "POST",
          headers: { Authorization: `Bearer ${tok}`, ...extraHeaders },
          body: buildForm(),
        }),
        CHUNK_TIMEOUT_MS,
        activeToken
      );
      res = outcome.res;
      activeToken = outcome.token;
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === "AbortError";
      lastErr = new AIAnalyzeError(
        "network_error",
        isTimeout
          ? `Chunk ${chunk.index + 1} timed out after 25s.`
          : "Could not reach chunk transcription service.",
        isTimeout ? 504 : 0
      );
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 450));
        continue;
      }
      throw lastErr;
    }

    let payload: {
      ok?: boolean;
      text?: string;
      language?: string;
      words?: AIWordTimestamp[];
      sttProvider?: string;
      message?: string;
    } = {};
    try {
      payload = (await res.json()) as typeof payload;
    } catch {
      /* non-JSON body */
    }

    if (res.status === 401) {
      throw new AIAnalyzeError("unauthorized", "Your session expired. Please sign in again.", 401);
    }
    if (res.ok && payload.ok === true) {
      return {
        text: payload.text ?? "",
        language: payload.language,
        words: Array.isArray(payload.words) ? payload.words : [],
        sttProvider: payload.sttProvider ?? "stt",
      };
    }

    lastErr = new AIAnalyzeError(
      "ai_unavailable",
      payload.message || `Chunk transcription failed (HTTP ${res.status}).`,
      res.status
    );
    const transient = res.status >= 500 || res.status === 429;
    if (transient && attempt === 0) {
      await new Promise((r) => setTimeout(r, 450));
      continue;
    }
    throw lastErr;
  }

  throw lastErr ?? new AIAnalyzeError("ai_unavailable", "Chunk transcription failed.", 502);
}

export async function requestAIAnalyze(
  audio: ExtractedAudio | null,
  accessToken: string | null,
  language?: string,
  options?: AIAnalyzeOptions
): Promise<AIAnalyzeResponse> {
  const base = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, "");
  if (!base) {
    throw new AIAnalyzeError(
      "not_configured",
      "AI API URL is not configured yet. Falling back to local silence cutting.",
      0
    );
  }
  if (!accessToken) {
    throw new AIAnalyzeError(
      "unauthorized",
      "Sign in with Google to run AI Magic Cut.",
      401
    );
  }

  const form = new FormData();
  if (options?.precomputedTranscript && options.precomputedTranscript.words.length > 0) {
    form.append("precomputedTranscript", compactTranscriptForUpload(options.precomputedTranscript));
    const dur = options.durationSec ?? audio?.durationSec ?? options.telemetry?.duration ?? 0;
    form.append("duration_sec", String(Math.round(dur * 100) / 100));
  } else if (audio) {
    form.append("audio", audio.blob, audio.fileName);
    form.append("duration_sec", String(Math.round(audio.durationSec * 100) / 100));
  } else {
    throw new AIAnalyzeError("ai_unavailable", "Missing audio or precomputed transcript.", 400);
  }
  if (language && language !== "auto") {
    form.append("language", language);
  }
  if (options?.captionLanguage) {
    form.append("captionLanguage", options.captionLanguage);
  }
  if (options?.vibe) {
    form.append("vibe", options.vibe);
  }
  if (options?.pacingIntensity) {
    form.append("pacingIntensity", options.pacingIntensity);
  }
  if (options?.archetypeHint) {
    form.append("archetypeHint", options.archetypeHint);
  }
  if (options?.videoAspect) {
    form.append("videoAspect", options.videoAspect);
  }
  if (options?.telemetry) {
    const telJson = JSON.stringify(options.telemetry);
    if (telJson.length <= MAX_CLIENT_METADATA_BYTES) {
      form.append("telemetry", telJson);
    }
  }
  // Intentionally omit base64 contactSheet images — Agent 2 is Groq text-first (<120 KB payload)

  const extraHeaders: Record<string, string> = {};

  // Optional BYOK headers — sent strictly when explicitly enabled in Advanced Settings.
  const byok = readByokKeys();
  if (hasActiveByok(byok)) {
    extraHeaders["X-User-Groq-Key"] = byok.groqKey;
    if (byok.geminiKey) {
      extraHeaders["X-User-Gemini-Key"] = byok.geminiKey;
    }
  }

  let res: Response;
  try {
    const outcome = await fetchWithAuthRetry(
      `${base}/api/ai/analyze`,
      (tok) => ({
        method: "POST",
        headers: { Authorization: `Bearer ${tok}`, ...extraHeaders },
        body: form,
      }),
      ANALYZE_TIMEOUT_MS,
      accessToken
    );
    res = outcome.res;
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === "AbortError";
    throw new AIAnalyzeError(
      "network_error",
      isTimeout
        ? "AI Director timed out after 60s. Please retry."
        : "Could not reach the ZeroCut AI service. Falling back to local silence cutting.",
      isTimeout ? 504 : 0
    );
  }

  let payload: Record<string, unknown> = {};
  try {
    payload = (await res.json()) as Record<string, unknown>;
  } catch {
    /* non-JSON body */
  }

  if (res.status === 401) {
    throw new AIAnalyzeError("unauthorized", "Your session expired. Please sign in again.", 401);
  }
  if (
    res.status === 402 ||
    payload.code === "INSUFFICIENT_CREDITS" ||
    payload.error === "INSUFFICIENT_CREDITS" ||
    payload.error === "OUT_OF_CREDITS" ||
    payload.error === "insufficient_credits"
  ) {
    throw new AIAnalyzeError(
      "insufficient_credits",
      typeof payload.message === "string" && payload.message
        ? payload.message
        : "You have used all available credits. Upgrade to continue.",
      402
    );
  }
  if (res.status === 413) {
    throw new AIAnalyzeError(
      "too_large",
      "Extracted audio exceeds the 15 MB limit. Trim the clip or use local silence cutting.",
      413
    );
  }
  if (res.status === 429) {
    throw new AIAnalyzeError(
      "rate_limited",
      "Too many AI requests. Please wait a minute and try again.",
      429
    );
  }
  if (!res.ok || payload.ok !== true) {
    const refunded = payload.refunded === true;
    const debugReason =
      typeof payload.debugReason === "string" && payload.debugReason
        ? ` [${payload.debugReason}]`
        : "";
    const msg =
      typeof payload.message === "string"
        ? `${payload.message}${debugReason}`
        : refunded
          ? `AI providers are temporarily unavailable (credit refunded).${debugReason}`
          : `AI analysis failed.${debugReason}`;
    throw new AIAnalyzeError("ai_unavailable", msg, res.status, refunded);
  }

  const response = payload as unknown as AIAnalyzeResponse;
  const normalizedWords = response.blueprint?.normalizedWords;
  if (Array.isArray(normalizedWords) && normalizedWords.length > 0 && Array.isArray(response.transcript?.words)) {
    const updatedWords = response.transcript.words.map((w) => ({ ...w }));
    for (const entry of normalizedWords) {
      if (
        typeof entry?.index === "number" &&
        Number.isInteger(entry.index) &&
        entry.index >= 0 &&
        entry.index < updatedWords.length &&
        typeof entry.text === "string" &&
        entry.text.trim().length > 0
      ) {
        updatedWords[entry.index] = {
          ...updatedWords[entry.index],
          word: entry.text.trim(),
        };
      }
    }
    return {
      ...response,
      transcript: {
        ...response.transcript,
        words: updatedWords,
      },
    };
  }

  return response;
}

export async function searchBrollStock(
  query: string,
  orientation: "portrait" | "landscape" | "square" = "portrait",
  perPage = 6
): Promise<{ configured: boolean; items: BrollStockItem[] }> {
  const base = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, "");
  if (!base) {
    return { configured: false, items: [] };
  }
  const q = query.trim().slice(0, 80);
  if (!q) {
    return { configured: true, items: [] };
  }

  const token = await ensureFreshAccessToken(120);
  if (!token) {
    throw new AIAnalyzeError("unauthorized", "Sign in with Google to search stock B-roll.", 401);
  }

  const safePer = Math.max(1, Math.min(8, Math.round(perPage)));
  const url = `${base}/api/broll/search?q=${encodeURIComponent(q)}&orientation=${encodeURIComponent(orientation)}&perPage=${safePer}`;

  let res: Response;
  try {
    const outcome = await fetchWithAuthRetry(
      url,
      (tok) => ({ headers: { Authorization: `Bearer ${tok}` } }),
      BROLL_TIMEOUT_MS,
      token
    );
    res = outcome.res;
  } catch {
    throw new AIAnalyzeError("network_error", "Could not reach the B-roll search service.", 0);
  }

  if (res.status === 401) {
    throw new AIAnalyzeError("unauthorized", "Your session expired. Please sign in again.", 401);
  }

  let payload: { ok?: boolean; configured?: boolean; items?: BrollStockItem[]; message?: string } = {};
  try {
    payload = (await res.json()) as typeof payload;
  } catch {
    /* non-JSON body */
  }

  if (!res.ok || payload.ok === false) {
    throw new AIAnalyzeError(
      "ai_unavailable",
      payload.message || `B-roll search failed (HTTP ${res.status}).`,
      res.status
    );
  }

  return {
    configured: payload.configured !== false,
    items: Array.isArray(payload.items) ? payload.items : [],
  };
}

/**
 * Wrap external Pexels / Vimeo MP4 URLs through zerocut-api's CORS-safe media proxy
 * so <video crossOrigin="anonymous"> and Canvas MP4 export never hit CORS taint errors.
 * Passes blob:, data:, and local URLs through untouched.
 */
export function getProxiedBrollUrl(rawUrl: string): string {
  if (!rawUrl) return "";
  if (
    rawUrl.startsWith("blob:") ||
    rawUrl.startsWith("data:") ||
    rawUrl.startsWith("/")
  ) {
    return rawUrl;
  }
  const base = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, "");
  if (!base) return rawUrl;
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    if (
      parsed.protocol === "https:" &&
      (host === "player.vimeo.com" ||
        host === "pexels.com" ||
        host.endsWith(".pexels.com") ||
        host === "pixabay.com" ||
        host.endsWith(".pixabay.com"))
    ) {
      return `${base}/api/broll/media?url=${encodeURIComponent(rawUrl)}`;
    }
  } catch {
    return rawUrl;
  }
  return rawUrl;
}
