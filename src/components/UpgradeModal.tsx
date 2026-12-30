import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { isNativeAndroid, purchasePlaySubscription, type PlaySubscriptionSku } from "@/lib/nativeBridge";
import { trackEvent } from "@/lib/analytics";

/* Luxury Paper & Ink 3-tier Upgrade Modal (V4.2).
   Fits Starter / Creator Pro / Studio + primary CTAs cleanly above the fold on
   1366x768, 1440x900, and 1920x1080 laptops.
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
  const [cycle, setCycle] = useState<Cycle>("annual");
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
  const primaryCheckout = currency === "INR" && razorpayUrl ? razorpayUrl : lemonUrl || razorpayUrl;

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="zerocut-upgrade-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl rounded-2xl border-2 border-[#3a3427] p-4 sm:p-6 my-auto shadow-[8px_8px_0_0_#0b0a08]"
        style={{ backgroundColor: "#1e1b15", color: "#faf7ee" }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Calm editorial header */}
        <div className="flex items-start justify-between gap-4 mb-3">
          <div className="min-w-0">
            <span className="inline-block bg-[#e8a33d] text-[#171410] font-mono text-[10px] font-bold uppercase tracking-[0.18em] px-2 py-0.5 rounded mb-1.5">
              ZeroCut Studio Plans
            </span>
            <h2
              id="zerocut-upgrade-title"
              className="font-display font-extrabold text-xl sm:text-2xl leading-tight text-[#faf7ee]"
            >
              {reason?.toLowerCase().includes("clip")
                ? "Your clip is ready. Unlock AI Auto-Edit."
                : "Edit faster. Export in 4K. Keep your brand clean."}
            </h2>
            <p className="text-xs text-[#c2b8a3] mt-1">
              Auto-Cuts · Hinglish Captions · Virtual 3-Cam · Auto B-Roll · 4K Export
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close upgrade modal"
            className="chip rounded-lg w-8 h-8 grid place-items-center text-sm hover:border-accent shrink-0"
          >
            ✕
          </button>
        </div>

        {/* Monthly / Annual (-25%) + USD / INR toggles (Web only) */}
        {!androidNative && (
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
            <div className="inline-flex rounded-lg border border-[#3a3427] bg-[#171410] p-0.5">
              <button
                type="button"
                onClick={() => setCycle("monthly")}
                className={`px-3 py-1 rounded text-[11px] font-mono font-bold transition-colors ${
                  cycle === "monthly" ? "bg-[#faf7ee] text-[#171410]" : "text-[#c2b8a3] hover:text-[#faf7ee]"
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setCycle("annual")}
                className={`px-3 py-1 rounded text-[11px] font-mono font-bold transition-colors ${
                  cycle === "annual" ? "bg-[#faf7ee] text-[#171410]" : "text-[#c2b8a3] hover:text-[#faf7ee]"
                }`}
              >
                Annual −25%
              </button>
            </div>
            <div className="inline-flex rounded-lg border border-[#3a3427] bg-[#171410] p-0.5">
              {(["USD", "INR"] as Currency[]).map((cur) => (
                <button
                  key={cur}
                  type="button"
                  onClick={() => setCurrency(cur)}
                  className={`px-3 py-1 rounded text-[11px] font-mono font-bold transition-colors ${
                    currency === cur ? "bg-[#faf7ee] text-[#171410]" : "text-[#c2b8a3] hover:text-[#faf7ee]"
                  }`}
                >
                  {cur}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 3 Pricing Cards — sized cleanly to fit above the fold on 1366x768+ */}
        <div className="grid md:grid-cols-3 gap-3 mb-4">
          {/* Starter */}
          <div
            className="rounded-xl border border-[#3a3427] p-4 flex flex-col"
            style={{ backgroundColor: "#171410", color: "#faf7ee" }}
          >
            <div className="font-mono text-[11px] font-bold uppercase tracking-widest text-[#c2b8a3]">
              Starter
            </div>
            <div className="font-display font-extrabold text-2xl mt-1">
              {currency === "USD" ? "$0" : "₹0"}{" "}
              <span className="text-xs font-mono font-normal text-[#857a63]">forever</span>
            </div>
            <ul className="mt-2.5 mb-3.5 space-y-1.5 text-xs text-[#c2b8a3] flex-1">
              <li>✓ 1 Free AI Auto-Edit</li>
              <li>✓ Up to 3 min · 720p @ 30fps</li>
              <li>✓ Full manual timeline &amp; cuts</li>
              <li>• Corner ZeroCut mark</li>
            </ul>
            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-lg border border-[#3a3427] bg-[#272318] hover:border-[#c2b8a3] text-[#faf7ee] py-2 text-xs font-bold transition-colors"
            >
              Continue Manually
            </button>
          </div>

          {/* Creator Pro */}
          <div
            className="rounded-xl border-2 border-[#ff5a1f] p-4 flex flex-col"
            style={{ backgroundColor: "#272318", color: "#faf7ee" }}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="font-mono text-[11px] font-bold uppercase tracking-widest text-[#ff5a1f]">
                Creator Pro
              </span>
              <span className="px-1.5 py-0.5 rounded bg-[#ff5a1f] text-[#171410] font-mono text-[10px] font-bold uppercase">
                Popular
              </span>
            </div>
            <div className="font-display font-extrabold text-2xl mt-1 text-[#faf7ee]">
              {proPrice}
              <span className="text-xs font-mono font-normal text-[#c2b8a3]">/mo</span>
            </div>
            <ul className="mt-2.5 mb-3.5 space-y-1.5 text-xs text-[#faf7ee] flex-1">
              <li>✓ <strong>60 AI edits/mo</strong> (up to 30 min)</li>
              <li>✓ Virtual 3-Cam + 2-Engine Cuts</li>
              <li>✓ Motion, Auto B-Roll &amp; 16 Captions</li>
              <li>✓ <strong>1080p &amp; 4K @ 60fps · No Watermark</strong></li>
            </ul>
            {!androidNative && (
              primaryCheckout ? (
                <a
                  href={primaryCheckout}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-accent w-full py-2 text-center text-xs font-extrabold rounded-lg"
                >
                  Unlock Creator Pro
                </a>
              ) : (
                <Link
                  to="/billing"
                  onClick={onClose}
                  className="btn-accent w-full py-2 text-center text-xs font-extrabold rounded-lg block"
                >
                  Unlock Creator Pro
                </Link>
              )
            )}
          </div>

          {/* Studio */}
          <div
            className="rounded-xl border border-[#e8a33d] p-4 flex flex-col"
            style={{ backgroundColor: "#171410", color: "#faf7ee" }}
          >
            <div className="font-mono text-[11px] font-bold uppercase tracking-widest text-[#e8a33d]">
              Studio
            </div>
            <div className="font-display font-extrabold text-2xl mt-1 text-[#faf7ee]">
              {studioPrice}
              <span className="text-xs font-mono font-normal text-[#c2b8a3]">/mo</span>
            </div>
            <ul className="mt-2.5 mb-3.5 space-y-1.5 text-xs text-[#faf7ee] flex-1">
              <li>✓ Everything in Creator Pro</li>
              <li>✓ <strong>200 AI edits/mo</strong> for teams</li>
              <li>✓ Custom brand presets per client</li>
              <li>✓ Priority routing &amp; commercial rights</li>
            </ul>
            {!androidNative && (
              primaryCheckout ? (
                <a
                  href={primaryCheckout}
                  target="_blank"
                  rel="noreferrer"
                  className="w-full rounded-lg border border-[#e8a33d] bg-[#1e1b15] hover:bg-[#e8a33d] hover:text-[#171410] text-[#e8a33d] py-2 text-center text-xs font-bold transition-colors block"
                >
                  Choose Studio
                </a>
              ) : (
                <Link
                  to="/billing"
                  onClick={onClose}
                  className="w-full rounded-lg border border-[#e8a33d] bg-[#1e1b15] hover:bg-[#e8a33d] hover:text-[#171410] text-[#e8a33d] py-2 text-center text-xs font-bold transition-colors block"
                >
                  Choose Studio
                </Link>
              )
            )}
          </div>
        </div>

        {/* STRICT PLAY STORE COMPLIANCE: Android Native vs Web Footer */}
        {androidNative ? (
          <div className="space-y-2">
            <p className="text-xs text-[#c2b8a3] text-center">
              You have used your available free AI edits. Subscribe with Google Play to continue.
            </p>
            <div className="grid sm:grid-cols-2 gap-2">
              <button
                type="button"
                disabled={playBusy}
                onClick={() => void handlePlaySubscribe("zerocut_pro_monthly")}
                className="btn-accent w-full py-2.5 text-xs rounded-xl disabled:opacity-50"
              >
                {playBusy ? "Opening Google Play…" : "Google Play — Monthly"}
              </button>
              <button
                type="button"
                disabled={playBusy}
                onClick={() => void handlePlaySubscribe("zerocut_pro_yearly")}
                className="chip w-full py-2.5 text-xs font-semibold rounded-xl hover:border-accent disabled:opacity-50"
              >
                Google Play — Yearly (−25%)
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-2 pt-2 border-t border-[#3a3427]">
            <p className="text-[11px] text-[#c2b8a3] text-center sm:text-left">
              Secure checkout via{" "}
              <Link to="/billing" onClick={onClose} className="text-[#faf7ee] font-semibold underline underline-offset-4 hover:text-[#ff5a1f]">
                Dodo Payments
              </Link>{" "}
              ·{" "}
              <Link to="/terms" onClick={onClose} className="underline underline-offset-4 hover:text-[#ff5a1f]">
                Terms
              </Link>{" "}
              ·{" "}
              <Link to="/privacy" onClick={onClose} className="underline underline-offset-4 hover:text-[#ff5a1f]">
                Privacy
              </Link>{" "}
              ·{" "}
              <Link to="/refund" onClick={onClose} className="underline underline-offset-4 hover:text-[#ff5a1f]">
                7-Day Refund
              </Link>
            </p>
            <button
              type="button"
              onClick={onClose}
              className="text-xs font-semibold text-[#c2b8a3] hover:text-[#faf7ee] underline underline-offset-4 shrink-0"
            >
              Continue in Manual Editor
            </button>
          </div>
        )}

        {statusMsg && (
          <p className="mt-2.5 text-xs text-center text-[#faf7ee] font-mono">{statusMsg}</p>
        )}
      </div>
    </div>
  );
}
