/* Privacy-safe 5-event funnel analytics (Phase 5).
   Zero PII, zero cookies, non-blocking sendBeacon/fetch.
   Silently no-ops when VITE_API_BASE_URL is not configured. */

export type FunnelEventName =
  | "visited"
  | "uploaded_video"
  | "generated_preview"
  | "clicked_export"
  | "hit_paywall";

const SESSION_KEY = "zerocut:sid:v1";

function getSessionId(): string {
  try {
    let sid = sessionStorage.getItem(SESSION_KEY);
    if (!sid) {
      sid =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID().slice(0, 16)
          : Math.random().toString(36).slice(2, 14);
      sessionStorage.setItem(SESSION_KEY, sid);
    }
    return sid;
  } catch {
    return "anon";
  }
}

export function trackEvent(
  event: FunnelEventName,
  meta?: Record<string, string | number | boolean>
): void {
  const base = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, "");
  if (!base || typeof window === "undefined") return;

  const payload = JSON.stringify({
    event,
    session_id: getSessionId(),
    meta,
  });
  const url = `${base}/api/events`;

  try {
    if (navigator.sendBeacon) {
      const blob = new Blob([payload], { type: "application/json" });
      if (navigator.sendBeacon(url, blob)) return;
    }
  } catch {
    /* fall through to keepalive fetch */
  }

  try {
    void fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    /* non-fatal */
  }
}

/** Fire "visited" strictly once per browser session. */
export function trackVisitedOnce(surface: "landing" | "studio"): void {
  const flag = `zerocut:visited:${surface}`;
  try {
    if (sessionStorage.getItem(flag)) return;
    sessionStorage.setItem(flag, "1");
  } catch {
    /* ignore */
  }
  trackEvent("visited", { surface });
}
