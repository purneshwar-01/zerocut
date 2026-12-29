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
            <h2 className="font-display font-bold text-xl text-[#171410]">1. Service Scope</h2>
            <p>
              ZeroCut is a browser-first AI video editing studio built for talking-head creators and
              podcast / interview shows. Core editing and MP4 export run locally in your browser,
              paired with optional cloud-assisted AI features (speech-to-text, edit planning, motion
              graphics, and stock B-Roll discovery).
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[#2d2922]">
            <h2 className="font-display font-bold text-xl text-[#171410]">
              2. 100% Creator Ownership
            </h2>
            <p>
              You retain <strong>100% ownership and copyright</strong> of your raw footage, audio,
              transcripts, and exported videos. ZeroCut claims no ownership license over your media
              and never uses your content to train AI models. You are responsible for ensuring you
              hold the necessary rights to any footage or custom music you edit.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[#2d2922]">
            <h2 className="font-display font-bold text-xl text-[#171410]">
              3. AI Best-Effort &amp; &ldquo;As-Is&rdquo; Disclaimer
            </h2>
            <p>
              AI-generated cuts, retake detection, captions, virtual camera framing, motion
              graphics, and stock B-Roll suggestions are provided on an{" "}
              <strong>&ldquo;as-is&rdquo; and &ldquo;as-available&rdquo;</strong> best-effort
              basis. Always review your edited timeline and exported MP4 before publishing. ZeroCut
              does not guarantee uninterrupted, error-free, or identical results across every
              browser, codec, or device. Please keep backups of your original source files.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[#2d2922]">
            <h2 className="font-display font-bold text-xl text-[#171410]">
              4. Plans, Billing &amp; Dodo Payments (Merchant of Record)
            </h2>
            <p>
              Paid web subscriptions (<strong>Creator Pro</strong> and <strong>Studio</strong>) are
              processed by <strong>Dodo Payments</strong> (dodopayments.com) as our Merchant of
              Record, handling global taxes/VAT/GST, invoices, cards, UPI, and recurring renewals.
              You may cancel anytime before your next billing cycle; access continues until the end
              of your paid period. See our{" "}
              <Link to="/refund" className="text-[#c63d0d] font-bold underline underline-offset-4">
                Refund Policy
              </Link>{" "}
              and{" "}
              <Link to="/billing" className="text-[#c63d0d] font-bold underline underline-offset-4">
                Payment &amp; Security Center
              </Link>{" "}
              for full details.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[#2d2922]">
            <h2 className="font-display font-bold text-xl text-[#171410]">
              5. Acceptable Use &amp; 18+ Eligibility
            </h2>
            <p>
              You must be at least <strong>18 years old</strong> (or have verifiable parental
              consent where required by law) to use ZeroCut. You agree not to abuse API rate limits,
              automate scraping or attacks, attempt to bypass credit or security controls, or
              process unlawful, abusive, or infringing content.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[#2d2922]">
            <h2 className="font-display font-bold text-xl text-[#171410]">
              6. Limitation of Liability
            </h2>
            <p>
              To the maximum extent permitted by applicable law, ZeroCut is not liable for any
              indirect, incidental, special, consequential, or lost-profit damages arising from your
              use of the service. ZeroCut&apos;s total aggregate liability for any claim shall not
              exceed the total subscription fees actually paid by you to ZeroCut during the{" "}
              <strong>12 months</strong> preceding the claim.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[#2d2922]">
            <h2 className="font-display font-bold text-xl text-[#171410]">
              7. Governing Law &amp; Contact
            </h2>
            <p>
              These Terms are governed by the laws of <strong>India</strong>. Before initiating any
              formal dispute, both parties agree to pursue good-faith informal resolution by
              emailing{" "}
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
