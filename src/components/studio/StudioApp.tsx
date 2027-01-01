/* ZeroCut Studio — central state + actions. Everything client-side. */

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type {
  AIBlueprint,
  AIWordTimestamp,
  AIZoomPoint,
  BRollDetection,
  BrollClip,
  BrollDisplayMode,
  CameraAngle,
  CameraSegment,
  CaptionCue,
  CaptionLanguage,
  CaptionTemplateId,
  Cut,
  DirectorVibe,
  FaceProfile,
  MotionGraphicItem,
  MotionGraphicKind,
  MotionThemeId,
  PacingPresetId,
  PresetVibeId,
  ProjectMeta,
  Settings,
  TranscriptSegment,
  VideoArchetype,
  VideoAspect,
  VideoEffectItem,
  VideoEffectKind,
  VideoFormat,
} from "@/lib/types";
import { DEFAULT_CAPTION_POS, DEFAULT_SETTINGS, PACING_PRESETS, fmtTime, normalizeCaptionPos, uid } from "@/lib/types";
import { getEffectCatalogEntry } from "@/lib/effects";
import { getMotionCatalogEntry, resolveMotionDisplayMode } from "@/lib/motionGraphics";
import { getSpeakerCropRectForSpotlight, segmentSingleSpeakerFrozenCutout } from "@/lib/personSegmentation";
import {
  analyzeVirtualCameras,
  buildCameraSegmentsFromDiarization,
  buildRhythmicFallbackCamSegments,
  calibrateSpeakerSidesByLipMotion,
} from "@/lib/virtualCam";
import { ensureGuaranteedMotionCards } from "@/lib/localDirector";
import { getPresetVibe } from "@/lib/presets";
import { readBrandKit, saveBrandKit } from "@/lib/brandKit";
import {
  PODCAST_BEAT_PAD_SEC,
  PODCAST_SILENCE_MIN_SEC,
  TALKING_HEAD_BREATH_PAD_SEC,
  TALKING_HEAD_SILENCE_MIN_SEC,
  WORD_EDGE_SHIELD_SEC,
  analyzeAudio,
  clampCrossfadeMs,
  decodeAudio,
  detectSilence,
  detectSilentBRoll,
  detectTrueRetakes,
  sanitizeTranscriptWords,
} from "@/lib/audio";
import { checkExportDurationGuard, detectDeviceProfile, type DeviceProfile } from "@/lib/deviceGuardrails";
import { ensureDevanagariFont } from "@/lib/overlayRenderer";
import { AudioExtractError, extractAudioChunksForAI, extractAudioForAI, getFileFingerprint } from "@/lib/audioExtract";
import { computeTranscriptCacheKey, getCachedTranscript, saveCachedTranscript } from "@/lib/transcriptCache";
import { extractVideoTelemetry, type VideoTelemetryResult } from "@/lib/videoTelemetry";
import { AIAnalyzeError, ensureFreshAccessToken, getProxiedBrollUrl, requestAIAnalyze, searchBrollStock, transcribeAudioChunk } from "@/lib/aiClient";
import { resolveRealBrollSlots } from "@/lib/realBroll";
import { isNativeAndroid } from "@/lib/nativeBridge";
import { hasActiveByok } from "@/lib/byok";
import {
  DEVANAGARI_RE,
  enforceHinglishWords,
  transliterateDevanagariToHinglish,
} from "@/lib/hinglish";
import { useAuth } from "@/lib/auth";
import {
  flagTranscript,
  highlightCuts,
  keepSegments,
  microCut as libMicroCut,
  toggleRegion,
} from "@/lib/cuts";
import { buildSrt, buildVtt, cuesFromTranscript, cuesFromWords, parseSrt, transcribe as whisperTranscribe, toWhisperAudio, type WhisperModel } from "@/lib/transcript";
import {
  deleteProject,
  getAICache,
  getVideo,
  isSampleFileName,
  listProjects,
  saveAICache,
  saveProject,
  saveVideo,
} from "@/lib/db";
import Uploader from "./Uploader";
import DirectorBrief from "./DirectorBrief";
import StudioPlayer from "./StudioPlayer";
import Timeline from "./Timeline";
import SidePanel from "./SidePanel";
import SettingsModal from "./SettingsModal";
import UpgradeModal from "@/components/UpgradeModal";
import AuthButton from "@/components/AuthButton";
import { trackEvent, trackVisitedOnce } from "@/lib/analytics";

interface AnalysisStore {
  rms: Float32Array;
  windowMs: number;
  peaks: Float32Array;
  deadTime: number;
  speechTime: number;
  bRoll?: BRollDetection;
}

export type StudioStep = "cut" | "captions" | "motion" | "zoom" | "broll" | "audio" | "export";
export type TimelineTool = "scrub" | "cut";
export type StudioStage = "upload" | "brief" | "directing" | "studio";

export interface DirectorConfig {
  captionLanguage: CaptionLanguage;
  vibe: DirectorVibe;
  autoApply: {
    cuts: boolean;
    captions: boolean;
    zooms: boolean;
    audio: boolean;
    broll: boolean;
  };
}

export interface DirectorStepState {
  status: "pending" | "active" | "done" | "error";
  detail?: string;
}

export interface DirectorFeedEntry {
  id: string;
  time: string;
  message: string;
  tone?: "info" | "done" | "accent" | "warn";
}

export interface DirectorCounts {
  cuts: number;
  motion: number;
  broll: number;
  effects: number;
  cam: number;
}

export interface DirectorProgressState {
  steps: [DirectorStepState, DirectorStepState, DirectorStepState, DirectorStepState];
  feed: DirectorFeedEntry[];
  counts: DirectorCounts;
  activeSubStatus?: string;
  error?: string;
}

const DEFAULT_DIRECTOR_CONFIG: DirectorConfig = {
  captionLanguage: "auto",
  vibe: "snappy",
  autoApply: {
    cuts: true,
    captions: true,
    zooms: true,
    audio: true,
    broll: true,
  },
};

function emptyDirectorProgress(): DirectorProgressState {
  return {
    steps: [
      { status: "pending" },
      { status: "pending" },
      { status: "pending" },
      { status: "pending" },
    ],
    feed: [],
    counts: { cuts: 0, motion: 0, broll: 0, effects: 0, cam: 0 },
  };
}

export interface StudioState {
  studioStage: StudioStage;
  telemetry: VideoTelemetryResult | null;
  telemetryLoading: boolean;
  directorConfig: DirectorConfig;
  directorProgress: DirectorProgressState;
  file: File | null;
  videoUrl: string | null;
  name: string;
  duration: number;
  cuts: Cut[];
  silenceCutsEnabled: boolean;
  retakeCutsEnabled: boolean;
  canUndo: boolean;
  transcript: TranscriptSegment[];
  transcriptWords: AIWordTimestamp[];
  captions: CaptionCue[];
  captionsOn: boolean;
  selectedCueId: string | null;
  zoomPoints: AIZoomPoint[];
  selectedZoomIdx: number | null;
  brollClips: BrollClip[];
  brollEnabled: boolean;
  defaultBrollMode: BrollDisplayMode;
  brollMediaStatus: Record<string, "loading" | "ready" | "error">;
  selectedBrollId: string | null;
  captionTemplateId: CaptionTemplateId;
  aiRecommendedCaptionStyle: CaptionTemplateId | null;
  motionThemeId: MotionThemeId;
  motionAccentColor: string;
  aiRecommendedMotionTheme: MotionThemeId | null;
  emphasisWords: string[];
  motionGraphics: MotionGraphicItem[];
  selectedMotionId: string | null;
  videoEffects: VideoEffectItem[];
  effectsEnabled: boolean;
  detectedArchetype: VideoArchetype | null;
  detectedFormat: VideoFormat | null;
  cameraSegments: CameraSegment[];
  faceProfile: FaceProfile | null;
  virtualCamEnabled: boolean;
  cameraTransition: "cut" | "smooth";
  selectedCameraId: string | null;
  cameraScanning: boolean;
  settings: Settings;
  analysis: AnalysisStore | null;
  analyzing: { active: boolean; pct: number; stage: string };
  transcribing: { active: boolean; pct: number; stage: string };
  aiAnalyzing: { active: boolean; pct: number; stage: string };
  aiBlueprint: AIBlueprint | null;
  aiProvider: string | null;
  projectId: string | null;
  currentTime: number;
  playing: boolean;
  previewCuts: boolean;
  activeStep: StudioStep;
  timelineTool: TimelineTool;
  timelineZoom: number; // 1..6
  autosaveStatus: "saved" | "unsaved" | "saving";
  toast: string;
  exporting: { active: boolean; pct: number; stage: string; logs: string[]; engine?: "webcodecs" | "ffmpeg" };
  exportResult: { url: string; name: string; size: number; engine?: "webcodecs" | "ffmpeg"; usedOpfs?: boolean; encoderLabel?: string } | null;
  exportFallbackError: string | null;
  deviceProfile: DeviceProfile;
  customMusicName: string | null;
  webcodecsSupported: boolean | null;
  isPro: boolean;
  projects: ProjectMeta[];
  batch: { id: string; name: string; status: string; pct: number }[];
  relinkMode: boolean; // a saved project is open but its video blob is missing locally
}

interface StudioApi {
  s: StudioState;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  loadFile: (f: File) => Promise<void>;
  relinkFile: (f: File) => void;
  analyze: (opts?: {
    words?: AIWordTimestamp[];
    settingsOverride?: Settings;
    padMs?: number;
    minCutSec?: number;
  }) => Promise<void>;
  runAIMagicCut: () => Promise<void>;
  applyPreset: (presetId: PacingPresetId) => void;
  applyPresetVibe: (vibeId: PresetVibeId) => void;
  applyBRollCuts: () => void;
  setSettings: (patch: Partial<Settings>) => void;
  setActiveStep: (step: StudioStep) => void;
  setTimelineTool: (tool: TimelineTool) => void;
  setTimelineZoom: (z: number) => void;
  setSelectedCueId: (id: string | null) => void;
  setSelectedZoomIdx: (idx: number | null) => void;
  addZoomAt: (time: number) => void;
  updateZoomTime: (idx: number, newTime: number) => void;
  removeZoom: (idx: number) => void;
  setSelectedBrollId: (id: string | null) => void;
  setBrollEnabled: (v: boolean) => void;
  setDefaultBrollMode: (mode: BrollDisplayMode) => void;
  setBrollMediaStatus: (id: string, status: "loading" | "ready" | "error") => void;
  addBrollClip: (clip: BrollClip) => void;
  updateBrollClip: (id: string, patch: Partial<BrollClip>) => void;
  removeBrollClip: (id: string) => void;
  addLocalBrollFile: (file: File, atTime: number) => void;
  setCaptionTemplateId: (id: CaptionTemplateId) => void;
  setMotionThemeId: (id: MotionThemeId) => void;
  setMotionAccentColor: (hex: string) => void;
  applyMotionThemeToAll: (id: MotionThemeId) => void;
  setSelectedMotionId: (id: string | null) => void;
  addMotionGraphicAt: (kind: MotionGraphicKind, atTime: number) => void;
  updateMotionGraphic: (id: string, patch: Partial<MotionGraphicItem>) => void;
  removeMotionGraphic: (id: string) => void;
  setEffectsEnabled: (v: boolean) => void;
  addVideoEffectAt: (kind: VideoEffectKind, atTime: number) => void;
  removeVideoEffect: (id: string) => void;
  setVirtualCamEnabled: (v: boolean) => void;
  setCameraTransitionAll: (mode: "cut" | "smooth") => void;
  setSelectedCameraId: (id: string | null) => void;
  addCameraSegment: (angle: CameraAngle, atTime?: number) => void;
  updateCameraSegment: (id: string, patch: Partial<CameraSegment>) => void;
  deleteCameraSegment: (id: string) => void;
  rescanVirtualCameras: () => Promise<void>;
  swapCameraSides: () => void;
  setRemoveDeadAir: (enabled: boolean) => void;
  setSilenceCutsEnabled: (enabled: boolean) => void;
  setRetakeCutsEnabled: (enabled: boolean) => void;
  setDirectorConfig: (patch: Partial<DirectorConfig>) => void;
  runDirectorAutoEdit: () => Promise<void>;
  skipDirectorToStudio: () => void;
  changeVideoToUpload: () => void;
  updateBrandKit: (patch: { brandAccent?: string; brandFontWeight?: Settings["brandFontWeight"]; hideWatermark?: boolean }) => void;
  uploadCustomMusic: (f: File) => Promise<void>;
  clearCustomMusic: () => void;
  getCustomMusicBuffer: () => AudioBuffer | null;
  cutWordRange: (start: number, end: number, label: string) => void;
  restoreWordRange: (start: number, end: number) => void;
  recomputeSilence: () => void;
  acceptSilence: () => void;
  applyHighlights: () => void;
  clearCuts: (kind?: Cut["kind"]) => void;
  toggleCut: (id: string) => void;
  removeCut: (id: string) => void;
  addRegionCut: (start: number, end: number) => void;
  doMicroCut: () => void;
  undo: () => void;
  transcribe: (model: WhisperModel, lang: string) => Promise<void>;
  detectFillersRetakes: () => void;
  rebuildCaptions: () => void;
  setCueText: (id: string, text: string) => void;
  setCueTime: (id: string, start: number, end: number) => void;
  removeCue: (id: string) => void;
  addCue: (at: number) => void;
  importSrt: (f: File) => Promise<void>;
  downloadSrt: () => void;
  downloadVtt: () => void;
  seek: (t: number) => void;
  togglePlay: () => void;
  togglePreviewCuts: () => void;
  setCaptionsOn: (v: boolean) => void;
  setCurrentTime: (t: number) => void;
  setPlaying: (p: boolean) => void;
  exportNow: (forceEngine?: "ffmpeg") => Promise<void>;
  cancelExport: () => void;
  openUpgrade: (reason?: string) => void;
  saveNow: () => Promise<void>;
  openProject: (id: string) => Promise<void>;
  removeProject: (id: string) => Promise<void>;
  refreshProjects: () => Promise<void>;
  exportProjectJson: () => void;
  importProjectJson: (f: File) => Promise<void>;
  batchAdd: (files: File[]) => void;
  rename: (n: string) => void;
  batchAnalyzeAll: () => Promise<void>;
  showToast: (m: string) => void;
  keptTimeAt: (t: number) => number;
}

const Ctx = createContext<StudioApi | null>(null);
export const useStudio = (): StudioApi => {
  const v = useContext(Ctx);
  if (!v) throw new Error("studio context missing");
  return v;
};

let saveTimer: ReturnType<typeof setTimeout> | null = null;

