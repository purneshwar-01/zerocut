"use client";

/* Right side panel: Cuts | Words | Captions | Export | Library */

import { useEffect, useRef, useState } from "react";
import { useStudio } from "./StudioApp";
import { keepSegments } from "@/lib/cuts";
import { fmtBytes, fmtTime } from "@/lib/types";
import { MODEL_INFO, type WhisperModel } from "@/lib/transcript";
import type { CaptionStyleName, Cut } from "@/lib/types";

const TABS = ["Cuts", "Words", "Captions", "Export", "Library"] as const;
type Tab = (typeof TABS)[number];

export default function SidePanel() {
  const [tab, setTab] = useState<Tab>("Cuts");
  return (
    <aside className="border-l border-line bg-panel flex flex-col min-h-0">
      <div className="grid grid-cols-5 border-b border-line shrink-0">
        {TABS.map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`py-3 text-xs font-semibold transition-colors ${
              tab === t ? "text-accent border-b-2 border-accent" : "text-zinc-500 hover:text-zinc-300"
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
  const { s, analyze, setSettings, recomputeSilence, clearCuts, toggleCut, removeCut, applyHighlights, seek, undo } = useStudio();
  const active = s.cuts.filter((c) => !c.disabled);
  const totalCut = active.reduce((a, c) => a + (c.end - c.start), 0);
  const keptTotal = Math.max(0, s.duration - totalCut);
  const dragTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const slider = (label: string, value: number, min: number, max: number, step: number, fmt: (v: number) => string, onUp: () => void, onSet: (v: number) => void) => (
    <div className="mb-3">
      <div className="flex justify-between text-xs mb-1.5">
        <span className="text-zinc-400">{label}</span>
        <span className="text-accent font-mono">{fmt(value)}</span>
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

  return (
    <div>
      <div className="grid grid-cols-3 gap-2 mb-4">
        <Stat label="Duration" value={fmtTime(s.duration)} />
        <Stat label="Cut" value={fmtTime(totalCut)} tone="cut" />
        <Stat label="Final" value={fmtTime(keptTotal)} tone="keep" />
      </div>

      {!s.analyzing.active && !s.analysis && (
        <button onClick={() => void analyze()} className="btn-primary w-full text-white font-semibold rounded-xl py-2.5 text-sm">
          Analyze audio — find dead air
        </button>
      )}
      {s.analyzing.active && (
        <div className="mb-4">
          <div className="h-2 rounded-full bg-panel2 overflow-hidden mb-2">
            <div className="h-full bg-gradient-to-r from-accent to-accent2 transition-all" style={{ width: `${s.analyzing.pct}%` }} />
          </div>
          <p className="text-xs text-zinc-400">{s.analyzing.stage} {s.analyzing.pct}%</p>
        </div>
      )}

      {s.analysis && (
        <>
          <Section title="Silence detection" right={<button onClick={recomputeSilence} className="text-[11px] text-accent hover:underline">recompute</button>}>
            {slider("Sensitivity", s.settings.sensitivity, 1, 10, 1, (v) => `${v}/10`, () => recomputeSilence(), (v) => setSettings({ sensitivity: v }))}
            {slider("Min silence", s.settings.minSilenceMs, 200, 2000, 50, (v) => `${v} ms`, () => recomputeSilence(), (v) => setSettings({ minSilenceMs: v }))}
            {slider("Keep padding", s.settings.paddingMs, 0, 400, 20, (v) => `${v} ms`, () => recomputeSilence(), (v) => setSettings({ paddingMs: v }))}
            <div className="flex items-center gap-2 text-[11px] text-zinc-500 mb-1">
              <span>Sliders apply when you release or hit recompute.</span>
            </div>
          </Section>

          <Section title="Highlights">
            <div className="flex flex-wrap gap-2 items-center">
              {[15, 30, 60, 90].map((sec) => (
                <button
                  key={sec}
                  onClick={() => {
                    setSettings({ highlightSeconds: sec });
                    setTimeout(applyHighlights, 0);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${s.settings.highlightSeconds === sec ? "bg-accent/20 text-accent border border-accent/50" : "chip text-zinc-300"}`}
                >
                  Best {sec}s
                </button>
              ))}
            </div>
            <p className="text-[11px] text-zinc-500 mt-2">Scores every kept segment by speech density + energy, keeps the best parts, cuts the rest. Undo works.</p>
          </Section>
        </>
      )}

      <Section title={`Cut list (${active.length})`} right={
        <span className="flex gap-2">
          <button onClick={undo} className="text-[11px] text-zinc-400 hover:text-white">undo</button>
          <button onClick={() => clearCuts()} className="text-[11px] text-cut hover:underline">clear all</button>
        </span>
      }>
        {active.length === 0 && <p className="text-xs text-zinc-500">No cuts yet. Analyze the audio or drag on the timeline.</p>}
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
    silence: "text-zinc-300",
    filler: "text-amber-300",
    retake: "text-sky-300",
    manual: "text-zinc-300",
    highlight: "text-fuchsia-300",
  };
  return (
    <div className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs ${cut.disabled ? "opacity-40" : "bg-panel2"}`}>
      <span className={`font-semibold ${color[cut.kind]}`}>{cut.label ?? cut.kind}</span>
      <span className="font-mono text-zinc-500">{fmtTime(cut.start, true)}–{fmtTime(cut.end, true)}</span>
      <span className="text-zinc-600">{(cut.end - cut.start).toFixed(1)}s</span>
      <div className="flex-1" />
      <button onClick={onJump} className="text-accent hover:underline" title="Jump here">→</button>
      <button onClick={onToggle} className="text-zinc-400 hover:text-white" title={cut.disabled ? "Enable cut" : "Disable cut"}>{cut.disabled ? "○" : "◉"}</button>
      <button onClick={onRemove} className="text-cut hover:underline" title="Delete cut">✕</button>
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
              className={`rounded-lg px-2 py-2 text-[11px] text-left ${model === m ? "bg-accent/20 text-accent border border-accent/50" : "chip text-zinc-300"}`}
            >
              <div className="font-semibold">{MODEL_INFO[m].label}</div>
              <div className="text-zinc-500">{MODEL_INFO[m].size} · {MODEL_INFO[m].lang}</div>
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
              <div className="h-full bg-gradient-to-r from-accent to-accent2 transition-all" style={{ width: `${s.transcribing.pct}%` }} />
            </div>
            <p className="text-xs text-zinc-400">{s.transcribing.stage} {s.transcribing.pct}% — model downloads once, then it's cached.</p>
          </div>
        )}
        <p className="text-[11px] text-zinc-500 mt-2">First run downloads the model to your browser cache (~45–85 MB). Audio never leaves your device.</p>
      </Section>

      {s.transcript.length > 0 && (
        <>
          <Section title="Fillers & retakes">
            <div className="flex flex-wrap gap-1.5 mb-3">
              {s.settings.fillerWords.map((w) => (
                <span key={w} className="chip rounded-full px-2.5 py-1 text-[11px] text-zinc-300 flex items-center gap-1.5">
                  {w}
                  <button
                    className="text-zinc-500 hover:text-cut"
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
                    seg.flagged === "filler" ? "bg-amber-500/10 text-amber-200" : seg.flagged === "retake" ? "bg-sky-500/10 text-sky-200" : "text-zinc-300"
                  }`}
                  title={seg.flagged === "retake" ? "Retake — first take flagged for cutting" : seg.flagged === "filler" ? "Filler segment" : undefined}
                >
                  <span className="font-mono text-[10px] text-zinc-500 mr-1.5">{fmtTime(seg.start)}</span>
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
        <span className="text-zinc-400">{label}</span>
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
    { id: "karaoke", name: "Karaoke", desc: "Gradient bar" },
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
              className={`rounded-lg px-3 py-2.5 text-left ${s.settings.captionStyle === st.id ? "bg-accent/20 border border-accent/50" : "chip"}`}
            >
              <div className={`text-xs font-bold ${s.settings.captionStyle === st.id ? "text-accent" : "text-white"}`}>{st.name}</div>
              <div className="text-[10px] text-zinc-500">{st.desc}</div>
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs text-zinc-400">
            Size
            <input type="range" min={3} max={14} step={0.5} value={s.settings.captionSize} onChange={(e) => setSettings({ captionSize: +e.target.value })} className="w-full mt-1" />
          </label>
          <label className="text-xs text-zinc-400">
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
          <label className="text-xs text-zinc-400 flex items-center gap-2">
            <input type="checkbox" checked={s.captionsOn} onChange={(e) => setCaptionsOn(e.target.checked)} />
            Show captions in preview
          </label>
          <button onClick={() => addCue(s.currentTime)} className="text-[11px] text-accent hover:underline">+ add cue here</button>
        </div>
        <div className="space-y-1.5 max-h-[420px] overflow-y-auto">
          {s.captions.map((c) => (
            <div key={c.id} className={`rounded-lg px-2.5 py-2 text-xs ${s.currentTime >= c.start && s.currentTime < c.end ? "bg-accent/15 border border-accent/40" : "bg-panel2"}`}>
              <div className="flex gap-1.5 items-center mb-1.5">
                <input
                  type="number"
                  step="0.1"
                  value={c.start.toFixed(1)}
                  onChange={(e) => setCueTime(c.id, +e.target.value, c.end)}
                  className="w-14 bg-transparent border border-line rounded px-1 py-0.5 font-mono text-[10px] text-zinc-400"
                  title="start (s)"
                />
                <span className="text-zinc-600">→</span>
                <input
                  type="number"
                  step="0.1"
                  value={c.end.toFixed(1)}
                  onChange={(e) => setCueTime(c.id, c.start, +e.target.value)}
                  className="w-14 bg-transparent border border-line rounded px-1 py-0.5 font-mono text-[10px] text-zinc-400"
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
                className="w-full bg-transparent border-none focus:outline-none resize-none text-zinc-200"
              />
            </div>
          ))}
          {!s.captions.length && <p className="text-xs text-zinc-500">No cues yet — transcribe first, import an SRT, or add one manually.</p>}
        </div>
      </Section>
    </div>
  );
}

