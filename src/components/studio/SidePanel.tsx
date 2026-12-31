/* Right Guided 5-Step Inspector:
   - Step 1: Cut (Single primary AI Magic Cut + Preset Vibes + Dead Air toggle + Pacing + collapsible Cut List)
   - Step 2: Captions (Merged Words + Captions with draggable preview positioning)
   - Step 3: Zoom (Hook Banner [default OFF] + Auto Punch-In Zooms + editable keyframe list + Auto-Reframe)
   - Step 4: Audio (Voice Polish -14 LUFS + Mood Music + -22dB Auto-Ducking + Auto SFX)
   - Step 5: Export (Applied Layers Summary + Device Profile + Brand Kit + Copy Pack + MP4/SRT/VTT) */

import { useEffect, useMemo, useRef, useState } from "react";
import { useStudio } from "./StudioApp";
import { keepSegments } from "@/lib/cuts";
import { DEFAULT_CAPTION_POS, PACING_PRESETS, fmtBytes, fmtTime, normalizeCaptionPos } from "@/lib/types";
import type {
  BgBlurMode,
  BrandFontWeight,
  BrollDisplayMode,
  BrollStockItem,
  CameraAngle,
  CaptionAnimationStyle,
  Cut,
  ExportAudioBitrate,
  ExportBitratePreset,
  ExportEncoderMode,
  ExportFps,
  ExportResolution,
  MotionDisplayMode,
  MotionGraphicItem,
  MotionGraphicKind,
  MotionThemeId,
  MusicTrackId,
  PacingIntensity,
  PacingPresetId,
  Settings,
  VideoEffectKind,
} from "@/lib/types";
import { VIDEO_EFFECT_CATALOG } from "@/lib/effects";
import { CAPTION_TEMPLATES } from "@/lib/captionTemplates";
import {
  EDITORIAL_THEME_IDS,
  MOTION_ACCENT_SWATCHES,
  MOTION_GRAPHIC_CATALOG,
  MOTION_THEMES,
  getMotionCatalogEntry,
  resolveMotionDisplayMode,
} from "@/lib/motionGraphics";
import TemplateFramePreview from "./TemplateFramePreview";
import { PRESET_VIBES } from "@/lib/presets";
import { BRAND_ACCENT_SWATCHES } from "@/lib/brandKit";
import { getProxiedBrollUrl, searchBrollStock } from "@/lib/aiClient";
import { checkExportDurationGuard } from "@/lib/deviceGuardrails";
import { uid } from "@/lib/types";
import { MUSIC_TRACKS, playPreviewMusicNote, playPreviewSfx, stopPreviewMusic } from "@/lib/audioStudio";

