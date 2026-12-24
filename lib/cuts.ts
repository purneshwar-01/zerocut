/* Cut model: keep segments, merging, undo, highlights, retake detection. */

import type { Cut, KeepSegment, Settings, TranscriptSegment } from "./types";
import { uid } from "./types";

/** Merge overlapping/adjacent enabled cuts. */
export function mergeCuts(cuts: Cut[], epsilon = 0.04): Cut[] {
  const active = cuts.filter((c) => !c.disabled).sort((a, b) => a.start - b.start);
  const merged: Cut[] = [];
  for (const c of active) {
    const last = merged[merged.length - 1];
    if (last && c.start <= last.end + epsilon) {
      if (c.end > last.end) last.end = c.end;
    } else {
      merged.push({ ...c });
    }
  }
  return merged;
}

/** Complement of merged cuts inside [0, duration]. */
export function keepSegments(cuts: Cut[], duration: number): KeepSegment[] {
  const merged = mergeCuts(cuts);
  const segs: KeepSegment[] = [];
  let t = 0;
  for (const c of merged) {
    if (c.start > t) segs.push({ start: t, end: Math.min(c.start, duration) });
    t = Math.max(t, c.end);
  }
  if (t < duration) segs.push({ start: t, end: duration });
  return segs.filter((s) => s.end - s.start > 0.02);
}

export function totalCutTime(cuts: Cut[]): number {
  return mergeCuts(cuts).reduce((a, c) => a + (c.end - c.start), 0);
}

export function finalDuration(cuts: Cut[], duration: number): number {
  return Math.max(0, duration - totalCutTime(cuts));
}

/** Find cut at/around time t (within tolerance), for jump-prev/next. */
export function nextCutStart(cuts: Cut[], t: number): number | null {
  const merged = mergeCuts(cuts);
  for (const c of merged) if (c.end > t + 0.05) return c.start;
  return null;
}
export function prevCutEnd(cuts: Cut[], t: number): number | null {
  const merged = mergeCuts(cuts);
  for (let i = merged.length - 1; i >= 0; i--) if (merged[i].start < t - 0.05) return merged[i].end;
  return null;
}

/** Toggle a manual cut region. If the region already overlaps cuts, remove them there. */
export function toggleRegion(cuts: Cut[], start: number, end: number, kind: Cut["kind"] = "manual", label?: string): Cut[] {
  if (end <= start) [start, end] = [end, start];
  const overlaps = cuts.filter((c) => !c.disabled && c.start < end && c.end > start);
  if (overlaps.length > 0) {
    // remove overlapping cuts (acts as a toggle)
    return cuts.filter((c) => !(c.start < end && c.end > start));
  }
  return [...cuts, { id: uid(), start, end, kind, label }];
}

/** Micro jump-cut: delete `width` seconds centered on t. */
export function microCut(cuts: Cut[], t: number, width = 0.24): Cut[] {
  const start = Math.max(0, t - width / 2);
  const end = start + width;
  return toggleRegion(cuts, start, end, "manual", "Jump cut");
}

/** Add one cut (manual), replacing overlaps. */
export function addCut(cuts: Cut[], start: number, end: number, kind: Cut["kind"], label?: string): Cut[] {
  return [...cuts.filter((c) => !(c.start < end && c.end > start)), { id: uid(), start, end, kind, label }];
}

/**
 * Highlights: score keep segments by speech energy + speech density,
 * greedily pick highest-scoring segments until target seconds reached.
 * Returns the cuts that REMOVE everything else.
 */
