/* Zero-API-Key Real B-Roll Engine (ZeroCut V3.1).
   - Extracts concrete visual English noun queries from EN/HI/Hinglish transcripts
   - Fetches real high-res photography from Wikimedia Commons public CORS API (`origin=*`)
   - Preloads with `crossOrigin="anonymous"` and verifies naturalWidth >= 640 BEFORE adding to Timeline
   - Caches HTMLImageElement in memory for 60fps Preview <-> WebCodecs MP4 parity
   - Renders smooth eased Ken Burns (1.00x -> 1.12x zoom + gentle pan + subtle film grade) */

import type { AIWordTimestamp, BrollClip, VideoAspect } from "./types";

export interface RealBrollSlot {
  start: number;
  end: number;
  query: string;
}

const HINGLISH_NOUN_MAP: Record<string, string> = {
  paisa: "cash currency",
  paise: "cash currency",
  money: "cash currency",
  revenue: "stock chart",
  profit: "stock chart",
  growth: "stock chart",
  market: "stock exchange",
  invest: "stock chart",
  investment: "stock chart",
  salary: "banknotes desk",
  startup: "modern office team",
  business: "city skyscraper office",
  company: "modern office building",
  podcast: "studio microphone",
  mic: "studio microphone",
  interview: "podcast studio",
  studio: "recording studio",
  coding: "laptop screen code",
  code: "laptop screen code",
  developer: "computer programmer desk",
  app: "smartphone hand",
  software: "laptop workspace",
  laptop: "laptop desk",
  computer: "desktop computer setup",
  phone: "smartphone screen",
  mobile: "smartphone screen",
  camera: "cinema camera lens",
  video: "film camera studio",
  editing: "video editing monitor",
  youtube: "studio camera light",
  creator: "content creator studio",
  audience: "concert crowd audience",
  ai: "server data center",
  technology: "server data center",
  server: "server data center",
  data: "server data center",
  book: "open book library",
  books: "bookshelf library",
  read: "open book coffee",
  coffee: "coffee cup desk",
  city: "city skyline sunset",
  travel: "airplane window clouds",
  car: "sports car highway",
  gym: "fitness gym weights",
  workout: "fitness gym training",
  health: "running sunrise track",
  team: "office meeting teamwork",
  office: "modern office workspace",
  desk: "minimalist desk workspace",
  time: "analog clock closeup",
  future: "futuristic city skyline",
};

const REJECT_TITLE_RE = /\b(logo|icon|map|chart|diagram|flag|coat_of_arms|signature|stamp|drawing|svg|pdf|vector|symbol|emblem|banner|poster|screenshot|placeholder|blank)\b/i;

const imageCache = new Map<string, HTMLImageElement>();

export function getCachedBrollImage(url: string): HTMLImageElement | null {
  const img = imageCache.get(url);
  return img && img.complete && img.naturalWidth >= 640 ? img : null;
}

/** Extract 2–4 concrete, visual English noun queries spaced across 15% -> 88% of the video. */
export function extractBrollQueries(
  words: AIWordTimestamp[],
  durationSec: number,
  maxQueries = 4
): RealBrollSlot[] {
  const dur = Math.max(8, durationSec);
  const target = Math.max(2, Math.min(maxQueries, dur > 120 ? 4 : dur > 35 ? 3 : 2));
  const startBound = dur * 0.15;
  const endBound = dur * 0.88;
  const span = Math.max(4, endBound - startBound);
  const bucketSize = span / target;

  const usedQueries = new Set<string>();
  const slots: RealBrollSlot[] = [];

  for (let i = 0; i < target; i++) {
    const bStart = startBound + i * bucketSize;
    const bEnd = bStart + bucketSize;
    const bucketWords = words.filter((w) => w.start >= bStart && w.start < bEnd);

    let chosenQuery = "";
    let chosenTime = bStart + Math.min(1.5, bucketSize * 0.25);

    for (const w of bucketWords) {
      const clean = w.word.toLowerCase().replace(/[^a-z]/g, "");
      if (clean.length < 2) continue;
      const mapped = HINGLISH_NOUN_MAP[clean];
      if (mapped && !usedQueries.has(mapped)) {
        chosenQuery = mapped;
        chosenTime = w.start;
        break;
      }
    }

    if (!chosenQuery) {
      const fallbacks = ["modern office workspace", "studio microphone", "city skyline sunset", "laptop desk"];
      chosenQuery = fallbacks.find((f) => !usedQueries.has(f)) ?? fallbacks[i % fallbacks.length];
    }

    usedQueries.add(chosenQuery);
    const start = Math.round(Math.max(2, Math.min(dur - 3.2, chosenTime)) * 100) / 100;
    const end = Math.round(Math.min(dur - 0.4, start + 3.6) * 100) / 100;
    if (end - start >= 2.0) {
      slots.push({ start, end, query: chosenQuery });
    }
  }

  return slots;
}

