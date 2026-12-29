import { Link } from "react-router-dom";
import LegalFooter from "@/components/LegalFooter";

export default function Terms() {
  return (
    <div className="min-h-screen bg-paper text-ink px-5 py-12">
      <div className="max-w-4xl mx-auto">
        <div className="flex items-center justify-between gap-4 mb-8">
          <Link to="/" className="inline-flex items-center gap-2 font-display font-bold text-lg">
            <img src="/icon.svg" alt="ZeroCut" className="w-7 h-7" />
            Zero<span className="text-brand">Cut</span>
          </Link>
          <Link to="/" className="font-mono text-xs font-bold uppercase tracking-wider text-dune-600 hover:text-ink underline underline-offset-4">
            ← Back to Home
          </Link>
        </div>

        <article
          className="rounded-2xl border-2 border-[#171410] p-7 md:p-10 space-y-7 shadow-[6px_6px_0_0_#171410]"
          style={{ backgroundColor: "#faf7ee", color: "#171410" }}
        >
          <div>
            <div className="font-mono text-xs font-bold uppercase tracking-widest text-[#ff5a1f] mb-2">
              Legal
            </div>
            <h1 className="font-display font-extrabold text-3xl md:text-5xl tracking-tight">
              Terms of Service
            </h1>
            <p className="text-sm text-[#5C5850] mt-2 font-mono">
              Last updated: December 29, 2026 · ZeroCut (https://zerocut.purneshwar-dev.workers.dev)
            </p>
          </div>

          <section className="space-y-2 text-sm leading-relaxed text-[#2d2922]">
            <h2 className="font-display font-bold text-xl text-[#171410]">
              1. Free Local Browser Tool
            </h2>
            <p>
              ZeroCut is a <strong>100% free forever, no-account</strong> browser-based video editor.
              All transcription, editing, motion graphics, and MP4 exports run locally on your own
              device. There are no paid tiers, credit limits, or subscriptions.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[#2d2922]">
            <h2 className="font-display font-bold text-xl text-[#171410]">
              2. 100% Creator Ownership
            </h2>
            <p>
              You retain <strong>100% ownership and copyright</strong> of your raw footage, audio,
              transcripts, and exported videos. You are responsible for ensuring you hold the rights
              to any videos, images, or music you process with ZeroCut.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[#2d2922]">
            <h2 className="font-display font-bold text-xl text-[#171410]">
              3. Provided &ldquo;As-Is&rdquo;
            </h2>
            <p>
              ZeroCut and its on-device AI features (Whisper speech-to-text, silence/retake cutting,
              Virtual 3-Cam, motion graphics, and MP4 export) are provided{" "}
              <strong>&ldquo;as-is&rdquo; and &ldquo;as-available&rdquo;</strong> without warranties
              of any kind. Always review your exported videos before publishing and keep backups of
              original source files.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[#2d2922]">
            <h2 className="font-display font-bold text-xl text-[#171410]">
              4. Governing Law &amp; Contact
            </h2>
            <p>
              These Terms are governed by the laws of <strong>India</strong>. For questions or
              feedback, email{" "}
              <a href="mailto:purneshwar.dev@gmail.com" className="text-[#c63d0d] font-bold underline underline-offset-4">
                purneshwar.dev@gmail.com
              </a>
              .
            </p>
          </section>
        </article>

        <LegalFooter />
      </div>
    </div>
  );
}
