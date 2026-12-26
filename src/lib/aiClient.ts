/* Client helper for ZeroCut Worker POST /api/ai/analyze.
   Sends ONLY extracted 16 kHz mono audio (<= 15 MB) — never the video file.
   No provider keys are bundled in frontend code. */

import type {
  AIBlueprint,
  AIWordTimestamp,
  BrollStockItem,
  CaptionLanguage,
  DirectorVibe,
  TranscriptSegment,
} from "./types";
import type { ExtractedAudio } from "./audioExtract";
import type { VideoTelemetryResult } from "./videoTelemetry";
import { hasActiveByok, readByokKeys } from "./byok";
import { getSupabase } from "./supabase";

export type AIRequestTelemetry = Omit<
  VideoTelemetryResult,
  "thumbnailDataUrl" | "contactSheetBase64"
>;

export interface AIAnalyzeOptions {
  captionLanguage?: CaptionLanguage;
  vibe?: DirectorVibe;
  telemetry?: AIRequestTelemetry;
  contactSheetBase64?: string;
}

export interface AIAnalyzeResponse {
  ok: true;
  provider: string;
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

export async function requestAIAnalyze(
  audio: ExtractedAudio,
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
  form.append("audio", audio.blob, audio.fileName);
  form.append("duration_sec", String(Math.round(audio.durationSec * 100) / 100));
  if (language && language !== "auto") {
    form.append("language", language);
  }
  if (options?.captionLanguage) {
    form.append("captionLanguage", options.captionLanguage);
  }
  if (options?.vibe) {
    form.append("vibe", options.vibe);
  }
  if (options?.telemetry) {
    form.append("telemetry", JSON.stringify(options.telemetry));
  }
  if (options?.contactSheetBase64) {
    form.append("contactSheetBase64", options.contactSheetBase64);
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
  };

  // Optional BYOK headers — sent strictly when explicitly enabled in Advanced Settings.
  const byok = readByokKeys();
  if (hasActiveByok(byok)) {
    headers["X-User-Groq-Key"] = byok.groqKey;
    if (byok.geminiKey) {
      headers["X-User-Gemini-Key"] = byok.geminiKey;
    }
  }

  let res: Response;
  try {
    res = await fetch(`${base}/api/ai/analyze`, {
      method: "POST",
      headers,
      body: form,
    });
  } catch {
    throw new AIAnalyzeError(
      "network_error",
      "Could not reach the ZeroCut AI service. Falling back to local silence cutting.",
      0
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
  if (res.status === 402 || payload.error === "OUT_OF_CREDITS" || payload.error === "insufficient_credits") {
    throw new AIAnalyzeError(
      "insufficient_credits",
      typeof payload.message === "string" && payload.message
        ? payload.message
        : "You've used your free AI edit.",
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

  const sb = getSupabase();
  const token = sb ? (await sb.auth.getSession()).data.session?.access_token ?? null : null;
  if (!token) {
    throw new AIAnalyzeError("unauthorized", "Sign in with Google to search stock B-roll.", 401);
  }

  const safePer = Math.max(1, Math.min(8, Math.round(perPage)));
  const url = `${base}/api/broll/search?q=${encodeURIComponent(q)}&orientation=${encodeURIComponent(orientation)}&perPage=${safePer}`;

  let res: Response;
  try {
    res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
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