interface WikimediaPage {
  title?: string;
  imageinfo?: Array<{
    url?: string;
    thumburl?: string;
    width?: number;
    height?: number;
    mime?: string;
  }>;
}

/** Query Wikimedia Commons public CORS API and return verified high-res JPEG/PNG URLs. */
export async function searchWikimediaBrollUrls(
  query: string,
  aspect: VideoAspect = "portrait",
  limit = 6
): Promise<Array<{ url: string; thumbnail: string; width: number; height: number; title: string }>> {
  const q = query.trim();
  if (!q) return [];
  const api =
    `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6` +
    `&gsrsearch=${encodeURIComponent(`${q} photo`)}&gsrlimit=${Math.max(4, Math.min(10, limit))}` +
    `&prop=imageinfo&iiprop=url|size|mime&iiurlwidth=1280&format=json&origin=*`;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 7000);
  try {
    const res = await fetch(api, { signal: ctrl.signal, referrerPolicy: "no-referrer" });
    if (!res.ok) return [];
    const data = (await res.json()) as { query?: { pages?: Record<string, WikimediaPage> } };
    const pages = Object.values(data.query?.pages ?? {});
    const candidates: Array<{ url: string; thumbnail: string; width: number; height: number; title: string; score: number }> = [];

    for (const p of pages) {
      const title = p.title ?? "";
      if (REJECT_TITLE_RE.test(title)) continue;
      const info = p.imageinfo?.[0];
      if (!info) continue;
      const mime = (info.mime ?? "").toLowerCase();
      if (mime !== "image/jpeg" && mime !== "image/png") continue;
      const url = info.thumburl || info.url || "";
      if (!url.startsWith("https://")) continue;
      if (/\.(svg|pdf|tif|tiff|gif|webp)(\?|$)/i.test(url)) continue;
      const w = info.width ?? 0;
      const h = info.height ?? 0;
      if (w < 640 || h < 420) continue;

      const ratio = w / Math.max(1, h);
      const wantsPortrait = aspect === "portrait";
      const ratioScore = wantsPortrait
        ? ratio <= 1.1 ? 3 : ratio <= 1.5 ? 2 : 1
        : ratio >= 1.25 ? 3 : 1;
      candidates.push({
        url,
        thumbnail: info.thumburl || url,
        width: w,
        height: h,
        title: title.replace(/^File:/i, "").replace(/\.[^.]+$/, "").slice(0, 40),
        score: ratioScore + (mime === "image/jpeg" ? 1 : 0),
      });
    }

    candidates.sort((a, b) => b.score - a.score);
    return candidates.map(({ url, thumbnail, width, height, title }) => ({
      url,
      thumbnail,
      width,
      height,
      title,
    }));
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/** Preload image with anonymous CORS and verify `naturalWidth >= 640` before allowing on Timeline. */
export function preloadVerifiedBrollImage(url: string, timeoutMs = 6500): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  const cached = getCachedBrollImage(url);
  if (cached) return Promise.resolve(cached);

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.referrerPolicy = "no-referrer";
    let settled = false;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (ok && img.complete && img.naturalWidth >= 640) {
        imageCache.set(url, img);
        resolve(img);
      } else {
        resolve(null);
      }
    };
    const timer = setTimeout(() => done(false), timeoutMs);
    img.onload = () => done(true);
    img.onerror = () => done(false);
    img.src = url;
  });
}

