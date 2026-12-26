/* Right Guided 5-Step Inspector (Sprint 1B):
   - Compact Zero-API-Cost Local Command Bar pinned at top with 4 quick chips
   - Step 1: Cut (Single primary AI Magic Cut + Preset Vibes + Dead Air toggle + Pacing + collapsible Cut List)
   - Step 2: Captions (Merged Words + Captions, legacy in-browser Whisper download UI REMOVED)
   - Step 3: Zoom (Hook Banner + Auto Punch-In Zooms + editable keyframe list + Auto-Reframe)
   - Step 4: Audio (Voice Polish -14 LUFS + Mood Music + -22dB Auto-Ducking + Auto SFX)
   - Step 5: Export (Applied Layers Summary + Device Profile + Brand Kit + Copy Pack + MP4/SRT/VTT) */

import { useEffect, useMemo, useRef, useState } from "react";
import { useStudio } from "./StudioApp";
import { keepSegments } from "@/lib/cuts";
import { PACING_PRESETS, fmtBytes, fmtTime } from "@/lib/types";
import type { BrandFontWeight, CaptionStyleName, Cut, MusicTrackId, PacingPresetId } from "@/lib/types";
import { PRESET_VIBES } from "@/lib/presets";
import { BRAND_ACCENT_SWATCHES } from "@/lib/brandKit";
import { checkExportDurationGuard } from "@/lib/deviceGuardrails";
import { MUSIC_TRACKS, playPreviewMusicNote, playPreviewSfx } from "@/lib/audioStudio";
import { QUICK_COMMAND_CHIPS } from "@/lib/localCommandParser";