export default function SidePanel() {
  const { s } = useStudio();

  const stepMeta: Record<typeof s.activeStep, { title: string; subtitle: string }> = {
    cut: { title: "1. Smart Cut", subtitle: "AI Magic Cut, presets & dead-air pacing" },
    captions: { title: "2. Captions & Words", subtitle: "12 live templates & click-to-cut editor" },
    motion: { title: "3. Motion", subtitle: "Editorial charts, timelines & spotlight" },
    zoom: { title: "4. Zoom & Cam", subtitle: "Virtual 3-cam angles, zooms & reframe" },
    broll: { title: "5. B-Roll", subtitle: "Stock videos, split-screen & PiP overlays" },
    audio: { title: "6. Audio & SFX", subtitle: "Voice polish, mood music & ducking" },
    export: { title: "7. Export", subtitle: "Hardware MP4, Brand Kit & Copy Pack" },
  };

  return (
    <aside className="h-full min-h-0 w-full bg-panel border-t lg:border-t-0 border-line flex flex-col">
      {/* Step Header */}
      <div className="shrink-0 px-4 py-3.5 border-b border-line flex items-baseline justify-between gap-2">
        <h2 className="font-display font-bold text-[15px] text-cream">{stepMeta[s.activeStep].title}</h2>
        <span className="text-[11px] text-dune-400 truncate">{stepMeta[s.activeStep].subtitle}</span>
      </div>

      {/* Active Step Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4">
        {s.activeStep === "cut" && <StepCut />}
        {s.activeStep === "captions" && <StepCaptions />}
        {s.activeStep === "motion" && <StepMotion />}
        {s.activeStep === "zoom" && <StepZoom />}
        {s.activeStep === "broll" && <StepBroll />}
        {s.activeStep === "audio" && <StepAudio />}
        {s.activeStep === "export" && <StepExport />}
      </div>
    </aside>
  );
}

/* ---------------- Step 1: Smart Cut ---------------- */

function StepCut() {
  const {
    s,
    analyze,
    runAIMagicCut,
    applyPreset,
    applyPresetVibe,
    applyBRollCuts,
    setSilenceCutsEnabled,
    setRetakeCutsEnabled,
    setSettings,
    recomputeSilence,
    clearCuts,
    toggleCut,
    removeCut,
    seek,
    undo,
    setActiveStep,
  } = useStudio();
  const [cutListOpen, setCutListOpen] = useState(false);

  const active = s.cuts.filter((c) => !c.disabled);
  const silenceCuts = s.cuts.filter((c) => c.kind === "silence" || c.reason === "silence");
  const retakeCuts = s.cuts.filter((c) => c.kind === "retake" || c.reason === "retake");
  const activeSilenceSec = silenceCuts.filter((c) => !c.disabled).reduce((a, c) => a + (c.end - c.start), 0);
  const activeRetakeSec = retakeCuts.filter((c) => !c.disabled).reduce((a, c) => a + (c.end - c.start), 0);
  const isPodcast = s.detectedArchetype === "podcast_interview";
  const psychBadge = isPodcast ? "≥0.90s → 0.30s beat" : "≥0.55s → 0.18s pad";
  const totalCut = active.reduce((a, c) => a + (c.end - c.start), 0);
  const keptTotal = Math.max(0, s.duration - totalCut);

  return (
    <div>
      <div className="grid grid-cols-3 gap-2 mb-4">
        <Stat label="Raw" value={fmtTime(s.duration)} />
        <Stat label="Cut" value={fmtTime(totalCut)} tone="cut" />
        <Stat label="Final" value={fmtTime(keptTotal)} tone="keep" />
      </div>

      {/* Single Primary AI Magic Cut CTA */}
      <div className="space-y-2 mb-4">
        {!s.aiAnalyzing.active ? (
          <button
            onClick={() => void runAIMagicCut()}
            disabled={!s.file}
            className="btn-accent w-full rounded-xl py-3 text-sm flex items-center justify-center gap-2 disabled:opacity-40"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor" aria-hidden="true">
              <path d="M12 2l2.2 6.3L20.5 10l-6.3 2.2L12 18.5l-2.2-6.3L3.5 10l6.3-1.7L12 2z" />
            </svg>
            {s.aiBlueprint ? "✦ Re-analyze fresh" : "✦ AI Magic Cut"}
          </button>
        ) : (
          <div className="card p-3">
            <div className="h-2 rounded-full bg-panel2 overflow-hidden mb-1.5">
              <div className="h-full bg-accent transition-all" style={{ width: `${s.aiAnalyzing.pct}%` }} />
            </div>
            <p className="text-xs text-dune-300 font-mono">{s.aiAnalyzing.stage} {s.aiAnalyzing.pct}%</p>
          </div>
        )}

        {!s.analyzing.active && !s.analysis && (
          <button
            onClick={() => void analyze()}
            disabled={!s.file}
            className="chip w-full font-semibold rounded-xl py-2 text-xs hover:border-accent disabled:opacity-40"
          >
            Scan dead air locally (0 credits)
          </button>
        )}
        {s.analyzing.active && (
          <div>
            <div className="h-2 rounded-full bg-panel2 overflow-hidden mb-1.5">
              <div className="h-full bg-accent transition-all" style={{ width: `${s.analyzing.pct}%` }} />
            </div>
            <p className="text-xs text-dune-400">{s.analyzing.stage} {s.analyzing.pct}%</p>
          </div>
        )}
      </div>

      {/* Silent / B-Roll Mode banner */}
      {s.analysis?.bRoll?.isSilentBRoll && (
        <div className="mb-4 rounded-xl border border-gold/50 bg-gold/10 p-3">
          <div className="text-[11px] font-bold uppercase tracking-widest text-gold mb-1">
            Silent / B-Roll Mode
          </div>
          <p className="text-xs text-dune-200 leading-relaxed mb-2">{s.analysis.bRoll.reason}</p>
          <button
            onClick={applyBRollCuts}
            className="w-full rounded-lg border border-gold bg-panel2 hover:bg-gold/20 text-gold text-xs font-bold py-2"
          >
            Apply energy pacing ({s.analysis.bRoll.suggestedCuts.length} cuts)
          </button>
        </div>
      )}

      {/* One-Click Preset Vibes */}
      <Section title="One-click preset vibe">
        <div className="grid grid-cols-2 gap-2">
          {PRESET_VIBES.map((vibe) => {
            const selected = s.settings.presetVibe === vibe.id;
            return (
              <button
                key={vibe.id}
                onClick={() => applyPresetVibe(vibe.id)}
                className={`rounded-lg px-2.5 py-2 text-left transition-colors ${
                  selected ? "bg-accent text-ink border border-accent" : "chip hover:border-accent"
                }`}
              >
                <div className="text-xs font-bold leading-tight">{vibe.label}</div>
                <div className={`text-[10px] mt-0.5 ${selected ? "text-ink/80" : "text-dune-500"}`}>
                  {vibe.tagline}
                </div>
              </button>
            );
          })}
        </div>
      </Section>

      {/* Engine 1: Silence Cut (Human Pacing) */}
      <Section
        title="Engine 1 · Silence Cut"
        right={
          <span className="px-1.5 py-0.5 rounded bg-panel2 border border-line text-[9px] font-mono text-keep">
            {psychBadge}
          </span>
        }
      >
        <div className="rounded-xl border border-line bg-panel2 p-3 mb-3 space-y-2">
          <label className="flex items-start justify-between gap-2 cursor-pointer">
            <span className="flex items-start gap-2">
              <input
                type="checkbox"
                checked={s.silenceCutsEnabled}
                onChange={(e) => setSilenceCutsEnabled(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                <span className="text-xs font-bold text-cream block">Human-psychology silence cut</span>
                <span className="text-[10px] text-dune-400">
                  Pauses &lt;0.45s never cut · 0.08s speech-shield · 35ms fade
                </span>
              </span>
            </span>
            <span className="font-mono text-[10px] text-keep shrink-0 tabular-nums">
              {silenceCuts.filter((c) => !c.disabled).length} · {fmtTime(activeSilenceSec)}
            </span>
          </label>
        </div>

        {/* Engine 2: Retake Cut (False Starts Only) */}
        <div className="rounded-xl border border-line bg-panel2 p-3 mb-3 space-y-2">
          <label className="flex items-start justify-between gap-2 cursor-pointer">
            <span className="flex items-start gap-2">
              <input
                type="checkbox"
                checked={s.retakeCutsEnabled}
                onChange={(e) => setRetakeCutsEnabled(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                <span className="text-xs font-bold text-cream block">Engine 2 · Retake Cut (false starts)</span>
                <span className="text-[10px] text-dune-400">
                  Keeps stylistic repetition · removes stumbled restarts only
                </span>
              </span>
            </span>
            <span className="font-mono text-[10px] text-accent shrink-0 tabular-nums">
              {retakeCuts.filter((c) => !c.disabled).length} · {fmtTime(activeRetakeSec)}
            </span>
          </label>

          {retakeCuts.length > 0 && (
            <div className="pt-2 border-t border-line/70 space-y-1.5 max-h-[190px] overflow-y-auto">
              {retakeCuts.map((rc) => (
                <div
                  key={rc.id}
                  className={`rounded-lg p-2 text-[10px] border bg-ink ${
                    rc.disabled ? "opacity-50 border-line" : "border-accent/40"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5 mb-1">
                    <button
                      type="button"
                      onClick={() => seek(Math.max(0, rc.start - 0.5))}
                      className="font-mono font-bold text-accent hover:underline tabular-nums"
                      title="Audition 0.5s before retake"
                    >
                      ▶ {fmtTime(rc.start, true)}–{fmtTime(rc.end, true)}
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleCut(rc.id)}
                      className={`px-1.5 py-0.5 rounded font-mono text-[9px] font-bold border ${
                        rc.disabled
                          ? "bg-accent/20 text-accent border-accent/40"
                          : "bg-panel2 text-dune-300 border-line hover:text-cream"
                      }`}
                    >
                      {rc.disabled ? "Re-enable" : "Undo"}
                    </button>
                  </div>
                  {rc.retakeText && (
                    <div className="line-through text-cut/85 truncate">{rc.retakeText}</div>
                  )}
                  {rc.keptTakeText && (
                    <div className="text-keep truncate">→ {rc.keptTakeText}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2 mb-3">
          {(["chill", "balanced", "aggressive"] as PacingPresetId[]).map((id) => {
            const p = PACING_PRESETS[id];
            const selected = s.settings.pacingPreset === id;
            return (
              <button
                key={id}
                onClick={() => applyPreset(id)}
                className={`rounded-lg px-2 py-2 text-left transition-colors ${
                  selected ? "bg-accent text-ink border border-accent" : "chip hover:border-accent"
                }`}
              >
                <div className="text-xs font-bold">{p.label}</div>
                <div className={`text-[10px] font-mono tabular-nums ${selected ? "text-ink/80" : "text-dune-500"}`}>
                  {p.paddingMs}ms pad
                </div>
              </button>
            );
          })}
        </div>

        {s.analysis && (
          <div className="space-y-2.5 pt-1">
            {sliderControl(
              "Sensitivity (10 = tightest)",
              s.settings.sensitivity,
              1,
              10,
              1,
              (v) => `${v}/10`,
              () => setSettings({ sensitivity: s.settings.sensitivity }),
              (v) => setSettings({ sensitivity: v, pacingPreset: undefined }),
              recomputeSilence
            )}
            {sliderControl(
              "Min pause length",
              s.settings.minSilenceMs,
              200,
              2000,
              50,
              (v) => `${v} ms`,
              () => {},
              (v) => setSettings({ minSilenceMs: v, pacingPreset: undefined }),
              recomputeSilence
            )}
          </div>
        )}
      </Section>

      {/* Collapsible Cut List */}
      <div className="border border-line rounded-xl bg-panel2/50 overflow-hidden mb-4">
        <button
          type="button"
          onClick={() => setCutListOpen((v) => !v)}
          aria-expanded={cutListOpen}
          className="w-full flex items-center justify-between px-3 py-2.5 text-left text-xs font-bold text-dune-300 hover:text-cream"
        >
          <span>Cut list ({active.length} active)</span>
          <span className="font-mono text-dune-500">{cutListOpen ? "▾" : "▸"}</span>
        </button>

        {cutListOpen && (
          <div className="px-3 pb-3 border-t border-line/70 pt-2">
            <div className="flex justify-end gap-3 mb-2">
              <button onClick={undo} className="text-[11px] text-dune-400 hover:text-cream">undo</button>
              <button onClick={() => clearCuts()} className="text-[11px] text-cut hover:underline">clear all</button>
            </div>
            {s.cuts.length === 0 ? (
              <p className="text-xs text-dune-500">No cuts yet.</p>
            ) : (
              <div className="space-y-1.5 max-h-[260px] overflow-y-auto">
                {s.cuts.map((c) => (
                  <CutRow
                    key={c.id}
                    cut={c}
                    onJump={() => seek(Math.max(0, c.start - 0.5))}
                    onToggle={() => toggleCut(c.id)}
                    onRemove={() => removeCut(c.id)}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {active.length > 0 && (
        <button
          type="button"
          onClick={() => setActiveStep("captions")}
          className="chip w-full rounded-xl py-2.5 text-xs font-bold text-cream hover:border-accent"
        >
          Next: 2. Captions &amp; Words →
        </button>
      )}
    </div>
  );
}

function CutRow({
  cut,
  onJump,
  onToggle,
  onRemove,
}: {
  cut: Cut;
  onJump: () => void;
  onToggle: () => void;
  onRemove: () => void;
}) {
  const color: Record<Cut["kind"], string> = {
    silence: "text-dune-300",
    filler: "text-gold",
    retake: "text-cut",
    manual: "text-dune-300",
    highlight: "text-accent",
    broll: "text-gold",
  };
  return (
    <div className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-[11px] ${cut.disabled ? "opacity-40 bg-ink" : "bg-ink"}`}>
      <span className={`font-semibold truncate max-w-[100px] ${color[cut.kind]}`}>{cut.label ?? cut.kind}</span>
      <span className="font-mono tabular-nums text-dune-500">{fmtTime(cut.start, true)}</span>
      <span className="text-dune-600 font-mono tabular-nums">{(cut.end - cut.start).toFixed(1)}s</span>
      <div className="flex-1" />
      <button onClick={onJump} className="text-accent" aria-label="Jump to cut">→</button>
      <button onClick={onToggle} className="text-dune-400 hover:text-cream" aria-label={cut.disabled ? "Enable cut" : "Disable cut"}>{cut.disabled ? "○" : "◉"}</button>
      <button onClick={onRemove} className="text-cut" aria-label="Delete cut">✕</button>
    </div>
  );
}

/* ---------------- Step 2: Merged Captions & Word-Level Text Editor ---------------- */

function StepCaptions() {
  const {
    s,
    setSettings,
    setCaptionTemplateId,
    setCaptionsOn,
    setSelectedCueId,
    setCueText,
    setCueTime,
    removeCue,
    addCue,
    importSrt,
    downloadSrt,
    downloadVtt,
    cutWordRange,
    restoreWordRange,
    undo,
    seek,
    setActiveStep,
    runAIMagicCut,
  } = useStudio();

  const srtInput = useRef<HTMLInputElement>(null);
  const [selStart, setSelStart] = useState<number | null>(null);
  const [selEnd, setSelEnd] = useState<number | null>(null);

  const words = s.transcriptWords;
  const activeCuts = useMemo(() => s.cuts.filter((c) => !c.disabled), [s.cuts]);
  const hasTranscript = words.length > 0 || s.captions.length > 0 || s.transcript.length > 0;

  const cutForSpan = (start: number, end: number): Cut | undefined =>
    activeCuts.find((c) => c.start < end - 0.01 && c.end > start + 0.01);

  const selectionRange = useMemo(() => {
    if (selStart === null) return null;
    const endIdx = selEnd ?? selStart;
    return [Math.min(selStart, endIdx), Math.max(selStart, endIdx)] as const;
  }, [selStart, selEnd]);

  const handleCutSelection = () => {
    if (!selectionRange || !words.length) return;
    const [a, b] = selectionRange;
    const phrase = words.slice(a, b + 1).map((w) => w.word).join(" ");
    cutWordRange(words[a].start, words[b].end, phrase);
    setSelStart(null);
    setSelEnd(null);
  };

  const archetypeBadge =
    s.detectedArchetype || s.detectedFormat
      ? [
          s.detectedArchetype === "podcast_interview"
            ? "PODCAST"
            : s.detectedArchetype === "talking_head"
              ? "TALKING-HEAD"
              : null,
          s.detectedFormat ? s.detectedFormat.toUpperCase() : null,
        ]
          .filter(Boolean)
          .join(" · ")
      : null;

  // Guided Unlock card when Step 1 hasn't generated a transcript yet
  if (!hasTranscript) {
    return (
      <div className="rounded-xl border border-line bg-panel2 p-5 text-center space-y-3">
        <div className="w-10 h-10 rounded-xl bg-accent/15 border border-accent/40 text-accent mx-auto grid place-items-center font-bold">
          CC
        </div>
        <h3 className="font-display font-bold text-base text-cream">
          Run Smart Cut first to generate synced captions
        </h3>
        <p className="text-xs text-dune-400 leading-relaxed">
          AI Magic Cut creates word-level timestamps for both kinetic captions and click-to-cut
          text editing in a single pass.
        </p>
        <div className="space-y-2 pt-2">
          <button
            type="button"
            disabled={!s.file || s.aiAnalyzing.active}
            onClick={() => {
              setActiveStep("cut");
              void runAIMagicCut();
            }}
            className="btn-accent w-full rounded-xl py-2.5 text-xs disabled:opacity-40"
          >
            ✦ Run AI Magic Cut
          </button>
          <button
            type="button"
            onClick={() => srtInput.current?.click()}
            className="chip w-full rounded-xl py-2 text-xs font-semibold hover:border-accent"
          >
            Import SRT instead
          </button>
          <input
            ref={srtInput}
            type="file"
            accept=".srt,text/plain"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && void importSrt(e.target.files[0])}
          />
        </div>
      </div>
    );
  }

  return (
    <div>
      <Section
        title="Caption templates"
        right={
          archetypeBadge ? (
            <span className="px-1.5 py-0.5 rounded bg-panel2 border border-line text-[9px] font-mono font-bold text-gold uppercase tracking-wider">
              {archetypeBadge}
            </span>
          ) : undefined
        }
      >
        <p className="text-[10px] text-dune-400 mb-2">
          Hover any frame to preview live motion · power words highlight automatically.
        </p>
        <div className="grid grid-cols-2 gap-2 mb-3">
          {CAPTION_TEMPLATES.map((t) => (
            <TemplateFramePreview
              key={t.id}
              mode="caption"
              templateId={t.id}
              label={t.name}
              tagline={t.tagline}
              badge={t.bestFor}
              accent={s.settings.brandAccent}
              animationStyle={s.settings.captionAnimationStyle ?? "spring_pop"}
              selected={s.captionTemplateId === t.id}
              recommended={s.aiRecommendedCaptionStyle === t.id}
              onClick={() => setCaptionTemplateId(t.id)}
            />
          ))}
        </div>

        {/* Caption Animation Style Selector */}
        <div className="mb-3">
          <span className="text-[10px] font-mono uppercase tracking-wider text-dune-400 block mb-1.5">
            Caption Animation
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                ["spring_pop", "Spring Pop"],
                ["slide_up", "Slide Up"],
                ["kinetic_slam", "Kinetic Slam"],
                ["type_reveal", "Type Reveal"],
              ] as Array<[CaptionAnimationStyle, string]>
            ).map(([id, label]) => {
              const active = (s.settings.captionAnimationStyle ?? "spring_pop") === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSettings({ captionAnimationStyle: id })}
                  className={`rounded-md py-1.5 px-2 text-[10px] font-mono font-bold border transition-colors ${
                    active
                      ? "bg-accent text-ink border-accent"
                      : "bg-ink border-line text-dune-300 hover:border-accent"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2.5 mb-2">
          <label className="text-xs text-dune-400 block">
            Size ({s.settings.captionSize})
            <input
              type="range"
              min={3}
              max={14}
              step={0.5}
              value={s.settings.captionSize}
              onChange={(e) => setSettings({ captionSize: +e.target.value })}
              className="w-full mt-1"
            />
          </label>

          <div className="rounded-lg border border-line bg-panel2/60 p-2.5">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-xs text-dune-300 font-semibold">Position</span>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[10px] text-dune-400 tabular-nums">
                  {(() => {
                    const p = normalizeCaptionPos(s.settings.captionPos);
                    return `X ${Math.round(p.x * 100)}% · Y ${Math.round(p.y * 100)}%`;
                  })()}
                </span>
                <button
                  type="button"
                  onClick={() => setSettings({ captionPos: { ...DEFAULT_CAPTION_POS } })}
                  className="text-[10px] font-semibold text-accent hover:underline"
                >
                  Reset position
                </button>
              </div>
            </div>
            <p className="text-[10px] text-dune-500">
              Drag captions directly on the video preview to reposition.
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 text-xs text-dune-300 mt-2">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={s.captionsOn}
              onChange={(e) => setCaptionsOn(e.target.checked)}
            />
            Show captions
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={s.settings.safeZoneGuide}
              onChange={(e) => setSettings({ safeZoneGuide: e.target.checked })}
            />
            Safe zone
          </label>
        </div>
      </Section>

      {/* Merged Word-Level Text Editor */}
      {words.length > 0 && (
        <Section
          title={`Word editor (${words.length} words)`}
          right={<button onClick={undo} className="text-[11px] text-accent hover:underline">undo</button>}
        >
          <p className="text-[10px] text-dune-400 mb-2">
            Click word to seek · Shift+click to select phrase · <kbd className="font-mono text-cream">Del</kbd> to cut · click struck word to restore.
          </p>
          {selectionRange && (
            <div className="flex items-center justify-between gap-2 mb-2 px-2.5 py-1.5 rounded-lg bg-panel2 border border-accent/50 text-xs">
              <span>{selectionRange[1] - selectionRange[0] + 1} selected</span>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleCutSelection}
                  className="px-2 py-0.5 rounded bg-cut text-cream text-[11px] font-bold"
                >
                  ✂ Cut
                </button>
                <button
                  onClick={() => {
                    setSelStart(null);
                    setSelEnd(null);
                  }}
                  className="text-[11px] text-dune-400 hover:text-cream"
                >
                  clear
                </button>
              </div>
            </div>
          )}
          <div
            tabIndex={0}
            onKeyDown={(e) => {
              if (!selectionRange) return;
              if (e.key === "Delete" || e.key === "Backspace") {
                e.preventDefault();
                handleCutSelection();
              } else if (e.key === "Escape") {
                setSelStart(null);
                setSelEnd(null);
              }
            }}
            className="rounded-xl border border-line bg-ink p-2.5 flex flex-wrap gap-1 max-h-[210px] overflow-y-auto focus:outline-none focus:border-accent"
          >
            {words.map((w, idx) => {
              const hitCut = cutForSpan(w.start, w.end);
              const isPlaying = s.currentTime >= w.start && s.currentTime < w.end;
              const isSelected = selectionRange !== null && idx >= selectionRange[0] && idx <= selectionRange[1];
              return (
                <button
                  key={`${idx}-${w.start}`}
                  type="button"
                  onClick={(e) => {
                    if (hitCut) {
                      restoreWordRange(w.start, w.end);
                      return;
                    }
                    if (e.shiftKey && selStart !== null) {
                      setSelEnd(idx);
                      return;
                    }
                    setSelStart(idx);
                    setSelEnd(null);
                    seek(w.start);
                  }}
                  className={`rounded px-1.5 py-0.5 text-[12px] transition-colors ${
                    hitCut
                      ? hitCut.kind === "filler"
                        ? "line-through bg-gold/15 text-gold/80 border border-gold/40 hover:bg-keep/20 hover:text-keep hover:no-underline"
                        : "line-through bg-cut/15 text-cut/80 border border-cut/40 hover:bg-keep/20 hover:text-keep hover:no-underline"
                      : isSelected
                        ? "bg-accent text-ink font-semibold"
                        : isPlaying
                          ? "bg-panel2 text-accent font-semibold border border-accent/60"
                          : "text-dune-200 hover:bg-panel2"
                  }`}
                >
                  {w.word}
                </button>
              );
            })}
          </div>
        </Section>
      )}

      {/* Caption Cue Editor */}
      <Section
        title={`Cues (${s.captions.length})`}
        right={
          <span className="flex gap-2">
            <button onClick={() => srtInput.current?.click()} className="text-[11px] text-dune-400 hover:text-cream">import</button>
            <button onClick={downloadSrt} className="text-[11px] text-accent hover:underline">.srt</button>
            <button onClick={downloadVtt} className="text-[11px] text-accent hover:underline">.vtt</button>
            <input
              ref={srtInput}
              type="file"
              accept=".srt,text/plain"
              className="hidden"
              onChange={(e) => e.target.files?.[0] && void importSrt(e.target.files[0])}
            />
          </span>
        }
      >
        <button
          onClick={() => addCue(s.currentTime)}
          className="text-[11px] text-accent hover:underline mb-2 block"
        >
          + add cue at playhead
        </button>
        <div className="space-y-1.5 max-h-[240px] overflow-y-auto">
          {s.captions.map((c) => {
            const focused = s.selectedCueId === c.id || (s.currentTime >= c.start && s.currentTime < c.end);
            return (
              <div
                key={c.id}
                onClick={() => setSelectedCueId(c.id)}
                className={`rounded-lg px-2.5 py-2 text-xs bg-panel2 border ${
                  focused ? "border-accent" : "border-transparent"
                }`}
              >
                <div className="flex gap-1.5 items-center mb-1">
                  <input
                    type="number"
                    step="0.1"
                    value={c.start.toFixed(1)}
                    onChange={(e) => setCueTime(c.id, +e.target.value, c.end)}
                    className="w-12 bg-transparent border border-line rounded px-1 py-0.5 font-mono text-[10px] text-dune-400"
                    aria-label="Cue start seconds"
                  />
                  <span className="text-dune-600">→</span>
                  <input
                    type="number"
                    step="0.1"
                    value={c.end.toFixed(1)}
                    onChange={(e) => setCueTime(c.id, c.start, +e.target.value)}
                    className="w-12 bg-transparent border border-line rounded px-1 py-0.5 font-mono text-[10px] text-dune-400"
                    aria-label="Cue end seconds"
                  />
                  <button onClick={() => seek(c.start)} className="text-accent ml-1" aria-label="Jump to cue">→</button>
                  <div className="flex-1" />
                  <button onClick={() => removeCue(c.id)} className="text-cut" aria-label="Delete cue">✕</button>
                </div>
                <textarea
                  value={c.text}
                  onChange={(e) => setCueText(c.id, e.target.value)}
                  rows={Math.min(2, Math.ceil(c.text.length / 32))}
                  className="w-full bg-transparent border-none focus:outline-none resize-none text-dune-200"
                />
              </div>
            );
          })}
        </div>
      </Section>
    </div>
  );
}

/* ---------------- Step 3: Motion Graphics Studio ---------------- */

const THEME_LIST: MotionThemeId[] = EDITORIAL_THEME_IDS;

function StepMotion() {
  const {
    s,
    setSettings,
    setMotionThemeId,
    setMotionAccentColor,
    applyMotionThemeToAll,
    setSelectedMotionId,
    addMotionGraphicAt,
    updateMotionGraphic,
    removeMotionGraphic,
    seek,
  } = useStudio();

  const updateItemField = (item: MotionGraphicItem, idx: number, field: "label" | "value", val: string) => {
    const next = (item.items ?? []).map((it, i) => (i === idx ? { ...it, [field]: val } : it));
    updateMotionGraphic(item.id, { items: next });
  };

  return (
    <div>
      {/* Pacing Intensity Toggle (V4.0A) */}
      <Section title="Pacing intensity">
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              ["balanced", "Balanced", "5–8s calm beats"],
              ["hyper_animated", "Hyper-Animated", "2–3.5s reel energy"],
            ] as Array<[PacingIntensity, string, string]>
          ).map(([id, title, desc]) => {
            const active = (s.settings.pacingIntensity ?? "hyper_animated") === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSettings({ pacingIntensity: id })}
                className={`rounded-lg px-2.5 py-2 text-left border transition-colors ${
                  active ? "bg-accent text-ink border-accent" : "chip hover:border-accent"
                }`}
              >
                <div className="text-[11px] font-bold leading-tight">{title}</div>
                <div className={`text-[9px] mt-0.5 font-mono ${active ? "text-ink/80" : "text-dune-400"}`}>
                  {desc}
                </div>
              </button>
            );
          })}
        </div>
      </Section>

      {/* Procedural Auto-SFX Controls right inside Motion/Effects */}
      <Section title="Procedural Auto-SFX">
        <div className="rounded-xl border border-line bg-panel2 p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs font-bold text-cream cursor-pointer">
              <input
                type="checkbox"
                checked={s.settings.sfxEnabled}
                onChange={(e) => setSettings({ sfxEnabled: e.target.checked })}
              />
              Auto-SFX on cards, zooms &amp; cuts
            </label>
            <span className="font-mono text-[10px] text-accent tabular-nums">
              {Math.round(s.settings.sfxVolume * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={s.settings.sfxVolume}
            disabled={!s.settings.sfxEnabled}
            onChange={(e) => setSettings({ sfxVolume: +e.target.value })}
            aria-label="Auto-SFX volume"
            className="w-full"
          />
          <div className="flex flex-wrap gap-1">
            {(["whoosh", "pop", "tick_rise", "shutter", "riser", "thud"] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => playPreviewSfx(kind, s.settings.sfxVolume || 0.35)}
                className="chip rounded px-1.5 py-0.5 text-[10px] font-mono hover:border-accent"
              >
                ▶ {kind.replace("_", " ")}
              </button>
            ))}
            <button
              type="button"
              onClick={() => playPreviewSfx("thud", Math.min(1, (s.settings.sfxVolume || 0.35) * 1.2))}
              className="chip rounded px-1.5 py-0.5 text-[10px] font-mono hover:border-accent"
            >
              ▶ slam
            </button>
          </div>
        </div>
      </Section>

      {/* Theme Palette Selector */}
      <Section
        title="Visual theme"
        right={
          s.motionGraphics.length > 0 ? (
            <button
              type="button"
              onClick={() => applyMotionThemeToAll(s.motionThemeId)}
              className="text-[10px] font-mono font-bold text-accent hover:underline"
            >
              Apply to all
            </button>
          ) : undefined
        }
      >
        <div className="grid grid-cols-2 gap-1.5">
          {THEME_LIST.map((id) => {
            const theme = MOTION_THEMES[id];
            const selected = s.motionThemeId === id;
            const isAi = s.aiRecommendedMotionTheme === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setMotionThemeId(id)}
                className={`relative rounded-lg px-2.5 py-2 text-left border transition-colors flex items-center gap-2 ${
                  selected
                    ? "bg-accent text-ink border-accent"
                    : "chip hover:border-accent text-cream"
                }`}
              >
                <span
                  className="w-3.5 h-3.5 rounded-sm border border-ink/70 shrink-0"
                  style={{ background: theme.bg, boxShadow: `inset 0 0 0 2px ${theme.accent}` }}
                  aria-hidden="true"
                />
                <span className="text-[11px] font-bold truncate">{theme.name}</span>
                {isAi && (
                  <span
                    className={`ml-auto px-1 py-0.5 rounded font-mono text-[8px] font-bold uppercase ${
                      selected ? "bg-ink text-accent" : "bg-accent/20 text-accent"
                    }`}
                  >
                    AI
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Custom Video Motion Accent Color Override */}
        <div className="mt-2.5 flex items-center gap-1.5 flex-wrap">
          <span className="text-[9px] font-mono uppercase tracking-wider text-dune-400 mr-1">
            Accent
          </span>
          {MOTION_ACCENT_SWATCHES.map((sw) => {
            const active = (s.motionAccentColor || "").toLowerCase() === sw.hex.toLowerCase();
            return (
              <button
                key={sw.label}
                type="button"
                title={sw.label}
                aria-label={`Motion accent: ${sw.label}`}
                onClick={() => setMotionAccentColor(sw.hex)}
                className={`h-5 rounded-full border transition-transform ${
                  sw.hex === "" ? "px-2 text-[9px] font-mono font-bold bg-ink text-dune-300" : "w-5"
                } ${active ? "border-cream scale-110 ring-1 ring-accent" : "border-line hover:border-dune-400"}`}
                style={sw.hex ? { background: sw.hex } : undefined}
              >
                {sw.hex === "" ? "Auto" : null}
              </button>
            );
          })}
          <input
            type="color"
            value={s.motionAccentColor || MOTION_THEMES[s.motionThemeId]?.accent || "#F4E84A"}
            onChange={(e) => setMotionAccentColor(e.target.value)}
            aria-label="Custom motion graphic accent color"
            className="w-6 h-5 bg-transparent border border-line rounded cursor-pointer"
          />
        </div>
      </Section>

      {/* Active Motion Graphics List with Inline Editor */}
      {s.motionGraphics.length > 0 && (
        <Section title={`Active cards (${s.motionGraphics.length})`}>
          <div className="space-y-2 max-h-[300px] overflow-y-auto pr-0.5">
            {s.motionGraphics.map((m) => {
              const entry = getMotionCatalogEntry(m.kind);
              const isSelected = s.selectedMotionId === m.id;
              return (
                <div
                  key={m.id}
                  className={`rounded-xl border transition-colors overflow-hidden ${
                    isSelected ? "border-accent bg-panel2" : "border-line bg-ink/60 hover:border-dune-500"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      seek(m.start);
                      setSelectedMotionId(isSelected ? null : m.id);
                    }}
                    className="w-full px-2.5 py-2 flex items-center gap-2 text-left"
                  >
                    <span className="w-6 h-6 rounded-md bg-accent/20 text-accent border border-accent/40 grid place-items-center text-xs shrink-0">
                      {entry.icon}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-bold text-cream truncate">{m.title}</div>
                      <div className="text-[9px] font-mono text-dune-400 tabular-nums">
                        {fmtTime(m.start, true)}–{fmtTime(m.end, true)} · {entry.name}
                      </div>
                    </div>
                    <span className="text-[10px] font-mono text-dune-500">
                      {isSelected ? "▾" : "▸"}
                    </span>
                  </button>

                  {isSelected && (
                    <div className="px-2.5 pb-2.5 pt-2 border-t border-line/70 space-y-2 text-[11px]">
                      {/* 4 Pro Studio Framing Modes */}
                      <div>
                        <span className="text-[9px] font-mono text-dune-400 uppercase block mb-1">
                          Framing Mode
                        </span>
                        <div className="grid grid-cols-2 gap-1">
                          {(
                            [
                              ["no_bg_overlay", "No BG"],
                              ["full_screen", "Full Screen"],
                              ["split_screen", "Split 50/50"],
                              ["behind_speaker", "Behind Speaker"],
                            ] as Array<[MotionDisplayMode, string]>
                          ).map(([dm, label]) => {
                            const cur = resolveMotionDisplayMode(m);
                            const active =
                              cur === dm ||
                              (dm === "no_bg_overlay" && cur === "overlay") ||
                              (dm === "full_screen" && cur === "cutaway") ||
                              (dm === "behind_speaker" && cur === "behind");
                            return (
                              <button
                                key={dm}
                                type="button"
                                onClick={() => updateMotionGraphic(m.id, { displayMode: dm })}
                                className={`rounded py-1 px-1 text-[9px] font-mono font-bold border transition-colors ${
                                  active
                                    ? "bg-accent text-ink border-accent"
                                    : "bg-ink border-line text-dune-300 hover:border-accent"
                                }`}
                              >
                                {label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {m.kind === "side_element" && (
                        <div>
                          <span className="text-[9px] font-mono text-dune-400 uppercase block mb-1">
                            Slide-In Side
                          </span>
                          <div className="grid grid-cols-2 gap-1">
                            {(
                              [
                                ["left", "Left Edge"],
                                ["right", "Right Edge"],
                              ] as const
                            ).map(([side, label]) => {
                              const active = (m.side ?? "right") === side;
                              return (
                                <button
                                  key={side}
                                  type="button"
                                  onClick={() => updateMotionGraphic(m.id, { side, x: undefined, y: undefined })}
                                  className={`rounded py-1 px-1 text-[9px] font-mono font-bold border transition-colors ${
                                    active
                                      ? "bg-accent text-ink border-accent"
                                      : "bg-ink border-line text-dune-300 hover:border-accent"
                                  }`}
                                >
                                  {label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {resolveMotionDisplayMode(m) === "spotlight" && (
                        <div>
                          <span className="text-[9px] font-mono text-dune-400 uppercase block mb-1">
                            Spotlight Speaker
                          </span>
                          <div className="grid grid-cols-3 gap-1">
                            {(
                              [
                                ["left", "Left Speaker"],
                                ["center", "Center"],
                                ["right", "Right Speaker"],
                              ] as const
                            ).map(([side, label]) => {
                              const active = (m.focusSide ?? "left") === side;
                              return (
                                <button
                                  key={side}
                                  type="button"
                                  onClick={() => updateMotionGraphic(m.id, { focusSide: side })}
                                  className={`rounded py-1 px-1 text-[9px] font-mono font-bold border transition-colors ${
                                    active
                                      ? "bg-keep text-ink border-keep"
                                      : "bg-ink border-line text-dune-300 hover:border-keep"
                                  }`}
                                >
                                  {label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-1.5">
                        <label className="text-[9px] font-mono text-dune-400 uppercase block">
                          Card Type
                          <select
                            value={m.kind}
                            onChange={(e) => updateMotionGraphic(m.id, { kind: e.target.value as MotionGraphicKind })}
                            className="mt-0.5 w-full bg-ink border border-line rounded px-1.5 py-1 text-[11px] text-cream normal-case font-sans"
                          >
                            {MOTION_GRAPHIC_CATALOG.map((c) => (
                              <option key={c.kind} value={c.kind}>{c.name}</option>
                            ))}
                          </select>
                        </label>
                        <label className="text-[9px] font-mono text-dune-400 uppercase block">
                          Theme
                          <select
                            value={m.theme}
                            onChange={(e) => updateMotionGraphic(m.id, { theme: e.target.value as MotionThemeId })}
                            className="mt-0.5 w-full bg-ink border border-line rounded px-1.5 py-1 text-[11px] text-cream normal-case font-sans"
                          >
                            {THEME_LIST.map((tid) => (
                              <option key={tid} value={tid}>{MOTION_THEMES[tid].name}</option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <label className="text-[9px] font-mono text-dune-400 uppercase block">
                        Title
                        <input
                          type="text"
                          value={m.title}
                          onChange={(e) => updateMotionGraphic(m.id, { title: e.target.value })}
                          className="mt-0.5 w-full bg-ink border border-line rounded px-2 py-1 text-[11px] text-cream normal-case font-sans focus:outline-none focus:border-accent"
                        />
                      </label>

                      <label className="text-[9px] font-mono text-dune-400 uppercase block">
                        Subtitle
                        <input
                          type="text"
                          value={m.subtitle ?? ""}
                          onChange={(e) => updateMotionGraphic(m.id, { subtitle: e.target.value })}
                          className="mt-0.5 w-full bg-ink border border-line rounded px-2 py-1 text-[11px] text-cream normal-case font-sans focus:outline-none focus:border-accent"
                        />
                      </label>

                      {(m.kind === "dot_grid" || m.kind === "dot_matrix" || m.kind === "stat_counter" || m.kind === "line_chart" || m.kind === "bar_chart") && (
                        <div className="grid grid-cols-3 gap-1.5">
                          {m.kind === "stat_counter" && (
                            <label className="text-[9px] font-mono text-dune-400 uppercase block">
                              From
                              <input
                                type="number"
                                value={m.fromValue ?? 0}
                                onChange={(e) => updateMotionGraphic(m.id, { fromValue: Number(e.target.value) })}
                                className="mt-0.5 w-full bg-ink border border-line rounded px-1.5 py-1 text-[11px] text-cream font-mono"
                              />
                            </label>
                          )}
                          <label className="text-[9px] font-mono text-dune-400 uppercase block">
                            {m.kind === "dot_grid" ? "Percent" : "Target"}
                            <input
                              type="number"
                              value={m.value ?? 0}
                              onChange={(e) => updateMotionGraphic(m.id, { value: Number(e.target.value) })}
                              className="mt-0.5 w-full bg-ink border border-line rounded px-1.5 py-1 text-[11px] text-cream font-mono"
                            />
                          </label>
                          <label className="text-[9px] font-mono text-dune-400 uppercase block">
                            Unit
                            <input
                              type="text"
                              value={m.unit ?? ""}
                              onChange={(e) => updateMotionGraphic(m.id, { unit: e.target.value })}
                              placeholder="%, K, $"
                              className="mt-0.5 w-full bg-ink border border-line rounded px-1.5 py-1 text-[11px] text-cream font-mono"
                            />
                          </label>
                        </div>
                      )}

                      {(m.kind === "before_after" || m.kind === "split_compare") && (
                        <div className="grid grid-cols-2 gap-1.5">
                          <label className="text-[9px] font-mono text-dune-400 uppercase block">
                            Before
                            <input
                              type="text"
                              value={m.beforeText ?? m.items?.[0]?.value ?? m.items?.[0]?.label ?? ""}
                              onChange={(e) => updateMotionGraphic(m.id, { beforeText: e.target.value })}
                              className="mt-0.5 w-full bg-ink border border-line rounded px-1.5 py-1 text-[10px] text-cream normal-case font-sans"
                            />
                          </label>
                          <label className="text-[9px] font-mono text-dune-400 uppercase block">
                            After
                            <input
                              type="text"
                              value={m.afterText ?? m.items?.[1]?.value ?? m.items?.[1]?.label ?? ""}
                              onChange={(e) => updateMotionGraphic(m.id, { afterText: e.target.value })}
                              className="mt-0.5 w-full bg-ink border border-line rounded px-1.5 py-1 text-[10px] text-cream normal-case font-sans"
                            />
                          </label>
                        </div>
                      )}

                      {m.kind === "timeline_step" && (
                        <label className="text-[9px] font-mono text-dune-400 uppercase block">
                          Milestones (comma-separated)
                          <input
                            type="text"
                            value={(m.steps ?? []).join(", ")}
                            onChange={(e) =>
                              updateMotionGraphic(m.id, {
                                steps: e.target.value.split(",").map((v) => v.trim()).filter(Boolean),
                              })
                            }
                            placeholder="Developer, Tech Architect, Founder"
                            className="mt-0.5 w-full bg-ink border border-line rounded px-1.5 py-1 text-[10px] text-cream normal-case font-sans"
                          />
                        </label>
                      )}

                      {(m.kind === "numbered_steps" || m.kind === "split_compare") && (
                        <div className="space-y-1">
                          <span className="text-[9px] font-mono text-dune-400 uppercase block">Items</span>
                          {(m.items ?? []).map((it, idx) => (
                            <div key={idx} className="flex gap-1">
                              <input
                                type="text"
                                value={it.label}
                                onChange={(e) => updateItemField(m, idx, "label", e.target.value)}
                                className="flex-1 bg-ink border border-line rounded px-1.5 py-1 text-[10px] text-cream"
                              />
                              {m.kind === "split_compare" && (
                                <input
                                  type="text"
                                  value={it.value ?? ""}
                                  onChange={(e) => updateItemField(m, idx, "value", e.target.value)}
                                  className="w-20 bg-ink border border-line rounded px-1.5 py-1 text-[10px] text-gold font-mono"
                                />
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex items-center gap-2 pt-1">
                        <label className="text-[9px] font-mono text-dune-400 uppercase flex items-center gap-1">
                          In
                          <input
                            type="number"
                            step="0.1"
                            min={0}
                            value={Number(m.start.toFixed(1))}
                            onChange={(e) =>
                              updateMotionGraphic(m.id, {
                                start: Math.max(0, Math.min(m.end - 1.0, +e.target.value)),
                              })
                            }
                            className="w-12 bg-ink border border-line rounded px-1 py-0.5 text-[10px] text-cream"
                          />
                        </label>
                        <label className="text-[9px] font-mono text-dune-400 uppercase flex items-center gap-1">
                          Out
                          <input
                            type="number"
                            step="0.1"
                            value={Number(m.end.toFixed(1))}
                            onChange={(e) =>
                              updateMotionGraphic(m.id, {
                                end: Math.max(m.start + 1.0, +e.target.value),
                              })
                            }
                            className="w-12 bg-ink border border-line rounded px-1 py-0.5 text-[10px] text-cream"
                          />
                        </label>
                        {(typeof m.x === "number" || typeof m.y === "number") && (
                          <button
                            type="button"
                            onClick={() => updateMotionGraphic(m.id, { x: undefined, y: undefined })}
                            className="text-[10px] text-gold hover:underline"
                          >
                            Reset pos
                          </button>
                        )}
                        <div className="flex-1" />
                        <button
                          type="button"
                          onClick={() => removeMotionGraphic(m.id)}
                          className="text-[10px] font-bold text-cut hover:underline"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Section>
      )}

      {/* Visual Motion Template Library (+ Add at playhead) */}
      <Section title="+ Add motion graphic">
        <p className="text-[10px] text-dune-400 mb-2">
          Hover to animate · click to insert 3.5s at playhead ({fmtTime(s.currentTime, true)}).
        </p>
        <div className="font-mono text-[9px] font-bold uppercase tracking-widest text-accent mb-1.5">
          Signature Agency Templates (5)
        </div>
        <div className="grid grid-cols-2 gap-2 mb-3">
          {MOTION_GRAPHIC_CATALOG.filter((e) => e.tier === "signature").map((entry) => (
            <TemplateFramePreview
              key={entry.kind}
              mode="motion"
              kind={entry.kind}
              themeId={s.motionThemeId}
              customAccent={s.motionAccentColor}
              label={entry.name}
              tagline={entry.tagline}
              onClick={() => addMotionGraphicAt(entry.kind, s.currentTime)}
            />
          ))}
        </div>
        <details className="group rounded-xl border border-line bg-panel2/60 p-2">
          <summary className="cursor-pointer list-none flex items-center justify-between text-[11px] font-semibold text-dune-300 hover:text-cream select-none">
            <span>More styles (legacy)</span>
            <span className="font-mono text-[10px] text-dune-400 group-open:rotate-180 transition-transform">▾</span>
          </summary>
          <div className="grid grid-cols-2 gap-2 mt-2.5">
            {MOTION_GRAPHIC_CATALOG.filter((e) => e.tier !== "signature").map((entry) => (
              <TemplateFramePreview
                key={entry.kind}
                mode="motion"
                kind={entry.kind}
                themeId={s.motionThemeId}
                customAccent={s.motionAccentColor}
                label={entry.name}
                tagline={entry.tagline}
                onClick={() => addMotionGraphicAt(entry.kind, s.currentTime)}
              />
            ))}
          </div>
        </details>
      </Section>
    </div>
  );
}

/* ---------------- Step 4: Zoom & Virtual Multi-Cam ---------------- */

function StepZoom() {
  const {
    s,
    setSettings,
    setActiveStep,
    setVirtualCamEnabled,
    setCameraTransitionAll,
    setSelectedCameraId,
    addCameraSegment,
    updateCameraSegment,
    deleteCameraSegment,
    rescanVirtualCameras,
    swapCameraSides,
    setEffectsEnabled,
    addVideoEffectAt,
    removeVideoEffect,
    addZoomAt,
    removeZoom,
    seek,
    setSelectedZoomIdx,
  } = useStudio();

  const hasStep1 = Boolean(s.aiBlueprint || s.analysis);
  const speakerBadge =
    s.faceProfile && s.faceProfile.speakerCount > 0
      ? `${s.faceProfile.speakerCount} Speaker${s.faceProfile.speakerCount === 1 ? "" : "s"} Detected`
      : null;

  return (
    <div>
      {!hasStep1 && (
        <div className="mb-4 rounded-xl border border-gold/40 bg-gold/10 p-3 text-xs text-gold flex items-center justify-between gap-2">
          <span>Tip: Run Step 1 (Smart Cut) first so cuts &amp; angles snap cleanly.</span>
          <button
            type="button"
            onClick={() => setActiveStep("cut")}
            className="shrink-0 underline font-bold"
          >
            Go
          </button>
        </div>
      )}

      {/* Virtual Multi-Cam (MediaPipe FaceLandmarker Active-Speaker Switching) */}
      <Section
        title="Virtual Multi-Cam"
        right={
          speakerBadge ? (
            <span className="px-1.5 py-0.5 rounded bg-keep/15 border border-keep/40 text-keep font-mono font-bold text-[9px] uppercase tracking-wider">
              {speakerBadge}
            </span>
          ) : undefined
        }
      >
        <div className="rounded-xl border border-line bg-panel2 p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-cream font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={s.virtualCamEnabled}
                onChange={(e) => setVirtualCamEnabled(e.target.checked)}
              />
              Auto 3-Cam angle switching
            </label>
            <button
              type="button"
              disabled={!s.videoUrl || s.cameraScanning}
              onClick={() => void rescanVirtualCameras()}
              className="chip rounded-md px-2 py-1 text-[10px] font-mono font-bold text-keep hover:border-keep disabled:opacity-40"
            >
              {s.cameraScanning ? "Scanning…" : "Re-scan Faces"}
            </button>
          </div>

          {/* Transition toggle: Broadcast Cut vs Smooth Pan */}
          <div className="grid grid-cols-2 gap-1.5">
            {(["cut", "smooth"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setCameraTransitionAll(mode)}
                className={`rounded-md py-1.5 text-[11px] font-mono font-bold border transition-colors ${
                  s.cameraTransition === mode
                    ? "bg-keep text-ink border-keep"
                    : "bg-ink border-line text-dune-300 hover:text-cream"
                }`}
              >
                {mode === "cut" ? "Broadcast Cut" : "Smooth Pan"}
              </button>
            ))}
          </div>

          {/* 1-click Left <-> Right speaker flip */}
          {s.cameraSegments.length > 0 && (
            <button
              type="button"
              onClick={swapCameraSides}
              className="chip w-full rounded-md py-1.5 text-[11px] font-mono font-bold text-gold hover:border-gold"
            >
              ⇄ Swap Left / Right Speakers
            </button>
          )}

          {/* Quick-add buttons at playhead */}
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                ["wide", "+ Wide"],
                ["speaker_left", "+ Left"],
                ["speaker_right", "+ Right"],
              ] as const
            ).map(([angle, label]) => (
              <button
                key={angle}
                type="button"
                disabled={!s.duration}
                onClick={() => addCameraSegment(angle)}
                className="chip rounded-md py-1 text-[10px] font-mono font-bold hover:border-keep disabled:opacity-40"
              >
                {label}
              </button>
            ))}
          </div>

          {/* Editable Camera Segments List */}
          {s.cameraSegments.length > 0 ? (
            <div className="space-y-1.5 max-h-[190px] overflow-y-auto pt-1">
              {s.cameraSegments.map((seg) => {
                const selected = s.selectedCameraId === seg.id;
                return (
                  <div
                    key={seg.id}
                    onClick={() => {
                      setSelectedCameraId(seg.id);
                      seek(seg.start);
                    }}
                    className={`rounded-lg p-2 text-[10px] border cursor-pointer transition-colors ${
                      selected ? "bg-ink border-keep" : "bg-ink/60 border-line/60 hover:border-dune-500"
                    }`}
                  >
                    <div className="flex items-center gap-1.5 mb-1.5">
                      <select
                        value={seg.angle}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          const angle = e.target.value as CameraAngle;
                          const anchor =
                            angle === "speaker_left"
                              ? s.faceProfile?.left ?? { x: 0.28, y: 0.42, scale: 1.7 }
                              : angle === "speaker_right"
                                ? s.faceProfile?.right ?? { x: 0.72, y: 0.42, scale: 1.7 }
                                : { x: 0.5, y: 0.5, scale: 1.0 };
                          updateCameraSegment(seg.id, {
                            angle,
                            focusX: anchor.x,
                            focusY: anchor.y,
                            scale: anchor.scale,
                            label: angle === "speaker_left" ? "Left" : angle === "speaker_right" ? "Right" : "Wide",
                          });
                        }}
                        className="bg-panel2 border border-line rounded px-1.5 py-0.5 font-mono font-bold text-keep"
                      >
                        <option value="wide">Wide</option>
                        <option value="speaker_left">Left</option>
                        <option value="speaker_right">Right</option>
                      </select>
                      <input
                        type="number"
                        step="0.1"
                        min={0}
                        value={Number(seg.start.toFixed(1))}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) =>
                          updateCameraSegment(seg.id, {
                            start: Math.max(0, Math.min(seg.end - 0.5, +e.target.value)),
                          })
                        }
                        className="w-11 bg-panel2 border border-line rounded px-1 py-0.5 font-mono text-cream"
                        aria-label="Camera segment start"
                      />
                      <span className="text-dune-600">→</span>
                      <input
                        type="number"
                        step="0.1"
                        value={Number(seg.end.toFixed(1))}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) =>
                          updateCameraSegment(seg.id, {
                            end: Math.max(seg.start + 0.5, +e.target.value),
                          })
                        }
                        className="w-11 bg-panel2 border border-line rounded px-1 py-0.5 font-mono text-cream"
                        aria-label="Camera segment end"
                      />
                      <div className="flex-1" />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteCameraSegment(seg.id);
                        }}
                        className="text-cut font-bold px-1"
                        aria-label="Delete camera segment"
                      >
                        ✕
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-dune-500">Zoom</span>
                      <input
                        type="range"
                        min={1.0}
                        max={2.2}
                        step={0.05}
                        value={seg.scale}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => updateCameraSegment(seg.id, { scale: +e.target.value })}
                        className="flex-1"
                      />
                      <span className="font-mono tabular-nums text-cream w-8 text-right">
                        {seg.scale.toFixed(2)}×
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-[10px] text-dune-500">
              Click Re-scan Faces to detect speakers automatically, or add angles above.
            </p>
          )}
        </div>
      </Section>

      <Section title="Auto punch-in zooms">
        <label className="flex items-center gap-2 text-xs text-dune-300 mb-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={s.settings.autoZoomEnabled}
            onChange={(e) => setSettings({ autoZoomEnabled: e.target.checked })}
          />
          Smooth ease-in/out zoom punches
        </label>

        <div className="mb-3">
          <div className="flex justify-between text-xs mb-1">
            <span className="text-dune-400">Zoom intensity</span>
            <span className="text-accent font-mono tabular-nums">{s.settings.autoZoomIntensity.toFixed(2)}×</span>
          </div>
          <input
            type="range"
            min={1.05}
            max={1.25}
            step={0.01}
            value={s.settings.autoZoomIntensity}
            onChange={(e) => setSettings({ autoZoomIntensity: +e.target.value })}
            disabled={!s.settings.autoZoomEnabled}
            className="w-full"
          />
        </div>

        <label className="flex items-center gap-2 text-xs text-dune-400 mb-3 cursor-pointer">
          <input
            type="checkbox"
            checked={s.settings.autoZoomEvery4s}
            disabled={!s.settings.autoZoomEnabled}
            onChange={(e) => setSettings({ autoZoomEvery4s: e.target.checked })}
          />
          Auto-zoom every 4s (interval mode)
        </label>

        <button
          type="button"
          disabled={!s.duration}
          onClick={() => addZoomAt(s.currentTime)}
          className="btn-accent w-full rounded-xl py-2 text-xs disabled:opacity-40 mb-3"
        >
          + Add Zoom at Playhead ({fmtTime(s.currentTime, true)})
        </button>

        {s.zoomPoints.length > 0 && (
          <div className="space-y-1.5 max-h-[180px] overflow-y-auto">
            {s.zoomPoints.map((z, idx) => (
              <div
                key={`${idx}-${z.time}`}
                className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs border ${
                  s.selectedZoomIdx === idx ? "bg-panel2 border-gold" : "bg-panel2/60 border-transparent"
                }`}
              >
                <span className="text-gold text-[10px]">◆</span>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedZoomIdx(idx);
                    seek(z.time);
                  }}
                  className="font-mono tabular-nums text-cream hover:text-accent"
                >
                  {fmtTime(z.time, true)}
                </button>
                <span className="font-mono text-[10px] text-dune-400">{z.scale.toFixed(2)}×</span>
                <span className="text-[10px] text-dune-500 truncate">{z.reason ?? "Zoom"}</span>
                <div className="flex-1" />
                <button
                  type="button"
                  onClick={() => removeZoom(idx)}
                  className="text-cut text-xs"
                  aria-label="Delete zoom keyframe"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}
      </Section>

      {/* AI Auto-Effects & Transitions */}
      <Section
        title="Effects & Transitions"
        right={
          <span className="text-[10px] font-mono text-dune-400">
            {s.videoEffects.length}
          </span>
        }
      >
        <label className="flex items-center gap-2 text-xs text-dune-300 mb-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={s.effectsEnabled}
            onChange={(e) => setEffectsEnabled(e.target.checked)}
          />
          Enable video effects &amp; transitions
        </label>

        <div className="grid grid-cols-2 gap-1.5 mb-2.5">
          {VIDEO_EFFECT_CATALOG.map((ef) => (
            <button
              key={ef.kind}
              type="button"
              disabled={!s.duration}
              onClick={() => addVideoEffectAt(ef.kind as VideoEffectKind, s.currentTime)}
              title={ef.description}
              className="chip rounded-lg px-2 py-1.5 text-[10px] font-mono font-bold hover:border-accent disabled:opacity-40 text-left truncate"
            >
              + {ef.shortLabel}
            </button>
          ))}
        </div>

        {s.videoEffects.length > 0 ? (
          <div className="space-y-1.5 max-h-[160px] overflow-y-auto">
            {s.videoEffects.map((ef) => (
              <div
                key={ef.id}
                className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs bg-panel2/60 border border-line/60"
              >
                <span className="text-accent text-[10px]">✦</span>
                <button
                  type="button"
                  onClick={() => seek(ef.start)}
                  className="font-mono tabular-nums text-cream hover:text-accent shrink-0"
                >
                  {fmtTime(ef.start, true)}
                </button>
                <span className="text-[10px] text-dune-300 truncate">{ef.label}</span>
                <div className="flex-1" />
                <button
                  type="button"
                  onClick={() => removeVideoEffect(ef.id)}
                  className="text-cut text-xs shrink-0"
                  aria-label="Delete effect"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[10px] text-dune-500">
            AI places effects automatically — or drop one at the playhead above.
          </p>
        )}
      </Section>

      {/* DSLR Background Bokeh Blur (V4.0A) */}
      <Section title="Background bokeh blur">
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              ["off", "Off"],
              ["smart_beats", "Smart Beats"],
              ["always_bokeh", "Always Bokeh"],
              ["studio_backdrop", "Studio Backdrop"],
            ] as Array<[BgBlurMode, string]>
          ).map(([id, label]) => {
            const active = (s.settings.bgBlurMode ?? "smart_beats") === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSettings({ bgBlurMode: id })}
                className={`rounded-lg py-1.5 px-2 text-[10px] font-mono font-bold border transition-colors ${
                  active
                    ? "bg-accent text-ink border-accent"
                    : "bg-ink border-line text-dune-300 hover:border-accent"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
        <p className="text-[10px] text-dune-500 mt-1.5 leading-relaxed">
          Smart Beats smoothly ramps 0 → 10px DSLR blur on emphasis titles, stamps &amp; orbit cards.
        </p>
      </Section>

      <Section title="Smart auto-reframe">
        <div className="grid grid-cols-4 gap-2 mb-2.5">
          {(["original", "9:16", "1:1", "16:9"] as const).map((r) => (
            <button
              key={r}
              onClick={() => setSettings({ ratio: r })}
              className={`rounded-lg py-1.5 text-[11px] font-bold ${
                s.settings.ratio === r ? "bg-accent text-ink border border-accent" : "chip text-dune-300"
              }`}
            >
              {r === "original" ? "Orig" : r}
            </button>
          ))}
        </div>
        {s.settings.ratio !== "original" && (
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-dune-400">Horizontal focus offset</span>
              <span className="text-accent font-mono tabular-nums">{Math.round(s.settings.reframeOffsetX * 100)}%</span>
            </div>
            <input
              type="range"
              min={-1}
              max={1}
              step={0.05}
              value={s.settings.reframeOffsetX}
              onChange={(e) => setSettings({ reframeOffsetX: +e.target.value })}
              className="w-full"
            />
          </div>
        )}
      </Section>
    </div>
  );
}

/* ---------------- Step 5: Dedicated B-Roll Tab (Pexels + Pixabay + 3 Display Modes) ---------------- */

const BROLL_QUICK_CHIPS = [
  "office laptop",
  "startup team",
  "city skyline",
  "coffee desk",
  "podcast mic",
  "money chart",
];

function StepBroll() {
  const {
    s,
    seek,
    setBrollEnabled,
    setDefaultBrollMode,
    setSelectedBrollId,
    addBrollClip,
    updateBrollClip,
    removeBrollClip,
    showToast,
  } = useStudio();

  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [error, setError] = useState("");
  const [items, setItems] = useState<BrollStockItem[]>([]);
  const [swappingId, setSwappingId] = useState<string | null>(null);
  const orientation = s.settings.ratio === "16:9" ? "landscape" : "portrait";

  const runSearch = async (rawQ: string) => {
    const q = rawQ.trim();
    if (!q) return;
    setQuery(q);
    setLoading(true);
    setError("");
    try {
      const res = await searchBrollStock(q, orientation, 6);
      setConfigured(res.configured);
      setItems(res.items);
      if (res.configured && res.items.length === 0) {
        setError("No stock clips matched that keyword.");
      }
    } catch (e) {
      setError((e as Error).message || "Stock search failed.");
    } finally {
      setLoading(false);
    }
  };

  const handlePickStock = (item: BrollStockItem) => {
    const videoUrl = getProxiedBrollUrl(item.videoUrl);
    const thumb = item.thumbnailUrl || item.thumbnail;
    const provider = item.provider ?? (item.id.startsWith("pxb-") ? "pixabay" : "pexels");
    const targetSwap = swappingId ?? s.selectedBrollId;
    if (targetSwap && s.brollClips.some((b) => b.id === targetSwap)) {
      updateBrollClip(targetSwap, {
        source: provider,
        provider,
        mediaType: "video",
        url: videoUrl,
        thumbnail: thumb,
        query: query.trim() || item.keyword || "B-roll",
        keyword: query.trim() || item.keyword || "B-roll",
        author: item.author,
      });
      setSwappingId(null);
      showToast(`Swapped B-roll (${provider})`);
      return;
    }

    const start = Math.max(0, Math.round(s.currentTime * 100) / 100);
    const maxEnd = s.duration > start + 0.5 ? Math.min(s.duration, start + 3.5) : start + 3.5;
    addBrollClip({
      id: uid(),
      start,
      end: Math.round(Math.max(start + 0.5, maxEnd) * 100) / 100,
      source: provider,
      provider,
      mediaType: "video",
      url: videoUrl,
      thumbnail: thumb,
      query: query.trim() || item.keyword || "B-roll",
      keyword: query.trim() || item.keyword || "B-roll",
      layout: s.defaultBrollMode === "pip" ? "card" : "full",
      displayMode: s.defaultBrollMode,
      author: item.author,
    });
  };

  return (
    <div>
      {/* Global Auto B-Roll Toggle & Default Mode */}
      <Section title="B-Roll settings">
        <div className="rounded-xl border border-line bg-panel2 p-3 space-y-2.5">
          <label className="flex items-center gap-2 text-xs font-bold text-cream cursor-pointer">
            <input
              type="checkbox"
              checked={s.brollEnabled}
              onChange={(e) => setBrollEnabled(e.target.checked)}
            />
            Show B-Roll overlays in preview &amp; export
          </label>
          <div>
            <span className="text-[9px] font-mono uppercase tracking-wider text-dune-400 block mb-1">
              Default Display Mode
            </span>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  ["fullscreen", "Full Screen"],
                  ["split", "Split Screen"],
                  ["pip", "PiP Card"],
                ] as Array<[BrollDisplayMode, string]>
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setDefaultBrollMode(mode)}
                  className={`rounded py-1.5 text-[10px] font-mono font-bold border transition-colors ${
                    s.defaultBrollMode === mode
                      ? "bg-gold text-ink border-gold"
                      : "bg-ink border-line text-dune-300 hover:border-gold"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </Section>

      {/* Placed B-Roll Clips List */}
      <Section title={`Timeline clips (${s.brollClips.length})`}>
        {s.brollClips.length === 0 ? (
          <p className="text-xs text-dune-500">
            No B-roll clips placed yet. Search Pexels &amp; Pixabay below to insert a 3.5s clip at the playhead.
          </p>
        ) : (
          <div className="space-y-2 max-h-[260px] overflow-y-auto pr-0.5">
            {s.brollClips.map((b) => {
              const selected = s.selectedBrollId === b.id;
              const status = s.brollMediaStatus[b.id];
              const curMode: BrollDisplayMode = b.displayMode ?? (b.layout === "card" ? "pip" : "fullscreen");
              return (
                <div
                  key={b.id}
                  onClick={() => {
                    setSelectedBrollId(b.id);
                    seek(b.start);
                  }}
                  className={`rounded-xl border p-2 cursor-pointer transition-colors ${
                    selected ? "bg-panel2 border-gold" : "bg-ink/60 border-line hover:border-dune-500"
                  }`}
                >
                  <div className="flex items-center gap-2 mb-1.5">
                    {b.thumbnail ? (
                      <img
                        loading="lazy"
                        src={b.thumbnail}
                        alt={b.keyword || b.query || "B-roll"}
                        className="w-12 h-8 rounded object-cover border border-line shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-8 rounded bg-panel2 border border-line grid place-items-center text-[9px] font-mono text-gold shrink-0">
                        CLIP
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-bold text-cream truncate">
                        {b.keyword || b.query || "B-roll clip"}
                      </div>
                      <div className="flex items-center gap-1.5 text-[9px] font-mono text-dune-400">
                        <span className="tabular-nums">
                          {fmtTime(b.start, true)}–{fmtTime(b.end, true)}
                        </span>
                        <span
                          className={`px-1 rounded text-[8px] uppercase font-bold ${
                            status === "ready"
                              ? "bg-keep/20 text-keep"
                              : status === "error"
                                ? "bg-cut/20 text-cut"
                                : "bg-panel2 text-dune-400"
                          }`}
                        >
                          {status === "ready" ? "Ready" : status === "error" ? "Error" : b.provider ?? b.source}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        ["fullscreen", "Full"],
                        ["split", "Split"],
                        ["pip", "PiP"],
                      ] as Array<[BrollDisplayMode, string]>
                    ).map(([m, lbl]) => (
                      <button
                        key={m}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          updateBrollClip(b.id, {
                            displayMode: m,
                            layout: m === "pip" ? "card" : "full",
                          });
                        }}
                        className={`px-2 py-0.5 rounded text-[9px] font-mono font-bold border ${
                          curMode === m
                            ? "bg-gold text-ink border-gold"
                            : "bg-ink border-line text-dune-400 hover:text-cream"
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                    <div className="flex-1" />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSwappingId(b.id);
                        setSelectedBrollId(b.id);
                        void runSearch(b.keyword || b.query || "office");
                      }}
                      className="text-[10px] font-mono font-bold text-gold hover:underline px-1"
                    >
                      Swap
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeBrollClip(b.id);
                      }}
                      className="text-[10px] font-bold text-cut hover:underline px-1"
                    >
                      Del
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Section>

      {/* Live Stock Search (Pexels + Pixabay) */}
      <Section
        title={swappingId ? "Swap selected clip" : "Stock search (Pexels & Pixabay)"}
        right={
          swappingId ? (
            <button
              type="button"
              onClick={() => setSwappingId(null)}
              className="text-[10px] text-dune-400 hover:text-cream"
            >
              Cancel swap
            </button>
          ) : undefined
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runSearch(query);
          }}
          className="flex gap-1.5 mb-2"
        >
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search stock videos…"
            className="flex-1 bg-ink border border-line rounded-lg px-2.5 py-1.5 text-xs text-cream focus:outline-none focus:border-gold"
          />
          <button
            type="submit"
            disabled={loading || !query.trim()}
            className="btn-accent rounded-lg px-3 py-1.5 text-xs disabled:opacity-40"
          >
            {loading ? "…" : "Go"}
          </button>
        </form>

        <div className="flex flex-wrap gap-1 mb-2.5">
          {BROLL_QUICK_CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => void runSearch(chip)}
              className="chip rounded-full px-2 py-0.5 text-[9px] font-mono hover:border-gold"
            >
              {chip}
            </button>
          ))}
        </div>

        {!configured && (
          <p className="text-[11px] text-gold bg-gold/10 border border-gold/40 rounded-lg p-2">
            Stock B-Roll API keys are not configured on the server yet.
          </p>
        )}
        {error && <p className="text-[11px] text-cut mb-2">{error}</p>}

        {items.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handlePickStock(item)}
                className="group relative aspect-video rounded-lg overflow-hidden border-2 border-line hover:border-gold bg-ink text-left"
              >
                <img
                  loading="lazy"
                  src={item.thumbnailUrl || item.thumbnail}
                  alt={item.author}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                />
                <span className="absolute top-1 left-1 px-1 py-0.5 rounded bg-ink/85 text-[8px] font-mono uppercase text-gold">
                  {item.provider ?? (item.id.startsWith("pxb-") ? "pixabay" : "pexels")}
                </span>
                <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-ink/85 text-[8px] font-mono text-cream">
                  {Math.round(item.duration)}s
                </span>
              </button>
            ))}
          </div>
        )}
      </Section>
    </div>
  );
}

/* ---------------- Step 6: Audio & SFX ---------------- */

function StepAudio() {
  const { s, setSettings, uploadCustomMusic, clearCustomMusic } = useStudio();
  const musicInputRef = useRef<HTMLInputElement>(null);
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [previewNonce, setPreviewNonce] = useState(0);

  useEffect(() => {
    return () => {
      stopPreviewMusic();
    };
  }, []);

  return (
    <div>
      <style>{`@keyframes zc-music-fill { from { width: 0%; } to { width: 100%; } }`}</style>
      <Section title="Studio enhancer">
        <div className="rounded-xl border border-line bg-panel2 p-3 space-y-3">
          <div>
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={s.settings.voicePolish}
                onChange={(e) => setSettings({ voicePolish: e.target.checked })}
                className="mt-0.5"
              />
              <div>
                <div className="text-xs font-bold text-cream">Studio Voice Enhancer</div>
                <div className="text-[11px] text-dune-400 mt-0.5 leading-relaxed">
                  85 Hz rumble cut, adaptive noise reducer, 4-band broadcast EQ, compressor &amp;{" "}
                  <span className="font-mono text-dune-200">-14 LUFS</span> loudness.
                </div>
              </div>
            </label>
            {s.settings.voicePolish && (
              <div className="space-y-2 mt-2">
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ["natural", "Natural"],
                      ["podcast_pro", "Podcast Pro"],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setSettings({ voiceEnhanceStrength: id })}
                      className={`rounded-lg py-1 text-[10px] font-mono font-bold border ${
                        (s.settings.voiceEnhanceStrength ?? "podcast_pro") === id
                          ? "bg-accent text-ink border-accent"
                          : "bg-ink border-line text-dune-300 hover:border-accent"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <label className="flex items-center justify-between gap-2 rounded-lg bg-ink/70 border border-line px-2.5 py-1.5 cursor-pointer text-[11px]">
                  <span className="text-cream font-semibold">Auto Noise Removal</span>
                  <input
                    type="checkbox"
                    checked={s.settings.autoNoiseRemoval !== false}
                    onChange={(e) => setSettings({ autoNoiseRemoval: e.target.checked })}
                  />
                </label>
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-line/70">
            <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-dune-400 mb-1.5">
              Video Quality Enhancer
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ["off", "Off"],
                  ["studio_crisp", "Studio Crisp"],
                  ["cinema_pop", "Cinema Pop"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSettings({ videoEnhanceMode: id })}
                  className={`rounded-lg py-1 text-[10px] font-mono font-bold border ${
                    (s.settings.videoEnhanceMode ?? "studio_crisp") === id
                      ? "bg-accent text-ink border-accent"
                      : "bg-ink border-line text-dune-300 hover:border-accent"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </Section>

      <Section title="Background mood music">
        <div className="grid grid-cols-2 gap-2 mb-3">
          {MUSIC_TRACKS.map((track) => {
            const selected = s.settings.musicTrackId === track.id;
            const isPreviewing = previewingId === track.id;
            return (
              <button
                key={track.id}
                type="button"
                onClick={() => {
                  if (track.id === "custom" && !s.customMusicName) {
                    musicInputRef.current?.click();
                    return;
                  }
                  if (isPreviewing) {
                    stopPreviewMusic();
                    setPreviewingId(null);
                    return;
                  }
                  setSettings({ musicTrackId: track.id as MusicTrackId });
                  if (track.id === "none" || track.id === "custom") {
                    stopPreviewMusic();
                    setPreviewingId(null);
                    return;
                  }
                  setPreviewingId(track.id);
                  setPreviewNonce((n) => n + 1);
                  playPreviewMusicNote(track.id, s.settings.musicVolume, () => {
                    setPreviewingId((cur) => (cur === track.id ? null : cur));
                  });
                }}
                className={`relative overflow-hidden rounded-lg px-2.5 py-2 text-left transition-colors ${
                  selected ? "bg-accent text-ink border border-accent" : "chip hover:border-accent"
                }`}
              >
                {isPreviewing && (
                  <span
                    key={`${track.id}-${previewNonce}`}
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-y-0 left-0 ${
                      selected ? "bg-ink/20" : "bg-accent/20"
                    }`}
                    style={{ animation: "zc-music-fill 2.5s linear forwards" }}
                  />
                )}
                <div className="relative flex items-center justify-between gap-1">
                  <span className="text-xs font-bold truncate">{track.label}</span>
                  {isPreviewing && (
                    <span className={`font-mono text-[9px] font-bold uppercase shrink-0 ${selected ? "text-ink/85" : "text-accent"}`}>
                      Previewing
                    </span>
                  )}
                </div>
                <div className={`relative text-[10px] truncate ${selected ? "text-ink/80" : "text-dune-500"}`}>
                  {track.id === "custom" && s.customMusicName ? s.customMusicName : track.desc}
                </div>
              </button>
            );
          })}
        </div>

        <input
          ref={musicInputRef}
          type="file"
          accept="audio/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void uploadCustomMusic(f);
            e.target.value = "";
          }}
        />

        <div className="flex items-center justify-between gap-2 mb-3">
          <button
            onClick={() => musicInputRef.current?.click()}
            className="chip rounded-lg px-3 py-1.5 text-[11px] font-semibold hover:border-accent"
          >
            {s.customMusicName ? "Replace custom track" : "Upload local audio track"}
          </button>
          {s.customMusicName && (
            <button onClick={clearCustomMusic} className="text-[11px] text-cut hover:underline">
              remove
            </button>
          )}
        </div>

        <div className="mb-3">
          <div className="flex justify-between text-xs mb-1">
            <span className="text-dune-400">Music volume</span>
            <span className="text-accent font-mono tabular-nums">{Math.round(s.settings.musicVolume * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={s.settings.musicVolume}
            onChange={(e) => setSettings({ musicVolume: +e.target.value })}
            disabled={s.settings.musicTrackId === "none"}
            className="w-full"
          />
        </div>

        <label className="flex items-center gap-2 text-xs text-dune-300 cursor-pointer">
          <input
            type="checkbox"
            checked={s.settings.autoDucking}
            onChange={(e) => setSettings({ autoDucking: e.target.checked })}
            disabled={s.settings.musicTrackId === "none"}
          />
          Auto-duck music to <span className="font-mono text-gold">-22 dB</span> during speech
        </label>
      </Section>

      <Section title="Auto SFX sync">
        <label className="flex items-center gap-2 text-xs text-dune-300 mb-3 cursor-pointer">
          <input
            type="checkbox"
            checked={s.settings.sfxEnabled}
            onChange={(e) => setSettings({ sfxEnabled: e.target.checked })}
          />
          Whoosh / pop / flash on zooms &amp; 3s hook
        </label>
        <div className="mb-3">
          <div className="flex justify-between text-xs mb-1">
            <span className="text-dune-400">SFX volume</span>
            <span className="text-accent font-mono tabular-nums">{Math.round(s.settings.sfxVolume * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={s.settings.sfxVolume}
            onChange={(e) => setSettings({ sfxVolume: +e.target.value })}
            disabled={!s.settings.sfxEnabled}
            className="w-full"
          />
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {(["whoosh", "pop", "tick_rise", "shutter", "riser", "thud"] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => playPreviewSfx(kind, s.settings.sfxVolume)}
              className="chip rounded-lg py-1.5 text-[11px] font-mono capitalize hover:border-accent"
            >
              ▶ {kind.replace("_", " ")}
            </button>
          ))}
          <button
            type="button"
            onClick={() => playPreviewSfx("thud", Math.min(1, (s.settings.sfxVolume || 0.35) * 1.2))}
            className="chip rounded-lg py-1.5 text-[11px] font-mono capitalize hover:border-accent"
          >
            ▶ slam
          </button>
        </div>
      </Section>
    </div>
  );
}

/* ---------------- Step 7: Export + Applied Layers Summary + Brand Kit + Copy Pack ---------------- */

function StepExport() {
  const { s, setSettings, updateBrandKit, exportNow, cancelExport, openUpgrade, downloadSrt, downloadVtt, showToast } = useStudio();
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [s.exporting.logs]);

  const [burnSupported, setBurnSupported] = useState<boolean | null>(null);
  useEffect(() => {
    if (s.webcodecsSupported) {
      setBurnSupported(true);
      return;
    }
    import("@/lib/ffmpeg").then(({ supportsDrawtext }) =>
      supportsDrawtext()
        .then(setBurnSupported)
        .catch(() => setBurnSupported(false))
    );
  }, [s.webcodecsSupported]);

  const copyText = (text: string, label: string) => {
    void navigator.clipboard?.writeText(text);
    showToast(`${label} copied`);
  };

  const fastModeOn = s.settings.fastMode;
  const outputSec = keepSegments(s.cuts, s.duration).reduce((a, k) => a + (k.end - k.start), 0);
  const durationGuard = checkExportDurationGuard(outputSec, s.deviceProfile);
  const activeEngineLabel = fastModeOn
    ? "ffmpeg (stream copy)"
    : s.webcodecsSupported === true
      ? `WebCodecs (${s.deviceProfile.maxExportEdge >= 3840 ? "4K" : s.deviceProfile.maxExportEdge >= 1920 ? "1080p" : "720p"} · 30fps)`
      : s.webcodecsSupported === false
        ? "ffmpeg fallback"
        : "Detecting…";

  const hasCuts = s.cuts.some((c) => !c.disabled);
  const hasCaps = s.captionsOn && s.captions.length > 0;
  const hasZooms = s.settings.autoZoomEnabled && (s.zoomPoints.length > 0 || s.settings.autoZoomEvery4s);
  const hasAudio = s.settings.voicePolish || s.settings.musicTrackId !== "none" || s.settings.sfxEnabled;

  return (
    <div>
      {/* Applied Layers Summary */}
      <div className="mb-4 rounded-xl border border-line bg-panel2 p-2.5 flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-mono">
        <span className={hasCuts ? "text-keep font-bold" : "text-dune-500"}>Cuts {hasCuts ? "✓" : "–"}</span>
        <span className="text-dune-700">·</span>
        <span className={hasCaps ? "text-keep font-bold" : "text-dune-500"}>Captions {hasCaps ? "✓" : "–"}</span>
        <span className="text-dune-700">·</span>
        <span className={hasZooms ? "text-keep font-bold" : "text-dune-500"}>Zooms {hasZooms ? "✓" : "–"}</span>
        <span className="text-dune-700">·</span>
        <span className={hasAudio ? "text-keep font-bold" : "text-dune-500"}>Audio {hasAudio ? "✓" : "–"}</span>
      </div>

      {/* Device Profile Guardrail */}
      <div
        className={`mb-4 rounded-xl border p-2.5 text-[11px] leading-relaxed ${
          !durationGuard.allowed
            ? "border-cut/60 bg-cut/10 text-cut"
            : durationGuard.warning
              ? "border-gold/50 bg-gold/10 text-gold"
              : "border-line bg-panel2/70 text-dune-400"
        }`}
      >
        <div className="font-mono font-bold uppercase tracking-wider text-[10px] mb-0.5">
          {s.deviceProfile.tier === "budget_mobile"
            ? "Mobile / ≤4 GB Guardrail"
            : s.deviceProfile.allow4k
              ? "Desktop Pro Export"
              : "Device Export Profile"}
        </div>
        <div>{durationGuard.warning ?? s.deviceProfile.note}</div>
      </div>

      {/* Mid-export WebCodecs failure -> 1-click FFmpeg.wasm fallback */}
      {s.exportFallbackError && !s.exporting.active && (
        <div className="mb-4 rounded-xl border border-gold/60 bg-gold/10 p-3 text-xs">
          <div className="font-bold text-gold mb-1">WebCodecs stopped mid-export</div>
          <p className="text-[11px] text-dune-300 leading-relaxed mb-2.5">{s.exportFallbackError}</p>
          <button
            onClick={() => void exportNow("ffmpeg")}
            className="w-full rounded-lg border border-gold bg-panel2 hover:bg-gold/20 text-gold text-xs font-bold py-2"
          >
            Retry with FFmpeg.wasm fallback
          </button>
        </div>
      )}

      <Section
        title="Output"
        right={<span className="chip rounded-md px-2 py-0.5 text-[10px] font-mono text-keep">{activeEngineLabel}</span>}
      >
        <label className="text-xs text-dune-400 block mb-1.5">
          Aspect ratio {fastModeOn && <span className="text-gold">(off in Fast mode)</span>}
        </label>
        <div className={`grid grid-cols-4 gap-2 mb-3 ${fastModeOn ? "opacity-45 pointer-events-none" : ""}`}>
          {(["original", "9:16", "1:1", "16:9"] as const).map((r) => (
            <button
              key={r}
              disabled={fastModeOn}
              onClick={() => setSettings({ ratio: r })}
              className={`rounded-lg py-1.5 text-[11px] font-bold ${
                s.settings.ratio === r ? "bg-accent text-ink border border-accent" : "chip text-dune-300"
              }`}
            >
              {r === "original" ? "Orig" : r}
            </button>
          ))}
        </div>

        {/* Pro Export Settings */}
        <div className="space-y-3 mb-3">
          {/* Resolution */}
          <div>
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-dune-400">Resolution</span>
              <span className="font-mono text-cream uppercase">{s.settings.exportResolution ?? "1080p"}</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {(["480p", "720p", "1080p", "4k"] as ExportResolution[]).map((res) => {
                const proLocked = !s.isPro && (res === "1080p" || res === "4k");
                return (
                  <button
                    key={res}
                    type="button"
                    disabled={fastModeOn}
                    onClick={() => {
                      if (proLocked) {
                        openUpgrade(`Upgrade to Pro or Founder Lifetime to export in ${res === "4k" ? "4K" : res}.`);
                        return;
                      }
                      setSettings({ exportResolution: res });
                    }}
                    className={`relative rounded-lg py-1 text-[10px] font-mono font-bold uppercase ${
                      (s.settings.exportResolution ?? (s.isPro ? "1080p" : "720p")) === res
                        ? "bg-accent text-ink border border-accent"
                        : "chip text-dune-300"
                    }`}
                  >
                    {res === "4k" ? "4K" : res}
                    {proLocked && (
                      <span className="ml-0.5 text-[7px] text-gold font-bold">PRO</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* FPS */}
          <div>
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-dune-400">Frame Rate (FPS)</span>
              <span className="font-mono text-cream">{s.settings.exportFps ?? 30} fps</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {([24, 30, 60] as ExportFps[]).map((fpsVal) => {
                const proLocked = !s.isPro && fpsVal === 60;
                return (
                  <button
                    key={fpsVal}
                    type="button"
                    disabled={fastModeOn}
                    onClick={() => {
                      if (proLocked) {
                        openUpgrade("Upgrade to Pro or Founder Lifetime to export at 60 fps.");
                        return;
                      }
                      setSettings({ exportFps: fpsVal });
                    }}
                    className={`rounded-lg py-1 text-[10px] font-mono font-bold ${
                      (s.settings.exportFps ?? 30) === fpsVal
                        ? "bg-accent text-ink border border-accent"
                        : "chip text-dune-300"
                    }`}
                  >
                    {fpsVal} fps
                    {proLocked && (
                      <span className="ml-1 text-[7px] text-gold font-bold">PRO</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Video Bitrate Preset */}
          <div>
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-dune-400">Video Bitrate</span>
              <span className="font-mono text-accent">
                {(() => {
                  const p = s.settings.exportBitratePreset ?? "high";
                  const is4k = s.settings.exportResolution === "4k";
                  if (p === "draft") return "4 Mbps";
                  if (p === "balanced") return is4k ? "22 Mbps" : "12 Mbps";
                  if (p === "high") return is4k ? "32 Mbps" : "16 Mbps";
                  if (p === "master") return is4k ? "40 Mbps" : "24 Mbps";
                  if (p === "custom") return `${s.settings.exportCustomBitrateMbps ?? 16} Mbps`;
                  return is4k ? "32 Mbps" : "16 Mbps";
                })()}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1 mb-1.5">
              {(
                [
                  ["draft", "Draft 4M"],
                  ["balanced", "Bal 12M"],
                  ["high", "High 16M"],
                  ["master", "Master 24M"],
                  ["custom", "Custom"],
                ] as Array<[ExportBitratePreset, string]>
              ).map(([presetId, label]) => (
                <button
                  key={presetId}
                  type="button"
                  disabled={fastModeOn}
                  onClick={() => setSettings({ exportBitratePreset: presetId })}
                  className={`rounded-md py-1 px-1 text-[9px] font-mono font-bold ${
                    (s.settings.exportBitratePreset ?? "high") === presetId
                      ? "bg-accent text-ink border border-accent"
                      : "chip text-dune-300"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {(s.settings.exportBitratePreset ?? "high") === "custom" && (
              <input
                type="range"
                min={2}
                max={45}
                step={1}
                value={s.settings.exportCustomBitrateMbps ?? 14}
                onChange={(e) => setSettings({ exportCustomBitrateMbps: +e.target.value })}
                aria-label="Custom video bitrate Mbps"
                className="w-full"
              />
            )}
          </div>

          {/* Quick Studio Enhancer Toggles */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-panel2 border border-line px-2.5 py-2 text-[10px]">
            <label className="flex items-center gap-1.5 cursor-pointer text-cream font-bold">
              <input
                type="checkbox"
                checked={s.settings.voicePolish}
                onChange={(e) => setSettings({ voicePolish: e.target.checked })}
              />
              Voice DSP
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer text-cream font-bold">
              <input
                type="checkbox"
                checked={s.settings.autoNoiseRemoval !== false}
                disabled={!s.settings.voicePolish}
                onChange={(e) => setSettings({ autoNoiseRemoval: e.target.checked })}
              />
              Noise Removal
            </label>
            <select
              value={s.settings.videoEnhanceMode ?? "studio_crisp"}
              onChange={(e) => setSettings({ videoEnhanceMode: e.target.value as Settings["videoEnhanceMode"] })}
              aria-label="Video quality enhancer"
              className="bg-ink border border-line rounded px-1.5 py-0.5 text-[10px] font-mono text-cream"
            >
              <option value="off">Video: Off</option>
              <option value="studio_crisp">Video: Studio Crisp</option>
              <option value="cinema_pop">Video: Cinema Pop</option>
            </select>
          </div>

          {/* Audio Bitrate */}
          <div>
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-dune-400">Audio Bitrate</span>
              <span className="font-mono text-cream">{s.settings.exportAudioBitrateKbps ?? 192} kbps</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {([128, 192, 256] as ExportAudioBitrate[]).map((ab) => (
                <button
                  key={ab}
                  type="button"
                  disabled={fastModeOn}
                  onClick={() => setSettings({ exportAudioBitrateKbps: ab })}
                  className={`rounded-lg py-1 text-[10px] font-mono font-bold ${
                    (s.settings.exportAudioBitrateKbps ?? 192) === ab
                      ? "bg-accent text-ink border border-accent"
                      : "chip text-dune-300"
                  }`}
                >
                  {ab} kbps
                </button>
              ))}
            </div>
          </div>

          {/* Encoder Mode */}
          <div>
            <label className="text-[11px] text-dune-400 block mb-1">Encoder Mode</label>
            <select
              value={s.settings.exportEncoderMode ?? "auto"}
              onChange={(e) => setSettings({ exportEncoderMode: e.target.value as ExportEncoderMode })}
              className="w-full bg-panel2 border border-line rounded-lg px-2 py-1.5 text-[11px] font-mono text-cream"
            >
              <option value="auto">Auto (Hardware → Software)</option>
              <option value="software">Software Only (Most Compatible)</option>
              <option value="hardware">Hardware Only</option>
            </select>
          </div>

          {/* Live Estimated File Size Pill */}
          <div className="flex items-center justify-between rounded-lg bg-ink border border-line px-2.5 py-1.5 text-[10px] font-mono">
            <span className="text-dune-400">Estimated size</span>
            <span className="text-gold font-bold tabular-nums">
              ~
              {(() => {
                const p = s.settings.exportBitratePreset ?? "high";
                const is4k = s.settings.exportResolution === "4k";
                const vBps =
                  p === "draft"
                    ? 4_000_000
                    : p === "high"
                      ? is4k ? 32_000_000 : 16_000_000
                      : p === "master"
                        ? is4k ? 40_000_000 : 24_000_000
                        : p === "custom"
                          ? (s.settings.exportCustomBitrateMbps ?? 16) * 1_000_000
                          : is4k ? 22_000_000 : 12_000_000;
                const aBps = (s.settings.exportAudioBitrateKbps ?? 192) * 1000;
                const mb = ((vBps + aBps) * Math.max(0, outputSec)) / 8 / (1024 * 1024);
                return mb < 1 ? `${mb.toFixed(1)} MB` : `${Math.round(mb)} MB`;
              })()}
            </span>
          </div>
        </div>

        <label className="flex items-center gap-2.5 text-xs text-dune-300 mb-2 cursor-pointer">
          <input
            type="checkbox"
            checked={s.settings.fastMode}
            onChange={(e) => setSettings({ fastMode: e.target.checked })}
          />
          Fast mode <span className="text-dune-500">(stream copy, skips overlays)</span>
        </label>

        <label className={`flex items-center gap-2.5 text-xs mb-1 ${fastModeOn || burnSupported === false ? "opacity-45 cursor-not-allowed text-dune-400" : "cursor-pointer text-dune-300"}`}>
          <input
            type="checkbox"
            checked={!fastModeOn && s.settings.burnCaptions}
            disabled={fastModeOn || burnSupported === false}
            onChange={(e) => setSettings({ burnCaptions: e.target.checked })}
          />
          Burn captions, hook &amp; zoom overlays
        </label>
      </Section>

      {/* Brand Kit */}
      <Section title="Brand kit">
        <div className="rounded-xl border border-line bg-panel2 p-3 space-y-3">
          <div>
            <span className="block text-[11px] text-dune-400 mb-1.5">Accent color</span>
            <div className="flex items-center gap-2">
              {BRAND_ACCENT_SWATCHES.map((sw) => (
                <button
                  key={sw.hex}
                  onClick={() => updateBrandKit({ brandAccent: sw.hex })}
                  aria-label={`Set accent color to ${sw.label}`}
                  className={`w-6 h-6 rounded-full border-2 ${
                    s.settings.brandAccent.toLowerCase() === sw.hex.toLowerCase()
                      ? "border-cream scale-110"
                      : "border-ink"
                  }`}
                  style={{ background: sw.hex }}
                />
              ))}
              <input
                type="color"
                value={s.settings.brandAccent}
                onChange={(e) => updateBrandKit({ brandAccent: e.target.value })}
                className="w-7 h-6 bg-transparent border border-line rounded cursor-pointer"
                aria-label="Custom accent color picker"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {(["normal", "bold", "black"] as BrandFontWeight[]).map((w) => (
              <button
                key={w}
                onClick={() => updateBrandKit({ brandFontWeight: w })}
                className={`rounded-md py-1 text-[11px] capitalize font-bold ${
                  s.settings.brandFontWeight === w ? "bg-accent text-ink" : "bg-ink border border-line text-dune-300"
                }`}
              >
                {w}
              </button>
            ))}
          </div>

          <label className={`flex items-center justify-between gap-2 text-xs ${s.isPro ? "cursor-pointer text-dune-200" : "text-dune-400"}`}>
            <span className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={s.isPro && s.settings.hideWatermark}
                disabled={!s.isPro}
                onChange={(e) => updateBrandKit({ hideWatermark: e.target.checked })}
              />
              Remove ZeroCut watermark (Pro)
            </span>
            {!s.isPro && (
              <button
                type="button"
                onClick={() => openUpgrade("Upgrade to Pro for watermark-free 1080p/4K exports and Brand Kits.")}
                className="rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-widest bg-gold/15 text-gold border border-gold/40 hover:bg-gold/25"
              >
                Pro
              </button>
            )}
          </label>
        </div>
      </Section>

      {/* Export Actions */}
      {!s.exporting.active ? (
        <div className="space-y-2">
          <button
            onClick={() => void exportNow()}
            className="btn-accent w-full font-semibold rounded-xl py-3 text-sm disabled:opacity-40"
            disabled={!s.file || !durationGuard.allowed}
          >
            Export MP4 — {fmtTime(outputSec)} final
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={!s.captions.length}
              onClick={downloadSrt}
              className="chip rounded-lg py-2 text-xs font-mono font-bold hover:border-accent disabled:opacity-40"
            >
              Download .SRT
            </button>
            <button
              type="button"
              disabled={!s.captions.length}
              onClick={downloadVtt}
              className="chip rounded-lg py-2 text-xs font-mono font-bold hover:border-accent disabled:opacity-40"
            >
              Download .VTT
            </button>
          </div>
        </div>
      ) : (
        <div className="card p-4">
          <div className="h-2.5 rounded-full bg-panel2 overflow-hidden mb-2">
            <div className="h-full bg-accent transition-all" style={{ width: `${Math.max(4, s.exporting.pct)}%` }} />
          </div>
          <p className="text-xs text-dune-300 font-medium font-mono tabular-nums">
            {s.exporting.stage} {Math.round(s.exporting.pct)}%
          </p>
          {s.exporting.logs.length > 0 && (
            <div ref={logRef} className="mt-3 h-24 overflow-y-auto bg-black/50 rounded-lg p-2 font-mono text-[10px] text-dune-500 whitespace-pre-wrap">
              {s.exporting.logs.slice(-40).join("\n")}
            </div>
          )}
          <button onClick={cancelExport} className="chip w-full rounded-lg py-1.5 text-xs mt-3 text-cut hover:border-cut">
            Cancel export
          </button>
        </div>
      )}

      {s.exportResult && (
        <div className="space-y-3 mt-4">
          <div className="card p-4 border-keep/40">
            <div className="flex items-center justify-between mb-1">
              <div className="text-sm font-bold text-keep">Export complete</div>
              <span className="text-[10px] font-mono text-dune-400">
                {s.exportResult.engine === "webcodecs" ? s.exportResult.encoderLabel || "WebCodecs" : "ffmpeg"}
                {s.exportResult.usedOpfs ? " · OPFS" : ""}
              </span>
            </div>
            <p className="text-xs text-dune-400 mb-3 font-mono tabular-nums">
              {s.exportResult.name} · {fmtBytes(s.exportResult.size)}
            </p>
            <a
              href={s.exportResult.url}
              download={s.exportResult.name}
              className="btn-primary block text-center text-white font-semibold rounded-xl py-2.5 text-sm"
            >
              Download MP4
            </a>
          </div>

          {s.aiBlueprint && (
            <Section title="Auto Copy Pack — ready to post">
              <CopyPackCard blueprint={s.aiBlueprint} onCopy={copyText} />
            </Section>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------- shared bits ---------------- */

function sliderControl(
  label: string,
  value: number,
  min: number,
  max: number,
  step: number,
  fmt: (v: number) => string,
  _unused: () => void,
  onSet: (v: number) => void,
  onUp: () => void
) {
  void _unused;
  return (
    <div>
      <div className="flex justify-between text-xs mb-1">
        <span className="text-dune-400">{label}</span>
        <span className="text-accent font-mono tabular-nums">{fmt(value)}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        className="w-full"
        onChange={(e) => onSet(+e.target.value)}
        onPointerUp={onUp}
      />
    </div>
  );
}

function CopyPackCard({
  blueprint,
  onCopy,
}: {
  blueprint: NonNullable<ReturnType<typeof useStudio>["s"]["aiBlueprint"]>;
  onCopy: (text: string, label: string) => void;
}) {
  return (
    <div className="rounded-xl border border-line bg-panel2 p-3 space-y-2.5 text-xs">
      {blueprint.hook_text && (
        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] uppercase tracking-widest text-gold font-bold">Opening hook</span>
            <button onClick={() => onCopy(blueprint.hook_text, "Hook")} className="text-[10px] text-accent hover:underline">copy</button>
          </div>
          <div className="font-semibold text-cream">{blueprint.hook_text}</div>
        </div>
      )}
      {blueprint.copy_pack.titles.length > 0 && (
        <div>
          <span className="block text-[10px] uppercase tracking-widest text-dune-400 font-bold mb-1">3 Viral titles</span>
          <ul className="space-y-1.5">
            {blueprint.copy_pack.titles.slice(0, 3).map((title, i) => (
              <li key={i} className="flex items-start justify-between gap-2 text-dune-200 bg-ink/50 rounded-md px-2 py-1">
                <span>{title}</span>
                <button onClick={() => onCopy(title, `Title ${i + 1}`)} className="text-[10px] text-accent shrink-0 hover:underline">copy</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {blueprint.copy_pack.caption && (
        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] uppercase tracking-widest text-dune-400 font-bold">Caption</span>
            <button onClick={() => onCopy(blueprint.copy_pack.caption, "Caption")} className="text-[10px] text-accent hover:underline">copy</button>
          </div>
          <p className="text-dune-300 leading-relaxed">{blueprint.copy_pack.caption}</p>
        </div>
      )}
      {blueprint.copy_pack.hashtags.length > 0 && (
        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] uppercase tracking-widest text-dune-400 font-bold">Hashtags</span>
            <button onClick={() => onCopy(blueprint.copy_pack.hashtags.join(" "), "Hashtags")} className="text-[10px] text-accent hover:underline">copy</button>
          </div>
          <p className="text-[11px] font-mono text-dune-400 break-words">{blueprint.copy_pack.hashtags.join(" ")}</p>
        </div>
      )}
    </div>
  );
}

function Section({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="mb-6">
      <div className="flex items-center justify-between mb-3 gap-2">
        <h3 className="text-[11px] font-bold uppercase tracking-widest text-dune-400">{title}</h3>
        {right}
      </div>
      {children}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "cut" | "keep" }) {
  return (
    <div className="bg-panel2 rounded-lg px-2 py-2 text-center">
      <div className="text-[10px] text-dune-500">{label}</div>
      <div className={`text-sm font-bold font-mono tabular-nums ${tone === "cut" ? "text-cut" : tone === "keep" ? "text-keep" : "text-white"}`}>{value}</div>
    </div>
  );
}
