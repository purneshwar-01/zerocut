"use client";

import { useState } from "react";
import { useReveal } from "./useReveal";

const QA: [string, string][] = [
  [
    "Is ZeroCut really 100% free forever?",
    "Yes. There are zero subscriptions, zero credit limits, zero watermarks, and zero login walls. Because every AI model and video exporter runs inside your own browser, there is no server bill limiting how many videos you edit.",
  ],
  [
    "Does my video or audio ever get uploaded?",
    "Never. ZeroCut has no backend API, no database, and no cloud AI servers. Your raw video, audio, transcript, and exported MP4 stay 100% on your device.",
  ],
  [
    "How does the on-device AI transcription work?",
    "On first use, your browser downloads a compact quantized Whisper model (~40 MB Fast or ~75 MB HD) directly from Hugging Face CDN and caches it locally. It uses WebGPU for fast GPU acceleration when available and falls back smoothly to WASM CPU.",
  ],
  [
    "Does it work offline?",
    "Yes. After the initial Whisper and vision models are cached in your browser, you can transcribe, edit, add motion graphics, drop local B-roll, and export MP4s completely offline.",
  ],
  [
    "Which browsers work best?",
    "Chrome, Edge, and modern Chromium browsers deliver the fastest WebGPU transcription and hardware-accelerated WebCodecs MP4 export.",
  ],
  [
    "Can I add my own B-roll clips and screenshots?",
    "Yes. In the B-Roll tab, drop any local MP4, WebM, PNG, or JPG file straight from your device and snap it onto Full, Split-Screen, or PiP timeline slots in one click.",
  ],
];

export default function FAQ() {
  const [open, setOpen] = useState<number>(0);
  const { ref, revealClass } = useReveal<HTMLDivElement>();
  return (
    <section id="faq" className="py-24 px-5 bg-paper">
      <div ref={ref} className={`max-w-3xl mx-auto ${revealClass}`}>
        <div className="text-center">
          <div className="font-mono text-sm font-bold uppercase tracking-[0.25em] text-brand mb-4">
            FAQ
          </div>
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
