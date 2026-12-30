/* 100% Local Smart AI Director (ZeroCut V3.0A).
   Blazing-fast (<50ms), zero-API, deterministic edit planner running completely on-device.
   Analyzes transcript words + Web Audio RMS energy telemetry + aspect/face count to build:
   - Niche auto-detection (podcast_interview vs talking_head)
   - Full-video balanced Motion Graphics (0% -> 95%, zero front-loading)
   - Small-Small-BIG emphasis keywords
   - 6 tasteful deterministic Video Effects spaced cleanly without clashing with cutaways */

import type {
  AIBlueprint,
  AIWordTimestamp,
  AIZoomPoint,
  MotionGraphicItem,
  MotionThemeId,
  PacingIntensity,
  TranscriptSegment,
  VideoArchetype,
  VideoAspect,
  VideoEffectItem,
  VideoEffectKind,
  VideoFormat,
} from "./types";
import { detectTrueRetakes } from "./audio";
import type { VideoTelemetryResult } from "./videoTelemetry";

const NUMBER_RE = /(?:₹|\$|€|£)?\d[\d,.]*\s*(?:%|x|×|k|m|b|cr|lakh|crore|million|billion|years?|yrs?|months?|days?|hours?|hrs?|mins?|users?|customers?|views?)?/i;
const STEP_RE = /\b(first|second|third|fourth|step\s*\d+|pehle|doosra|teesra|finally|lastly|number\s*one|number\s*two|number\s*three|reasons?|tips?|rules?|things?)\b/i;
const CONTRAST_RE = /\b(vs\.?|versus|instead\s+of|before|after|wrong|right|mistake|truth|myth|reality|nahi|balki|lekin|however)\b/i;
const HOOK_ALERT_RE = /\b(wait|secret|stop|truth|reality|mistake|sunno|sach|never|warning|listen)\b/i;

const FILLER_WORDS = new Set([
  "um", "uh", "erm", "hmm", "mmm", "umm", "uhh", "matlab", "arre",
]);

const STOPWORDS = new Set([
  "the", "and", "for", "that", "this", "with", "are", "was", "were", "have", "has", "had",
  "you", "your", "from", "into", "about", "what", "when", "where", "which", "will", "just",
  "like", "they", "them", "their", "then", "than", "very", "also", "more", "some", "been",
  "hai", "hain", "aur", "mein", "bhi", "toh", "woh", "yeh", "kya", "nahi", "kar", "kiya",
]);

function groupIntoSentences(words: AIWordTimestamp[]): Array<{ start: number; end: number; text: string; words: AIWordTimestamp[] }> {
  const sentences: Array<{ start: number; end: number; text: string; words: AIWordTimestamp[] }> = [];
  let buf: AIWordTimestamp[] = [];

  const flush = () => {
    if (buf.length === 0) return;
    sentences.push({
      start: buf[0].start,
      end: Math.max(buf[0].start + 0.4, buf[buf.length - 1].end),
      text: buf.map((w) => w.word).join(" ").trim(),
      words: buf,
    });
    buf = [];
  };

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (buf.length > 0 && w.start - buf[buf.length - 1].end > 0.75) {
      flush();
    }
    buf.push(w);
    if (buf.length >= 14 || /[.!?।]$/.test(w.word)) {
      flush();
    }
  }
  flush();
  return sentences;
}

function parseNumericStat(text: string): { value: number; unit: string } | null {
  const m = text.match(/(₹|\$|€|£)?\s*(\d+(?:[.,]\d+)?)\s*(%|x|×|k|m|b|cr|lakh|crore|years?|yrs?|months?|days?|hours?|hrs?|users?|views?)?/i);
  if (!m) return null;
  const num = parseFloat(m[2].replace(/,/g, ""));
  if (!isFinite(num) || num <= 0 || num > 1_000_000) return null;
  const rawUnit = (m[3] || m[1] || "").trim();
  const unit = rawUnit === "×" ? "x" : rawUnit;
  return { value: num, unit };
}

