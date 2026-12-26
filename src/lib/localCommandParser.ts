/* Zero-API-Cost Local Command Bar Parser (Sprint 1B).
   Parses natural English / Hinglish editing commands 100% locally in the browser
   with ZERO LLM calls. Instantly maps intents to presets, captions, zooms,
   pacing, aspect ratio, mood music, voice polish, SFX, safe zone, or hook text. */

import type {
  CaptionPos,
  CaptionStyleName,
  MusicTrackId,
  PacingPresetId,
  PresetVibeId,
  Settings,
} from "./types";

export interface LocalCommandResult {
  applied: boolean;
  summary: string;
  patch: Partial<Settings>;
  presetVibe?: PresetVibeId;
  pacingPreset?: PacingPresetId;
  setCaptionsOn?: boolean;
  addZoomAtPlayhead?: boolean;
  recomputeSilence?: boolean;
}

export const QUICK_COMMAND_CHIPS = [
  "Hormozi captions",
  "Zoom every 4s",
  "Chill music",
  "9:16",
] as const;

export function parseLocalCommand(raw: string, currentSettings: Settings): LocalCommandResult {
  const input = raw.trim();
  if (!input) {
    return { applied: false, summary: "Type an editing command first", patch: {} };
  }
  const lower = input.toLowerCase();
  const patch: Partial<Settings> = {};
  const changes: string[] = [];
  let presetVibe: PresetVibeId | undefined;
  let pacingPreset: PacingPresetId | undefined;
  let setCaptionsOn: boolean | undefined;
  let addZoomAtPlayhead = false;
  let recomputeSilence = false;

  // 1) Hook text command: "hook: Stop scrolling"
  const hookMatch = input.match(/^hook\s*[:=-]\s*(.+)$/i);
  if (hookMatch?.[1]) {
    patch.hookEnabled = true;
    patch.hookText = hookMatch[1].trim();
    return {
      applied: true,
      summary: `Hook set to "${patch.hookText.slice(0, 32)}"`,
      patch,
    };
  }

  // 2) Preset Vibes
  if (/\bhormozi\b/.test(lower)) {
    presetVibe = "fast_hormozi";
    changes.push("Fast Hormozi vibe");
  } else if (/\bpodcast\b/.test(lower)) {
    presetVibe = "podcast_chill";
    changes.push("Podcast Chill vibe");
  } else if (/\bugc\b|\bad vibe\b/.test(lower)) {
    presetVibe = "ugc_ad";
    changes.push("UGC Ad vibe");
  } else if (/\bclean creator\b/.test(lower)) {
    presetVibe = "clean_creator";
    changes.push("Clean Creator vibe");
  }

  // 3) Aspect ratio / reframe
  if (/\b9\s*[:/x]\s*16\b|\breel\b|\bshort(s)?\b|\bvertical\b|\btiktok\b/.test(lower)) {
    patch.ratio = "9:16";
    changes.push("9:16 vertical");
  } else if (/\b1\s*[:/x]\s*1\b|\bsquare\b/.test(lower)) {
    patch.ratio = "1:1";
    changes.push("1:1 square");
  } else if (/\b16\s*[:/x]\s*9\b|\byoutube\b|\blandscape\b|\bhorizontal\b/.test(lower)) {
    patch.ratio = "16:9";
    changes.push("16:9 landscape");
  } else if (/\boriginal ratio\b|\breset crop\b/.test(lower)) {
    patch.ratio = "original";
    changes.push("Original ratio");
  }

  // 4) Caption style / size / position / visibility
  if (/\bkaraoke\b/.test(lower)) {
    patch.captionStyle = "karaoke" as CaptionStyleName;
    setCaptionsOn = true;
    changes.push("Karaoke captions");
  } else if (/\bpop caption|\bpop style|\bbig caption/.test(lower)) {
    patch.captionStyle = "pop" as CaptionStyleName;
    setCaptionsOn = true;
    changes.push("Pop captions");
  } else if (/\bminimal caption|\bminimal style|\bsubtle caption/.test(lower)) {
    patch.captionStyle = "minimal" as CaptionStyleName;
    setCaptionsOn = true;
    changes.push("Minimal captions");
  } else if (/\bclean caption|\bclean style/.test(lower)) {
    patch.captionStyle = "clean" as CaptionStyleName;
    setCaptionsOn = true;
    changes.push("Clean captions");
  }

  if (/\bhormozi\b/.test(lower) && /\bcaption/.test(lower)) {
    // Allow "Hormozi captions" to immediately apply bold pop captions
    patch.captionStyle = "pop";
    setCaptionsOn = true;
  }

  if (/\bhid(e|ing)\s+caption|\bcaption(s)?\s+off|\bno\s+caption/.test(lower)) {
    setCaptionsOn = false;
    changes.push("Captions hidden");
  } else if (/\bshow\s+caption|\bcaption(s)?\s+on/.test(lower)) {
    setCaptionsOn = true;
    changes.push("Captions shown");
  }

  if (/\bbigger\s+caption|\blarger\s+caption|\bcaption.*\bbig/.test(lower)) {
    patch.captionSize = Math.min(14, currentSettings.captionSize + 1.5);
    changes.push(`Caption size ${patch.captionSize}`);
  } else if (/\bsmaller\s+caption|\bcaption.*\bsmall/.test(lower)) {
    patch.captionSize = Math.max(3.5, currentSettings.captionSize - 1.5);
    changes.push(`Caption size ${patch.captionSize}`);
  }

  if (/\bcaption.*\btop\b/.test(lower)) {
    patch.captionPos = "top" as CaptionPos;
    changes.push("Captions top");
  } else if (/\bcaption.*\bcenter\b|\bmiddle caption/.test(lower)) {
    patch.captionPos = "center" as CaptionPos;
    changes.push("Captions center");
  } else if (/\bcaption.*\bbottom\b/.test(lower)) {
    patch.captionPos = "bottom" as CaptionPos;
    changes.push("Captions bottom");
  }

  // 5) Zoom controls
  if (/\badd zoom\b|\bzoom here\b|\bzoom at playhead\b/.test(lower)) {
    patch.autoZoomEnabled = true;
    addZoomAtPlayhead = true;
    changes.push("Added zoom at playhead");
  }
  if (/\bzoom.*every\s*4\s*s|\b4s\s+zoom|\bauto\s+zoom/.test(lower)) {
    patch.autoZoomEnabled = true;
    patch.autoZoomEvery4s = true;
    changes.push("Auto-zoom every 4s");
  }
  if (/\bno zoom\b|\bzoom(s)?\s+off\b|\bdisable zoom\b/.test(lower)) {
    patch.autoZoomEnabled = false;
    patch.autoZoomEvery4s = false;
    changes.push("Zooms off");
  } else if (/\bzoom(s)?\s+on\b|\benable zoom\b/.test(lower)) {
    patch.autoZoomEnabled = true;
    changes.push("Zooms on");
  }
  const zoomScaleMatch = lower.match(/\b1\.(0\d|1\d|2\d)\s*x?\b/);
  if (zoomScaleMatch) {
    patch.autoZoomEnabled = true;
    patch.autoZoomIntensity = Math.max(1.05, Math.min(1.25, parseFloat(zoomScaleMatch[0])));
    changes.push(`Zoom ${patch.autoZoomIntensity.toFixed(2)}×`);
  } else if (/\bstrong(er)?\s+zoom|\bmore zoom|\bpunchier/.test(lower)) {
    patch.autoZoomEnabled = true;
    patch.autoZoomIntensity = Math.min(1.25, +(currentSettings.autoZoomIntensity + 0.04).toFixed(2));
    changes.push(`Zoom ${patch.autoZoomIntensity.toFixed(2)}×`);
  }

  // 6) Silence / pacing
  if (/\baggressive\b|\btighter\b|\bfaster cut|\btez\b/.test(lower)) {
    pacingPreset = "aggressive";
    patch.removeDeadAir = true;
    recomputeSilence = true;
    changes.push("Aggressive pacing");
  } else if (/\bbalanced\b/.test(lower)) {
    pacingPreset = "balanced";
    patch.removeDeadAir = true;
    recomputeSilence = true;
    changes.push("Balanced pacing");
  } else if (/\bchill\s+(cut|pacing|edit)|\blooser\b|\bnatural pause/.test(lower)) {
    pacingPreset = "chill";
    patch.removeDeadAir = true;
    recomputeSilence = true;
    changes.push("Chill pacing");
  }
  if (/\bno silence\b|\bkeep silence\b|\bkeep pause|\bdead air off/.test(lower)) {
    patch.removeDeadAir = false;
    changes.push("Dead-air cutting off");
  } else if (/\bremove dead air|\bcut silence|\bdead air on/.test(lower)) {
    patch.removeDeadAir = true;
    recomputeSilence = true;
    changes.push("Dead-air cutting on");
  }

  // 7) Audio Studio: mood music, ducking, voice polish, SFX
  if (/\bno music\b|\bmusic off\b|\bmute music\b|\bremove music\b/.test(lower)) {
    patch.musicTrackId = "none" as MusicTrackId;
    changes.push("Music off");
  } else if (/\blofi\b|\blo-fi\b|\bchill music\b|\bcalm music\b/.test(lower)) {
    patch.musicTrackId = "lofi" as MusicTrackId;
    changes.push("Chill Lo-Fi music");
  } else if (/\bupbeat\b|\bhappy music\b|\bcreator music\b/.test(lower)) {
    patch.musicTrackId = "upbeat" as MusicTrackId;
    changes.push("Upbeat Creator music");
  } else if (/\bpodcast bed\b|\bambient music\b/.test(lower)) {
    patch.musicTrackId = "podcast" as MusicTrackId;
    changes.push("Podcast Bed music");
  } else if (/\bad pulse\b|\benergetic music\b|\bbeat music\b/.test(lower)) {
    patch.musicTrackId = "ad_pulse" as MusicTrackId;
    changes.push("Ad Pulse music");
  }

  const volMatch = lower.match(/\bmusic\s+(\d{1,3})\s*%?/);
  if (volMatch) {
    const pct = Math.max(0, Math.min(100, parseInt(volMatch[1], 10)));
    patch.musicVolume = pct / 100;
    changes.push(`Music ${pct}%`);
  }

  if (/\bvoice polish off\b|\bno polish\b/.test(lower)) {
    patch.voicePolish = false;
    changes.push("Voice polish off");
  } else if (/\bvoice polish\b|\bpolish voice\b|\bclear voice\b|\bclean audio\b/.test(lower)) {
    patch.voicePolish = true;
    changes.push("Voice polish on");
  }

  if (/\bno sfx\b|\bsfx off\b/.test(lower)) {
    patch.sfxEnabled = false;
    changes.push("SFX off");
  } else if (/\bsfx on\b|\badd sfx\b|\bwhoosh\b/.test(lower)) {
    patch.sfxEnabled = true;
    changes.push("SFX on");
  }

  if (/\bno duck|\bducking off\b/.test(lower)) {
    patch.autoDucking = false;
    changes.push("Auto-ducking off");
  } else if (/\bducking on\b|\bauto duck/.test(lower)) {
    patch.autoDucking = true;
    changes.push("Auto-ducking on");
  }

  // 8) Hook & Safe zone toggles
  if (/\bno hook\b|\bhide hook\b|\bhook off\b/.test(lower)) {
    patch.hookEnabled = false;
    changes.push("Hook banner off");
  } else if (/\bshow hook\b|\bhook on\b/.test(lower)) {
    patch.hookEnabled = true;
    changes.push("Hook banner on");
  }

  if (/\bsafe zone off\b|\bhide safe/.test(lower)) {
    patch.safeZoneGuide = false;
    changes.push("Safe-zone guide off");
  } else if (/\bsafe zone\b|\bshow safe/.test(lower)) {
    patch.safeZoneGuide = true;
    changes.push("Safe-zone guide on");
  }

  if (changes.length === 0) {
    return {
      applied: false,
      summary: 'Try: "Hormozi captions", "zoom every 4s", "chill music", "9:16", or "hook: Watch this"',
      patch: {},
    };
  }

  return {
    applied: true,
    summary: `Applied: ${changes.join(" · ")}`,
    patch,
    presetVibe,
    pacingPreset,
    setCaptionsOn,
    addZoomAtPlayhead,
    recomputeSilence,
  };
}
