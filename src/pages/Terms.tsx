import { Link } from "react-router-dom";

export default function Terms() {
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
            <h1 className="font-display font-extrabold text-3xl md:text-4xl">Terms of Service</h1>
            <p className="text-sm text-dune-600 mt-2 font-mono">Last updated: December 2026</p>
          </div>

          <section className="space-y-2 text-sm leading-relaxed text-dune-700">
            <h2 className="font-display font-bold text-lg text-ink">1. Service Description</h2>
            <p>
              ZeroCut provides browser-native video editing tools (silence cutting, local
              transcription, captions, audio polish, and MP4 export) free on-device, plus optional
              cloud-assisted AI Magic Cut credits and Pro subscriptions.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-dune-700">
            <h2 className="font-display font-bold text-lg text-ink">2. Your Content</h2>
            <p>
              You retain 100% ownership and rights to your videos, audio, transcripts, and exported
              files. You are responsible for ensuring you have rights to any media or custom music
              tracks you process with ZeroCut.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-dune-700">
            <h2 className="font-display font-bold text-lg text-ink">3. Credits, Billing &amp; Refunds</h2>
            <p>
              AI Magic Cut credits are deducted atomically only after audio validation and are
              automatically refunded if all AI providers fail. Pro subscriptions on web are billed
              via Razorpay or LemonSqueezy, and on Android strictly via Google Play Billing.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-dune-700">
            <h2 className="font-display font-bold text-lg text-ink">4. Acceptable Use</h2>
            <p>
              Do not abuse rate limits, attempt to bypass credit controls, upload unlawful audio,
              or interfere with the availability of ZeroCut&apos;s API.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-dune-700">
            <h2 className="font-display font-bold text-lg text-ink">5. Warranty Disclaimer</h2>
            <p>
              ZeroCut is provided &ldquo;as is&rdquo; without warranties of any kind. Always keep
              backups of original raw footage before discarding source files.
            </p>
          </section>
        </article>
      </div>
    </div>
  );
}
