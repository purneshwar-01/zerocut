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
  ALLOWED_ORIGINS?: string;
  OWNER_EMAILS?: string;
  IP_HASH_SALT?: string;
  GROQ_API_KEY?: string;
  GROQ_API_KEYS?: string;
  DEEPGRAM_API_KEY?: string;
  DEEPGRAM_API_KEYS?: string;
  FIREWORKS_API_KEY?: string;
  GEMINI_API_KEY?: string;
  GEMINI_API_KEYS?: string;
  OPENROUTER_API_KEY?: string;
  OPENROUTER_API_KEYS?: string;
  CEREBRAS_API_KEY?: string;
  PEXELS_API_KEY?: string;
  PIXABAY_API_KEY?: string;
  AI?: { run: (model: string, input: Record<string, unknown>) => Promise<unknown> };
  RAZORPAY_KEY_ID?: string;
  RAZORPAY_KEY_SECRET?: string;
  RAZORPAY_WEBHOOK_SECRET?: string;
  LEMONSQUEEZY_WEBHOOK_SECRET?: string;
  LEMONSQUEEZY_CHECKOUT_URL?: string;
}

interface Variables {
  userId: string;
  email: string;
}

type Env = { Bindings: Bindings; Variables: Variables };

const PROD_ORIGINS = [
  "https://zerocut.purneshwar-dev.workers.dev",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:4173",
];

const MAX_AUDIO_BYTES = 25 * 1024 * 1024; // 25 MB strict audio cap
const MAX_MULTIPART_BYTES = MAX_AUDIO_BYTES + 512 * 1024; // allow small multipart envelope overhead
const RATE_LIMIT_WINDOW_MS = 60_000;
const HOUR_WINDOW_MS = 60 * 60_000;
const USER_RATE_LIMIT_MAX = 10; // POST /api/ai/analyze: 10 req / 60s
const CHUNK_RATE_LIMIT_MAX = 24; // POST /api/transcribe-chunk: 24 req / 60s
const BROLL_SEARCH_RATE_LIMIT_MAX = 45; // GET /api/broll/search: 45 req / 60s
const IP_RATE_LIMIT_MAX = 60;
const IP_ANALYZE_HOURLY_MAX = 16;
const RATE_LIMIT_MAX_KEYS = 10_000;
const STT_TIMEOUT_MS = 18_000;
const LLM_TIMEOUT_MS = 22_000;
const BROLL_TIMEOUT_MS = 8_000;

/* ---------- per-provider/model 429 & 5xx circuit-breaker + round-robin key pool ---------- */
const providerCooldowns = new Map<string, number>();
const keyPoolCounters = new Map<string, number>();

function isCircuitOpen(providerKey: string): boolean {
  const until = providerCooldowns.get(providerKey);
  if (!until) return false;
  if (Date.now() >= until) {
    providerCooldowns.delete(providerKey);
    return false;
  }
  return true;
}

function activeCooldownCount(): number {
  const now = Date.now();
  let count = 0;
  for (const [k, until] of providerCooldowns) {
    if (until > now) count++;
    else providerCooldowns.delete(k);
  }
  return count;
}

function tripCircuit(providerKey: string, reason: string, retryAfterSec?: number): void {
  const is429 = /:429\b/.test(reason);
  const is5xxOrTimeout = /:5\d\d\b|:timeout\b/.test(reason);
  if (!is429 && !is5xxOrTimeout) return;
  const durationMs = is429
    ? Math.min(120_000, Math.max(10_000, (retryAfterSec ?? 60) * 1000))
    : 30_000;
  providerCooldowns.set(providerKey, Date.now() + durationMs);
  console.warn(
    JSON.stringify({
      event: "circuit_open",
      provider: providerKey,
      cooldownSec: Math.round(durationMs / 1000),
      reason: reason.slice(0, 80),
    })
  );
}