function pickEmphasisWords(words: AIWordTimestamp[]): string[] {
  const scores = new Map<string, number>();
  for (const w of words) {
    const clean = w.word.toLowerCase().replace(/^[^a-z0-9\u0900-\u097f%₹$]+|[^a-z0-9\u0900-\u097f%₹$+]+$/gi, "");
    if (!clean || clean.length < 3 || STOPWORDS.has(clean) || FILLER_WORDS.has(clean)) continue;
    let sc = 1;
    if (/\d/.test(clean)) sc += 5;
    if (/^(never|always|secret|truth|mistake|free|fast|scale|viral|growth|profit|stop|now|zero|best|worst|critical)$/i.test(clean)) sc += 3;
    if (clean.length >= 7) sc += 1;
    scores.set(clean, Math.max(scores.get(clean) ?? 0, sc));
  }
  return Array.from(scores.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 22)
    .map(([tok]) => tok);
}

export interface LocalDirectorInput {
  words: AIWordTimestamp[];
  durationSec: number;
  videoAspect: VideoAspect;
  speakerCount?: number;
  telemetry?: VideoTelemetryResult | null;
  vibe?: "snappy" | "clean" | "cinematic" | "calm";
  pacingIntensity?: PacingIntensity;
  verifiedBrollWindows?: Array<{ start: number; end: number }>;
}

export interface LocalDirectorOutput {
  blueprint: AIBlueprint;
  transcript: TranscriptSegment[];
}

