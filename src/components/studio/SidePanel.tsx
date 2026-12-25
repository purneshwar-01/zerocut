/* Right side panel: Cuts | Words | Captions | Audio | Export | Library
   Strictly Paper & Ink Studio dark palette (#171410 / #1e1b15 / #272318 / #3a3427 / #ff5a1f / #e8a33d / #43a55c / #e5484d). */

import { useEffect, useMemo, useRef, useState } from "react";
import { useStudio } from "./StudioApp";
import { keepSegments } from "@/lib/cuts";
import { PACING_PRESETS, fmtBytes, fmtTime } from "@/lib/types";
import type { BrandFontWeight, CaptionStyleName, Cut, MusicTrackId, PacingPresetId } from "@/lib/types";
import { PRESET_VIBES } from "@/lib/presets";
import { BRAND_ACCENT_SWATCHES } from "@/lib/brandKit";
import { checkExportDurationGuard } from "@/lib/deviceGuardrails";
import { MUSIC_TRACKS, playPreviewMusicNote, playPreviewSfx } from "@/lib/audioStudio";
import { MODEL_INFO, type WhisperModel } from "@/lib/transcript";

const TABS = ["Cuts", "Words", "Captions", "Audio", "Export", "Library"] as const;
type Tab = (typeof TABS)[number];

export default function SidePanel() {
  const [tab, setTab] = useState<Tab>("Cuts");
  return (
    <aside className="border-t lg:border-t-0 lg:border-l border-line bg-panel flex flex-col min-h-0">
      <div className="grid grid-cols-6 border-b border-line shrink-0" role="tablist" aria-label="Studio panels">
        {TABS.map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`py-3 text-[12px] font-bold transition-colors ${
              tab === t ? "text-accent border-b-2 border-accent" : "text-dune-500 hover:text-dune-300"
            }`}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-4">
        {tab === "Cuts" && <CutsTab />}
        {tab === "Words" && <WordsTab />}
        {tab === "Captions" && <CaptionsTab />}
        {tab === "Audio" && <AudioTab />}
        {tab === "Export" && <ExportTab />}
        {tab === "Library" && <LibraryTab />}
      </div>
    </aside>
  );
}

/* ---------------- Cuts ---------------- */