function pickKeyFromPool(single?: string, csv?: string, poolName = "default"): string | null {
  const keys: string[] = [];
  if (csv?.trim()) {
    for (const part of csv.split(",")) {
      const k = part.trim();
      if (k) keys.push(k);
    }
  }
  if (keys.length === 0 && single?.trim()) {
    keys.push(single.trim());
  }
  if (keys.length === 0) return null;
  if (keys.length === 1) return keys[0];
  const idx = keyPoolCounters.get(poolName) ?? 0;
  keyPoolCounters.set(poolName, (idx + 1) % keys.length);
  return keys[idx % keys.length];
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit | undefined,
  timeoutMs: number,
  providerLabel: string
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...(init ?? {}), signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      console.error(JSON.stringify({ event: "provider_timeout", provider: providerLabel, timeoutMs }));
      throw new Error(`${providerLabel}:timeout`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/* ---------- sliding-window rate limiters (per-IP, per-user, per-endpoint) ---------- */
const userRateBuckets = new Map<string, number[]>();
const chunkRateBuckets = new Map<string, number[]>();
const brollRateBuckets = new Map<string, number[]>();
const ipRateBuckets = new Map<string, number[]>();
const ipHourlyAnalyzeBuckets = new Map<string, number[]>();

function checkBucket(
  store: Map<string, number[]>,
  key: string,
  maxRequests: number,
  windowMs = RATE_LIMIT_WINDOW_MS
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - windowMs;

  if (store.size > RATE_LIMIT_MAX_KEYS) {
    for (const [k, stamps] of store) {
      const fresh = stamps.filter((t) => t > cutoff);
      if (fresh.length === 0) store.delete(k);
      else store.set(k, fresh);
    }
  }

  const prev = store.get(key) ?? [];
  const recent = prev.filter((t) => t > cutoff);
  if (recent.length >= maxRequests) {
    const oldest = recent[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    store.set(key, recent);
    return { allowed: false, retryAfterSec };
  }
  recent.push(now);
  store.set(key, recent);
  return { allowed: true, retryAfterSec: 0 };
}

function canonicalizeEmail(raw: string): string {
  const cleaned = raw.trim().toLowerCase();
  const atIdx = cleaned.indexOf("@");
  if (atIdx <= 0) return cleaned;
  let local = cleaned.slice(0, atIdx);
  let domain = cleaned.slice(atIdx + 1);
  if (domain === "gmail.com" || domain === "googlemail.com") {
    const plusIdx = local.indexOf("+");
    if (plusIdx >= 0) local = local.slice(0, plusIdx);
    local = local.replace(/\./g, "");
    domain = "gmail.com";
  }
  return `${local}@${domain}`;
}

function getOwnerEmailSet(env: Bindings): Set<string> {
  const set = new Set<string>();
  const raw = env.OWNER_EMAILS ?? "";
  for (const part of raw.split(",")) {
    const canon = canonicalizeEmail(part);
    if (canon) set.add(canon);
  }
  return set;
}

function buildAllowedOrigins(env: Bindings): Set<string> {
  const allowed = new Set<string>(PROD_ORIGINS);
  if (env.ALLOWED_ORIGIN?.trim()) {
    allowed.add(env.ALLOWED_ORIGIN.trim());
  }
  if (env.ALLOWED_ORIGINS?.trim()) {
    for (const part of env.ALLOWED_ORIGINS.split(",")) {
      const o = part.trim();
      if (o && o !== "*") allowed.add(o);
    }
  }
  return allowed;
}

function getClientIp(req: Request): string {
  return (
    req.headers.get("CF-Connecting-IP") ??
    req.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

/** Hash client IP with SHA-256 + salt (never store raw IP addresses). */
async function hashClientIp(req: Request, env: Bindings): Promise<string> {
  const ip = getClientIp(req);
  if (!ip || ip === "unknown") return "";
  const salt = env.IP_HASH_SALT?.trim() || env.SUPABASE_SERVICE_ROLE_KEY?.slice(0, 16) || "zerocut-ip-salt";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}:${ip}`));
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

/** Validate audio container magic bytes before deducting credits or invoking Groq Whisper. */
async function hasValidAudioMagicBytes(blob: Blob): Promise<boolean> {
  const headLen = Math.min(16, blob.size);
  if (headLen < 4) return false;
  const bytes = new Uint8Array(await blob.slice(0, headLen).arrayBuffer());

  // WAV: "RIFF"
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) {
    return true;
  }
  // WebM / Matroska / Opus: 0x1A 0x45 0xDF 0xA3
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return true;
  }
  // OGG: "OggS"
  if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) {
    return true;
  }
  // MP3: "ID3" tag OR MPEG frame sync (0xFF 0xFB / 0xF3 / 0xF2 / 0xFA)
  if (
    (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
    (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
  ) {
    return true;
  }
  // M4A / MP4: "ftyp" at byte offset 4
  if (
    bytes.length >= 8 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    return true;
  }
  return false;
}

const app = new Hono<Env>();

/* ---------- security headers + strict origin CORS ---------- */
app.use("*", async (c, next) => {
  const allowed = buildAllowedOrigins(c.env);
  const origin = c.req.header("Origin") ?? "";
  const ok = origin !== "" && allowed.has(origin);

  const securityHeaders: Record<string, string> = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  };

  if (c.req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        ...securityHeaders,
        ...(ok ? { "Access-Control-Allow-Origin": origin } : {}),
        "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
        "Access-Control-Allow-Headers": "Authorization,Content-Type,X-User-Groq-Key,X-User-Gemini-Key",
        "Access-Control-Max-Age": "86400",
        Vary: "Origin",
      },
    });
  }

  await next();
  for (const [k, v] of Object.entries(securityHeaders)) {
    c.res.headers.set(k, v);
  }
  if (ok) {
    c.res.headers.set("Access-Control-Allow-Origin", origin);
    c.res.headers.set("Vary", "Origin");
  }
});

/* ---------- per-IP sliding-window rate limit (never limits /api/health or /api/broll/media) ---------- */
app.use("/api/*", async (c, next) => {
  const path = c.req.path;
  if (path === "/api/health" || path === "/api/broll/media") {
    await next();
    return;
  }
  const ip = getClientIp(c.req.raw);
  const rl = checkBucket(ipRateBuckets, ip, IP_RATE_LIMIT_MAX);
  if (!rl.allowed) {
    c.header("Retry-After", String(rl.retryAfterSec));
    return c.json(
      { ok: false, error: "rate_limited", message: `Too many requests from this IP. Retry in ${rl.retryAfterSec}s.` },
      429
    );
  }
  await next();
});

/* ---------- error handler ---------- */
app.onError((err, c) => {
  console.error("zerocut-api error:", err.message);
  return c.json({ ok: false, error: "internal_error", message: "Unexpected server error" }, 500);
});

/* ---------- health (read-only configured booleans only, NEVER keys) ---------- */
app.get("/api/health", (c) =>
  c.json({
    ok: true,
    service: "zerocut-api",
    providers: {
      groq: Boolean(c.env.GROQ_API_KEYS?.trim() || c.env.GROQ_API_KEY?.trim()),
      deepgram: Boolean(c.env.DEEPGRAM_API_KEYS?.trim() || c.env.DEEPGRAM_API_KEY?.trim()),
      fireworks: Boolean(c.env.FIREWORKS_API_KEY?.trim()),
      cfAi: Boolean(c.env.AI),
      gemini: Boolean(c.env.GEMINI_API_KEYS?.trim() || c.env.GEMINI_API_KEY?.trim()),
      cerebras: Boolean(c.env.CEREBRAS_API_KEY?.trim()),
      openrouter: Boolean(c.env.OPENROUTER_API_KEYS?.trim() || c.env.OPENROUTER_API_KEY?.trim()),
      pexels: Boolean(c.env.PEXELS_API_KEY?.trim()),
      pixabay: Boolean(c.env.PIXABAY_API_KEY?.trim()),
    },
    coolingDownCount: activeCooldownCount(),
  })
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
function supabaseServiceHeaders(serviceKey: string): Record<string, string> {
  // New opaque Supabase secret keys ("sb_...") must be sent via `apikey` only;
  // legacy JWT service_role keys also require `Authorization: Bearer <key>`.
  if (serviceKey.startsWith("sb_")) {
    return { apikey: serviceKey };
  }
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
  };
}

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
      ...supabaseServiceHeaders(SUPABASE_SERVICE_ROLE_KEY),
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

async function grantInitialFreeCredits(
  env: Bindings,
  userId: string,
  canonicalEmail: string,
  ipHash: string
): Promise<number | null> {
  const res = await sbFetchRaw(env, "/rest/v1/rpc/grant_initial_free_credits", {
    method: "POST",
    body: JSON.stringify({
      p_user_id: userId,
      p_canonical_email: canonicalEmail,
      p_ip_hash: ipHash,
      p_initial_credits: 1,
      p_max_per_ip: 2,
    }),
  });
  if (!res || !res.ok) return null;
  const val = (await res.json()) as unknown;
  return typeof val === "number" ? val : null;
}

async function deductCreditAtomic(
  env: Bindings,
  userId: string
): Promise<{ success: boolean; remaining: number }> {
  const res = await sbFetchRaw(env, "/rest/v1/rpc/deduct_credit_atomic", {
    method: "POST",
    body: JSON.stringify({ p_user_id: userId }),
  });
  if (!res || !res.ok) return { success: false, remaining: 0 };
  const rows = (await res.json()) as Array<{ success?: boolean; remaining?: number }> | null;
  const first = Array.isArray(rows) ? rows[0] : null;
  return {
    success: first?.success === true,
    remaining: typeof first?.remaining === "number" ? first.remaining : 0,
  };
}

async function refundCreditAtomic(env: Bindings, userId: string): Promise<number | null> {
  const res = await sbFetchRaw(env, "/rest/v1/rpc/refund_credit_atomic", {
    method: "POST",
    body: JSON.stringify({ p_user_id: userId }),
  });
  if (!res || !res.ok) return null;
  const val = (await res.json()) as unknown;
  return typeof val === "number" ? val : null;
}

async function countRecentIpAnalyzeRequests(env: Bindings, ipHash: string): Promise<number> {
  if (!ipHash) return 0;
  const sinceIso = new Date(Date.now() - HOUR_WINDOW_MS).toISOString();
  const res = await sbFetchRaw(
    env,
    `/rest/v1/usage_logs?action=eq.ai_analyze&ip_hash=eq.${encodeURIComponent(ipHash)}&created_at=gte.${encodeURIComponent(sinceIso)}&select=id`,
    {
      method: "HEAD",
      headers: { Prefer: "count=exact" },
    }
  );
  if (!res || !res.ok) return 0;
  const contentRange = res.headers.get("Content-Range") ?? "";
  const slashIdx = contentRange.lastIndexOf("/");
  if (slashIdx < 0) return 0;
  const n = Number(contentRange.slice(slashIdx + 1));
  return isFinite(n) && n >= 0 ? n : 0;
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
    ip_hash?: string;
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
  canonical_email: string | null;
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

async function resolveUserAccess(
  env: Bindings,
  userId: string,
  jwtEmail: string,
  ipHash: string
): Promise<{
  profile: UserRow | null;
  canonicalEmail: string;
  plan: string;
  isLifetime: boolean;
  credits: number | null;
}> {
  const rows = await sbFetch<UserRow[]>(
    env,
    `/rest/v1/users?id=eq.${encodeURIComponent(userId)}&select=id,email,canonical_email,full_name,avatar_url,plan`
  );
  const profile = rows?.[0] ?? null;
  const rawEmail = profile?.email || jwtEmail || "";
  const canonicalEmail = canonicalizeEmail(rawEmail);
  const ownerEmails = getOwnerEmailSet(env);
  const isLifetime =
    profile?.plan === "lifetime" || (canonicalEmail !== "" && ownerEmails.has(canonicalEmail));

  // Promote owner emails to plan='lifetime' in DB via service_role if not yet set
  if (isLifetime && profile && profile.plan !== "lifetime") {
    await sbFetchRaw(env, `/rest/v1/users?id=eq.${encodeURIComponent(userId)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        plan: "lifetime",
        canonical_email: canonicalEmail || profile.canonical_email,
        updated_at: new Date().toISOString(),
      }),
    });
  } else if (profile && !profile.canonical_email && canonicalEmail) {
    await sbFetchRaw(env, `/rest/v1/users?id=eq.${encodeURIComponent(userId)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        canonical_email: canonicalEmail,
        updated_at: new Date().toISOString(),
      }),
    });
  }

  let balance: number | null = null;
  if (isLifetime) {
    const credits = await sbFetch<CreditsRow[]>(
      env,
      `/rest/v1/credits?user_id=eq.${encodeURIComponent(userId)}&select=user_id,balance,monthly_allowance`
    );
    balance = credits?.[0]?.balance ?? null;
  } else {
    const credits = await sbFetch<CreditsRow[]>(
      env,
      `/rest/v1/credits?user_id=eq.${encodeURIComponent(userId)}&select=user_id,balance,monthly_allowance`
    );
    if (credits?.[0]) {
      balance = credits[0].balance;
    } else if (canonicalEmail) {
      balance = await grantInitialFreeCredits(env, userId, canonicalEmail, ipHash);
    }
  }

  return {
    profile,
    canonicalEmail,
    plan: isLifetime ? "lifetime" : profile?.plan ?? "free",
    isLifetime,
    credits: balance,
  };
}

/* ---------- /api/me (protected) ---------- */
app.get("/api/me", auth, async (c) => {
  const userId = c.get("userId");
  const email = c.get("email");
  const ipHash = await hashClientIp(c.req.raw, c.env);
  const access = await resolveUserAccess(c.env, userId, email, ipHash);

  return c.json({
    ok: true,
    user: {
      id: userId,
      email: access.profile?.email ?? email,
      fullName: access.profile?.full_name ?? null,
      avatarUrl: access.profile?.avatar_url ?? null,
    },
    plan: access.plan,
    isLifetime: access.isLifetime,
    credits: access.credits,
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

const NonNegNum = z.coerce
  .number()
  .finite()
  .transform((n) => (n < 0 ? 0 : n));

const WordTimestampSchema = z.object({
  word: z.string(),
  start: NonNegNum,
  end: NonNegNum,
});

const SegmentRangeSchema = z.object({
  start: NonNegNum,
  end: NonNegNum,
});

const NormalizedWordSchema = z.object({
  index: z.coerce.number().int().nonnegative(),
  text: z.string(),
});

const CaptionLanguageSchema = z.enum(["auto", "en", "hinglish", "hi"]);
type CaptionLanguage = z.infer<typeof CaptionLanguageSchema>;

const DirectorVibeSchema = z.enum(["snappy", "clean", "cinematic", "calm"]);
type DirectorVibe = z.infer<typeof DirectorVibeSchema>;

const VideoArchetypeSchema = z.enum(["talking_head", "podcast_interview"]);
type VideoArchetype = z.infer<typeof VideoArchetypeSchema>;

const VideoFormatSchema = z.enum(["short", "long"]);
type VideoFormat = z.infer<typeof VideoFormatSchema>;

const VideoAspectSchema = z.enum(["portrait", "landscape", "square"]);
type VideoAspect = z.infer<typeof VideoAspectSchema>;

const CaptionTemplateIdSchema = z.enum([
  "raj_editorial",
  "podcast_broadcast",
  "hormozi_punch",
  "hinglish_bold",
  "studio_serif",
  "neon_pop",
  "docu_lower",
  "kinetic_split",
  "whisper_minimal",
  "news_contrast",
  "depth_behind",
  "kinetic_stage",
  "editorial_hierarchy",
  "luxury_serif_stack",
  "viral_impact_mix",
]);
type CaptionTemplateId = z.infer<typeof CaptionTemplateIdSchema>;

const MotionThemeIdSchema = z.enum([
  "editorial_cream",
  "studio_white",
  "midnight_slate",
  "cinema_noir",
  // Legacy IDs accepted for backwards compatibility
  "paper_ink",
  "dark_glass",
  "broadcast_white",
  "vibrant_creator",
  "minimal_slate",
  "studio_gold",
  "neon_editorial",
]);
type MotionThemeId = z.infer<typeof MotionThemeIdSchema>;

const MotionGraphicKindSchema = z.enum([
  "dot_grid",
  "dot_matrix",
  "stat_counter",
  "quote_card",
  "numbered_steps",
  "timeline_step",
  "lower_third",
  "speaker_intro",
  "chapter_slate",
  "split_compare",
  "before_after",
  "line_chart",
  "bar_chart",
  "side_element",
  "behind_wave",
  "callout_pill",
]);

const MotionChartPointSchema = z.object({
  label: z.string(),
  value: z.coerce.number().finite(),
  highlight: z.boolean().nullable().optional().transform((v) => v ?? undefined),
});

const MotionGraphicItemSchema = z.object({
  id: z.string().optional(),
  kind: MotionGraphicKindSchema.catch("callout_pill"),
  theme: MotionThemeIdSchema.catch("editorial_cream"),
  start: NonNegNum,
  end: NonNegNum,
  title: z.string(),
  subtitle: z.string().nullable().optional().transform((v) => v ?? undefined),
  value: z.coerce.number().finite().nullable().optional().transform((v) => (typeof v === "number" ? v : undefined)),
  fromValue: z.coerce.number().finite().nullable().optional().transform((v) => (typeof v === "number" ? v : undefined)),
  unit: z.string().nullable().optional().transform((v) => v ?? undefined),
  items: z
    .array(
      z.object({
        label: z.string(),
        value: z.string().nullable().optional().transform((v) => v ?? undefined),
      })
    )
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  steps: z
    .array(z.string())
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  chartData: z
    .array(MotionChartPointSchema)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  beforeText: z.string().nullable().optional().transform((v) => v ?? undefined),
  afterText: z.string().nullable().optional().transform((v) => v ?? undefined),
  position: z
    .enum(["top", "center", "bottom", "overlay"])
    .nullable()
    .optional()
    .transform((v) => v ?? undefined),
  displayMode: z
    .enum(["cutaway", "spotlight", "overlay", "behind"])
    .nullable()
    .optional()
    .transform((v) => v ?? undefined),
  side: z
    .enum(["left", "right"])
    .nullable()
    .optional()
    .transform((v) => v ?? undefined),
  x: z.coerce.number().finite().min(0).max(1).nullable().optional().transform((v) => (typeof v === "number" ? v : undefined)),
  y: z.coerce.number().finite().min(0).max(1).nullable().optional().transform((v) => (typeof v === "number" ? v : undefined)),
});
type MotionGraphicItem = z.infer<typeof MotionGraphicItemSchema>;

const PrecomputedTranscriptSchema = z.object({
  text: z.string().max(160_000),
  language: z.string().max(24).optional(),
  words: z.array(WordTimestampSchema).min(1).max(8000),
});

const TelemetryInputSchema = z.object({
  duration: NonNegNum.optional(),
  energyPeaks: z
    .array(
      z.object({
        time: NonNegNum,
        intensity: z.coerce.number().finite().transform((n) => Math.max(0, Math.min(1, n))),
      })
    )
    .max(20)
    .optional(),
  silenceGaps: z
    .array(
      z.object({
        start: NonNegNum,
        end: NonNegNum,
      })
    )
    .max(80)
    .optional(),
  motionResets: z.array(NonNegNum).max(20).optional(),
});
type TelemetryInput = z.infer<typeof TelemetryInputSchema>;

const MAX_CONTACT_SHEET_BASE64_CHARS = 220_000;
const BASE64_PATTERN = /^[A-Za-z0-9+/=]+$/;

const VideoEffectKindSchema = z.enum([
  "punch_zoom",
  "flash_cut",
  "film_burn",
  "whip_blur",
  "vignette_focus",
  "rgb_snap",
]);

const VideoEffectItemSchema = z.object({
  id: z.string().optional(),
  kind: VideoEffectKindSchema.catch("punch_zoom"),
  start: NonNegNum,
  end: NonNegNum,
  intensity: z.coerce.number().finite().min(0.2).max(1).nullable().optional().transform((v) => v ?? 0.7),
  label: z.string().nullable().optional().transform((v) => v ?? ""),
});
type VideoEffectItem = z.infer<typeof VideoEffectItemSchema>;

const AIBlueprintSchema = z.object({
  keep_segments: z.array(SegmentRangeSchema).nullable().optional().transform((v) => v ?? []),
  removed_retakes: z
    .array(
      z.object({
        start: NonNegNum,
        end: NonNegNum,
        reason: z.string().nullable().optional().transform((v) => v ?? undefined),
      })
    )
    .nullable()
    .optional()
    .transform((v) => v ?? []),
  removed_fillers: z
    .array(
      z.object({
        start: NonNegNum,
        end: NonNegNum,
        text: z.string(),
      })
    )
    .nullable()
    .optional()
    .transform((v) => v ?? []),
  captions: z
    .array(
      z.object({
        start: NonNegNum,
        end: NonNegNum,
        text: z.string(),
        words: z.array(WordTimestampSchema).nullable().optional().transform((v) => v ?? undefined),
      })
    )
    .nullable()
    .optional()
    .transform((v) => v ?? []),
  zoom_points: z
    .array(
      z.object({
        time: NonNegNum,
        scale: z.coerce
          .number()
          .finite()
          .transform((n) => Math.max(1.02, Math.min(1.5, n)))
          .default(1.12),
        duration: z.coerce
          .number()
          .finite()
          .transform((n) => Math.max(0.5, Math.min(15, n)))
          .default(2.0),
        reason: z.string().nullable().optional().transform((v) => v ?? undefined),
      })
    )
    .nullable()
    .optional()
    .transform((v) => v ?? []),
  hook_text: z.string().nullable().optional().transform((v) => v ?? ""),
  copy_pack: z
    .object({
      titles: z.array(z.string()).nullable().optional().transform((v) => v ?? []),
      caption: z.string().nullable().optional().transform((v) => v ?? ""),
      hashtags: z.array(z.string()).nullable().optional().transform((v) => v ?? []),
    })
    .nullable()
    .optional()
    .transform((v) => v ?? { titles: [], caption: "", hashtags: [] }),
  normalizedWords: z
    .array(NormalizedWordSchema)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  brollSuggestions: z
    .array(
      z.object({
        start: NonNegNum,
        end: NonNegNum,
        query: z.string(),
        reason: z.string().nullable().optional().transform((v) => v ?? undefined),
        layout: z.enum(["full", "card"]).nullable().optional().transform((v) => v ?? "full"),
      })
    )
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  detectedArchetype: VideoArchetypeSchema.catch("talking_head").optional(),
  detectedFormat: VideoFormatSchema.optional(),
  detectedAspect: VideoAspectSchema.optional(),
  recommendedCaptionStyle: CaptionTemplateIdSchema.catch("raj_editorial").optional(),
  recommendedMotionTheme: MotionThemeIdSchema.catch("editorial_cream").optional(),
  emphasisWords: z
    .array(z.string())
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  motionGraphics: z
    .array(MotionGraphicItemSchema)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  videoEffects: z
    .array(VideoEffectItemSchema)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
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
  // Strip reasoning tags (<think>...</think>) and markdown code fences before parsing
  const stripped = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/```(?:json)?\s*([\s\S]*?)```/gi, "$1")
    .trim();
  try {
    return JSON.parse(stripped);
  } catch {
    const start = stripped.indexOf("{");
    const end = stripped.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(stripped.slice(start, end + 1));
    }
    throw new Error("invalid_json");
  }
}

function buildCompactTranscript(words: WhisperWord[], segments: WhisperSegment[]): string {
  if (words.length > 0) {
    // Cap conservatively to protect LLM token budgets while covering long-form transcripts.
    // Include 0-based word index (#idx) so normalizedWords preserves exact timing alignment.
    const capped = words.slice(0, 3200);
    return capped
      .map((w, idx) => `[#${idx} ${w.start.toFixed(2)}-${w.end.toFixed(2)}] ${w.word.trim()}`)
      .join(" ");
  }
  return segments
    .slice(0, 500)
    .map((s) => `[${s.start.toFixed(2)}-${s.end.toFixed(2)}] ${s.text.trim()}`)
    .join("\n");
}

function getVibeGuidance(vibe: DirectorVibe): string {
  switch (vibe) {
    case "snappy":
      return "Vibe: SNAPPY — high-retention Reels/Shorts pacing, tight pauses (<= 0.25s), punchy 2-4 word captions, energetic zoom hits (scale 1.12-1.20).";
    case "clean":
      return "Vibe: CLEAN — crisp modern YouTube/creator pacing, natural pauses (<= 0.40s), clean 3-5 word captions, subtle zooms (scale 1.08-1.13).";
    case "cinematic":
      return "Vibe: CINEMATIC — intentional breathing room (<= 0.55s), minimal tasteful zooms (scale 1.06-1.10), composed storytelling captions.";
    case "calm":
      return "Vibe: CALM — relaxed podcast/explainer pacing, preserve comfortable breathing pauses (<= 0.65s), gentle rare zooms (scale 1.05-1.08).";
  }
}

function getCaptionLanguageRules(captionLanguage: CaptionLanguage, detectedLanguage?: string): string {
  switch (captionLanguage) {
    case "hinglish":
      return `CAPTION LANGUAGE LOCK (HINGLISH — STRICT):
- Output captions, hook_text, and normalizedWords STRICTLY in NATURAL ROMANIZED HINGLISH (Latin script) preserving the EXACT spoken Hindi + English words (e.g., "Aap kaun hain aur kya karte hain? Main ek startup founder hoon.").
- NEVER translate Hindi speech into pure English! Keep Hindi words like "aap", "kaun", "hain", "aur", "kya", "main", "ek", "yeh", "bhai", "dekho", "matlab", "ekdum", "yaar" in Romanized Hindi.
- NEVER output Devanagari script when Hinglish is selected.
- If the transcript contains Devanagari words or translated English phrases, include clean Romanized Hinglish replacements in "normalizedWords" with their exact 0-based [#index] values.`;
    case "hi":
      return `CAPTION LANGUAGE LOCK (HINDI):
- Output captions, hook_text, and normalizedWords in clean Devanagari script matching the spoken Hindi.
- NEVER translate Hindi speech into English.
- If any spoken Hindi words appear in Latin/garbled script, return corrected Devanagari replacements in "normalizedWords" with their exact 0-based [#index].`;
    case "en":
      return `CAPTION LANGUAGE LOCK (ENGLISH):
- Output captions, hook_text, and normalizedWords in clean, natural English.
- If minor transcription typos exist, you may provide cleaned text in "normalizedWords" using exact [#index] values.`;
    case "auto":
    default:
      return `CAPTION LANGUAGE LOCK (AUTO — detected: ${detectedLanguage ?? "auto"}):
- STRICTLY preserve the speaker's EXACT original spoken language and script.
- NEVER translate the speaker's language into English or any other language!
- Only provide "normalizedWords" for obvious transcription typos while preserving exact [#index] and language.`;
  }
}

function buildMasterPrompt(opts: {
  compactTranscript: string;
  durationSec: number;
  detectedLanguage?: string;
  captionLanguage: CaptionLanguage;
  vibe: DirectorVibe;
  videoFormat: VideoFormat;
  videoAspect?: VideoAspect;
  archetypeHint: "auto" | VideoArchetype;
  telemetry?: TelemetryInput;
  hasContactSheet: boolean;
}): string {
  const telemetryBlock = opts.telemetry
    ? `\nLOCAL SENSORY TELEMETRY (use for sharper cuts & zoom timing):\n${JSON.stringify({
        duration: opts.telemetry.duration ?? Number(opts.durationSec.toFixed(2)),
        energyPeaks: opts.telemetry.energyPeaks ?? [],
        silenceGaps: opts.telemetry.silenceGaps ?? [],
        motionResets: opts.telemetry.motionResets ?? [],
      })}\n`
    : "";

  const visualBlock = opts.hasContactSheet
    ? "\nVISUAL CONTACT SHEET: A 3x2 timestamped storyboard JPEG (6 evenly spaced frames with top-left time pills) is attached. Use framing, mic/desk/two-speaker cues, lighting, and posture together with energyPeaks and motionResets to classify the video archetype, pick the best caption style & motion theme, place zoom_points, and time cleaner retake cuts.\n"
    : "";

  const archetypeInstruction =
    opts.archetypeHint === "auto"
      ? `Classify "detectedArchetype" as strictly "talking_head" (solo direct-to-camera) OR "podcast_interview" (mic/desk/Q&A/2 speakers).`
      : `User explicitly selected archetype "${opts.archetypeHint}" — set "detectedArchetype" to "${opts.archetypeHint}".`;

  const dur = Math.max(1, opts.durationSec);
  const brollTarget = opts.videoFormat === "long" ? Math.max(8, Math.min(20, Math.round(dur / 28))) : 5;
  const motionTarget = opts.videoFormat === "long" ? Math.max(8, Math.min(18, Math.round(dur / 32))) : 5;
  const effectsTarget = opts.videoFormat === "long" ? Math.max(6, Math.min(14, Math.round(dur / 45))) : 5;

  // Build explicit balanced chapter windows (~35–45s each) so the AI never front-loads!
  let windowBlock = "";
  if (opts.videoFormat === "long" && dur > 120) {
    const winCount = Math.max(4, Math.min(12, Math.round(dur / 42)));
    const step = dur / winCount;
    const labels: string[] = [];
    for (let i = 0; i < winCount; i++) {
      const s = Math.round(i * step);
      const e = Math.round((i + 1) * step);
      labels.push(`[${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}–${Math.floor(e / 60)}:${String(e % 60).padStart(2, "0")}]`);
    }
    windowBlock = `\nTIMELINE COVERAGE WINDOWS (MANDATORY — spread B-Roll, Motion & Effects evenly across EVERY window from 0% to 95%, NEVER front-load into the first half!):\n${labels.join(" ")}\n`;
  }

  return `You are ZeroCut's multimodal AI video director specializing EXCLUSIVELY in two creator formats:
- "talking_head" (solo direct-to-camera creators, educators, founders)
- "podcast_interview" (studio podcasts, interviews, Q&A, two-speaker conversations)
Current clip: duration ${opts.durationSec.toFixed(2)}s, format "${opts.videoFormat}" (${opts.videoFormat === "long" ? ">120s long-form" : "<=120s short-form"}), aspect "${opts.videoAspect ?? "portrait"}", detected language: ${opts.detectedLanguage ?? "auto"}.

${getVibeGuidance(opts.vibe)}

${getCaptionLanguageRules(opts.captionLanguage, opts.detectedLanguage)}
${telemetryBlock}${visualBlock}${windowBlock}
DIRECTOR CLASSIFICATION & STYLING RULES:
- ${archetypeInstruction}
- "recommendedCaptionStyle": Pick the SINGLE best template ID from:
  "raj_editorial" | "podcast_broadcast" | "hormozi_punch" | "hinglish_bold" | "studio_serif" | "neon_pop" | "docu_lower" | "kinetic_split" | "whisper_minimal" | "news_contrast" | "depth_behind" | "kinetic_stage" | "editorial_hierarchy" | "luxury_serif_stack" | "viral_impact_mix"
- "recommendedMotionTheme": Pick the SINGLE best clean editorial theme ID from (default "editorial_cream", never dark orange):
  "editorial_cream" | "studio_white" | "midnight_slate" | "cinema_noir"
- "emphasisWords": Return 8-25 lowercase high-impact power words, stats, numbers, or emotional hook words VERBATIM from the transcript (~15-20% of key words). ZERO filler words.

EDITING RULES:
1. Fillers: Detect BOTH English fillers ("um", "uh", "erm", "hmm", "like", "you know", "I mean") AND Hinglish fillers ("matlab", "toh na", "basically", "arre", "yaar", "woh"). Mark filler spans in "removed_fillers".
2. Retakes (TRUE FALSE STARTS ONLY — ZERO false positives on stylistic repetition):
   - NEVER cut single-word or 2-word emphasis repeats ("very, very important", "no, no, no", "bahut, bahut bada", "suno, suno", "ekdum, ekdum", "bhai suno bhai suno") or fluent parallel clauses.
   - ONLY mark genuine aborted/stumbled false starts in "removed_retakes": speaker starts a clause (>= 2 words), aborts/stumbles (restart cue like "uh", "um", "sorry", "wait", "ek second", "nahi", "matlab", "actually" OR hesitation gap >= 0.28s), AND immediately restarts with >= 2 shared opening words delivering a cleaner, more complete take. Keep ONLY the final clean take. Never cut across speaker turns or > 12s gaps.
3. keep_segments: Return sorted, non-overlapping [start, end] spans inside [0, ${opts.durationSec.toFixed(2)}] that remain after removing retakes and fillers. Cross-check silenceGaps and motionResets so cuts land cleanly.
4. captions: Short punchy creator captions covering the kept speech, with accurate word-level timestamps copied from the transcript and strictly obeying the CAPTION LANGUAGE LOCK above.
5. zoom_points: 2-6 punch-in zoom moments aligned to energyPeaks, visual framing cues, hooks, numbers, or emphasis words.
6. hook_text: One bold 5-9 word on-screen opening hook matching the caption language lock.
7. copy_pack: 3 viral titles, 1 tight social caption, and 5-8 relevant hashtags (no duplicates).
8. normalizedWords (optional): Only include words that need script normalization or typo fixes, referencing their exact 0-based [#index] from the transcript. Omit or return [] if none needed.
9. brollSuggestions: Suggest ${opts.videoFormat === "long" ? `${Math.max(8, brollTarget - 2)}-${Math.min(20, brollTarget + 2)}` : "4-6"} hyper-specific, evenly spaced B-roll cutaway slots spanning 0% to 95% of the ENTIRE video (2.5-4.5s each, NEVER in the first 2s, NEVER front-load into the first half, NEVER overlap removed_retakes, silenceGaps, OR full-screen motionGraphics cutaways!).
   - EVERY query MUST be a concrete, visual, filmable 2-4 word ENGLISH phrase tied strictly to the exact noun/action spoken at that timestamp (e.g. "software developer coding laptop", "indian founder office presentation", "crm analytics dashboard screen", "farmers using smartphone field").
   - FORBID vague abstract single words like "success", "future", "growth", "business", "technology" alone! Default "layout" to "full".
10. motionGraphics: Compose ${opts.videoFormat === "long" ? `${Math.max(8, motionTarget - 2)}-${motionTarget + 2} mixed living multi-layer` : "4-6 mixed living multi-layer"} editorial motion layers EVENLY spanning from start to end of the video (STRICTLY >= 35% of cards MUST sit in the second half >50% of duration!). STRICTLY grounded in spoken transcript facts (ZERO invented stats, numbers, or names!). CAREFULLY double-check speaker self-introduction names (Indian & global founder names, company names) using phonetic context so Spotlight titles are spelled accurately (e.g. "Om Prakash" / "Omprakash", NEVER mangled like "OMRAKAS"). Duration 2.6-6.5s each, start >= 1.5s, space FULL-SCREEN cutaways at least 10s apart (living overlays "side_element" and "behind_wave" may interleave between cutaways!), NO overlap with removed_retakes or silenceGaps:
   - Mix living layers with cutaways so the video feels alive: include "speaker_intro", multiple "side_element" slide-in callouts, and "behind_wave" depth-wave emphasis moments across BOTH halves of the video.
   - Career path / story progression / steps -> "timeline_step" with steps: ["Developer", "Tech Architect", "Founder"]
   - Contrast / myth vs reality / old vs new -> "before_after" with beforeText + afterText
   - Multi-point growth / trajectory mentioned -> "line_chart" with chartData: [{ label, value, highlight? }]
   - Comparing 2-5 spoken numbers -> "bar_chart" with chartData: [{ label, value, highlight? }]
   - Single big number / milestone / money -> "stat_counter" (value, optional fromValue, unit — ALWAYS include a space for word units like "Years", "People", e.g., value: 15, unit: "Years", never "15Years")
   - Percentages / ratios / retention -> "dot_matrix" (value: 1..100, unit: "%")
   - Punchy quotable line -> "quote_card"
   - Speaker / podcast intro (1st card when appropriate) -> "speaker_intro" (title: name, subtitle: role, displayMode: "spotlight")
   - Live slide-in callout beside active speaker (never hides video!) -> "side_element" (title, subtitle: "MENTIONED" | "TOOL" | "METRIC" | "INSIGHT", optional value + unit, side: "left" | "right", displayMode: "overlay")
   - Animated glowing waves sweeping BEHIND the speaker during peak emphasis -> "behind_wave" (title: short label, displayMode: "behind")
   - Major topic transitions in long videos -> "chapter_slate"
   - Short contextual entity callouts -> "callout_pill"
11. videoEffects: Automatically place ${opts.videoFormat === "long" ? `${Math.max(6, effectsTarget - 2)}-${effectsTarget + 2} tasteful, non-overlapping` : "4-6 tasteful, non-overlapping"} effects & transitions evenly across the ENTIRE video (NEVER spam overlapping effects):
   - Key hook or punchline -> "punch_zoom" (duration 0.9-1.6s, intensity 0.65-0.85)
   - Big reveal / topic cut -> "flash_cut" (duration 0.16-0.24s, intensity 0.6-0.8)
   - Major chapter transition -> "film_burn" (duration 0.5-0.8s, intensity 0.55-0.75)
   - Camera angle / energetic shift -> "whip_blur" (duration 0.28-0.4s, intensity 0.55-0.75)
   - Emotional / important quote -> "vignette_focus" (duration 1.8-3.0s, intensity 0.5-0.7)
   - Tech / surprising moment -> "rgb_snap" (duration 0.16-0.24s, intensity 0.55-0.75)

Return STRICT JSON ONLY matching this exact schema (no markdown fences, no commentary):
{
  "detectedArchetype": "talking_head" | "podcast_interview",
  "detectedFormat": "${opts.videoFormat}",
  "recommendedCaptionStyle": string,
  "recommendedMotionTheme": string,
  "emphasisWords": [string],
  "keep_segments": [{ "start": number, "end": number }],
  "removed_retakes": [{ "start": number, "end": number, "reason": string }],
  "removed_fillers": [{ "start": number, "end": number, "text": string }],
  "captions": [{ "start": number, "end": number, "text": string, "words": [{ "word": string, "start": number, "end": number }] }],
  "zoom_points": [{ "time": number, "scale": number, "duration": number, "reason": string }],
  "hook_text": string,
  "copy_pack": { "titles": [string], "caption": string, "hashtags": [string] },
  "normalizedWords": [{ "index": number, "text": string }],
  "brollSuggestions": [{ "start": number, "end": number, "query": string, "reason": string, "layout": "full" }],
  "motionGraphics": [{ "id": string, "kind": string, "theme": string, "start": number, "end": number, "title": string, "subtitle": string, "value": number, "fromValue": number, "unit": string, "steps": [string], "chartData": [{ "label": string, "value": number, "highlight": boolean }], "beforeText": string, "afterText": string, "items": [{ "label": string, "value": string }], "position": "top" | "center" | "bottom" | "overlay", "displayMode": "cutaway" | "spotlight" | "overlay" | "behind", "side": "left" | "right" }],
  "videoEffects": [{ "id": string, "kind": "punch_zoom" | "flash_cut" | "film_burn" | "whip_blur" | "vignette_focus" | "rgb_snap", "start": number, "end": number, "intensity": number, "label": string }]
}

TRANSCRIPT:
${opts.compactTranscript}`;
}

/** Strip any potential key/token fragments and collapse whitespace for safe logging. */
function safeErrorSnippet(raw: string): string {
  return raw
    .replace(/(gsk_|AIza|sk-or-|sb_)[A-Za-z0-9_-]+/g, "[REDACTED]")
    .replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);
}

async function readSafeErrorBody(res: Response): Promise<string> {
  try {
    const txt = await res.text();
    try {
      const json = JSON.parse(txt) as { error?: { message?: string } | string; message?: string };
      const msg =
        typeof json.error === "string"
          ? json.error
          : typeof json.error?.message === "string"
            ? json.error.message
            : typeof json.message === "string"
              ? json.message
              : txt;
      return safeErrorSnippet(msg);
    } catch {
      return safeErrorSnippet(txt);
    }
  } catch {
    return "unreadable_body";
  }
}

async function runGroqWhisper(
  groqKey: string,
  audio: Blob,
  fileName: string,
  captionLanguage: CaptionLanguage,
  legacyLanguage?: string,
  model = "whisper-large-v3-turbo"
): Promise<WhisperResult> {
  const bytes = await audio.arrayBuffer();
  const safeBlob = new Blob([bytes], { type: audio.type || "audio/wav" });
  const form = new FormData();
  form.append("file", safeBlob, fileName || "audio.wav");
  form.append("model", model);
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  form.append("timestamp_granularities[]", "segment");

  // Strictly use /audio/transcriptions (never /audio/translations).
  if (captionLanguage === "en") {
    form.append("language", "en");
  } else if (captionLanguage === "hi") {
    form.append("language", "hi");
  } else if (captionLanguage === "hinglish") {
    // Omit language so Whisper doesn't force English translation; strongly guide Romanized Hinglish via prompt.
    form.append(
      "prompt",
      "Aap kaun hain aur kya karte hain? Main ek startup founder hoon, yeh mera product hai."
    );
  } else if (legacyLanguage && legacyLanguage !== "auto") {
    form.append("language", legacyLanguage);
  }

  const res = await fetchWithTimeout(
    "https://api.groq.com/openai/v1/audio/transcriptions",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${groqKey}` },
      body: form,
    },
    STT_TIMEOUT_MS,
    "groq-whisper"
  );

  if (!res.ok) {
    const detail = await readSafeErrorBody(res);
    console.error(JSON.stringify({ event: "provider_error", provider: "groq-whisper", status: res.status, detail }));
    throw new Error(`groq-whisper:${res.status}`);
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

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function buildSegmentsFromWords(words: WhisperWord[]): WhisperSegment[] {
  const segments: WhisperSegment[] = [];
  let buf: WhisperWord[] = [];
  const flush = () => {
    if (buf.length === 0) return;
    segments.push({
      start: buf[0].start,
      end: Math.max(buf[0].start, buf[buf.length - 1].end),
      text: buf.map((w) => w.word).join(" ").trim(),
    });
    buf = [];
  };
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (buf.length > 0 && w.start - buf[buf.length - 1].end > 0.8) flush();
    buf.push(w);
    if (buf.length >= 12 || /[.!?।]$/.test(w.word)) flush();
  }
  flush();
  return segments;
}

async function runDeepgramNova3(
  deepgramKey: string,
  audio: Blob,
  captionLanguage: CaptionLanguage
): Promise<WhisperResult> {
  const dgLang = captionLanguage === "en" ? "en" : captionLanguage === "hi" ? "hi" : "multi";
  const url = `https://api.deepgram.com/v1/listen?model=nova-3&smart_format=true&punctuate=true&language=${dgLang}`;
  const bytes = await audio.arrayBuffer();

  const res = await fetchWithTimeout(
    url,
    {
      method: "POST",
      headers: {
        Authorization: `Token ${deepgramKey}`,
        "Content-Type": audio.type || "audio/wav",
      },
      body: bytes,
    },
    STT_TIMEOUT_MS,
    "deepgram-nova-3"
  );

  if (!res.ok) {
    const detail = await readSafeErrorBody(res);
    console.error(JSON.stringify({ event: "provider_error", provider: "deepgram-nova-3", status: res.status, detail }));
    throw new Error(`deepgram-nova-3:${res.status}`);
  }

  const raw = (await res.json()) as {
    metadata?: { duration?: number };
    results?: {
      channels?: Array<{
        detected_language?: string;
        alternatives?: Array<{
          transcript?: string;
          words?: Array<{ word?: string; punctuated_word?: string; start?: number; end?: number }>;
        }>;
      }>;
    };
  };

  const ch = raw.results?.channels?.[0];
  const alt = ch?.alternatives?.[0];
  const words: WhisperWord[] = (alt?.words ?? [])
    .map((w) => {
      const text = (w.punctuated_word ?? w.word ?? "").trim();
      const start = typeof w.start === "number" ? Math.max(0, w.start) : 0;
      const end = typeof w.end === "number" ? Math.max(start, w.end) : start;
      return { word: text, start, end };
    })
    .filter((w) => w.word.length > 0);

  const segments = buildSegmentsFromWords(words);
  const inferredDuration =
    typeof raw.metadata?.duration === "number" && raw.metadata.duration > 0
      ? raw.metadata.duration
      : words[words.length - 1]?.end ?? 0;

  return {
    duration: inferredDuration,
    language: ch?.detected_language ?? (dgLang === "multi" ? undefined : dgLang),
    text: (alt?.transcript ?? "").trim() || words.map((w) => w.word).join(" "),
    words,
    segments,
  };
}

async function runWorkersAiWhisper(
  ai: NonNullable<Bindings["AI"]>,
  audio: Blob,
  captionLanguage: CaptionLanguage
): Promise<WhisperResult> {
  const bytes = new Uint8Array(await audio.arrayBuffer());
  const input: Record<string, unknown> = { audio: bytesToBase64(bytes) };
  if (captionLanguage === "en") input.language = "en";
  else if (captionLanguage === "hi") input.language = "hi";

  let timer: ReturnType<typeof setTimeout> | undefined;
  const raw = (await Promise.race([
    ai.run("@cf/openai/whisper-large-v3-turbo", input),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("cf-ai-whisper:timeout")), STT_TIMEOUT_MS);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  })) as {
    text?: string;
    words?: Array<{ word?: string; start?: number; end?: number }>;
    segments?: Array<{ start?: number; end?: number; text?: string }>;
    vtt?: string;
  };

  let words: WhisperWord[] = (raw.words ?? [])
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

  // Evenly interpolate word timestamps across segments when only segment timestamps are returned
  if (words.length === 0 && segments.length > 0) {
    for (const seg of segments) {
      const toks = seg.text.split(/\s+/).filter(Boolean);
      if (toks.length === 0) continue;
      const dur = Math.max(0.2, seg.end - seg.start);
      const step = dur / toks.length;
      for (let i = 0; i < toks.length; i++) {
        words.push({
          word: toks[i],
          start: Math.round((seg.start + i * step) * 1000) / 1000,
          end: Math.round((seg.start + (i + 1) * step) * 1000) / 1000,
        });
      }
    }
  }

  const inferredDuration =
    segments[segments.length - 1]?.end ?? words[words.length - 1]?.end ?? 0;

  return {
    duration: inferredDuration,
    language: captionLanguage === "auto" || captionLanguage === "hinglish" ? undefined : captionLanguage,
    text: (raw.text ?? "").trim() || words.map((w) => w.word).join(" "),
    words,
    segments: segments.length > 0 ? segments : buildSegmentsFromWords(words),
  };
}