export function highlightCuts(
  cuts: Cut[],
  duration: number,
  transcript: TranscriptSegment[],
  rms: Float32Array | null,
  windowMs: number,
  targetSeconds: number
): Cut[] {
  const keeps = keepSegments(cuts, duration);
  if (keeps.length === 0) return [];

  const speechP90 = rms
    ? ((): number => {
        const sorted = Float32Array.from(rms).sort();
        return sorted[Math.round((sorted.length - 1) * 0.9)] || 1;
      })()
    : 1;

  const wordsIn = (s: number, e: number): number => {
    let w = 0;
    for (const seg of transcript) {
      if (seg.end > s && seg.start < e) w += seg.text.trim().split(/\s+/).length;
    }
    return w;
  };

  const scored = keeps.map((k) => {
    const len = k.end - k.start;
    const words = wordsIn(k.start, k.end);
    let energy = 0;
    if (rms && windowMs > 0) {
      const i0 = Math.floor((k.start * 1000) / windowMs);
      const i1 = Math.ceil((k.end * 1000) / windowMs);
      let sum = 0;
      let n = 0;
      for (let i = Math.max(0, i0); i < Math.min(rms.length, i1); i++) {
        sum += rms[i];
        n++;
      }
      energy = n ? sum / n / speechP90 : 0.5;
    }
    const density = len > 0 ? words / len : 0; // words per second
    const score = density * 1.0 + energy * 0.8;
    return { ...k, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const chosen: KeepSegment[] = [];
  let acc = 0;
  for (const s of scored) {
    if (acc >= targetSeconds) break;
    if (acc + (s.end - s.start) > targetSeconds + 12) continue; // skip huge segments that blow the budget
    chosen.push({ start: s.start, end: s.end });
    acc += s.end - s.start;
  }
  chosen.sort((a, b) => a.start - b.start);
  if (chosen.length === 0) return [];

  // cuts = complement of chosen
  const out: Cut[] = [];
  let t = 0;
  for (const c of chosen) {
    if (c.start > t + 0.05) out.push({ id: uid(), start: t, end: c.start, kind: "highlight", label: "Not in highlights" });
    t = Math.max(t, c.end);
  }
  if (t < duration - 0.05) out.push({ id: uid(), start: t, end: duration, kind: "highlight", label: "Not in highlights" });
  return out;
}

/** Normalize text for similarity comparison. */
function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9\u0900-\u097F\s]/g, "").replace(/\s+/g, " ").trim();
}

function jaccard(a: string, b: string): number {
  const wa = new Set(a.split(" ").filter(Boolean));
  const wb = new Set(b.split(" ").filter(Boolean));
  if (wa.size === 0 && wb.size === 0) return 0;
  let inter = 0;
  for (const w of wa) if (wb.has(w)) inter++;
  const uni = wa.size + wb.size - inter;
  return uni === 0 ? 0 : inter / uni;
}

const FILLER_RE = (words: string[]): RegExp => {
  const core = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return new RegExp(`^(\\b(${core})\\b[\\s.,!?]*)+$`, "i");
};

/**
 * Flag filler-only segments and retakes (first occurrence of repeated phrasing).
 * Retakes: a segment highly similar to a following segment -> cut the first.
 */
export function flagTranscript(
  transcript: TranscriptSegment[],
  settings: Settings
): { transcript: TranscriptSegment[]; cuts: Cut[] } {
  const cuts: Cut[] = [];
  const t = transcript.map((s) => ({ ...s, flagged: null as TranscriptSegment["flagged"] }));
  const fillerRe = FILLER_RE(settings.fillerWords);

  for (let i = 0; i < t.length; i++) {
    const text = norm(t[i].text);
    if (text && fillerRe.test(text) && t[i].end - t[i].start < 2.5) {
      t[i].flagged = "filler";
      cuts.push({ id: uid(), start: t[i].start, end: Math.max(t[i].end, t[i].start + 0.15), kind: "filler", label: `Filler: "${t[i].text.trim()}"` });
    }
  }

  for (let i = 0; i < t.length - 1; i++) {
    if (t[i].flagged) continue;
    const a = norm(t[i].text);
    if (a.split(" ").length < 3) continue; // too short to judge
    for (let j = i + 1; j < Math.min(t.length, i + 6); j++) {
      const b = norm(t[j].text);
      if (!b) continue;
      const sim = jaccard(a, b);
      if (sim >= settings.retakeSimilarity) {
        // keep the LAST take, cut the first (and anything between them that repeats)
        t[i].flagged = "retake";
        t[i].matchedWith = j;
        cuts.push({ id: uid(), start: t[i].start, end: Math.min(t[j].start, t[i].end + 8), kind: "retake", label: `Retake of "${t[j].text.trim().slice(0, 48)}…"` });
        break;
      }
    }
  }
  return { transcript: t, cuts };
}