function CutsTab() {
  const {
    s,
    analyze,
    runAIMagicCut,
    applyPreset,
    applyPresetVibe,
    applyBRollCuts,
    setSettings,
    recomputeSilence,
    clearCuts,
    toggleCut,
    removeCut,
    seek,
    undo,
    showToast,
  } = useStudio();
  const active = s.cuts.filter((c) => !c.disabled);
  const totalCut = active.reduce((a, c) => a + (c.end - c.start), 0);
  const keptTotal = Math.max(0, s.duration - totalCut);

  const slider = (
    label: string,
    value: number,
    min: number,
    max: number,
    step: number,
    fmt: (v: number) => string,
    onUp: () => void,
    onSet: (v: number) => void
  ) => (
    <div className="mb-3">
      <div className="flex justify-between text-xs mb-1.5">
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

  const copyText = (text: string, label: string) => {
    void navigator.clipboard?.writeText(text);
    showToast(`${label} copied`);
  };

  return (
    <div>
      <div className="grid grid-cols-3 gap-2 mb-4">
        <Stat label="Duration" value={fmtTime(s.duration)} />
        <Stat label="Cut" value={fmtTime(totalCut)} tone="cut" />
        <Stat label="Final" value={fmtTime(keptTotal)} tone="keep" />
      </div>

      {/* 4 One-Click Preset Vibes (0 API calls) */}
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

      {/* Primary AI Magic Cut + Local Silence Cut actions */}
      <div className="space-y-2 mb-4">
        {!s.aiAnalyzing.active ? (
          <button
            onClick={() => void runAIMagicCut()}
            disabled={!s.file}
            className="btn-accent w-full rounded-xl py-2.5 text-sm flex items-center justify-center gap-2 disabled:opacity-40"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor" aria-hidden="true">
              <path d="M12 2l2.2 6.3L20.5 10l-6.3 2.2L12 18.5l-2.2-6.3L3.5 10l6.3-1.7L12 2z" />
            </svg>
            {s.aiBlueprint ? "AI Magic Cut (cached)" : "AI Magic Cut — retakes, fillers & captions"}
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
          <button onClick={() => void analyze()} className="chip w-full font-semibold rounded-xl py-2.5 text-xs hover:border-accent">
            Analyze audio locally — find dead air (free)
          </button>
        )}
        {s.analyzing.active && (
          <div>
            <div className="h-2 rounded-full bg-panel2 overflow-hidden mb-2">
              <div className="h-full bg-accent transition-all" style={{ width: `${s.analyzing.pct}%` }} />
            </div>
            <p className="text-xs text-dune-400">{s.analyzing.stage} {s.analyzing.pct}%</p>
          </div>
        )}
      </div>

      {/* Silent / B-Roll Mode card */}
      {s.analysis?.bRoll?.isSilentBRoll && (
        <div className="mb-4 rounded-xl border border-gold/50 bg-gold/10 p-3">
          <div className="text-[11px] font-bold uppercase tracking-widest text-gold mb-1">
            Silent / B-Roll Mode
          </div>
          <p className="text-xs text-dune-200 leading-relaxed mb-2.5">{s.analysis.bRoll.reason}</p>
          <button
            onClick={applyBRollCuts}
            className="w-full rounded-lg border border-gold bg-panel2 hover:bg-gold/20 text-gold text-xs font-bold py-2 transition-colors"
          >
            Apply beat-sync / energy pacing ({s.analysis.bRoll.suggestedCuts.length} cuts)
          </button>
        </div>
      )}

      {/* Silence pacing presets */}
      <Section title="Silence pacing">
        <div className="grid grid-cols-3 gap-2">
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
                  {p.paddingMs}ms · {p.crossfadeMs}ms
                </div>
              </button>
            );
          })}
        </div>
      </Section>

      {s.analysis && (
        <Section title="Silence detection" right={<button onClick={recomputeSilence} className="text-[11px] text-accent hover:underline">recompute</button>}>
          {slider("Sensitivity (10 = most aggressive)", s.settings.sensitivity, 1, 10, 1, (v) => `${v}/10`, () => recomputeSilence(), (v) => setSettings({ sensitivity: v, pacingPreset: undefined }))}
          {slider("Min silence", s.settings.minSilenceMs, 200, 2000, 50, (v) => `${v} ms`, () => recomputeSilence(), (v) => setSettings({ minSilenceMs: v, pacingPreset: undefined }))}
          {slider("Audio padding", s.settings.paddingMs, 40, 60, 5, (v) => `${v} ms`, () => recomputeSilence(), (v) => setSettings({ paddingMs: v, pacingPreset: undefined }))}
          <div className="flex items-center justify-between text-[11px] text-dune-500 mb-1">
            <span>Micro-crossfade metadata</span>
            <span className="font-mono text-dune-300">{s.settings.crossfadeMs ?? 8} ms (no clicks)</span>
          </div>
        </Section>
      )}

      {s.aiBlueprint && (
        <Section
          title="AI Hook & Copy Pack"
          right={
            s.aiProvider ? (
              <span className="text-[10px] font-mono text-dune-500 truncate max-w-[140px]" title={s.aiProvider}>
                {s.aiProvider}
              </span>
            ) : undefined
          }
        >
          <CopyPackCard blueprint={s.aiBlueprint} onCopy={copyText} />
        </Section>
      )}

      <Section
        title={`Cut list (${active.length})`}
        right={
          <span className="flex gap-2">
            <button onClick={undo} className="text-[11px] text-dune-400 hover:text-white">undo</button>
            <button onClick={() => clearCuts()} className="text-[11px] text-cut hover:underline">clear all</button>
          </span>
        }
      >
        {active.length === 0 && <p className="text-xs text-dune-500">No cuts yet. Analyze the audio, run AI Magic Cut, or drag on the timeline.</p>}
        <div className="space-y-1.5">
          {s.cuts.map((c) => (
            <CutRow key={c.id} cut={c} onJump={() => seek(Math.max(0, c.start - 1))} onToggle={() => toggleCut(c.id)} onRemove={() => removeCut(c.id)} />
          ))}
        </div>
      </Section>
    </div>
  );
}

