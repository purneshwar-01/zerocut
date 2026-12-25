/* ZeroCut API — Hono on Cloudflare Workers.
   Phase 1 shell: strict CORS, Supabase JWT auth middleware, health / me /
   credits / projects routes. No secrets in code — everything comes from env. */

import { Hono } from "hono";
import type { MiddlewareHandler } from "hono";
import { z } from "zod";

interface Bindings {
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_JWT_SECRET?: string;
  ALLOWED_ORIGIN?: string;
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
        "Access-Control-Allow-Headers": "Authorization,Content-Type",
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
  return c.json({ ok: false, error: "internal_error", message: err.message }, 500);
});

/* ---------- health ---------- */
app.get("/api/health", (c) =>
  c.json({ ok: true, service: "zerocut-api" })
);

/* ---------- Supabase bearer auth middleware ----------
   Verifies the access token against Supabase /auth/v1/user and attaches
   userId + email to the context. Returns 503 when Supabase isn't configured. */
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
  } catch (e) {
    return c.json({ ok: false, error: "auth_failed", message: (e as Error).message }, 401);
  }
};

/* ---------- Supabase REST helper (service role, server-only) ---------- */
async function sbFetch<T>(
  env: Bindings,
  path: string,
  init?: RequestInit
): Promise<T | null> {
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return null;
  const res = await fetch(`${SUPABASE_URL.replace(/\/+$/, "")}${path}`, {
    ...init,
    headers: {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) return null;
  const text = await res.text();
  if (!text) return null;
  return JSON.parse(text) as T;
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

export default app;
