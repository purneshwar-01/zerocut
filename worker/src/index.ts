/* ZeroCut API — Hono on Cloudflare Workers.
   Phase 1: strict CORS, Supabase JWT auth middleware, health / me / credits / projects.
   Phase 2: POST /api/ai/analyze single master pipeline
     - 15 MB audio cap + per-user sliding-window rate limit
     - Optional BYOK headers (X-User-Groq-Key, X-User-Gemini-Key) — never logged
     - Atomic deduct_credit before AI, refund_credit if all providers fail
     - Step 1: Groq Whisper (whisper-large-v3-turbo, word + segment timestamps)
     - Step 2: Single master LLM call (Gemini Flash -> Groq Llama -> OpenRouter -> Cerebras)
     - Strict Zod validation of unified JSON blueprint
     - Audit logging in public.usage_logs */

import { Hono } from "hono";
import type { MiddlewareHandler } from "hono";
import { z } from "zod";

interface Bindings {
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_JWT_SECRET?: string;
  ALLOWED_ORIGIN?: string;
  GROQ_API_KEY?: string;
  GEMINI_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
  CEREBRAS_API_KEY?: string;
}

interface Variables {
  userId: string;
  email: string;
}

type Env = { Bindings: Bindings; Variables: Variables };

const PROD_ORIGINS = [
  "https://zerocut.purneshwar-dev.workers.dev",
  "http://localhost:5173",
  "http://localhost:4173",
];

const MAX_AUDIO_BYTES = 15 * 1024 * 1024; // 15 MB strict audio cap
const MAX_MULTIPART_BYTES = MAX_AUDIO_BYTES + 512 * 1024; // allow small multipart envelope overhead
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 6;
const RATE_LIMIT_MAX_USERS = 10_000;

/* ---------- per-user sliding-window rate limiter ---------- */
const rateBuckets = new Map<string, number[]>();

function checkRateLimit(userId: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;

  // Bounded map hygiene
  if (rateBuckets.size > RATE_LIMIT_MAX_USERS) {
    for (const [uid, stamps] of rateBuckets) {
      const fresh = stamps.filter((t) => t > cutoff);
      if (fresh.length === 0) rateBuckets.delete(uid);
      else rateBuckets.set(uid, fresh);
    }
  }

  const prev = rateBuckets.get(userId) ?? [];
  const recent = prev.filter((t) => t > cutoff);
  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    const oldest = recent[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000));
    rateBuckets.set(userId, recent);
    return { allowed: false, retryAfterSec };
  }
  recent.push(now);
  rateBuckets.set(userId, recent);
  return { allowed: true, retryAfterSec: 0 };
}

const app = new Hono<Env>();

/* ---------- strict origin CORS ---------- */
app.use("*", async (c, next) => {
  const allowed = [...PROD_ORIGINS];
  if (c.env.ALLOWED_ORIGIN) allowed.push(c.env.ALLOWED_ORIGIN);
  const origin = c.req.header("Origin") ?? "";
  const ok = origin !== "" && allowed.includes(origin);

  if (c.req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        ...(ok ? { "Access-Control-Allow-Origin": origin } : {}),
        "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
        "Access-Control-Allow-Headers": "Authorization,Content-Type,X-User-Groq-Key,X-User-Gemini-Key",
        "Access-Control-Max-Age": "86400",
        Vary: "Origin",
      },
    });
  }

  await next();
  if (ok) {
    c.res.headers.set("Access-Control-Allow-Origin", origin);
    c.res.headers.set("Vary", "Origin");
  }
});

/* ---------- error handler ---------- */
app.onError((err, c) => {
  console.error("zerocut-api error:", err.message);
  return c.json({ ok: false, error: "internal_error", message: "Unexpected server error" }, 500);
});

/* ---------- health ---------- */
app.get("/api/health", (c) =>
  c.json({ ok: true, service: "zerocut-api" })
);

