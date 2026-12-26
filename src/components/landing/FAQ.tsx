"use client";

import { useState } from "react";
import { getPricingCopy } from "@/lib/locale";

export default function FAQ() {
  const pricing = getPricingCopy();

  const QA: [string, string][] = [
    [
      "What do I get for free?",
      `Signing in with Google unlocks ZeroCut Studio with 3 free AI Magic Cuts (no credit card required), including retake and filler removal, kinetic multilingual captions, auto punch-in zooms, 3s hook banner, Studio Audio polish, and your ready-to-post Copy Pack. Pro is ${pricing.proMonthly} for 100 AI cuts/month and watermark-free 1080p/4K exports.`,
    ],
    [
      "Does my raw video get uploaded?",
      "No. Your raw footage stays private on your device. Only a lightweight audio track is processed briefly when you run AI Magic Cut to detect retakes, fillers, and word timings — you never have to upload gigabytes of video.",
    ],
    [
      "Why do I need to sign in with Google?",
      "Sign-in keeps your free AI Magic Cut credit balance secure, protects your account, and lets you manage or delete your data anytime.",
    ],
    [
      "Does ZeroCut support multiple languages?",
      "Yes. ZeroCut supports multilingual creators with accurate word-level transcription, smart filler detection, and crisp kinetic captions rendered cleanly in both preview and final MP4 exports.",
    ],
    [
      "Which browsers work best?",
      "Chrome, Edge, and modern Chromium browsers give the fastest editing and export experience. ZeroCut works across every modern desktop and mobile browser.",
    ],
    [
      "What video lengths and resolutions are supported?",
      "Shorts, Reels, talking heads, and podcasts up to 4K are supported. On mobile devices, 1–5 minute clips export fastest (up to 10 min); desktops smoothly handle up to 20 minutes with 4K on Pro.",
    ],
    [
      "Can I delete my account and data?",
      "Yes — permanently and instantly. Open your avatar menu and choose Delete account anytime to erase your cloud account, credits, and saved projects.",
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
