/* Optional lightweight Sentry error reporter (Phase 5).
   Strictly gated on import.meta.env.VITE_SENTRY_DSN — zero runtime overhead
   and zero bundle bloat when DSN is unset. */

interface ParsedDsn {
  endpoint: string;
  key: string;
}

function parseDsn(raw: string): ParsedDsn | null {
  try {
    const u = new URL(raw);
    const projectId = u.pathname.replace(/^\/+/, "");
    if (!projectId || !u.username) return null;
    return {
      endpoint: `${u.protocol}//${u.host}/api/${projectId}/store/`,
      key: u.username,
    };
  } catch {
    return null;
  }
}

export function reportError(error: Error, context?: Record<string, string>): void {
  const dsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;
  if (!dsn) return;
  const parsed = parseDsn(dsn);
  if (!parsed) return;

  try {
    const body = JSON.stringify({
      event_id:
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID().replace(/-/g, "")
          : Math.random().toString(16).slice(2).padEnd(32, "0"),
      timestamp: new Date().toISOString(),
      platform: "javascript",
      level: "error",
      logger: "zerocut",
      exception: {
        values: [
          {
            type: error.name || "Error",
            value: (error.message || "Unknown error").slice(0, 500),
          },
        ],
      },
      extra: context ?? {},
    });

    const authHeader = `Sentry sentry_version=7, sentry_key=${parsed.key}, sentry_client=zerocut/1.0`;
    void fetch(`${parsed.endpoint}?sentry_key=${encodeURIComponent(parsed.key)}&sentry_version=7`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Sentry-Auth": authHeader,
      },
      body,
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    /* never crash while reporting crashes */
  }
}
