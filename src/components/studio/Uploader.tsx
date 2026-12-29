import { useRef, useState } from "react";
import { useStudio } from "./StudioApp";
import { fmtTime } from "@/lib/types";
import { getSampleVideo } from "@/lib/sampleVideo";

/* Studio Uploader / empty state.
   Recent Projects stays inside a compact collapsible section and is hidden
   completely when 0 real edited projects exist. */
export default function Uploader() {
  const { s, loadFile, relinkFile, openProject, removeProject } = useStudio();
  const inputRef = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [err, setErr] = useState("");
  const [sampleLoading, setSampleLoading] = useState(false);
  const [recentOpen, setRecentOpen] = useState(false);

  const relink = s.relinkMode && !!s.projectId;

  const handleFiles = (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    if (!f.type.startsWith("video/") && !/\.(mp4|mov|webm|mkv|m4v)$/i.test(f.name)) {
      setErr("That's not a video file. Drop an MP4, MOV, WebM or MKV.");
      return;
    }
    setErr("");
    if (relink) relinkFile(f);
    else void loadFile(f);
  };

  const trySample = async () => {
    setErr("");
    setSampleLoading(true);
    try {
      const f = await getSampleVideo();
      if (relink) relinkFile(f);
      else await loadFile(f);
    } catch (e) {
      setErr(`Could not load the sample video: ${(e as Error).message}`);
    } finally {
      setSampleLoading(false);
    }
  };

  return (
    <div className="flex-1 grid-bg overflow-y-auto">
      <div className="max-w-3xl mx-auto px-5 py-16">
        <h1 className="font-display font-extrabold text-3xl md:text-4xl text-center tracking-tight">
          {relink ? (
            <>
              Relink your video. <span className="text-accent">Keep your cuts.</span>
            </>
          ) : (
            <>
              Drop a raw video. <span className="text-accent">Get a tight cut.</span>
            </>
          )}
        </h1>
        <p className="text-center text-dune-400 mt-3 text-base">
          {relink ? (
            <>
              Opening <span className="text-cream font-semibold">{s.name}</span> — its cuts,
              transcript and captions are safe. Drop the same video file back in to
              preview &amp; export again.
            </>
          ) : (
            "Drop MP4, MOV, or WebM · Up to 4K"
          )}
        </p>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            handleFiles(e.dataTransfer.files);
          }}
          onClick={() => inputRef.current?.click()}
          className={`mt-10 border-2 border-dashed rounded-3xl p-14 text-center cursor-pointer transition-all ${
            drag ? "border-accent bg-accent/10 scale-[1.01]" : "border-dune-600 hover:border-accent bg-panel/70"
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept="video/*,.mkv"
            className="hidden"
            onChange={(e) => handleFiles(e.target.files)}
          />
          <svg
            viewBox="0 0 64 64"
            className={`w-16 h-16 mx-auto mb-5 ${drag ? "text-accent" : "text-dune-400"}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="6" y="12" width="52" height="40" rx="6" />
            <path d="M6 24h52" />
            <path d="M20 12v12M32 12v12M44 12v12" />
            <path d="M26 34l14 8-14 8z" fill="currentColor" stroke="none" />
          </svg>
          <div className="font-display font-bold text-xl">
            {relink ? "Drop the video file for this project" : "Drag & drop your video here"}
          </div>
          <div className="text-dune-400 text-base mt-2">
            or <span className="text-accent font-semibold underline underline-offset-4">browse your files</span>
          </div>
          <div className="mt-6 flex flex-wrap justify-center gap-2 text-xs text-dune-300 font-medium">
            {["MP4", "MOV", "WebM", "Auto Cuts", "Kinetic Captions", "Smart Zooms"].map((t) => (
              <span key={t} className="chip rounded-full px-3 py-1.5">{t}</span>
            ))}
          </div>
        </div>
        {err && <p className="text-center text-cut text-sm mt-4">{err}</p>}

        {!relink && (
          <div className="mt-6 flex flex-col items-center gap-2">
            <button
              onClick={() => void trySample()}
              disabled={sampleLoading}
              className="btn-accent px-6 py-3 text-sm rounded-xl flex items-center gap-2.5 disabled:opacity-60 shadow-[3px_3px_0_0_#0b0a08] hover:-translate-y-0.5 transition-transform"
            >
              <svg viewBox="0 0 24 24" className={`w-4.5 h-4.5 ${sampleLoading ? "opacity-60" : ""}`} fill="currentColor" aria-hidden="true">
                <path d="M8 5v14l11-7z" />
              </svg>
              {sampleLoading ? "Preparing sample…" : "Try a sample raw video — 1 click"}
            </button>
            <p className="text-[11px] font-mono text-dune-400">
              Test full AI cuts, captions &amp; 3-cam without uploading
            </p>
          </div>
        )}

        {/* Compact collapsible Recent Projects — hidden completely when 0 real edited projects exist */}
        {s.projects.length > 0 && (
          <div className="mt-10">
            <button
              type="button"
              onClick={() => setRecentOpen((v) => !v)}
              aria-expanded={recentOpen}
              className="w-full card flex items-center justify-between px-4 py-3 text-left hover:border-accent"
            >
              <span className="font-mono text-xs font-bold uppercase tracking-widest text-dune-400">
                Recent projects ({s.projects.length})
              </span>
              <span className="font-mono text-xs text-dune-500">
                {recentOpen ? "Hide ▴" : "Show ▾"}
              </span>
            </button>

            {recentOpen && (
              <div className="mt-2 space-y-2">
                {s.projects.slice(0, 3).map((p) => (
                  <div key={p.id} className="card flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">{p.name}</div>
                      <div className="text-[11px] text-dune-500 font-mono">
                        {fmtTime(p.duration)} · {p.cuts.filter((c) => !c.disabled).length}{" "}
                        {p.cuts.filter((c) => !c.disabled).length === 1 ? "cut" : "cuts"} ·{" "}
                        {p.hasVideo ? "video saved" : "needs relink"} ·{" "}
                        {new Date(p.updatedAt).toLocaleDateString()}
                      </div>
                    </div>
                    <div className="flex-1" />
                    {!p.hasVideo && (
                      <span className="chip rounded-md px-2 py-1 text-[10px] text-gold font-semibold">relink</span>
                    )}
                    <button
                      onClick={() => void openProject(p.id)}
                      className="chip rounded-lg px-3 py-1.5 text-xs font-semibold hover:border-accent"
                    >
                      open
                    </button>
                    <button
                      onClick={() => void removeProject(p.id)}
                      className="text-cut text-sm px-1 hover:underline"
                      aria-label={`Delete project ${p.name}`}
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="mt-14 grid sm:grid-cols-3 gap-4 text-base">
          {[
            ["1", "Analyze", "AI Director maps dead air, fillers & repeated retakes."],
            ["2", "Polish", "Word-based editing, kinetic captions, zooms & Audio Studio."],
            ["3", "Export", "Fast MP4 export with Copy Pack & SRT/VTT sidecar."],
          ].map(([n, t, d]) => (
            <div key={n} className="card p-6">
              <div className="inline-block bg-accent text-ink font-mono text-[11px] font-bold uppercase tracking-widest px-2.5 py-1 rounded-md mb-3">
                Step {n}
              </div>
              <div className="font-display font-bold text-lg mb-1.5">{t}</div>
              <p className="text-dune-400 text-sm leading-relaxed">{d}</p>
            </div>
          ))}
        </div>

        <p className="text-center text-[13px] text-dune-500 mt-12">
          Tip: Chrome or Edge delivers the fastest MP4 exports.
        </p>
      </div>
    </div>
  );
}