function CutRow({ cut, onJump, onToggle, onRemove }: { cut: Cut; onJump: () => void; onToggle: () => void; onRemove: () => void }) {
  const color: Record<Cut["kind"], string> = {
    silence: "text-dune-300",
    filler: "text-gold",
    retake: "text-cut",
    manual: "text-dune-300",
    highlight: "text-accent",
    broll: "text-gold",
  };
  return (
    <div className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs ${cut.disabled ? "opacity-40" : "bg-panel2"}`}>
      <span className={`font-semibold truncate max-w-[115px] ${color[cut.kind]}`}>{cut.label ?? cut.kind}</span>
      <span className="font-mono tabular-nums text-dune-500">{fmtTime(cut.start, true)}–{fmtTime(cut.end, true)}</span>
      <span className="text-dune-600 font-mono tabular-nums">{(cut.end - cut.start).toFixed(1)}s</span>
      <div className="flex-1" />
      <button onClick={onJump} className="text-accent hover:underline" title="Jump here" aria-label="Jump to cut">→</button>
      <button onClick={onToggle} className="text-dune-400 hover:text-white" title={cut.disabled ? "Enable cut" : "Disable cut"} aria-label={cut.disabled ? "Enable cut" : "Disable cut"}>{cut.disabled ? "○" : "◉"}</button>
      <button onClick={onRemove} className="text-cut hover:underline" title="Restore / delete cut" aria-label="Delete cut">✕</button>
    </div>
  );
}

/* ---------------- Words (Interactive Text-Based Editor) ---------------- */

function WordsTab() {
  const {
    s,
    transcribe,
    detectFillersRetakes,
    cutWordRange,
    restoreWordRange,
    undo,
    setSettings,
    seek,
  } = useStudio();
  const [model, setModel] = useState<WhisperModel>("tiny.en");
  const [lang, setLang] = useState("auto");
  const [newFiller, setNewFiller] = useState("");
  const [selStart, setSelStart] = useState<number | null>(null);
  const [selEnd, setSelEnd] = useState<number | null>(null);

  const words = s.transcriptWords;
  const activeCuts = useMemo(() => s.cuts.filter((c) => !c.disabled), [s.cuts]);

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
    const start = words[a].start;
    const end = words[b].end;
    const phrase = words.slice(a, b + 1).map((w) => w.word).join(" ");
    cutWordRange(start, end, phrase);
    setSelStart(null);
    setSelEnd(null);
  };

  // Delete / Backspace cuts selected words inside the Text-Based Editor
  const onEditorKeyDown = (e: React.KeyboardEvent) => {
    if (!selectionRange) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      handleCutSelection();
    } else if (e.key === "Escape") {
      setSelStart(null);
      setSelEnd(null);
    }
  };

  return (
    <div>
      {/* Interactive Word-Level Text-Based Editor (AI Blueprint primary) */}
      {words.length > 0 && (
        <Section
          title={`Text-based editor (${words.length} words)`}
          right={
            <button onClick={undo} className="text-[11px] text-accent hover:underline" aria-label="Undo last text edit">
              undo
            </button>
          }
        >
          <p className="text-[11px] text-dune-400 leading-relaxed mb-2">
            Click word to seek · Shift+click to select phrase · press <kbd className="font-mono text-cream">Del</kbd> to cut · click struck word to restore.
          </p>

          {selectionRange && (
            <div className="flex items-center justify-between gap-2 mb-2 px-2.5 py-1.5 rounded-lg bg-panel2 border border-accent/50 text-xs">
              <span className="text-dune-200 truncate">
                Selected {selectionRange[1] - selectionRange[0] + 1} word(s)
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={handleCutSelection}
                  className="px-2 py-0.5 rounded bg-cut text-cream text-[11px] font-bold hover:brightness-110"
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
            onKeyDown={onEditorKeyDown}
            className="rounded-xl border border-line bg-ink p-3 flex flex-wrap gap-x-1 gap-y-1.5 max-h-[340px] overflow-y-auto focus:outline-none focus:border-accent"
            aria-label="Interactive word-level transcript editor"
          >
            {words.map((w, idx) => {
              const hitCut = cutForSpan(w.start, w.end);
              const isPlaying = s.currentTime >= w.start && s.currentTime < w.end;
              const isSelected =
                selectionRange !== null && idx >= selectionRange[0] && idx <= selectionRange[1];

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
                  title={
                    hitCut
                      ? `Cut (${hitCut.label ?? hitCut.kind}) — click to restore`
                      : `${fmtTime(w.start, true)} — click to seek, Shift+click to select, Del to cut`
                  }
                  className={`inline-flex items-center rounded px-1.5 py-0.5 text-[13px] transition-colors ${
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

      {/* Local Whisper transcription fallback when no AI blueprint word list exists */}
      <Section title={words.length > 0 ? "Re-transcribe locally (optional)" : "Transcribe (in-browser Whisper)"}>
        <div className="grid grid-cols-3 gap-2 mb-3">
          {(Object.keys(MODEL_INFO) as WhisperModel[]).map((m) => (
            <button
              key={m}
              onClick={() => setModel(m)}
              className={`rounded-lg px-2 py-2 text-[11px] text-left ${model === m ? "bg-accent text-ink border border-accent" : "chip text-dune-300"}`}
            >
              <div className="font-semibold">{MODEL_INFO[m].label}</div>
              <div className={model === m ? "text-ink/70" : "text-dune-500"}>{MODEL_INFO[m].size}</div>
            </button>
          ))}
        </div>
        <select value={lang} onChange={(e) => setLang(e.target.value)} className="w-full bg-panel2 border border-line rounded-lg px-2.5 py-2 text-xs mb-3">
          <option value="auto">Language: auto-detect</option>
          <option value="en">English</option>
          <option value="hi">Hindi</option>
          <option value="es">Spanish</option>
          <option value="fr">French</option>
          <option value="de">German</option>
          <option value="pt">Portuguese</option>
          <option value="ar">Arabic</option>
        </select>
        {!s.transcribing.active && (
          <button onClick={() => void transcribe(model, lang)} className="chip w-full font-semibold rounded-xl py-2 text-xs hover:border-accent" disabled={!s.file}>
            Transcribe locally on device
          </button>
        )}
        {s.transcribing.active && (
          <div>
            <div className="h-2 rounded-full bg-panel2 overflow-hidden mb-2">
              <div className="h-full bg-accent transition-all" style={{ width: `${s.transcribing.pct}%` }} />
            </div>
            <p className="text-xs text-dune-400">{s.transcribing.stage} {s.transcribing.pct}%</p>
          </div>
        )}
      </Section>

      {/* Segment-level fallback editor */}
      {s.transcript.length > 0 && (
        <>
          <Section title="Fillers & retakes">
            <div className="flex flex-wrap gap-1.5 mb-3">
              {s.settings.fillerWords.map((w) => (
                <span key={w} className="chip rounded-full px-2.5 py-1 text-[11px] text-dune-300 flex items-center gap-1.5">
                  {w}
                  <button
                    className="text-dune-500 hover:text-cut"
                    onClick={() => setSettings({ fillerWords: s.settings.fillerWords.filter((x) => x !== w) })}
                    aria-label={`Remove filler ${w}`}
                  >
                    ✕
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-2 mb-3">
              <input
                value={newFiller}
                onChange={(e) => setNewFiller(e.target.value)}
                placeholder="add filler word…"
                className="flex-1 bg-panel2 border border-line rounded-lg px-2.5 py-1.5 text-xs"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && newFiller.trim()) {
                    setSettings({ fillerWords: [...s.settings.fillerWords, newFiller.trim().toLowerCase()] });
                    setNewFiller("");
                  }
                }}
              />
              <button onClick={detectFillersRetakes} className="chip rounded-lg px-3 py-1.5 text-xs font-semibold hover:border-accent">
                Detect
              </button>
            </div>
            {sliderSimple("Retake similarity", s.settings.retakeSimilarity, 0.5, 0.95, 0.01, (v) => v.toFixed(2), (v) => setSettings({ retakeSimilarity: v }), detectFillersRetakes)}
          </Section>

          <Section title={`Segments (${s.transcript.length})`}>
            <div className="space-y-1">
              {s.transcript.map((seg, i) => {
                const hitCut = cutForSpan(seg.start, seg.end);
                return (
                  <div
                    key={i}
                    className={`flex items-start gap-2 rounded-lg px-2.5 py-1.5 text-xs leading-relaxed ${
                      hitCut
                        ? "bg-cut/10 text-cut/80"
                        : seg.flagged === "filler"
                          ? "bg-gold/10 text-gold"
                          : seg.flagged === "retake"
                            ? "bg-cut/10 text-cut"
                            : "text-dune-300 hover:bg-panel2"
                    }`}
                  >
                    <button
                      onClick={() => seek(Math.max(0, seg.start))}
                      className={`text-left flex-1 ${hitCut ? "line-through" : ""}`}
                    >
                      <span className="font-mono text-[10px] text-dune-500 mr-1.5">{fmtTime(seg.start)}</span>
                      {seg.text}
                    </button>
                    <button
                      onClick={() =>
                        hitCut
                          ? restoreWordRange(seg.start, seg.end)
                          : cutWordRange(seg.start, seg.end, seg.text)
                      }
                      className={`text-[10px] font-bold shrink-0 px-1.5 py-0.5 rounded ${
                        hitCut ? "bg-keep/20 text-keep hover:bg-keep/30" : "chip hover:border-cut hover:text-cut"
                      }`}
                    >
                      {hitCut ? "Restore" : "Cut"}
                    </button>
                  </div>
                );
              })}
            </div>
          </Section>
        </>
      )}
    </div>
  );
}

function sliderSimple(label: string, value: number, min: number, max: number, step: number, fmt: (v: number) => string, onSet: (v: number) => void, onUp: () => void) {
  return (
    <div className="mb-2">
      <div className="flex justify-between text-xs mb-1.5">
        <span className="text-dune-400">{label}</span>
        <span className="text-accent font-mono tabular-nums">{fmt(value)}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value} className="w-full" onChange={(e) => onSet(+e.target.value)} onPointerUp={onUp} />
    </div>
  );
}

