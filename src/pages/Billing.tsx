import { Link } from "react-router-dom";
import LegalFooter from "@/components/LegalFooter";
import { isNativeAndroid } from "@/lib/nativeBridge";

const TRUST_PILLARS = [
  [
    "01",
    "Encrypted Checkout by Dodo Payments (MoR)",
    "All global card and India UPI payments run through Dodo Payments' PCI-DSS compliant hosted checkout. ZeroCut never collects, sees, or stores card numbers, CVV, or bank credentials.",
  ],
  [
    "02",
    "Global Tax & Clean Invoices",
    "As our Merchant of Record, Dodo Payments automatically calculates applicable GST, VAT, or Sales Tax and emails a proper tax invoice for every payment.",
  ],
  [
    "03",
    "Local-First Video Privacy",
    "Your raw video files stay 100% inside your browser. Only compact transient audio and transcript text touch AI sub-processors during editing.",
  ],
  [
    "04",
    "Zero-Friction Cancel & 7-Day Fair Refund",
    "Cancel anytime with no hidden fees. Protected by a transparent 7-day fair refund window on initial purchases and fast email support.",
  ],
];

export default function Billing() {
  const androidNative = isNativeAndroid();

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

        <div
          className="rounded-2xl border-2 border-[#171410] p-7 md:p-10 space-y-8 shadow-[6px_6px_0_0_#171410]"
          style={{ backgroundColor: "#faf7ee", color: "#171410" }}
        >
          <div>
            <div className="font-mono text-xs font-bold uppercase tracking-widest text-[#ff5a1f] mb-2">
              Trust Center
            </div>
            <h1 className="font-display font-extrabold text-3xl md:text-5xl tracking-tight">
              Payment, Billing &amp; Security
            </h1>
            <p className="text-sm text-[#5C5850] mt-2 leading-relaxed max-w-2xl">
              Clear, creator-first payment protection backed by{" "}
              <strong>Dodo Payments</strong> (Merchant of Record) and ZeroCut&apos;s local-first
              browser architecture.
            </p>
          </div>

          {/* 4 Trust Pillars */}
          <div className="grid sm:grid-cols-2 gap-4">
            {TRUST_PILLARS.map(([num, title, desc]) => (
              <div
                key={num}
                className="rounded-xl border-2 border-[#171410] p-5 flex flex-col gap-2"
                style={{ backgroundColor: "#f2eee3", color: "#171410" }}
              >
                <span className="self-start font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-[#171410] text-[#faf7ee]">
                  {num}
                </span>
                <h2 className="font-display font-bold text-lg text-[#171410] leading-snug">
                  {title}
                </h2>
                <p className="text-xs md:text-sm text-[#2d2922] leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>

          {/* Policy Quick Links */}
          <div className="flex flex-wrap gap-2.5 text-xs font-mono font-bold">
            <Link to="/refund" className="rounded-lg border-2 border-[#171410] bg-[#faf7ee] px-3.5 py-2 hover:bg-[#e7e1cf]">
              Refund Policy →
            </Link>
            <Link to="/terms" className="rounded-lg border-2 border-[#171410] bg-[#faf7ee] px-3.5 py-2 hover:bg-[#e7e1cf]">
              Terms of Service →
            </Link>
            <Link to="/privacy" className="rounded-lg border-2 border-[#171410] bg-[#faf7ee] px-3.5 py-2 hover:bg-[#e7e1cf]">
              Privacy Policy →
            </Link>
            <Link to="/delete-account" className="rounded-lg border-2 border-[#171410] bg-[#faf7ee] px-3.5 py-2 hover:bg-[#e7e1cf]">
              Delete Account →
            </Link>
          </div>

          {/* Transparent Plan Summary (strict Android Play Store compliance) */}
          {androidNative ? (
            <div
              className="rounded-xl border-2 border-[#171410] p-5 text-sm"
              style={{ backgroundColor: "#e7e1cf", color: "#171410" }}
            >
              <h2 className="font-display font-bold text-lg mb-1">Account &amp; Billing on Android</h2>
              <p className="text-[#2d2922] leading-relaxed">
                Subscriptions inside the ZeroCut Android app are managed directly through your
                Google Play account settings. For account questions, email{" "}
                <a href="mailto:purneshwar.dev@gmail.com" className="text-[#c63d0d] font-bold underline underline-offset-4">
                  purneshwar.dev@gmail.com
                </a>
                .
              </p>
            </div>
          ) : (
            <section className="space-y-3">
              <h2 className="font-display font-bold text-xl text-[#171410]">
                Transparent Plan Summary
              </h2>
              <div className="grid sm:grid-cols-3 gap-4">
                <div className="rounded-xl border-2 border-[#171410] p-4" style={{ backgroundColor: "#faf7ee" }}>
                  <div className="font-mono text-[10px] font-bold uppercase text-[#5C5850]">Starter</div>
                  <div className="font-display font-extrabold text-2xl mt-1">$0 <span className="text-xs font-mono text-[#5C5850]">/ ₹0</span></div>
                  <p className="text-xs text-[#2d2922] mt-1.5">1 Free AI Edit · Up to 3 min · 720p @ 30fps MP4</p>
                </div>
                <div className="rounded-xl border-2 border-[#171410] p-4" style={{ backgroundColor: "#171410", color: "#faf7ee" }}>
                  <div className="font-mono text-[10px] font-bold uppercase text-[#ff5a1f]">Creator Pro</div>
                  <div className="font-display font-extrabold text-2xl mt-1">$29<span className="text-xs font-mono text-[#c2b8a3]">/mo</span></div>
                  <p className="text-[11px] font-mono text-[#e8a33d] mt-0.5">$22/mo annual · ₹499/mo (₹375 annual)</p>
                  <p className="text-xs text-[#faf7ee]/90 mt-1.5">60 AI edits/mo · 4K 60fps · Zero Watermark</p>
                </div>
                <div className="rounded-xl border-2 border-[#171410] p-4" style={{ backgroundColor: "#faf7ee" }}>
                  <div className="font-mono text-[10px] font-bold uppercase text-[#c63d0d]">Studio</div>
                  <div className="font-display font-extrabold text-2xl mt-1">$79<span className="text-xs font-mono text-[#5C5850]">/mo</span></div>
                  <p className="text-[11px] font-mono text-[#5C5850] mt-0.5">$59/mo annual · ₹1,999/mo (₹1,499 annual)</p>
                  <p className="text-xs text-[#2d2922] mt-1.5">200 AI edits/mo · Brand presets · Priority routing</p>
                </div>
              </div>
              <div className="pt-1">
                <Link
                  to="/studio"
                  className="inline-block rounded-xl bg-[#ff5a1f] text-[#171410] border-2 border-[#171410] px-5 py-2.5 font-display font-extrabold text-sm shadow-[3px_3px_0_0_#171410] hover:-translate-y-0.5 transition-transform"
                >
                  Open Studio →
                </Link>
              </div>
            </section>
          )}

          {/* Billing & Security Support Box */}
          <section
            className="rounded-xl border-2 border-[#171410] p-5 space-y-1.5 text-sm"
            style={{ backgroundColor: "#e7e1cf", color: "#171410" }}
          >
            <h2 className="font-display font-bold text-lg text-[#171410]">
              Billing &amp; Security Support
            </h2>
            <p className="text-[#2d2922]">
              Need an invoice copy, refund assistance, or want to report a security concern? Email us
              anytime:
            </p>
            <p className="font-mono font-bold">
              <a href="mailto:purneshwar.dev@gmail.com" className="text-[#c63d0d] underline underline-offset-4">
                purneshwar.dev@gmail.com
              </a>
            </p>
            <p className="text-xs font-mono text-[#5C5850]">
              Response commitment: within 48 hours.
            </p>
          </section>
        </div>

        <LegalFooter />
      </div>
    </div>
  );
}