/** Fetch ONE verified Wikimedia photo for a query (used by Auto-Edit + Swap Query button). */
export async function fetchVerifiedWikimediaClip(
  query: string,
  aspect: VideoAspect,
  skipUrls?: Set<string>
): Promise<{ url: string; thumbnail: string; author: string } | null> {
  const candidates = await searchWikimediaBrollUrls(query, aspect, 8);
  for (const c of candidates) {
    if (skipUrls?.has(c.url)) continue;
    const loaded = await preloadVerifiedBrollImage(c.url);
    if (loaded) {
      return {
        url: c.url,
        thumbnail: c.thumbnail,
        author: "Wikimedia Commons",
      };
    }
  }
  return null;
}

/**
 * Resolve verified real B-Roll clips:
 * 1) Prioritize any existing user local B-Roll clips FIRST
 * 2) Fill remaining slots with verified Wikimedia Commons CORS photography
 * 3) NEVER return unverified / empty / ghost clips!
 */
export async function resolveRealBrollSlots(opts: {
  words: AIWordTimestamp[];
  durationSec: number;
  videoAspect: VideoAspect;
  userLocalClips?: BrollClip[];
  maxSlots?: number;
}): Promise<BrollClip[]> {
  const out: BrollClip[] = [];
  const locals = (opts.userLocalClips ?? []).filter((c) => c.source === "local" && Boolean(c.url));
  const usedUrls = new Set<string>(locals.map((c) => c.url));
  for (const lc of locals) out.push(lc);

  const slots = extractBrollQueries(opts.words, opts.durationSec, opts.maxSlots ?? 4);
  const remainingSlots = slots.filter(
    (sl) => !out.some((existing) => sl.start < existing.end + 1.0 && sl.end > existing.start - 1.0)
  );

  const fetched = await Promise.all(
    remainingSlots.map(async (sl, idx) => {
      const hit = await fetchVerifiedWikimediaClip(sl.query, opts.videoAspect, usedUrls);
      if (!hit) return null;
      usedUrls.add(hit.url);
      const displayMode = idx % 2 === 0 ? "split" : "fullscreen";
      const clip: BrollClip = {
        id: `wm-${Date.now().toString(36)}-${idx}`,
        start: sl.start,
        end: sl.end,
        source: "wikimedia",
        provider: "wikimedia",
        mediaType: "image",
        url: hit.url,
        thumbnail: hit.thumbnail,
        query: sl.query,
        keyword: sl.query,
        layout: "full",
        displayMode,
        author: hit.author,
      };
      return clip;
    })
  );

  for (const clip of fetched) {
    if (clip && clip.url) out.push(clip);
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * Cinematic Ken Burns renderer for image B-Roll:
 * smooth eased 1.00x -> 1.12x slow zoom + gentle pan + subtle film contrast grade.
 */
export function drawKenBurnsImage(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  srcW: number,
  srcH: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  progress: number,
  panDir = 1
): void {
  const p = Math.max(0, Math.min(1, progress));
  // Smooth ease-in-out cubic
  const eased = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
  const zoom = 1.0 + eased * 0.12;
  const panX = (eased - 0.5) * 0.055 * dw * (panDir >= 0 ? 1 : -1);
  const panY = (eased - 0.5) * 0.03 * dh;

  const boxRatio = dw / Math.max(1, dh);
  const srcRatio = srcW / Math.max(1, srcH);
  let drawW = dw;
  let drawH = dh;
  if (srcRatio > boxRatio) {
    drawH = dh * zoom;
    drawW = drawH * srcRatio;
  } else {
    drawW = dw * zoom;
    drawH = drawW / srcRatio;
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(dx, dy, dw, dh);
  ctx.clip();
  ctx.filter = "contrast(1.06) saturate(1.05)";
  ctx.drawImage(
    img,
    dx + (dw - drawW) / 2 + panX,
    dy + (dh - drawH) / 2 + panY,
    drawW,
    drawH
  );
  ctx.filter = "none";
  // Soft cinematic edge vignette inside B-Roll window
  const vig = ctx.createRadialGradient(
    dx + dw * 0.5,
    dy + dh * 0.5,
    Math.min(dw, dh) * 0.3,
    dx + dw * 0.5,
    dy + dh * 0.5,
    Math.max(dw, dh) * 0.72
  );
  vig.addColorStop(0, "rgba(0,0,0,0)");
  vig.addColorStop(1, "rgba(0,0,0,0.28)");
  ctx.fillStyle = vig;
  ctx.fillRect(dx, dy, dw, dh);
  ctx.restore();
}
