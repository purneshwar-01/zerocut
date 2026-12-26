/* One-click Preset Vibes (Phase 3).
   Every preset configures local pacing, captions, zooms, hook, and audio polish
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
    id: "clean_creator",
    label: "Clean Creator",
    tagline: "Crisp & balanced",
    patch: {
      presetVibe: "clean_creator",
      pacingPreset: "balanced",
      sensitivity: 6,
      minSilenceMs: 450,
      paddingMs: 50,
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
      musicVolume: 0.28,
      autoDucking: true,
      sfxEnabled: true,
      sfxVolume: 0.35,
    },
  },
  {
    id: "fast_hormozi",
    label: "Fast Hormozi",
    tagline: "Bold kinetic cuts",
    patch: {
      presetVibe: "fast_hormozi",
      pacingPreset: "aggressive",
      sensitivity: 9,
      minSilenceMs: 250,
      paddingMs: 40,
      crossfadeMs: 5,
      captionStyle: "pop",
      captionPos: { x: 0.5, y: 0.8 },
      captionSize: 8.5,
      autoZoomEnabled: true,
      autoZoomIntensity: 1.16,
      autoZoomEvery4s: true,
      hookEnabled: false,
      voicePolish: true,
      musicTrackId: "upbeat",
      musicVolume: 0.24,
      autoDucking: true,
      sfxEnabled: true,
      sfxVolume: 0.6,
    },
  },
  {
    id: "podcast_chill",
    label: "Podcast Chill",
    tagline: "Warm & natural",
    patch: {
      presetVibe: "podcast_chill",
      pacingPreset: "chill",
      sensitivity: 4,
      minSilenceMs: 750,
      paddingMs: 60,
      crossfadeMs: 10,
      captionStyle: "minimal",
      captionPos: { x: 0.5, y: 0.8 },
      captionSize: 6,
      autoZoomEnabled: true,
      autoZoomIntensity: 1.06,
      autoZoomEvery4s: false,
      hookEnabled: false,
      voicePolish: true,
      musicTrackId: "podcast",
      musicVolume: 0.2,
      autoDucking: true,
      sfxEnabled: false,
      sfxVolume: 0.25,
    },
  },
  {
    id: "ugc_ad",
    label: "UGC Ad",
    tagline: "Hook-first reel",
    patch: {
      presetVibe: "ugc_ad",
      pacingPreset: "aggressive",
      sensitivity: 8,
      minSilenceMs: 300,
      paddingMs: 45,
      crossfadeMs: 6,
      captionStyle: "karaoke",
      captionPos: { x: 0.5, y: 0.8 },
      captionSize: 7.5,
      autoZoomEnabled: true,
      autoZoomIntensity: 1.14,
      autoZoomEvery4s: true,
      hookEnabled: false,
      voicePolish: true,
      musicTrackId: "ad_pulse",
      musicVolume: 0.3,
      autoDucking: true,
      sfxEnabled: true,
      sfxVolume: 0.55,
    },
  },
];

export function getPresetVibe(id: PresetVibeId): PresetVibe {
  return PRESET_VIBES.find((p) => p.id === id) ?? PRESET_VIBES[0];
}