export function buildLocalDirectorBlueprint(input: LocalDirectorInput): LocalDirectorOutput {
  const dur = Math.max(1, input.durationSec);
  const words = input.words;
  const sentences = groupIntoSentences(words);

  // 1) Niche auto-detection (aspect ratio + face count + turn gaps)
  const longPauses = input.telemetry?.silenceGaps.length ?? 0;
  const isPodcast =
    (input.speakerCount ?? 0) >= 2 ||
    (input.videoAspect === "landscape" && (dur > 150 || longPauses >= 6));
  const detectedArchetype: VideoArchetype = isPodcast ? "podcast_interview" : "talking_head";
  const detectedFormat: VideoFormat = dur > 120 ? "long" : "short";
  const recommendedMotionTheme: MotionThemeId = isPodcast ? "editorial_cream" : "midnight_slate";
  const recommendedCaptionStyle = isPodcast
    ? "podcast_broadcast"
    : detectedFormat === "short"
      ? "agency_pill"
      : "editorial_hierarchy";
  const pacing: PacingIntensity =
    input.pacingIntensity ?? (!isPodcast && detectedFormat === "short" ? "hyper_animated" : "balanced");

  // 2) Local fillers & true aborted retakes
  const removed_fillers = words
    .filter((w) => FILLER_WORDS.has(w.word.toLowerCase().replace(/[^a-z]/g, "")))
    .map((w) => ({ start: w.start, end: w.end, text: w.word }));

  const retakeCuts = detectTrueRetakes(words, detectedArchetype);
  const removed_retakes = retakeCuts.map((c) => ({
    start: c.start,
    end: c.end,
    reason: c.retakeText || "Aborted false start",
  }));

  // 3) Balanced full-video Motion Graphics (0% -> 95% spread, zero front-loading, 4 pro framing modes!)
  // Hyper-Animated: 2-3.5s energetic beats for Short Reels/Talking-Head; Balanced: 5-8s calmer spacing.
  const brollWins = input.verifiedBrollWindows ?? [];
  const targetMotionCount =
    pacing === "hyper_animated"
      ? detectedFormat === "long"
        ? Math.max(12, Math.min(28, Math.round(dur / 14)))
        : Math.max(5, Math.min(18, Math.round(dur / 3.4)))
      : detectedFormat === "long"
        ? Math.max(8, Math.min(18, Math.round(dur / 30)))
        : Math.min(6, Math.max(3, Math.round(dur / 14)));
  const motionGraphics: MotionGraphicItem[] = [];
  const winSize = dur / targetMotionCount;
  const clipDur = pacing === "hyper_animated" ? 2.8 : 3.4;

  const outroSafeEnd = dur > 8 ? dur - 5.0 : dur;
  const pickBestInWindow = (wStart: number, wEnd: number) =>
    sentences.filter((s) => s.start >= Math.max(1.2, wStart) && s.start < Math.min(outroSafeEnd - 1.5, wEnd));

  for (let i = 0; i < targetMotionCount; i++) {
    const wStart = i * winSize;
    const wEnd = (i + 1) * winSize;
    const candidates = pickBestInWindow(wStart, wEnd);
    let chosen =
      candidates.find(
        (c) => HOOK_ALERT_RE.test(c.text) || NUMBER_RE.test(c.text) || STEP_RE.test(c.text) || CONTRAST_RE.test(c.text)
      ) ?? candidates[0];
    // Fallback for unpunctuated long Whisper segments: pick word slice inside this window
    if (!chosen && words.length > 0) {
      const winWords = words.filter((w) => w.start >= Math.max(1.2, wStart) && w.start < Math.min(dur - 2.2, wEnd));
      if (winWords.length > 0) {
        const startIdx = words.indexOf(winWords[0]);
        const slice = words.slice(startIdx, Math.min(words.length, startIdx + 10));
        chosen = {
          start: slice[0].start,
          end: Math.max(slice[0].start + 0.4, slice[slice.length - 1].end),
          text: slice.map((w) => w.word).join(" ").trim(),
          words: slice,
        };
      }
    }
    if (!chosen) continue;

    // Avoid overlapping aborted retakes OR verified real B-Roll windows
    if (removed_retakes.some((r) => chosen.start < r.end && chosen.start + 3.2 > r.start)) continue;
    if (brollWins.some((b) => chosen.start < b.end + 0.4 && chosen.start + 3.0 > b.start - 0.4)) continue;

    const start = Math.round(Math.max(1.2, Math.min(outroSafeEnd - 1.5, chosen.start)) * 100) / 100;
    const end = Math.round(Math.min(outroSafeEnd, start + clipDur) * 100) / 100;
    if (end - start < 1.8) continue;

    const shortTitle = chosen.words.slice(0, 5).map((w) => w.word).join(" ").replace(/[.!?]+$/, "").slice(0, 48);
    if (!shortTitle || /\b(\w+(?:\s+\w+){0,2})[\s,]+\1\b/i.test(shortTitle)) continue;
    const chapterWord = chosen.words
      .map((w) => w.word.replace(/[^\w\u0900-\u097f]/g, ""))
      .find((w) => w.length >= 4 && !STOPWORDS.has(w.toLowerCase())) ?? "FOCUS";
    const fullPhrase = chosen.words.slice(0, 10).map((w) => w.word).join(" ").replace(/[.!?]+$/, "").slice(0, 68);
    const numStat = parseNumericStat(chosen.text);

    // Intentional high-taste alternation across the 4 pro framing modes + V4.0A kinetic scenes
    if (HOOK_ALERT_RE.test(chosen.text) && !numStat && i % 3 === 0) {
      motionGraphics.push({
        id: `local-mg-${i + 1}`,
        kind: "stamp_verdict",
        theme: recommendedMotionTheme,
        start,
        end: Math.min(end, start + 2.2),
        title: /\b(mistake|wrong|never|stop)\b/i.test(chosen.text) ? "STOP" : /\b(truth|sach|reality)\b/i.test(chosen.text) ? "TRUE" : "100%",
        subtitle: "VERDICT",
        displayMode: "no_bg_overlay",
      });
    } else if (HOOK_ALERT_RE.test(chosen.text) && !numStat && i % 2 === 0) {
      const useNotif = i % 4 === 0;
      motionGraphics.push({
        id: `local-mg-${i + 1}`,
        kind: useNotif ? "notification_pop" : "news_highlight",
        theme: recommendedMotionTheme,
        start,
        end,
        title: useNotif ? (shortTitle || "Wait — watch this") : (fullPhrase || shortTitle || "Key Insight"),
        subtitle: useNotif ? (fullPhrase.slice(0, 48) || "Key point coming up") : "FEATURED BRIEF",
        displayMode: useNotif ? "no_bg_overlay" : "full_screen",
      });
    } else if (numStat) {
      const useOdometer = i % 5 === 0 && numStat.value >= 10;
      const modeCycle = ["no_bg_overlay", "behind_speaker", "full_screen", "split_screen"] as const;
      const numCycle: Array<"kinetic_counter" | "stat_counter" | "bar_chart" | "line_chart" | "dot_matrix"> = [
        "kinetic_counter",
        "stat_counter",
        "bar_chart",
        "line_chart",
        "dot_matrix",
      ];
      const pickKind = useOdometer
        ? "odometer_roll"
        : numStat.unit === "%" && i % 2 === 0
          ? "kinetic_counter"
          : numCycle[i % numCycle.length];
      motionGraphics.push({
        id: `local-mg-${i + 1}`,
        kind: pickKind,
        theme: recommendedMotionTheme,
        start,
        end,
        title: shortTitle || "Key Metric",
        value: pickKind === "dot_matrix" ? Math.min(100, Math.round(numStat.value)) : numStat.value,
        fromValue: 0,
        unit: numStat.unit || (pickKind === "dot_matrix" || pickKind === "kinetic_counter" ? "%" : ""),
        displayMode: pickKind === "odometer_roll" ? "full_screen" : modeCycle[i % modeCycle.length],
      });
    } else if (STEP_RE.test(chosen.text)) {
      const useOrbit = i % 3 === 1;
      const useBento = i % 2 === 0;
      const parsedSteps = chosen.words
        .slice(0, 12)
        .map((w) => w.word.replace(/[.,!?]+$/g, "").trim())
        .filter((w) => w.length >= 3 && !STOPWORDS.has(w.toLowerCase()) && !FILLER_WORDS.has(w.toLowerCase()));
      const uniqueSteps = Array.from(new Set(parsedSteps)).slice(0, useBento || useOrbit ? 4 : 3);
      if (uniqueSteps.length < 2) continue;
      motionGraphics.push({
        id: `local-mg-${i + 1}`,
        kind: useOrbit ? "orbit_cards" : useBento ? "bento_grid" : "timeline_step",
        theme: recommendedMotionTheme,
        start,
        end,
        title: shortTitle || chosen.words.slice(0, 3).map((w) => w.word).join(" "),
        steps: uniqueSteps,
        displayMode: useOrbit ? "no_bg_overlay" : useBento ? "full_screen" : "split_screen",
      });
    } else if (CONTRAST_RE.test(chosen.text)) {
      const parts = chosen.text.split(/\b(?:vs\.?|versus|instead of|nahi|balki)\b/i);
      const beforeClean = (parts[0] ?? "").trim().slice(0, 36);
      const afterClean = (parts[1] ?? "").trim().slice(0, 36);
      if (
        !beforeClean ||
        !afterClean ||
        beforeClean.toLowerCase().replace(/[^a-z0-9]/g, "") === afterClean.toLowerCase().replace(/[^a-z0-9]/g, "")
      ) {
        continue;
      }
      const useRewrite = i % 2 === 0;
      motionGraphics.push({
        id: `local-mg-${i + 1}`,
        kind: useRewrite ? "script_rewrite" : "before_after",
        theme: recommendedMotionTheme,
        start,
        end,
        title: useRewrite ? "The Rewrite" : "The Shift",
        beforeText: beforeClean,
        afterText: afterClean,
        displayMode: "full_screen",
      });
    } else if (i % 6 === 1) {
      motionGraphics.push({
        id: `local-mg-${i + 1}`,
        kind: "viewfinder_shot",
        theme: recommendedMotionTheme,
        start,
        end,
        title: `SHOT ${String(i + 1).padStart(2, "0")}`,
        subtitle: "REC · 24FPS",
        displayMode: "no_bg_overlay",
      });
    } else if (i % 6 === 4) {
      motionGraphics.push({
        id: `local-mg-${i + 1}`,
        kind: "color_reveal",
        theme: recommendedMotionTheme,
        start,
        end,
        title: "COLOR SHIFT",
        displayMode: "no_bg_overlay",
      });
    } else if (i % 4 === 1) {
      motionGraphics.push({
        id: `local-mg-${i + 1}`,
        kind: "orbit_cards",
        theme: recommendedMotionTheme,
        start,
        end,
        title: shortTitle || "Key Signals",
        steps: chosen.words.slice(0, 4).map((w) => w.word).filter(Boolean),
        displayMode: "no_bg_overlay",
      });
    } else if (i % 4 === 2) {
      motionGraphics.push({
        id: `local-mg-${i + 1}`,
        kind: i % 8 === 2 ? "chapter_slate" : "behind_wave",
        theme: recommendedMotionTheme,
        start,
        end,
        title: i % 8 === 2 ? `${chapterWord}.` : "Emphasis",
        displayMode: "behind_speaker",
      });
    } else {
      const useSocial = i % 2 === 1;
      motionGraphics.push({
        id: `local-mg-${i + 1}`,
        kind: useSocial ? "social_card" : "quote_card",
        theme: recommendedMotionTheme,
        start,
        end,
        title: fullPhrase || "Key Takeaway",
        subtitle: useSocial ? "Creator Note" : "KEY TAKEAWAY",
        value: useSocial ? 12400 + i * 950 : undefined,
        displayMode: useSocial ? "split_screen" : "no_bg_overlay",
      });
    }
  }

  // 4) Zoom points aligned to energy peaks (or evenly spaced fallback)
  const peaks = input.telemetry?.energyPeaks ?? [];
  const zoom_points: AIZoomPoint[] =
    peaks.length > 0
      ? peaks.slice(0, detectedFormat === "long" ? 10 : 5).map((p) => ({
          time: Math.round(p.time * 100) / 100,
          scale: 1.12,
          duration: 1.6,
          reason: "Vocal energy peak",
        }))
      : Array.from({ length: Math.min(5, Math.max(2, Math.floor(dur / 18))) }, (_, idx) => ({
          time: Math.round(((dur * (idx + 1)) / 6) * 100) / 100,
          scale: 1.12,
          duration: 1.6,
          reason: "Pacing punch-in",
        }));

  // 5) 6 deterministic Video Effects avoiding full-screen motion cutaway collisions
  const fullCutaways = motionGraphics.filter((m) => m.displayMode === "cutaway");
  const effectCycle: Array<{ kind: VideoEffectKind; label: string; dur: number }> = [
    { kind: "punch_zoom", label: "Punch Zoom", dur: 1.2 },
    { kind: "flash_cut", label: "Flash Cut", dur: 0.2 },
    { kind: "vignette_focus", label: "Vignette Focus", dur: 2.2 },
    { kind: "film_burn", label: "Film Burn", dur: 0.65 },
    { kind: "whip_blur", label: "Whip Blur", dur: 0.34 },
    { kind: "rgb_snap", label: "RGB Snap", dur: 0.2 },
  ];
  const effectTarget = detectedFormat === "long" ? Math.max(6, Math.min(12, Math.round(dur / 42))) : Math.min(5, Math.max(3, Math.round(dur / 18)));
  const videoEffects: VideoEffectItem[] = [];
  for (let i = 0; i < effectTarget; i++) {
    const t = Math.round(((dur * (i + 0.55)) / effectTarget) * 100) / 100;
    const spec = effectCycle[i % effectCycle.length];
    const end = Math.min(dur - 0.1, Math.round((t + spec.dur) * 100) / 100);
    if (end <= t + 0.12) continue;
    if (fullCutaways.some((c) => t < c.end + 0.6 && end > c.start - 0.6)) continue;
    if (videoEffects.some((e) => t < e.end + 1.5 && end > e.start - 1.5)) continue;
    videoEffects.push({
      id: `local-ef-${i + 1}`,
      kind: spec.kind,
      start: t,
      end,
      intensity: 0.7,
      label: spec.label,
    });
  }

  const transcript: TranscriptSegment[] = sentences.map((s) => ({
    start: s.start,
    end: s.end,
    text: s.text,
    words: s.words,
  }));

  const firstSentence = sentences[0]?.words.slice(0, 7).map((w) => w.word).join(" ") ?? "Watch this";
  const emphasisWords = pickEmphasisWords(words);

  const blueprint: AIBlueprint = {
    keep_segments: [{ start: 0, end: dur }],
    removed_retakes,
    removed_fillers,
    captions: sentences.slice(0, 200).map((s) => ({
      start: s.start,
      end: s.end,
      text: s.text,
      words: s.words,
    })),
    zoom_points,
    hook_text: firstSentence,
    copy_pack: {
      titles: [
        firstSentence.slice(0, 60),
        isPodcast ? "The insight most founders miss" : "Watch this before you post again",
        "Key takeaways broken down fast",
      ],
      caption: `${firstSentence}. Edited 100% on-device with ZeroCut.`,
      hashtags: isPodcast
        ? ["#podcast", "#interview", "#creators", "#founders", "#clips"]
        : ["#reels", "#shorts", "#creator", "#videoediting", "#tips"],
    },
    detectedArchetype,
    detectedFormat,
    detectedAspect: input.videoAspect,
    recommendedCaptionStyle,
    recommendedMotionTheme,
    emphasisWords,
    motionGraphics,
    videoEffects,
  };

  return { blueprint, transcript };
}

