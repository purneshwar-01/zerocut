"use client";

import { useState } from "react";
import { getPricingCopy } from "@/lib/locale";

export default function FAQ() {
  const pricing = getPricingCopy();

  const QA: [string, string][] = [
    [
      "What do I get for free?",
      `Signing in with Google unlocks ZeroCut Studio with 3 free AI Magic Cuts (no credit card required), including retake/filler removal, EN/HI/Hinglish kinetic captions, auto punch-in zooms, 3s hook banner, Audio Studio polish, and your Copy Pack. Local silence editing and MP4 exports stay free; Pro is ${pricing.proMonthly} for 100 AI cuts/month and watermark-free 1080p/4K exports.`,
    ],
    [
      "Does my video file get uploaded?",
      "No. Your raw video file stays on your device. Only when you run AI Magic Cut does ZeroCut extract a compact 16 kHz mono audio clip (max 15 MB) for transient transcription and edit planning. Rendering, captions, audio mixing, and MP4 export run 100% locally in your browser.",
    ],
    [
      "Why do I need to sign in with Google?",
      "Sign-in keeps your free AI Magic Cut credit balance secure, prevents abuse, and lets you manage or delete your account and data anytime.",
    ],
    [
      "Does ZeroCut support Hindi and Hinglish?",
      "Yes. AI Magic Cut transcribes English, Hindi, and Hinglish with word-level timestamps, flags both English fillers (um, uh, like, you know) and Hinglish fillers (matlab, toh na, basically, arre), and renders Devanagari cleanly in preview and exported MP4s.",
    ],
    [
      "Which browsers work best?",
      "Chrome, Edge, and modern Chromium browsers unlock hardware-accelerated WebCodecs MP4 export (30fps CFR) for the fastest renders. Other modern browsers automatically fall back to our built-in ffmpeg.wasm exporter.",
    ],
    [
      "How long can my videos be?",
      "On mobile or ≤4 GB RAM devices, local export is capped at 1080p / 10 min (1–5 min clips run best) to prevent tab crashes or overheating. Desktops with ≥8 GB RAM handle up to 20 min smoothly (with 4K on Pro).",
    ],
    [
      "Can I delete my account and data?",
      "Yes — permanently and instantly. Open Settings → Danger Zone inside Studio, or visit our public Delete Account page anytime to erase your cloud account, credits, and local browser projects.",
    ],
  ];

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
