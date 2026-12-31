"use client";

/* Center Video Preview Pane (Sprint 1C):
   - CRITICAL FIX: reads real videoWidth / videoHeight AND container (stageW, stageH)
     via ResizeObserver so 9:16 vertical Reels, 1:1, 16:9, and Original frames ALWAYS
     render 100% uncropped top-to-bottom without clipping when splitters resize.
   - Single clean playback bar with Play/Pause, timecode, single Before/After toggle & Safe Zone toggle
   - Flashing corner pill ("⚡ Skipped silence") whenever After playback jumps over a cut
   - 1:1 Retention Overlay Preview synced with editable s.zoomPoints */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useStudio } from "./StudioApp";
import { keepSegments, mergeCuts } from "@/lib/cuts";
import { fmtTime, clampCaptionPos, normalizeCaptionPos } from "@/lib/types";
import type { BrollClip } from "@/lib/types";
import {
  buildZoomEvents,
  captionFontFamily,
  computeActiveBgBlurPx,
  evaluateZoomScale,
  getActiveHookText,
  getVideoEnhanceCssFilter,
  isTwoPersonWideShot,
  renderCaptionTemplateOnCanvas,
  resolveActiveCaption,
} from "@/lib/overlayRenderer";
import {
  getActiveStampShake,
  getMotionGraphicBounds,
  hasActiveBehindWaveMotion,
  renderBehindWaveOnCanvas,
  renderMotionGraphicsOnCanvas,
  resolveMotionDisplayMode,
} from "@/lib/motionGraphics";
import { evaluateCameraKeyframe } from "@/lib/cameraKeyframes";
import { applyVideoEffectsOnCanvas, getEffectZoomScale } from "@/lib/effects";
import { getCameraTransformAtTime } from "@/lib/virtualCam";
import {
  getSpeakerCropRectForSpotlight,
  segmentPersonCutout,
  segmentSingleSpeakerFrozenCutout,
} from "@/lib/personSegmentation";
import { DUCK_GAIN, loadMoodMusicBuffer, playPreviewSfx } from "@/lib/audioStudio";
import { buildSfxEvents } from "@/lib/sfxEngine";
import StudioContextMenu from "./StudioContextMenu";

