import { Link } from "react-router-dom";

export default function Privacy() {
  return (
    <div className="min-h-screen bg-paper text-ink px-5 py-12">
      <div className="max-w-3xl mx-auto">
        <Link to="/" className="inline-flex items-center gap-2 font-display font-bold text-lg mb-8">
          <img src="/icon.svg" alt="ZeroCut" className="w-7 h-7" />
          Zero<span className="text-brand">Cut</span>
        </Link>

        <article className="card-ink p-8 md:p-10 space-y-6">
          <div>
            <div className="font-mono text-xs font-bold uppercase tracking-widest text-brand mb-2">
              Legal
            </div>
            <h1 className="font-display font-extrabold text-3xl md:text-4xl">Privacy Policy</h1>
            <p className="text-sm text-dune-600 mt-2 font-mono">Last updated: December 2026</p>
          </div>

          <section className="space-y-2 text-sm leading-relaxed text-dune-700">
            <h2 className="font-display font-bold text-lg text-ink">1. Local-First Video Processing</h2>
            <p>
              ZeroCut is designed so your <strong>raw video files never leave your device</strong>.
              Silence detection, waveform rendering, timeline edits, local Whisper transcription,
              IndexedDB project caching, and MP4 exports run directly inside your browser or device.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-dune-700">
            <h2 className="font-display font-bold text-lg text-ink">2. Optional AI Magic Cut (Transient Audio)</h2>
            <p>
              When you explicitly sign in and click <strong>AI Magic Cut</strong>, ZeroCut extracts
              a lightweight 16 kHz mono audio clip (strictly capped at 15 MB) and sends it over TLS
              to our Cloudflare Worker API. It is processed transiently by speech-to-text and LLM
              providers solely to return your transcript, retake/filler flags, captions, hook, and
              copy pack. ZeroCut does not permanently store your audio files.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-dune-700">
            <h2 className="font-display font-bold text-lg text-ink">3. Accounts, Credits &amp; Storage</h2>
            <p>
              Guest users need no account. If you sign in with Google (via Supabase Auth), we store
              your email, display name, avatar URL, plan tier, credit balance, optional project
              metadata (never video files), and non-sensitive usage audit logs (action, provider,
              duration, credits used, status). Optional BYOK provider keys stay solely in your
              browser&apos;s <code className="font-mono">localStorage</code> and are never logged.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-dune-700">
            <h2 className="font-display font-bold text-lg text-ink">4. Analytics &amp; Crash Reporting</h2>
            <p>
              We collect only 5 privacy-safe, cookie-free funnel events (<code className="font-mono">visited</code>,{" "}
              <code className="font-mono">uploaded_video</code>, <code className="font-mono">generated_preview</code>,{" "}
              <code className="font-mono">clicked_export</code>, <code className="font-mono">hit_paywall</code>)
              with no personally identifiable information. Crash reporting is optional and disabled
              unless a DSN is configured.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-dune-700">
            <h2 className="font-display font-bold text-lg text-ink">5. Your Deletion Rights</h2>
            <p>
              You can permanently delete your account, profile, credits, usage logs, project
              metadata, and local IndexedDB cache anytime inside Studio Settings or on our public{" "}
              <Link to="/delete-account" className="text-brand font-semibold underline underline-offset-4">
                Delete Account
              </Link>{" "}
              page.
            </p>
          </section>
        </article>
      </div>
    </div>
  );
}