export default function SidePanel() {
  const { s, applyLocalCommand } = useStudio();
  const [cmdText, setCmdText] = useState("");

  const submitCommand = (raw: string) => {
    const ok = applyLocalCommand(raw);
    if (ok) setCmdText("");
  };

  const stepMeta: Record<typeof s.activeStep, { title: string; subtitle: string }> = {
    cut: { title: "1. Smart Cut", subtitle: "AI Magic Cut, presets & dead-air pacing" },
    captions: { title: "2. Captions & Words", subtitle: "Style kinetic captions & cut by word" },
    zoom: { title: "3. Zoom & Hook", subtitle: "Punch-in zooms, 3s hook & auto-reframe" },
    audio: { title: "4. Audio & SFX", subtitle: "Voice polish, mood music & ducking" },
    export: { title: "5. Export", subtitle: "Hardware MP4, Brand Kit & Copy Pack" },
  };

  return (
    <aside className="h-full min-h-0 w-full bg-panel border-t lg:border-t-0 border-line flex flex-col">
      {/* Zero-API-Cost Local Command Bar */}
      <div className="shrink-0 px-3 pt-3 pb-2.5 border-b border-line bg-panel2/50">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitCommand(cmdText);
          }}
          className="flex items-center gap-1.5"
        >
          <input
            type="text"
            value={cmdText}
            onChange={(e) => setCmdText(e.target.value)}
            placeholder="Quick edit: 'Hormozi captions', '9:16'…"
            aria-label="Quick local editing command"
            className="flex-1 min-w-0 bg-ink border border-line rounded-lg px-2.5 py-1.5 text-xs text-cream placeholder:text-dune-500 focus:outline-none focus:border-accent"
          />
          <button
            type="submit"
            disabled={!cmdText.trim()}
            className="btn-accent rounded-lg px-2.5 py-1.5 text-[11px] shrink-0 disabled:opacity-40"
          >
            Run
          </button>
        </form>
        <div className="flex flex-wrap gap-1 mt-2">
          {QUICK_COMMAND_CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => submitCommand(chip)}
              className="chip rounded-full px-2 py-0.5 text-[10px] font-mono hover:border-accent hover:text-cream transition-colors"
            >
              {chip}
            </button>
          ))}
        </div>
      </div>

      {/* Step Header */}
      <div className="shrink-0 px-4 py-2.5 border-b border-line flex items-baseline justify-between gap-2">
        <h2 className="font-display font-bold text-sm text-cream">{stepMeta[s.activeStep].title}</h2>
        <span className="text-[10px] text-dune-500 truncate">{stepMeta[s.activeStep].subtitle}</span>
      </div>

      {/* Active Step Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4">
        {s.activeStep === "cut" && <StepCut />}
        {s.activeStep === "captions" && <StepCaptions />}
        {s.activeStep === "zoom" && <StepZoom />}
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
    setRemoveDeadAir,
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
  const totalCut = active.reduce((a, c) => a + (c.end - c.start), 0);
  const keptTotal = Math.max(0, s.duration - totalCut);
  const deadAirOn = s.settings.removeDeadAir !== false;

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
            {s.aiBlueprint ? "✦ AI Magic Cut (cached)" : "✦ AI Magic Cut"}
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

      {/* Explicit Dead Air Toggle */}
      <Section title="Silence & natural pauses">
        <label className="flex items-start gap-2.5 rounded-xl border border-line bg-panel2 p-3 mb-3 cursor-pointer">
          <input
            type="checkbox"
            checked={deadAirOn}
            onChange={(e) => setRemoveDeadAir(e.target.checked)}
            className="mt-0.5"
          />
          <div>
            <div className="text-xs font-bold text-cream">Remove dead air &amp; long pauses</div>
            <div className="text-[11px] text-dune-400 mt-0.5">
              Natural-pause-safe defaults preserve brief breathing gaps.
            </div>
          </div>
        </label>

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

  const styles: { id: CaptionStyleName; name: string; desc: string }[] = [
    { id: "clean", name: "Clean", desc: "Ink pill + active word" },
    { id: "karaoke", name: "Karaoke", desc: "Accent word highlight" },
    { id: "pop", name: "Pop", desc: "Bold uppercase punch" },
    { id: "minimal", name: "Minimal", desc: "Crisp shadow text" },
  ];

  // Guided Unlock card when Step 1 hasn't generated a transcript yet
  if (!hasTranscript) {
    return (
      <div className="rounded-xl border border-line bg-panel2 p-5 text-center space-y-3">
        <div className="w-10 h-10 rounded-xl bg-accent/15 border border-accent/40 text-accent mx-auto grid place-items-center font-bold">
          CC
        </div>
        <h3 className="font-display font-bold text-base text-cream">
          Run Smart Cut first to generate synced EN/HI/Hinglish captions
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
      <Section title="Kinetic caption style">
        <div className="grid grid-cols-2 gap-2 mb-3">
          {styles.map((st) => (
            <button
              key={st.id}
              onClick={() => setSettings({ captionStyle: st.id })}
              className={`rounded-lg px-2.5 py-2 text-left ${
                s.settings.captionStyle === st.id ? "bg-accent border border-accent" : "chip hover:border-accent"
              }`}
            >
              <div className={`text-xs font-bold ${s.settings.captionStyle === st.id ? "text-ink" : "text-cream"}`}>{st.name}</div>
              <div className={`text-[10px] ${s.settings.captionStyle === st.id ? "text-ink/75" : "text-dune-500"}`}>{st.desc}</div>
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3 mb-2">
          <label className="text-xs text-dune-400">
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
          <label className="text-xs text-dune-400">
            Position
            <select
              value={s.settings.captionPos}
              onChange={(e) => setSettings({ captionPos: e.target.value as "bottom" | "center" | "top" })}
              className="w-full mt-1 bg-panel2 border border-line rounded-lg px-2 py-1.5 text-xs"
            >
              <option value="bottom">Bottom (safe zone)</option>
              <option value="center">Center</option>
              <option value="top">Top</option>
            </select>
          </label>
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

/* ---------------- Step 3: Zoom & Hook ---------------- */

function StepZoom() {
  const {
    s,
    setSettings,
    setActiveStep,
    addZoomAt,
    removeZoom,
    seek,
    setSelectedZoomIdx,
  } = useStudio();

  const hasStep1 = Boolean(s.aiBlueprint || s.analysis);

  return (
    <div>
      {!hasStep1 && (
        <div className="mb-4 rounded-xl border border-gold/40 bg-gold/10 p-3 text-xs text-gold flex items-center justify-between gap-2">
          <span>Tip: Run Step 1 (Smart Cut) first so zooms snap cleanly to kept clips.</span>
          <button
            type="button"
            onClick={() => setActiveStep("cut")}
            className="shrink-0 underline font-bold"
          >
            Go
          </button>
        </div>
      )}

      <Section title="3-second top hook banner">
        <label className="flex items-center gap-2 text-xs text-dune-300 mb-2 cursor-pointer">
          <input
            type="checkbox"
            checked={s.settings.hookEnabled}
            onChange={(e) => setSettings({ hookEnabled: e.target.checked })}
          />
          Show opening hook for first 3 seconds
        </label>
        <input
          type="text"
          value={s.settings.hookText}
          onChange={(e) => setSettings({ hookText: e.target.value })}
          placeholder={s.aiBlueprint?.hook_text || "Stop scrolling — watch this…"}
          className="w-full bg-panel2 border border-line rounded-lg px-2.5 py-2 text-xs text-cream focus:outline-none focus:border-accent"
          aria-label="3-second opening hook text"
        />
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

/* ---------------- Step 4: Audio & SFX ---------------- */

function StepAudio() {
  const { s, setSettings, uploadCustomMusic, clearCustomMusic } = useStudio();
  const musicInputRef = useRef<HTMLInputElement>(null);

  return (
    <div>
      <Section title="Studio voice polish">
        <div className="rounded-xl border border-line bg-panel2 p-3">
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={s.settings.voicePolish}
              onChange={(e) => setSettings({ voicePolish: e.target.checked })}
              className="mt-0.5"
            />
            <div>
              <div className="text-xs font-bold text-cream">1-Click Voice Polish</div>
              <div className="text-[11px] text-dune-400 mt-0.5 leading-relaxed">
                80 Hz high-pass cut, light compressor, and{" "}
                <span className="font-mono text-dune-200">-14 LUFS</span> loudness normalization.
              </div>
            </div>
          </label>
        </div>
      </Section>

      <Section title="Background mood music">
        <div className="grid grid-cols-2 gap-2 mb-3">
          {MUSIC_TRACKS.map((track) => {
            const selected = s.settings.musicTrackId === track.id;
            return (
              <button
                key={track.id}
                onClick={() => {
                  if (track.id === "custom" && !s.customMusicName) {
                    musicInputRef.current?.click();
                    return;
                  }
                  setSettings({ musicTrackId: track.id as MusicTrackId });
                  playPreviewMusicNote(track.id, s.settings.musicVolume);
                }}
                className={`rounded-lg px-2.5 py-2 text-left transition-colors ${
                  selected ? "bg-accent text-ink border border-accent" : "chip hover:border-accent"
                }`}
              >
                <div className="text-xs font-bold truncate">{track.label}</div>
                <div className={`text-[10px] truncate ${selected ? "text-ink/80" : "text-dune-500"}`}>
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
        <div className="flex gap-2">
          {(["whoosh", "pop", "flash"] as const).map((kind) => (
            <button
              key={kind}
              onClick={() => playPreviewSfx(kind, s.settings.sfxVolume)}
              className="chip flex-1 rounded-lg py-1.5 text-[11px] font-mono capitalize hover:border-accent"
            >
              ▶ {kind}
            </button>
          ))}
        </div>
      </Section>
    </div>
  );
}

/* ---------------- Step 5: Export + Applied Layers Summary + Brand Kit + Copy Pack ---------------- */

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

        <label className="text-xs text-dune-400 block mb-1.5">
          Quality (CRF {s.settings.crf} — lower = sharper)
        </label>
        <input
          type="range"
          min={18}
          max={30}
          step={1}
          value={s.settings.crf}
          onChange={(e) => setSettings({ crf: +e.target.value })}
          className="w-full mb-3"
        />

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
              Hide &ldquo;ZeroCut&rdquo; watermark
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
                {s.exportResult.engine === "webcodecs" ? "WebCodecs" : "ffmpeg"}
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
    <div className="mb-5">
      <div className="flex items-center justify-between mb-2.5 gap-2">
        <h3 className="text-[11px] font-bold uppercase tracking-widest text-dune-500">{title}</h3>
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