async function runFireworksWhisper(
  apiKey: string,
  audio: Blob,
  fileName: string,
  captionLanguage: CaptionLanguage
): Promise<WhisperResult> {
  const bytes = await audio.arrayBuffer();
  const safeBlob = new Blob([bytes], { type: audio.type || "audio/wav" });
  const form = new FormData();
  form.append("file", safeBlob, fileName || "audio.wav");
  form.append("model", "whisper-v3");
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  if (captionLanguage === "en") form.append("language", "en");
  else if (captionLanguage === "hi") form.append("language", "hi");

  const res = await fetchWithTimeout(
    "https://audio-prod.us-virginia-1.direct.fireworks.ai/v1/audio/transcriptions",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
    },
    STT_TIMEOUT_MS,
    "fireworks-whisper"
  );
  if (!res.ok) {
    const detail = await readSafeErrorBody(res);
    console.error(JSON.stringify({ event: "provider_error", provider: "fireworks-whisper", status: res.status, detail }));
    const retryAfter = Number(res.headers.get("Retry-After") ?? "0") || undefined;
    tripCircuit("fireworks-whisper", `fireworks-whisper:${res.status}`, retryAfter);
    throw new Error(`fireworks-whisper:${res.status}`);
  }
  const raw = (await res.json()) as {
    duration?: number;
    language?: string;
    text?: string;
    words?: Array<{ word?: string; start?: number; end?: number }>;
  };
  const words: WhisperWord[] = (raw.words ?? [])
    .filter((w) => typeof w.word === "string" && typeof w.start === "number" && typeof w.end === "number")
    .map((w) => ({ word: w.word!.trim(), start: Math.max(0, w.start!), end: Math.max(w.start!, w.end!) }))
    .filter((w) => w.word.length > 0);
  return {
    duration: typeof raw.duration === "number" ? raw.duration : words[words.length - 1]?.end ?? 0,
    language: raw.language,
    text: (raw.text ?? "").trim(),
    words,
    segments: buildSegmentsFromWords(words),
  };
}

