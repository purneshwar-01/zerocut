/* Client helper for ZeroCut Worker POST /api/ai/analyze.
   Sends ONLY extracted 16 kHz mono audio (<= 15 MB) — never the video file.
   No provider keys are bundled in frontend code. */

import type { AIBlueprint, AIWordTimestamp, TranscriptSegment } from "./types";
import type { ExtractedAudio } from "./audioExtract";
import { hasActiveByok, readByokKeys } from "./byok";

export interface AIAnalyzeResponse {
  ok: true;
  provider: string;
  byok: boolean;
  creditsRemaining: number | null;
  audioSec: number;
  language?: string;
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
  language?: string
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
  if (res.status === 402 || payload.error === "insufficient_credits") {
    throw new AIAnalyzeError(
      "insufficient_credits",
      "No AI credits remaining. Falling back to free local silence cutting.",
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
    const msg =
      typeof payload.message === "string"
        ? payload.message
        : refunded
          ? "AI providers are temporarily unavailable (credit refunded). Falling back to local silence cutting."
          : "AI analysis failed. Falling back to local silence cutting.";
    throw new AIAnalyzeError("ai_unavailable", msg, res.status, refunded);
  }

  return payload as unknown as AIAnalyzeResponse;
}