/* ---------- Supabase bearer auth middleware ---------- */
const auth: MiddlewareHandler<Env> = async (c, next) => {
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY } = c.env;
  if (!SUPABASE_URL) {
    return c.json({ ok: false, error: "not_configured", message: "Supabase env vars missing" }, 503);
  }
  const header = c.req.header("Authorization") ?? "";
  if (!header.startsWith("Bearer ")) {
    return c.json({ ok: false, error: "unauthorized", message: "Missing bearer token" }, 401);
  }
  const token = header.slice(7).trim();
  if (!token) {
    return c.json({ ok: false, error: "unauthorized", message: "Invalid token" }, 401);
  }
  try {
    const res = await fetch(`${SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/user`, {
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: SUPABASE_SERVICE_ROLE_KEY || SUPABASE_ANON_KEY || "",
      },
    });
    if (!res.ok) {
      return c.json({ ok: false, error: "unauthorized", message: "Token rejected by Supabase" }, 401);
    }
    const user = (await res.json()) as { id?: string; email?: string };
    if (!user.id) {
      return c.json({ ok: false, error: "unauthorized", message: "No user id in token" }, 401);
    }
    c.set("userId", user.id);
    c.set("email", user.email ?? "");
    await next();
  } catch {
    return c.json({ ok: false, error: "auth_failed", message: "Authentication failed" }, 401);
  }
};

/* ---------- Supabase REST helper (service role, server-only) ---------- */
async function sbFetchRaw(
  env: Bindings,
  path: string,
  init?: RequestInit
): Promise<Response | null> {
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return null;
  return fetch(`${SUPABASE_URL.replace(/\/+$/, "")}${path}`, {
    ...init,
    headers: {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
}

async function sbFetch<T>(
  env: Bindings,
  path: string,
  init?: RequestInit
): Promise<T | null> {
  const res = await sbFetchRaw(env, path, init);
  if (!res || !res.ok) return null;
  const text = await res.text();
  if (!text) return null;
  return JSON.parse(text) as T;
}

async function deductCredit(env: Bindings, userId: string): Promise<number | null> {
  const res = await sbFetchRaw(env, "/rest/v1/rpc/deduct_credit", {
    method: "POST",
    body: JSON.stringify({ p_user_id: userId }),
  });
  if (!res || !res.ok) return null;
  const val = (await res.json()) as unknown;
  return typeof val === "number" ? val : null;
}

async function refundCredit(env: Bindings, userId: string): Promise<number | null> {
  const res = await sbFetchRaw(env, "/rest/v1/rpc/refund_credit", {
    method: "POST",
    body: JSON.stringify({ p_user_id: userId }),
  });
  if (!res || !res.ok) return null;
  const val = (await res.json()) as unknown;
  return typeof val === "number" ? val : null;
}

async function logUsage(
  env: Bindings,
  entry: {
    user_id: string;
    action: string;
    provider: string;
    audio_sec: number;
    credits_used: number;
    status: "ok" | "error" | "rate_limited";
  }
): Promise<void> {
  try {
    await sbFetchRaw(env, "/rest/v1/usage_logs", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify([entry]),
    });
  } catch {
    /* non-fatal audit write failure */
  }
}

interface CreditsRow {
  user_id: string;
  balance: number;
  monthly_allowance: number;
}
interface UserRow {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  plan: string;
}
interface ProjectRow {
  id: string;
  user_id: string;
  name: string;
  duration_sec: number | null;
  meta: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

/* ---------- /api/me (protected) ---------- */
app.get("/api/me", auth, async (c) => {
  const userId = c.get("userId");
  const email = c.get("email");
  const rows = await sbFetch<UserRow[]>(
    c.env,
    `/rest/v1/users?id=eq.${userId}&select=id,email,full_name,avatar_url,plan`
  );
  const credits = await sbFetch<CreditsRow[]>(
    c.env,
    `/rest/v1/credits?user_id=eq.${userId}&select=user_id,balance,monthly_allowance`
  );
  const profile = rows?.[0] ?? null;
  const balance = credits?.[0]?.balance ?? null;
  return c.json({
    ok: true,
    user: {
      id: userId,
      email: profile?.email ?? email,
      fullName: profile?.full_name ?? null,
      avatarUrl: profile?.avatar_url ?? null,
    },
    plan: profile?.plan ?? "free",
    credits: balance,
  });
});

/* ---------- /api/credits (protected) ---------- */
app.get("/api/credits", auth, async (c) => {
  const userId = c.get("userId");
  const credits = await sbFetch<CreditsRow[]>(
    c.env,
    `/rest/v1/credits?user_id=eq.${userId}&select=user_id,balance,monthly_allowance`
  );
  if (!credits || !credits[0]) {
    return c.json({ ok: false, error: "no_credits_row", message: "No credits row for user" }, 404);
  }
  return c.json({
    ok: true,
    balance: credits[0].balance,
    monthlyAllowance: credits[0].monthly_allowance,
  });
});

/* ---------- /api/projects (protected, metadata only — no video files) ---------- */
app.get("/api/projects", auth, async (c) => {
  const userId = c.get("userId");
  const rows = await sbFetch<ProjectRow[]>(
    c.env,
    `/rest/v1/projects?user_id=eq.${userId}&select=id,name,duration_sec,meta,created_at,updated_at&order=updated_at.desc&limit=100`
  );
  return c.json({ ok: true, projects: rows ?? [] });
});

const ProjectCreate = z.object({
  name: z.string().min(1).max(200),
  duration_sec: z.number().nonnegative().optional(),
  meta: z.record(z.unknown()).optional(),
});

app.post("/api/projects", auth, async (c) => {
  const userId = c.get("userId");
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ ok: false, error: "bad_request", message: "Body must be JSON" }, 400);
  }
  const parsed = ProjectCreate.safeParse(body);
  if (!parsed.success) {
    return c.json({ ok: false, error: "bad_request", message: parsed.error.issues[0]?.message ?? "invalid body" }, 400);
  }
  const { name, duration_sec, meta } = parsed.data;
  const inserted = await sbFetch<ProjectRow[]>(
    c.env,
    "/rest/v1/projects?select=id,name,duration_sec,meta,created_at,updated_at",
    {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify([{ user_id: userId, name, duration_sec: duration_sec ?? null, meta: meta ?? null }]),
    }
  );
  if (!inserted || !inserted[0]) {
    return c.json({ ok: false, error: "insert_failed", message: "Could not save project" }, 500);
  }
  return c.json({ ok: true, project: inserted[0] }, 201);
});