export default function StudioPlayer() {
  const {
    s,
    videoRef,
    seek,
    togglePlay,
    togglePreviewCuts,
    setSettings,
    setCaptionsOn,
    addMotionGraphicAt,
    setBrollMediaStatus,
    setSelectedMotionId,
    updateMotionGraphic,
    setActiveStep,
    setPlaying,
    setCurrentTime,
    getCustomMusicBuffer,
    swapCameraSides,
  } = useStudio();
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const fittedBoxRef = useRef<HTMLDivElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef(0);
  const lastUpdate = useRef(0);
  const playheadTimeRef = useRef(s.currentTime);
  const lastZoomIdxRef = useRef<number>(-1);
  const skipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const personCutoutRef = useRef<HTMLCanvasElement | null>(null);
  const lastSegTimeRef = useRef<number>(0);
  const lastSegMsRef = useRef<number>(0);
  const segInFlightRef = useRef<boolean>(false);
  const voiceChainRef = useRef<{
    ctx: AudioContext;
    hpf: BiquadFilterNode;
    low: BiquadFilterNode;
    mud: BiquadFilterNode;
    pres: BiquadFilterNode;
    air: BiquadFilterNode;
    comp: DynamicsCompressorNode;
    analyser: AnalyserNode;
  } | null>(null);
  const liveMusicRef = useRef<{
    src: AudioBufferSourceNode | null;
    gain: GainNode | null;
    trackId: string;
  }>({ src: null, gain: null, trackId: "none" });
  const analyserBufRef = useRef<Float32Array<ArrayBuffer> | null>(null);
  const dragStateRef = useRef<{ type: "motion"; id: string; moved: boolean } | { type: "caption"; moved: boolean } | null>(null);
  const didDragRef = useRef(false);
  const [dragLabel, setDragLabel] = useState<string | null>(null);
  const [hoverCursor, setHoverCursor] = useState<"default" | "grab" | "grabbing">("default");
  const [skipFlashLabel, setSkipFlashLabel] = useState<string | null>(null);
  const [naturalDims, setNaturalDims] = useState<{ w: number; h: number }>({ w: 16, h: 9 });
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 640, h: 360 });

  const merged = useMemo(() => mergeCuts(s.cuts), [s.cuts]);
  const keeps = useMemo(() => keepSegments(s.cuts, s.duration), [s.cuts, s.duration]);

  const zoomEvents = useMemo(
    () => buildZoomEvents(s.settings, s.zoomPoints, keeps),
    [s.settings, s.zoomPoints, keeps]
  );

  const mergedRef = useRef(merged);
  const keepsRef = useRef(keeps);
  const previewCutsRef = useRef(s.previewCuts);
  const durationRef = useRef(s.duration);
  const virtualCamEnabledRef = useRef(s.virtualCamEnabled);
  const cameraSegmentsRef = useRef(s.cameraSegments);
  const naturalDimsRef = useRef(naturalDims);
  const fittedBoxRefSize = useRef({ w: 640, h: 360 });
  const zoomEventsRef = useRef(zoomEvents);
  const videoEffectsRef = useRef(s.videoEffects);
  const effectsEnabledRef = useRef(s.effectsEnabled);
  const motionGraphicsRef = useRef(s.motionGraphics);
  const bgBlurModeRef = useRef(s.settings.bgBlurMode);
  const videoEnhanceModeRef = useRef(s.settings.videoEnhanceMode);
  const faceProfileRef = useRef(s.faceProfile);
  const playingRef = useRef(s.playing);
  const reframeOffsetXRef = useRef(s.settings.reframeOffsetX);
  const drawOverlayRef = useRef<(timeOverride?: number) => void>(() => undefined);

  mergedRef.current = merged;
  keepsRef.current = keeps;
  previewCutsRef.current = s.previewCuts;
  durationRef.current = s.duration;
  virtualCamEnabledRef.current = s.virtualCamEnabled;
  cameraSegmentsRef.current = s.cameraSegments;
  naturalDimsRef.current = naturalDims;
  zoomEventsRef.current = zoomEvents;
  videoEffectsRef.current = s.videoEffects;
  effectsEnabledRef.current = s.effectsEnabled;
  motionGraphicsRef.current = s.motionGraphics;
  bgBlurModeRef.current = s.settings.bgBlurMode;
  videoEnhanceModeRef.current = s.settings.videoEnhanceMode;
  faceProfileRef.current = s.faceProfile;
  playingRef.current = s.playing;
  reframeOffsetXRef.current = s.settings.reframeOffsetX;

  useEffect(() => {
    return () => {
      if (skipTimerRef.current) clearTimeout(skipTimerRef.current);
    };
  }, []);

  // Measure available preview stage pixels so ANY aspect ratio (9:16, 1:1, 16:9, original)
  // always fits 100% uncropped with smooth resizing when dragging splitters.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const pad = 16;
      setStageSize({
        w: Math.max(120, Math.floor(r.width - pad)),
        h: Math.max(120, Math.floor(r.height - pad)),
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const flashSkip = (kind: string) => {
    const label =
      kind === "silence"
        ? "Skipped silence"
        : kind === "filler"
          ? "Skipped filler"
          : kind === "retake"
            ? "Skipped retake"
            : "Skipped cut";
    setSkipFlashLabel(label);
    if (skipTimerRef.current) clearTimeout(skipTimerRef.current);
    skipTimerRef.current = setTimeout(() => setSkipFlashLabel(null), 900);
  };

  // Capture real video dimensions (videoWidth / videoHeight) & duration on load
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const syncMeta = () => {
      if (v.videoWidth > 0 && v.videoHeight > 0) {
        setNaturalDims({ w: v.videoWidth, h: v.videoHeight });
      }
      if (v.duration && isFinite(v.duration)) {
        setCurrentTime(v.currentTime);
        window.dispatchEvent(new CustomEvent("zerocut:duration", { detail: v.duration }));
      }
    };
    if (v.readyState >= 1) syncMeta();
    v.addEventListener("loadedmetadata", syncMeta);
    v.addEventListener("resize", syncMeta);
    return () => {
      v.removeEventListener("loadedmetadata", syncMeta);
      v.removeEventListener("resize", syncMeta);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.videoUrl]);

  // Apply exact Virtual 3-Cam / zoom / punch_zoom transform directly to <video> DOM node (zero React lag/overwrite)
  const applyVideoTransform = useCallback((t: number) => {
    const v = videoRef.current;
    if (!v) return;
    try {
      const nat = naturalDimsRef.current;
      const box = fittedBoxRefSize.current;
      const efZoom = previewCutsRef.current
        ? getEffectZoomScale(videoEffectsRef.current, t, effectsEnabledRef.current)
        : 1;
      const shake = previewCutsRef.current
        ? getActiveStampShake(motionGraphicsRef.current, t)
        : { x: 0, y: 0, rot: 0 };
      const kf = previewCutsRef.current
        ? evaluateCameraKeyframe(t, {
            cameraSegments: cameraSegmentsRef.current,
            motionGraphics: motionGraphicsRef.current,
            enableHookPush: true,
            enableBreathing: true,
          })
        : { scale: 1, panX: 0, panY: 0, focusRackBlur: 0 };
      const bgBlurPx =
        previewCutsRef.current && !isTwoPersonWideShot(t, cameraSegmentsRef.current, faceProfileRef.current)
          ? computeActiveBgBlurPx(bgBlurModeRef.current, t, motionGraphicsRef.current)
          : 0;
      const hasCutout = Boolean(personCutoutRef.current && personCutoutRef.current.width > 0);
      const baseFilter = getVideoEnhanceCssFilter(videoEnhanceModeRef.current);
      const blurVal = hasCutout && bgBlurPx > 0.25 ? bgBlurPx : kf.focusRackBlur;
      const filterParts: string[] = [];
      if (baseFilter !== "none") filterParts.push(baseFilter);
      if (blurVal > 0.25) filterParts.push(`blur(${blurVal.toFixed(1)}px)`);
      v.style.filter = filterParts.length > 0 ? filterParts.join(" ") : "none";

      if (previewCutsRef.current && virtualCamEnabledRef.current && cameraSegmentsRef.current.length > 0) {
        const cam = getCameraTransformAtTime(t, cameraSegmentsRef.current, nat.w, nat.h, box.w, box.h);
        v.style.objectPosition = "50% 50%";
        v.style.transformOrigin = "center center";
        const totalScale = cam.scale * efZoom * (1 + Math.max(0, kf.scale - 1) * 0.45);
        const tx = cam.translateXPercent + kf.panX * 100 + (shake.x / Math.max(1, box.w)) * 100;
        const ty = cam.translateYPercent + kf.panY * 100 + (shake.y / Math.max(1, box.h)) * 100;
        v.style.transform = `translate3d(${tx.toFixed(3)}%, ${ty.toFixed(3)}%, 0) scale(${totalScale.toFixed(4)}) rotate(${shake.rot.toFixed(4)}rad)`;
      } else {
        const objPos = Math.round(50 + Math.max(-1, Math.min(1, reframeOffsetXRef.current)) * 50);
        let outT = 0;
        const curKeeps = keepsRef.current;
        for (const k of curKeeps) {
          if (k.end <= t) outT += k.end - k.start;
          else if (k.start < t) outT += t - k.start;
          else break;
        }
        const zs = (previewCutsRef.current ? Math.max(evaluateZoomScale(outT, zoomEventsRef.current), kf.scale) : 1) * efZoom;
        const tx = kf.panX * 100 + (shake.x / Math.max(1, box.w)) * 100;
        const ty = kf.panY * 100 + (shake.y / Math.max(1, box.h)) * 100;
        v.style.objectPosition = `${objPos}% 50%`;
        v.style.transformOrigin = "center center";
        v.style.transform =
          zs > 1.001 || Math.abs(tx) > 0.05 || Math.abs(ty) > 0.05 || Math.abs(shake.rot) > 0.0001
            ? `translate3d(${tx.toFixed(3)}%, ${ty.toFixed(3)}%, 0) scale(${zs.toFixed(4)}) rotate(${shake.rot.toFixed(4)}rad)`
            : "none";
      }
    } catch {
      /* never stall playback loop */
    }
  }, [videoRef]);

  // Bulletproof single rAF playback loop: reschedules in `finally` so NOTHING can ever freeze playback
  useEffect(() => {
    let alive = true;
    const loop = () => {
      if (!alive) return;
      try {
        const v = videoRef.current;
        if (v) {
          if (!v.paused && !v.ended) {
            if (!playingRef.current) setPlaying(true);
            const t = v.currentTime;
            const dur = isFinite(v.duration) && v.duration > 0 ? v.duration : durationRef.current;
            if (previewCutsRef.current && dur > 0 && !v.seeking) {
              const curMerged = mergedRef.current;
              const curKeeps = keepsRef.current;
              if (curKeeps.length > 0) {
                for (let i = 0; i < curMerged.length; i++) {
                  const c = curMerged[i];
                  if (c.end > c.start && t >= c.start && t < c.end - 0.01) {
                    const target = Math.min(dur, c.end + 0.005);
                    if (target >= curKeeps[curKeeps.length - 1].end) {
                      v.pause();
                      v.currentTime = Math.min(dur, curKeeps[curKeeps.length - 1].end);
                      setPlaying(false);
                    } else {
                      v.currentTime = target;
                    }
                    flashSkip(c.kind);
                    break;
                  }
                  if (c.start > t) break;
                }
              }
            }
            playheadTimeRef.current = t;
            const now = performance.now();
            // Throttle React UI playhead/timeline state to ~15fps (66ms); Canvas paints at full 60fps below
            if (now - lastUpdate.current >= 66) {
              lastUpdate.current = now;
              setCurrentTime(Math.min(dur || t, t));
            }
            // Keep overlay canvas gliding at 60fps during active playback
            drawOverlayRef.current(playheadTimeRef.current);
          } else if (playingRef.current) {
            setPlaying(false);
          }
          applyVideoTransform(v.currentTime);
        }
      } catch {
        /* swallow transient render/seek error so loop never dies */
      } finally {
        if (alive) rafRef.current = requestAnimationFrame(loop);
      }
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => {
      alive = false;
      cancelAnimationFrame(rafRef.current);
    };
  }, [setCurrentTime, setPlaying, videoRef, applyVideoTransform]);

  const outputTime = useMemo(() => {
    let acc = 0;
    for (const k of keeps) {
      if (k.end <= s.currentTime) acc += k.end - k.start;
      else if (k.start < s.currentTime) acc += s.currentTime - k.start;
      else break;
    }
    return acc;
  }, [keeps, s.currentTime]);

  const outputTotal = useMemo(
    () => keeps.reduce((a, k) => a + (k.end - k.start), 0),
    [keeps]
  );

  const activeZoomScale = useMemo(
    () => (s.previewCuts ? evaluateZoomScale(outputTime, zoomEvents) : 1),
    [s.previewCuts, outputTime, zoomEvents]
  );

  const sfxEvents = useMemo(
    () =>
      buildSfxEvents({
        settings: s.settings,
        keeps,
        zoomEvents,
        motionGraphics: s.motionGraphics,
        brollClips: s.brollEnabled ? s.brollClips : [],
        videoEffects: s.effectsEnabled ? s.videoEffects : [],
        hasHook: Boolean(s.settings.hookEnabled && (s.settings.hookText || s.aiBlueprint?.hook_text)),
      }),
    [
      s.settings,
      keeps,
      zoomEvents,
      s.motionGraphics,
      s.brollEnabled,
      s.brollClips,
      s.effectsEnabled,
      s.videoEffects,
      s.aiBlueprint?.hook_text,
    ]
  );

  useEffect(() => {
    if (!s.playing || !s.previewCuts || !s.settings.sfxEnabled) {
      lastZoomIdxRef.current = -1;
      return;
    }
    const idx = sfxEvents.findIndex(
      (ev) => outputTime >= ev.time && outputTime < ev.time + 0.16
    );
    if (idx >= 0 && idx !== lastZoomIdxRef.current) {
      lastZoomIdxRef.current = idx;
      const ev = sfxEvents[idx];
      playPreviewSfx(ev.kind, s.settings.sfxVolume * (ev.gain ?? 1));
    } else if (idx < 0) {
      lastZoomIdxRef.current = -1;
    }
  }, [s.playing, s.previewCuts, s.settings.sfxEnabled, s.settings.sfxVolume, outputTime, sfxEvents]);

  const activeCaption = useMemo(
    () => (s.captionsOn ? resolveActiveCaption(s.currentTime, s.captions) : null),
    [s.captionsOn, s.captions, s.currentTime]
  );

  const activeHook = useMemo(
    () => (s.previewCuts ? getActiveHookText(outputTime, s.settings, s.aiBlueprint?.hook_text) : null),
    [s.previewCuts, outputTime, s.settings, s.aiBlueprint?.hook_text]
  );

  const nearbyBrolls = useMemo(
    () =>
      s.previewCuts && s.brollEnabled
        ? s.brollClips.filter(
            (b) => Boolean(b.url) && s.currentTime >= b.start - 3.2 && s.currentTime <= b.end + 0.4
          )
        : [],
    [s.previewCuts, s.brollEnabled, s.brollClips, s.currentTime]
  );

  const isTwoSpeakerCamActive =
    s.virtualCamEnabled &&
    ((s.faceProfile?.speakerCount ?? 0) >= 2 ||
      s.cameraSegments.some((c) => c.angle === "speaker_left" || c.angle === "speaker_right"));

  const jump = (dir: 1 | -1) => {
    const t = videoRef.current?.currentTime ?? 0;
    if (dir === 1) {
      const c = merged.find((cc) => cc.start > t + 0.05);
      if (c) seek(c.start);
    } else {
      for (let i = merged.length - 1; i >= 0; i--) {
        if (merged[i].end < t - 0.05) {
          seek(merged[i].start);
          break;
        }
      }
    }
  };

  // Exact aspect-ratio fitted preview box inside stageSize (ZERO clipping top/bottom or sides)
  const fittedBox = useMemo(() => {
    const naturalRatio = naturalDims.w / Math.max(1, naturalDims.h);
    const targetRatio =
      s.settings.ratio === "9:16"
        ? 9 / 16
        : s.settings.ratio === "1:1"
          ? 1
          : s.settings.ratio === "16:9"
            ? 16 / 9
            : naturalRatio;

    let w = stageSize.w;
    let h = w / targetRatio;
    if (h > stageSize.h) {
      h = stageSize.h;
      w = h * targetRatio;
    }
    return { w: Math.max(100, Math.floor(w)), h: Math.max(100, Math.floor(h)) };
  }, [naturalDims, s.settings.ratio, stageSize]);

  const useVirtualCam =
    s.previewCuts && s.virtualCamEnabled && s.cameraSegments.length > 0;

  const camTransform = useMemo(
    () =>
      useVirtualCam
        ? getCameraTransformAtTime(
            s.currentTime,
            s.cameraSegments,
            naturalDims.w,
            naturalDims.h,
            fittedBox.w,
            fittedBox.h
          )
        : null,
    [useVirtualCam, s.currentTime, s.cameraSegments, naturalDims.w, naturalDims.h, fittedBox.w, fittedBox.h]
  );

  // Real-time Broadcast Voice DSP node chain matching enhanceVoicePcm() for live Studio preview parity
  const applyLiveVoiceParams = useCallback(
    (
      enabled: boolean,
      strength: "natural" | "podcast_pro" = "podcast_pro",
      noiseRemoval = true
    ) => {
      const chain = voiceChainRef.current;
      if (!chain) return;
      const now = chain.ctx.currentTime;
      if (!enabled) {
        chain.hpf.frequency.setTargetAtTime(10, now, 0.02);
        chain.low.gain.setTargetAtTime(0, now, 0.02);
        chain.mud.gain.setTargetAtTime(0, now, 0.02);
        chain.pres.gain.setTargetAtTime(0, now, 0.02);
        chain.air.gain.setTargetAtTime(0, now, 0.02);
        chain.comp.ratio.setTargetAtTime(1, now, 0.02);
        return;
      }
      const sc = strength === "podcast_pro" ? 1 : 0.6;
      // Auto Noise Removal tightens sub-rumble roll-off + low-level clarity live during playback
      chain.hpf.frequency.setTargetAtTime(noiseRemoval ? 105 : 80, now, 0.02);
      chain.low.gain.setTargetAtTime(1.8 * sc, now, 0.02);
      chain.mud.gain.setTargetAtTime((noiseRemoval ? -4.2 : -2.6) * sc, now, 0.02);
      chain.pres.gain.setTargetAtTime(3.0 * sc, now, 0.02);
      chain.air.gain.setTargetAtTime(1.5 * sc, now, 0.02);
      chain.comp.threshold.setTargetAtTime(strength === "podcast_pro" ? -18 : -15, now, 0.02);
      chain.comp.ratio.setTargetAtTime(strength === "podcast_pro" ? 3.2 : 2.2, now, 0.02);
    },
    []
  );

  const ensureLiveVoiceChain = useCallback(() => {
    const el = videoRef.current;
    if (!el || typeof window === "undefined") return;
    if (!voiceChainRef.current) {
      try {
        const AC: typeof AudioContext =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AC();
        const src = ctx.createMediaElementSource(el);
        const hpf = ctx.createBiquadFilter();
        hpf.type = "highpass";
        hpf.frequency.value = 85;
        hpf.Q.value = 0.707;
        const low = ctx.createBiquadFilter();
        low.type = "peaking";
        low.frequency.value = 150;
        low.Q.value = 0.9;
        const mud = ctx.createBiquadFilter();
        mud.type = "peaking";
        mud.frequency.value = 360;
        mud.Q.value = 1.2;
        const pres = ctx.createBiquadFilter();
        pres.type = "peaking";
        pres.frequency.value = 3200;
        pres.Q.value = 1.0;
        const air = ctx.createBiquadFilter();
        air.type = "highshelf";
        air.frequency.value = 9500;
        const comp = ctx.createDynamicsCompressor();
        comp.attack.value = 0.008;
        comp.release.value = 0.14;
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(hpf);
        hpf.connect(low);
        low.connect(mud);
        mud.connect(pres);
        pres.connect(air);
        air.connect(comp);
        comp.connect(analyser);
        analyser.connect(ctx.destination);
        voiceChainRef.current = { ctx, hpf, low, mud, pres, air, comp, analyser };
      } catch {
        return;
      }
    }
    if (voiceChainRef.current.ctx.state === "suspended") {
      void voiceChainRef.current.ctx.resume();
    }
    applyLiveVoiceParams(
      s.settings.voicePolish,
      s.settings.voiceEnhanceStrength ?? "podcast_pro",
      s.settings.autoNoiseRemoval !== false
    );
  }, [
    videoRef,
    applyLiveVoiceParams,
    s.settings.voicePolish,
    s.settings.voiceEnhanceStrength,
    s.settings.autoNoiseRemoval,
  ]);

  useEffect(() => {
    applyLiveVoiceParams(
      s.settings.voicePolish,
      s.settings.voiceEnhanceStrength ?? "podcast_pro",
      s.settings.autoNoiseRemoval !== false
    );
  }, [
    applyLiveVoiceParams,
    s.settings.voicePolish,
    s.settings.voiceEnhanceStrength,
    s.settings.autoNoiseRemoval,
  ]);

  // Live looping background mood music synced to playback + real-time -22 dB auto-ducking
  useEffect(() => {
    const stopMusic = () => {
      if (liveMusicRef.current.src) {
        try {
          liveMusicRef.current.src.stop();
        } catch {
          /* already stopped */
        }
        try {
          liveMusicRef.current.src.disconnect();
        } catch {
          /* ignore */
        }
        liveMusicRef.current.src = null;
      }
      if (liveMusicRef.current.gain) {
        try {
          liveMusicRef.current.gain.disconnect();
        } catch {
          /* ignore */
        }
        liveMusicRef.current.gain = null;
      }
      liveMusicRef.current.trackId = "none";
    };

    if (!s.playing || s.settings.musicTrackId === "none" || s.settings.musicVolume <= 0.005) {
      stopMusic();
      return;
    }

    let cancelled = false;
    let duckTimer: ReturnType<typeof setInterval> | null = null;
    void (async () => {
      ensureLiveVoiceChain();
      const chain = voiceChainRef.current;
      if (!chain || cancelled) return;
      if (chain.ctx.state === "suspended") {
        await chain.ctx.resume().catch(() => undefined);
      }
      const buf = await loadMoodMusicBuffer(
        s.settings.musicTrackId,
        getCustomMusicBuffer(),
        s.duration || 30,
        chain.ctx.sampleRate
      );
      if (!buf || cancelled) return;

      stopMusic();
      const src = chain.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const gain = chain.ctx.createGain();
      const baseGain = Math.max(0, Math.min(1, s.settings.musicVolume)) * 0.45;
      gain.gain.value = baseGain;
      src.connect(gain);
      gain.connect(chain.ctx.destination);
      src.start(0);
      liveMusicRef.current = { src, gain, trackId: s.settings.musicTrackId };

      duckTimer = setInterval(() => {
        const gNode = liveMusicRef.current.gain;
        const activeChain = voiceChainRef.current;
        if (!gNode || !activeChain) return;
        const base = Math.max(0, Math.min(1, s.settings.musicVolume)) * 0.45;
        if (!s.settings.autoDucking) {
          gNode.gain.setTargetAtTime(base, activeChain.ctx.currentTime, 0.06);
          return;
        }
        if (!analyserBufRef.current || analyserBufRef.current.length !== activeChain.analyser.fftSize) {
          analyserBufRef.current = new Float32Array(new ArrayBuffer(activeChain.analyser.fftSize * 4));
        }
        activeChain.analyser.getFloatTimeDomainData(analyserBufRef.current);
        let sum = 0;
        for (let i = 0; i < analyserBufRef.current.length; i++) {
          const v = analyserBufRef.current[i];
          sum += v * v;
        }
        const rms = Math.sqrt(sum / analyserBufRef.current.length);
        const target = rms >= 0.02 ? base * DUCK_GAIN : base;
        gNode.gain.setTargetAtTime(target, activeChain.ctx.currentTime, rms >= 0.02 ? 0.04 : 0.18);
      }, 90);
    })();

    return () => {
      cancelled = true;
      if (duckTimer) clearInterval(duckTimer);
      stopMusic();
    };
  }, [
    s.playing,
    s.settings.musicTrackId,
    s.settings.musicVolume,
    s.settings.autoDucking,
    s.customMusicName,
    getCustomMusicBuffer,
    s.duration,
    ensureLiveVoiceChain,
  ]);

  const showWatermark = !s.settings.hideWatermark;
  const isCropping = s.settings.ratio !== "original" || useVirtualCam;
  fittedBoxRefSize.current = fittedBox;
  const effectiveRatio =
    s.settings.ratio === "original" && naturalDims.h > naturalDims.w ? "9:16" : s.settings.ratio;

  // Deterministic 1:1 HiDPI Canvas overlay draw (identical renderers to WebCodecs MP4 export)
  const drawOverlay = useCallback(
    (timeOverride?: number) => {
      const canvas = overlayCanvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = fittedBox.w;
      const H = fittedBox.h;
      const targetW = Math.round(W * dpr);
      const targetH = Math.round(H * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);

      const v = videoRef.current;
      const realVideoDur = v && isFinite(v.duration) && v.duration > 0 ? v.duration : durationRef.current || Infinity;
      const t = Math.max(0, Math.min(realVideoDur, timeOverride ?? s.currentTime));
      const atOrPastEnd = isFinite(realVideoDur) && t >= realVideoDur - 0.02;
      const wideTwoPerson = isTwoPersonWideShot(t, s.cameraSegments, s.faceProfile);
      const activeCamSeg = s.cameraSegments.find((c) => t >= c.start && t < c.end);
      const activeSpeakerAngle = activeCamSeg?.angle ?? null;
      const activeSpotlight =
        s.previewCuts && !atOrPastEnd && !wideTwoPerson
          ? s.motionGraphics.find(
              (m) => t >= m.start && t <= m.end && resolveMotionDisplayMode(m) === "spotlight"
            )
          : undefined;
      const needsDepthCutout =
        !atOrPastEnd && !wideTwoPerson && s.captionsOn && s.captionTemplateId === "depth_behind";
      const needsBehindWave =
        !atOrPastEnd && !wideTwoPerson && s.previewCuts && hasActiveBehindWaveMotion(s.motionGraphics, t);
      const bgBlurPx =
        s.previewCuts && !atOrPastEnd && !wideTwoPerson
          ? computeActiveBgBlurPx(s.settings.bgBlurMode, t, s.motionGraphics)
          : 0;
      const needsBokehCutout = bgBlurPx > 0.25;

      // 1) Frozen SINGLE-speaker cutout for Spotlight (cached per card ID -> ZERO lag, ZERO 2nd person!)
      if (activeSpotlight && v && v.readyState >= 2) {
        const focusSide =
          activeSpotlight.focusSide ??
          (s.faceProfile && s.faceProfile.speakerCount >= 2 ? "left" : "center");
        const crop = getSpeakerCropRectForSpotlight(
          focusSide,
          v.videoWidth || naturalDims.w,
          v.videoHeight || naturalDims.h,
          s.faceProfile
        );
        if (!segInFlightRef.current) {
          segInFlightRef.current = true;
          void segmentSingleSpeakerFrozenCutout(v, crop, `preview-${activeSpotlight.id}`)
            .then((cutout) => {
              if (cutout) personCutoutRef.current = cutout;
            })
            .finally(() => {
              segInFlightRef.current = false;
            });
        }
      } else if ((needsDepthCutout || needsBehindWave || needsBokehCutout) && v && v.readyState >= 2) {
        // 2) Live Behind-Speaker depth segmentation (depth captions OR behind_wave OR DSLR bokeh): throttled non-blocking >=160ms
        const now = performance.now();
        const minGap = lastSegMsRef.current > 45 ? 240 : 160;
        if (!segInFlightRef.current && now - lastSegTimeRef.current >= minGap) {
          segInFlightRef.current = true;
          lastSegTimeRef.current = now;
          const t0 = performance.now();
          const liveCam =
            s.previewCuts && s.virtualCamEnabled && s.cameraSegments.length > 0
              ? getCameraTransformAtTime(t, s.cameraSegments, v.videoWidth || naturalDims.w, v.videoHeight || naturalDims.h, W, H)
              : null;
          const crop = liveCam
            ? { sx: liveCam.sx, sy: liveCam.sy, sw: liveCam.sw, sh: liveCam.sh }
            : undefined;
          void segmentPersonCutout(v, W, H, crop)
            .then((cutout) => {
              lastSegMsRef.current = performance.now() - t0;
              if (cutout) personCutoutRef.current = cutout;
            })
            .finally(() => {
              segInFlightRef.current = false;
            });
        }
      }
      const activeCutout = activeSpotlight || needsDepthCutout || needsBehindWave || needsBokehCutout ? personCutoutRef.current : null;

      // 0a) Studio Backdrop / DSLR Bokeh sharp foreground speaker cutout layer
      if (needsBokehCutout && activeCutout && activeCutout.width > 0 && !needsBehindWave) {
        if ((s.settings.bgBlurMode ?? "smart_beats") === "studio_backdrop") {
          const bgGrad = ctx.createRadialGradient(W * 0.5, H * 0.35, W * 0.05, W * 0.5, H * 0.5, Math.max(W, H) * 0.78);
          bgGrad.addColorStop(0, "#262834");
          bgGrad.addColorStop(1, "#0D0E12");
          ctx.fillStyle = bgGrad;
          ctx.fillRect(0, 0, W, H);
        }
        ctx.drawImage(activeCutout, 0, 0, W, H);
      }

      // 0) Behind-Speaker Depth Layer (Video -> Wave / Giant Word -> Foreground Person Cutout)
      if (needsBehindWave) {
        try {
          const hasCutout = Boolean(activeCutout && activeCutout.width > 0);
          renderBehindWaveOnCanvas(ctx, W, H, t, s.motionGraphics, s.motionAccentColor, hasCutout);
          if (hasCutout && activeCutout) {
            ctx.drawImage(activeCutout, 0, 0, W, H);
          }
        } catch {
          /* never stall overlay */
        }
      }

      // 0b) Deterministic AI Video Effects & Transitions (flash, film burn, whip, vignette, rgb snap)
      if (s.previewCuts && s.effectsEnabled && s.videoEffects.length > 0) {
        try {
          applyVideoEffectsOnCanvas(ctx, W, H, t, s.videoEffects, true);
        } catch {
          /* never stall overlay */
        }
      }

      // 1) Foreground Motion Graphics Layer (face-safe, speaker-aware split, clamped to video duration)
      if (!atOrPastEnd && s.previewCuts && s.motionGraphics.length > 0) {
        renderMotionGraphicsOnCanvas(
          ctx,
          W,
          H,
          t,
          s.motionGraphics,
          s.selectedMotionId,
          activeCutout,
          s.motionAccentColor,
          s.faceProfile,
          activeSpeakerAngle
        );
      }

      // 2) 12-Template Semantic Kinetic Captions (with animations + Behind-Speaker depth cutout)
      if (s.captionsOn) {
        const cap = resolveActiveCaption(t, s.captions, effectiveRatio);
        if (cap) {
          renderCaptionTemplateOnCanvas(ctx, W, H, {
            words: cap.words,
            activeWordIndex: cap.activeWordIndex,
            wordElapsed: Math.max(0, t - (cap.words[cap.activeWordIndex]?.start ?? t)),
            cueElapsed: Math.max(0, t - cap.cue.start),
            templateId: s.captionTemplateId,
            animationStyle: s.settings.captionAnimationStyle ?? "spring_pop",
            pos: s.settings.captionPos,
            sizePct: s.settings.captionSize,
            accent: s.settings.brandAccent,
            weightPref: s.settings.brandFontWeight,
            ratio: effectiveRatio,
            emphasisWords: s.emphasisWords,
            personCutoutCanvas: s.captionTemplateId === "depth_behind" ? activeCutout : null,
          });
        }
      }
    },
    [
      fittedBox.w,
      fittedBox.h,
      s.currentTime,
      s.previewCuts,
      s.motionGraphics,
      s.motionAccentColor,
      s.videoEffects,
      s.effectsEnabled,
      s.selectedMotionId,
      s.faceProfile,
      s.virtualCamEnabled,
      s.cameraSegments,
      s.captionsOn,
      s.captions,
      s.captionTemplateId,
      s.settings.captionAnimationStyle,
      s.settings.captionPos,
      s.settings.captionSize,
      s.settings.brandAccent,
      s.settings.brandFontWeight,
      s.emphasisWords,
      s.settings.bgBlurMode,
      effectiveRatio,
      naturalDims.w,
      naturalDims.h,
      videoRef,
    ]
  );

  // Keep latest drawOverlay accessible inside the single non-restarting playback rAF loop
  drawOverlayRef.current = drawOverlay;

  // Redraw immediately when state/playhead/size changes while paused
  useEffect(() => {
    try {
      drawOverlay();
    } catch {
      /* ignore transient overlay error */
    }
  }, [drawOverlay]);

  // Convert client pointer position accurately into logical fitted-canvas coordinates
  const toCanvasPoint = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } | null => {
      const el = overlayCanvasRef.current ?? fittedBoxRef.current;
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      return {
        x: ((clientX - rect.left) / rect.width) * fittedBox.w,
        y: ((clientY - rect.top) / rect.height) * fittedBox.h,
      };
    },
    [fittedBox.w, fittedBox.h]
  );

  // Hit-test topmost active motion graphic first using single-source-of-truth bounds (+12px margin)
  const hitTestOverlay = useCallback(
    (px: number, py: number): { type: "motion"; id: string } | { type: "caption" } | null => {
      const MARGIN = 12;
      if (s.previewCuts) {
        for (let i = s.motionGraphics.length - 1; i >= 0; i--) {
          const m = s.motionGraphics[i];
          if (s.currentTime < m.start || s.currentTime > m.end) continue;
          if (resolveMotionDisplayMode(m) !== "overlay") continue;
          const r = getMotionGraphicBounds(m, fittedBox.w, fittedBox.h);
          if (
            px >= r.x - MARGIN &&
            px <= r.x + r.w + MARGIN &&
            py >= r.y - MARGIN &&
            py <= r.y + r.h + MARGIN
          ) {
            return { type: "motion", id: m.id };
          }
        }
      }
      if (s.captionsOn && activeCaption) {
        const anchor = normalizeCaptionPos(s.settings.captionPos);
        const cx = anchor.x * fittedBox.w;
        const cy = anchor.y * fittedBox.h;
        const halfW = fittedBox.w * 0.44;
        const halfH = Math.max(38, fittedBox.h * 0.13);
        if (Math.abs(px - cx) <= halfW && Math.abs(py - cy) <= halfH) {
          return { type: "caption" };
        }
      }
      return null;
    },
    [s.previewCuts, s.motionGraphics, s.currentTime, s.captionsOn, s.settings.captionPos, activeCaption, fittedBox.w, fittedBox.h]
  );

  // Interactive pointer hit-testing for dragging BOTH Motion Graphics & Captions on the canvas
  const updateDragAt = useCallback(
    (clientX: number, clientY: number) => {
      const drag = dragStateRef.current;
      const pt = toCanvasPoint(clientX, clientY);
      if (!drag || !pt || fittedBox.w <= 0 || fittedBox.h <= 0) return;
      const nx = pt.x / fittedBox.w;
      const ny = pt.y / fittedBox.h;
      if (drag.type === "motion") {
        const cx = Math.max(0.12, Math.min(0.88, nx));
        const cy = Math.max(0.12, Math.min(0.88, ny));
        updateMotionGraphic(drag.id, { x: cx, y: cy });
        setDragLabel(`Motion ${Math.round(cx * 100)}% · ${Math.round(cy * 100)}%`);
      } else {
        const nextPos = clampCaptionPos({ x: nx, y: ny });
        setSettings({ captionPos: nextPos });
        setDragLabel(`Caption ${Math.round(nextPos.x * 100)}% · ${Math.round(nextPos.y * 100)}%`);
      }
    },
    [toCanvasPoint, fittedBox.w, fittedBox.h, setSettings, updateMotionGraphic]
  );

  const onOverlayPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const pt = toCanvasPoint(e.clientX, e.clientY);
    if (!pt) return;
    const hit = hitTestOverlay(pt.x, pt.y);
    if (!hit) return;

    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    didDragRef.current = true;
    if (hit.type === "motion") {
      dragStateRef.current = { type: "motion", id: hit.id, moved: false };
      setSelectedMotionId(hit.id);
      setActiveStep("motion");
    } else {
      dragStateRef.current = { type: "caption", moved: false };
    }
    setHoverCursor("grabbing");
    updateDragAt(e.clientX, e.clientY);
  };

  return (
    <div className="h-[46vh] lg:h-full lg:flex-1 lg:min-h-0 flex flex-col bg-black/40 min-w-0">
      {/* Preview stage with ResizeObserver-measured pillarbox/letterbox viewport */}
      <div
        ref={stageRef}
        onContextMenu={(e) => {
          e.preventDefault();
          setCtxMenu({ x: e.clientX, y: e.clientY });
        }}
        className="flex-1 min-h-0 relative flex items-center justify-center bg-black overflow-hidden p-2"
      >
        <div
          ref={fittedBoxRef}
          className="relative flex items-center justify-center overflow-hidden bg-black rounded-sm shrink-0"
          style={{ width: `${fittedBox.w}px`, height: `${fittedBox.h}px` }}
        >
          <video
            ref={videoRef}
            src={s.videoUrl ?? undefined}
            className={isCropping ? "w-full h-full object-cover" : "w-full h-full object-contain"}
            style={{
              transformOrigin: "center center",
              willChange: "transform",
              filter: getVideoEnhanceCssFilter(s.settings.videoEnhanceMode),
            }}
            onPlay={() => {
              ensureLiveVoiceChain();
              setPlaying(true);
            }}
            onPlaying={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onError={() => setPlaying(false)}
            onClick={togglePlay}
            playsInline
          />

          {/* Preloaded B-Roll Video Pool (active + upcoming within 4s; captions sit ON TOP) */}
          {nearbyBrolls.map((clip) => (
            <BrollPreviewLayer
              key={clip.id}
              clip={clip}
              currentTime={s.currentTime}
              playing={s.playing}
              isVertical={effectiveRatio === "9:16"}
              onStatus={(status) => setBrollMediaStatus(clip.id, status)}
            />
          ))}

          {/* Flashing skip feedback pill */}
          {skipFlashLabel && (
            <div
              className="absolute top-2.5 left-2.5 pointer-events-none px-2 py-0.5 rounded-md bg-ink/85 border border-accent text-accent font-mono text-[10px] font-bold"
              role="status"
              aria-live="polite"
            >
              ⚡ {skipFlashLabel}
            </div>
          )}

          {/* Active zoom / virtual cam angle badge */}
          {camTransform?.activeSegment && (
            <div className="absolute top-2.5 right-2.5 pointer-events-none px-1.5 py-0.5 rounded bg-ink/85 border border-keep/60 text-keep font-mono tabular-nums text-[10px] font-bold uppercase">
              CAM · {camTransform.activeSegment.angle === "speaker_left" ? "LEFT" : camTransform.activeSegment.angle === "speaker_right" ? "RIGHT" : camTransform.scale > 1.05 ? "CLOSE" : "WIDE"}
            </div>
          )}
          {!camTransform && activeZoomScale > 1.01 && (
            <div className="absolute top-2.5 right-2.5 pointer-events-none px-1.5 py-0.5 rounded bg-ink/80 border border-gold/50 text-gold font-mono tabular-nums text-[10px] font-bold">
              {activeZoomScale.toFixed(2)}×
            </div>
          )}

          {/* 3-Second Top Hook Banner (default OFF; sleek compact 1-line translucent pill when enabled) */}
          {activeHook && (
            <div
              className="absolute left-1/2 -translate-x-1/2 pointer-events-none max-w-[84%] truncate whitespace-nowrap text-center px-3.5 py-1 rounded-full font-bold text-cream"
              style={{
                top: s.settings.ratio === "9:16" ? "6.5%" : "4.5%",
                background: "rgba(23, 20, 16, 0.78)",
                border: "1px solid rgba(250, 247, 238, 0.24)",
                fontFamily: captionFontFamily(activeHook),
                fontSize: `${Math.max(11, Math.round(fittedBox.h * 0.028))}px`,
              }}
            >
              {activeHook}
            </div>
          )}

          {/* 1:1 HiDPI Canvas Overlay: Motion Graphics + 10-Template Semantic Captions */}
          <canvas
            ref={overlayCanvasRef}
            className="absolute inset-0 w-full h-full pointer-events-none"
          />

          {/* Transparent Drag Hit Layer (supports dragging both Motion Cards & Captions) */}
          {(s.captionsOn || s.motionGraphics.length > 0) && (
            <div
              onPointerDown={onOverlayPointerDown}
              onPointerMove={(e) => {
                if (dragStateRef.current) {
                  e.stopPropagation();
                  dragStateRef.current.moved = true;
                  updateDragAt(e.clientX, e.clientY);
                  return;
                }
                const pt = toCanvasPoint(e.clientX, e.clientY);
                const hit = pt ? hitTestOverlay(pt.x, pt.y) : null;
                setHoverCursor(hit ? "grab" : "default");
              }}
              onPointerUp={(e) => {
                if (!dragStateRef.current) return;
                e.stopPropagation();
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
                dragStateRef.current = null;
                setDragLabel(null);
                setHoverCursor("grab");
                // Keep didDragRef set briefly so the trailing click never toggles play/pause
                window.setTimeout(() => {
                  didDragRef.current = false;
                }, 0);
              }}
              onPointerCancel={() => {
                dragStateRef.current = null;
                didDragRef.current = false;
                setDragLabel(null);
                setHoverCursor("default");
              }}
              onPointerLeave={() => {
                if (!dragStateRef.current) setHoverCursor("default");
              }}
              onClick={(e) => {
                if (didDragRef.current || dragStateRef.current) {
                  e.stopPropagation();
                  return;
                }
                togglePlay();
              }}
              className="absolute inset-0 touch-none"
              style={{ cursor: hoverCursor }}
            />
          )}

          {dragLabel && (
            <div className="absolute top-2.5 left-1/2 -translate-x-1/2 pointer-events-none px-2 py-0.5 rounded bg-ink/90 border border-accent font-mono text-[10px] text-accent whitespace-nowrap">
              {dragLabel}
            </div>
          )}

          {/* Reels / Shorts Safe-Zone Guide Overlay */}
          {s.settings.safeZoneGuide && (
            <SafeZoneOverlay ratio={effectiveRatio} />
          )}

          {/* Free-tier subtle corner watermark */}
          {showWatermark && (
            <div className="absolute bottom-2 right-2 pointer-events-none px-1.5 py-0.5 rounded bg-ink/60 text-cream/70 font-mono font-bold text-[10px] tracking-wider">
              ZeroCut
            </div>
          )}
        </div>
        <StudioContextMenu
          pos={ctxMenu}
          onClose={() => setCtxMenu(null)}
          items={[
            { label: s.playing ? "Pause" : "Play", shortcut: "Space", onSelect: togglePlay },
            { label: s.captionsOn ? "Hide Captions" : "Show Captions", onSelect: () => setCaptionsOn(!s.captionsOn) },
            {
              label: "Cycle Framing Mode",
              onSelect: () => {
                const order = ["original", "9:16", "1:1", "16:9"] as const;
                const next = order[(order.indexOf(s.settings.ratio) + 1) % order.length];
                setSettings({ ratio: next });
              },
            },
            {
              label: "Add Motion Beat Here",
              onSelect: () => {
                addMotionGraphicAt("stamp_verdict", s.currentTime);
                setActiveStep("motion");
              },
            },
            {
              label: "Reset Zoom",
              onSelect: () => setSettings({ autoZoomIntensity: 1.12, reframeOffsetX: 0 }),
            },
          ]}
        />
      </div>

      {/* Single Clean Playback Bar */}
      <div className="shrink-0 h-11 flex items-center gap-2 px-3 border-t border-line bg-panel">
        <button
          onClick={togglePlay}
          aria-label={s.playing ? "Pause video (Space)" : "Play video (Space)"}
          className="w-8 h-8 rounded-full bg-cream text-ink font-bold text-xs hover:scale-105 transition-transform grid place-items-center shrink-0"
          title="Play/Pause (Space)"
        >
          {s.playing ? "⏸" : "▶"}
        </button>
        <button
          onClick={() => jump(-1)}
          aria-label="Previous cut"
          className="chip rounded-md px-2 py-1 text-[11px] hover:border-accent shrink-0"
          title="Previous cut"
        >
          ⏮
        </button>
        <button
          onClick={() => jump(1)}
          aria-label="Next cut"
          className="chip rounded-md px-2 py-1 text-[11px] hover:border-accent shrink-0"
          title="Next cut"
        >
          ⏭
        </button>
        <span className="text-[11px] text-dune-300 font-mono tabular-nums ml-1 shrink-0" title="source time">
          {fmtTime(s.currentTime, true)}
        </span>
        {s.previewCuts && (
          <span className="hidden sm:inline text-[11px] text-accent font-mono tabular-nums shrink-0" title="output time with cuts applied">
            → {fmtTime(outputTime, true)} / {fmtTime(outputTotal)}
          </span>
        )}
        <div className="flex-1" />

        {isTwoSpeakerCamActive && (
          <button
            type="button"
            onClick={swapCameraSides}
            className="px-2 py-1 rounded-md text-[11px] font-semibold chip text-cream hover:border-accent transition-colors shrink-0"
            title="Swap Left ↔ Right speaker camera assignments"
          >
            ⇄ Flip Speakers
          </button>
        )}

        <button
          onClick={() => setSettings({ safeZoneGuide: !s.settings.safeZoneGuide })}
          aria-pressed={s.settings.safeZoneGuide}
          className={`px-2 py-1 rounded-md text-[11px] font-semibold border transition-colors shrink-0 ${
            s.settings.safeZoneGuide
              ? "bg-gold/20 text-gold border-gold/50"
              : "chip text-dune-400 hover:text-cream"
          }`}
          title="Toggle Reels/Shorts safe-zone guide"
        >
          Safe Zone
        </button>

        <div
          className="inline-flex rounded-lg border border-line bg-ink p-0.5 shrink-0"
          role="group"
          aria-label="Before and After preview toggle"
        >
          <button
            onClick={() => s.previewCuts && togglePreviewCuts()}
            aria-pressed={!s.previewCuts}
            title="Show raw original (P)"
            className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold transition-colors ${
              !s.previewCuts ? "bg-panel2 text-cream" : "text-dune-500 hover:text-dune-300"
            }`}
          >
            Before
          </button>
          <button
            onClick={() => !s.previewCuts && togglePreviewCuts()}
            aria-pressed={s.previewCuts}
            title="Preview edited cuts (P)"
            className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold transition-colors ${
              s.previewCuts ? "bg-accent text-ink" : "text-dune-500 hover:text-dune-300"
            }`}
          >
            After
          </button>
        </div>
      </div>
    </div>
  );
}

