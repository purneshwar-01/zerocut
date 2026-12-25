/* ZeroCut Minimal Offline App-Shell Service Worker (Phase 4).
   Caches static app shell so local silence-cutting works offline.
   STRICTLY bypasses /api/*, *.supabase.co, and non-GET requests so Auth & AI
   never receive stale or broken responses. */

const CACHE_NAME = "zerocut-shell-v1";
const CORE_SHELL = ["/", "/studio", "/icon.svg", "/manifest.webmanifest"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_SHELL))
      .catch(() => undefined)
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  // Strictly bypass API routes, Supabase, workers, and cross-origin dynamic endpoints
  if (url.pathname.startsWith("/api/")) return;
  if (url.hostname.endsWith(".supabase.co")) return;
  if (url.hostname.endsWith(".workers.dev") && url.origin !== self.location.origin) return;
  if (url.origin !== self.location.origin) return;

  // Navigation requests: network-first, falling back to cached shell for offline /studio
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            void caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((m) => m || caches.match("/studio") || caches.match("/")))
    );
    return;
  }

  // Same-origin static assets: stale-while-revalidate
  event.respondWith(
    caches.match(req).then((cached) => {
      const fetchPromise = fetch(req)
        .then((res) => {
          if (res.ok && res.type === "basic") {
            const copy = res.clone();
            void caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || fetchPromise;
    })
  );
});