/* ============================================================
   Phase 2: POST /api/ai/analyze — Single Master AI Pipeline
   ============================================================ */

const WordTimestampSchema = z.object({
  word: z.string(),
  start: z.number().finite().nonnegative(),
  end: z.number().finite().nonnegative(),
});

const SegmentRangeSchema = z.object({
  start: z.number().finite().nonnegative(),
  end: z.number().finite().nonnegative(),
});

const AIBlueprintSchema = z.object({
  keep_segments: z.array(SegmentRangeSchema).default([]),
  removed_retakes: z
    .array(
      z.object({
        start: z.number().finite().nonnegative(),
        end: z.number().finite().nonnegative(),
        reason: z.string().optional(),
      })
    )
    .default([]),
  removed_fillers: z
    .array(
      z.object({
        start: z.number().finite().nonnegative(),
        end: z.number().finite().nonnegative(),
        text: z.string(),
      })
    )
    .default([]),
  captions: z
    .array(
      z.object({
        start: z.number().finite().nonnegative(),
        end: z.number().finite().nonnegative(),
        text: z.string(),
        words: z.array(WordTimestampSchema).optional(),
      })
    )
    .default([]),
  zoom_points: z
    .array(
      z.object({
        time: z.number().finite().nonnegative(),
        scale: z.number().finite().min(1).max(2).default(1.12),
        duration: z.number().finite().positive().max(15).default(2.0),
        reason: z.string().optional(),
      })
    )
    .default([]),
  hook_text: z.string().default(""),
  copy_pack: z
    .object({
      titles: z.array(z.string()).default([]),
      caption: z.string().default(""),
      hashtags: z.array(z.string()).default([]),
    })
    .default({ titles: [], caption: "", hashtags: [] }),
});

