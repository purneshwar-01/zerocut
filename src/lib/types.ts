/* ZeroCut shared types */

export type CutKind = "silence" | "filler" | "retake" | "manual" | "highlight" | "broll";

export interface Cut {
  id: string;
  start: number; // seconds
  end: number; // seconds
  kind: CutKind;
  reason?: "silence" | "retake" | "filler";
  retakeText?: string;
  keptTakeText?: string;
  enabled?: boolean; // default true
  label?: string;
  disabled?: boolean; // user can toggle a cut off without deleting it
  crossfadeMs?: number; // micro-crossfade metadata to prevent audio clicks/pops
}

export type CutSegment = Cut;

export interface AIWordTimestamp {
  word: string;
  start: number;
  end: number;
  speaker?: number;
}

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
  speaker?: number;
  flagged?: "filler" | "retake" | null;
  matchedWith?: number; // index of the similar (kept) segment for retakes
  words?: AIWordTimestamp[];
}

export interface CaptionCue {
  id: string;
  start: number;
  end: number;
  text: string;
  words?: AIWordTimestamp[];
}

export interface AIZoomPoint {
  time: number;
  scale: number;
  duration: number;
  reason?: string;
}

export interface AICopyPack {
  titles: string[];
  caption: string;
  hashtags: string[];
}

export type CaptionLanguage = "auto" | "en" | "hinglish" | "hi";
export type DirectorVibe = "snappy" | "clean" | "cinematic" | "calm";
export type VideoArchetype = "talking_head" | "podcast_interview";
export type VideoFormat = "short" | "long";
export type VideoAspect = "portrait" | "landscape" | "square";

export type CaptionTemplateId =
  | "raj_editorial"
  | "podcast_broadcast"
  | "hormozi_punch"
  | "hinglish_bold"
  | "studio_serif"
  | "neon_pop"
  | "docu_lower"
  | "kinetic_split"
  | "whisper_minimal"
  | "news_contrast"
  | "depth_behind"
  | "kinetic_stage"
  | "editorial_hierarchy"
  | "luxury_serif_stack"
  | "viral_impact_mix"
  | "agency_pill";

export type BgBlurMode = "off" | "smart_beats" | "always_bokeh" | "studio_backdrop";
export type PacingIntensity = "balanced" | "hyper_animated";

export type CaptionAnimationStyle =
  | "spring_pop"
  | "slide_up"
  | "kinetic_slam"
  | "type_reveal";

export type MotionDisplayMode =
  | "no_bg_overlay"
  | "full_screen"
  | "split_screen"
  | "behind_speaker"
  // Legacy IDs preserved for backwards compatibility with saved projects
  | "cutaway"
  | "spotlight"
  | "overlay"
  | "behind";

export type MotionThemeId =
  | "editorial_cream"
  | "studio_white"
  | "midnight_slate"
  | "cinema_noir"
  // Legacy IDs preserved for backwards compatibility with saved projects
  | "paper_ink"
  | "dark_glass"
  | "broadcast_white"
  | "vibrant_creator"
  | "minimal_slate"
  | "studio_gold"
  | "neon_editorial";

export type SignatureIconName =
  | "briefcase"
  | "trending"
  | "award"
  | "rocket"
  | "users"
  | "clock"
  | "lightbulb"
  | "check";

export type MotionGraphicKind =
  | "editorial_lower_third"
  | "kinetic_stat_hero"
  | "journey_timeline"
  | "insight_quote_card"
  | "framework_checklist"
  | "dot_grid"
  | "dot_matrix"
  | "stat_counter"
  | "quote_card"
  | "numbered_steps"
  | "timeline_step"
  | "lower_third"
  | "speaker_intro"
  | "chapter_slate"
  | "split_compare"
  | "before_after"
  | "line_chart"
  | "bar_chart"
  | "side_element"
  | "behind_wave"
  | "callout_pill"
  | "news_highlight"
  | "notification_pop"
  | "social_card"
  | "kinetic_counter"
  | "bento_grid"
  | "odometer_roll"
  | "script_rewrite"
  | "viewfinder_shot"
  | "color_reveal"
  | "stamp_verdict"
  | "orbit_cards";

export interface MotionChartPoint {
  label: string;
  value: number;
  highlight?: boolean;
}

