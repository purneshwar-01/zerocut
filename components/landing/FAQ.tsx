"use client";

import { useState } from "react";

const QA: [string, string][] = [
  [
    "Is it really free? What's the catch?",
    "There is no catch and no server bill to pass on to you. All the heavy work — audio analysis, Whisper transcription, ffmpeg encoding — runs on your own device inside the browser. Zero compute cost means zero price.",
  ],
  [
    "Does my video get uploaded anywhere?",
    "No. There is no upload endpoint at all. Your file is read locally, analyzed in memory, and written back out locally. You can even use ZeroCut offline after the first load.",
  ],
  [
    "Is the AI real or fake?",
    "Real. Silence detection uses adaptive audio-energy analysis; transcription uses OpenAI's Whisper model running in-browser via transformers.js; retake detection compares repeated phrasing; export uses ffmpeg compiled to WebAssembly. Every feature does what it says.",
  ],
  [
    "Which browsers work best?",
    "Chrome, Edge and other Chromium browsers give the full experience (Whisper transcription needs WebAssembly SIMD — supported everywhere modern). Export works everywhere; transcription is fastest in Chrome.",
  ],
  [
    "How big can my videos be?",
    "Preview and timeline editing handle long files fine. For MP4 export, the ffmpeg.wasm engine is happiest under ~300 MB or ~10–15 minutes (browser memory limit). Longer videos: use Fast mode export, or split your recording.",
  ],
  [
    "What quality is the export?",
    "Exact mode re-encodes with H.264 at your chosen CRF — standard social-media quality, MP4 with faststart, no watermark. Fast mode copies streams without re-encoding (instant, but cut points snap to the nearest keyframe).",
  ],
  [
    "Can I use it for client work?",
    "Yes — the app is MIT licensed and the videos are yours. No watermark, no license restrictions on output.",
  ],
  [
    "How is this different from usecutai.com?",
    "Same core idea — raw talking video in, tight cut out — but ZeroCut is browser-based, cross-platform, unlimited, private and free. It also adds a highlights finder with target length, aspect-ratio cropping, SRT/VTT export and a project library.",
  ],
];

export default function FAQ() {
  const [open, setOpen] = useState<number>(0);
  return (
    <section id="faq" className="py-28 px-5 bg-paper">
      <div className="max-w-3xl mx-auto">
        <div className="text-center">
          <div className="font-mono text-sm font-bold uppercase tracking-[0.25em] text-brand mb-4">FAQ</div>
          <h2 className="font-display font-extrabold tracking-tight leading-[1.02] text-4xl md:text-6xl">
            Straight answers.
          </h2>
        </div>
        <div className="mt-14 space-y-4">
          {QA.map(([q, a], i) => (
            <div key={q} className="card-ink overflow-hidden">
              <button
                className="w-full flex items-center justify-between gap-4 px-6 py-5 text-left font-display font-bold text-lg hover:bg-sand/50 transition-colors"
                onClick={() => setOpen(open === i ? -1 : i)}
                aria-expanded={open === i}
              >
                {q}
                <span
                  className={`shrink-0 w-8 h-8 grid place-items-center rounded-lg border-2 border-ink font-bold transition-all ${
                    open === i ? "bg-brand text-white rotate-45" : "bg-cream"
                  }`}
                  aria-hidden="true"
                >
                  +
                </span>
              </button>
              <div className={`accordion-body ${open === i ? "open" : ""}`}>
                <div>
                  <p className="px-6 pb-6 text-dune-600 text-base leading-relaxed">{a}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
