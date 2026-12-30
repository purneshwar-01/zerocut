/* Registry for ZeroCut's 10 Industry Caption Templates.
   Metadata & sample cues power the live visual mini-frame preview gallery. */

import type { CaptionTemplateId } from "./types";

export interface CaptionTemplateMeta {
  id: CaptionTemplateId;
  name: string;
  tagline: string;
  bestFor: string;
  sampleWords: string[];
  sampleEmphasis: string[];
}

export const CAPTION_TEMPLATES: CaptionTemplateMeta[] = [
  {
    id: "raj_editorial",
    name: "Editorial Sans",
    tagline: "Crisp shadow + warm power pop",
    bestFor: "Talking-Head",
    sampleWords: ["Build", "one", "viral", "habit"],
    sampleEmphasis: ["viral"],
  },
  {
    id: "podcast_broadcast",
    name: "Broadcast Bar",
    tagline: "Dark strip + accent stripe",
    bestFor: "Podcast",
    sampleWords: ["The", "real", "growth", "secret"],
    sampleEmphasis: ["growth"],
  },
  {
    id: "hormozi_punch",
    name: "Punch Bold",
    tagline: "Heavy uppercase spring pop",
    bestFor: "Shorts / Reels",
    sampleWords: ["STOP", "DOING", "THIS", "NOW"],
    sampleEmphasis: ["stop", "now"],
  },
  {
    id: "hinglish_bold",
    name: "Active Pill",
    tagline: "Rounded pill tracks every word",
    bestFor: "Multilingual",
    sampleWords: ["Ye", "idea", "game", "changer"],
    sampleEmphasis: ["game"],
  },
  {
    id: "studio_serif",
    name: "Warm Amber",
    tagline: "Airy italic gold emphasis",
    bestFor: "Storytelling",
    sampleWords: ["Clarity", "beats", "loud", "noise"],
    sampleEmphasis: ["clarity"],
  },
  {
    id: "neon_pop",
    name: "Studio Glow",
    tagline: "Clean luminous power highlight",
    bestFor: "Tech & Creators",
    sampleWords: ["Ship", "10x", "faster", "today"],
    sampleEmphasis: ["10x"],
  },
  {
    id: "docu_lower",
    name: "Docu Subtitle",
    tagline: "Calm scrim + gold numbers",
    bestFor: "Long-Form",
    sampleWords: ["Over", "80%", "quit", "early"],
    sampleEmphasis: ["80%"],
  },
  {
    id: "kinetic_split",
    name: "Kinetic Split",
    tagline: "Oversized spring power words",
    bestFor: "Hooks",
    sampleWords: ["This", "3X", "change", "worked"],
    sampleEmphasis: ["3x"],
  },
  {
    id: "whisper_minimal",
    name: "Soft Minimal",
    tagline: "Words illuminate as spoken",
    bestFor: "Calm / Essays",
    sampleWords: ["Focus", "on", "what", "matters"],
    sampleEmphasis: ["focus"],
  },
  {
    id: "news_contrast",
    name: "Paper Contrast",
    tagline: "Ink on cream highlight strip",
    bestFor: "Insights & News",
    sampleWords: ["Why", "speed", "wins", "markets"],
    sampleEmphasis: ["speed"],
  },
  {
    id: "depth_behind",
    name: "Behind Speaker",
    tagline: "Giant type layered behind you",
    bestFor: "Hero Hooks",
    sampleWords: ["STOP", "WASTING", "TIME", "NOW"],
    sampleEmphasis: ["stop"],
  },
  {
    id: "kinetic_stage",
    name: "Kinetic Stage",
    tagline: "Stacked multi-size hero motion",
    bestFor: "Podcast & Reels",
    sampleWords: ["Your", "NEXT", "big", "break"],
    sampleEmphasis: ["next"],
  },
  {
    id: "editorial_hierarchy",
    name: "Editorial Stack",
    tagline: "Small lead words + HUGE hero word",
    bestFor: "Talking-Head",
    sampleWords: ["This", "changed", "EVERYTHING", "today"],
    sampleEmphasis: ["everything"],
  },
  {
    id: "luxury_serif_stack",
    name: "Luxury Serif",
    tagline: "Tracked sans + bold italic hero",
    bestFor: "Founders & Essays",
    sampleWords: ["Taste", "beats", "volume", "always"],
    sampleEmphasis: ["volume"],
  },
  {
    id: "viral_impact_mix",
    name: "Viral Impact",
    tagline: "Small crisp lead + giant snap pop",
    bestFor: "Reels / Shorts",
    sampleWords: ["We", "scaled", "10X", "faster"],
    sampleEmphasis: ["10x"],
  },
  {
    id: "agency_pill",
    name: "Agency Pill",
    tagline: "Dark single-line pill + 1 accent word",
    bestFor: "Kinetic Ads",
    sampleWords: ["One", "smart", "move", "changes", "it"],
    sampleEmphasis: ["smart"],
  },
];

export function getCaptionTemplate(id: CaptionTemplateId | undefined): CaptionTemplateMeta {
  return CAPTION_TEMPLATES.find((t) => t.id === id) ?? CAPTION_TEMPLATES[0];
}

/** Normalize a word for semantic emphasis matching (keeps digits, %, ₹, $, Devanagari). */
export function normalizeEmphasisToken(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^[^a-z0-9\u0900-\u097f%₹$]+|[^a-z0-9\u0900-\u097f%₹$+]+$/gi, "");
}