export interface MotionGraphicItem {
  id: string;
  kind: MotionGraphicKind;
  theme: MotionThemeId;
  start: number;
  end: number;
  title: string;
  subtitle?: string;
  value?: number;
  fromValue?: number;
  unit?: string;
  items?: Array<{ label: string; value?: string }>;
  steps?: string[];
  chartData?: MotionChartPoint[];
  beforeText?: string;
  afterText?: string;
  icon?: SignatureIconName;
  position?: "top" | "center" | "bottom" | "overlay";
  displayMode?: MotionDisplayMode;
  focusSide?: "left" | "right" | "center";
  side?: "left" | "right";
  x?: number; // optional normalized 0..1 drag override
  y?: number; // optional normalized 0..1 drag override
}

export interface NormalizedWordEntry {
  index: number;
  text: string;
}

export type BrollLayout = "full" | "card";
export type BrollDisplayMode = "fullscreen" | "split" | "pip";

export type CameraAngle = "wide" | "speaker_left" | "speaker_right";

export interface CameraSegment {
  id: string;
  start: number;
  end: number;
  angle: CameraAngle;
  focusX: number; // normalized 0..1 horizontal crop focus
  focusY: number; // normalized 0..1 vertical crop focus
  scale: number; // 1.0 wide, 1.55..1.9 close-up
  transition: "cut" | "smooth";
  label?: string;
}

export interface FaceAnchor {
  x: number;
  y: number;
  scale: number;
}

export interface FaceProfile {
  left?: FaceAnchor;
  right?: FaceAnchor;
  speakerCount: number;
  speakerIdToSide?: Record<number, "left" | "right">;
}

export interface BrollSuggestion {
  start: number;
  end: number;
  query: string;
  reason?: string;
  layout?: BrollLayout;
}

export interface BrollStockItem {
  id: string;
  keyword?: string;
  provider?: "wikimedia" | "pexels" | "pixabay";
  thumbnail: string;
  thumbnailUrl?: string;
  videoUrl: string;
  width: number;
  height: number;
  duration: number;
  author: string;
}

export interface BrollClip {
  id: string;
  start: number;
  end: number;
  source: "wikimedia" | "pexels" | "pixabay" | "local";
  provider?: "wikimedia" | "pexels" | "pixabay";
  keyword?: string;
  mediaType: "video" | "image";
  url: string;
  thumbnail?: string;
  query?: string;
  layout: BrollLayout;
  displayMode?: BrollDisplayMode;
  author?: string;
}

export type VideoEffectKind =
  | "punch_zoom"
  | "flash_cut"
  | "film_burn"
  | "whip_blur"
  | "vignette_focus"
  | "rgb_snap";

export interface VideoEffectItem {
  id: string;
  kind: VideoEffectKind;
  start: number;
  end: number;
  intensity: number; // 0.2..1.0
  label: string;
}

export interface AIBlueprint {
  keep_segments: { start: number; end: number }[];
  removed_retakes: { start: number; end: number; reason?: string }[];
  removed_fillers: { start: number; end: number; text: string }[];
  captions: { start: number; end: number; text: string; words?: AIWordTimestamp[] }[];
  zoom_points: AIZoomPoint[];
  hook_text: string;
  copy_pack: AICopyPack;
  normalizedWords?: NormalizedWordEntry[];
  brollSuggestions?: BrollSuggestion[];
  detectedArchetype?: VideoArchetype;
  detectedFormat?: VideoFormat;
  detectedAspect?: VideoAspect;
  recommendedCaptionStyle?: CaptionTemplateId;
  recommendedMotionTheme?: MotionThemeId;
  recommendedBgBlurMode?: BgBlurMode;
  pacingIntensity?: PacingIntensity;
  agentTelemetry?: {
    choreographerProvider: string;
    brollProvider: string;
    elapsedMs: number;
  };
  emphasisWords?: string[];
  motionGraphics?: MotionGraphicItem[];
  videoEffects?: VideoEffectItem[];
}

export type PacingPresetId = "chill" | "balanced" | "aggressive";

export interface PacingPreset {
  id: PacingPresetId;
  label: string;
  desc: string;
  sensitivity: number; // 1..10 (10 = MOST aggressive, 1 = LEAST aggressive)
  minSilenceMs: number;
  paddingMs: number; // strictly 40..60ms
  crossfadeMs: number; // strictly 5..10ms
}

