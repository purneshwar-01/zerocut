import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/lib/auth";
import { isNativeAndroid } from "@/lib/nativeBridge";
import { useReveal } from "./useReveal";

/* ZeroCut V2.6.1 US-First Pricing Section:
   - Explicit solid dark/light surfaces (zero .card-ink override collision!)
   - USD default / INR toggle + Monthly / Annual (Save 25%) toggle
   - Strictly hidden inside Capacitor Android native app for Play Store compliance */

type Currency = "USD" | "INR";
type Cycle = "monthly" | "annual";

export default function Pricing() {
  const { user, configured, signInWithGoogle } = useAuth();
  const [currency, setCurrency] = useState<Currency>("USD");
  const [cycle, setCycle] = useState<Cycle>("monthly");
  const { ref, revealClass } = useReveal<HTMLDivElement>();

  if (isNativeAndroid()) return null;

  const isAnnual = cycle === "annual";
  const proPrice =
    currency === "USD" ? (isAnnual ? "$22" : "$29") : isAnnual ? "₹375" : "₹499";
  const studioPrice =
    currency === "USD" ? (isAnnual ? "$59" : "$79") : isAnnual ? "₹1,499" : "₹1,999";
  const starterPrice = currency === "USD" ? "$0" : "₹0";

  const handleCta = () => {
    if (!user && configured) {
      void signInWithGoogle("/studio");
    }
  };

  const renderCta = (label: string, variant: "light" | "accent") => {
    const cls =
      variant === "accent"
        ? "mt-7 w-full rounded-xl bg-[#ff5a1f] text-[#171410] border-2 border-[#ff5a1f] py-3 text-center font-display font-extrabold text-sm hover:brightness-110 transition-all block"
        : "mt-7 w-full rounded-xl bg-[#faf7ee] text-[#171410] border-2 border-[#171410] py-3 text-center font-display font-extrabold text-sm shadow-[3px_3px_0_0_#171410] hover:-translate-y-0.5 transition-transform block";

    if (user || !configured) {
      return (
        <Link to="/studio" className={cls}>
          {label}
        </Link>
      );
    }
    return (
      <button type="button" onClick={handleCta} className={cls}>
        {label}
      </button>
    );
  };

  return (
    <section id="pricing" className="py-24 px-5 bg-sand border-y-2 border-ink">
      <div ref={ref} className={`max-w-6xl mx-auto ${revealClass}`}>
        <div className="text-center">
          <div className="font-mono text-sm font-bold uppercase tracking-[0.25em] text-brand mb-4">
            Pricing
          </div>
          <h2 className="font-display font-extrabold tracking-tight leading-[1.02] text-4xl md:text-6xl text-[#171410]">
            Ship studio edits.
            <br />
            <span className="text-dune-600">Without the agency invoice.</span>
          </h2>

          {/* Currency & Billing Toggles */}
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <div
              className="inline-flex rounded-xl border-2 border-[#171410] bg-[#faf7ee] p-1"
              role="group"
              aria-label="Billing cycle"
            >
              <button
                type="button"
                onClick={() => setCycle("monthly")}
                aria-pressed={cycle === "monthly"}
                className={`px-3.5 py-1.5 rounded-lg font-mono text-xs font-bold transition-colors ${
                  cycle === "monthly" ? "bg-[#171410] text-[#faf7ee]" : "text-[#5C5850] hover:text-[#171410]"
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setCycle("annual")}
                aria-pressed={cycle === "annual"}
                className={`px-3.5 py-1.5 rounded-lg font-mono text-xs font-bold transition-colors flex items-center gap-1.5 ${
                  cycle === "annual" ? "bg-[#171410] text-[#faf7ee]" : "text-[#5C5850] hover:text-[#171410]"
                }`}
              >
                Annual
                <span className="rounded px-1.5 py-0.5 text-[9px] bg-[#ff5a1f] text-[#171410] font-bold">
                  -25%
                </span>
              </button>
            </div>

            <div
              className="inline-flex rounded-xl border-2 border-[#171410] bg-[#faf7ee] p-1"
              role="group"
              aria-label="Display currency"
            >
              {(["USD", "INR"] as Currency[]).map((cur) => (
                <button
                  key={cur}
                  type="button"
                  onClick={() => setCurrency(cur)}
                  aria-pressed={currency === cur}
                  className={`px-3 py-1.5 rounded-lg font-mono text-xs font-bold transition-colors ${
                    currency === cur ? "bg-[#171410] text-[#faf7ee]" : "text-[#5C5850] hover:text-[#171410]"
                  }`}
                >
                  {cur}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-12 grid md:grid-cols-3 gap-6 items-stretch">
          {/* Tier 1 — Starter */}
          <div
            className="rounded-2xl border-2 border-[#171410] p-7 flex flex-col shadow-[5px_5px_0_0_#171410]"
            style={{ backgroundColor: "#faf7ee", color: "#171410" }}
          >
            <div className="font-mono text-xs font-bold uppercase tracking-widest text-[#5C5850]">
              Starter
            </div>
            <div className="font-display font-extrabold text-5xl mt-3 text-[#171410]">
              {starterPrice}
              <span className="text-sm font-mono font-semibold text-[#5C5850] ml-1.5">forever</span>
            </div>
            <p className="text-xs text-[#5C5850] mt-2">Try the full AI Director risk-free.</p>
            <ul className="mt-6 space-y-2.5 text-sm text-[#2d2922] flex-1">
              <li className="flex gap-2"><span className="text-[#43a55c] font-bold">✓</span><span>1 Free full AI Auto-Edit on sign-in</span></li>
              <li className="flex gap-2"><span className="text-[#43a55c] font-bold">✓</span><span>Up to 3 min videos · 720p @ 30fps MP4</span></li>
              <li className="flex gap-2"><span className="text-[#43a55c] font-bold">✓</span><span>Full timeline, manual cuts &amp; live preview</span></li>
              <li className="flex gap-2"><span className="text-[#857a63] font-bold">•</span><span>Subtle ZeroCut corner watermark</span></li>
            </ul>
            {renderCta("Start Editing Free →", "light")}
          </div>

          {/* Tier 2 — Creator Pro (EXPLICIT DARK INK #171410 + CREAM #faf7ee — ZERO CONTRAST BUG!) */}
          <div
            className="rounded-2xl border-2 border-[#171410] p-7 flex flex-col shadow-[7px_7px_0_0_#c63d0d] md:-translate-y-2"
            style={{ backgroundColor: "#171410", color: "#faf7ee" }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs font-bold uppercase tracking-widest text-[#ff5a1f]">
                Creator Pro
              </span>
              <span className="px-2.5 py-0.5 rounded-md bg-[#ff5a1f] text-[#171410] font-mono text-[10px] font-bold uppercase tracking-wider">
                Most Popular
              </span>
            </div>
            <div className="font-display font-extrabold text-5xl mt-3 text-[#faf7ee]">
              {proPrice}
              <span className="text-sm font-mono font-semibold text-[#c2b8a3] ml-1">/mo</span>
            </div>
            <p className="text-xs font-mono text-[#e8a33d] mt-1.5">
              {isAnnual ? "Billed annually · Save 25%" : "Switch to annual & save 25%"}
            </p>
            <ul className="mt-6 space-y-2.5 text-sm text-[#faf7ee] flex-1">
              <li className="flex gap-2"><span className="text-[#43a55c] font-bold">✓</span><span><strong>Unlimited</strong> Reels &amp; Podcasts (up to 30 min · 60 AI edits/mo)</span></li>
              <li className="flex gap-2"><span className="text-[#43a55c] font-bold">✓</span><span><strong>Virtual 3-Cam (1.95×)</strong> active-speaker switching</span></li>
              <li className="flex gap-2"><span className="text-[#43a55c] font-bold">✓</span><span><strong>2-Engine Surgical Cuts</strong> (Silence + True Retake)</span></li>
              <li className="flex gap-2"><span className="text-[#43a55c] font-bold">✓</span><span><strong>Editorial Motion Graphics</strong> (Charts, Waves, Slide-Ins &amp; 4 Palettes)</span></li>
              <li className="flex gap-2"><span className="text-[#43a55c] font-bold">✓</span><span><strong>15 Kinetic &amp; Hierarchy Captions</strong> (English + Hinglish)</span></li>
              <li className="flex gap-2"><span className="text-[#43a55c] font-bold">✓</span><span><strong>Auto Pexels &amp; Pixabay B-Roll</strong> + 6 Auto-Effects</span></li>
              <li className="flex gap-2"><span className="text-[#43a55c] font-bold">✓</span><span><strong>1080p &amp; 4K @ 60fps</strong> MP4 · <strong>Zero Watermark</strong></span></li>
            </ul>
            {renderCta("Unlock Creator Pro →", "accent")}
          </div>

          {/* Tier 3 — Studio */}
          <div
            className="rounded-2xl border-2 border-[#171410] p-7 flex flex-col shadow-[5px_5px_0_0_#171410]"
            style={{ backgroundColor: "#faf7ee", color: "#171410" }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs font-bold uppercase tracking-widest text-[#c63d0d]">
                Studio
              </span>
              <span className="px-2 py-0.5 rounded-md bg-[#e7e1cf] text-[#171410] border border-[#171410] font-mono text-[9px] font-bold uppercase">
                Agencies &amp; Shows
              </span>
            </div>
            <div className="font-display font-extrabold text-5xl mt-3 text-[#171410]">
              {studioPrice}
              <span className="text-sm font-mono font-semibold text-[#5C5850] ml-1">/mo</span>
            </div>
            <p className="text-xs font-mono text-[#5C5850] mt-1.5">
              {isAnnual ? "Billed annually · Save 25%" : "Built for daily shows & client teams"}
            </p>
            <ul className="mt-6 space-y-2.5 text-sm text-[#2d2922] flex-1">
              <li className="flex gap-2"><span className="text-[#43a55c] font-bold">✓</span><span>Everything in <strong>Creator Pro</strong></span></li>
              <li className="flex gap-2"><span className="text-[#43a55c] font-bold">✓</span><span><strong>200 AI edits/mo</strong> for client &amp; channel rosters</span></li>
              <li className="flex gap-2"><span className="text-[#43a55c] font-bold">✓</span><span><strong>Custom Brand Accent &amp; Palette</strong> presets per client</span></li>
              <li className="flex gap-2"><span className="text-[#43a55c] font-bold">✓</span><span><strong>Priority multi-provider AI routing</strong></span></li>
              <li className="flex gap-2"><span className="text-[#43a55c] font-bold">✓</span><span>Full commercial &amp; client publishing rights</span></li>
              <li className="flex gap-2"><span className="text-[#43a55c] font-bold">✓</span><span>Priority feature requests &amp; direct support</span></li>
            </ul>
            {renderCta("Go Studio Unlimited →", "light")}
          </div>
        </div>

        {/* Crisp Trust & Consent Bar */}
        <p className="mt-9 text-center font-mono text-xs text-[#5C5850]">
          No credit card required to start · Cancel anytime · 100% private browser export
        </p>
        <p className="mt-3 text-center text-xs text-[#5C5850] leading-relaxed">
          <Link to="/billing" className="font-semibold text-[#171410] underline underline-offset-4 hover:text-[#c63d0d]">
            Secure checkout via Dodo Payments
          </Link>
          . By continuing, you agree to our{" "}
          <Link to="/terms" className="font-semibold text-[#171410] underline underline-offset-4 hover:text-[#c63d0d]">
            Terms
          </Link>
          ,{" "}
          <Link to="/privacy" className="font-semibold text-[#171410] underline underline-offset-4 hover:text-[#c63d0d]">
            Privacy Policy
          </Link>
          , and{" "}
          <Link to="/refund" className="font-semibold text-[#171410] underline underline-offset-4 hover:text-[#c63d0d]">
            7-Day Refund Policy
          </Link>
          .
        </p>
      </div>
    </section>
  );
}