/** 5-tier auto-failover STT w/ circuit-breaker: Groq turbo -> Groq v3 -> Deepgram Nova-3 -> Fireworks -> CF AI. */
async function transcribeWithFailover(params: {
  groqKey: string | null;
  deepgramKey: string | null;
  fireworksKey?: string | null;
  aiBinding?: Bindings["AI"];
  audio: Blob;
  fileName: string;
  captionLanguage: CaptionLanguage;
  legacyLanguage?: string;
}): Promise<WhisperResult & { sttProvider: string }> {
  const errors: string[] = [];

  const sttSteps: Array<{ id: string; run: () => Promise<WhisperResult> }> = [];
  if (params.groqKey) {
    const gk = params.groqKey;
    sttSteps.push({
      id: "groq-whisper-turbo",
      run: () => runGroqWhisper(gk, params.audio, params.fileName, params.captionLanguage, params.legacyLanguage, "whisper-large-v3-turbo"),
    });
    sttSteps.push({
      id: "groq-whisper-v3",
      run: () => runGroqWhisper(gk, params.audio, params.fileName, params.captionLanguage, params.legacyLanguage, "whisper-large-v3"),
    });
  }
  if (params.deepgramKey) {
    const dk = params.deepgramKey;
    sttSteps.push({
      id: "deepgram-nova-3",
      run: () => runDeepgramNova3(dk, params.audio, params.captionLanguage),
    });
  }
  if (params.fireworksKey) {
    const fk = params.fireworksKey;
    sttSteps.push({
      id: "fireworks-whisper",
      run: () => runFireworksWhisper(fk, params.audio, params.fileName, params.captionLanguage),
    });
  }
  if (params.aiBinding) {
    const ab = params.aiBinding;
    sttSteps.push({
      id: "cf-ai-whisper",
      run: () => runWorkersAiWhisper(ab, params.audio, params.captionLanguage),
    });
  }

  for (const step of sttSteps) {
    if (isCircuitOpen(step.id)) {
      errors.push(`${step.id}:cooling_down`);
      continue;
    }
    try {
      const res = await step.run();
      if (res.words.length > 0) {
        return { ...res, sttProvider: step.id };
      }
      errors.push(`${step.id}:empty_words`);
      console.warn(JSON.stringify({ event: "stt_failover", from: step.id, reason: "empty_words" }));
    } catch (e) {
      const msg = e instanceof Error ? e.message : "error";
      errors.push(msg);
      tripCircuit(step.id, msg);
      console.warn(JSON.stringify({ event: "stt_failover", from: step.id, reason: msg }));
    }
  }

  throw new Error(errors.join(" | ") || "no_stt_providers_configured");
}

async function callGemini(
  apiKey: string,
  model: string,
  prompt: string,
  contactSheetBase64?: string
): Promise<AIBlueprint> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
    { text: prompt },
  ];
  if (contactSheetBase64) {
    parts.push({
      inlineData: {
        mimeType: "image/jpeg",
        data: contactSheetBase64,
      },
    });
  }
  const reqBody = JSON.stringify({
    contents: [{ role: "user", parts }],
    generationConfig: {
      responseMimeType: "application/json",
      temperature: 0.2,
    },
  });

  let res = await fetchWithTimeout(
    url,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: reqBody,
    },
    LLM_TIMEOUT_MS,
    model
  );

  // Smart single retry on transient Gemini 503 overload or 429 throttle
  if (res.status === 503 || res.status === 429) {
    await new Promise((r) => setTimeout(r, 900));
    res = await fetchWithTimeout(
      url,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: reqBody,
      },
      LLM_TIMEOUT_MS,
      model
    );
  }

  if (!res.ok) {
    const detail = await readSafeErrorBody(res);
    console.error(JSON.stringify({ event: "provider_error", provider: model, status: res.status, detail }));
    throw new Error(`${model}:${res.status}`);
  }
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error(`${model}:empty`);
  }
  try {
    return AIBlueprintSchema.parse(extractJsonObject(text));
  } catch (e) {
    const detail = safeErrorSnippet(e instanceof Error ? e.message : "schema_error");
    console.error(JSON.stringify({ event: "provider_schema_error", provider: model, detail }));
    throw new Error(`${model}:invalid_schema`);
  }
}

async function callOpenAICompatible(
  providerTag: string,
  url: string,
  apiKey: string,
  model: string,
  prompt: string,
  extraHeaders?: Record<string, string>,
  isGroq = false
): Promise<AIBlueprint> {
  const send = async (useResponseFormat: boolean) => {
    const body: Record<string, unknown> = {
      model,
      temperature: 0.2,
      messages: [
        { role: "system", content: "You output strict JSON blueprints only." },
        { role: "user", content: prompt },
      ],
    };
    if (isGroq) {
      body.max_completion_tokens = 4096;
    }
    if (useResponseFormat) {
      body.response_format = { type: "json_object" };
    }
    return fetchWithTimeout(
      url,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          ...(extraHeaders ?? {}),
        },
        body: JSON.stringify(body),
      },
      LLM_TIMEOUT_MS,
      providerTag
    );
  };

  let res = await send(true);

  // If Groq rejects response_format: json_object with HTTP 400, retry once without it
  if (isGroq && res.status === 400) {
    const firstDetail = await readSafeErrorBody(res);
    console.warn(JSON.stringify({ event: "groq_retry_no_response_format", provider: providerTag, detail: firstDetail }));
    res = await send(false);
  }

  if (!res.ok) {
    const detail = await readSafeErrorBody(res);
    console.error(JSON.stringify({ event: "provider_error", provider: providerTag, status: res.status, detail }));
    throw new Error(`${providerTag}:${res.status}`);
  }
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new Error(`${providerTag}:empty`);
  try {
    return AIBlueprintSchema.parse(extractJsonObject(text));
  } catch (e) {
    const detail = safeErrorSnippet(e instanceof Error ? e.message : "schema_error");
    console.error(JSON.stringify({ event: "provider_schema_error", provider: providerTag, detail }));
    throw new Error(`${providerTag}:invalid_schema`);
  }
}

const GROQ_NON_CHAT_RE = /whisper|guard|orpheus|tts|safeguard|embed|vision|audio|playai|compound/i;

/** Query Groq's active /models list (cached 6h in caches.default) to self-heal model renames. */
async function discoverActiveGroqModel(
  groqKey: string,
  triedModels: Set<string>,
  waitUntil?: (p: Promise<unknown>) => void
): Promise<string | null> {
  const cacheReq = new Request("https://groq-models-cache.zerocut.internal/v1/models", { method: "GET" });
  const cache = caches.default;
  let models: string[] = [];

  const hit = await cache.match(cacheReq);
  if (hit) {
    try {
      const parsed = (await hit.json()) as { ids?: string[] };
      if (Array.isArray(parsed.ids)) models = parsed.ids;
    } catch {
      /* ignore corrupt cache */
    }
  }

  if (models.length === 0) {
    try {
      const res = await fetchWithTimeout(
        "https://api.groq.com/openai/v1/models",
        { headers: { Authorization: `Bearer ${groqKey}` } },
        5_000,
        "groq-models"
      );
      if (!res.ok) return null;
      const data = (await res.json()) as { data?: Array<{ id?: string; active?: boolean }> };
      models = (data.data ?? [])
        .filter((m) => typeof m.id === "string" && m.id.length > 0 && m.active !== false && !GROQ_NON_CHAT_RE.test(m.id))
        .map((m) => m.id!);
      if (models.length > 0) {
        const cacheResp = new Response(JSON.stringify({ ids: models }), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": "public, max-age=21600",
          },
        });
        if (waitUntil) waitUntil(cache.put(cacheReq, cacheResp));
      }
    } catch {
      return null;
    }
  }

  return models.find((id) => !triedModels.has(id)) ?? null;
}

const FILLER_STOPWORDS = new Set([
  "um", "uh", "erm", "hmm", "mmm", "like", "you", "know", "the", "and", "but",
  "for", "that", "this", "with", "are", "was", "were", "have", "has", "had",
  "matlab", "arre", "yaar", "woh", "toh", "hai", "hain", "aur", "mein", "bhi",
]);

function sanitizeEmphasisWords(raw: string[] | undefined): string[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of raw) {
    const clean = w.trim().toLowerCase().replace(/^[^a-z0-9\u0900-\u097f%₹$]+|[^a-z0-9\u0900-\u097f%₹$+]+$/gi, "");
    if (clean.length < 2 || FILLER_STOPWORDS.has(clean) || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 25) break;
  }
  return out;
}

function sanitizeMotionGraphics(
  raw: MotionGraphicItem[] | undefined,
  opts: {
    maxDur: number;
    format: VideoFormat;
    defaultTheme: MotionThemeId;
    retakes: Array<{ start: number; end: number }>;
    silenceGaps: Array<{ start: number; end: number }>;
  }
): MotionGraphicItem[] {
  if (!Array.isArray(raw) || raw.length === 0 || opts.maxDur < 3.7) return [];
  const cap = opts.format === "long" ? Math.max(10, Math.min(18, Math.round(opts.maxDur / 30))) : 6;
  const blocked = [...opts.retakes, ...opts.silenceGaps];

  const sorted = raw
    .map((m, idx) => {
      const title = (m.title ?? "").trim().slice(0, 60);
      if (!title) return null;
      const start = Math.max(1.5, Math.min(opts.maxDur - 2.2, m.start));
      const rawDur = Math.max(2.2, Math.min(7.0, m.end - start));
      const end = Math.min(opts.maxDur, start + rawDur);
      if (end - start < 2.2) return null;
      const safeItems = m.items
        ?.map((it) => ({
          label: it.label.trim().slice(0, 48),
          value: it.value?.trim().slice(0, 24) || undefined,
        }))
        .filter((it) => it.label.length > 0)
        .slice(0, 4);
      const safeValue =
        (m.kind === "dot_grid" || m.kind === "dot_matrix") && typeof m.value === "number"
          ? Math.max(1, Math.min(100, Math.round(m.value)))
          : m.value;
      const safeSteps = m.steps
        ?.map((s) => s.trim().slice(0, 40))
        .filter((s) => s.length > 0)
        .slice(0, 5);
      const safeChartData = m.chartData
        ?.map((pt) => ({
          label: pt.label.trim().slice(0, 16),
          value: Math.max(0, pt.value),
          highlight: pt.highlight,
        }))
        .filter((pt) => pt.label.length > 0)
        .slice(0, 7);

      return {
        id: m.id?.trim() || `mg-${idx + 1}`,
        kind: m.kind,
        theme: m.theme || opts.defaultTheme,
        start: Math.round(start * 100) / 100,
        end: Math.round(end * 100) / 100,
        title,
        subtitle: m.subtitle?.trim().slice(0, 90) || undefined,
        value: safeValue,
        fromValue: m.fromValue,
        unit: m.unit?.trim().slice(0, 16) || undefined,
        steps: safeSteps && safeSteps.length >= 2 ? safeSteps : undefined,
        chartData: safeChartData && safeChartData.length >= 2 ? safeChartData : undefined,
        beforeText: m.beforeText?.trim().slice(0, 64) || undefined,
        afterText: m.afterText?.trim().slice(0, 64) || undefined,
        items: safeItems && safeItems.length > 0 ? safeItems : undefined,
        position: m.position,
        displayMode: m.displayMode,
        side: m.side,
        x: m.x,
        y: m.y,
      } satisfies MotionGraphicItem;
    })
    .filter((m): m is NonNullable<typeof m> => m !== null)
    .sort((a, b) => a.start - b.start);

  const kept: MotionGraphicItem[] = [];
  const minGapSec = opts.format === "long" ? 10 : 0.2;
  const isFullCutawayKind = (it: MotionGraphicItem) => {
    if (it.displayMode === "overlay" || it.displayMode === "behind" || it.displayMode === "spotlight") {
      return false;
    }
    return (
      it.kind !== "callout_pill" &&
      it.kind !== "side_element" &&
      it.kind !== "behind_wave" &&
      it.kind !== "speaker_intro" &&
      it.kind !== "lower_third"
    );
  };
  for (const item of sorted) {
    if (kept.length >= cap) break;
    // Skip items overlapping retakes, silence gaps, or cutaways spaced <10s apart on long videos
    if (blocked.some((b) => item.start < b.end && item.end > b.start)) continue;
    const isFullCutaway = isFullCutawayKind(item);
    if (
      kept.some((k) => {
        const kFull = isFullCutawayKind(k);
        const pad = isFullCutaway && kFull ? minGapSec : 0.15;
        return item.start < k.end + pad && item.end > k.start - pad;
      })
    ) {
      continue;
    }
    kept.push(item);
  }
  return kept;
}