/* ---------------- Export ---------------- */

function ExportTab() {
  const { s, setSettings, exportNow, cancelExport, exportProjectJson, importProjectJson } = useStudio();
  const jsonInput = useRef<HTMLInputElement>(null);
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
        <label className="text-xs text-zinc-400 block mb-1.5">Aspect ratio</label>
        <div className="grid grid-cols-4 gap-2 mb-3">
          {(["original", "9:16", "1:1", "16:9"] as const).map((r) => (
            <button
              key={r}
              onClick={() => setSettings({ ratio: r })}
              className={`rounded-lg py-1.5 text-[11px] font-semibold ${s.settings.ratio === r ? "bg-accent/20 text-accent border border-accent/50" : "chip text-zinc-300"}`}
            >
              {r === "original" ? "Original" : r}
            </button>
          ))}
        </div>

        <label className="text-xs text-zinc-400 block mb-1.5">Quality (CRF {s.settings.crf} — lower = better)</label>
        <input type="range" min={18} max={30} step={1} value={s.settings.crf} onChange={(e) => setSettings({ crf: +e.target.value })} className="w-full mb-3" />

        <label className="flex items-center gap-2.5 text-xs text-zinc-300 mb-2 cursor-pointer">
          <input type="checkbox" checked={s.settings.fastMode} onChange={(e) => setSettings({ fastMode: e.target.checked })} />
          Fast mode <span className="text-zinc-500">(stream copy — instant, cuts snap to keyframes)</span>
        </label>
        <label className={`flex items-center gap-2.5 text-xs cursor-pointer mb-1 ${burnSupported === false ? "opacity-50" : "text-zinc-300"}`}>
          <input
            type="checkbox"
            checked={s.settings.burnCaptions}
            disabled={burnSupported === false}
            onChange={(e) => setSettings({ burnCaptions: e.target.checked })}
          />
          Burn captions into video
          {burnSupported === false && <span className="text-zinc-500">(not supported by this browser&apos;s ffmpeg core — use SRT)</span>}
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
            <div className="h-full bg-gradient-to-r from-accent to-accent2 transition-all" style={{ width: `${Math.max(4, s.exporting.pct)}%` }} />
          </div>
          <p className="text-xs text-zinc-300 font-medium">{s.exporting.stage} {Math.round(s.exporting.pct)}%</p>
          <p className="text-[11px] text-zinc-500 mt-1">Re-encoding runs locally — keep this tab visible for best speed.</p>
          <div ref={logRef} className="mt-3 h-32 overflow-y-auto bg-black/50 rounded-lg p-2 font-mono text-[10px] text-zinc-500 whitespace-pre-wrap">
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
          <p className="text-xs text-zinc-400 mb-3">{s.exportResult.name} · {fmtBytes(s.exportResult.size)}</p>
          <a href={s.exportResult.url} download={s.exportResult.name} className="btn-primary block text-center text-white font-semibold rounded-xl py-2.5 text-sm">
            Download MP4
          </a>
        </div>
      )}

      <Section title="Project data">
        <div className="grid grid-cols-2 gap-2">
          <button onClick={exportProjectJson} className="chip rounded-lg py-2 text-xs font-semibold hover:border-accent">Export JSON</button>
          <button onClick={() => jsonInput.current?.click()} className="chip rounded-lg py-2 text-xs font-semibold hover:border-accent">Import JSON</button>
        </div>
        <input ref={jsonInput} type="file" accept=".json" className="hidden" onChange={(e) => e.target.files?.[0] && void importProjectJson(e.target.files[0])} />
        <p className="text-[11px] text-zinc-500 mt-2">Cuts, transcript, captions and settings — portable between devices. Video files stay local.</p>
      </Section>
    </div>
  );
}