export const PACING_PRESETS: Record<PacingPresetId, PacingPreset> = {
  chill: {
    id: "chill",
    label: "Chill",
    desc: "Natural pauses",
    sensitivity: 4,
    minSilenceMs: 750,
    paddingMs: 60,
    crossfadeMs: 10,
  },
  balanced: {
    id: "balanced",
    label: "Balanced",
    desc: "Creator standard",
    sensitivity: 6,
    minSilenceMs: 450,
    paddingMs: 50,
    crossfadeMs: 8,
  },
  aggressive: {
    id: "aggressive",
    label: "Aggressive",
    desc: "Tight Reels/Shorts",
    sensitivity: 9,
    minSilenceMs: 250,
    paddingMs: 40,
    crossfadeMs: 5,
  },
};

export interface BRollDetection {
  isSilentBRoll: boolean;
  reason: string;
  speechRatio: number; // 0..1 fraction of windows with speech-level energy
  peakEnergy: number;
  suggestedCuts: Cut[];
}

export type CaptionStyleName = "clean" | "karaoke" | "pop" | "minimal";
export interface CaptionCoords {
  x: number; // normalized 0..1 relative to video box
  y: number; // normalized 0..1 relative to video box
}
export type CaptionPos = CaptionCoords;
export const DEFAULT_CAPTION_POS: CaptionCoords = { x: 0.5, y: 0.855 };

export function clampCaptionPos(pos: CaptionCoords): CaptionCoords {
  const x = isFinite(pos.x) ? Math.max(0.12, Math.min(0.88, pos.x)) : DEFAULT_CAPTION_POS.x;
  const y = isFinite(pos.y) ? Math.max(0.1, Math.min(0.92, pos.y)) : DEFAULT_CAPTION_POS.y;
  return { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 };
}

/** Migrate legacy "bottom" | "center" | "top" strings safely to normalized coordinates. */
export function normalizeCaptionPos(pos: unknown): CaptionCoords {
  if (typeof pos === "object" && pos !== null && "x" in pos && "y" in pos) {
    const p = pos as { x: unknown; y: unknown };
    if (typeof p.x === "number" && typeof p.y === "number") {
      return clampCaptionPos({ x: p.x, y: p.y });
    }
  }
  if (pos === "top") return { x: 0.5, y: 0.14 };
  if (pos === "center") return { x: 0.5, y: 0.5 };
  return { ...DEFAULT_CAPTION_POS };
}
export type PresetVibeId =
  | "podcast_natural"
  | "interview_clean"
  | "talking_head_crisp"
  | "fast_reel_punch";
export type BrandFontWeight = "normal" | "bold" | "black";
export type MusicTrackId = "none" | "lofi" | "upbeat" | "podcast" | "ad_pulse" | "custom";

export type ExportResolution = "480p" | "720p" | "1080p" | "4k";
export type ExportFps = 24 | 30 | 60;
export type ExportBitratePreset = "draft" | "balanced" | "high" | "master" | "custom";
export type ExportAudioBitrate = 128 | 192 | 256;
export type ExportEncoderMode = "auto" | "software" | "hardware";
export type VideoEnhanceMode = "off" | "studio_crisp" | "cinema_pop";
export type VoiceEnhanceStrength = "natural" | "podcast_pro";

export interface Settings {
  // silence detection
  presetVibe?: PresetVibeId;
  pacingPreset?: PacingPresetId;
  removeDeadAir?: boolean; // natural-pause-safe toggle (default true)
  sensitivity: number; // 1..10 (10 = most aggressive cutting, 1 = least aggressive)
  minSilenceMs: number;
  paddingMs: number; // default 40..60ms
  crossfadeMs?: number; // 5..10ms micro-crossfade metadata
  // transcript features
  fillerWords: string[];
  retakeSimilarity: number; // 0..1
  // captions
  captionStyle: CaptionStyleName;
  captionTemplateId?: CaptionTemplateId;
  captionAnimationStyle?: CaptionAnimationStyle;
  motionThemeId?: MotionThemeId;
  captionPos: CaptionPos;
  captionSize: number; // % of video height
  // retention overlays (Phase 3)
  safeZoneGuide: boolean;
  autoZoomEnabled: boolean;
  autoZoomIntensity: number; // 1.05..1.25
  autoZoomEvery4s: boolean;
  hookEnabled: boolean;
  hookText: string;
  reframeOffsetX: number; // -1 (left) .. 0 (center) .. +1 (right)
  // audio studio (Phase 3 + V3.2 DSP + V4.0A Spectral Noise Removal)
  voicePolish: boolean;
  voiceEnhanceStrength?: VoiceEnhanceStrength;
  autoNoiseRemoval?: boolean;
  videoEnhanceMode?: VideoEnhanceMode;
  bgBlurMode?: BgBlurMode;
  pacingIntensity?: PacingIntensity;
  musicTrackId: MusicTrackId;
  musicVolume: number; // 0..1
  autoDucking: boolean;
  sfxEnabled: boolean;
  sfxVolume: number; // 0..1
  // brand kit (Phase 3)
  brandAccent: string;
  brandFontWeight: BrandFontWeight;
  hideWatermark: boolean;
  // export
  ratio: "original" | "9:16" | "1:1" | "16:9";
  crf: number;
  fastMode: boolean;
  burnCaptions: boolean;
  highlightSeconds: number;
  exportResolution?: ExportResolution;
  exportFps?: ExportFps;
  exportBitratePreset?: ExportBitratePreset;
  exportCustomBitrateMbps?: number;
  exportAudioBitrateKbps?: ExportAudioBitrate;
  exportEncoderMode?: ExportEncoderMode;
}