const EFFECT_LABELS: Record<VideoEffectItem["kind"], string> = {
  punch_zoom: "Punch Zoom",
  flash_cut: "Flash Cut",
  film_burn: "Film Burn",
  whip_blur: "Whip Blur",
  vignette_focus: "Vignette Focus",
  rgb_snap: "RGB Snap",
};

function sanitizeVideoEffects(
  raw: VideoEffectItem[] | undefined,
  maxDur: number,
  format: VideoFormat
): VideoEffectItem[] {
  if (!Array.isArray(raw) || raw.length === 0 || maxDur < 2) return [];
  const cap = format === "long" ? 12 : 6;
  const cleaned = raw
    .map((ef, idx) => {
      const start = Math.max(0.2, Math.min(maxDur - 0.25, ef.start));
      const minD = ef.kind === "flash_cut" || ef.kind === "rgb_snap" ? 0.14 : 0.25;
      const maxD = ef.kind === "vignette_focus" ? 3.5 : ef.kind === "punch_zoom" ? 1.8 : 0.9;
      const dur = Math.max(minD, Math.min(maxD, ef.end - start));
      const end = Math.min(maxDur, start + dur);
      if (end <= start + 0.1) return null;
      return {
        id: ef.id?.trim() || `ef-${idx + 1}`,
        kind: ef.kind,
        start: Math.round(start * 100) / 100,
        end: Math.round(end * 100) / 100,
        intensity: Math.max(0.2, Math.min(1, ef.intensity ?? 0.7)),
        label: ef.label?.trim().slice(0, 42) || EFFECT_LABELS[ef.kind],
      } satisfies VideoEffectItem;
    })
    .filter((ef): ef is NonNullable<typeof ef> => ef !== null)
    .sort((a, b) => a.start - b.start);

  const kept: VideoEffectItem[] = [];
  for (const ef of cleaned) {
    if (kept.length >= cap) break;
    // Prevent overlapping spam — keep >= 1.2s breathing space
    if (kept.some((k) => ef.start < k.end + 1.2 && ef.end > k.start - 1.2)) continue;
    kept.push(ef);
  }
  return kept;
}

function buildDeterministicFallbackBlueprint(
  audioSec: number,
  telemetry?: TelemetryInput,
  videoAspect?: VideoAspect,
  archetypeHint: "auto" | VideoArchetype = "auto"
): AIBlueprint {
  const maxDur = Math.max(0.5, audioSec);
  const detectedFormat: VideoFormat = maxDur > 120 ? "long" : "short";
  const detectedArchetype: VideoArchetype =
    archetypeHint === "auto" ? "talking_head" : archetypeHint;
  const gaps = (telemetry?.silenceGaps ?? [])
    .filter((g) => g.end > g.start && g.start < maxDur)
    .sort((a, b) => a.start - b.start);

  const keep_segments: Array<{ start: number; end: number }> = [];
  let cursor = 0;
  for (const g of gaps) {
    const gs = Math.max(cursor, Math.min(maxDur, g.start));
    const ge = Math.max(gs, Math.min(maxDur, g.end));
    if (gs - cursor > 0.15) {
      keep_segments.push({ start: Math.round(cursor * 100) / 100, end: Math.round(gs * 100) / 100 });
    }
    cursor = ge;
  }
  if (maxDur - cursor > 0.15) {
    keep_segments.push({ start: Math.round(cursor * 100) / 100, end: Math.round(maxDur * 100) / 100 });
  }
  if (keep_segments.length === 0) {
    keep_segments.push({ start: 0, end: Math.round(maxDur * 100) / 100 });
  }

  const zoom_points = (telemetry?.energyPeaks ?? [])
    .slice(0, 4)
    .map((p) => ({
      time: Math.max(0, Math.min(maxDur, p.time)),
      scale: 1.12,
      duration: 2.0,
      reason: "Vocal energy peak",
    }))
    .sort((a, b) => a.time - b.time);

  return {
    keep_segments,
    removed_retakes: [],
    removed_fillers: [],
    captions: [],
    zoom_points,
    hook_text: "",
    copy_pack: { titles: [], caption: "", hashtags: [] },
    detectedArchetype,
    detectedFormat,
    detectedAspect: videoAspect ?? "portrait",
    recommendedCaptionStyle: detectedArchetype === "podcast_interview" ? "podcast_broadcast" : "raj_editorial",
    recommendedMotionTheme: "editorial_cream",
    emphasisWords: [],
    motionGraphics: [],
  };
}

async function runMasterLLMChain(
  keys: {
    geminiKey: string | null;
    groqKey: string | null;
    openRouterKey: string | null;
    cerebrasKey: string | null;
  },
  prompt: string,
  contactSheetBase64?: string,
  waitUntil?: (p: Promise<unknown>) => void
): Promise<{ blueprint: AIBlueprint; provider: string }> {
  const attempts: Array<{ name: string; groqModel?: string; run: () => Promise<AIBlueprint> }> = [];
  const groqHardcoded = [
    { name: "groq-gpt-oss-120b", model: "openai/gpt-oss-120b" },
    { name: "groq-gpt-oss-20b", model: "openai/gpt-oss-20b" },
    { name: "groq-qwen3.8-27b", model: "qwen/qwen3.8-27b" },
  ];

  // 1) Current active Gemini Flash models (multimodal when contactSheetBase64 is provided)
  if (keys.geminiKey) {
    const k = keys.geminiKey;
    attempts.push({
      name: "gemini-2.5-flash-lite",
      run: () => callGemini(k, "gemini-2.5-flash-lite", prompt, contactSheetBase64),
    });
    attempts.push({
      name: "gemini-3.5-flash-lite",
      run: () => callGemini(k, "gemini-3.5-flash-lite", prompt, contactSheetBase64),
    });
    attempts.push({
      name: "gemini-3.8-flash",
      run: () => callGemini(k, "gemini-3.8-flash", prompt, contactSheetBase64),
    });
  }
  // 2) Current live Groq chat models with max_completion_tokens + 400 response_format retry
  if (keys.groqKey) {
    const k = keys.groqKey;
    for (const g of groqHardcoded) {
      attempts.push({
        name: g.name,
        groqModel: g.model,
        run: () =>
          callOpenAICompatible(
            g.name,
            "https://api.groq.com/openai/v1/chat/completions",
            k,
            g.model,
            prompt,
            undefined,
            true
          ),
      });
    }
  }
  // 3) Optional Cerebras (fast inference) then OpenRouter (:free auto-routed live model)
  if (keys.cerebrasKey) {
    const k = keys.cerebrasKey;
    attempts.push({
      name: "cerebras",
      run: () =>
        callOpenAICompatible(
          "cerebras",
          "https://api.cerebras.ai/v1/chat/completions",
          k,
          "gpt-oss-120b",
          prompt
        ),
    });
  }
  if (keys.openRouterKey) {
    const k = keys.openRouterKey;
    attempts.push({
      name: "openrouter-free",
      run: () =>
        callOpenAICompatible(
          "openrouter-free",
          "https://openrouter.ai/api/v1/chat/completions",
          k,
          "openrouter/free",
          prompt,
          { "X-Title": "ZeroCut" }
        ),
    });
  }

  if (attempts.length === 0) {
    throw new Error("no_llm_providers_configured");
  }

  const reasons: string[] = [];
  const groqTried = new Set<string>();
  let groqNotFoundCount = 0;
  let groqTotalCount = 0;

  for (const attempt of attempts) {
    if (isCircuitOpen(attempt.name)) {
      reasons.push(`${attempt.name}:cooling_down`);
      continue;
    }
    if (attempt.groqModel) {
      groqTried.add(attempt.groqModel);
      groqTotalCount++;
    }
    try {
      const blueprint = await attempt.run();
      return { blueprint, provider: attempt.name };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "error";
      reasons.push(msg);
      tripCircuit(attempt.name, msg);
      if (attempt.groqModel && /:404\b/i.test(msg)) {
        groqNotFoundCount++;
      }
      console.warn(JSON.stringify({ event: "llm_fallback", provider: attempt.name, reason: msg }));
    }
  }

  // Self-healing Groq discovery if all hardcoded Groq models returned 404
  if (keys.groqKey && groqTotalCount > 0 && groqNotFoundCount === groqTotalCount) {
    const discovered = await discoverActiveGroqModel(keys.groqKey, groqTried, waitUntil);
    if (discovered) {
      const tag = `groq-auto(${discovered})`;
      try {
        const blueprint = await callOpenAICompatible(
          tag,
          "https://api.groq.com/openai/v1/chat/completions",
          keys.groqKey,
          discovered,
          prompt,
          undefined,
          true
        );
        return { blueprint, provider: tag };
      } catch (e) {
        const msg = e instanceof Error ? e.message : "error";
        reasons.push(msg);
        console.warn(JSON.stringify({ event: "llm_fallback", provider: tag, reason: msg }));
      }
    }
  }

  throw new Error(reasons.join(" | ") || "all_providers_failed");
}

const WHISPER_PHANTOM_PHRASES: string[][] = [
  ["thank", "you", "for", "watching"],
  ["thanks", "for", "watching"],
  ["please", "subscribe"],
  ["thank", "you"],
  ["subtitles", "by"],
  ["amara", "org"],
  ["amaraorg"],
  ["mbc"],
];