export default function StudioApp() {
  const { user, plan, refreshPlan, getAccessToken } = useAuth();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const historyRef = useRef<Cut[][]>([]);
  const rmsRef = useRef<Float32Array | null>(null);
  const windowMsRef = useRef<number>(60);
  const batchCancelRef = useRef(false);
  const urlRef = useRef<string | null>(null);
  const exportUrlRef = useRef<string | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);
  const customMusicBufRef = useRef<AudioBuffer | null>(null);
  const localBrollUrlsRef = useRef<string[]>([]);
  // Prevent IndexedDB autosave thrash & empty project spam:
  // track which video blob was saved, original createdAt, and whether user actually edited.
  const savedVideoKeyRef = useRef<string | null>(null);
  const createdAtRef = useRef<number>(Date.now());
  const hasUserEditRef = useRef<boolean>(false);
  const telemetryPromiseRef = useRef<Promise<VideoTelemetryResult | null> | null>(null);
  const telemetryTokenRef = useRef<number>(0);
  const videoDurationRef = useRef<number>(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [upgradeState, setUpgradeState] = useState<{ open: boolean; reason?: string }>({ open: false });
  // Resizable CapCut-style splitters (persisted softly in memory)
  const [inspectorWidth, setInspectorWidth] = useState(360); // 300..520
  const [timelineHeight, setTimelineHeight] = useState(268); // 210..400
  const workspaceRef = useRef<HTMLDivElement>(null);
  const centerColRef = useRef<HTMLDivElement>(null);

  const openUpgrade = useCallback((reason?: string) => {
    if (isNativeAndroid()) return;
    setUpgradeState({ open: true, reason });
  }, []);

  useEffect(() => {
    trackVisitedOnce("studio");
  }, []);

  const initialBrand = useMemo(() => readBrandKit(), []);
  const isLifetime = plan?.plan === "lifetime" || plan?.isLifetime === true;
  const isPro = plan?.plan === "pro" || isLifetime;

  const [s, setS] = useState<StudioState>({
    studioStage: "upload",
    telemetry: null,
    telemetryLoading: false,
    directorConfig: DEFAULT_DIRECTOR_CONFIG,
    directorProgress: emptyDirectorProgress(),
    file: null,
    videoUrl: null,
    name: "Untitled project",
    duration: 0,
    cuts: [],
    silenceCutsEnabled: true,
    retakeCutsEnabled: true,
    canUndo: false,
    transcript: [],
    transcriptWords: [],
    captions: [],
    captionsOn: false,
    selectedCueId: null,
    zoomPoints: [],
    selectedZoomIdx: null,
    brollClips: [],
    brollEnabled: true,
    defaultBrollMode: "fullscreen",
    brollMediaStatus: {},
    selectedBrollId: null,
    captionTemplateId: "raj_editorial",
    aiRecommendedCaptionStyle: null,
    motionThemeId: "editorial_cream",
    motionAccentColor: "",
    aiRecommendedMotionTheme: null,
    emphasisWords: [],
    motionGraphics: [],
    selectedMotionId: null,
    videoEffects: [],
    effectsEnabled: true,
    detectedArchetype: null,
    detectedFormat: null,
    cameraSegments: [],
    faceProfile: null,
    virtualCamEnabled: true,
    cameraTransition: "cut",
    selectedCameraId: null,
    cameraScanning: false,
    settings: { ...DEFAULT_SETTINGS, ...initialBrand },
    analysis: null,
    analyzing: { active: false, pct: 0, stage: "" },
    transcribing: { active: false, pct: 0, stage: "" },
    aiAnalyzing: { active: false, pct: 0, stage: "" },
    aiBlueprint: null,
    aiProvider: null,
    projectId: null,
    currentTime: 0,
    playing: false,
    previewCuts: true,
    activeStep: "cut",
    timelineTool: "scrub",
    timelineZoom: 1,
    autosaveStatus: "saved",
    toast: "",
    exporting: { active: false, pct: 0, stage: "", logs: [] },
    exportResult: null,
    exportFallbackError: null,
    deviceProfile: detectDeviceProfile(false),
    customMusicName: null,
    webcodecsSupported: null,
    isPro: false,
    projects: [],
    batch: [],
    relinkMode: false,
  });

  // Sync Pro/Lifetime flag + hardware profile + default watermark off for paid/lifetime plans
  useEffect(() => {
    const profile = detectDeviceProfile(isPro);
    setS((prev) => {
      if (prev.isPro === isPro && prev.deviceProfile.maxExportEdge === profile.maxExportEdge) {
        return prev;
      }
      const becomingPro = !prev.isPro && isPro;
      return {
        ...prev,
        isPro,
        deviceProfile: profile,
        settings: becomingPro ? { ...prev.settings, hideWatermark: true } : prev.settings,
      };
    });
  }, [isPro]);

  // Detect WebCodecs hardware MP4 export availability once
  useEffect(() => {
    import("@/lib/webcodecsExport")
      .then(({ isWebCodecsExportSupported }) => isWebCodecsExportSupported())
      .then((ok) => setS((prev) => ({ ...prev, webcodecsSupported: ok })))
      .catch(() => setS((prev) => ({ ...prev, webcodecsSupported: false })));
  }, []);

  // Dynamically load Noto Sans Devanagari ONLY when Hindi/Devanagari captions/hook appear
  useEffect(() => {
    const sample = `${s.captions.map((c) => c.text).join(" ")} ${s.settings.hookText} ${s.aiBlueprint?.hook_text ?? ""}`;
    void ensureDevanagariFont(sample);
  }, [s.captions, s.settings.hookText, s.aiBlueprint]);

  // Revoke object URLs on unmount to prevent memory leaks
  useEffect(() => {
    return () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      if (exportUrlRef.current) URL.revokeObjectURL(exportUrlRef.current);
      for (const u of localBrollUrlsRef.current) URL.revokeObjectURL(u);
      localBrollUrlsRef.current = [];
    };
  }, []);

  const patch = useCallback((p: Partial<StudioState>) => setS((prev) => ({ ...prev, ...p })), []);
  const showToast = useCallback((m: string) => {
    patch({ toast: m });
    setTimeout(() => setS((prev) => (prev.toast === m ? { ...prev, toast: "" } : prev)), 2600);
  }, [patch]);

  const mutateCuts = useCallback((next: Cut[] | ((cur: Cut[]) => Cut[])) => {
    hasUserEditRef.current = true;
    setS((prev) => {
      const cur = prev.cuts;
      const nextCuts = typeof next === "function" ? next(cur) : next;
      if (nextCuts !== cur) {
        historyRef.current = [...historyRef.current.slice(-49), cur];
      }
      return { ...prev, cuts: nextCuts, canUndo: true };
    });
  }, []);

  /* ---------- file loading ---------- */

  const loadFile = useCallback(
    async (f: File) => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      if (exportUrlRef.current) {
        URL.revokeObjectURL(exportUrlRef.current);
        exportUrlRef.current = null;
      }
      const url = URL.createObjectURL(f);
      urlRef.current = url;
      historyRef.current = [];
      rmsRef.current = null;
      const newProjectId = uid();
      const now = Date.now();
      createdAtRef.current = now;
      savedVideoKeyRef.current = null;
      // Do NOT save to IndexedDB on file drop/select — only after user performs an actual edit!
      hasUserEditRef.current = false;

      trackEvent("uploaded_video", { size_mb: Math.round((f.size / (1024 * 1024)) * 10) / 10 });

      const token = ++telemetryTokenRef.current;
      videoDurationRef.current = 0;

      // Zero-credit guard: skip audio extraction, silence scanning & 6-frame storyboard completely!
      const outOfCreditsOnUpload =
        !hasActiveByok() && !isLifetime && plan !== null && (plan.credits ?? 0) <= 0;

      if (outOfCreditsOnUpload) {
        telemetryPromiseRef.current = Promise.resolve(null);
        // Lightweight single first-frame thumbnail + video.duration only (no audio decode / ML)
        void new Promise<void>((resolve) => {
          const pv = document.createElement("video");
          pv.muted = true;
          pv.playsInline = true;
          pv.preload = "metadata";
          const cleanup = () => {
            pv.removeEventListener("loadeddata", onReady);
            pv.removeEventListener("error", onErr);
            pv.pause();
            pv.removeAttribute("src");
            pv.load();
            resolve();
          };
          const onReady = () => {
            const d = isFinite(pv.duration) && pv.duration > 0 ? pv.duration : 0;
            let thumb = "";
            try {
              const cw = Math.min(360, pv.videoWidth || 320);
              const ch = Math.max(90, Math.round((cw * (pv.videoHeight || 180)) / Math.max(1, pv.videoWidth || 320)));
              const c = document.createElement("canvas");
              c.width = cw;
              c.height = ch;
              const ctx = c.getContext("2d");
              if (ctx) {
                ctx.drawImage(pv, 0, 0, cw, ch);
                thumb = c.toDataURL("image/jpeg", 0.72);
              }
              c.width = 0;
              c.height = 0;
            } catch {
              /* ignore thumbnail error */
            }
            if (telemetryTokenRef.current === token) {
              setS((prev) => ({
                ...prev,
                telemetryLoading: false,
                duration: d > 0 ? d : prev.duration,
                telemetry: {
                  duration: d,
                  thumbnailDataUrl: thumb,
                  contactSheetBase64: "",
                  energyPeaks: [],
                  silenceGaps: [],
                  motionResets: [],
                },
              }));
            }
            cleanup();
          };
          const onErr = () => {
            if (telemetryTokenRef.current === token) {
              setS((prev) => ({ ...prev, telemetryLoading: false }));
            }
            cleanup();
          };
          pv.addEventListener("loadeddata", onReady, { once: true });
          pv.addEventListener("error", onErr, { once: true });
          pv.src = url;
        });

        showToast("Your clip is ready — unlock Creator Pro to Auto-Edit");
        if (!isNativeAndroid()) {
          openUpgrade("Your clip is ready. Unlock AI Auto-Edit.");
        }
      } else {
        const telPromise = extractVideoTelemetry(f)
          .then((res) => {
            if (telemetryTokenRef.current === token) {
              setS((prev) => ({
                ...prev,
                telemetry: res,
                telemetryLoading: false,
                duration: prev.duration > 0 ? prev.duration : res.duration,
              }));
            }
            return res;
          })
          .catch(() => {
            if (telemetryTokenRef.current === token) {
              setS((prev) => ({ ...prev, telemetryLoading: false }));
            }
            return null;
          });
        telemetryPromiseRef.current = telPromise;
      }

      setS((prev) => ({
        ...prev,
        studioStage: "brief",
        telemetry: null,
        telemetryLoading: !outOfCreditsOnUpload,
        directorConfig: {
          ...DEFAULT_DIRECTOR_CONFIG,
          autoApply: { ...DEFAULT_DIRECTOR_CONFIG.autoApply },
        },
        directorProgress: emptyDirectorProgress(),
        file: f,
        videoUrl: url,
        name: f.name.replace(/\.[^.]+$/, ""),
        duration: 0,
        cuts: [],
        canUndo: false,
        transcript: [],
        transcriptWords: [],
        captions: [],
        captionsOn: false,
        selectedCueId: null,
        zoomPoints: [],
        selectedZoomIdx: null,
        brollClips: [],
        selectedBrollId: null,
        aiRecommendedCaptionStyle: null,
        aiRecommendedMotionTheme: null,
        emphasisWords: [],
        motionGraphics: [],
        selectedMotionId: null,
        videoEffects: [],
        effectsEnabled: true,
        detectedArchetype: null,
        detectedFormat: null,
        cameraSegments: [],
        faceProfile: null,
        virtualCamEnabled: true,
        cameraTransition: "cut",
        selectedCameraId: null,
        cameraScanning: false,
        settings: {
          ...prev.settings,
          hookEnabled: false,
          hookText: "",
          captionPos: { ...DEFAULT_CAPTION_POS },
        },
        analysis: null,
        analyzing: { active: false, pct: 0, stage: "" },
        transcribing: { active: false, pct: 0, stage: "" },
        aiAnalyzing: { active: false, pct: 0, stage: "" },
        aiBlueprint: null,
        aiProvider: null,
        activeStep: "cut",
        autosaveStatus: "saved",
        exportResult: null,
        exportFallbackError: null,
        projectId: newProjectId,
        relinkMode: false,
      }));
    },
    [isLifetime, openUpgrade, plan, showToast]
  );

  /* Relink a saved project's video WITHOUT wiping cuts / transcript / captions.
     The analysis cache is dropped (it belongs to the old file bytes) — cuts stay. */
  const relinkFile = useCallback(
    (f: File) => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      const url = URL.createObjectURL(f);
      urlRef.current = url;
      rmsRef.current = null;
      savedVideoKeyRef.current = null;
      setS((prev) => {
        if (prev.projectId && !isSampleFileName(f.name) && hasUserEditRef.current) {
          const videoKey = `${prev.projectId}::${getFileFingerprint(f)}`;
          void saveVideo(prev.projectId, f)
            .then(() => {
              savedVideoKeyRef.current = videoKey;
            })
            .catch(() => {});
        }
        return {
          ...prev,
          studioStage: "studio",
          file: f,
          videoUrl: url,
          relinkMode: false,
          analysis: null,
          analyzing: { active: false, pct: 0, stage: "" },
        };
      });
      showToast("Video relinked — cuts, transcript & captions kept");
    },
    [showToast]
  );

  /* auto-detect duration when metadata loads (handled in player) */

  const analyze = useCallback(async (opts?: {
    words?: AIWordTimestamp[];
    settingsOverride?: Settings;
    padMs?: number;
    minCutSec?: number;
  }) => {
    if (!s.file) return;
    const useSettings = opts?.settingsOverride ?? s.settings;
    const shieldWords = opts?.words ?? (s.transcriptWords.length ? s.transcriptWords : undefined);
    patch({ analyzing: { active: true, pct: 0, stage: "Starting…" } });
    try {
      const res = await analyzeAudio(
        s.file,
        useSettings,
        (pct, stage) =>
          setS((prev) => ({ ...prev, analyzing: { active: true, pct, stage } })),
        {
          words: shieldWords,
          padMs: opts?.padMs,
          minCutSec: opts?.minCutSec,
          shieldPadSec: WORD_EDGE_SHIELD_SEC,
        }
      );
      rmsRef.current = res.rms;
      windowMsRef.current = res.windowMs;
      hasUserEditRef.current = true;
      setS((prev) => {
        // NEVER let audio decoding duration stretch timeline past real <video> element duration!
        const realDur =
          videoDurationRef.current > 0
            ? videoDurationRef.current
            : prev.duration > 0
              ? Math.min(prev.duration, res.duration)
              : res.duration;
        return {
          ...prev,
          analyzing: { active: false, pct: 100, stage: "" },
          duration: realDur,
          cuts: res.bRoll.isSilentBRoll
            ? prev.cuts.filter((c) => c.kind !== "silence")
            : clampSpans(mergeSilenceIntoCuts(prev.cuts, res.cuts), realDur),
          analysis: {
            rms: res.rms,
            windowMs: res.windowMs,
            peaks: res.peaks,
            deadTime: res.deadTime,
            speechTime: res.speechTime,
            bRoll: res.bRoll,
          },
        };
      });
      if (res.bRoll.isSilentBRoll) {
        showToast("Silent / B-Roll clip detected — use Beat Pacing cuts instead of wiping audio");
      } else {
        showToast(`Found ${res.cuts.length} surgical pause${res.cuts.length === 1 ? "" : "s"} — ${fmtTime(res.deadTime)} dead air`);
      }
      trackEvent("generated_preview", { mode: "local_silence", cuts: res.cuts.length });
    } catch (e) {
      patch({ analyzing: { active: false, pct: 0, stage: "" } });
      showToast(`Analysis failed: ${(e as Error).message}`);
    }
  }, [s.file, s.settings, s.transcriptWords, patch, showToast]);

  /* Apply a cached or freshly returned AI blueprint to studio state without extra API calls. */
  const applyAIBlueprint = useCallback(
    (
      blueprint: AIBlueprint,
      transcript: TranscriptSegment[],
      words: AIWordTimestamp[],
      provider: string,
      crossfadeMs: number
    ) => {
      const cf = clampCrossfadeMs(crossfadeMs);
      const aiCuts: Cut[] = [];

      for (const r of blueprint.removed_retakes) {
        aiCuts.push({
          id: uid(),
          start: r.start,
          end: r.end,
          kind: "retake",
          label: r.reason ? `Retake: ${r.reason.slice(0, 40)}` : "Retake",
          crossfadeMs: cf,
        });
      }
      for (const f of blueprint.removed_fillers) {
        aiCuts.push({
          id: uid(),
          start: f.start,
          end: f.end,
          kind: "filler",
          label: `Filler: "${f.text.slice(0, 24)}"`,
          crossfadeMs: cf,
        });
      }

      setS((prev) => {
        hasUserEditRef.current = true;
        // Keep manual/silence cuts, replace previous AI retake/filler cuts
        const baseCuts = prev.cuts.filter((c) => c.kind !== "retake" && c.kind !== "filler");
        const nextCuts = [...baseCuts, ...aiCuts].sort((a, b) => a.start - b.start);
        // Build continuous 2-4 word captions from ALL non-cut words (fallback to blueprint cues only if no words)
        const fullCaptions: CaptionCue[] =
          words.length > 0
            ? cuesFromWords(words, nextCuts)
            : blueprint.captions.map((c) => ({
                id: uid(),
                start: c.start,
                end: c.end,
                text: c.text,
                words: c.words,
              }));
        const nextCaptionTpl: CaptionTemplateId =
          blueprint.recommendedCaptionStyle ?? prev.captionTemplateId;
        const nextMotionTheme: MotionThemeId =
          blueprint.recommendedMotionTheme ?? prev.motionThemeId;
        const nextSettings: Settings = {
          ...prev.settings,
          captionTemplateId: nextCaptionTpl,
          motionThemeId: nextMotionTheme,
          hookEnabled: false, // Hook Banner stays OFF by default
          hookText: !prev.settings.hookText && blueprint.hook_text ? blueprint.hook_text : prev.settings.hookText,
        };
        return {
          ...prev,
          cuts: nextCuts,
          canUndo: true,
          settings: nextSettings,
          transcript: transcript.length ? transcript : prev.transcript,
          transcriptWords: words,
          captions: fullCaptions.length ? fullCaptions : prev.captions,
          captionsOn: fullCaptions.length > 0 ? true : prev.captionsOn,
          zoomPoints: blueprint.zoom_points?.length ? blueprint.zoom_points : prev.zoomPoints,
          selectedZoomIdx: null,
          captionTemplateId: nextCaptionTpl,
          aiRecommendedCaptionStyle: blueprint.recommendedCaptionStyle ?? prev.aiRecommendedCaptionStyle,
          motionThemeId: nextMotionTheme,
          aiRecommendedMotionTheme: blueprint.recommendedMotionTheme ?? prev.aiRecommendedMotionTheme,
          emphasisWords: blueprint.emphasisWords?.length ? blueprint.emphasisWords : prev.emphasisWords,
          motionGraphics: blueprint.motionGraphics?.length ? blueprint.motionGraphics : prev.motionGraphics,
          selectedMotionId: null,
          detectedArchetype: blueprint.detectedArchetype ?? prev.detectedArchetype,
          detectedFormat: blueprint.detectedFormat ?? prev.detectedFormat,
          aiBlueprint: blueprint,
          aiProvider: provider,
          aiAnalyzing: { active: false, pct: 100, stage: "" },
        };
      });
    },
    []
  );

  /* AI Magic Cut — guest-first, IndexedDB-cached, 16kHz mono audio only (<= 15 MB). */
  const runAIMagicCut = useCallback(async () => {
    if (!s.file) {
      showToast("Drop a video first to run AI Magic Cut");
      return;
    }

    const byokActive = hasActiveByok();
    if (!user && !byokActive) {
      showToast("Please sign in with Google to run AI Magic Cut");
      return;
    }

    const fingerprint = getFileFingerprint(s.file);
    const forceFresh = Boolean(s.aiBlueprint);

    // 1) Check local IndexedDB cache first -> ZERO repeat API calls (unless user clicks Re-analyze fresh)!
    if (!forceFresh) {
      try {
        const cached = await getAICache(s.projectId, fingerprint);
        if (cached) {
          applyAIBlueprint(
            cached.blueprint,
            cached.transcript,
            cached.words,
            `${cached.provider} (cached)`,
            s.settings.crossfadeMs ?? 8
          );
          showToast("Loaded cached AI Magic Cut — 0 credits used");
          return;
        }
      } catch {
        /* proceed without cache */
      }
    }

    const token = await ensureFreshAccessToken(120);
    if (!token) {
      showToast("Session expired — please sign in with Google again");
      return;
    }

    // Strict pre-API credit gate (skip only for cached/BYOK/lifetime)
    if (!hasActiveByok() && !isLifetime && plan !== null && (plan.credits ?? 0) <= 0) {
      openUpgrade("You have used all available credits. Upgrade to continue.");
      showToast("0 credits remaining — upgrade to run AI Magic Cut");
      return;
    }

    patch({ aiAnalyzing: { active: true, pct: 5, stage: "Extracting 16 kHz audio…" } });

    try {
      const extracted = await extractAudioForAI(s.file, (pct, stage) => {
        setS((prev) => ({
          ...prev,
          aiAnalyzing: { active: true, pct: Math.round(pct * 0.45), stage },
        }));
      });

      setS((prev) => ({
        ...prev,
        aiAnalyzing: { active: true, pct: 55, stage: "Running Whisper STT + AI Blueprint…" },
      }));

      const result = await requestAIAnalyze(extracted, token);

      // Persist in IndexedDB keyed by projectId + file fingerprint
      if (s.projectId) {
        try {
          await saveAICache({
            projectId: s.projectId,
            fingerprint,
            provider: result.provider,
            language: result.language,
            audioSec: result.audioSec,
            blueprint: result.blueprint,
            transcript: result.transcript.segments,
            words: result.transcript.words,
            createdAt: Date.now(),
          });
        } catch {
          /* non-fatal cache write */
        }
      }

      historyRef.current = [...historyRef.current.slice(-49), s.cuts];
      applyAIBlueprint(
        result.blueprint,
        result.transcript.segments,
        result.transcript.words,
        result.provider,
        s.settings.crossfadeMs ?? 8
      );

      // Analyze-First: run speech-shielded surgical silence pass AFTER transcript & archetype arrive
      const arch = result.blueprint.detectedArchetype;
      const isPodcast = arch === "podcast_interview";
      const nicheId: PresetVibeId = isPodcast ? "podcast_natural" : "talking_head_crisp";
      const nichePreset = getPresetVibe(nicheId);
      const padMs = Math.round((isPodcast ? PODCAST_BEAT_PAD_SEC : TALKING_HEAD_BREATH_PAD_SEC) * 1000);
      const minCutSec = Math.max(
        0.24,
        (isPodcast ? PODCAST_SILENCE_MIN_SEC : TALKING_HEAD_SILENCE_MIN_SEC) - (padMs / 1000) * 2
      );
      void analyze({
        words: sanitizeTranscriptWords(result.transcript.words),
        settingsOverride: {
          ...s.settings,
          ...nichePreset.patch,
          minSilenceMs: Math.round(minCutSec * 1000),
          paddingMs: padMs,
          crossfadeMs: 35,
        },
        padMs,
        minCutSec,
      });
      if (!result.byok && !isLifetime) {
        void refreshPlan();
      }

      const rCount = result.blueprint.removed_retakes.length;
      const fCount = result.blueprint.removed_fillers.length;
      showToast(
        `AI Magic Cut done — ${rCount} retakes, ${fCount} fillers, ${result.blueprint.captions.length} captions`
      );
      trackEvent("generated_preview", { mode: "ai_magic_cut", retakes: rCount, fillers: fCount });
    } catch (e) {
      patch({ aiAnalyzing: { active: false, pct: 0, stage: "" } });
      if (e instanceof AudioExtractError) {
        showToast(e.message);
        return;
      }
      if (e instanceof AIAnalyzeError) {
        showToast(e.message);
        if (e.code === "insufficient_credits") {
          openUpgrade("You've used your free AI Magic Cut credits. Upgrade to Pro for 100/month.");
        }
        if (
          e.code === "ai_unavailable" ||
          e.code === "insufficient_credits" ||
          e.code === "network_error" ||
          e.code === "not_configured"
        ) {
          // Graceful fallback to local silence-only mode
          if (!s.analysis) void analyze();
        }
        return;
      }
      showToast(`AI Magic Cut failed: ${(e as Error).message}`);
      if (!s.analysis) void analyze();
    }
  }, [
    s.file,
    s.projectId,
    s.settings.crossfadeMs,
    s.cuts,
    s.analysis,
    user,
    plan,
    isLifetime,
    getAccessToken,
    applyAIBlueprint,
    analyze,
    refreshPlan,
    openUpgrade,
    patch,
    showToast,
  ]);

  /* Apply one of the 3 pacing presets (Chill / Balanced / Aggressive) with 40–60ms pad + 5–10ms crossfade. */
  const applyPreset = useCallback(
    (presetId: PacingPresetId) => {
      hasUserEditRef.current = true;
      const preset = PACING_PRESETS[presetId];
      setS((prev) => {
        const nextSettings: Settings = {
          ...prev.settings,
          pacingPreset: preset.id,
          sensitivity: preset.sensitivity,
          minSilenceMs: preset.minSilenceMs,
          paddingMs: preset.paddingMs,
          crossfadeMs: preset.crossfadeMs,
        };
        if (!prev.analysis || !prev.duration) {
          return { ...prev, settings: nextSettings };
        }
        const silence = detectSilence(prev.analysis.rms, prev.analysis.windowMs, prev.duration, nextSettings, {
          words: prev.transcriptWords.length ? prev.transcriptWords : undefined,
          padMs: nextSettings.paddingMs,
          minCutSec: Math.max(0.4, nextSettings.minSilenceMs / 1000),
        });
        const bRoll = detectSilentBRoll(prev.analysis.rms, prev.analysis.windowMs, prev.duration, silence, nextSettings);
        return {
          ...prev,
          settings: nextSettings,
          analysis: { ...prev.analysis, bRoll },
          cuts: bRoll.isSilentBRoll
            ? prev.cuts.filter((c) => c.kind !== "silence")
            : mergeSilenceIntoCuts(prev.cuts, silence),
        };
      });
      showToast(
        `${preset.label} preset — ${preset.paddingMs}ms pad · ${preset.crossfadeMs}ms crossfade`
      );
    },
    [showToast]
  );

  /* Apply one of the 4 one-click Preset Vibes — 100% local, 0 API calls! */
  const applyPresetVibe = useCallback(
    (vibeId: PresetVibeId) => {
      hasUserEditRef.current = true;
      const vibe = getPresetVibe(vibeId);
      setS((prev) => {
        const nextSettings: Settings = {
          ...prev.settings,
          ...vibe.patch,
        };
        if (!prev.analysis || !prev.duration) {
          return { ...prev, settings: nextSettings };
        }
        const silence = detectSilence(prev.analysis.rms, prev.analysis.windowMs, prev.duration, nextSettings, {
          words: prev.transcriptWords.length ? prev.transcriptWords : undefined,
          padMs: nextSettings.paddingMs,
          minCutSec: Math.max(0.4, nextSettings.minSilenceMs / 1000),
        });
        const bRoll = detectSilentBRoll(prev.analysis.rms, prev.analysis.windowMs, prev.duration, silence, nextSettings);
        return {
          ...prev,
          settings: nextSettings,
          analysis: { ...prev.analysis, bRoll },
          cuts: bRoll.isSilentBRoll
            ? prev.cuts.filter((c) => c.kind !== "silence")
            : mergeSilenceIntoCuts(prev.cuts, silence),
        };
      });
      showToast(`${vibe.label} applied (0 API calls)`);
    },
    [showToast]
  );

  const updateBrandKit = useCallback(
    (patchBrand: { brandAccent?: string; brandFontWeight?: Settings["brandFontWeight"]; hideWatermark?: boolean }) => {
      setS((prev) => {
        const nextSettings: Settings = {
          ...prev.settings,
          ...patchBrand,
        };
        saveBrandKit({
          brandAccent: nextSettings.brandAccent,
          brandFontWeight: nextSettings.brandFontWeight,
          hideWatermark: nextSettings.hideWatermark,
        });
        return { ...prev, settings: nextSettings };
      });
    },
    []
  );

  const uploadCustomMusic = useCallback(
    async (f: File) => {
      try {
        const decoded = await decodeAudio(f);
        customMusicBufRef.current = decoded;
        setS((prev) => ({
          ...prev,
          customMusicName: f.name,
          settings: { ...prev.settings, musicTrackId: "custom" },
        }));
        showToast(`Loaded custom music: ${f.name}`);
      } catch {
        showToast("Could not decode that audio track. Try MP3, WAV, or M4A.");
      }
    },
    [showToast]
  );

  const getCustomMusicBuffer = useCallback(() => customMusicBufRef.current, []);

  const clearCustomMusic = useCallback(() => {
    customMusicBufRef.current = null;
    setS((prev) => ({
      ...prev,
      customMusicName: null,
      settings: {
        ...prev.settings,
        musicTrackId: prev.settings.musicTrackId === "custom" ? "none" : prev.settings.musicTrackId,
      },
    }));
  }, []);

  /* Text-Based Editing: cut a word/phrase or restore any cut covering it (integrated with Undo). */
  const cutWordRange = useCallback(
    (start: number, end: number, label: string) => {
      const safeStart = Math.max(0, start);
      const safeEnd = Math.max(safeStart + 0.08, end);
      mutateCuts((cur) => [
        ...cur,
        {
          id: uid(),
          start: safeStart,
          end: safeEnd,
          kind: "manual",
          label: `Word: "${label.slice(0, 28)}"`,
          crossfadeMs: clampCrossfadeMs(s.settings.crossfadeMs),
        },
      ]);
      showToast(`Cut "${label.slice(0, 24)}"`);
    },
    [mutateCuts, s.settings.crossfadeMs, showToast]
  );

  const restoreWordRange = useCallback(
    (start: number, end: number) => {
      const pad = 0.02;
      mutateCuts((cur) =>
        cur.filter((c) => c.disabled || !(c.start < end + pad && c.end > start - pad))
      );
      showToast("Restored to timeline");
    },
    [mutateCuts, showToast]
  );

  const applyBRollCuts = useCallback(() => {
    const suggested = s.analysis?.bRoll?.suggestedCuts;
    if (!suggested || !suggested.length) {
      showToast("Clip is too short for beat pacing cuts");
      return;
    }
    mutateCuts((cur) => [...cur.filter((c) => c.kind !== "broll" && c.kind !== "silence"), ...suggested]);
    showToast(`Applied ${suggested.length} B-Roll energy-pacing cuts`);
  }, [s.analysis, mutateCuts, showToast]);

  /* live recompute when sliders move */
  const recomputeSilence = useCallback(() => {
    if (!s.analysis || !s.duration) return;
    setS((prev) => {
      const silence = detectSilence(prev.analysis!.rms, prev.analysis!.windowMs, prev.duration, prev.settings, {
        words: prev.transcriptWords.length ? prev.transcriptWords : undefined,
        padMs: prev.settings.paddingMs,
        minCutSec: Math.max(0.4, prev.settings.minSilenceMs / 1000),
      });
      const bRoll = detectSilentBRoll(prev.analysis!.rms, prev.analysis!.windowMs, prev.duration, silence, prev.settings);
      return {
        ...prev,
        analysis: { ...prev.analysis!, bRoll },
        cuts: bRoll.isSilentBRoll
          ? prev.cuts.filter((c) => c.kind !== "silence")
          : mergeSilenceIntoCuts(prev.cuts, silence),
      };
    });
  }, [s.analysis, s.duration]);

  /* ---------- transcript ---------- */

  const transcribe = useCallback(
    async (model: WhisperModel, lang: string) => {
      if (!s.file) return;
      patch({ transcribing: { active: true, pct: 0, stage: "Preparing audio…" } });
      try {
        const buffer = await decodeAudio(s.file);
        const audio16k = toWhisperAudio(buffer, (pct) =>
          setS((prev) => ({ ...prev, transcribing: { active: true, pct: 5 + Math.round(pct * 0.1), stage: "Resampling…" } }))
        );
        const segs = await whisperTranscribe(audio16k, model, lang, (pct: number, stage: string) =>
          setS((prev) => ({ ...prev, transcribing: { active: true, pct: 15 + Math.round(pct * 0.85), stage } }))
        );
        const { transcript, cuts } = flagTranscript(segs, s.settings);
        setS((prev) => ({
          ...prev,
          transcribing: { active: false, pct: 100, stage: "" },
          transcript,
          captions: prev.captions.length ? prev.captions : cuesFromTranscript(transcript),
          cuts: cuts.length ? mergeByLabel(prev.cuts, cuts) : prev.cuts,
        }));
        showToast(`Transcribed ${segs.length} segments`);
      } catch (e) {
        patch({ transcribing: { active: false, pct: 0, stage: "" } });
        showToast(`Transcription failed: ${(e as Error).message}`);
      }
    },
    [s.file, s.settings, patch, showToast]
  );

  const detectFillersRetakes = useCallback(() => {
    if (!s.transcript.length) return;
    const { transcript, cuts } = flagTranscript(s.transcript, s.settings);
    mutateCuts((cur) => mergeByLabel(cur, cuts));
    patch({ transcript });
    showToast(cuts.length ? `Flagged ${cuts.length} filler/retake regions` : "Nothing more flagged — clean take!");
  }, [s.transcript, s.settings, mutateCuts, patch, showToast]);

  /* ---------- captions ---------- */

  const rebuildCaptions = useCallback(() => {
    hasUserEditRef.current = true;
    patch({ captions: cuesFromTranscript(s.transcript), captionsOn: true });
    showToast(s.transcript.length ? "Captions rebuilt from transcript" : "No transcript yet");
  }, [s.transcript, patch, showToast]);

  const setCueText = useCallback((id: string, text: string) => {
    hasUserEditRef.current = true;
    setS((prev) => ({ ...prev, captions: prev.captions.map((c) => (c.id === id ? { ...c, text } : c)) }));
  }, []);
  const setCueTime = useCallback((id: string, start: number, end: number) => {
    hasUserEditRef.current = true;
    setS((prev) => ({ ...prev, captions: prev.captions.map((c) => (c.id === id ? { ...c, start, end: Math.max(end, start + 0.2) } : c)) }));
  }, []);
  const removeCue = useCallback((id: string) => {
    hasUserEditRef.current = true;
    setS((prev) => ({ ...prev, captions: prev.captions.filter((c) => c.id !== id) }));
  }, []);
  const addCue = useCallback((at: number) => {
    hasUserEditRef.current = true;
    setS((prev) => ({ ...prev, captions: [...prev.captions, { id: uid(), start: at, end: at + 1.4, text: "New caption" }].sort((a, b) => a.start - b.start) }));
  }, []);
  const importSrt = useCallback(async (f: File) => {
    const cues = parseSrt(await f.text());
    if (!cues.length) return showToast("No cues found in that SRT");
    hasUserEditRef.current = true;
    patch({ captions: cues, captionsOn: true });
    showToast(`Imported ${cues.length} caption cues`);
  }, [patch, showToast]);

  const downloadSrt = useCallback(() => {
    const merged = mergedForExport(s.cuts);
    const str = buildSrt(s.captions, merged);
    downloadBlob(new Blob([str], { type: "text/plain" }), `${s.name}.srt`);
  }, [s.captions, s.cuts, s.name]);
  const downloadVtt = useCallback(() => {
    const merged = mergedForExport(s.cuts);
    const str = buildVtt(s.captions, merged);
    downloadBlob(new Blob([str], { type: "text/vtt" }), `${s.name}.vtt`);
  }, [s.captions, s.cuts, s.name]);

  /* ---------- export (WebCodecs primary -> ffmpeg.wasm fallback) ---------- */

  const exportNow = useCallback(async (forceEngine?: "ffmpeg") => {
    if (!s.file) return;
    const keeps = keepSegments(s.cuts, s.duration);
    if (!keeps.length) return showToast("Nothing to export — your cuts remove the whole video");

    const outDuration = keeps.reduce((a, k) => a + (k.end - k.start), 0);
    const guard = checkExportDurationGuard(outDuration, s.deviceProfile);
    if (!guard.allowed) {
      showToast(guard.warning ?? "Export exceeds device duration limit");
      return;
    }

    // Revoke previous export blob URL immediately to free memory
    if (exportUrlRef.current) {
      URL.revokeObjectURL(exportUrlRef.current);
      exportUrlRef.current = null;
    }

    const abort = new AbortController();
    exportAbortRef.current = abort;

    const useWebCodecs = forceEngine !== "ffmpeg" && !s.settings.fastMode && s.webcodecsSupported === true;
    const engine: "webcodecs" | "ffmpeg" = useWebCodecs ? "webcodecs" : "ffmpeg";
    trackEvent("clicked_export", { engine, ratio: s.settings.ratio });
    patch({
      exporting: { active: true, pct: 0, stage: useWebCodecs ? "Starting WebCodecs…" : "Loading ffmpeg…", logs: [], engine },
      exportResult: null,
      exportFallbackError: null,
    });

    try {
      let outBlob: Blob;
      let usedOpfs = false;
      let encoderLabel: string | undefined;
      let finalEngine: "webcodecs" | "ffmpeg" = engine;

      if (useWebCodecs) {
        try {
          const { exportWithWebCodecs } = await import("@/lib/webcodecsExport");
          const showWatermark = !(s.isPro && s.settings.hideWatermark);
          const res = await exportWithWebCodecs(
            s.file,
            {
              keeps,
              settings: s.settings,
              cues: s.captionsOn ? s.captions : [],
              aiZoomPoints: s.zoomPoints,
              aiHookText: s.aiBlueprint?.hook_text,
              brollClips: s.brollEnabled ? s.brollClips : [],
              motionGraphics: s.motionGraphics,
              motionAccentColor: s.motionAccentColor,
              videoEffects: s.videoEffects,
              effectsEnabled: s.effectsEnabled,
              captionTemplateId: s.captionTemplateId,
              captionAnimationStyle: s.settings.captionAnimationStyle ?? "spring_pop",
              emphasisWords: s.emphasisWords,
              cameraSegments: s.cameraSegments,
              faceProfile: s.faceProfile,
              virtualCamEnabled: s.virtualCamEnabled,
              customMusicBuffer: customMusicBufRef.current,
              showWatermark,
              fps: s.deviceProfile.maxExportFps,
              maxEdge: s.deviceProfile.maxExportEdge,
              signal: abort.signal,
            },
            (pct, stage) =>
              setS((prev) => ({
                ...prev,
                exporting: { ...prev.exporting, active: true, pct: Math.max(prev.exporting.pct, pct), stage, engine: "webcodecs" },
              }))
          );
          outBlob = res.blob;
          usedOpfs = res.usedOpfs;
          encoderLabel = res.encoderLabel;
          finalEngine = "webcodecs";
        } catch (err) {
          if ((err as Error).name === "AbortError") throw err;
          // Offer 1-click fallback notice to fixed ffmpeg.wasm on mid-export WebCodecs encoder failure
          const msg = (err as Error).message || "WebCodecs encoder failed mid-export";
          patch({
            exporting: { active: false, pct: 0, stage: "", logs: [msg] },
            exportFallbackError: msg,
          });
          showToast("WebCodecs export stopped — use 1-click FFmpeg.wasm fallback");
          return;
        }
      } else {
        const { exportVideo } = await import("@/lib/ffmpeg");
        const res = await exportVideo(
          s.file,
          {
            keeps,
            cutsRemoved: mergedForExport(s.cuts),
            ratio: s.settings.ratio,
            crf: s.settings.crf,
            fastMode: s.settings.fastMode,
            cues: s.captionsOn ? s.captions : [],
            burnCaptions: s.settings.burnCaptions,
            captionPos: s.settings.captionPos,
            captionSizePct: s.settings.captionSize,
          },
          (pct, stage, log) =>
            setS((prev) => ({
              ...prev,
              exporting: {
                active: true,
                pct: Math.max(prev.exporting.pct, pct),
                stage,
                engine: "ffmpeg",
                logs: log ? [...prev.exporting.logs.slice(-200), log] : prev.exporting.logs,
              },
            }))
        );
        outBlob = res.blob;
      }

      const url = URL.createObjectURL(outBlob);
      exportUrlRef.current = url;
      setS((prev) => ({
        ...prev,
        exporting: { active: false, pct: 100, stage: "", logs: prev.exporting.logs, engine: finalEngine },
        exportResult: { url, name: `${s.name}_cut.mp4`, size: outBlob.size, engine: finalEngine, usedOpfs, encoderLabel },
        exportFallbackError: null,
      }));
      showToast(`Export finished (${finalEngine === "webcodecs" ? "WebCodecs MP4" : "ffmpeg.wasm"})`);
    } catch (e) {
      patch({ exporting: { active: false, pct: 0, stage: "", logs: [] } });
      if ((e as Error).name === "AbortError") {
        showToast("Export cancelled");
      } else {
        showToast(`Export failed: ${(e as Error).message}`);
      }
    } finally {
      exportAbortRef.current = null;
    }
  }, [s.file, s.cuts, s.duration, s.captions, s.captionsOn, s.settings, s.name, s.webcodecsSupported, s.isPro, s.aiBlueprint, s.brollClips, s.brollEnabled, s.zoomPoints, s.motionGraphics, s.motionAccentColor, s.captionTemplateId, s.emphasisWords, s.cameraSegments, s.virtualCamEnabled, s.deviceProfile, patch, showToast]);

  const cancelExport = useCallback(() => {
    exportAbortRef.current?.abort();
    import("@/lib/ffmpeg").then(({ terminateFFmpeg }) => {
      terminateFFmpeg();
      patch({ exporting: { active: false, pct: 0, stage: "", logs: [] } });
      showToast("Export cancelled");
    });
  }, [patch, showToast]);

  /* ---------- projects ---------- */

  const refreshProjects = useCallback(async () => {
    try {
      patch({ projects: await listProjects() });
    } catch {
      /* idb unavailable */
    }
  }, [patch]);

  useEffect(() => {
    void refreshProjects();
  }, [refreshProjects]);

  const saveNow = useCallback(async (forceVideo = false, isManual = false) => {
    if (!s.projectId) return;
    const fileName = s.file?.name ?? "";
    // Never persist the sample video to Recent Projects
    if (isSampleFileName(fileName) || isSampleFileName(s.name)) {
      if (isManual) showToast("Sample video isn't saved to Recent Projects");
      return;
    }
    // Never auto-save an untouched dropped clip
    if (!isManual && !hasUserEditRef.current) return;

    const fingerprint = s.file ? getFileFingerprint(s.file) : undefined;
    const meta: ProjectMeta = {
      id: s.projectId,
      name: s.name,
      fileName,
      fileSize: s.file?.size ?? 0,
      fileFingerprint: fingerprint,
      duration: s.duration,
      createdAt: createdAtRef.current, // Preserve original createdAt on updates
      updatedAt: Date.now(),
      cuts: s.cuts,
      transcript: s.transcript,
      captions: s.captions,
      settings: s.settings,
      hasVideo: !!s.file && s.file.size < 220 * 1024 * 1024,
      analyzeDone: !!s.analysis,
      transcribeDone: s.transcript.length > 0,
      aiDone: !!s.aiBlueprint,
      aiBlueprint: s.aiBlueprint,
      silenceCutsEnabled: s.silenceCutsEnabled,
      retakeCutsEnabled: s.retakeCutsEnabled,
      brollClips: s.brollClips.filter((b) => b.source !== "local"),
      motionGraphics: s.motionGraphics,
      motionAccentColor: s.motionAccentColor || undefined,
      videoEffects: s.videoEffects,
      effectsEnabled: s.effectsEnabled,
      emphasisWords: s.emphasisWords,
      cameraSegments: s.cameraSegments,
      faceProfile: s.faceProfile,
      virtualCamEnabled: s.virtualCamEnabled,
      cameraTransition: s.cameraTransition,
    };
    try {
      await saveProject(meta);
      // Save video blob ONCE per project+file — NEVER rewrite 200MB blob on every 1.2s autosave!
      if (s.file && fingerprint) {
        const videoKey = `${s.projectId}::${fingerprint}`;
        if (forceVideo || savedVideoKeyRef.current !== videoKey) {
          await saveVideo(s.projectId, s.file);
          savedVideoKeyRef.current = videoKey;
        }
      }
      await refreshProjects();
      setS((prev) => ({ ...prev, autosaveStatus: "saved" }));
      if (isManual) showToast("Project saved locally");
    } catch {
      setS((prev) => ({ ...prev, autosaveStatus: "unsaved" }));
      showToast("Could not save project locally");
    }
  }, [s.projectId, s.name, s.file, s.duration, s.cuts, s.transcript, s.captions, s.settings, s.analysis, s.aiBlueprint, s.brollClips, s.motionGraphics, s.motionAccentColor, s.emphasisWords, s.cameraSegments, s.faceProfile, s.virtualCamEnabled, s.cameraTransition, refreshProjects, showToast]);

  // debounced autosave (ONLY after user actually edits a real non-sample project)
  useEffect(() => {
    if (!s.file || !s.projectId) return;
    if (isSampleFileName(s.file.name) || isSampleFileName(s.name)) return;
    if (!hasUserEditRef.current) return;
    setS((prev) => (prev.autosaveStatus === "unsaved" ? prev : { ...prev, autosaveStatus: "unsaved" }));
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      setS((prev) => ({ ...prev, autosaveStatus: "saving" }));
      void saveNow(false, false);
    }, 1200);
    return () => {
      if (saveTimer) clearTimeout(saveTimer);
    };
  }, [s.cuts, s.transcript, s.captions, s.brollClips, s.motionGraphics, s.motionAccentColor, s.emphasisWords, s.cameraSegments, s.virtualCamEnabled, s.cameraTransition, s.settings, s.name, s.aiBlueprint, s.file, s.projectId, saveNow]);

  const openProject = useCallback(
    async (id: string) => {
      const projects = await listProjects();
      const p = projects.find((x) => x.id === id);
      if (!p) return;
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      if (exportUrlRef.current) {
        URL.revokeObjectURL(exportUrlRef.current);
        exportUrlRef.current = null;
      }
      urlRef.current = null;
      let url: string | null = null;
      let file: File | null = null;
      const blob = await getVideo(id);
      if (blob) {
        url = URL.createObjectURL(blob);
        urlRef.current = url;
        file = new File([blob], p.fileName || `${p.name}.mp4`, { type: blob.type || "video/mp4" });
      }
      createdAtRef.current = p.createdAt || Date.now();
      savedVideoKeyRef.current = file ? `${p.id}::${getFileFingerprint(file)}` : null;
      hasUserEditRef.current = true;

      // Restore cached AI blueprint if present (0 repeat API calls)
      let aiBlueprint: AIBlueprint | null = p.aiBlueprint ?? null;
      let aiWords: AIWordTimestamp[] = [];
      let aiProvider: string | null = null;
      if (p.fileFingerprint || file) {
        try {
          const cached = await getAICache(p.id, p.fileFingerprint ?? getFileFingerprint(file!));
          if (cached) {
            aiBlueprint = aiBlueprint ?? cached.blueprint;
            aiWords = cached.words;
            aiProvider = `${cached.provider} (cached)`;
          }
        } catch {
          /* ignore */
        }
      }

      rmsRef.current = null;
      setS((prev) => ({
        ...prev,
        studioStage: "studio",
        projectId: p.id,
        name: p.name,
        file,
        videoUrl: url,
        duration: p.duration,
        cuts: p.cuts,
        silenceCutsEnabled: p.silenceCutsEnabled ?? true,
        retakeCutsEnabled: p.retakeCutsEnabled ?? true,
        transcript: p.transcript,
        transcriptWords: aiWords,
        captions: p.captions,
        captionsOn: p.captions.length > 0,
        zoomPoints: aiBlueprint?.zoom_points ?? [],
        selectedZoomIdx: null,
        selectedCueId: null,
        brollClips: (p.brollClips ?? []).filter((b) => b.source !== "local" || b.url.startsWith("https://")),
        selectedBrollId: null,
        captionTemplateId: p.settings?.captionTemplateId ?? aiBlueprint?.recommendedCaptionStyle ?? "raj_editorial",
        aiRecommendedCaptionStyle: aiBlueprint?.recommendedCaptionStyle ?? null,
        motionThemeId: p.settings?.motionThemeId ?? aiBlueprint?.recommendedMotionTheme ?? "editorial_cream",
        motionAccentColor: p.motionAccentColor ?? "",
        aiRecommendedMotionTheme: aiBlueprint?.recommendedMotionTheme ?? null,
        emphasisWords: p.emphasisWords ?? aiBlueprint?.emphasisWords ?? [],
        motionGraphics: p.motionGraphics ?? aiBlueprint?.motionGraphics ?? [],
        selectedMotionId: null,
        videoEffects: p.videoEffects ?? aiBlueprint?.videoEffects ?? [],
        effectsEnabled: p.effectsEnabled ?? true,
        detectedArchetype: aiBlueprint?.detectedArchetype ?? null,
        detectedFormat: aiBlueprint?.detectedFormat ?? null,
        cameraSegments: p.cameraSegments ?? [],
        faceProfile: p.faceProfile ?? null,
        virtualCamEnabled: p.virtualCamEnabled ?? true,
        cameraTransition: p.cameraTransition ?? "cut",
        selectedCameraId: null,
        cameraScanning: false,
        settings: {
          ...DEFAULT_SETTINGS,
          ...p.settings,
          captionPos: normalizeCaptionPos(p.settings?.captionPos),
        },
        analysis: null,
        aiBlueprint,
        aiProvider,
        autosaveStatus: "saved",
        exportResult: null,
        exportFallbackError: null,
        relinkMode: !file,
      }));
      showToast(file ? `Opened "${p.name}"` : `Opened "${p.name}" — relink the video file below to preview & export (cuts kept)`);
    },
    [showToast]
  );

  const removeProject = useCallback(
    async (id: string) => {
      await deleteProject(id);
      await refreshProjects();
      showToast("Project deleted");
    },
    [refreshProjects, showToast]
  );

  const exportProjectJson = useCallback(() => {
    const data = {
      name: s.name,
      duration: s.duration,
      cuts: s.cuts,
      transcript: s.transcript,
      captions: s.captions,
      settings: s.settings,
      exportedAt: new Date().toISOString(),
      app: "ZeroCut v0.1",
    };
    downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), `${s.name}.zerocut.json`);
  }, [s.name, s.duration, s.cuts, s.transcript, s.captions, s.settings]);

  const importProjectJson = useCallback(
    async (f: File) => {
      try {
        const d = JSON.parse(await f.text()) as Partial<ProjectMeta>;
        patch({
          studioStage: "studio",
          name: d.name ?? "Imported project",
          duration: d.duration ?? 0,
          cuts: d.cuts ?? [],
          transcript: d.transcript ?? [],
          captions: d.captions ?? [],
          settings: {
            ...DEFAULT_SETTINGS,
            ...(d.settings ?? {}),
            captionPos: normalizeCaptionPos(d.settings?.captionPos),
          },
          projectId: uid(),
          file: null,
          videoUrl: null,
          analysis: null,
        });
        showToast("Project data imported — open the video file to preview");
      } catch {
        showToast("Invalid project JSON");
      }
    },
    [patch, showToast]
  );

  /* ---------- batch ---------- */

  const batchAdd = useCallback(
    (files: File[]) => {
      const store =
        (window as unknown as { __batchFiles?: Map<string, File> }).__batchFiles ?? new Map<string, File>();
      (window as unknown as { __batchFiles?: Map<string, File> }).__batchFiles = store;
      const vids = files.filter((f) => f.type.startsWith("video/") || /\.(mp4|mov|webm|mkv|m4v)$/i.test(f.name));
      if (!vids.length) return showToast("No video files in that selection");
      const items = vids.map((f) => {
        const id = uid();
        store.set(id, f);
        return { id, name: f.name, status: "Queued", pct: 0 };
      });
      setS((prev) => ({ ...prev, batch: [...prev.batch, ...items] }));
      showToast(`${vids.length} video(s) queued`);
    },
    [showToast]
  );

  const batchAnalyzeAll = useCallback(async () => {
    const store = (window as unknown as { __batchFiles?: Map<string, File> }).__batchFiles;
    if (!store) return;
    batchCancelRef.current = false;
    if ("Notification" in window && Notification.permission === "default") {
      void Notification.requestPermission();
    }
    for (const item of s.batch) {
      if (batchCancelRef.current) break;
      const f = store.get(item.id);
      if (!f) continue;
      setS((prev) => ({ ...prev, batch: prev.batch.map((b) => (b.id === item.id ? { ...b, status: "Analyzing…", pct: 0 } : b)) }));
      try {
        const res = await analyzeAudio(f, s.settings, (pct) =>
          setS((prev) => ({ ...prev, batch: prev.batch.map((b) => (b.id === item.id ? { ...b, pct } : b)) }))
        );
        const pid = uid();
        await saveProject({
          id: pid,
          name: f.name.replace(/\.[^.]+$/, ""),
          fileName: f.name,
          fileSize: f.size,
          duration: res.duration,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          cuts: res.cuts,
          transcript: [],
          captions: [],
          settings: { ...s.settings },
          hasVideo: f.size < 220 * 1024 * 1024,
          analyzeDone: true,
          transcribeDone: false,
        });
        if (f.size < 220 * 1024 * 1024) await saveVideo(pid, f);
        setS((prev) => ({ ...prev, batch: prev.batch.map((b) => (b.id === item.id ? { ...b, status: `Done — ${fmtTime(res.deadTime)} dead air found`, pct: 100 } : b)) }));
        if ("Notification" in window && Notification.permission === "granted") {
          new Notification("ZeroCut", { body: `${f.name}: ${fmtTime(res.deadTime)} of dead air found. Open it from your Library.` });
        }
        await refreshProjects();
      } catch (e) {
        setS((prev) => ({ ...prev, batch: prev.batch.map((b) => (b.id === item.id ? { ...b, status: `Failed: ${(e as Error).message}` } : b)) }));
      }
    }
  }, [s.batch, s.settings, refreshProjects]);

  /* ---------- misc ---------- */

  const undo = useCallback(() => {
    const hist = historyRef.current;
    if (!hist.length) return;
    const last = hist[hist.length - 1];
    historyRef.current = hist.slice(0, -1);
    setS((prev) => ({ ...prev, cuts: last, canUndo: historyRef.current.length > 0 }));
  }, []);

  const seek = useCallback((t: number) => {
    const v = videoRef.current;
    if (v) v.currentTime = Math.max(0, Math.min(t, (v.duration || 0) - 0.01));
    setS((prev) => ({ ...prev, currentTime: v?.currentTime ?? t }));
  }, []);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused || v.ended) {
      if (v.ended || (isFinite(v.duration) && v.duration > 0 && v.currentTime >= v.duration - 0.05)) {
        v.currentTime = 0;
      }
      const p = v.play();
      if (p && typeof p.catch === "function") {
        p.catch((err) => {
          setS((prev) => ({ ...prev, playing: false }));
          const msg = err instanceof Error ? err.message : "Playback blocked";
          if (!/abort/i.test(msg)) showToast(`Could not play video: ${msg}`);
        });
      }
    } else {
      v.pause();
    }
  }, [showToast]);

  const setCurrentTime = useCallback((t: number) => setS((prev) => ({ ...prev, currentTime: t })), []);
  const setPlaying = useCallback((p: boolean) => setS((prev) => ({ ...prev, playing: p })), []);
  const togglePreviewCuts = useCallback(() => setS((prev) => ({ ...prev, previewCuts: !prev.previewCuts })), []);
  const setCaptionsOn = useCallback((v: boolean) => setS((prev) => ({ ...prev, captionsOn: v })), []);

  const keptTimeAt = useCallback(
    (t: number) => {
      const keeps = keepSegments(s.cuts, s.duration);
      let acc = 0;
      for (const k of keeps) {
        if (k.end <= t) acc += k.end - k.start;
        else if (k.start < t) acc += t - k.start;
        else break;
      }
      return acc;
    },
    [s.cuts, s.duration]
  );

  const setActiveStep = useCallback((step: StudioStep) => {
    setS((prev) => ({ ...prev, activeStep: step }));
  }, []);
  const setTimelineTool = useCallback((tool: TimelineTool) => {
    setS((prev) => ({ ...prev, timelineTool: tool }));
  }, []);
  const setTimelineZoom = useCallback((z: number) => {
    const clamped = Math.max(1, Math.min(6, Number(z.toFixed(1))));
    setS((prev) => ({ ...prev, timelineZoom: clamped }));
  }, []);
  const setSelectedCueId = useCallback((id: string | null) => {
    setS((prev) => ({ ...prev, selectedCueId: id }));
  }, []);
  const setSelectedZoomIdx = useCallback((idx: number | null) => {
    setS((prev) => ({ ...prev, selectedZoomIdx: idx }));
  }, []);

  const addZoomAt = useCallback(
    (time: number) => {
      hasUserEditRef.current = true;
      const t = Math.max(0, Math.min(s.duration || time, time));
      const nextZoom: AIZoomPoint = {
        time: t,
        scale: s.settings.autoZoomIntensity || 1.12,
        duration: 2.0,
        reason: "Manual zoom",
      };
      setS((prev) => {
        const list = [...prev.zoomPoints, nextZoom].sort((a, b) => a.time - b.time);
        return {
          ...prev,
          zoomPoints: list,
          selectedZoomIdx: list.indexOf(nextZoom),
          settings: { ...prev.settings, autoZoomEnabled: true },
        };
      });
      showToast(`Zoom keyframe added at ${fmtTime(t, true)}`);
    },
    [s.duration, s.settings.autoZoomIntensity, showToast]
  );

  const updateZoomTime = useCallback((idx: number, newTime: number) => {
    hasUserEditRef.current = true;
    setS((prev) => {
      if (idx < 0 || idx >= prev.zoomPoints.length) return prev;
      const maxT = Math.max(0, (prev.duration || 60) - 0.5);
      const clamped = Math.max(0, Math.min(maxT, newTime));
      const list = prev.zoomPoints.map((z, i) => (i === idx ? { ...z, time: clamped } : z));
      return { ...prev, zoomPoints: list };
    });
  }, []);

  const removeZoom = useCallback(
    (idx: number) => {
      hasUserEditRef.current = true;
      setS((prev) => ({
        ...prev,
        zoomPoints: prev.zoomPoints.filter((_, i) => i !== idx),
        selectedZoomIdx: null,
      }));
      showToast("Zoom keyframe removed");
    },
    [showToast]
  );

  const setSelectedBrollId = useCallback((id: string | null) => {
    setS((prev) => ({ ...prev, selectedBrollId: id }));
  }, []);

  const setBrollEnabled = useCallback((v: boolean) => {
    hasUserEditRef.current = true;
    setS((prev) => ({ ...prev, brollEnabled: v }));
  }, []);

  const setDefaultBrollMode = useCallback((mode: BrollDisplayMode) => {
    hasUserEditRef.current = true;
    setS((prev) => ({ ...prev, defaultBrollMode: mode }));
  }, []);

  const setBrollMediaStatus = useCallback((id: string, status: "loading" | "ready" | "error") => {
    setS((prev) =>
      prev.brollMediaStatus[id] === status
        ? prev
        : { ...prev, brollMediaStatus: { ...prev.brollMediaStatus, [id]: status } }
    );
  }, []);

  const addBrollClip = useCallback((clip: BrollClip) => {
    hasUserEditRef.current = true;
    setS((prev) => ({
      ...prev,
      brollClips: [...prev.brollClips, clip].sort((a, b) => a.start - b.start),
      selectedBrollId: clip.id,
    }));
    showToast(`Added B-roll "${clip.query || "clip"}"`);
  }, [showToast]);

  const updateBrollClip = useCallback((id: string, patchClip: Partial<BrollClip>) => {
    hasUserEditRef.current = true;
    setS((prev) => ({
      ...prev,
      brollClips: prev.brollClips
        .map((b) => (b.id === id ? { ...b, ...patchClip } : b))
        .sort((a, b) => a.start - b.start),
    }));
  }, []);

  const removeBrollClip = useCallback((id: string) => {
    hasUserEditRef.current = true;
    setS((prev) => ({
      ...prev,
      brollClips: prev.brollClips.filter((b) => b.id !== id),
      selectedBrollId: prev.selectedBrollId === id ? null : prev.selectedBrollId,
    }));
    showToast("B-roll clip removed");
  }, [showToast]);

  const addLocalBrollFile = useCallback((file: File, atTime: number) => {
    const isImg = file.type.startsWith("image/") || /\.(jpe?g|png|webp)$/i.test(file.name);
    const url = URL.createObjectURL(file);
    localBrollUrlsRef.current.push(url);
    const start = Math.max(0, atTime);
    const maxEnd = s.duration > start + 0.5 ? Math.min(s.duration, start + 3.5) : start + 3.5;
    addBrollClip({
      id: uid(),
      start: Math.round(start * 100) / 100,
      end: Math.round(Math.max(start + 0.5, maxEnd) * 100) / 100,
      source: "local",
      mediaType: isImg ? "image" : "video",
      url,
      thumbnail: isImg ? url : undefined,
      query: file.name.replace(/\.[^.]+$/, "").slice(0, 32),
      layout: "full",
    });
  }, [s.duration, addBrollClip]);

  const setCaptionTemplateId = useCallback((id: CaptionTemplateId) => {
    hasUserEditRef.current = true;
    setS((prev) => ({
      ...prev,
      captionTemplateId: id,
      settings: { ...prev.settings, captionTemplateId: id },
    }));
  }, []);

  const setMotionThemeId = useCallback((id: MotionThemeId) => {
    hasUserEditRef.current = true;
    setS((prev) => ({
      ...prev,
      motionThemeId: id,
      settings: { ...prev.settings, motionThemeId: id },
    }));
  }, []);

  const setMotionAccentColor = useCallback((hex: string) => {
    hasUserEditRef.current = true;
    setS((prev) => ({ ...prev, motionAccentColor: hex }));
  }, []);

  const applyMotionThemeToAll = useCallback((id: MotionThemeId) => {
    hasUserEditRef.current = true;
    setS((prev) => ({
      ...prev,
      motionThemeId: id,
      settings: { ...prev.settings, motionThemeId: id },
      motionGraphics: prev.motionGraphics.map((m) => ({ ...m, theme: id })),
    }));
    showToast("Theme applied to all motion graphics");
  }, [showToast]);

  const setSelectedMotionId = useCallback((id: string | null) => {
    setS((prev) => ({ ...prev, selectedMotionId: id }));
  }, []);

  const addMotionGraphicAt = useCallback((kind: MotionGraphicKind, atTime: number) => {
    hasUserEditRef.current = true;
    const entry = getMotionCatalogEntry(kind);
    const start = Math.max(0, Math.round(atTime * 100) / 100);
    const maxEnd = s.duration > start + 1.0 ? Math.min(s.duration, start + 3.5) : start + 3.5;
    const item: MotionGraphicItem = {
      ...entry.defaultItem,
      id: uid(),
      theme: s.motionThemeId,
      start,
      end: Math.round(Math.max(start + 1.0, maxEnd) * 100) / 100,
    };
    setS((prev) => ({
      ...prev,
      motionGraphics: [...prev.motionGraphics, item].sort((a, b) => a.start - b.start),
      selectedMotionId: item.id,
    }));
    showToast(`Added ${entry.name}`);
  }, [s.duration, s.motionThemeId, showToast]);

  const setEffectsEnabled = useCallback((v: boolean) => {
    hasUserEditRef.current = true;
    setS((prev) => ({ ...prev, effectsEnabled: v }));
  }, []);

  const addVideoEffectAt = useCallback((kind: VideoEffectKind, atTime: number) => {
    hasUserEditRef.current = true;
    const entry = getEffectCatalogEntry(kind);
    const start = Math.max(0, Math.round(atTime * 100) / 100);
    const end = s.duration > start + 0.15
      ? Math.min(s.duration, start + entry.defaultDuration)
      : start + entry.defaultDuration;
    const item: VideoEffectItem = {
      id: uid(),
      kind,
      start,
      end: Math.round(end * 100) / 100,
      intensity: entry.defaultIntensity,
      label: entry.name,
    };
    setS((prev) => ({
      ...prev,
      effectsEnabled: true,
      videoEffects: [...prev.videoEffects, item].sort((a, b) => a.start - b.start),
    }));
    showToast(`Added ${entry.name}`);
  }, [s.duration, showToast]);

  const removeVideoEffect = useCallback((id: string) => {
    hasUserEditRef.current = true;
    setS((prev) => ({
      ...prev,
      videoEffects: prev.videoEffects.filter((ef) => ef.id !== id),
    }));
  }, []);

  const updateMotionGraphic = useCallback((id: string, mPatch: Partial<MotionGraphicItem>) => {
    hasUserEditRef.current = true;
    setS((prev) => ({
      ...prev,
      motionGraphics: prev.motionGraphics
        .map((m) => (m.id === id ? { ...m, ...mPatch } : m))
        .sort((a, b) => a.start - b.start),
    }));
  }, []);

  const removeMotionGraphic = useCallback((id: string) => {
    hasUserEditRef.current = true;
    setS((prev) => ({
      ...prev,
      motionGraphics: prev.motionGraphics.filter((m) => m.id !== id),
      selectedMotionId: prev.selectedMotionId === id ? null : prev.selectedMotionId,
    }));
    showToast("Motion graphic removed");
  }, [showToast]);

  const setVirtualCamEnabled = useCallback((v: boolean) => {
    hasUserEditRef.current = true;
    setS((prev) => ({ ...prev, virtualCamEnabled: v }));
  }, []);

  const setCameraTransitionAll = useCallback((mode: "cut" | "smooth") => {
    hasUserEditRef.current = true;
    setS((prev) => ({
      ...prev,
      cameraTransition: mode,
      cameraSegments: prev.cameraSegments.map((c) => ({ ...c, transition: mode })),
    }));
    showToast(mode === "smooth" ? "Camera transitions: Smooth Pan" : "Camera transitions: Broadcast Cut");
  }, [showToast]);

  const setSelectedCameraId = useCallback((id: string | null) => {
    setS((prev) => ({ ...prev, selectedCameraId: id }));
  }, []);

  const addCameraSegment = useCallback((angle: CameraAngle, atTime?: number) => {
    hasUserEditRef.current = true;
    const start = Math.max(0, Math.round((atTime ?? s.currentTime) * 100) / 100);
    const maxEnd = s.duration > start + 1.0 ? Math.min(s.duration, start + 4.0) : start + 4.0;
    const anchor =
      angle === "speaker_left"
        ? s.faceProfile?.left ?? { x: 0.28, y: 0.42, scale: 1.7 }
        : angle === "speaker_right"
          ? s.faceProfile?.right ?? { x: 0.72, y: 0.42, scale: 1.7 }
          : { x: 0.5, y: 0.5, scale: 1.0 };
    const seg: CameraSegment = {
      id: uid(),
      start,
      end: Math.round(Math.max(start + 1.0, maxEnd) * 100) / 100,
      angle,
      focusX: Math.round(anchor.x * 100) / 100,
      focusY: Math.round(anchor.y * 100) / 100,
      scale: anchor.scale,
      transition: s.cameraTransition,
      label: angle === "speaker_left" ? "Left" : angle === "speaker_right" ? "Right" : "Wide",
    };
    setS((prev) => ({
      ...prev,
      virtualCamEnabled: true,
      cameraSegments: [...prev.cameraSegments, seg].sort((a, b) => a.start - b.start),
      selectedCameraId: seg.id,
    }));
    showToast(`Added ${seg.label} camera shot`);
  }, [s.currentTime, s.duration, s.faceProfile, s.cameraTransition, showToast]);

  const updateCameraSegment = useCallback((id: string, cPatch: Partial<CameraSegment>) => {
    hasUserEditRef.current = true;
    setS((prev) => ({
      ...prev,
      cameraSegments: prev.cameraSegments
        .map((c) => (c.id === id ? { ...c, ...cPatch } : c))
        .sort((a, b) => a.start - b.start),
    }));
  }, []);

  const deleteCameraSegment = useCallback((id: string) => {
    hasUserEditRef.current = true;
    setS((prev) => ({
      ...prev,
      cameraSegments: prev.cameraSegments.filter((c) => c.id !== id),
      selectedCameraId: prev.selectedCameraId === id ? null : prev.selectedCameraId,
    }));
    showToast("Camera segment deleted");
  }, [showToast]);

  /** 1-click Left <-> Right speaker flip for 2-person interviews.
   *  Keeps physical face anchors (left/right X coordinates) FIXED and flips which
   *  camera angle (speaker_left <-> speaker_right) & focusX each segment uses! */
  const swapCameraSides = useCallback(() => {
    hasUserEditRef.current = true;
    setS((prev) => {
      const fp = prev.faceProfile;
      const physLeft = fp?.left ?? { x: 0.28, y: 0.38, scale: 1.95 };
      const physRight = fp?.right ?? { x: 0.72, y: 0.38, scale: 1.95 };
      const nextFp = fp
        ? {
            ...fp,
            speakerIdToSide: fp.speakerIdToSide
              ? (Object.fromEntries(
                  Object.entries(fp.speakerIdToSide).map(([k, v]) => [Number(k), v === "left" ? "right" : "left"])
                ) as Record<number, "left" | "right">)
              : ({ 0: "right", 1: "left" } as Record<number, "left" | "right">),
          }
        : null;
      const nextSegs = prev.cameraSegments.map((seg) => {
        if (seg.angle === "speaker_left") {
          return {
            ...seg,
            angle: "speaker_right" as const,
            focusX: physRight.x,
            focusY: physRight.y,
            scale: physRight.scale ?? seg.scale,
            label: "Right",
          };
        }
        if (seg.angle === "speaker_right") {
          return {
            ...seg,
            angle: "speaker_left" as const,
            focusX: physLeft.x,
            focusY: physLeft.y,
            scale: physLeft.scale ?? seg.scale,
            label: "Left",
          };
        }
        return seg;
      });
      console.info("[ZeroCut CamCal] manual flip", {
        speakerIdToSide: nextFp?.speakerIdToSide,
        segments: nextSegs.length,
      });
      return { ...prev, faceProfile: nextFp, cameraSegments: nextSegs };
    });
    showToast("Swapped Left ↔ Right speakers");
  }, [showToast]);

  const rescanVirtualCameras = useCallback(async () => {
    if (!s.videoUrl) {
      showToast("Load a video first to scan speakers");
      return;
    }
    setS((prev) => ({ ...prev, cameraScanning: true }));
    try {
      const res = await analyzeVirtualCameras(
        s.videoUrl,
        videoDurationRef.current || s.duration || s.telemetry?.duration || 10,
        undefined,
        s.cameraTransition,
        s.detectedArchetype
      );
      hasUserEditRef.current = true;
      setS((prev) => ({
        ...prev,
        cameraScanning: false,
        cameraSegments: res.cameraSegments,
        faceProfile: res.faceProfile,
        virtualCamEnabled: true,
        selectedCameraId: null,
      }));
      if (res.fallbackUsed) {
        showToast("Face detector unavailable — kept Wide shot");
      } else {
        showToast(
          `Detected ${res.faceProfile.speakerCount} speaker${res.faceProfile.speakerCount === 1 ? "" : "s"} · ${res.cameraSegments.length} camera angles`
        );
      }
    } catch {
      setS((prev) => ({ ...prev, cameraScanning: false }));
      showToast("Could not scan faces right now");
    }
  }, [s.videoUrl, s.duration, s.telemetry?.duration, s.cameraTransition, s.detectedArchetype, showToast]);

  const setRemoveDeadAir = useCallback(
    (enabled: boolean) => {
      hasUserEditRef.current = true;
      setS((prev) => ({
        ...prev,
        silenceCutsEnabled: enabled,
        settings: { ...prev.settings, removeDeadAir: enabled },
        cuts: prev.cuts.map((c) =>
          c.kind === "silence" ? { ...c, disabled: !enabled, enabled } : c
        ),
      }));
      showToast(enabled ? "Silence cuts enabled" : "Natural pauses preserved (silence cuts off)");
    },
    [showToast]
  );

  const setSilenceCutsEnabled = setRemoveDeadAir;

  const setRetakeCutsEnabled = useCallback(
    (enabled: boolean) => {
      hasUserEditRef.current = true;
      setS((prev) => ({
        ...prev,
        retakeCutsEnabled: enabled,
        cuts: prev.cuts.map((c) =>
          c.kind === "retake" || c.reason === "retake"
            ? { ...c, disabled: !enabled, enabled }
            : c
        ),
      }));
      showToast(enabled ? "Retake cuts enabled" : "All retakes restored");
    },
    [showToast]
  );

  const setDirectorConfig = useCallback((cfgPatch: Partial<DirectorConfig>) => {
    setS((prev) => ({
      ...prev,
      directorConfig: {
        ...prev.directorConfig,
        ...cfgPatch,
        autoApply: cfgPatch.autoApply
          ? { ...prev.directorConfig.autoApply, ...cfgPatch.autoApply }
          : prev.directorConfig.autoApply,
      },
    }));
  }, []);

  const skipDirectorToStudio = useCallback(() => {
    setS((prev) => ({
      ...prev,
      studioStage: "studio",
      settings: {
        ...prev.settings,
        hookEnabled: false,
        captionPos: normalizeCaptionPos(prev.settings.captionPos),
      },
    }));
  }, []);

  const changeVideoToUpload = useCallback(() => {
    telemetryTokenRef.current++;
    telemetryPromiseRef.current = null;
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
    if (exportUrlRef.current) {
      URL.revokeObjectURL(exportUrlRef.current);
      exportUrlRef.current = null;
    }
    hasUserEditRef.current = false;
    savedVideoKeyRef.current = null;
    setS((prev) => ({
      ...prev,
      studioStage: "upload",
      telemetry: null,
      telemetryLoading: false,
      directorProgress: emptyDirectorProgress(),
      file: null,
      videoUrl: null,
      duration: 0,
      cuts: [],
      transcript: [],
      transcriptWords: [],
      captions: [],
      captionsOn: false,
      zoomPoints: [],
      brollClips: [],
      selectedBrollId: null,
      aiRecommendedCaptionStyle: null,
      aiRecommendedMotionTheme: null,
      emphasisWords: [],
      motionGraphics: [],
      selectedMotionId: null,
      detectedArchetype: null,
      detectedFormat: null,
      cameraSegments: [],
      faceProfile: null,
      selectedCameraId: null,
      aiBlueprint: null,
      aiProvider: null,
      analysis: null,
      relinkMode: false,
    }));
  }, []);

  /* Stage 2: Parallel fast 4-step AI Director Auto-Edit pipeline with live feed */
  const runDirectorAutoEdit = useCallback(async () => {
    const file = s.file;
    if (!file) return;

    const cfg = s.directorConfig;
    const runStartMs = Date.now();
    const fmtElapsed = () => `${Math.floor((Date.now() - runStartMs) / 1000)}s`;
    const pushFeed = (message: string, tone: DirectorFeedEntry["tone"] = "info") => {
      const entry: DirectorFeedEntry = { id: uid(), time: fmtElapsed(), message, tone };
      setS((prev) => ({
        ...prev,
        directorProgress: {
          ...prev.directorProgress,
          feed: [...prev.directorProgress.feed.slice(-60), entry],
        },
      }));
    };
    const patchCounts = (partial: Partial<DirectorCounts>) => {
      setS((prev) => ({
        ...prev,
        directorProgress: {
          ...prev.directorProgress,
          counts: { ...prev.directorProgress.counts, ...partial },
        },
      }));
    };
    const setSubStatus = (activeSubStatus: string) => {
      setS((prev) => ({
        ...prev,
        directorProgress: { ...prev.directorProgress, activeSubStatus },
      }));
    };
    const setStep = (idx: 0 | 1 | 2 | 3, next: DirectorStepState, error?: string) => {
      setS((prev) => {
        const steps: DirectorProgressState["steps"] = [...prev.directorProgress.steps];
        steps[idx] = next;
        return {
          ...prev,
          directorProgress: { ...prev.directorProgress, steps, error },
        };
      });
    };

    setS((prev) => ({
      ...prev,
      studioStage: "directing",
      directorProgress: {
        steps: [
          { status: "active", detail: "Inspecting waveform & storyboard…" },
          { status: "pending" },
          { status: "pending" },
          { status: "pending" },
        ],
        feed: [{ id: uid(), time: "0s", message: "Starting parallel AI Director pipeline…", tone: "accent" }],
        counts: { cuts: 0, motion: 0, broll: 0, effects: 0, cam: 0 },
        activeSubStatus: "Scanning local audio energy & keyframes…",
      },
    }));

    // 0s Auth Check: validate/refresh Supabase session BEFORE telemetry or audio decode!
    const fingerprint = getFileFingerprint(file);
    const earlyCached = await getAICache(s.projectId, fingerprint).catch(() => null);
    let freshToken: string | null = null;
    if (!earlyCached) {
      const byokActiveEarly = hasActiveByok();
      if (!user && !byokActiveEarly) {
        setStep(0, { status: "error", detail: "Sign-in required" }, "Please sign in with Google to run AI Auto-Edit.");
        pushFeed("Please sign in with Google to run AI Auto-Edit.", "warn");
        return;
      }
      if (!byokActiveEarly && !isLifetime && plan !== null && (plan.credits ?? 0) <= 0) {
        openUpgrade("You have used all available credits. Upgrade to continue.");
        setStep(0, { status: "error", detail: "0 credits remaining" }, "You have used all available credits. Upgrade to continue.");
        return;
      }
      setSubStatus("Checking session…");
      freshToken = await ensureFreshAccessToken(120);
      if (!freshToken && !byokActiveEarly) {
        const msg = "Your session expired. Please sign in again.";
        setStep(0, { status: "error", detail: "Session expired" }, msg);
        pushFeed(msg, "warn");
        return;
      }
    }

    // Step 1: Reuse cached or in-flight local telemetry (no double extraction)
    let tel: VideoTelemetryResult | null = s.telemetry;
    if (!tel && telemetryPromiseRef.current) {
      tel = await telemetryPromiseRef.current.catch(() => null);
    }
    if (!tel) {
      tel = await extractVideoTelemetry(file).catch(() => null);
    }
    const gaps = tel?.silenceGaps.length ?? 0;
    const peaks = tel?.energyPeaks.length ?? 0;
    const frames = tel?.contactSheetBase64 ? 6 : 0;
    setStep(0, {
      status: "done",
      detail: `Found ${gaps} silence ${gaps === 1 ? "gap" : "gaps"} · ${peaks} energy ${peaks === 1 ? "peak" : "peaks"} · ${frames} frames`,
    });
    pushFeed(`Telemetry ready · ${gaps} pauses · ${peaks} energy peaks · ${frames} storyboard frames`, "done");

    // Start MediaPipe Virtual 3-Cam scan CONCURRENTLY with STT / LLM analysis!
    const estDurForCam = videoDurationRef.current || tel?.duration || s.duration || 10;
    const camPromise = s.videoUrl
      ? (() => {
          pushFeed("Scanning faces & active speakers in parallel…", "info");
          return analyzeVirtualCameras(
            s.videoUrl,
            estDurForCam,
            undefined,
            s.cameraTransition
          ).catch(() => null);
        })()
      : Promise.resolve(null);

    // Step 2: Transcribe speech (cache check -> parallel 120s chunks (limit 2) + strict timeouts)
    setStep(1, { status: "active", detail: "Preparing compact 16kHz audio…" });
    setSubStatus("Decoding 16kHz mono audio…");

    let blueprint: AIBlueprint;
    let transcriptSegs: TranscriptSegment[];
    let words: AIWordTimestamp[];
    let provider: string;
    let fromCache = false;
    let usedByok = false;

    try {
      const cached = earlyCached;
      if (cached) {
        blueprint = cached.blueprint;
        transcriptSegs = cached.transcript;
        words = cached.words;
        provider = `${cached.provider} (cached)`;
        fromCache = true;
        pushFeed(`Loaded cached AI blueprint (${words.length} words)`, "done");
      } else {
        const token = freshToken || (await ensureFreshAccessToken(120));
        if (!token) {
          throw new Error("Your session expired. Please sign in again.");
        }

        const videoAspect = await probeVideoAspect(file);
        const telemetryPayload = tel
          ? {
              duration: tel.duration,
              energyPeaks: tel.energyPeaks,
              silenceGaps: tel.silenceGaps,
              motionResets: tel.motionResets,
            }
          : undefined;
        const estDuration = tel?.duration || s.duration || 0;
        const SINGLE_SHOT_MAX_BYTES = 4 * 1024 * 1024;
        const SINGLE_SHOT_MAX_SEC = 150;

        let result;
        let useChunked = estDuration > SINGLE_SHOT_MAX_SEC;

        if (!useChunked) {
          const extracted = await extractAudioForAI(file, () => undefined);
          if (extracted.durationSec > SINGLE_SHOT_MAX_SEC || extracted.sizeBytes > SINGLE_SHOT_MAX_BYTES) {
            useChunked = true;
          } else {
            pushFeed(`Audio decoded · 16kHz mono (${(extracted.sizeBytes / 1024 / 1024).toFixed(1)} MB)`, "info");
            setStep(1, { status: "active", detail: "Sending audio to AI Director…" });
            setSubStatus("Transcribing speech & directing blueprint…");
            result = await requestAIAnalyze(extracted, token, undefined, {
              captionLanguage: cfg.captionLanguage,
              vibe: cfg.vibe,
              archetypeHint: s.detectedArchetype ?? "auto",
              videoAspect,
              telemetry: telemetryPayload,
            });
          }
        }

        if (useChunked || !result) {
          const txCacheKey = await computeTranscriptCacheKey(file, cfg.captionLanguage).catch(() => "");
          const cachedTx = txCacheKey ? await getCachedTranscript(txCacheKey).catch(() => null) : null;
          let precomputed: { text: string; language?: string; words: AIWordTimestamp[] };
          let txDurationSec: number;

          if (cachedTx) {
            precomputed = {
              text: cachedTx.text,
              language: cachedTx.language,
              words: cachedTx.words,
            };
            txDurationSec = cachedTx.durationSec || estDuration;
            pushFeed("Reused local transcript cache (0 STT calls)", "done");
            setSubStatus("Reused local transcript cache — directing blueprint…");
            setStep(1, { status: "active", detail: "Directing full edit blueprint (cached STT)…" });
          } else {
            const { chunks, durationSec } = await extractAudioChunksForAI(file, 120, (_pct, stage) => {
              setStep(1, { status: "active", detail: stage });
              setSubStatus(stage);
            });
            pushFeed(`Audio decoded · 16kHz mono · ${chunks.length} chunk${chunks.length === 1 ? "" : "s"} ready`, "info");

            // Run STT chunks concurrently with max concurrency 2 (fast, RPM-safe)
            const chunkResults: Array<{ text: string; language?: string; words: AIWordTimestamp[] }> = new Array(chunks.length);
            let completed = 0;
            let nextIdx = 0;
            const workerCount = Math.min(2, chunks.length);
            setSubStatus(`Transcribing ${chunks.length} chunks in parallel (×${workerCount})…`);

            const runWorker = async () => {
              while (nextIdx < chunks.length) {
                const i = nextIdx++;
                const ch = chunks[i];
                setStep(1, {
                  status: "active",
                  detail: `Transcribing chunks (${completed}/${chunks.length} done)…`,
                });
                const res = await transcribeAudioChunk(ch, token, {
                  captionLanguage: cfg.captionLanguage,
                  archetypeHint: s.detectedArchetype ?? "auto",
                });
                chunkResults[i] = res;
                completed++;
                const endSec = ch.offsetSeconds + ch.durationSec;
                pushFeed(
                  `STT chunk ${i + 1}/${chunks.length} done (${fmtTime(ch.offsetSeconds)}–${fmtTime(endSec)}) · ${res.words.length} words`,
                  "done"
                );
                setSubStatus(`Transcribed ${completed}/${chunks.length} chunks…`);
                setStep(1, {
                  status: "active",
                  detail: `Transcribing chunks (${completed}/${chunks.length} done)…`,
                });
              }
            };
            await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

            const mergedWords: AIWordTimestamp[] = [];
            const textParts: string[] = [];
            let detectedLang: string | undefined;
            for (const cr of chunkResults) {
              if (!cr) continue;
              if (cr.text.trim()) textParts.push(cr.text.trim());
              if (!detectedLang && cr.language && cr.language !== "auto") {
                detectedLang = cr.language;
              }
              mergedWords.push(...cr.words);
            }
            mergedWords.sort((a, b) => a.start - b.start);
            precomputed = {
              text: textParts.join(" ").trim(),
              language: detectedLang,
              words: mergedWords,
            };
            txDurationSec = durationSec;
            if (txCacheKey && mergedWords.length > 0) {
              void saveCachedTranscript({
                key: txCacheKey,
                text: precomputed.text,
                language: detectedLang,
                durationSec,
                words: mergedWords,
                createdAt: Date.now(),
              });
            }
          }

          setStep(1, { status: "active", detail: "Directing full edit blueprint…" });
          setSubStatus("Composing cuts, motion graphics, B-Roll & effects…");
          pushFeed(`Sending ${precomputed.words.length} words to AI Director…`, "accent");
          result = await requestAIAnalyze(null, token, undefined, {
            captionLanguage: cfg.captionLanguage,
            vibe: cfg.vibe,
            videoAspect,
            durationSec: txDurationSec,
            precomputedTranscript: precomputed,
            telemetry: telemetryPayload,
          });
        }

        if (result.debug?.agent2b || (result.blueprint.motionGraphics?.length ?? 0) === 0) {
          console.info("[ZeroCut Motion] server response", {
            motionCount: result.blueprint.motionGraphics?.length ?? 0,
            agent2b: result.debug?.agent2b ?? null,
          });
        }
        blueprint = result.blueprint;
        transcriptSegs = result.transcript.segments;
        words = result.transcript.words;
        provider = result.provider;
        usedByok = result.byok;

        if (s.projectId) {
          await saveAICache({
            projectId: s.projectId,
            fingerprint,
            provider: result.provider,
            language: result.language,
            audioSec: result.audioSec,
            blueprint: result.blueprint,
            transcript: result.transcript.segments,
            words: result.transcript.words,
            createdAt: Date.now(),
          }).catch(() => undefined);
        }
      }

      // V5.1 Zero-Devanagari Hinglish Lock on both word tokens & segment text
      if (
        cfg.captionLanguage === "hinglish" ||
        (cfg.captionLanguage === "auto" && words.some((w) => DEVANAGARI_RE.test(w.word)))
      ) {
        words = enforceHinglishWords(words);
        transcriptSegs = transcriptSegs.map((seg) => ({
          ...seg,
          text: transliterateDevanagariToHinglish(seg.text),
          words: seg.words ? enforceHinglishWords(seg.words) : undefined,
        }));
      }

      const wordCount = words.length || blueprint.captions.reduce((acc, c) => acc + c.text.split(/\s+/).filter(Boolean).length, 0);
      setStep(1, {
        status: "done",
        detail: `${wordCount} words synced${fromCache ? " (cached)" : ""}`,
      });
      const archLabel = blueprint.detectedArchetype === "podcast_interview" ? "Podcast/Interview" : "Talking-Head";
      const fmtLabel = blueprint.detectedFormat === "long" ? "Long" : "Short";
      pushFeed(`Detected: ${archLabel} · ${fmtLabel} · ${blueprint.detectedAspect ?? "auto"}`, "accent");
    } catch (e) {
      const msg =
        e instanceof AudioExtractError || e instanceof AIAnalyzeError
          ? e.message
          : (e as Error).message || "AI Auto-Edit failed.";
      if (e instanceof AIAnalyzeError && e.code === "insufficient_credits") {
        openUpgrade("You've used your free AI Magic Cut credits. Upgrade to Pro for more edits.");
      }
      pushFeed(msg, "warn");
      setStep(1, { status: "error", detail: msg }, msg);
      return;
    }

    // Step 3: Directing cuts, captions, zooms, effects & concurrent B-Roll search
    setStep(2, { status: "active", detail: "Fetching B-Roll & mapping effects…" });
    setSubStatus("Resolving B-Roll clips & motion layers…");
    const rawCutSec = [...blueprint.removed_retakes, ...blueprint.removed_fillers]
      .sort((a, b) => a.start - b.start)
      .reduce<Array<{ start: number; end: number }>>((acc, cur) => {
        const last = acc[acc.length - 1];
        if (last && cur.start <= last.end) {
          last.end = Math.max(last.end, cur.end);
        } else {
          acc.push({ start: cur.start, end: cur.end });
        }
        return acc;
      }, [])
      .reduce((sum, r) => sum + Math.max(0, r.end - r.start), 0);
    const retakeCount = blueprint.removed_retakes.length;
    const zoomCount = blueprint.zoom_points.length;

    let resolvedBroll: BrollClip[] = [];
    if (cfg.autoApply.broll) {
      const estDurBroll = videoDurationRef.current || tel?.duration || s.duration || 10;
      const brollCap = estDurBroll > 120 ? Math.min(12, Math.max(6, Math.round(estDurBroll / 38))) : Math.min(6, Math.max(2, Math.round(estDurBroll / 25)));
      const suggestions = (blueprint.brollSuggestions ?? []).slice(0, brollCap);
      if (suggestions.length > 0) {
        const orientation = await probeVideoOrientation(file);
        const settled = await Promise.allSettled(
          suggestions.map(async (sug) => {
            const res = await searchBrollStock(sug.query, orientation, 4);
            const first = res.configured ? res.items[0] : undefined;
            if (!first?.videoUrl) return null;
            const provider = first.provider ?? (first.id.startsWith("pxb-") ? "pixabay" : "pexels");
            // V4.4 Agency Pacing: ALL auto-placed B-Roll defaults to clean fullscreen
            // (zero empty white walls on zoomed CAM LEFT/RIGHT crops; split/pip are manual opt-in).
            const clip: BrollClip = {
              id: uid(),
              start: sug.start,
              end: sug.end,
              source: provider,
              provider,
              mediaType: "video",
              url: getProxiedBrollUrl(first.videoUrl),
              thumbnail: first.thumbnailUrl || first.thumbnail,
              query: sug.query,
              keyword: sug.query,
              layout: "full",
              displayMode: "fullscreen",
              author: first.author,
            };
            pushFeed(`B-Roll added: '${sug.query}' at ${fmtTime(sug.start)}`, "done");
            return clip;
          })
        );
        resolvedBroll = settled
          .filter((r): r is PromiseFulfilledResult<BrollClip | null> => r.status === "fulfilled")
          .map((r) => r.value)
          .filter((c): c is BrollClip => c !== null && Boolean(c.url));
      }
      // Zero-Ghost fallback: if cloud B-Roll returned empty (or agent emitted 0 cues), fill with verified Wikimedia photos
      if (resolvedBroll.length === 0 && words.length > 0) {
        const videoAspect = await probeVideoAspect(file);
        const estDur = videoDurationRef.current || tel?.duration || s.duration || 10;
        const userLocalClips = s.brollClips.filter((b) => b.source === "local" && Boolean(b.url));
        const fallbackBroll = await resolveRealBrollSlots({
          words,
          durationSec: estDur,
          videoAspect,
          userLocalClips,
          maxSlots: 4,
        }).catch(() => userLocalClips);
        if (fallbackBroll.length > 0) {
          resolvedBroll = fallbackBroll;
          pushFeed(`Loaded ${fallbackBroll.length} verified Wikimedia B-Roll photo${fallbackBroll.length === 1 ? "" : "s"}`, "done");
        }
      }
      patchCounts({ broll: resolvedBroll.length });
    }

    const brollSummary =
      resolvedBroll.length > 0
        ? ` · ${resolvedBroll.length} B-roll clip${resolvedBroll.length === 1 ? "" : "s"}`
        : "";
    setStep(2, {
      status: "done",
      detail: `Cut ${rawCutSec.toFixed(1)}s · ${retakeCount} ${retakeCount === 1 ? "retake" : "retakes"} · ${zoomCount} ${zoomCount === 1 ? "zoom" : "zooms"}${brollSummary}`,
    });

    // Step 4: Join concurrent Virtual 3-Cam scan + apply cuts, motion, effects & pre-warm
    setStep(3, { status: "active", detail: "Finishing Virtual 3-Cam & preparing assets…" });
    setSubStatus("Joining speaker detection & building timeline…");
    let camSegments: CameraSegment[] = [];
    let camFaceProfile: FaceProfile | null = null;
    const realDurForCam = videoDurationRef.current || tel?.duration || s.duration || 10;
    const camRes = await camPromise;
    if (camRes) {
      camSegments = camRes.cameraSegments;
      camFaceProfile = camRes.faceProfile;
    }

    // Auto-detect 2-person mode from EITHER diarized speakers OR 2 detected left/right faces
    const uniqueDiarizedSpeakers = new Set(
      words
        .map((w) => (w.speaker !== undefined ? Number(w.speaker) : NaN))
        .filter((n) => Number.isFinite(n))
    ).size;
    const hasTwoFaces =
      (camFaceProfile?.speakerCount ?? 0) >= 2 ||
      Boolean(camFaceProfile?.left && camFaceProfile?.right);

    if (uniqueDiarizedSpeakers >= 2) {
      // V4.4 Lip-Motion Auto-Calibration: lock speaker 0/1 to actual Left/Right moving mouth
      if (hasTwoFaces && s.videoUrl) {
        const calibratedMap = await calibrateSpeakerSidesByLipMotion(
          s.videoUrl,
          words,
          camFaceProfile,
          realDurForCam
        ).catch(() => null);
        if (calibratedMap) {
          camFaceProfile = {
            ...(camFaceProfile ?? { speakerCount: 2 }),
            speakerCount: Math.max(2, camFaceProfile?.speakerCount ?? 2),
            speakerIdToSide: calibratedMap,
          };
          pushFeed(
            `Lip-motion calibrated: Speaker 0 → ${calibratedMap[0]?.toUpperCase() ?? "LEFT"}, Speaker 1 → ${calibratedMap[1]?.toUpperCase() ?? "RIGHT"}`,
            "done"
          );
        }
      }
      const diarizedSegs = buildCameraSegmentsFromDiarization(
        words,
        camFaceProfile,
        realDurForCam,
        s.cameraTransition
      );
      if (diarizedSegs.length >= 2) {
        camSegments = diarizedSegs;
        pushFeed(`Speaker-synced 3-Cam: locked ${diarizedSegs.length} diarized angle switches`, "done");
      }
    } else if (hasTwoFaces && camSegments.length < 2) {
      const rhythmicSegs = buildRhythmicFallbackCamSegments(
        words,
        camFaceProfile,
        realDurForCam,
        s.cameraTransition
      );
      if (rhythmicSegs.length >= 2) {
        camSegments = rhythmicSegs;
        pushFeed(`Auto 2-person 3-Cam: mapped ${rhythmicSegs.length} rhythmic angle switches`, "done");
      }
    }

    if (camSegments.length > 0) {
      patchCounts({ cam: camSegments.length });
      pushFeed(`Virtual 3-Cam: ${camSegments.length} angle switch${camSegments.length === 1 ? "" : "es"} mapped`, "done");
    }
    setStep(3, { status: "active", detail: "Preparing clean cutout, waves & B-Roll…" });

    // Place side_element slide-ins opposite the primary speaker when face anchor is known
    const primaryFaceX = camFaceProfile?.left?.x ?? camFaceProfile?.right?.x;
    const defaultOppositeSide: "left" | "right" =
      typeof primaryFaceX === "number" ? (primaryFaceX < 0.5 ? "right" : "left") : "right";
    const resolvedArchetypeForMotion =
      uniqueDiarizedSpeakers >= 2 || hasTwoFaces
        ? "podcast_interview"
        : blueprint.detectedArchetype ?? s.detectedArchetype ?? undefined;
    const guaranteedMotion = ensureGuaranteedMotionCards(
      blueprint.motionGraphics,
      words,
      realDurForCam,
      blueprint.recommendedMotionTheme ?? s.motionThemeId ?? "editorial_cream",
      blueprint.removed_retakes ?? [],
      tel?.silenceGaps ?? [],
      resolvedArchetypeForMotion
    );
    const resolvedMotion = guaranteedMotion.map((m) =>
      m.kind === "side_element" && !m.side
        ? { ...m, side: defaultOppositeSide }
        : m
    );
    console.info("[ZeroCut Motion] applied", {
      blueprintCount: blueprint.motionGraphics?.length ?? 0,
      afterFilterCount: guaranteedMotion.length,
      resolvedCount: resolvedMotion.length,
      kinds: resolvedMotion.map((m) => m.kind),
    });

    // Pre-warm frozen Spotlight cutout + first 2 B-Roll clips before entering Studio (bounded 2.2s timeout)
    const prewarmTasks: Promise<unknown>[] = [];
    const firstSpotlight = resolvedMotion.find((m) => resolveMotionDisplayMode(m) === "spotlight");
    const vidEl = videoRef.current;
    if (firstSpotlight && vidEl && vidEl.readyState >= 2) {
      const fSide =
        firstSpotlight.focusSide ??
        (camFaceProfile && camFaceProfile.speakerCount >= 2 ? "left" : "center");
      const crop = getSpeakerCropRectForSpotlight(
        fSide,
        vidEl.videoWidth || 1280,
        vidEl.videoHeight || 720,
        camFaceProfile
      );
      prewarmTasks.push(
        segmentSingleSpeakerFrozenCutout(vidEl, crop, `preview-${firstSpotlight.id}`).catch(() => null)
      );
    }
    for (const clip of resolvedBroll.slice(0, 2)) {
      if (clip.mediaType === "video" && clip.url) {
        prewarmTasks.push(
          new Promise<void>((resolve) => {
            const pv = document.createElement("video");
            pv.crossOrigin = "anonymous";
            pv.muted = true;
            pv.preload = "auto";
            const done = () => {
              pv.removeEventListener("loadeddata", done);
              pv.removeEventListener("error", done);
              resolve();
            };
            pv.addEventListener("loadeddata", done, { once: true });
            pv.addEventListener("error", done, { once: true });
            pv.src = clip.url;
          })
        );
      }
    }
    const resolvedEffects: VideoEffectItem[] = blueprint.videoEffects ?? [];
    for (const m of resolvedMotion) {
      pushFeed(`Motion added: ${m.title} at ${fmtTime(m.start)}`, "info");
    }
    for (const ef of resolvedEffects) {
      pushFeed(`Effect added: ${ef.label} at ${fmtTime(ef.start)}`, "info");
    }
    if (prewarmTasks.length > 0) {
      setSubStatus("Pre-warming clean speaker cutout & B-Roll…");
      pushFeed("Pre-warming clean speaker cutout & first B-Roll clips…", "accent");
      await Promise.race([
        Promise.allSettled(prewarmTasks),
        new Promise<void>((resolve) => setTimeout(resolve, 2200)),
      ]);
    }
    // Sanitize word-level timestamps (monotonic, min 0.06s, dedupe chunk echoes, clamp to video duration)
    const cleanWords = sanitizeTranscriptWords(
      words,
      videoDurationRef.current || tel?.duration || s.duration || undefined
    );
    const localRetakes = detectTrueRetakes(cleanWords, blueprint.detectedArchetype);
    const cf = clampCrossfadeMs(35);
    const aiCuts: Cut[] = [];
    if (cfg.autoApply.cuts) {
      // Combine deterministic false-start detector with non-overlapping AI retakes (zero stylistic false positives)
      for (const lr of localRetakes) {
        aiCuts.push(lr);
      }
      for (const r of blueprint.removed_retakes) {
        const overlapsLocal = localRetakes.some((lr) => r.start < lr.end + 0.2 && r.end > lr.start - 0.2);
        if (overlapsLocal) continue;
        // Skip tiny single-word emphasis repeats if AI mistakenly flagged them
        if (r.end - r.start < 0.35) continue;
        const snippet = cleanWords
          .filter((w) => w.start >= r.start - 0.1 && w.end <= r.end + 0.1)
          .map((w) => w.word)
          .join(" ");
        aiCuts.push({
          id: uid(),
          start: r.start,
          end: r.end,
          kind: "retake",
          reason: "retake",
          retakeText: snippet || r.reason || "Aborted false start",
          keptTakeText: "Clean take kept",
          enabled: true,
          label: r.reason ? `Retake: ${r.reason.slice(0, 40)}` : "Retake",
          crossfadeMs: cf,
        });
      }
      for (const f of blueprint.removed_fillers) {
        aiCuts.push({
          id: uid(),
          start: f.start,
          end: f.end,
          kind: "filler",
          reason: "filler",
          enabled: true,
          label: `Filler: "${f.text.slice(0, 24)}"`,
          crossfadeMs: cf,
        });
      }
    }

    const aiCaptions: CaptionCue[] = cfg.autoApply.captions
      ? cleanWords.length > 0
        ? cuesFromWords(cleanWords, aiCuts, s.settings.ratio === "9:16" ? 4 : 6)
        : blueprint.captions.map((c) => ({
            id: uid(),
            start: c.start,
            end: c.end,
            text: c.text,
            words: c.words,
          }))
      : [];

    // Human-psychology silence cut defaults per archetype
    const arch = blueprint.detectedArchetype;
    const isPodcast = arch === "podcast_interview";
    const nichePresetId: PresetVibeId = isPodcast ? "podcast_natural" : "talking_head_crisp";
    const nichePreset = getPresetVibe(nichePresetId);
    const nichePadMs = Math.round((isPodcast ? PODCAST_BEAT_PAD_SEC : TALKING_HEAD_BREATH_PAD_SEC) * 1000);
    const nicheMinSilenceMs = Math.round(
      (isPodcast ? PODCAST_SILENCE_MIN_SEC : TALKING_HEAD_SILENCE_MIN_SEC) * 1000
    );
    const nextDirectorSettings: Settings = {
      ...s.settings,
      ...nichePreset.patch,
      captionTemplateId: blueprint.recommendedCaptionStyle ?? s.captionTemplateId,
      motionThemeId: blueprint.recommendedMotionTheme ?? s.motionThemeId,
      minSilenceMs: nicheMinSilenceMs,
      paddingMs: nichePadMs,
      crossfadeMs: 35,
      captionPos: { ...DEFAULT_CAPTION_POS },
      autoZoomEnabled: cfg.autoApply.zooms,
      voicePolish: cfg.autoApply.audio,
      hookEnabled: false, // ALWAYS default Hook Banner OFF after Auto-Edit
      hookText: blueprint.hook_text || s.settings.hookText,
    };

    historyRef.current = [...historyRef.current.slice(-49), s.cuts];
    hasUserEditRef.current = true;

    setS((prev) => {
      const maxDur =
        videoDurationRef.current > 0
          ? videoDurationRef.current
          : prev.duration > 0
            ? prev.duration
            : tel?.duration ?? 0;
      const safeDur = maxDur > 0 ? maxDur : 999999;
      return {
        ...prev,
        telemetry: tel ?? prev.telemetry,
        duration: maxDur,
        cuts: clampSpans(aiCuts.sort((a, b) => a.start - b.start), safeDur),
        canUndo: true,
        transcript: transcriptSegs,
        transcriptWords: clampSpans(words, safeDur),
        captions: clampSpans(aiCaptions, safeDur),
        captionsOn: cfg.autoApply.captions && aiCaptions.length > 0,
        zoomPoints: cfg.autoApply.zooms
          ? blueprint.zoom_points.filter((z) => z.time <= safeDur)
          : [],
        selectedZoomIdx: null,
        brollClips: clampSpans(resolvedBroll, safeDur),
        selectedBrollId: null,
        captionTemplateId: blueprint.recommendedCaptionStyle ?? prev.captionTemplateId,
        aiRecommendedCaptionStyle: blueprint.recommendedCaptionStyle ?? null,
        motionThemeId: blueprint.recommendedMotionTheme ?? prev.motionThemeId,
        aiRecommendedMotionTheme: blueprint.recommendedMotionTheme ?? null,
        emphasisWords: blueprint.emphasisWords ?? [],
        motionGraphics: clampSpans(resolvedMotion, safeDur),
        selectedMotionId: null,
        videoEffects: clampSpans(resolvedEffects, safeDur),
        effectsEnabled: true,
        detectedArchetype: blueprint.detectedArchetype ?? null,
        detectedFormat: blueprint.detectedFormat ?? null,
        cameraSegments: clampSpans(
          camSegments.length > 0 ? camSegments : prev.cameraSegments,
          safeDur
        ),
        faceProfile: camFaceProfile ?? prev.faceProfile,
        selectedCameraId: null,
        aiBlueprint: blueprint,
        aiProvider: provider,
        settings: nextDirectorSettings,
      };
    });

    // Analyze-First: run adaptive silence pass ONLY after transcript & archetype are locked in,
    // shielded strictly against all transcribed words so NO spoken word can ever be cut.
    if (cfg.autoApply.cuts) {
      void analyze({
        words,
        settingsOverride: nextDirectorSettings,
        padMs: nichePadMs,
        minCutSec: Math.max(0.24, nicheMinSilenceMs / 1000 - (nichePadMs / 1000) * 2),
      });
    }
    if (!fromCache && !usedByok && !isLifetime) {
      void refreshPlan();
    }

    trackEvent("generated_preview", {
      mode: "ai_director",
      retakes: retakeCount,
      fillers: blueprint.removed_fillers.length,
    });

    const totalRetakes = aiCuts.filter((c) => c.kind === "retake").length;
    const totalFillers = aiCuts.filter((c) => c.kind === "filler").length;
    if (totalRetakes > 0) pushFeed(`Engine 2: ${totalRetakes} Retake Cut${totalRetakes === 1 ? "" : "s"} queued`, "done");
    if (totalFillers > 0) pushFeed(`Fillers: ${totalFillers} filler word${totalFillers === 1 ? "" : "s"} trimmed`, "done");
    patchCounts({
      cuts: aiCuts.length,
      motion: resolvedMotion.length,
      effects: resolvedEffects.length,
    });
    setSubStatus("Ready — opening Studio…");
    setStep(3, { status: "done", detail: "Timeline ready" });
    await new Promise((r) => setTimeout(r, 350));
    setS((prev) => ({ ...prev, studioStage: "studio" }));
  }, [
    s.file,
    s.videoUrl,
    s.duration,
    s.cameraTransition,
    s.captionTemplateId,
    s.motionThemeId,
    s.directorConfig,
    s.telemetry,
    s.projectId,
    s.settings,
    s.cuts,
    user,
    plan,
    isLifetime,
    getAccessToken,
    openUpgrade,
    analyze,
    refreshPlan,
  ]);

  const api: StudioApi = useMemo(
    () => ({
      s,
      videoRef,
      loadFile,
      relinkFile,
      analyze,
      runAIMagicCut,
      applyPreset,
      applyPresetVibe,
      applyBRollCuts,
      setSettings: (p) => {
        hasUserEditRef.current = true;
        setS((prev) => ({ ...prev, settings: { ...prev.settings, ...p } }));
      },
      setActiveStep,
      setTimelineTool,
      setTimelineZoom,
      setSelectedCueId,
      setSelectedZoomIdx,
      addZoomAt,
      updateZoomTime,
      removeZoom,
      setSelectedBrollId,
      setBrollEnabled,
      setDefaultBrollMode,
      setBrollMediaStatus,
      addBrollClip,
      updateBrollClip,
      removeBrollClip,
      addLocalBrollFile,
      setCaptionTemplateId,
      setMotionThemeId,
      setMotionAccentColor,
      applyMotionThemeToAll,
      setSelectedMotionId,
      addMotionGraphicAt,
      updateMotionGraphic,
      removeMotionGraphic,
      setEffectsEnabled,
      addVideoEffectAt,
      removeVideoEffect,
      setVirtualCamEnabled,
      setCameraTransitionAll,
      setSelectedCameraId,
      addCameraSegment,
      updateCameraSegment,
      deleteCameraSegment,
      rescanVirtualCameras,
      swapCameraSides,
      setRemoveDeadAir,
      setSilenceCutsEnabled,
      setRetakeCutsEnabled,
      setDirectorConfig,
      runDirectorAutoEdit,
      skipDirectorToStudio,
      changeVideoToUpload,
      updateBrandKit,
      uploadCustomMusic,
      clearCustomMusic,
      getCustomMusicBuffer,
      cutWordRange,
      restoreWordRange,
      recomputeSilence,
      acceptSilence: () => {
        showToast("Silence cuts are already applied to the timeline");
      },
      applyHighlights: () => {
        if (!s.duration) return;
        mutateCuts(highlightCuts(s.cuts, s.duration, s.transcript, rmsRef.current, windowMsRef.current, s.settings.highlightSeconds));
        showToast(`Highlights applied — keeping the best ${s.settings.highlightSeconds}s`);
      },
      clearCuts: (kind) => {
        mutateCuts(kind ? s.cuts.filter((c) => c.kind !== kind) : []);
        showToast(kind ? `Cleared ${kind} cuts` : "Cleared all cuts");
      },
      toggleCut: (id) =>
        mutateCuts(
          s.cuts.map((c) => {
            if (c.id !== id) return c;
            const nextDisabled = !c.disabled;
            return { ...c, disabled: nextDisabled, enabled: !nextDisabled };
          })
        ),
      removeCut: (id) => mutateCuts(s.cuts.filter((c) => c.id !== id)),
      addRegionCut: (start, end) => {
        mutateCuts((cur) => toggleRegion(cur, start, end));
      },
      doMicroCut: () => {
        mutateCuts((cur) => libMicroCut(cur, s.currentTime));
        showToast("Jump cut at playhead");
      },
      undo,
      transcribe,
      detectFillersRetakes,
      rebuildCaptions,
      setCueText,
      setCueTime,
      removeCue,
      addCue,
      importSrt,
      downloadSrt,
      downloadVtt,
      seek,
      togglePlay,
      togglePreviewCuts,
      setCurrentTime,
      setPlaying,
      exportNow,
      cancelExport,
      openUpgrade,
      saveNow: () => saveNow(false, true),
      openProject,
      removeProject,
      refreshProjects,
      exportProjectJson,
      importProjectJson,
      batchAdd,
      batchAnalyzeAll,
      showToast,
      keptTimeAt,
      setCaptionsOn,
      rename: (n: string) => {
        hasUserEditRef.current = true;
        setS((prev) => ({ ...prev, name: n }));
      },
    }),
    [
      s, loadFile, relinkFile, analyze, runAIMagicCut, applyPreset, applyPresetVibe, applyBRollCuts,
      updateBrandKit, uploadCustomMusic, clearCustomMusic, getCustomMusicBuffer, cutWordRange, restoreWordRange,
      recomputeSilence, mutateCuts, undo, transcribe, detectFillersRetakes,
      rebuildCaptions, setCueText, setCueTime, removeCue, addCue, importSrt, downloadSrt, downloadVtt,
      seek, togglePlay, togglePreviewCuts, setCaptionsOn, setCurrentTime, setPlaying, exportNow, cancelExport,
      setActiveStep, setTimelineTool, setTimelineZoom, setSelectedCueId, setSelectedZoomIdx,
      addZoomAt, updateZoomTime, removeZoom,
      setSelectedBrollId, setBrollEnabled, setDefaultBrollMode, setBrollMediaStatus, addBrollClip, updateBrollClip, removeBrollClip, addLocalBrollFile,
      setCaptionTemplateId, setMotionThemeId, setMotionAccentColor, applyMotionThemeToAll, setSelectedMotionId,
      addMotionGraphicAt, updateMotionGraphic, removeMotionGraphic,
      setEffectsEnabled, addVideoEffectAt, removeVideoEffect,
      setVirtualCamEnabled, setCameraTransitionAll, setSelectedCameraId,
      addCameraSegment, updateCameraSegment, deleteCameraSegment, rescanVirtualCameras, swapCameraSides,
      setRemoveDeadAir, setSilenceCutsEnabled, setRetakeCutsEnabled,
      setDirectorConfig, runDirectorAutoEdit, skipDirectorToStudio, changeVideoToUpload,
      saveNow, openProject, removeProject, refreshProjects, exportProjectJson, importProjectJson,
      batchAdd, batchAnalyzeAll, showToast, keptTimeAt, patch, openUpgrade,
    ]
  );

  // Strictly anchor project duration to real <video> element duration and clamp all tracks
  useEffect(() => {
    const onDur = (e: Event) => {
      const d = (e as CustomEvent<number>).detail;
      if (!d || !isFinite(d) || d <= 0) return;
      videoDurationRef.current = d;
      setS((prev) => ({
        ...prev,
        duration: d,
        cuts: clampSpans(prev.cuts, d),
        transcriptWords: clampSpans(prev.transcriptWords, d),
        captions: clampSpans(prev.captions, d),
        brollClips: clampSpans(prev.brollClips, d),
        motionGraphics: clampSpans(prev.motionGraphics, d),
        cameraSegments: clampSpans(prev.cameraSegments, d),
        zoomPoints: prev.zoomPoints.filter((z) => z.time <= d),
      }));
    };
    window.addEventListener("zerocut:duration", onDur);
    return () => window.removeEventListener("zerocut:duration", onDur);
  }, []);

  // keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT") return;
      const v = videoRef.current;
      if (!v) return;
      switch (e.key) {
        case " ":
          e.preventDefault();
          if (v.paused) void v.play();
          else v.pause();
          break;
        case "ArrowLeft":
          e.preventDefault();
          v.currentTime = Math.max(0, v.currentTime - (e.shiftKey ? 0.1 : 1));
          break;
        case "ArrowRight":
          e.preventDefault();
          v.currentTime = Math.min(v.duration, v.currentTime + (e.shiftKey ? 0.1 : 1));
          break;
        case "v":
        case "V":
          setS((prev) => ({ ...prev, timelineTool: "scrub" }));
          break;
        case "c":
        case "C":
          setS((prev) => ({ ...prev, timelineTool: "cut" }));
          break;
        case "p":
        case "P":
          setS((prev) => ({ ...prev, previewCuts: !prev.previewCuts }));
          break;
        case "d":
        case "D":
          mutateCuts((cur) => libMicroCut(cur, v.currentTime));
          break;
        case "z":
        case "Z":
          undo();
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mutateCuts, undo]);

  // Vertical splitter drag handler (Center Preview <-> Right Inspector, clamp 300..520px)
  const startVerticalDrag = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    const onMove = (ev: PointerEvent) => {
      const wrap = workspaceRef.current;
      if (!wrap) return;
      const rect = wrap.getBoundingClientRect();
      const rawW = rect.right - ev.clientX;
      setInspectorWidth(Math.max(300, Math.min(520, Math.round(rawW))));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }, []);

  // Horizontal splitter drag handler (Upper Workspace <-> Bottom Timeline, clamp 175..360px)
  const startHorizontalDrag = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    const onMove = (ev: PointerEvent) => {
      const col = centerColRef.current;
      if (!col) return;
      const rect = col.getBoundingClientRect();
      const rawH = rect.bottom - ev.clientY;
      setTimelineHeight(Math.max(210, Math.min(420, Math.round(rawH))));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    document.body.style.cursor = "row-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }, []);

  return (
    <Ctx.Provider value={api}>
      {/* Desktop: strictly locked 100vh x 100vw viewport, ZERO outer scrollbar */}
      <div className="min-h-screen lg:h-screen lg:w-screen lg:overflow-hidden flex flex-col bg-ink text-cream">
        <StudioHeader onOpenSettings={() => setSettingsOpen(true)} />
        {!s.file && !s.videoUrl ? (
          <Uploader />
        ) : s.studioStage === "brief" || s.studioStage === "directing" ? (
          <DirectorBrief />
        ) : (
          <div ref={workspaceRef} className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
            {/* Left Vertical 5-Step Tool Rail (~74px desktop, compact bar mobile) */}
            <ToolRail />

            {/* Center Column: Video Preview + Draggable Horizontal Splitter + Multi-Track Timeline */}
            <div ref={centerColRef} className="flex-1 min-h-0 min-w-0 flex flex-col">
              <div className="flex-1 min-h-0 min-w-0 flex flex-col">
                <StudioPlayer />
              </div>

              {/* Horizontal Resizable Splitter (desktop) */}
              <div
                onPointerDown={startHorizontalDrag}
                role="separator"
                aria-orientation="horizontal"
                aria-label="Resize timeline height"
                title="Drag to resize timeline"
                className="hidden lg:flex h-[6px] shrink-0 bg-ink border-y border-line cursor-row-resize items-center justify-center hover:bg-accent/25 transition-colors group"
              >
                <span className="w-10 h-[2px] rounded-full bg-dune-600 group-hover:bg-accent" />
              </div>

              <div
                className="shrink-0 flex flex-col min-h-0"
                style={{ height: typeof window !== "undefined" && window.innerWidth >= 1024 ? timelineHeight : undefined }}
              >
                <Timeline />
              </div>
            </div>

            {/* Vertical Resizable Splitter (desktop) */}
            <div
              onPointerDown={startVerticalDrag}
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize inspector width"
              title="Drag to resize inspector"
              className="hidden lg:flex w-[6px] shrink-0 bg-ink border-x border-line cursor-col-resize items-center justify-center hover:bg-accent/25 transition-colors group"
            >
              <span className="h-10 w-[2px] rounded-full bg-dune-600 group-hover:bg-accent" />
            </div>

            {/* Right Inspector Panel (clamped 300..520px on desktop) */}
            <div
              className="shrink-0 flex flex-col min-h-0"
              style={{ width: typeof window !== "undefined" && window.innerWidth >= 1024 ? inspectorWidth : undefined }}
            >
              <SidePanel />
            </div>
          </div>
        )}
        {s.toast && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-panel2 border border-line rounded-xl px-4 py-2.5 text-sm shadow-xl max-w-[90vw]"
          >
            {s.toast}
          </div>
        )}
        <SettingsModal
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          onSaved={showToast}
        />
        {!isNativeAndroid() && (
          <UpgradeModal
            open={upgradeState.open}
            reason={upgradeState.reason}
            onClose={() => setUpgradeState({ open: false })}
          />
        )}
      </div>
    </Ctx.Provider>
  );
}

