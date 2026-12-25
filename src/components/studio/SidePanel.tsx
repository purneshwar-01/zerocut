/* Right side panel: Cuts | Words | Captions | Export | Library */

import { useEffect, useRef, useState } from "react";
import { useStudio } from "./StudioApp";
import { keepSegments } from "@/lib/cuts";
import { PACING_PRESETS, fmtBytes, fmtTime } from "@/lib/types";
import { MODEL_INFO, type WhisperModel } from "@/lib/transcript";
import type { CaptionStyleName, Cut, PacingPresetId } from "@/lib/types";

const TABS = ["Cuts", "Words", "Captions", "Export", "Library"] as const;
type Tab = (typeof TABS)[number];

export default function SidePanel() {
  const [tab, setTab] = useState<Tab>("Cuts");
  return (
    <aside className="border-t lg:border-t-0 lg:border-l border-line bg-panel flex flex-col min-h-0">
      <div className="grid grid-cols-5 border-b border-line shrink-0">
        {TABS.map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`py-3 text-[13px] font-bold transition-colors ${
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

  const slider = (label: string, value: number, min: number, max: number, step: number, fmt: (v: number) => string, onUp: () => void, onSet: (v: number) => void) => (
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
          <p className="text-xs text-dune-200 leading-relaxed mb-2.5">
            {s.analysis.bRoll.reason}
          </p>
          <button
            onClick={applyBRollCuts}
            className="w-full rounded-lg border border-gold bg-panel2 hover:bg-gold/20 text-gold text-xs font-bold py-2 transition-colors"
          >
            Apply beat-sync / energy pacing ({s.analysis.bRoll.suggestedCuts.length} cuts)
          </button>
        </div>
      )}

      {/* 3 One-Click Pacing Presets */}
      <Section title="Pacing preset">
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
            <span className="font-mono text-dune-300">{s.settings.crossfadeMs ?? 8} ms (prevents clicks)</span>
          </div>
        </Section>
      )}

      {/* AI Hook + Copy Pack summary when available */}
      {s.aiBlueprint && (
        <Section
          title="AI Hook & Copy Pack"
          right={
            s.aiProvider ? (
              <span className="text-[10px] font-mono text-dune-500 truncate max-w-[160px]" title={s.aiProvider}>
                {s.aiProvider}
              </span>
            ) : undefined
          }
        >
          <div className="rounded-xl border border-line bg-panel2 p-3 space-y-2.5 text-xs">
            {s.aiBlueprint.hook_text && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] uppercase tracking-widest text-gold font-bold">Opening hook</span>
                  <button onClick={() => copyText(s.aiBlueprint!.hook_text, "Hook")} className="text-[10px] text-accent hover:underline">copy</button>
                </div>
                <div className="font-semibold text-cream">{s.aiBlueprint.hook_text}</div>
              </div>
            )}
            {s.aiBlueprint.copy_pack.titles.length > 0 && (
              <div>
                <span className="block text-[10px] uppercase tracking-widest text-dune-400 font-bold mb-1">Titles</span>
                <ul className="space-y-1">
                  {s.aiBlueprint.copy_pack.titles.map((title, i) => (
                    <li key={i} className="flex items-start justify-between gap-2 text-dune-200">
                      <span>{title}</span>
                      <button onClick={() => copyText(title, "Title")} className="text-[10px] text-accent shrink-0 hover:underline">copy</button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {s.aiBlueprint.copy_pack.caption && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] uppercase tracking-widest text-dune-400 font-bold">Caption</span>
                  <button
                    onClick={() =>
                      copyText(
                        `${s.aiBlueprint!.copy_pack.caption}\n\n${s.aiBlueprint!.copy_pack.hashtags.join(" ")}`.trim(),
                        "Caption & hashtags"
                      )
                    }
                    className="text-[10px] text-accent hover:underline"
                  >
                    copy all
                  </button>
                </div>
                <p className="text-dune-300 leading-relaxed">{s.aiBlueprint.copy_pack.caption}</p>
                {s.aiBlueprint.copy_pack.hashtags.length > 0 && (
                  <p className="text-[11px] font-mono text-dune-500 mt-1 break-words">
                    {s.aiBlueprint.copy_pack.hashtags.join(" ")}
                  </p>
                )}
              </div>
            )}
          </div>
        </Section>
      )}

      <Section title={`Cut list (${active.length})`} right={
        <span className="flex gap-2">
          <button onClick={undo} className="text-[11px] text-dune-400 hover:text-white">undo</button>
          <button onClick={() => clearCuts()} className="text-[11px] text-cut hover:underline">clear all</button>
        </span>
      }>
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
      <span className={`font-semibold truncate max-w-[120px] ${color[cut.kind]}`}>{cut.label ?? cut.kind}</span>
      <span className="font-mono tabular-nums text-dune-500">{fmtTime(cut.start, true)}–{fmtTime(cut.end, true)}</span>
      <span className="text-dune-600 font-mono tabular-nums">{(cut.end - cut.start).toFixed(1)}s</span>
      <div className="flex-1" />
      <button onClick={onJump} className="text-accent hover:underline" title="Jump here" aria-label="Jump to cut">→</button>
      <button onClick={onToggle} className="text-dune-400 hover:text-white" title={cut.disabled ? "Enable cut" : "Disable cut"} aria-label={cut.disabled ? "Enable cut" : "Disable cut"}>{cut.disabled ? "○" : "◉"}</button>
      <button onClick={onRemove} className="text-cut hover:underline" title="Delete cut" aria-label="Delete cut">✕</button>
    </div>
  );
}

/* ---------------- Words ---------------- */

function WordsTab() {
  const { s, transcribe, detectFillersRetakes, setSettings, seek } = useStudio();
  const [model, setModel] = useState<WhisperModel>("tiny.en");
  const [lang, setLang] = useState("auto");
  const [newFiller, setNewFiller] = useState("");

  return (
    <div>
      <Section title="Transcribe (in-browser Whisper)">
        <div className="grid grid-cols-3 gap-2 mb-3">
          {(Object.keys(MODEL_INFO) as WhisperModel[]).map((m) => (
            <button
              key={m}
              onClick={() => setModel(m)}
              className={`rounded-lg px-2 py-2 text-[11px] text-left ${model === m ? "bg-accent text-ink border border-accent" : "chip text-dune-300"}`}
            >
              <div className="font-semibold">{MODEL_INFO[m].label}</div>
              <div className="text-dune-500">{MODEL_INFO[m].size} · {MODEL_INFO[m].lang}</div>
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
          <button onClick={() => void transcribe(model, lang)} className="btn-primary w-full text-white font-semibold rounded-xl py-2.5 text-sm" disabled={!s.file}>
            Transcribe video
          </button>
        )}
        {s.transcribing.active && (
          <div>
            <div className="h-2 rounded-full bg-panel2 overflow-hidden mb-2">
              <div className="h-full bg-accent transition-all" style={{ width: `${s.transcribing.pct}%` }} />
            </div>
            <p className="text-xs text-dune-400">{s.transcribing.stage} {s.transcribing.pct}% — model downloads once, then it's cached.</p>
          </div>
        )}
        <p className="text-[11px] text-dune-500 mt-2">First run downloads the model to your browser cache (~45–85 MB). Audio never leaves your device.</p>
      </Section>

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

          <Section title={`Transcript (${s.transcript.length})`}>
            <div className="space-y-1">
              {s.transcript.map((seg, i) => (
                <button
                  key={i}
                  onClick={() => seek(Math.max(0, seg.start - 0.5))}
                  className={`block w-full text-left rounded-lg px-2.5 py-1.5 text-xs leading-relaxed hover:bg-panel2 ${
                    seg.flagged === "filler" ? "bg-gold/10 text-gold" : seg.flagged === "retake" ? "bg-cut/10 text-cut" : "text-dune-300"
                  }`}
                  title={seg.flagged === "retake" ? "Retake — first take flagged for cutting" : seg.flagged === "filler" ? "Filler segment" : undefined}
                >
                  <span className="font-mono text-[10px] text-dune-500 mr-1.5">{fmtTime(seg.start)}</span>
                  {seg.flagged === "retake" ? "↻ " : seg.flagged === "filler" ? "✂ " : ""}
                  {seg.text}
                </button>
              ))}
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
        <span className="text-accent font-mono">{fmt(value)}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value} className="w-full" onChange={(e) => onSet(+e.target.value)} onPointerUp={onUp} />
    </div>
  );
}

/* ---------------- Captions ---------------- */

function CaptionsTab() {
  const { s, setSettings, setCaptionsOn, rebuildCaptions, setCueText, setCueTime, removeCue, addCue, importSrt, downloadSrt, downloadVtt, seek } = useStudio();
  const srtInput = useRef<HTMLInputElement>(null);
  const styles: { id: CaptionStyleName; name: string; desc: string }[] = [
    { id: "clean", name: "Clean", desc: "White on soft pill" },
    { id: "karaoke", name: "Karaoke", desc: "Solid orange bar" },
    { id: "pop", name: "Pop", desc: "Big uppercase stroke" },
    { id: "minimal", name: "Minimal", desc: "Shadow only" },
  ];
  return (
    <div>
      <Section title="Caption style">
        <div className="grid grid-cols-2 gap-2 mb-3">
          {styles.map((st) => (
            <button
              key={st.id}
              onClick={() => setSettings({ captionStyle: st.id })}
              className={`rounded-lg px-3 py-2.5 text-left ${s.settings.captionStyle === st.id ? "bg-accent border border-accent" : "chip"}`}
            >
              <div className={`text-xs font-bold ${s.settings.captionStyle === st.id ? "text-ink" : "text-white"}`}>{st.name}</div>
              <div className="text-[10px] text-dune-500">{st.desc}</div>
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs text-dune-400">
            Size
            <input type="range" min={3} max={14} step={0.5} value={s.settings.captionSize} onChange={(e) => setSettings({ captionSize: +e.target.value })} className="w-full mt-1" />
          </label>
          <label className="text-xs text-dune-400">
            Position
            <select
              value={s.settings.captionPos}
              onChange={(e) => setSettings({ captionPos: e.target.value as "bottom" | "center" | "top" })}
              className="w-full mt-1 bg-panel2 border border-line rounded-lg px-2 py-1.5 text-xs"
            >
              <option value="bottom">Bottom</option>
              <option value="center">Center</option>
              <option value="top">Top</option>
            </select>
          </label>
        </div>
        <div className="flex gap-2 mt-3">
          <button onClick={rebuildCaptions} className="chip rounded-lg px-3 py-1.5 text-xs font-semibold hover:border-accent flex-1">
            Rebuild from transcript
          </button>
          <button onClick={() => srtInput.current?.click()} className="chip rounded-lg px-3 py-1.5 text-xs font-semibold hover:border-accent flex-1">
            Import SRT
          </button>
          <input ref={srtInput} type="file" accept=".srt,text/plain" className="hidden" onChange={(e) => e.target.files?.[0] && void importSrt(e.target.files[0])} />
        </div>
      </Section>

      <Section title={`Cues (${s.captions.length})`} right={
        <span className="flex gap-2">
          <button onClick={downloadSrt} className="text-[11px] text-accent hover:underline">export .srt</button>
          <button onClick={downloadVtt} className="text-[11px] text-accent hover:underline">.vtt</button>
        </span>
      }>
        <div className="flex items-center justify-between mb-2">
          <label className="text-xs text-dune-400 flex items-center gap-2">
            <input type="checkbox" checked={s.captionsOn} onChange={(e) => setCaptionsOn(e.target.checked)} />
            Show captions in preview
          </label>
          <button onClick={() => addCue(s.currentTime)} className="text-[11px] text-accent hover:underline">+ add cue here</button>
        </div>
        <div className="space-y-1.5 max-h-[420px] overflow-y-auto">
          {s.captions.map((c) => (
            <div key={c.id} className={`rounded-lg px-2.5 py-2 text-xs ${s.currentTime >= c.start && s.currentTime < c.end ? "bg-panel2 border border-accent" : "bg-panel2 border border-transparent"}`}>
              <div className="flex gap-1.5 items-center mb-1.5">
                <input
                  type="number"
                  step="0.1"
                  value={c.start.toFixed(1)}
                  onChange={(e) => setCueTime(c.id, +e.target.value, c.end)}
                  className="w-14 bg-transparent border border-line rounded px-1 py-0.5 font-mono text-[10px] text-dune-400"
                  title="start (s)"
                />
                <span className="text-dune-600">→</span>
                <input
                  type="number"
                  step="0.1"
                  value={c.end.toFixed(1)}
                  onChange={(e) => setCueTime(c.id, c.start, +e.target.value)}
                  className="w-14 bg-transparent border border-line rounded px-1 py-0.5 font-mono text-[10px] text-dune-400"
                  title="end (s)"
                />
                <button onClick={() => seek(c.start)} className="text-accent ml-1" title="Jump">→</button>
                <div className="flex-1" />
                <button onClick={() => removeCue(c.id)} className="text-cut" title="Delete cue">✕</button>
              </div>
              <textarea
                value={c.text}
                onChange={(e) => setCueText(c.id, e.target.value)}
                rows={Math.min(2, Math.ceil(c.text.length / 34))}
                className="w-full bg-transparent border-none focus:outline-none resize-none text-dune-200"
              />
            </div>
          ))}
          {!s.captions.length && <p className="text-xs text-dune-500">No cues yet — transcribe first, import an SRT, or add one manually.</p>}
        </div>
      </Section>
    </div>
  );
}

/* ---------------- Export ---------------- */

function ExportTab() {
  const { s, setSettings, exportNow, cancelExport } = useStudio();
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [s.exporting.logs]);

  const [burnSupported, setBurnSupported] = useState<boolean | null>(null);
  useEffect(() => {
    import("@/lib/ffmpeg").then(({ supportsDrawtext }) =>
      supportsDrawtext()
        .then(setBurnSupported)
        .catch(() => setBurnSupported(false))
    );
  }, []);

  return (
    <div>
      <Section title="Output">
        <label className="text-xs text-dune-400 block mb-1.5">Aspect ratio</label>
        <div className="grid grid-cols-4 gap-2 mb-3">
          {(["original", "9:16", "1:1", "16:9"] as const).map((r) => (
            <button
              key={r}
              onClick={() => setSettings({ ratio: r })}
              className={`rounded-lg py-1.5 text-[11px] font-bold ${s.settings.ratio === r ? "bg-accent text-ink border border-accent" : "chip text-dune-300"}`}
            >
              {r === "original" ? "Original" : r}
            </button>
          ))}
        </div>

        <label className="text-xs text-dune-400 block mb-1.5">Quality (CRF {s.settings.crf} — lower = better)</label>
        <input type="range" min={18} max={30} step={1} value={s.settings.crf} onChange={(e) => setSettings({ crf: +e.target.value })} className="w-full mb-3" />

        <label className="flex items-center gap-2.5 text-xs text-dune-300 mb-2 cursor-pointer">
          <input type="checkbox" checked={s.settings.fastMode} onChange={(e) => setSettings({ fastMode: e.target.checked })} />
          Fast mode <span className="text-dune-500">(stream copy — instant, cuts snap to keyframes)</span>
        </label>
        <label className={`flex items-center gap-2.5 text-xs cursor-pointer mb-1 ${burnSupported === false ? "opacity-50" : "text-dune-300"}`}>
          <input
            type="checkbox"
            checked={s.settings.burnCaptions}
            disabled={burnSupported === false}
            onChange={(e) => setSettings({ burnCaptions: e.target.checked })}
          />
          Burn captions into video
          {burnSupported === false && <span className="text-dune-500">(not supported by this browser&apos;s ffmpeg core — use SRT)</span>}
        </label>
      </Section>

      {!s.exporting.active && (
        <button onClick={() => void exportNow()} className="btn-primary w-full text-white font-semibold rounded-xl py-3 text-sm" disabled={!s.file}>
          Export MP4 — {fmtTime(keepSegments(s.cuts, s.duration).reduce((a, k) => a + (k.end - k.start), 0))} final
        </button>
      )}
      {s.exporting.active && (
        <div className="card p-4">
          <div className="h-2.5 rounded-full bg-panel2 overflow-hidden mb-2">
            <div className="h-full bg-accent transition-all" style={{ width: `${Math.max(4, s.exporting.pct)}%` }} />
          </div>
          <p className="text-xs text-dune-300 font-medium">{s.exporting.stage} {Math.round(s.exporting.pct)}%</p>
          <p className="text-[11px] text-dune-500 mt-1">Re-encoding runs locally — keep this tab visible for best speed.</p>
          <div ref={logRef} className="mt-3 h-32 overflow-y-auto bg-black/50 rounded-lg p-2 font-mono text-[10px] text-dune-500 whitespace-pre-wrap">
            {s.exporting.logs.slice(-40).join("\n")}
          </div>
          <button onClick={cancelExport} className="chip w-full rounded-lg py-1.5 text-xs mt-3 text-cut hover:border-cut">
            Cancel export
          </button>
        </div>
      )}

      {s.exportResult && (
        <div className="card p-4 mt-3 border-keep/40">
          <div className="text-sm font-bold text-keep mb-1">Export complete</div>
          <p className="text-xs text-dune-400 mb-3">{s.exportResult.name} · {fmtBytes(s.exportResult.size)}</p>
          <a href={s.exportResult.url} download={s.exportResult.name} className="btn-primary block text-center text-white font-semibold rounded-xl py-2.5 text-sm">
            Download MP4
          </a>
        </div>
      )}
    </div>
  );
}

/* ---------------- Library ---------------- */

function LibraryTab() {
  const { s, openProject, removeProject } = useStudio();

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
                  {fmtTime(p.duration)} · {p.cuts.filter((c) => !c.disabled).length} {p.cuts.filter((c) => !c.disabled).length === 1 ? "cut" : "cuts"} · {p.hasVideo ? "video saved" : "needs relink"} · {new Date(p.updatedAt).toLocaleDateString()}
                </div>
              </div>
              <div className="flex-1" />
              <button onClick={() => void openProject(p.id)} className="text-accent text-xs hover:underline">open</button>
              <button onClick={() => void removeProject(p.id)} className="text-cut text-xs hover:underline">✕</button>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Batch queue" right={
        <span className="rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest bg-gold/15 text-gold border border-gold/40">
          Pro — coming soon
        </span>
      }>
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

function Section({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="mb-5">
      <div className="flex items-center justify-between mb-2.5">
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
      <div className={`text-sm font-bold font-mono ${tone === "cut" ? "text-cut" : tone === "keep" ? "text-keep" : "text-white"}`}>{value}</div>
    </div>
  );
}