function normToken(w: string): string {
  return w.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Strip phantom Whisper hallucinations ONLY at isolated chunk edges (<=2.5s start/end
 * with >0.6s gap to neighbor speech) or completely inside a detected low-energy silence gap.
 * Preserves real conversational "thank you" spoken mid-sentence.
 */
function stripWhisperHallucinations(
  words: WhisperWord[],
  silenceGaps: Array<{ start: number; end: number }>,
  durationSec: number
): WhisperWord[] {
  if (words.length === 0) return words;
  const normalized = words.map((w) => normToken(w.word));
  const drop = new Uint8Array(words.length);
  const safeDur = Math.max(durationSec, words[words.length - 1]?.end ?? 0);

  for (let i = 0; i < words.length; i++) {
    if (drop[i]) continue;
    for (const phrase of WHISPER_PHANTOM_PHRASES) {
      const len = phrase.length;
      if (i + len > words.length) continue;
      let match = true;
      for (let k = 0; k < len; k++) {
        if (normalized[i + k] !== phrase[k]) {
          match = false;
          break;
        }
      }
      if (!match) continue;

      const start = words[i].start;
      const end = words[i + len - 1].end;
      const prevEnd = i > 0 ? words[i - 1].end : -Infinity;
      const nextStart = i + len < words.length ? words[i + len].start : Infinity;

      const nearStartIsolated =
        start <= 2.5 && (i === 0 || start - prevEnd > 0.6) && (nextStart - end > 0.6 || i + len === words.length);
      const nearEndIsolated =
        safeDur > 0 &&
        end >= Math.max(0, safeDur - 2.5) &&
        (i === 0 || start - prevEnd > 0.6) &&
        (i + len === words.length || nextStart - end > 0.6);
      const insideSilenceGap = silenceGaps.some(
        (g) => g.start - 0.15 <= start && end <= g.end + 0.15
      );

      if (nearStartIsolated || nearEndIsolated || insideSilenceGap) {
        for (let k = 0; k < len; k++) drop[i + k] = 1;
        i += len - 1;
        break;
      }
    }
  }

  let removed = 0;
  for (let i = 0; i < drop.length; i++) if (drop[i]) removed++;
  if (removed === 0) return words;
  return words.filter((_, idx) => !drop[idx]);
}

const MAX_CHUNK_AUDIO_BYTES = 6 * 1024 * 1024; // 6 MB max per chunk

/* ---------- POST /api/transcribe-chunk (protected, 24 req/60s, NO credit deduction) ---------- */
app.post("/api/transcribe-chunk", auth, async (c) => {
  const rlKey = c.get("userId") || getClientIp(c.req.raw);
  const rl = checkBucket(chunkRateBuckets, rlKey, CHUNK_RATE_LIMIT_MAX);
  if (!rl.allowed) {
    c.header("Retry-After", String(rl.retryAfterSec));
    return c.json(
      { ok: false, error: "rate_limited", message: `Too many transcription chunks. Retry in ${rl.retryAfterSec}s.` },
      429
    );
  }
  const contentLength = Number(c.req.header("Content-Length") ?? "0");
  if (contentLength > MAX_CHUNK_AUDIO_BYTES + 256 * 1024) {
    return c.json({ ok: false, error: "payload_too_large", message: "Audio chunk exceeds 6 MB maximum." }, 413);
  }

  let form: FormData;
  try {
    form = await c.req.formData();
  } catch {
    return c.json({ ok: false, error: "bad_request", message: "Expected multipart/form-data with audio chunk." }, 400);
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
    return c.json({ ok: false, error: "bad_request", message: "Missing non-empty 'audio' chunk field." }, 400);
  }
  const audioBlob: Blob = rawAudioField;
  if (audioBlob.size > MAX_CHUNK_AUDIO_BYTES) {
    return c.json({ ok: false, error: "payload_too_large", message: "Audio chunk exceeds 6 MB limit." }, 413);
  }
  if (!(await hasValidAudioMagicBytes(audioBlob))) {
    return c.json(
      { ok: false, error: "invalid_audio_format", message: "Invalid audio chunk header." },
      400
    );
  }

  const offsetRaw = Number(form.get("offsetSeconds") ?? "0");
  const offsetSeconds = isFinite(offsetRaw) && offsetRaw > 0 ? offsetRaw : 0;

  const languageRaw = form.get("language");
  const legacyLanguage = typeof languageRaw === "string" && languageRaw.trim() ? languageRaw.trim().slice(0, 12) : undefined;
  const captionLangRaw = form.get("captionLanguage");
  const parsedCaptionLang =
    typeof captionLangRaw === "string"
      ? CaptionLanguageSchema.safeParse(captionLangRaw.trim().toLowerCase())
      : null;
  const captionLanguage: CaptionLanguage = parsedCaptionLang?.success ? parsedCaptionLang.data : "auto";

  const byokGroq = sanitizeKeyHeader(c.req.header("X-User-Groq-Key"));
  const sttGroqKey = byokGroq ?? pickKeyFromPool(c.env.GROQ_API_KEY, c.env.GROQ_API_KEYS, "groq");
  const sttDeepgramKey = byokGroq ? null : pickKeyFromPool(c.env.DEEPGRAM_API_KEY, c.env.DEEPGRAM_API_KEYS, "deepgram");
  const sttFireworksKey = byokGroq ? null : c.env.FIREWORKS_API_KEY?.trim() || null;
  const sttAiBinding = byokGroq ? undefined : c.env.AI;
  if (!sttGroqKey && !sttDeepgramKey && !sttFireworksKey && !sttAiBinding) {
    return c.json({ ok: false, error: "not_configured", message: "Speech-to-text provider is not configured." }, 503);
  }

  const fileName = typeof rawAudioField.name === "string" && rawAudioField.name ? rawAudioField.name : "chunk.wav";

  try {
    const res = await transcribeWithFailover({
      groqKey: sttGroqKey,
      deepgramKey: sttDeepgramKey,
      fireworksKey: sttFireworksKey,
      aiBinding: sttAiBinding,
      audio: audioBlob,
      fileName,
      captionLanguage,
      legacyLanguage: captionLangRaw === null ? legacyLanguage : undefined,
    });

    const round3 = (n: number) => Math.round((n + offsetSeconds) * 1000) / 1000;
    const chunkDur = res.duration || (res.words[res.words.length - 1]?.end ?? 0);
    const localFiltered = stripWhisperHallucinations(res.words, [], chunkDur);
    const filteredWords = localFiltered.map((w) => ({
      word: w.word,
      start: round3(w.start),
      end: round3(Math.max(w.start, w.end)),
    }));
    const cleanText =
      localFiltered.length === res.words.length
        ? res.text
        : filteredWords.map((w) => w.word).join(" ");

    return c.json({
      ok: true,
      text: cleanText,
      language: res.language ?? legacyLanguage ?? "auto",
      words: filteredWords,
      sttProvider: res.sttProvider,
      duration: res.duration,
    });
  } catch (e) {
    const debugReason = safeErrorSnippet(e instanceof Error ? e.message : "stt_failed").slice(0, 180);
    console.error(JSON.stringify({ event: "transcribe_chunk_failed", debugReason }));
    return c.json({ ok: false, error: "stt_unavailable", message: "Chunk transcription failed.", debugReason }, 502);
  }
});

app.post("/api/ai/analyze", auth, async (c) => {
  const userId = c.get("userId");
  const jwtEmail = c.get("email");
  const ipHash = await hashClientIp(c.req.raw, c.env);

  // 1) Resolve server-side owner/lifetime status & ensure initial free grant exists
  const access = await resolveUserAccess(c.env, userId, jwtEmail, ipHash);

  // 2) Sliding-window per-user rate limit (skip free-tier IP hourly cap for lifetime owner)
  const rl = checkBucket(userRateBuckets, userId, USER_RATE_LIMIT_MAX);
  if (!rl.allowed) {
    c.header("Retry-After", String(rl.retryAfterSec));
    await logUsage(c.env, {
      user_id: userId,
      action: "ai_analyze",
      provider: "rate_limit",
      audio_sec: 0,
      credits_used: 0,
      status: "rate_limited",
      ip_hash: ipHash || undefined,
    });
    return c.json(
      { ok: false, error: "rate_limited", message: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` },
      429
    );
  }

  // 3) Early Content-Length check (strict 25 MB audio cap)
  const contentLength = Number(c.req.header("Content-Length") ?? "0");
  if (contentLength > MAX_MULTIPART_BYTES) {
    return c.json(
      { ok: false, error: "payload_too_large", message: "Audio payload exceeds 25 MB maximum." },
      413
    );
  }

  // 4) Parse multipart FormData — supports EITHER audio upload (<=25 MB) OR precomputedTranscript (long videos)
  let form: FormData;
  try {
    form = await c.req.formData();
  } catch {
    return c.json({ ok: false, error: "bad_request", message: "Expected multipart/form-data payload." }, 400);
  }

  let precomputed: z.infer<typeof PrecomputedTranscriptSchema> | null = null;
  const precomputedRaw = form.get("precomputedTranscript");
  if (typeof precomputedRaw === "string" && precomputedRaw.trim().length > 0 && precomputedRaw.length <= 650_000) {
    try {
      const parsedPre = PrecomputedTranscriptSchema.safeParse(JSON.parse(precomputedRaw));
      if (parsedPre.success && parsedPre.data.words.length > 0) {
        precomputed = parsedPre.data;
      }
    } catch {
      return c.json({ ok: false, error: "bad_request", message: "Invalid precomputedTranscript JSON." }, 400);
    }
  }

  const rawAudioField: unknown = form.get("audio");
  const isBlobLike = (v: unknown): v is Blob & { name?: string } =>
    typeof v === "object" &&
    v !== null &&
    "size" in v &&
    typeof (v as { size: unknown }).size === "number" &&
    "arrayBuffer" in v &&
    typeof (v as { arrayBuffer: unknown }).arrayBuffer === "function";

  let audioBlob: Blob | null = null;
  let audioFileName = "audio.wav";

  if (!precomputed) {
    if (!isBlobLike(rawAudioField) || rawAudioField.size === 0) {
      return c.json({ ok: false, error: "bad_request", message: "Missing non-empty 'audio' file or 'precomputedTranscript'." }, 400);
    }
    audioBlob = rawAudioField;
    audioFileName = typeof rawAudioField.name === "string" && rawAudioField.name ? rawAudioField.name : "audio.wav";
    if (audioBlob.size > MAX_AUDIO_BYTES) {
      return c.json(
        { ok: false, error: "payload_too_large", message: "Extracted audio exceeds the 25 MB limit." },
        413
      );
    }
    // Validate audio container magic bytes BEFORE deducting credits or calling STT
    if (!(await hasValidAudioMagicBytes(audioBlob))) {
      return c.json(
        {
          ok: false,
          error: "invalid_audio_format",
          message: "Unsupported or invalid audio file header. Expected WAV, WebM/Opus, MP3, OGG, or M4A.",
        },
        400
      );
    }
  }

  const archetypeHintRaw = form.get("archetypeHint");
  const archetypeHint: "auto" | VideoArchetype =
    typeof archetypeHintRaw === "string" && (archetypeHintRaw === "talking_head" || archetypeHintRaw === "podcast_interview")
      ? archetypeHintRaw
      : "auto";

  const videoAspectRaw = form.get("videoAspect");
  const parsedAspect =
    typeof videoAspectRaw === "string" ? VideoAspectSchema.safeParse(videoAspectRaw.trim().toLowerCase()) : null;
  const videoAspect: VideoAspect | undefined = parsedAspect?.success ? parsedAspect.data : undefined;

  const languageRaw = form.get("language");
  const legacyLanguage = typeof languageRaw === "string" && languageRaw.trim() ? languageRaw.trim().slice(0, 12) : undefined;

  const captionLangRaw = form.get("captionLanguage");
  const parsedCaptionLang =
    typeof captionLangRaw === "string"
      ? CaptionLanguageSchema.safeParse(captionLangRaw.trim().toLowerCase())
      : null;
  const captionLanguage: CaptionLanguage = parsedCaptionLang?.success ? parsedCaptionLang.data : "auto";

  const vibeRaw = form.get("vibe");
  const parsedVibe =
    typeof vibeRaw === "string"
      ? DirectorVibeSchema.safeParse(vibeRaw.trim().toLowerCase())
      : null;
  const vibe: DirectorVibe = parsedVibe?.success ? parsedVibe.data : "snappy";

  let telemetry: TelemetryInput | undefined;
  const telemetryRaw = form.get("telemetry");
  if (typeof telemetryRaw === "string" && telemetryRaw.trim().length > 0 && telemetryRaw.length <= 32_000) {
    try {
      const parsedTel = TelemetryInputSchema.safeParse(JSON.parse(telemetryRaw));
      if (parsedTel.success) telemetry = parsedTel.data;
    } catch {
      /* ignore malformed optional telemetry */
    }
  }

  let contactSheetBase64: string | undefined;
  const sheetRaw = form.get("contactSheetBase64");
  if (typeof sheetRaw === "string") {
    const cleaned = sheetRaw.trim().replace(/^data:image\/jpeg;base64,/, "");
    if (cleaned.length > 0 && cleaned.length <= MAX_CONTACT_SHEET_BASE64_CHARS && BASE64_PATTERN.test(cleaned)) {
      contactSheetBase64 = cleaned;
    }
  }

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
  const sttDeepgramKey = isByok ? null : c.env.DEEPGRAM_API_KEY ?? null;
  const sttAiBinding = isByok ? undefined : c.env.AI;
  if (!precomputed && !sttGroqKey && !sttDeepgramKey && !sttAiBinding) {
    return c.json(
      { ok: false, error: "not_configured", message: "Speech-to-text provider is not configured on the server." },
      503
    );
  }

  // 5) Per-IP hourly limit + atomic credit deduction (skipped for lifetime owner & verified BYOK)
  let creditDeducted = false;
  let creditsRemaining: number | null = access.credits;

  if (!access.isLifetime && !isByok) {
    if (ipHash) {
      const memHourly = checkBucket(ipHourlyAnalyzeBuckets, ipHash, IP_ANALYZE_HOURLY_MAX, HOUR_WINDOW_MS);
      const dbHourlyCount = memHourly.allowed ? await countRecentIpAnalyzeRequests(c.env, ipHash) : IP_ANALYZE_HOURLY_MAX;
      if (!memHourly.allowed || dbHourlyCount >= IP_ANALYZE_HOURLY_MAX) {
        c.header("Retry-After", String(memHourly.allowed ? 300 : memHourly.retryAfterSec));
        await logUsage(c.env, {
          user_id: userId,
          action: "ai_analyze",
          provider: "ip_hourly_limit",
          audio_sec: 0,
          credits_used: 0,
          status: "rate_limited",
          ip_hash: ipHash,
        });
        return c.json(
          { ok: false, error: "rate_limited", message: "Too many AI requests from this network. Please try again later." },
          429
        );
      }
    }

    const deduction = await deductCreditAtomic(c.env, userId);
    if (!deduction.success) {
      return c.json(
        {
          ok: false,
          error: "OUT_OF_CREDITS",
          message: "You've used your free AI edit.",
        },
        402
      );
    }
    creditDeducted = true;
    creditsRemaining = deduction.remaining;
  }

  let audioSec = safeDurationHint;
  let usedProvider = "groq-whisper";
  let currentStage: "stt" | "llm" = "stt";
  let lastWhisper: WhisperResult | null = null;

  try {
    // 6) Step 1: Use precomputed chunked transcript when provided (long videos), else 3-tier STT failover
    let whisper: WhisperResult & { sttProvider: string };
    if (precomputed) {
      const cleanWords = precomputed.words
        .map((w) => ({ word: w.word.trim(), start: w.start, end: Math.max(w.start, w.end) }))
        .filter((w) => w.word.length > 0);
      const inferredDur =
        safeDurationHint ||
        telemetry?.duration ||
        cleanWords[cleanWords.length - 1]?.end ||
        0;
      whisper = {
        duration: inferredDur,
        language: precomputed.language ?? legacyLanguage,
        text: precomputed.text.trim(),
        words: cleanWords,
        segments: buildSegmentsFromWords(cleanWords),
        sttProvider: "chunked-stt",
      };
    } else {
      whisper = await transcribeWithFailover({
        groqKey: sttGroqKey,
        deepgramKey: sttDeepgramKey,
        fireworksKey: isByok ? null : c.env.FIREWORKS_API_KEY?.trim() || null,
        aiBinding: sttAiBinding,
        audio: audioBlob!,
        fileName: audioFileName,
        captionLanguage,
        legacyLanguage: captionLangRaw === null ? legacyLanguage : undefined,
      });
    }
    audioSec = whisper.duration || safeDurationHint || telemetry?.duration || 0;
    const cleanWords = stripWhisperHallucinations(
      whisper.words,
      telemetry?.silenceGaps ?? [],
      audioSec
    );
    if (cleanWords.length !== whisper.words.length) {
      whisper = {
        ...whisper,
        words: cleanWords,
        text: cleanWords.map((w) => w.word).join(" "),
        segments: buildSegmentsFromWords(cleanWords),
      };
    }
    lastWhisper = whisper;
    const videoFormat: VideoFormat = audioSec > 120 ? "long" : "short";
    currentStage = "llm";
    usedProvider = `${whisper.sttProvider}+llm`;

    // 7) Step 2: Single Master Multimodal LLM Call with strict Zod validation & fallback chain
    const compact = buildCompactTranscript(whisper.words, whisper.segments);
    const prompt = buildMasterPrompt({
      compactTranscript: compact,
      durationSec: Math.max(0.5, audioSec),
      detectedLanguage: whisper.language ?? legacyLanguage,
      captionLanguage,
      vibe,
      videoFormat,
      videoAspect,
      archetypeHint,
      telemetry,
      hasContactSheet: Boolean(contactSheetBase64),
    });

    const llmKeys = isByok
      ? {
          geminiKey: byokGemini,
          groqKey: byokGroq,
          openRouterKey: null,
          cerebrasKey: null,
        }
      : {
          geminiKey: pickKeyFromPool(c.env.GEMINI_API_KEY, c.env.GEMINI_API_KEYS, "gemini"),
          groqKey: pickKeyFromPool(c.env.GROQ_API_KEY, c.env.GROQ_API_KEYS, "groq"),
          openRouterKey: pickKeyFromPool(c.env.OPENROUTER_API_KEY, c.env.OPENROUTER_API_KEYS, "openrouter"),
          cerebrasKey: c.env.CEREBRAS_API_KEY?.trim() || null,
        };

    const { blueprint, provider } = await runMasterLLMChain(
      llmKeys,
      prompt,
      contactSheetBase64,
      (p) => c.executionCtx.waitUntil(p)
    );
    usedProvider = `${whisper.sttProvider}+${provider}${isByok ? ":byok" : ""}`;

    // Clamp blueprint segment bounds safely to audio duration
    const maxDur = Math.max(0.5, audioSec);
    const safeNormalizedWords = blueprint.normalizedWords
      ?.filter((w) => w.index >= 0 && w.index < whisper.words.length && w.text.trim().length > 0)
      .map((w) => ({ index: w.index, text: w.text.trim() }));

    const safeRetakes = blueprint.removed_retakes
      .map((r) => ({ ...r, start: Math.max(0, Math.min(maxDur, r.start)), end: Math.max(0, Math.min(maxDur, r.end)) }))
      .filter((r) => r.end > r.start + 0.05);

    const brollCap = maxDur > 120 ? Math.max(10, Math.min(20, Math.round(maxDur / 28))) : 6;
    let safeBrollSuggestions = (blueprint.brollSuggestions ?? [])
      .map((b) => {
        const start = Math.max(2, Math.min(maxDur, b.start));
        const rawEnd = Math.min(maxDur, b.end);
        const dur = Math.max(1.5, Math.min(6, rawEnd - start));
        const end = Math.min(maxDur, start + dur);
        return {
          start: Math.round(start * 100) / 100,
          end: Math.round(end * 100) / 100,
          query: b.query.trim().slice(0, 60),
          reason: b.reason?.trim().slice(0, 120) || undefined,
          layout: (b.layout === "card" ? "card" : "full") as "full" | "card",
        };
      })
      .filter(
        (b) =>
          b.query.length > 0 &&
          b.end - b.start >= 1.5 &&
          !safeRetakes.some((r) => b.start < r.end && b.end > r.start)
      )
      .sort((a, b) => a.start - b.start)
      .slice(0, brollCap);

    // Anti-frontloading check for long videos (>150s): ensure >=35% of B-Roll spans the second half
    const halfDur = maxDur * 0.5;
    if (maxDur > 150 && safeBrollSuggestions.length >= 2) {
      const secondHalfBroll = safeBrollSuggestions.filter((b) => b.start >= halfDur).length;
      if (secondHalfBroll < Math.ceil(safeBrollSuggestions.length * 0.35)) {
        const needed = Math.min(3, brollCap - safeBrollSuggestions.length);
        const reuseQueries = safeBrollSuggestions.map((b) => b.query);
        for (let k = 0; k < needed; k++) {
          const tStart = Math.round((halfDur + ((maxDur * 0.92 - halfDur) * (k + 0.5)) / Math.max(1, needed)) * 100) / 100;
          const tEnd = Math.min(maxDur - 1, tStart + 3.5);
          if (tEnd - tStart < 1.8) continue;
          if (safeBrollSuggestions.some((b) => tStart < b.end + 6 && tEnd > b.start - 6)) continue;
          safeBrollSuggestions.push({
            start: tStart,
            end: Math.round(tEnd * 100) / 100,
            query: reuseQueries[k % reuseQueries.length] || "podcast studio conversation",
            reason: "Balanced second-half visual pacing",
            layout: "full",
          });
        }
        safeBrollSuggestions = safeBrollSuggestions.sort((a, b) => a.start - b.start);
      }
    }

    const detectedArchetype: VideoArchetype =
      archetypeHint === "auto" ? blueprint.detectedArchetype ?? "talking_head" : archetypeHint;
    const detectedFormat: VideoFormat = maxDur > 120 ? "long" : "short";
    const recommendedCaptionStyle: CaptionTemplateId =
      blueprint.recommendedCaptionStyle ??
      (detectedArchetype === "podcast_interview" ? "podcast_broadcast" : "raj_editorial");
    const recommendedMotionTheme: MotionThemeId =
      blueprint.recommendedMotionTheme ?? "editorial_cream";
    const emphasisWords = sanitizeEmphasisWords(blueprint.emphasisWords);
    const motionGraphics = sanitizeMotionGraphics(blueprint.motionGraphics, {
      maxDur,
      format: detectedFormat,
      defaultTheme: recommendedMotionTheme,
      retakes: safeRetakes,
      silenceGaps: telemetry?.silenceGaps ?? [],
    });

    // Ensure no B-Roll overlaps any full-screen Motion cutaway
    const fullCutawaySpans = motionGraphics
      .filter(
        (m) =>
          m.displayMode !== "overlay" &&
          m.displayMode !== "behind" &&
          m.displayMode !== "spotlight" &&
          m.kind !== "callout_pill" &&
          m.kind !== "side_element" &&
          m.kind !== "behind_wave" &&
          m.kind !== "speaker_intro" &&
          m.kind !== "lower_third"
      )
      .map((m) => ({ start: m.start, end: m.end }));
    safeBrollSuggestions = safeBrollSuggestions.filter(
      (b) => !fullCutawaySpans.some((c) => b.start < c.end && b.end > c.start)
    );

    // Anti-frontloading check for Motion Graphics on long videos (>150s)
    if (maxDur > 150) {
      const mgSecondHalf = motionGraphics.filter((m) => m.start >= halfDur).length;
      if (mgSecondHalf < Math.max(2, Math.ceil(motionGraphics.length * 0.35))) {
        const wordsLater = whisper.words.filter((w) => w.start >= halfDur && w.start <= maxDur - 4);
        const stepSlots = [0.62, 0.76, 0.89];
        const kinds: Array<MotionGraphicItem["kind"]> = ["behind_wave", "side_element", "quote_card"];
        for (let k = 0; k < stepSlots.length; k++) {
          const targetT = maxDur * stepSlots[k];
          if (motionGraphics.some((m) => targetT < m.end + 5 && targetT + 3.6 > m.start - 5)) continue;
          const near = wordsLater.find((w) => w.start >= targetT - 2 && w.start <= targetT + 4);
          const idx = near ? whisper.words.indexOf(near) : -1;
          const snippet =
            idx >= 0
              ? whisper.words
                  .slice(idx, idx + 5)
                  .map((w) => w.word)
                  .join(" ")
                  .slice(0, 48)
              : k === 0
                ? "Key Insight"
                : k === 1
                  ? "Core Takeaway"
                  : "Final Thought";
          const start = Math.round(targetT * 100) / 100;
          const end = Math.min(maxDur - 0.5, Math.round((targetT + 3.6) * 100) / 100);
          const kind = kinds[k];
          motionGraphics.push({
            id: `mg-bal-${k + 1}`,
            kind,
            theme: recommendedMotionTheme,
            start,
            end,
            title: snippet || "Key Takeaway",
            subtitle: kind === "side_element" ? "INSIGHT" : undefined,
            displayMode: kind === "behind_wave" ? "behind" : kind === "side_element" ? "overlay" : "cutaway",
            side: k % 2 === 0 ? "right" : "left",
          });
        }
        motionGraphics.sort((a, b) => a.start - b.start);
      }
    }
    const videoEffects = sanitizeVideoEffects(blueprint.videoEffects, maxDur, detectedFormat);

    const normalizedBlueprint: AIBlueprint = {
      ...blueprint,
      keep_segments: blueprint.keep_segments
        .map((s) => ({ start: Math.max(0, Math.min(maxDur, s.start)), end: Math.max(0, Math.min(maxDur, s.end)) }))
        .filter((s) => s.end > s.start + 0.05)
        .sort((a, b) => a.start - b.start),
      removed_retakes: safeRetakes,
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
      normalizedWords: safeNormalizedWords && safeNormalizedWords.length > 0 ? safeNormalizedWords : undefined,
      brollSuggestions: safeBrollSuggestions && safeBrollSuggestions.length > 0 ? safeBrollSuggestions : undefined,
      detectedArchetype,
      detectedFormat,
      detectedAspect: videoAspect ?? blueprint.detectedAspect ?? "portrait",
      recommendedCaptionStyle,
      recommendedMotionTheme,
      emphasisWords,
      motionGraphics,
      videoEffects,
    };

    await logUsage(c.env, {
      user_id: userId,
      action: "ai_analyze",
      provider: access.isLifetime ? `${usedProvider}:lifetime` : usedProvider,
      audio_sec: Math.round(audioSec * 100) / 100,
      credits_used: creditDeducted ? 1 : 0,
      status: "ok",
      ip_hash: ipHash || undefined,
    });

    return c.json({
      ok: true,
      provider: usedProvider,
      byok: isByok,
      isLifetime: access.isLifetime,
      creditsRemaining,
      audioSec,
      language: whisper.language ?? legacyLanguage ?? "auto",
      captionLanguage,
      vibe,
      transcript: {
        text: whisper.text,
        segments: whisper.segments,
        words: whisper.words,
      },
      blueprint: normalizedBlueprint,
    });
  } catch (e) {
    const debugReason = safeErrorSnippet(e instanceof Error ? e.message : "unknown_error").slice(0, 220);
    console.error(
      JSON.stringify({
        event: "ai_analyze_failed",
        stage: currentStage,
        provider: usedProvider,
        debugReason,
      })
    );
    let refunded = false;
    if (creditDeducted) {
      const refundedBalance = await refundCreditAtomic(c.env, userId);
      refunded = refundedBalance !== null;
      if (refundedBalance !== null) creditsRemaining = refundedBalance;
    }

    // Graceful deterministic fallback: if Whisper succeeded with words, return 200
    // with full transcript + energy-peak zooms/silence segments so the user is never blocked.
    if (currentStage === "llm" && lastWhisper && lastWhisper.words.length > 0) {
      const fallbackBlueprint = buildDeterministicFallbackBlueprint(audioSec, telemetry, videoAspect, archetypeHint);
      await logUsage(c.env, {
        user_id: userId,
        action: "ai_analyze",
        provider: "local-fallback",
        audio_sec: Math.round(audioSec * 100) / 100,
        credits_used: 0,
        status: "ok",
        ip_hash: ipHash || undefined,
      });

      return c.json({
        ok: true,
        degraded: true,
        provider: "local-fallback",
        debugReason,
        refunded,
        byok: isByok,
        isLifetime: access.isLifetime,
        creditsRemaining,
        audioSec,
        language: lastWhisper.language ?? legacyLanguage ?? "auto",
        captionLanguage,
        vibe,
        transcript: {
          text: lastWhisper.text,
          segments: lastWhisper.segments,
          words: lastWhisper.words,
        },
        blueprint: fallbackBlueprint,
      });
    }

    await logUsage(c.env, {
      user_id: userId,
      action: "ai_analyze",
      provider: `${usedProvider}:err(${currentStage})`,
      audio_sec: Math.round(audioSec * 100) / 100,
      credits_used: 0,
      status: "error",
      ip_hash: ipHash || undefined,
    });

    return c.json(
      {
        ok: false,
        error: "ai_unavailable",
        stage: currentStage,
        debugReason,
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

/* ============================================================
   Phase 5: Cryptographic Webhooks, Account Deletion & Funnel Events
   ============================================================ */

const PRO_MONTHLY_CREDITS = 100;

function hexToBytes(hex: string): Uint8Array | null {
  const clean = hex.trim().toLowerCase().replace(/^sha256=/, "");
  if (clean.length === 0 || clean.length % 2 !== 0 || !/^[0-9a-f]+$/.test(clean)) {
    return null;
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/** Constant-time byte comparison to prevent timing side-channel attacks. */
function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function verifyHmacSha256Hex(
  secret: string,
  rawBody: string,
  providedSignatureHex: string
): Promise<boolean> {
  const provided = hexToBytes(providedSignatureHex);
  if (!provided) return false;

  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, enc.encode(rawBody));
  const computed = new Uint8Array(sigBuf);
  return timingSafeEqual(computed, provided);
}

async function recordBillingEventIfNew(
  env: Bindings,
  event: {
    id: string;
    user_id: string | null;
    provider: "razorpay" | "lemonsqueezy" | "google_play";
    event_type: string;
    payload: Record<string, unknown>;
  }
): Promise<"inserted" | "duplicate" | "error"> {
  const res = await sbFetchRaw(env, "/rest/v1/billing_events", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify([event]),
  });
  if (!res) return "error";
  if (res.status === 409) return "duplicate";
  if (res.ok) return "inserted";
  const body = await res.text().catch(() => "");
  if (body.includes("23505") || body.toLowerCase().includes("duplicate")) return "duplicate";
  return "error";
}

async function upgradeUserToPro(
  env: Bindings,
  userId: string,
  creditsToGrant = PRO_MONTHLY_CREDITS
): Promise<void> {
  const nowIso = new Date().toISOString();
  await sbFetchRaw(env, `/rest/v1/users?id=eq.${encodeURIComponent(userId)}`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ plan: "pro", updated_at: nowIso }),
  });

  const existing = await sbFetch<CreditsRow[]>(
    env,
    `/rest/v1/credits?user_id=eq.${encodeURIComponent(userId)}&select=user_id,balance,monthly_allowance`
  );
  const currentBalance = existing?.[0]?.balance ?? 0;
  const nextBalance = Math.max(currentBalance, creditsToGrant);
  await sbFetchRaw(env, `/rest/v1/credits?user_id=eq.${encodeURIComponent(userId)}`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      balance: nextBalance,
      monthly_allowance: creditsToGrant,
      updated_at: nowIso,
    }),
  });
}

async function findUserIdByEmail(env: Bindings, email: string): Promise<string | null> {
  const rows = await sbFetch<Array<{ id: string }>>(
    env,
    `/rest/v1/users?email=eq.${encodeURIComponent(email.toLowerCase())}&select=id&limit=1`
  );
  return rows?.[0]?.id ?? null;
}

/* ---------- POST /api/webhooks/razorpay ---------- */
app.post("/api/webhooks/razorpay", async (c) => {
  const secret = c.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) {
    return c.json({ ok: false, error: "not_configured", message: "Razorpay webhook secret not set" }, 503);
  }
  const signature = c.req.header("X-Razorpay-Signature") ?? "";
  const rawBody = await c.req.text();
  if (!signature || !(await verifyHmacSha256Hex(secret, rawBody, signature))) {
    return c.json({ ok: false, error: "invalid_signature" }, 401);
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return c.json({ ok: false, error: "invalid_json" }, 400);
  }

  const eventType = typeof payload.event === "string" ? payload.event : "unknown";
  const headerEventId = c.req.header("x-razorpay-event-id");
  const entityWrap = payload.payload as
    | {
        subscription?: { entity?: { id?: string; notes?: Record<string, unknown> } };
        payment?: { entity?: { id?: string; email?: string; notes?: Record<string, unknown> } };
      }
    | undefined;
  const subEntity = entityWrap?.subscription?.entity;
  const payEntity = entityWrap?.payment?.entity;

  const eventId =
    headerEventId ||
    `rzp:${eventType}:${subEntity?.id ?? payEntity?.id ?? rawBody.slice(0, 48)}`;

  const notesUserId =
    (typeof subEntity?.notes?.user_id === "string" && subEntity.notes.user_id) ||
    (typeof payEntity?.notes?.user_id === "string" && payEntity.notes.user_id) ||
    null;
  const userEmail = typeof payEntity?.email === "string" ? payEntity.email : null;
  const userId = notesUserId || (userEmail ? await findUserIdByEmail(c.env, userEmail) : null);

  const inserted = await recordBillingEventIfNew(c.env, {
    id: eventId,
    user_id: userId,
    provider: "razorpay",
    event_type: eventType,
    payload: { event: eventType, has_user: Boolean(userId) },
  });

  if (inserted === "duplicate") {
    return c.json({ ok: true, duplicate: true });
  }
  if (inserted === "error") {
    return c.json({ ok: false, error: "persistence_error" }, 500);
  }

  const upgradeEvents = new Set([
    "subscription.activated",
    "subscription.charged",
    "payment.captured",
  ]);
  if (userId && upgradeEvents.has(eventType)) {
    await upgradeUserToPro(c.env, userId, PRO_MONTHLY_CREDITS);
  }

  return c.json({ ok: true, event: eventType, processed: Boolean(userId && upgradeEvents.has(eventType)) });
});

/* ---------- POST /api/webhooks/lemonsqueezy ---------- */
app.post("/api/webhooks/lemonsqueezy", async (c) => {
  const secret = c.env.LEMONSQUEEZY_WEBHOOK_SECRET;
  if (!secret) {
    return c.json({ ok: false, error: "not_configured", message: "LemonSqueezy webhook secret not set" }, 503);
  }
  const signature = c.req.header("X-Signature") ?? "";
  const rawBody = await c.req.text();
  if (!signature || !(await verifyHmacSha256Hex(secret, rawBody, signature))) {
    return c.json({ ok: false, error: "invalid_signature" }, 401);
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return c.json({ ok: false, error: "invalid_json" }, 400);
  }

  const meta = payload.meta as
    | { event_name?: string; webhook_id?: string; custom_data?: Record<string, unknown> }
    | undefined;
  const data = payload.data as
    | { id?: string; attributes?: { user_email?: string; status?: string } }
    | undefined;

  const eventType = meta?.event_name ?? "unknown";
  const eventId = `ls:${eventType}:${meta?.webhook_id ?? data?.id ?? rawBody.slice(0, 48)}`;
  const customUserId =
    typeof meta?.custom_data?.user_id === "string" ? meta.custom_data.user_id : null;
  const email =
    typeof data?.attributes?.user_email === "string" ? data.attributes.user_email : null;
  const userId = customUserId || (email ? await findUserIdByEmail(c.env, email) : null);

  const inserted = await recordBillingEventIfNew(c.env, {
    id: eventId,
    user_id: userId,
    provider: "lemonsqueezy",
    event_type: eventType,
    payload: { event: eventType, has_user: Boolean(userId) },
  });

  if (inserted === "duplicate") {
    return c.json({ ok: true, duplicate: true });
  }
  if (inserted === "error") {
    return c.json({ ok: false, error: "persistence_error" }, 500);
  }

  const upgradeEvents = new Set([
    "order_created",
    "subscription_created",
    "subscription_payment_success",
    "subscription_resumed",
  ]);
  if (userId && upgradeEvents.has(eventType)) {
    await upgradeUserToPro(c.env, userId, PRO_MONTHLY_CREDITS);
  }

  return c.json({ ok: true, event: eventType, processed: Boolean(userId && upgradeEvents.has(eventType)) });
});

/* ---------- POST /api/billing/play/verify (protected shell) ---------- */
const PlayVerifySchema = z.object({
  sku: z.enum(["zerocut_pro_monthly", "zerocut_pro_yearly"]),
  purchaseToken: z.string().min(10).max(2048),
});

app.post("/api/billing/play/verify", auth, async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ ok: false, error: "bad_request", message: "Body must be JSON" }, 400);
  }
  const parsed = PlayVerifySchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { ok: false, error: "bad_request", message: parsed.error.issues[0]?.message ?? "invalid payload" },
      400
    );
  }
  return c.json(
    {
      ok: false,
      error: "not_implemented",
      message:
        "Google Play Billing receipt verification is not yet configured. Set Play Console service account credentials in Worker secrets to enable.",
    },
    501
  );
});

/* ---------- DELETE /api/account (protected — Play Store compliant) ---------- */
app.delete("/api/account", auth, async (c) => {
  const userId = c.get("userId");
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = c.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return c.json({ ok: false, error: "not_configured", message: "Supabase service role missing" }, 503);
  }

  // Delete application rows (cascades from public.users as well)
  await sbFetchRaw(c.env, `/rest/v1/projects?user_id=eq.${encodeURIComponent(userId)}`, { method: "DELETE" });
  await sbFetchRaw(c.env, `/rest/v1/usage_logs?user_id=eq.${encodeURIComponent(userId)}`, { method: "DELETE" });
  await sbFetchRaw(c.env, `/rest/v1/credits?user_id=eq.${encodeURIComponent(userId)}`, { method: "DELETE" });
  await sbFetchRaw(c.env, `/rest/v1/users?id=eq.${encodeURIComponent(userId)}`, { method: "DELETE" });

  // Permanently delete Supabase Auth account using Admin API (service_role)
  const delRes = await fetch(
    `${SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/admin/users/${encodeURIComponent(userId)}`,
    {
      method: "DELETE",
      headers: supabaseServiceHeaders(SUPABASE_SERVICE_ROLE_KEY),
    }
  );
  if (!delRes.ok && delRes.status !== 404) {
    return c.json({ ok: false, error: "delete_failed", message: "Could not remove auth account" }, 500);
  }

  return c.json({ ok: true, deleted: true });
});

/* ---------- POST /api/events — 5-event privacy-safe funnel analytics ---------- */
const FunnelEventSchema = z.object({
  event: z.enum([
    "visited",
    "uploaded_video",
    "generated_preview",
    "clicked_export",
    "hit_paywall",
  ]),
  session_id: z.string().min(4).max(64).optional(),
  meta: z.record(z.union([z.string().max(80), z.number().finite(), z.boolean()])).optional(),
});

app.post("/api/events", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ ok: false, error: "bad_request" }, 400);
  }
  const parsed = FunnelEventSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ ok: false, error: "bad_request", message: "Invalid funnel event" }, 400);
  }

  // Best-effort insert (returns 202 even if Supabase isn't configured in local dev)
  const res = await sbFetchRaw(c.env, "/rest/v1/funnel_events", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify([
      {
        event: parsed.data.event,
        session_id: parsed.data.session_id ?? null,
        meta: parsed.data.meta ?? null,
      },
    ]),
  });

  if (!res) return c.json({ ok: true, stored: false }, 202);
  return c.json({ ok: res.ok, stored: res.ok }, res.ok ? 202 : 200);
});

/* ============================================================
   Sprint 2B: GET /api/broll/search — Cached Pexels Video Proxy
   ============================================================ */

interface PexelsVideoFile {
  id?: number;
  quality?: string;
  file_type?: string;
  width?: number | null;
  height?: number | null;
  link?: string;
}

interface PexelsVideoEntry {
  id?: number;
  width?: number;
  height?: number;
  duration?: number;
  image?: string;
  user?: { name?: string };
  video_files?: PexelsVideoFile[];
}

function pickBestPexelsMp4(files: PexelsVideoFile[] | undefined): PexelsVideoFile | null {
  if (!Array.isArray(files) || files.length === 0) return null;
  const mp4s = files.filter((f) => f.file_type === "video/mp4" && typeof f.link === "string" && f.link.startsWith("https://"));
  if (mp4s.length === 0) return null;

  // Prefer browser-friendly 720p-1080p HD MP4 and avoid giant 4K files that stall preview/export.
  const score = (f: PexelsVideoFile): number => {
    const w = f.width ?? 0;
    const h = f.height ?? 0;
    const longEdge = Math.max(w, h);
    const shortEdge = Math.min(w, h);
    if (longEdge > 2100) return -1000 - (longEdge - 2100);
    if (shortEdge >= 720 && shortEdge <= 1080) {
      return 1000 - Math.abs(longEdge - 1280) * 0.2 + (f.quality === "hd" ? 120 : 0);
    }
    if (shortEdge >= 480 && shortEdge < 720) {
      return 500 + shortEdge * 0.3;
    }
    return f.quality === "hd" ? 250 : 100;
  };

  mp4s.sort((a, b) => score(b) - score(a));
  return mp4s[0] ?? null;
}

const BrollOrientationSchema = z.enum(["portrait", "landscape", "square"]);

interface PixabayVideoVariant {
  url?: string;
  width?: number;
  height?: number;
  thumbnail?: string;
}

interface PixabayVideoHit {
  id?: number;
  duration?: number;
  user?: string;
  tags?: string;
  videos?: {
    medium?: PixabayVideoVariant;
    small?: PixabayVideoVariant;
    tiny?: PixabayVideoVariant;
  };
}

function scoreBrollCandidate(
  query: string,
  metaText: string,
  orientation: "portrait" | "landscape" | "square",
  w: number,
  h: number,
  duration: number
): number {
  const qTokens = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);
  const hay = metaText.toLowerCase();
  let score = 0;
  for (const tok of qTokens) {
    if (hay.includes(tok)) score += 3;
  }
  if (w > 0 && h > 0) {
    const ratio = w / h;
    if (orientation === "portrait" && ratio < 0.95) score += 2.5;
    else if (orientation === "landscape" && ratio > 1.05) score += 2.5;
    else if (orientation === "square" && ratio >= 0.85 && ratio <= 1.15) score += 2.5;
  }
  if (duration >= 3) score += 1.5;
  if (duration >= 5 && duration <= 25) score += 0.5;
  return score;
}

app.get("/api/broll/search", auth, async (c) => {
  const rlKey = c.get("userId") || getClientIp(c.req.raw);
  const rl = checkBucket(brollRateBuckets, rlKey, BROLL_SEARCH_RATE_LIMIT_MAX);
  if (!rl.allowed) {
    c.header("Retry-After", String(rl.retryAfterSec));
    return c.json(
      { ok: false, error: "rate_limited", message: `Too many B-roll searches. Retry in ${rl.retryAfterSec}s.` },
      429
    );
  }
  const qRaw = (c.req.query("q") ?? "").trim().slice(0, 80);
  if (!qRaw) {
    return c.json({ ok: false, error: "bad_request", message: "Missing query parameter 'q'." }, 400);
  }
  const parsedOrientation = BrollOrientationSchema.safeParse((c.req.query("orientation") ?? "portrait").trim().toLowerCase());
  const orientation = parsedOrientation.success ? parsedOrientation.data : "portrait";
  const rawPerPage = Number(c.req.query("perPage") ?? "6");
  const perPage = isFinite(rawPerPage) ? Math.max(1, Math.min(8, Math.round(rawPerPage))) : 6;

  const pexelsKey = c.env.PEXELS_API_KEY?.trim() || "";
  const pixabayKey = c.env.PIXABAY_API_KEY?.trim() || "";
  if (!pexelsKey && !pixabayKey) {
    return c.json({ ok: true, configured: false, items: [] });
  }

  const normalizedKey = `https://broll-cache.zerocut.internal/v2?q=${encodeURIComponent(qRaw.toLowerCase())}&orientation=${orientation}&perPage=${perPage}`;
  const cacheReq = new Request(normalizedKey, { method: "GET" });
  const cache = caches.default;

  const hit = await cache.match(cacheReq);
  if (hit) {
    const cachedBody = await hit.text();
    return new Response(cachedBody, {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "X-Broll-Cache": "HIT",
      },
    });
  }

  type StockOut = {
    id: string;
    keyword: string;
    provider: "pexels" | "pixabay";
    thumbnail: string;
    thumbnailUrl: string;
    videoUrl: string;
    width: number;
    height: number;
    duration: number;
    author: string;
  };

  let items: StockOut[] = [];
  let source: "pexels" | "pixabay" = "pexels";
  const reqOrigin = new URL(c.req.url).origin;
  const wrapMedia = (rawUrl: string) => `${reqOrigin}/api/broll/media?url=${encodeURIComponent(rawUrl)}`;

  // Tier 1: Pexels
  if (pexelsKey) {
    try {
      const pexelsUrl = `https://api.pexels.com/videos/search?query=${encodeURIComponent(qRaw)}&orientation=${orientation}&per_page=${perPage}&size=medium`;
      const res = await fetchWithTimeout(
        pexelsUrl,
        { headers: { Authorization: pexelsKey } },
        BROLL_TIMEOUT_MS,
        "pexels"
      );
      if (res.ok) {
        const data = (await res.json()) as { videos?: PexelsVideoEntry[] };
        items = (data.videos ?? [])
          .map((v): (StockOut & { _score: number }) | null => {
            const best = pickBestPexelsMp4(v.video_files);
            if (!best?.link || !v.image) return null;
            const w = best.width ?? v.width ?? 0;
            const h = best.height ?? v.height ?? 0;
            const dur = typeof v.duration === "number" ? v.duration : 0;
            const slug = `${best.link} ${v.image}`;
            return {
              id: String(v.id ?? best.id ?? ""),
              keyword: qRaw,
              provider: "pexels",
              thumbnail: v.image,
              thumbnailUrl: v.image,
              videoUrl: wrapMedia(best.link),
              width: w,
              height: h,
              duration: dur,
              author: v.user?.name?.trim() || "Pexels creator",
              _score: scoreBrollCandidate(qRaw, slug, orientation, w, h, dur),
            };
          })
          .filter((item): item is StockOut & { _score: number } => item !== null && item.id.length > 0)
          .sort((a, b) => b._score - a._score)
          .map(({ _score: _omit, ...rest }) => rest);
      } else {
        const detail = await readSafeErrorBody(res);
        console.warn(JSON.stringify({ event: "provider_error", provider: "pexels", status: res.status, detail }));
      }
    } catch {
      console.warn(JSON.stringify({ event: "provider_error", provider: "pexels", status: 0, detail: "network_error" }));
    }
  }

  // Tier 2: Pixabay auto-failover if Pexels is unconfigured, errored, or returned 0 hits
  if (items.length === 0 && pixabayKey) {
    source = "pixabay";
    try {
      const pbUrl = `https://pixabay.com/api/videos/?key=${encodeURIComponent(pixabayKey)}&q=${encodeURIComponent(qRaw)}&per_page=${perPage}&safesearch=true`;
      const res = await fetchWithTimeout(pbUrl, undefined, BROLL_TIMEOUT_MS, "pixabay");
      if (res.ok) {
        const data = (await res.json()) as { hits?: PixabayVideoHit[] };
        items = (data.hits ?? [])
          .map((h): (StockOut & { _score: number }) | null => {
            const variant = h.videos?.medium?.url ? h.videos.medium : h.videos?.small?.url ? h.videos.small : h.videos?.tiny;
            if (!variant?.url || !h.id || !variant.url.startsWith("https://")) return null;
            const thumb = variant.thumbnail || h.videos?.small?.thumbnail || "";
            const w = variant.width ?? 0;
            const hPx = variant.height ?? 0;
            const dur = typeof h.duration === "number" ? h.duration : 0;
            return {
              id: `pxb-${h.id}`,
              keyword: qRaw,
              provider: "pixabay",
              thumbnail: thumb,
              thumbnailUrl: thumb,
              videoUrl: wrapMedia(variant.url),
              width: w,
              height: hPx,
              duration: dur,
              author: h.user?.trim() || "Pixabay creator",
              _score: scoreBrollCandidate(qRaw, h.tags ?? "", orientation, w, hPx, dur),
            };
          })
          .filter((item): item is StockOut & { _score: number } => item !== null && item.id.length > 0)
          .sort((a, b) => b._score - a._score)
          .map(({ _score: _omit, ...rest }) => rest);
      } else {
        const detail = await readSafeErrorBody(res);
        console.warn(JSON.stringify({ event: "provider_error", provider: "pixabay", status: res.status, detail }));
      }
    } catch {
      console.warn(JSON.stringify({ event: "provider_error", provider: "pixabay", status: 0, detail: "network_error" }));
    }
  }

  const body = JSON.stringify({ ok: true, configured: true, source, items });
  if (items.length > 0) {
    const cacheResp = new Response(body, {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "public, max-age=86400",
      },
    });
    c.executionCtx.waitUntil(cache.put(cacheReq, cacheResp.clone()));
  }

  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "X-Broll-Cache": "MISS",
    },
  });
});