type AIBlueprint = z.infer<typeof AIBlueprintSchema>;

interface WhisperWord {
  word: string;
  start: number;
  end: number;
}

interface WhisperSegment {
  start: number;
  end: number;
  text: string;
}

interface WhisperResult {
  duration: number;
  language?: string;
  text: string;
  words: WhisperWord[];
  segments: WhisperSegment[];
}

function sanitizeKeyHeader(raw: string | undefined): string | null {
  if (!raw) return null;
  const k = raw.trim();
  if (k.length < 10 || k.length > 300 || /\s/.test(k)) return null;
  return k;
}

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // Strip markdown code fences if a fallback model wrapped JSON
    const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence?.[1]) return JSON.parse(fence[1].trim());
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1));
    }
    throw new Error("invalid_json");
  }
}

function buildCompactTranscript(words: WhisperWord[], segments: WhisperSegment[]): string {
  if (words.length > 0) {
    // Cap word list conservatively to protect LLM token budgets
    const capped = words.slice(0, 2200);
    return capped
      .map((w) => `[${w.start.toFixed(2)}-${w.end.toFixed(2)}] ${w.word.trim()}`)
      .join(" ");
  }
  return segments
    .slice(0, 400)
    .map((s) => `[${s.start.toFixed(2)}-${s.end.toFixed(2)}] ${s.text.trim()}`)
    .join("\n");
}

function buildMasterPrompt(compactTranscript: string, durationSec: number, language?: string): string {
  return `You are ZeroCut's precision video editing AI. Analyze this word-timestamped transcript (duration: ${durationSec.toFixed(2)}s, detected language: ${language ?? "auto"}).

RULES:
1. Fillers: Detect BOTH English fillers ("um", "uh", "erm", "hmm", "like", "you know", "I mean") AND Hinglish fillers ("matlab", "toh na", "basically", "arre", "yaar", "woh"). Mark filler spans in "removed_fillers".
2. Retakes: When a sentence or phrase is repeated or restarted, KEEP ONLY the LAST confident take and place every earlier failed/repeated take inside "removed_retakes" with a short reason.
3. keep_segments: Return sorted, non-overlapping [start, end] spans inside [0, ${durationSec.toFixed(2)}] that remain after removing retakes and fillers (keep crisp pauses <= 0.35s for natural rhythm).
4. captions: Short punchy creator captions (3-6 words per cue) covering the kept speech, with accurate word-level timestamps copied from the transcript.
5. zoom_points: 2-6 subtle punch-in zoom moments (scale 1.08-1.18, duration 1.5-3.0s) on hooks, numbers, or emphasis words.
6. hook_text: One bold 5-9 word on-screen opening hook.
7. copy_pack: 3 viral titles, 1 tight social caption, and 5-8 relevant hashtags (no duplicates).

Return STRICT JSON ONLY matching this exact schema (no markdown fences, no commentary):
{
  "keep_segments": [{ "start": number, "end": number }],
  "removed_retakes": [{ "start": number, "end": number, "reason": string }],
  "removed_fillers": [{ "start": number, "end": number, "text": string }],
  "captions": [{ "start": number, "end": number, "text": string, "words": [{ "word": string, "start": number, "end": number }] }],
  "zoom_points": [{ "time": number, "scale": number, "duration": number, "reason": string }],
  "hook_text": string,
  "copy_pack": { "titles": [string], "caption": string, "hashtags": [string] }
}

TRANSCRIPT:
${compactTranscript}`;
}

