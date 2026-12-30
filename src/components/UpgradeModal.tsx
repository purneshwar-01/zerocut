import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { isNativeAndroid, purchasePlaySubscription, type PlaySubscriptionSku } from "@/lib/nativeBridge";
import { trackEvent } from "@/lib/analytics";

/* Paper & Ink 3-tier Upgrade Modal synced 1:1 with Landing Pricing (Starter / Creator Pro / Studio).
   STRICT PLAY STORE COMPLIANCE: hides external web checkout when isNativeAndroid() is true. */

type Currency = "USD" | "INR";
type Cycle = "monthly" | "annual";

export default function UpgradeModal({
  open,
  reason,
  onClose,
}: {
  open: boolean;
  reason?: string;
  onClose: () => void;
}) {
  const [playBusy, setPlayBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [currency, setCurrency] = useState<Currency>("USD");
  const [cycle, setCycle] = useState<Cycle>("monthly");
  const androidNative = isNativeAndroid();

  const razorpayUrl = (import.meta.env.VITE_RAZORPAY_PAYMENT_LINK as string | undefined)?.trim();
  const lemonUrl = (import.meta.env.VITE_LEMONSQUEEZY_CHECKOUT_URL as string | undefined)?.trim();

  useEffect(() => {
    if (!open) return;
    setStatusMsg("");
    trackEvent("hit_paywall", { reason: reason ?? "upgrade_modal", platform: androidNative ? "android" : "web" });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, reason, androidNative, onClose]);

  if (!open) return null;

  const isAnnual = cycle === "annual";
  const proPrice =
    currency === "USD" ? (isAnnual ? "$22" : "$29") : isAnnual ? "₹375" : "₹499";
  const studioPrice =
    currency === "USD" ? (isAnnual ? "$59" : "$79") : isAnnual ? "₹1,499" : "₹1,999";

  const handlePlaySubscribe = async (sku: PlaySubscriptionSku) => {
    setPlayBusy(true);
    setStatusMsg("");
    const res = await purchasePlaySubscription(sku);
    setPlayBusy(false);
    if (res.ok) {
      setStatusMsg("Subscription active — verifying with Google Play…");
    } else if (!res.cancelled) {
      setStatusMsg(res.error ?? "Google Play Billing is unavailable right now.");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="zerocut-upgrade-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl rounded-2xl border-2 border-[#3a3427] p-6 my-auto"
        style={{ backgroundColor: "#1e1b15", color: "#faf7ee" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 mb-4">
          <div>
            <span className="inline-block bg-[#e8a33d] text-[#171410] font-mono text-[10px] font-bold uppercase tracking-widest px-2.5 py-0.5 rounded-md mb-2">
              ZeroCut Plans
            </span>
            <h2 id="zerocut-upgrade-title" className="font-display font-extrabold text-2xl leading-tight text-[#faf7ee]">
              Edit faster. Export in 4K. Keep your brand clean.
            </h2>
            {reason && <p className="text-xs text-[#e8a33d] mt-1">{reason}</p>}
          </div>
          <button
            onClick={onClose}
            aria-label="Close upgrade modal"
            className="chip rounded-lg w-8 h-8 grid place-items-center text-sm hover:border-accent shrink-0"
          >
            ✕
          </button>
        </div>

        {/* USD/INR + Monthly/Annual Toggles (Web only) */}
        {!androidNative && (
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <div className="inline-flex rounded-lg border border-[#3a3427] bg-[#171410] p-0.5">
              <button
                type="button"
                onClick={() => setCycle("monthly")}
                className={`px-2.5 py-1 rounded text-[11px] font-mono font-bold ${
                  cycle === "monthly" ? "bg-[#faf7ee] text-[#171410]" : "text-[#c2b8a3]"
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setCycle("annual")}
                className={`px-2.5 py-1 rounded text-[11px] font-mono font-bold ${
                  cycle === "annual" ? "bg-[#faf7ee] text-[#171410]" : "text-[#c2b8a3]"
                }`}
              >
                Annual -25%
              </button>
            </div>
            <div className="inline-flex rounded-lg border border-[#3a3427] bg-[#171410] p-0.5">
              {(["USD", "INR"] as Currency[]).map((cur) => (
                <button
                  key={cur}
                  type="button"
                  onClick={() => setCurrency(cur)}
                  className={`px-2.5 py-1 rounded text-[11px] font-mono font-bold ${
                    currency === cur ? "bg-[#faf7ee] text-[#171410]" : "text-[#c2b8a3]"
                  }`}
                >
                  {cur}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Starter / Creator Pro / Studio */}
        <div className="grid md:grid-cols-3 gap-3 mb-5">
          <div
            className="rounded-xl border border-[#3a3427] p-4 flex flex-col"
            style={{ backgroundColor: "#171410", color: "#faf7ee" }}
          >
            <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#c2b8a3]">Starter</div>
            <div className="font-display font-extrabold text-2xl mt-1">
              {currency === "USD" ? "$0" : "₹0"}{" "}
              <span className="text-xs font-mono text-[#857a63]">forever</span>
            </div>
            <ul className="mt-3 space-y-1.5 text-xs text-[#c2b8a3] flex-1">
              <li>✓ 1 Free AI Auto-Edit</li>
              <li>✓ Up to 3 min · 720p @ 30fps</li>
              <li>✓ Full timeline &amp; manual cuts</li>
              <li>• ZeroCut corner watermark</li>
            </ul>
          </div>

          <div
            className="rounded-xl border-2 border-[#ff5a1f] p-4 flex flex-col"
            style={{ backgroundColor: "#272318", color: "#faf7ee" }}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#ff5a1f]">Creator Pro</span>
              <span className="px-1.5 py-0.5 rounded bg-[#ff5a1f] text-[#171410] font-mono text-[8px] font-bold uppercase">Popular</span>
            </div>
            <div className="font-display font-extrabold text-2xl mt-1 text-[#faf7ee]">
              {proPrice}
              <span className="text-xs font-mono text-[#c2b8a3]">/mo</span>
            </div>
            <ul className="mt-3 space-y-1.5 text-xs text-[#faf7ee] flex-1">
              <li>✓ <strong>60 AI edits/mo</strong> (up to 30 min)</li>
              <li>✓ Virtual 3-Cam (1.95×) + 2-Engine Cuts</li>
              <li>✓ Motion, B-Roll &amp; 15 Caption Styles</li>
              <li>✓ <strong>1080p &amp; 4K @ 60fps · No Watermark</strong></li>
            </ul>
          </div>

          <div
            className="rounded-xl border border-[#e8a33d] p-4 flex flex-col"
            style={{ backgroundColor: "#171410", color: "#faf7ee" }}
          >
            <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#e8a33d]">Studio</div>
            <div className="font-display font-extrabold text-2xl mt-1 text-[#faf7ee]">
              {studioPrice}
              <span className="text-xs font-mono text-[#c2b8a3]">/mo</span>
            </div>
            <ul className="mt-3 space-y-1.5 text-xs text-[#faf7ee] flex-1">
              <li>✓ Everything in Creator Pro</li>
              <li>✓ <strong>200 AI edits/mo</strong> for teams</li>
              <li>✓ Custom brand presets per client</li>
              <li>✓ Priority AI routing &amp; commercial rights</li>
            </ul>
          </div>
        </div>

        {/* STRICT PLAY STORE COMPLIANCE: Android Native vs Web Checkout */}
        {androidNative ? (
          <div className="space-y-2.5">
            <button
              type="button"
              disabled={playBusy}
              onClick={() => void handlePlaySubscribe("zerocut_pro_monthly")}
              className="btn-accent w-full py-3 text-sm rounded-xl disabled:opacity-50"
            >
              {playBusy ? "Opening Google Play…" : "Subscribe with Google Play — Monthly"}
            </button>
            <button
              type="button"
              disabled={playBusy}
              onClick={() => void handlePlaySubscribe("zerocut_pro_yearly")}
              className="chip w-full py-2.5 text-xs font-semibold rounded-xl hover:border-accent disabled:opacity-50"
            >
              Subscribe with Google Play — Yearly (Save 25%)
            </button>
            <p className="text-[11px] text-[#857a63] text-center">
              Managed securely through your Google Play account. Cancel anytime in Play Store.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {(razorpayUrl || lemonUrl) && (
              <div className="grid sm:grid-cols-2 gap-2.5">
                {lemonUrl && (
                  <a
                    href={lemonUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-accent py-2.5 px-4 text-center text-xs rounded-xl"
                  >
                    Global Checkout ({proPrice}/mo)
                  </a>
                )}
                {razorpayUrl && (
                  <a
                    href={razorpayUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="chip py-2.5 px-4 text-center text-xs font-semibold rounded-xl hover:border-accent"
                  >
                    India — Razorpay
                  </a>
                )}
              </div>
            )}
            <p className="text-[11px] text-[#c2b8a3] text-center leading-relaxed">
              <Link to="/billing" onClick={onClose} className="text-[#faf7ee] font-semibold underline underline-offset-4 hover:text-[#ff5a1f]">
                Secure checkout via Dodo Payments
              </Link>
              . By continuing, you agree to our{" "}
              <Link to="/terms" onClick={onClose} className="text-[#faf7ee] underline underline-offset-4 hover:text-[#ff5a1f]">
                Terms
              </Link>
              ,{" "}
              <Link to="/privacy" onClick={onClose} className="text-[#faf7ee] underline underline-offset-4 hover:text-[#ff5a1f]">
                Privacy Policy
              </Link>
              , and{" "}
              <Link to="/refund" onClick={onClose} className="text-[#faf7ee] underline underline-offset-4 hover:text-[#ff5a1f]">
                7-Day Refund Policy
              </Link>
              .
            </p>
            <p className="text-[10px] text-[#857a63] text-center font-mono">
              No credit card required to start · Cancel anytime · 100% private browser export
            </p>
          </div>
        )}

        {statusMsg && (
          <p className="mt-3 text-xs text-center text-[#faf7ee] font-mono">{statusMsg}</p>
        )}
      </div>
    </div>
  );
}