function BrollPreviewLayer({
  clip,
  currentTime,
  playing,
  isVertical,
  onStatus,
}: {
  clip: BrollClip;
  currentTime: number;
  playing: boolean;
  isVertical: boolean;
  onStatus: (status: "loading" | "ready" | "error") => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const isActive = currentTime >= clip.start && currentTime <= clip.end;
  const localTime = Math.max(0, currentTime - clip.start);
  const dur = Math.max(0.5, clip.end - clip.start);
  const progress = Math.max(0, Math.min(1, localTime / dur));
  const easedP = progress < 0.5 ? 4 * progress * progress * progress : 1 - Math.pow(-2 * progress + 2, 3) / 2;
  const kenBurns = 1 + easedP * 0.12;
  const panDir = clip.id.length % 2 === 0 ? 1 : -1;
  const panPct = (easedP - 0.5) * 4.5 * panDir;
  const fadeIn = Math.min(1, localTime / 0.35);
  const fadeOut = Math.min(1, Math.max(0, dur - localTime) / 0.35);
  const alpha = isActive ? Math.max(0, Math.min(1, fadeIn * fadeOut)) : 0;
  const mode = clip.displayMode ?? (clip.layout === "card" ? "split" : "fullscreen");

  useEffect(() => {
    const v = ref.current;
    if (!v || clip.mediaType !== "video") return;
    const sync = () => {
      const vDur = isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
      const target = isActive ? (vDur > 0 ? localTime % vDur : localTime) : 0;
      if (Math.abs(v.currentTime - target) > (playing && isActive ? 0.25 : 0.05)) {
        try {
          v.currentTime = target;
        } catch {
          /* ignore seek error before metadata */
        }
      }
      if (playing && isActive && v.paused) void v.play().catch(() => undefined);
      if ((!playing || !isActive) && !v.paused) v.pause();
    };
    // Pre-warm upcoming B-Roll buffer immediately so 0.35s crossfade enters with zero stutter
    if (v.readyState === 0) {
      try {
        v.load();
      } catch {
        /* ignore before src attaches */
      }
    }
    if (v.readyState >= 1) sync();
    else v.addEventListener("loadedmetadata", sync, { once: true });
    return () => v.removeEventListener("loadedmetadata", sync);
  }, [clip.id, clip.mediaType, localTime, isActive, playing]);

  const inner =
    clip.mediaType === "image" ? (
      <img
        crossOrigin="anonymous"
        loading="lazy"
        src={clip.url}
        alt={clip.keyword || clip.query || "B-roll"}
        onLoad={() => onStatus("ready")}
        onError={() => onStatus("error")}
        className="w-full h-full object-cover pointer-events-none"
        style={{ transform: `scale(${kenBurns}) translateX(${panPct}%)`, filter: "contrast(1.06) saturate(1.05)" }}
      />
    ) : (
      <video
        ref={ref}
        crossOrigin="anonymous"
        src={clip.url}
        muted
        playsInline
        loop
        preload="auto"
        onLoadedData={() => onStatus("ready")}
        onError={() => onStatus("error")}
        className="w-full h-full object-cover pointer-events-none"
        style={{ transform: `scale(${kenBurns}) translateX(${panPct}%)`, filter: "contrast(1.06) saturate(1.05)" }}
      />
    );

  // Keep upcoming clips mounted & preloading silently with opacity 0
  if (!isActive) {
    return (
      <div className="absolute inset-0 pointer-events-none opacity-0 overflow-hidden" aria-hidden="true">
        {inner}
      </div>
    );
  }

  if (mode === "split") {
    return isVertical ? (
      <div
        className="absolute inset-x-0 top-0 h-1/2 overflow-hidden border-b-[3px] border-accent pointer-events-none"
        style={{ opacity: alpha }}
      >
        {inner}
      </div>
    ) : (
      <div
        className="absolute inset-y-0 right-0 w-1/2 overflow-hidden border-l-[3px] border-accent pointer-events-none"
        style={{ opacity: alpha }}
      >
        {inner}
      </div>
    );
  }

  if (mode === "pip") {
    return (
      <div
        className="absolute right-[3.5%] top-[4%] w-[38%] max-h-[34%] aspect-video rounded-xl overflow-hidden border-2 border-cream pointer-events-none"
        style={{ opacity: alpha, boxShadow: "0 8px 24px rgba(0,0,0,0.5)" }}
      >
        {inner}
      </div>
    );
  }

  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none" style={{ opacity: alpha }}>
      {inner}
    </div>
  );
}

function SafeZoneOverlay({ ratio }: { ratio: "original" | "9:16" | "1:1" | "16:9" }) {
  const isVertical = ratio === "9:16";
  return (
    <div className="absolute inset-0 pointer-events-none select-none" aria-hidden="true">
      <div
        className="absolute right-0 bottom-[16%] top-[24%] border-l border-dashed border-gold/80 bg-gold/10 flex flex-col items-center justify-end gap-2 pb-2 text-[9px] font-mono text-gold"
        style={{ width: isVertical ? "17%" : "10%" }}
      >
        <span>♡</span>
        <span>💬</span>
        <span>↗</span>
      </div>
      <div
        className="absolute left-0 right-0 bottom-0 border-t border-dashed border-gold/80 bg-gold/10 px-2 py-1 flex items-start text-[9px] font-mono text-gold/90"
        style={{ height: isVertical ? "20%" : "12%" }}
      >
        <span>Description safe area</span>
      </div>
      <div
        className="absolute left-0 right-0 top-0 border-b border-dashed border-gold/60 bg-gold/5"
        style={{ height: isVertical ? "6%" : "4%" }}
      />
    </div>
  );
}