/**
 * Guaranteed clean editorial motion cards when AI Director returns 0 cards on a >20s video.
 * Proportional pacing (~1 card per 32s, 8-14 cards on a 7-min video), final-5s Outro Guard,
 * and rejects fillers, fragments, and "0" stats.
 */
export function ensureGuaranteedMotionCards(
  existing: MotionGraphicItem[] | undefined,
  words: AIWordTimestamp[],
  durationSec: number,
  theme: MotionThemeId = "editorial_cream",
  retakes: Array<{ start: number; end: number }> = [],
  silenceGaps: Array<{ start: number; end: number }> = []
): MotionGraphicItem[] {
  const safeDur = Math.max(0, durationSec);
  if (Array.isArray(existing) && existing.length > 0) return existing;
  if (safeDur <= 20) return existing ?? [];

  const outroSafeEnd = Math.max(3.5, safeDur - 5.0);
  const startFloor = Math.min(2.2, safeDur * 0.08);
  const usableSpan = outroSafeEnd - startFloor;
  if (usableSpan < 4) return [];

  const targetCount = Math.max(2, Math.min(14, Math.round(safeDur / 32)));
  const step = usableSpan / targetCount;
  const kinds: Array<{ kind: MotionGraphicItem["kind"]; displayMode: MotionGraphicItem["displayMode"] }> = [
    { kind: "quote_card", displayMode: "full_screen" },
    { kind: "side_element", displayMode: "no_bg_overlay" },
    { kind: "behind_wave", displayMode: "behind_speaker" },
    { kind: "chapter_slate", displayMode: "full_screen" },
    { kind: "news_highlight", displayMode: "split_screen" },
  ];

  const out: MotionGraphicItem[] = [];
  for (let i = 0; i < targetCount; i++) {
    const winStart = startFloor + i * step;
    const winEnd = Math.min(outroSafeEnd, winStart + step);
    const mid = winStart + (winEnd - winStart) * 0.35;
    const candidateWords = words.filter((w) => {
      const clean = w.word.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]/g, "");
      return w.start >= winStart && w.start < winEnd && clean.length >= 2 && !FILLER_WORDS.has(clean);
    });
    const anchorIdx =
      candidateWords.length > 0
        ? words.indexOf(
            candidateWords.find((w) => w.start >= mid) ?? candidateWords[0]
          )
        : -1;
    const rawSlice = anchorIdx >= 0 ? words.slice(anchorIdx, anchorIdx + 6) : [];
    const snippet = rawSlice
      .map((w) => w.word.trim())
      .filter((t) => t.length > 0 && t !== "0" && !FILLER_WORDS.has(t.toLowerCase().replace(/[^a-z]/g, "")))
      .slice(0, 5)
      .join(" ")
      .replace(/[.!?,;:]+$/, "")
      .trim();

    if (snippet.length < 4 || /^0+$/.test(snippet)) continue;
    const cardStart = Math.round(Math.max(startFloor, Math.min(outroSafeEnd - 2.4, anchorIdx >= 0 ? words[anchorIdx].start : mid)) * 100) / 100;
    const cardEnd = Math.round(Math.min(outroSafeEnd, cardStart + 3.4) * 100) / 100;
    if (cardEnd - cardStart < 2.0) continue;
    if (retakes.some((r) => cardStart < r.end && cardEnd > r.start)) continue;
    if (silenceGaps.some((g) => g.start <= cardStart && g.end >= cardEnd)) continue;
    if (out.some((m) => cardStart < m.end + 2.5 && cardEnd > m.start - 2.5)) continue;

    const pick = kinds[i % kinds.length];
    const cleanTitle = snippet.slice(0, 48);
    const labelWord =
      snippet
        .split(/\s+/)
        .map((w) => w.replace(/[^a-zA-Z0-9]/g, ""))
        .find((w) => w.length >= 4 && !STOPWORDS.has(w.toLowerCase()))?.toUpperCase() ?? "INSIGHT";

    out.push({
      id: `auto-mg-${i + 1}`,
      kind: pick.kind,
      theme,
      start: cardStart,
      end: cardEnd,
      title: pick.kind === "behind_wave" ? labelWord : cleanTitle,
      subtitle: pick.kind === "side_element" ? "KEY POINT" : pick.kind === "chapter_slate" ? `POINT ${String(out.length + 1).padStart(2, "0")}` : undefined,
      displayMode: pick.displayMode,
      side: i % 2 === 0 ? "right" : "left",
    });
  }
  return out;
}