/* ---------- GET /api/broll/media — CORS-safe Pexels/Vimeo/Pixabay Range streaming proxy ---------- */
app.options("/api/broll/media", () => {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
      "Access-Control-Allow-Headers": "Range, Content-Type",
      "Access-Control-Expose-Headers": "Content-Range, Content-Length, Accept-Ranges",
      "Cross-Origin-Resource-Policy": "cross-origin",
      "Access-Control-Max-Age": "86400",
    },
  });
});

app.get("/api/broll/media", async (c) => {
  const raw = (c.req.query("url") ?? "").trim();
  if (!raw || raw.length > 2048) {
    return c.json({ ok: false, error: "bad_request", message: "Missing or invalid 'url' parameter." }, 400);
  }
  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    return c.json({ ok: false, error: "bad_request", message: "Invalid URL." }, 400);
  }

  const host = target.hostname.toLowerCase();
  const hostAllowed =
    host === "player.vimeo.com" ||
    host === "pexels.com" ||
    host.endsWith(".pexels.com") ||
    host === "pixabay.com" ||
    host.endsWith(".pixabay.com");
  if (target.protocol !== "https:" || !hostAllowed) {
    return c.json({ ok: false, error: "forbidden_host", message: "Only Pexels / Vimeo / Pixabay HTTPS media URLs are allowed." }, 400);
  }

  const upstreamHeaders: Record<string, string> = {};
  const range = c.req.header("Range");
  if (range) upstreamHeaders["Range"] = range;

  let res: Response;
  try {
    res = await fetch(target.toString(), { headers: upstreamHeaders, redirect: "follow" });
  } catch {
    return c.json({ ok: false, error: "upstream_error", message: "Could not fetch B-roll media." }, 502);
  }

  if (!res.ok && res.status !== 206) {
    return c.json({ ok: false, error: "upstream_error", message: `Media upstream returned HTTP ${res.status}.` }, 502);
  }

  const outHeaders = new Headers();
  outHeaders.set("Content-Type", res.headers.get("Content-Type") || "video/mp4");
  const contentRange = res.headers.get("Content-Range");
  if (contentRange) outHeaders.set("Content-Range", contentRange);
  const contentLength = res.headers.get("Content-Length");
  if (contentLength) outHeaders.set("Content-Length", contentLength);
  outHeaders.set("Accept-Ranges", res.headers.get("Accept-Ranges") || "bytes");
  outHeaders.set("Access-Control-Allow-Origin", "*");
  outHeaders.set("Access-Control-Expose-Headers", "Content-Range, Content-Length, Accept-Ranges");
  outHeaders.set("Cross-Origin-Resource-Policy", "cross-origin");
  outHeaders.set("Cache-Control", "public, max-age=86400, s-maxage=604800");

  return new Response(res.body, {
    status: res.status === 206 ? 206 : 200,
    headers: outHeaders,
  });
});

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledEvent, env: Bindings, ctx: ExecutionContext) {
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return;
    ctx.waitUntil(
      fetch(`${env.SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/users?select=id&limit=1`, {
        headers: supabaseServiceHeaders(env.SUPABASE_SERVICE_ROLE_KEY),
      })
        .then((r) => {
          console.log(JSON.stringify({ event: "supabase_keepalive", status: r.status }));
        })
        .catch((e) => {
          console.warn(JSON.stringify({ event: "supabase_keepalive_failed", reason: safeErrorSnippet(String(e)) }));
        })
    );
  },
};