/* ---------------- Captions + Retention Overlays ---------------- */

function CaptionsTab() {
  const { s, setSettings, setCaptionsOn, rebuildCaptions, setCueText, setCueTime, removeCue, addCue, importSrt, downloadSrt, downloadVtt, seek } = useStudio();
  const srtInput = useRef<HTMLInputElement>(null);
  const styles: { id: CaptionStyleName; name: string; desc: string }[] = [
    { id: "clean", name: "Clean", desc: "Soft ink pill + active word" },
    { id: "karaoke", name: "Karaoke", desc: "Accent chip highlight" },
    { id: "pop", name: "Pop", desc: "Big uppercase punch" },
    { id: "minimal", name: "Minimal", desc: "Clean shadow text" },
  ];

  return (
    <div>
      <Section title="Kinetic caption style (EN / HI / Hinglish)">
        <div className="grid grid-cols-2 gap-2 mb-3">
          {styles.map((st) => (
            <button
              key={st.id}
              onClick={() => setSettings({ captionStyle: st.id })}
              className={`rounded-lg px-3 py-2.5 text-left ${s.settings.captionStyle === st.id ? "bg-accent border border-accent" : "chip"}`}
            >
              <div className={`text-xs font-bold ${s.settings.captionStyle === st.id ? "text-ink" : "text-white"}`}>{st.name}</div>
              <div className={`text-[10px] ${s.settings.captionStyle === st.id ? "text-ink/75" : "text-dune-500"}`}>{st.desc}</div>
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 mb-2">
          <label className="text-xs text-dune-400">
            Size ({s.settings.captionSize})
            <input type="range" min={3} max={14} step={0.5} value={s.settings.captionSize} onChange={(e) => setSettings({ captionSize: +e.target.value })} className="w-full mt-1" />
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
        <label className="flex items-center gap-2 text-xs text-dune-300 mb-3 cursor-pointer">
          <input
            type="checkbox"
            checked={s.settings.safeZoneGuide}
            onChange={(e) => setSettings({ safeZoneGuide: e.target.checked })}
          />
          Show Reels / Shorts safe-zone guide
        </label>
        <div className="flex gap-2">
          <button onClick={rebuildCaptions} className="chip rounded-lg px-3 py-1.5 text-xs font-semibold hover:border-accent flex-1">
            Rebuild from transcript
          </button>
          <button onClick={() => srtInput.current?.click()} className="chip rounded-lg px-3 py-1.5 text-xs font-semibold hover:border-accent flex-1">
            Import SRT
          </button>
          <input ref={srtInput} type="file" accept=".srt,text/plain" className="hidden" onChange={(e) => e.target.files?.[0] && void importSrt(e.target.files[0])} />
        </div>
      </Section>

      {/* 3-Second Top Hook Banner */}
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

      {/* Auto Punch-In Zooms */}
      <Section title="Auto punch-in zooms">
        <label className="flex items-center gap-2 text-xs text-dune-300 mb-2 cursor-pointer">
          <input
            type="checkbox"
            checked={s.settings.autoZoomEnabled}
            onChange={(e) => setSettings({ autoZoomEnabled: e.target.checked })}
          />
          Smooth ease-in/out zoom punches
        </label>
        <div className="mb-2">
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
        <label className="flex items-center gap-2 text-xs text-dune-400 cursor-pointer">
          <input
            type="checkbox"
            checked={s.settings.autoZoomEvery4s}
            disabled={!s.settings.autoZoomEnabled}
            onChange={(e) => setSettings({ autoZoomEvery4s: e.target.checked })}
          />
          Auto-zoom every 4s (overrides AI zoom points)
        </label>
      </Section>

      {/* Smart Auto-Reframe */}
      <Section title="Smart auto-reframe">
        <div className="grid grid-cols-4 gap-2 mb-2.5">
          {(["original", "9:16", "1:1", "16:9"] as const).map((r) => (
            <button
              key={r}
              onClick={() => setSettings({ ratio: r })}
              className={`rounded-lg py-1.5 text-[11px] font-bold ${s.settings.ratio === r ? "bg-accent text-ink border border-accent" : "chip text-dune-300"}`}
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

      <Section
        title={`Cues (${s.captions.length})`}
        right={
          <span className="flex gap-2">
            <button onClick={downloadSrt} className="text-[11px] text-accent hover:underline">export .srt</button>
            <button onClick={downloadVtt} className="text-[11px] text-accent hover:underline">.vtt</button>
          </span>
        }
      >
        <div className="flex items-center justify-between mb-2">
          <label className="text-xs text-dune-400 flex items-center gap-2">
            <input type="checkbox" checked={s.captionsOn} onChange={(e) => setCaptionsOn(e.target.checked)} />
            Show captions in preview
          </label>
          <button onClick={() => addCue(s.currentTime)} className="text-[11px] text-accent hover:underline">+ add cue here</button>
        </div>
        <div className="space-y-1.5 max-h-[340px] overflow-y-auto">
          {s.captions.map((c) => (
            <div key={c.id} className={`rounded-lg px-2.5 py-2 text-xs ${s.currentTime >= c.start && s.currentTime < c.end ? "bg-panel2 border border-accent" : "bg-panel2 border border-transparent"}`}>
              <div className="flex gap-1.5 items-center mb-1.5">
                <input
                  type="number"
                  step="0.1"
                  value={c.start.toFixed(1)}
                  onChange={(e) => setCueTime(c.id, +e.target.value, c.end)}
                  className="w-14 bg-transparent border border-line rounded px-1 py-0.5 font-mono text-[10px] text-dune-400"
                  aria-label="Cue start seconds"
                />
                <span className="text-dune-600">→</span>
                <input
                  type="number"
                  step="0.1"
                  value={c.end.toFixed(1)}
                  onChange={(e) => setCueTime(c.id, c.start, +e.target.value)}
                  className="w-14 bg-transparent border border-line rounded px-1 py-0.5 font-mono text-[10px] text-dune-400"
                  aria-label="Cue end seconds"
                />
                <button onClick={() => seek(c.start)} className="text-accent ml-1" title="Jump" aria-label="Jump to cue">→</button>
                <div className="flex-1" />
                <button onClick={() => removeCue(c.id)} className="text-cut" title="Delete cue" aria-label="Delete cue">✕</button>
              </div>
              <textarea
                value={c.text}
                onChange={(e) => setCueText(c.id, e.target.value)}
                rows={Math.min(2, Math.ceil(c.text.length / 34))}
                className="w-full bg-transparent border-none focus:outline-none resize-none text-dune-200"
              />
            </div>
          ))}
          {!s.captions.length && <p className="text-xs text-dune-500">No cues yet — run AI Magic Cut, transcribe locally, or import an SRT.</p>}
        </div>
      </Section>
    </div>
  );
}

/* ---------------- Audio Studio ---------------- */

function AudioTab() {
  const { s, setSettings, uploadCustomMusic, clearCustomMusic } = useStudio();
  const musicInputRef = useRef<HTMLInputElement>(null);

  return (
    <div>
      <Section title="1-click voice polish">
        <div className="rounded-xl border border-line bg-panel2 p-3">
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={s.settings.voicePolish}
              onChange={(e) => setSettings({ voicePolish: e.target.checked })}
              className="mt-0.5"
            />
            <div>
              <div className="text-xs font-bold text-cream">Studio Voice Polish</div>
              <div className="text-[11px] text-dune-400 mt-0.5 leading-relaxed">
                Applies 80 Hz high-pass rumble cut, light dynamics compressor, and{" "}
                <span className="font-mono text-dune-200">-14 LUFS</span> loudness normalization on export.
              </div>
            </div>
          </label>
        </div>
      </Section>

      <Section title="Background mood music (copyright-free)">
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
          Trigger whoosh / pop / flash on zooms &amp; 3s hook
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

      <div className="rounded-xl border border-line bg-panel2/60 p-3 text-[11px] text-dune-400 leading-relaxed">
        Every cut boundary gets a <span className="font-mono text-dune-200">{s.settings.crossfadeMs ?? 8} ms</span> micro-crossfade during export mixdown to eliminate audio clicks and pops.
      </div>
    </div>
  );
}

/* ---------------- Export + Brand Kit + Post-Export Copy Pack ---------------- */

function ExportTab() {
  const { s, setSettings, updateBrandKit, exportNow, cancelExport, openUpgrade, showToast } = useStudio();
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
    ? "ffmpeg.wasm (stream copy)"
    : s.webcodecsSupported === true
      ? `WebCodecs (${s.deviceProfile.maxExportEdge >= 3840 ? "4K" : s.deviceProfile.maxExportEdge >= 1920 ? "1080p" : "720p"} · 30fps)`
      : s.webcodecsSupported === false
        ? "ffmpeg.wasm fallback"
        : "Detecting engine…";

  return (
    <div>
      {/* Device Hardware Guardrail Banner */}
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

      {/* Mid-export WebCodecs failure -> 1-click FFmpeg.wasm fallback notice */}
      {s.exportFallbackError && !s.exporting.active && (
        <div className="mb-4 rounded-xl border border-gold/60 bg-gold/10 p-3 text-xs">
          <div className="font-bold text-gold mb-1">WebCodecs stopped mid-export</div>
          <p className="text-[11px] text-dune-300 leading-relaxed mb-2.5">{s.exportFallbackError}</p>
          <button
            onClick={() => void exportNow("ffmpeg")}
            className="w-full rounded-lg border border-gold bg-panel2 hover:bg-gold/20 text-gold text-xs font-bold py-2 transition-colors"
          >
            Retry with FFmpeg.wasm fallback
          </button>
        </div>
      )}
      <Section
        title="Output"
        right={
          <span className="chip rounded-md px-2 py-0.5 text-[10px] font-mono text-keep">
            {activeEngineLabel}
          </span>
        }
      >
        <label className="text-xs text-dune-400 block mb-1.5">
          Aspect ratio {fastModeOn && <span className="text-gold">(disabled in Fast mode)</span>}
        </label>
        <div className={`grid grid-cols-4 gap-2 mb-3 ${fastModeOn ? "opacity-45 pointer-events-none" : ""}`}>
          {(["original", "9:16", "1:1", "16:9"] as const).map((r) => (
            <button
              key={r}
              disabled={fastModeOn}
              onClick={() => setSettings({ ratio: r })}
              className={`rounded-lg py-1.5 text-[11px] font-bold ${s.settings.ratio === r ? "bg-accent text-ink border border-accent" : "chip text-dune-300"}`}
            >
              {r === "original" ? "Original" : r}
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
          Fast mode <span className="text-dune-500">(stream copy — keyframe-snapped, skips overlays)</span>
        </label>

        <label className={`flex items-center gap-2.5 text-xs mb-1 ${fastModeOn || burnSupported === false ? "opacity-45 cursor-not-allowed text-dune-400" : "cursor-pointer text-dune-300"}`}>
          <input
            type="checkbox"
            checked={!fastModeOn && s.settings.burnCaptions}
            disabled={fastModeOn || burnSupported === false}
            onChange={(e) => setSettings({ burnCaptions: e.target.checked })}
          />
          Burn captions, hook &amp; zoom overlays
          {fastModeOn && <span className="text-gold">(unavailable in Fast mode)</span>}
          {!fastModeOn && burnSupported === false && <span className="text-dune-500">(unsupported core — use SRT)</span>}
        </label>
      </Section>

      {/* Brand Kit */}
      <Section title="Brand kit (saved locally)">
        <div className="rounded-xl border border-line bg-panel2 p-3 space-y-3">
          <div>
            <span className="block text-[11px] text-dune-400 mb-1.5">Caption &amp; hook accent color</span>
            <div className="flex items-center gap-2">
              {BRAND_ACCENT_SWATCHES.map((sw) => (
                <button
                  key={sw.hex}
                  onClick={() => updateBrandKit({ brandAccent: sw.hex })}
                  aria-label={`Set accent color to ${sw.label}`}
                  className={`w-6 h-6 rounded-full border-2 transition-transform hover:scale-110 ${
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

          <div>
            <span className="block text-[11px] text-dune-400 mb-1.5">Caption weight</span>
            <div className="grid grid-cols-3 gap-1.5">
              {(["normal", "bold", "black"] as BrandFontWeight[]).map((w) => (
                <button
                  key={w}
                  onClick={() => updateBrandKit({ brandFontWeight: w })}
                  className={`rounded-md py-1 text-[11px] capitalize font-bold ${
                    s.settings.brandFontWeight === w
                      ? "bg-accent text-ink"
                      : "bg-ink border border-line text-dune-300"
                  }`}
                >
                  {w}
                </button>
              ))}
            </div>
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
                className="rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-widest bg-gold/15 text-gold border border-gold/40 hover:bg-gold/25 transition-colors"
              >
                Pro
              </button>
            )}
          </label>
        </div>
      </Section>

      {!s.exporting.active && (
        <button
          onClick={() => void exportNow()}
          className="btn-accent w-full font-semibold rounded-xl py-3 text-sm disabled:opacity-40"
          disabled={!s.file || !durationGuard.allowed}
        >
          Export MP4 — {fmtTime(outputSec)} final
        </button>
      )}
      {s.exporting.active && (
        <div className="card p-4">
          <div className="h-2.5 rounded-full bg-panel2 overflow-hidden mb-2">
            <div className="h-full bg-accent transition-all" style={{ width: `${Math.max(4, s.exporting.pct)}%` }} />
          </div>
          <p className="text-xs text-dune-300 font-medium font-mono tabular-nums">
            {s.exporting.stage} {Math.round(s.exporting.pct)}%
          </p>
          <p className="text-[11px] text-dune-500 mt-1">
            {s.exporting.engine === "webcodecs"
              ? "Hardware-accelerated encoding runs locally with OPFS streaming when supported."
              : "Re-encoding runs locally via ffmpeg.wasm fallback."}
          </p>
          {s.exporting.logs.length > 0 && (
            <div ref={logRef} className="mt-3 h-28 overflow-y-auto bg-black/50 rounded-lg p-2 font-mono text-[10px] text-dune-500 whitespace-pre-wrap">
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

          {/* Post-Export Growth Pack: 3 AI Viral Titles + Caption + Hashtags */}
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

/* ---------------- Library ---------------- */

function LibraryTab() {
  const { s, openProject, removeProject, openUpgrade } = useStudio();

  return (
    <div>
      <Section title={`Saved projects (${s.projects.length})`}>
        {s.projects.length === 0 && <p className="text-xs text-dune-500">Projects auto-save to this browser. Open a video to start one.</p>}
        <div className="space-y-1.5">
          {s.projects.map((p) => (
            <div key={p.id} className="bg-panel2 rounded-lg px-3 py-2.5 flex items-center gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold truncate">{p.name}</div>
                <div className="text-[10px] text-dune-500 font-mono">
                  {fmtTime(p.duration)} · {p.cuts.filter((c) => !c.disabled).length}{" "}
                  {p.cuts.filter((c) => !c.disabled).length === 1 ? "cut" : "cuts"} · {p.hasVideo ? "video saved" : "needs relink"} · {new Date(p.updatedAt).toLocaleDateString()}
                </div>
              </div>
              <div className="flex-1" />
              <button onClick={() => void openProject(p.id)} className="text-accent text-xs hover:underline">open</button>
              <button onClick={() => void removeProject(p.id)} className="text-cut text-xs hover:underline" aria-label={`Delete project ${p.name}`}>✕</button>
            </div>
          ))}
        </div>
      </Section>

      <Section
        title="Batch queue"
        right={
          <button
            type="button"
            onClick={() => openUpgrade("Priority batch queue ships with ZeroCut Pro.")}
            className="rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest bg-gold/15 text-gold border border-gold/40 hover:bg-gold/25 transition-colors"
          >
            Pro — coming soon
          </button>
        }
      >
        <div className="card p-4">
          <p className="text-xs text-dune-300 leading-relaxed">
            Queue many videos, analyze them one by one on-device, and get a desktop
            notification as each cut list is ready.
          </p>
          <p className="text-[11px] text-dune-500 mt-2">
            Batch analysis ships with the Pro plan — the free single-video editor stays
            unlimited and fully local.
          </p>
        </div>
      </Section>
    </div>
  );
}

/* ---------------- shared bits ---------------- */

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
