/* 2-Niche Pure Cut Presets (V2.2 Phase 1).
   Tailored exclusively for talking_head and podcast_interview editing.
   Every preset configures local pacing, captions, zooms, and audio polish
   entirely client-side using the IndexedDB-cached AI blueprint — 0 API calls. */

import type { PresetVibeId, Settings } from "./types";

export interface PresetVibe {
  id: PresetVibeId;
  label: string;
  tagline: string;
  patch: Partial<Settings>;
}

export const PRESET_VIBES: PresetVibe[] = [
  {
    id: "podcast_natural",
    label: "Podcast Natural",
    tagline: "Gentle dead-air · 260ms pad",
    patch: {
      presetVibe: "podcast_natural",
      pacingPreset: "chill",
      sensitivity: 3,
      minSilenceMs: 1400,
      paddingMs: 260,
      crossfadeMs: 10,
      captionStyle: "minimal",
      captionPos: { x: 0.5, y: 0.8 },
      captionSize: 6,
      autoZoomEnabled: true,
      autoZoomIntensity: 1.06,
      autoZoomEvery4s: false,
      hookEnabled: false,
      voicePolish: true,
      musicTrackId: "none",
      musicVolume: 0.2,
      autoDucking: true,
      sfxEnabled: false,
      sfxVolume: 0.25,
    },
  },
  {
    id: "interview_clean",
    label: "Interview Clean",
    tagline: "Balanced 2-person · 220ms pad",
    patch: {
      presetVibe: "interview_clean",
      pacingPreset: "balanced",
      sensitivity: 4,
      minSilenceMs: 1100,
      paddingMs: 220,
      crossfadeMs: 10,
      captionStyle: "clean",
      captionPos: { x: 0.5, y: 0.8 },
      captionSize: 6.2,
      autoZoomEnabled: true,
      autoZoomIntensity: 1.08,
      autoZoomEvery4s: false,
      hookEnabled: false,
      voicePolish: true,
      musicTrackId: "none",
      musicVolume: 0.2,
      autoDucking: true,
      sfxEnabled: false,
      sfxVolume: 0.3,
    },
  },
  {
    id: "talking_head_crisp",
    label: "Talking-Head Crisp",
    tagline: "Tight solo pacing · 170ms pad",
    patch: {
      presetVibe: "talking_head_crisp",
      pacingPreset: "balanced",
      sensitivity: 6,
      minSilenceMs: 750,
      paddingMs: 170,
      crossfadeMs: 8,
      captionStyle: "clean",
      captionPos: { x: 0.5, y: 0.8 },
      captionSize: 6.5,
      autoZoomEnabled: true,
      autoZoomIntensity: 1.1,
      autoZoomEvery4s: false,
      hookEnabled: false,
      voicePolish: true,
      musicTrackId: "none",
      musicVolume: 0.24,
      autoDucking: true,
      sfxEnabled: true,
      sfxVolume: 0.35,
    },
  },
  {
    id: "fast_reel_punch",
    label: "Fast Reel Punch",
    tagline: "Snappy short-form · 130ms pad",
    patch: {
      presetVibe: "fast_reel_punch",
      pacingPreset: "aggressive",
      sensitivity: 8,
      minSilenceMs: 550,
      paddingMs: 130,
      crossfadeMs: 6,
      captionStyle: "pop",
      captionPos: { x: 0.5, y: 0.8 },
      captionSize: 8,
      autoZoomEnabled: true,
      autoZoomIntensity: 1.14,
      autoZoomEvery4s: true,
      hookEnabled: false,
      voicePolish: true,
      musicTrackId: "none",
      musicVolume: 0.24,
      autoDucking: true,
      sfxEnabled: true,
      sfxVolume: 0.5,
    },
  },
];

// Gracefully map legacy saved preset IDs from older projects
const LEGACY_PRESET_MAP: Record<string, PresetVibeId> = {
  clean_creator: "talking_head_crisp",
  fast_hormozi: "fast_reel_punch",
  podcast_chill: "podcast_natural",
  ugc_ad: "fast_reel_punch",
};

export function getPresetVibe(id: PresetVibeId | string): PresetVibe {
  const mapped = LEGACY_PRESET_MAP[id] ?? id;
  return PRESET_VIBES.find((p) => p.id === mapped) ?? PRESET_VIBES[2];
}
