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
        <h1 className="text-2xl font-bold text-center">Drop a raw video. Get a tight cut.</h1>
        <p className="text-center text-zinc-500 mt-2 text-sm">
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
            drag ? "border-accent bg-accent/10 scale-[1.01]" : "border-line hover:border-accent/60 bg-panel/60"
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept="video/*,.mkv"
            className="hidden"
            onChange={(e) => handleFiles(e.target.files)}
          />
          <div className="text-5xl mb-4">🎬</div>
          <div className="font-semibold">Drag &amp; drop your video here</div>
          <div className="text-zinc-500 text-sm mt-1.5">
            or <span className="text-accent underline underline-offset-2">browse your files</span>
          </div>
          <div className="mt-5 flex flex-wrap justify-center gap-2 text-[11px] text-zinc-500">
            {["MP4", "MOV", "WebM", "MKV", "up to 4K", "no size limit for editing", "no watermark"].map((t) => (
              <span key={t} className="chip rounded-full px-2.5 py-1">{t}</span>
            ))}
          </div>
        </div>
        {err && <p className="text-center text-cut text-sm mt-4">{err}</p>}

        <div className="mt-12 grid sm:grid-cols-3 gap-4 text-sm">
          {[
            ["1", "Analyze", "Adaptive silence detection maps every dead second in your audio."],
            ["2", "Review", "Toggle cuts, add jump-cuts, find highlights, style captions."],
            ["3", "Export", "Real MP4 (H.264 + AAC) with SRT sidecar. Watermark-free."],
          ].map(([n, t, d]) => (
            <div key={n} className="card p-5">
              <div className="text-accent font-mono text-xs mb-2">STEP {n}</div>
              <div className="font-semibold mb-1">{t}</div>
              <p className="text-zinc-500 text-xs leading-relaxed">{d}</p>
            </div>
          ))}
        </div>

        <p className="text-center text-xs text-zinc-600 mt-10">
          Tip: Chrome or Edge gives you in-browser Whisper transcription. Everything else works in any modern browser.
        </p>
      </div>
    </div>
  );
}
