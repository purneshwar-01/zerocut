"use client";

import { useRef, useState } from "react";
import { useStudio } from "./StudioApp";

export default function Uploader() {
  const { loadFile } = useStudio();
  const inputRef = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [err, setErr] = useState("");

  const handleFiles = (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    if (!f.type.startsWith("video/") && !/\.(mp4|mov|webm|mkv|m4v)$/i.test(f.name)) {
      setErr("That's not a video file. Drop an MP4, MOV, WebM or MKV.");
      return;
    }
    setErr("");
    void loadFile(f);
  };

  return (
    <div className="flex-1 grid-bg overflow-y-auto">
      <div className="max-w-3xl mx-auto px-5 py-16">
        <h1 className="font-display font-extrabold text-3xl md:text-4xl text-center tracking-tight">
          Drop a raw video. <span className="text-accent">Get a tight cut.</span>
        </h1>
        <p className="text-center text-dune-400 mt-3 text-base">
          Nothing is uploaded — the file is read straight from your device.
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
          <div className="font-display font-bold text-xl">Drag &amp; drop your video here</div>
          <div className="text-dune-400 text-base mt-2">
            or <span className="text-accent font-semibold underline underline-offset-4">browse your files</span>
          </div>
          <div className="mt-6 flex flex-wrap justify-center gap-2 text-xs text-dune-300 font-medium">
            {["MP4", "MOV", "WebM", "MKV", "up to 4K", "no size limit for editing", "no watermark"].map((t) => (
              <span key={t} className="chip rounded-full px-3 py-1.5">{t}</span>
            ))}
          </div>
        </div>
        {err && <p className="text-center text-cut text-sm mt-4">{err}</p>}

        <div className="mt-14 grid sm:grid-cols-3 gap-4 text-base">
          {[
            ["1", "Analyze", "Adaptive silence detection maps every dead second in your audio."],
            ["2", "Review", "Toggle cuts, add jump-cuts, find highlights, style captions."],
            ["3", "Export", "Real MP4 (H.264 + AAC) with SRT sidecar. Watermark-free."],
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
          Tip: Chrome or Edge gives you in-browser Whisper transcription. Everything else works in any modern browser.
        </p>
      </div>
    </div>
  );
}
