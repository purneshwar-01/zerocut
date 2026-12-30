import { Link } from "react-router-dom";
import LegalFooter from "@/components/LegalFooter";

export default function Refund() {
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
              Billing &amp; Protection
            </div>
            <h1 className="font-display font-extrabold text-3xl md:text-5xl tracking-tight">
              Refund &amp; Cancellation Policy
            </h1>
            <p className="text-sm text-[#5C5850] mt-2 font-mono">
              Last updated: December 29, 2026 · Processed via Dodo Payments (Merchant of Record)
            </p>
          </div>

          <div
            className="rounded-xl border-2 border-[#171410] p-5"
            style={{ backgroundColor: "#171410", color: "#faf7ee" }}
          >
            <div className="font-mono text-[11px] font-bold uppercase tracking-widest text-[#e8a33d] mb-1">
              7-Day Fair Refund Guarantee
            </div>
            <p className="text-sm leading-relaxed text-[#faf7ee]">
              No lock-in contracts, no hidden cancellation traps. Try ZeroCut with confidence —
              cancel anytime, and reach out within <strong>7 days of your initial purchase</strong>{" "}
              if something doesn&apos;t work as expected.
            </p>
          </div>

          <section className="space-y-2 text-sm leading-relaxed text-[#2d2922]">
            <h2 className="font-display font-bold text-xl text-[#171410]">1. Cancel Anytime</h2>
            <p>
              You can cancel your <strong>Creator Pro</strong> or <strong>Studio</strong>{" "}
              subscription anytime before your next renewal date with zero lock-in or exit fees.
              Canceling stops all future charges while keeping your paid access active until the end
              of the current billing period.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[#2d2922]">
            <h2 className="font-display font-bold text-xl text-[#171410]">
              2. 7-Day Fair Refund Window
            </h2>
            <p>
              We offer a transparent <strong>7-day refund window</strong> from the date of your
              initial purchase if:
            </p>
            <ul className="space-y-1.5 list-disc pl-5">
              <li>ZeroCut fails to function properly on your supported modern browser or device.</li>
              <li>Your paid AI credits or exports remain substantially unused.</li>
              <li>You experienced an accidental duplicate charge.</li>
            </ul>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[#2d2922]">
            <h2 className="font-display font-bold text-xl text-[#171410]">
              3. Non-Refundable Cases
            </h2>
            <p>
              Refunds generally do not apply to renewal cycles where paid features were extensively
              used during that billing period, or to accounts suspended for abuse or Terms of
              Service violations. That said, we review every request fairly on a case-by-case basis.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[#2d2922]">
            <h2 className="font-display font-bold text-xl text-[#171410]">
              4. How to Request a Refund
            </h2>
            <p>
              Email{" "}
              <a href="mailto:purneshwar.dev@gmail.com" className="text-[#c63d0d] font-bold underline underline-offset-4">
                purneshwar.dev@gmail.com
              </a>{" "}
              with your registered Google email address and your{" "}
              <strong>Dodo Payments order or invoice ID</strong>.
            </p>
            <ul className="space-y-1.5 list-disc pl-5">
              <li>We reply within <strong>48 hours</strong>.</li>
              <li>
                Approved refunds are returned to your original payment method via{" "}
                <strong>Dodo Payments</strong> in <strong>5–10 business days</strong> (depending on
                your bank or card issuer).
              </li>
            </ul>
          </section>

          <section
            className="rounded-xl border-2 border-[#171410] p-5 text-sm"
            style={{ backgroundColor: "#e7e1cf", color: "#171410" }}
          >
            <div className="font-display font-bold text-base mb-1">
              Please email us before filing a chargeback
            </div>
            <p className="text-[#2d2922] leading-relaxed">
              Bank chargebacks can take weeks to resolve. Reaching out to{" "}
              <a href="mailto:purneshwar.dev@gmail.com" className="text-[#c63d0d] font-bold underline underline-offset-4">
                purneshwar.dev@gmail.com
              </a>{" "}
              first lets us fix any issue or issue your eligible refund immediately.
            </p>
          </section>
        </article>

        <LegalFooter />
      </div>
    </div>
  );
}