async function runGroqWhisper(
  groqKey: string,
  audio: Blob,
  fileName: string,
  language?: string
): Promise<WhisperResult> {
  const form = new FormData();
  form.append("file", audio, fileName || "audio.wav");
  form.append("model", "whisper-large-v3-turbo");
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  form.append("timestamp_granularities[]", "segment");
  if (language && language !== "auto") {
    form.append("language", language);
  }

  const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${groqKey}` },
    body: form,
  });

  if (!res.ok) {
    throw new Error(`groq_whisper_${res.status}`);
  }

  const raw = (await res.json()) as {
    duration?: number;
    language?: string;
    text?: string;
    words?: Array<{ word?: string; start?: number; end?: number }>;
    segments?: Array<{ start?: number; end?: number; text?: string }>;
  };

  const words: WhisperWord[] = (raw.words ?? [])
    .filter((w) => typeof w.word === "string" && typeof w.start === "number" && typeof w.end === "number")
    .map((w) => ({
      word: w.word!.trim(),
      start: Math.max(0, w.start!),
      end: Math.max(w.start!, w.end!),
    }))
    .filter((w) => w.word.length > 0);

  const segments: WhisperSegment[] = (raw.segments ?? [])
    .filter((s) => typeof s.text === "string" && typeof s.start === "number" && typeof s.end === "number")
    .map((s) => ({
      start: Math.max(0, s.start!),
      end: Math.max(s.start!, s.end!),
      text: s.text!.trim(),
    }))
    .filter((s) => s.text.length > 0);

  const inferredDuration =
    typeof raw.duration === "number" && raw.duration > 0
      ? raw.duration
      : segments[segments.length - 1]?.end ?? words[words.length - 1]?.end ?? 0;

  return {
    duration: inferredDuration,
    language: raw.language,
    text: (raw.text ?? "").trim(),
    words,
    segments,
  };
}

async function callGeminiFlash(apiKey: string, prompt: string): Promise<AIBlueprint> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.2,
      },
    }),
  });
  if (!res.ok) throw new Error(`gemini_${res.status}`);
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("gemini_empty");
  return AIBlueprintSchema.parse(extractJsonObject(text));
}

async function callOpenAICompatible(
  url: string,
  apiKey: string,
  model: string,
  prompt: string,
  extraHeaders?: Record<string, string>
): Promise<AIBlueprint> {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      ...(extraHeaders ?? {}),
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: "You output strict JSON blueprints only." },
        { role: "user", content: prompt },
      ],
    }),
  });
  if (!res.ok) throw new Error(`llm_${res.status}`);
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new Error("llm_empty");
  return AIBlueprintSchema.parse(extractJsonObject(text));
}

async function runMasterLLMChain(
  keys: {
    geminiKey: string | null;
    groqKey: string | null;
    openRouterKey: string | null;
    cerebrasKey: string | null;
  },
  prompt: string
): Promise<{ blueprint: AIBlueprint; provider: string }> {
  const attempts: Array<{ name: string; run: () => Promise<AIBlueprint> }> = [];

  if (keys.geminiKey) {
    const k = keys.geminiKey;
    attempts.push({ name: "gemini-flash", run: () => callGeminiFlash(k, prompt) });
  }
  if (keys.groqKey) {
    const k = keys.groqKey;
    attempts.push({
      name: "groq-llama-3.3-70b",
      run: () =>
        callOpenAICompatible(
          "https://api.groq.com/openai/v1/chat/completions",
          k,
          "llama-3.3-70b-versatile",
          prompt
        ),
    });
  }
  if (keys.openRouterKey) {
    const k = keys.openRouterKey;
    attempts.push({
      name: "openrouter",
      run: () =>
        callOpenAICompatible(
          "https://openrouter.ai/api/v1/chat/completions",
          k,
          "meta-llama/llama-3.3-70b-instruct",
          prompt,
          { "X-Title": "ZeroCut" }
        ),
    });
  }
  if (keys.cerebrasKey) {
    const k = keys.cerebrasKey;
    attempts.push({
      name: "cerebras",
      run: () =>
        callOpenAICompatible(
          "https://api.cerebras.ai/v1/chat/completions",
          k,
          "llama-3.3-70b",
          prompt
        ),
    });
  }

  if (attempts.length === 0) {
    throw new Error("no_llm_providers_configured");
  }

  let lastErr: Error = new Error("all_providers_failed");
  for (const attempt of attempts) {
    try {
      const blueprint = await attempt.run();
      return { blueprint, provider: attempt.name };
    } catch (e) {
      lastErr = e instanceof Error ? e : new Error("provider_error");
      console.warn(`AI provider ${attempt.name} failed:`, lastErr.message);
    }
  }
  throw lastErr;
}

app.post("/api/ai/analyze", auth, async (c) => {
  const userId = c.get("userId");

  // 1) Sliding-window per-user rate limit
  const rl = checkRateLimit(userId);
  if (!rl.allowed) {
    c.header("Retry-After", String(rl.retryAfterSec));
    await logUsage(c.env, {
      user_id: userId,
      action: "ai_analyze",
      provider: "rate_limit",
      audio_sec: 0,
      credits_used: 0,
      status: "rate_limited",
    });
    return c.json(
      { ok: false, error: "rate_limited", message: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` },
      429
    );
  }

  // 2) Early Content-Length check (strict 15 MB audio cap)
  const contentLength = Number(c.req.header("Content-Length") ?? "0");
  if (contentLength > MAX_MULTIPART_BYTES) {
    return c.json(
      { ok: false, error: "payload_too_large", message: "Audio payload exceeds 15 MB maximum." },
      413
    );
  }

  // 3) Parse multipart FormData and enforce strict 15 MB audio file cap
  let form: FormData;
  try {
    form = await c.req.formData();
  } catch {
    return c.json({ ok: false, error: "bad_request", message: "Expected multipart/form-data with audio file." }, 400);
  }
  const rawAudioField: unknown = form.get("audio");
  const isBlobLike = (v: unknown): v is Blob & { name?: string } =>
    typeof v === "object" &&
    v !== null &&
    "size" in v &&
    typeof (v as { size: unknown }).size === "number" &&
    "arrayBuffer" in v &&
    typeof (v as { arrayBuffer: unknown }).arrayBuffer === "function";

  if (!isBlobLike(rawAudioField) || rawAudioField.size === 0) {
    return c.json({ ok: false, error: "bad_request", message: "Missing non-empty 'audio' file field." }, 400);
  }
  const audioBlob: Blob = rawAudioField;
  const audioFileName = typeof rawAudioField.name === "string" && rawAudioField.name ? rawAudioField.name : "audio.wav";
  if (audioBlob.size > MAX_AUDIO_BYTES) {
    return c.json(
      { ok: false, error: "payload_too_large", message: "Extracted audio exceeds the 15 MB limit." },
      413
    );
  }

  const languageRaw = form.get("language");
  const language = typeof languageRaw === "string" && languageRaw.trim() ? languageRaw.trim().slice(0, 12) : undefined;
  const durationHint = Number(form.get("duration_sec") ?? "0");
  const safeDurationHint = isFinite(durationHint) && durationHint > 0 ? durationHint : 0;

  // 4) Optional BYOK headers — NEVER logged.
  const byokGroq = sanitizeKeyHeader(c.req.header("X-User-Groq-Key"));
  const byokGemini = sanitizeKeyHeader(c.req.header("X-User-Gemini-Key"));

  if (byokGemini && !byokGroq) {
    return c.json(
      {
        ok: false,
        error: "bad_request",
        message: "BYOK requires X-User-Groq-Key for Whisper STT (X-User-Gemini-Key is optional for the LLM step).",
      },
      400
    );
  }

  const isByok = Boolean(byokGroq);
  const sttGroqKey = isByok ? byokGroq : c.env.GROQ_API_KEY ?? null;
  if (!sttGroqKey) {
    return c.json(
      { ok: false, error: "not_configured", message: "Speech-to-text provider is not configured on the server." },
      503
    );
  }

  // 5) Atomic credit deduction for non-BYOK calls BEFORE running AI
  let creditDeducted = false;
  let creditsRemaining: number | null = null;
  if (!isByok) {
    const remaining = await deductCredit(c.env, userId);
    if (remaining === null) {
      return c.json({ ok: false, error: "insufficient_credits", message: "No AI credits remaining." }, 402);
    }
    creditDeducted = true;
    creditsRemaining = remaining;
  }

  let audioSec = safeDurationHint;
  let usedProvider = "groq-whisper";

  try {
    // 6) Step 1: Groq Whisper STT (English / Hindi / Hinglish word + segment timestamps)
    const whisper = await runGroqWhisper(sttGroqKey, audioBlob, audioFileName, language);
    audioSec = whisper.duration || safeDurationHint;

    // 7) Step 2: Single Master LLM Call with strict Zod validation & fallback chain
    const compact = buildCompactTranscript(whisper.words, whisper.segments);
    const prompt = buildMasterPrompt(compact, Math.max(0.5, audioSec), whisper.language ?? language);

    const llmKeys = isByok
      ? {
          geminiKey: byokGemini,
          groqKey: byokGroq,
          openRouterKey: null,
          cerebrasKey: null,
        }
      : {
          geminiKey: c.env.GEMINI_API_KEY ?? null,
          groqKey: c.env.GROQ_API_KEY ?? null,
          openRouterKey: c.env.OPENROUTER_API_KEY ?? null,
          cerebrasKey: c.env.CEREBRAS_API_KEY ?? null,
        };

    const { blueprint, provider } = await runMasterLLMChain(llmKeys, prompt);
    usedProvider = `groq-whisper+${provider}${isByok ? ":byok" : ""}`;

    // Clamp blueprint segment bounds safely to audio duration
    const maxDur = Math.max(0.5, audioSec);
    const normalizedBlueprint: AIBlueprint = {
      ...blueprint,
      keep_segments: blueprint.keep_segments
        .map((s) => ({ start: Math.max(0, Math.min(maxDur, s.start)), end: Math.max(0, Math.min(maxDur, s.end)) }))
        .filter((s) => s.end > s.start + 0.05)
        .sort((a, b) => a.start - b.start),
      removed_retakes: blueprint.removed_retakes
        .map((r) => ({ ...r, start: Math.max(0, Math.min(maxDur, r.start)), end: Math.max(0, Math.min(maxDur, r.end)) }))
        .filter((r) => r.end > r.start + 0.05),
      removed_fillers: blueprint.removed_fillers
        .map((f) => ({ ...f, start: Math.max(0, Math.min(maxDur, f.start)), end: Math.max(0, Math.min(maxDur, f.end)) }))
        .filter((f) => f.end > f.start + 0.04),
      captions: blueprint.captions
        .map((cap) => ({
          ...cap,
          start: Math.max(0, Math.min(maxDur, cap.start)),
          end: Math.max(0, Math.min(maxDur, cap.end)),
        }))
        .filter((cap) => cap.end > cap.start + 0.05 && cap.text.trim().length > 0),
      zoom_points: blueprint.zoom_points
        .map((z) => ({ ...z, time: Math.max(0, Math.min(maxDur, z.time)) }))
        .sort((a, b) => a.time - b.time),
    };

    await logUsage(c.env, {
      user_id: userId,
      action: "ai_analyze",
      provider: usedProvider,
      audio_sec: Math.round(audioSec * 100) / 100,
      credits_used: creditDeducted ? 1 : 0,
      status: "ok",
    });

    return c.json({
      ok: true,
      provider: usedProvider,
      byok: isByok,
      creditsRemaining,
      audioSec,
      language: whisper.language ?? language ?? "auto",
      transcript: {
        text: whisper.text,
        segments: whisper.segments,
        words: whisper.words,
      },
      blueprint: normalizedBlueprint,
    });
  } catch (e) {
    console.error("ai_analyze failed:", (e as Error).message);
    let refunded = false;
    if (creditDeducted) {
      const refundedBalance = await refundCredit(c.env, userId);
      refunded = refundedBalance !== null;
      if (refundedBalance !== null) creditsRemaining = refundedBalance;
    }

    await logUsage(c.env, {
      user_id: userId,
      action: "ai_analyze",
      provider: usedProvider,
      audio_sec: Math.round(audioSec * 100) / 100,
      credits_used: 0,
      status: "error",
    });

    return c.json(
      {
        ok: false,
        error: "ai_unavailable",
        refunded,
        creditsRemaining,
        fallback: "local_silence",
        message: refunded
          ? "AI providers failed — your credit was refunded. Falling back to local silence mode."
          : "AI providers are temporarily unavailable. Falling back to local silence mode.",
      },
      502
    );
  }
});

export default app;