const RAIL_STEPS: Array<{ id: StudioStep; num: string; label: string }> = [
  { id: "cut", num: "1", label: "Cut" },
  { id: "captions", num: "2", label: "Captions" },
  { id: "motion", num: "3", label: "Motion" },
  { id: "zoom", num: "4", label: "Zoom" },
  { id: "broll", num: "5", label: "B-Roll" },
  { id: "audio", num: "6", label: "Audio" },
];

function ToolRail() {
  const { s, setActiveStep } = useStudio();

  const isDone = (id: StudioStep): boolean => {
    if (id === "cut") return Boolean(s.aiBlueprint || s.analysis || s.cuts.some((c) => !c.disabled));
    if (id === "captions") return s.captions.length > 0;
    if (id === "motion") return s.motionGraphics.length > 0;
    if (id === "zoom") return s.zoomPoints.length > 0 || s.cameraSegments.length > 0;
    if (id === "broll") return s.brollClips.length > 0;
    if (id === "audio") return s.settings.voicePolish || s.settings.musicTrackId !== "none" || s.settings.sfxEnabled;
    return Boolean(s.exportResult);
  };

  const icon = (id: StudioStep) => {
    switch (id) {
      case "cut":
        return (
          <svg viewBox="0 0 24 24" className="w-4.5 h-4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="6" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><path d="M20 4 8.12 15.88M14.47 14.48 20 20M8.12 8.12 12 12" />
          </svg>
        );
      case "captions":
        return (
          <svg viewBox="0 0 24 24" className="w-4.5 h-4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="2" y="5" width="20" height="14" rx="2" /><path d="M6 12h4M12 12h6M6 16h12" />
          </svg>
        );
      case "motion":
        return (
          <svg viewBox="0 0 24 24" className="w-4.5 h-4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 2 14.8 8.2 21 11l-6.2 2.8L12 20l-2.8-6.2L3 11l6.2-2.8L12 2z" />
            <path d="M5 3v2M4 4h2M19 19v2M18 20h2" />
          </svg>
        );
      case "zoom":
        return (
          <svg viewBox="0 0 24 24" className="w-4.5 h-4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3M11 8v6M8 11h6" />
          </svg>
        );
      case "broll":
        return (
          <svg viewBox="0 0 24 24" className="w-4.5 h-4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="2" y="4" width="20" height="16" rx="2" /><path d="m10 9 5 3-5 3V9z" />
          </svg>
        );
      case "audio":
        return (
          <svg viewBox="0 0 24 24" className="w-4.5 h-4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
          </svg>
        );
      case "export":
        return (
          <svg viewBox="0 0 24 24" className="w-4.5 h-4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m7 10 5 5 5-5M12 15V3" />
          </svg>
        );
    }
  };

  return (
    <nav
      aria-label="Studio editing steps"
      className="shrink-0 bg-panel border-b lg:border-b-0 lg:border-r border-line flex lg:flex-col items-center lg:w-[80px] gap-1 px-2 py-1.5 lg:py-2.5 overflow-x-auto lg:overflow-x-visible"
    >
      {RAIL_STEPS.map((st) => {
        const active = s.activeStep === st.id;
        const done = isDone(st.id);
        return (
          <button
            key={st.id}
            type="button"
            onClick={() => setActiveStep(st.id)}
            aria-current={active ? "step" : undefined}
            className={`relative flex-1 lg:flex-none lg:w-full flex flex-col items-center justify-center gap-1 rounded-xl py-2 px-1.5 transition-colors ${
              active
                ? "bg-accent text-ink font-bold"
                : "text-dune-400 hover:bg-panel2 hover:text-cream"
            }`}
          >
            <span
              className={`absolute top-1 left-1.5 text-[9px] font-mono leading-none ${
                active ? "text-ink/70 font-bold" : "text-dune-600"
              }`}
              aria-hidden="true"
            >
              {st.num}
            </span>
            {done && !active && (
              <span
                className="absolute top-1 right-1.5 text-[9px] font-bold text-keep leading-none"
                title="Applied"
                aria-label="applied"
              >
                ✓
              </span>
            )}
            {icon(st.id)}
            <span className="text-[10px] font-mono font-bold tracking-tight whitespace-nowrap">
              {st.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
}

/* Minimal Clean Top Header — ZERO duplicate AI Magic Cut, Before/After, or Save buttons */
function StudioHeader({ onOpenSettings }: { onOpenSettings: () => void }) {
  const { s, undo, rename, setActiveStep } = useStudio();
  const kept = useMemo(
    () => keepSegments(s.cuts, s.duration).reduce((a, k) => a + (k.end - k.start), 0),
    [s.cuts, s.duration]
  );
  const noVideo = (!s.file && !s.videoUrl) || s.studioStage !== "studio";

  return (
    <header className="glass h-12 shrink-0 flex items-center gap-2.5 px-3 z-40">
      {/* Left: Logo + editable title + compact Raw -> Final badge */}
      <Link to="/" className="flex items-center gap-2 shrink-0" title="Back to home">
        <img src="/icon.svg" alt="ZeroCut" className="w-6 h-6" />
        <span className="font-display font-bold text-sm hidden sm:inline">
          Zero<span className="text-accent">Cut</span>
        </span>
      </Link>
      <div className="h-5 w-px bg-line shrink-0" />
      <input
        value={s.name}
        onChange={(e) => rename(e.target.value)}
        className="bg-transparent border border-line rounded-lg px-2 py-1 text-xs font-medium focus:outline-none focus:border-accent w-32 sm:w-48 truncate"
        aria-label="Project name"
      />
      {!noVideo && s.duration > 0 && (
        <span
          className="hidden md:inline-flex items-center gap-1 chip rounded-md px-2 py-0.5 text-[11px] font-mono tabular-nums shrink-0"
          title="Raw duration → Final edited duration"
        >
          <span className="text-dune-400">{fmtTime(s.duration)}</span>
          <span className="text-dune-600">→</span>
          <span className="text-keep font-bold">{fmtTime(kept)}</span>
        </span>
      )}

      <div className="flex-1" />

      {/* Center/Right: single Undo + silent autosave status indicator */}
      <button
        onClick={undo}
        disabled={!s.canUndo}
        aria-label="Undo last edit (Z)"
        title="Undo (Z)"
        className="chip rounded-lg px-2.5 py-1 text-xs disabled:opacity-40 hover:border-accent shrink-0"
      >
        Undo
      </button>
      {!noVideo && (
        <span
          className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-mono text-dune-400 shrink-0 px-1"
          role="status"
          aria-live="polite"
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              s.autosaveStatus === "saved"
                ? "bg-keep"
                : s.autosaveStatus === "saving"
                  ? "bg-gold"
                  : "bg-dune-500"
            }`}
          />
          {s.autosaveStatus === "saved"
            ? "Saved"
            : s.autosaveStatus === "saving"
              ? "Saving…"
              : "Unsaved"}
        </span>
      )}

      <div className="h-5 w-px bg-line shrink-0" />

      {/* Right: SINGLE primary Export button (hidden on Director Brief / Upload) + Settings + Avatar */}
      {!noVideo && (
        <button
          type="button"
          onClick={() => setActiveStep("export")}
          className={`px-3 py-1 text-xs rounded-lg shrink-0 font-bold transition-colors ${
            s.activeStep === "export"
              ? "bg-cream text-ink border border-cream"
              : "btn-accent"
          }`}
        >
          Export
        </button>
      )}
      <button
        onClick={onOpenSettings}
        aria-label="Open Studio Settings"
        title="Settings"
        className="chip rounded-lg w-8 h-8 grid place-items-center text-dune-300 hover:text-cream hover:border-accent shrink-0"
      >
        <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.66 0-1.25.4-1.51 1z" />
        </svg>
      </button>
      <AuthButton variant="dark" />
    </header>
  );
}

/* helpers shared by actions */

function clampSpans<T extends { start: number; end: number }>(items: T[], maxDur: number): T[] {
  if (!isFinite(maxDur) || maxDur <= 0) return items;
  return items
    .map((it) => {
      const start = Math.max(0, Math.min(maxDur, it.start));
      const end = Math.max(0, Math.min(maxDur, it.end));
      return start === it.start && end === it.end ? it : { ...it, start, end };
    })
    .filter((it) => it.end > it.start + 0.02);
}

function mergeSilenceIntoCuts(cur: Cut[], silence: Cut[]): Cut[] {
  const others = cur.filter((c) => c.kind !== "silence");
  return [...others, ...silence];
}

function mergeByLabel(cur: Cut[], incoming: Cut[]): Cut[] {
  // replace cuts with same label prefix (avoid duplicates on re-detection)
  const labels = new Set(incoming.map((c) => c.label));
  const kept = cur.filter((c) => !labels.has(c.label));
  return [...kept, ...incoming];
}

function mergedForExport(cuts: Cut[]): { start: number; end: number }[] {
  const active = cuts.filter((c) => !c.disabled).sort((a, b) => a.start - b.start);
  const out: { start: number; end: number }[] = [];
  for (const c of active) {
    const last = out[out.length - 1];
    if (last && c.start <= last.end + 0.04) last.end = Math.max(last.end, c.end);
    else out.push({ start: c.start, end: c.end });
  }
  return out;
}

function downloadBlob(blob: Blob, name: string): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

function probeVideoAspect(file: File): Promise<VideoAspect> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    v.preload = "metadata";
    const done = (a: VideoAspect) => {
      v.removeAttribute("src");
      v.load();
      URL.revokeObjectURL(url);
      resolve(a);
    };
    const timer = setTimeout(() => done("portrait"), 2500);
    v.onloadedmetadata = () => {
      clearTimeout(timer);
      if (v.videoWidth > 0 && v.videoHeight > 0) {
        const r = v.videoWidth / v.videoHeight;
        if (r > 1.15) return done("landscape");
        if (r < 0.85) return done("portrait");
        return done("square");
      }
      done("portrait");
    };
    v.onerror = () => {
      clearTimeout(timer);
      done("portrait");
    };
    v.src = url;
  });
}

function probeVideoOrientation(file: File): Promise<"portrait" | "landscape"> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    v.preload = "metadata";
    const done = (o: "portrait" | "landscape") => {
      v.removeAttribute("src");
      v.load();
      URL.revokeObjectURL(url);
      resolve(o);
    };
    const timer = setTimeout(() => done("portrait"), 2500);
    v.onloadedmetadata = () => {
      clearTimeout(timer);
      done(v.videoHeight > v.videoWidth ? "portrait" : "landscape");
    };
    v.onerror = () => {
      clearTimeout(timer);
      done("portrait");
    };
    v.src = url;
  });
}