/* ---------------- Library ---------------- */

function LibraryTab() {
  const { s, openProject, removeProject, batchAdd, batchAnalyzeAll } = useStudio();
  const batchInput = useRef<HTMLInputElement>(null);

  return (
    <div>
      <Section title={`Saved projects (${s.projects.length})`} right={
        <button onClick={() => void openProject(s.projects[0]?.id ?? "")} className="hidden" />
      }>
        {s.projects.length === 0 && <p className="text-xs text-zinc-500">Projects auto-save to this browser. Open a video to start one.</p>}
        <div className="space-y-1.5">
          {s.projects.map((p) => (
            <div key={p.id} className="bg-panel2 rounded-lg px-3 py-2.5 flex items-center gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold truncate">{p.name}</div>
                <div className="text-[10px] text-zinc-500 font-mono">
                  {fmtTime(p.duration)} · {p.cuts.filter((c) => !c.disabled).length} cuts · {p.hasVideo ? "video saved" : "needs relink"} · {new Date(p.updatedAt).toLocaleDateString()}
                </div>
              </div>
              <div className="flex-1" />
              <button onClick={() => void openProject(p.id)} className="text-accent text-xs hover:underline">open</button>
              <button onClick={() => void removeProject(p.id)} className="text-cut text-xs hover:underline">✕</button>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Batch queue">
        <input
          ref={batchInput}
          type="file"
          accept="video/*"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) batchAdd(Array.from(e.target.files));
            e.target.value = "";
          }}
        />
        <button onClick={() => batchInput.current?.click()} className="chip w-full rounded-lg py-2 text-xs font-semibold hover:border-accent mb-3">
          + Add videos to batch
        </button>
        {s.batch.length > 0 && (
          <button onClick={() => void batchAnalyzeAll()} className="btn-primary w-full rounded-lg py-2 text-xs font-semibold text-white mb-3">
            Analyze all queued videos
          </button>
        )}
        <div className="space-y-1.5">
          {s.batch.map((b) => (
            <div key={b.id} className="bg-panel2 rounded-lg px-3 py-2.5">
              <div className="flex items-center gap-2">
                <div className="text-xs font-semibold truncate">{b.name}</div>
                <div className="flex-1" />
                <div className={`text-[10px] ${b.status.startsWith("Done") ? "text-keep" : b.status.startsWith("Failed") ? "text-cut" : "text-zinc-400"}`}>{b.status}</div>
              </div>
              {b.status === "Analyzing…" && (
                <div className="h-1 rounded-full bg-black/40 overflow-hidden mt-2">
                  <div className="h-full bg-accent transition-all" style={{ width: `${b.pct}%` }} />
                </div>
              )}
            </div>
          ))}
        </div>
        <p className="text-[11px] text-zinc-500 mt-2">Each video is analyzed on-device, one by one, and saved to your Library. Desktop notifications fire when a video is ready.</p>
      </Section>
    </div>
  );
}

/* ---------------- shared bits ---------------- */

function Section({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="mb-5">
      <div className="flex items-center justify-between mb-2.5">
        <h3 className="text-[11px] font-bold uppercase tracking-widest text-zinc-500">{title}</h3>
        {right}
      </div>
      {children}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "cut" | "keep" }) {
  return (
    <div className="bg-panel2 rounded-lg px-2 py-2 text-center">
      <div className="text-[10px] text-zinc-500">{label}</div>
      <div className={`text-sm font-bold font-mono ${tone === "cut" ? "text-cut" : tone === "keep" ? "text-keep" : "text-white"}`}>{value}</div>
    </div>
  );
}