export const DEFAULT_SETTINGS: Settings = {
  presetVibe: "talking_head_crisp",
  pacingPreset: "balanced",
  removeDeadAir: true,
  sensitivity: 6,
  minSilenceMs: 750,
  paddingMs: 170,
  crossfadeMs: 8,
  fillerWords: [
    "um", "uh", "erm", "hmm", "mmm", "umm", "uhh", "you know", "like",
    "matlab", "toh na", "basically", "arre",
  ],
  retakeSimilarity: 0.72,
  captionStyle: "clean",
  captionPos: { ...DEFAULT_CAPTION_POS },
  captionSize: 7,
  safeZoneGuide: false,
  autoZoomEnabled: true,
  autoZoomIntensity: 1.12,
  autoZoomEvery4s: false,
  hookEnabled: false,
  hookText: "",
  reframeOffsetX: 0,
  voicePolish: true,
  voiceEnhanceStrength: "podcast_pro",
  autoNoiseRemoval: true,
  videoEnhanceMode: "studio_crisp",
  bgBlurMode: "smart_beats",
  pacingIntensity: "hyper_animated",
  musicTrackId: "none",
  musicVolume: 0.35,
  autoDucking: true,
  sfxEnabled: true,
  sfxVolume: 0.35,
  brandAccent: "#ff5a1f",
  brandFontWeight: "bold",
  hideWatermark: true,
  ratio: "original",
  crf: 23,
  fastMode: false,
  burnCaptions: true,
  highlightSeconds: 30,
  exportResolution: "1080p",
  exportFps: 30,
  exportBitratePreset: "high",
  exportCustomBitrateMbps: 16,
  exportAudioBitrateKbps: 192,
  exportEncoderMode: "auto",
};

export interface AudioAnalysis {
  duration: number;
  rms: Float32Array; // one value per window
  windowMs: number;
  peaks: Float32Array; // downsampled peak buckets for waveform
  sampleRate: number;
  bRoll?: BRollDetection;
}

export interface ProjectMeta {
  id: string;
  name: string;
  fileName: string;
  fileSize: number;
  fileFingerprint?: string;
  duration: number;
  createdAt: number;
  updatedAt: number;
  cuts: Cut[];
  transcript: TranscriptSegment[];
  captions: CaptionCue[];
  settings: Settings;
  hasVideo: boolean; // video blob stored (small files)
  analyzeDone: boolean;
  transcribeDone: boolean;
  aiDone?: boolean;
  aiBlueprint?: AIBlueprint | null;
  silenceCutsEnabled?: boolean;
  retakeCutsEnabled?: boolean;
  brollClips?: BrollClip[];
  motionGraphics?: MotionGraphicItem[];
  motionAccentColor?: string;
  videoEffects?: VideoEffectItem[];
  effectsEnabled?: boolean;
  emphasisWords?: string[];
  cameraSegments?: CameraSegment[];
  faceProfile?: FaceProfile | null;
  virtualCamEnabled?: boolean;
  cameraTransition?: "cut" | "smooth";
}

export interface KeepSegment {
  start: number;
  end: number;
}

export const fmtTime = (s: number, showMs = false): string => {
  if (!isFinite(s) || s < 0) s = 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  const ms = Math.floor((s % 1) * 1000);
  const base = h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`
    : `${m}:${String(sec).padStart(2, "0")}`;
  return showMs ? `${base}.${String(ms).padStart(3, "0")}` : base;
};

export const fmtBytes = (b: number): string => {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
};

export const uid = (): string =>
  Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
