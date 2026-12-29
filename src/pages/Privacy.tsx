import { Link } from "react-router-dom";
import LegalFooter from "@/components/LegalFooter";

export default function Privacy() {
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
              Privacy · Zero-Data-Collection Architecture
            </div>
            <h1 className="font-display font-extrabold text-3xl md:text-5xl tracking-tight">
              Privacy Policy
            </h1>
            <p className="text-sm text-[#5C5850] mt-2 font-mono">
              Last updated: December 29, 2026 · ZeroCut (https://zerocut.purneshwar-dev.workers.dev)
            </p>
          </div>

          <div
            className="rounded-xl border-2 border-[#171410] p-5 space-y-1.5"
            style={{ backgroundColor: "#171410", color: "#faf7ee" }}
          >
            <div className="font-mono text-[11px] font-bold uppercase tracking-widest text-[#43a55c]">
              100% On-Device · Zero Servers · Zero Accounts
            </div>
            <p className="text-sm leading-relaxed text-[#faf7ee]">
              ZeroCut has <strong>no accounts, no database, no payment gateway, and no cloud AI
              servers</strong>. Your video files, audio tracks, transcripts, captions, and exports
              are processed completely inside your browser and <strong>never leave your device</strong>.
            </p>
          </div>

          <section className="space-y-2 text-sm leading-relaxed text-[#2d2922]">
            <h2 className="font-display font-bold text-xl text-[#171410]">
              1. Zero Personal Data Collected
            </h2>
            <p>
              We do not ask for your name, email address, phone number, Google account, or payment
              information. ZeroCut does not run ad trackers, cross-site cookies, or behavioral
              analytics.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[#2d2922]">
            <h2 className="font-display font-bold text-xl text-[#171410]">
              2. Local Browser Storage &amp; AI Model Caching
            </h2>
            <p>
              Your recent project edits and transcript caches are stored strictly inside your own
              browser&apos;s IndexedDB and Cache API. Clearing your browser&apos;s site data removes
              them immediately and permanently.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[#2d2922]">
            <h2 className="font-display font-bold text-xl text-[#171410]">
              3. Open-Source AI Model Downloads (Hugging Face CDN)
            </h2>
            <p>
              The first time you run on-device speech-to-text, your browser downloads the quantized
              open-source Whisper model files from the public <strong>Hugging Face CDN</strong> (and
              MediaPipe vision models from <strong>jsDelivr / Google Storage</strong> for Virtual
              3-Cam and Spotlight cutouts). These files are cached locally in your browser so
              ZeroCut works offline afterward. Zero user video or audio is ever transmitted to those
              CDNs.
            </p>
          </section>

          <section
            className="rounded-xl border-2 border-[#171410] p-5 space-y-1.5 text-sm"
            style={{ backgroundColor: "#e7e1cf", color: "#171410" }}
          >
            <h2 className="font-display font-bold text-lg text-[#171410]">Contact</h2>
            <p className="text-[#2d2922]">
              Questions about privacy or ZeroCut? Email us anytime at{" "}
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
