import { useEffect, useState } from "react";
import { isNativeAndroid, purchasePlaySubscription, type PlaySubscriptionSku } from "@/lib/nativeBridge";
import { trackEvent } from "@/lib/analytics";

/* Paper & Ink themed Pricing / Upgrade Modal (Phase 5).
   STRICT PLAY STORE COMPLIANCE:
   - On Capacitor Android (isNativeAndroid() === true): hides ALL external web checkout
     links (Razorpay / LemonSqueezy) and shows ONLY Google Play Billing.
   - On Web: renders Razorpay (India ₹249/mo) & LemonSqueezy (Global $9/mo),
     gracefully showing "Payments activating soon" when checkout URLs are unset. */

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

  const handlePlaySubscribe = async (sku: PlaySubscriptionSku) => {
    setPlayBusy(true);
    setStatusMsg("");
    const res = await purchasePlaySubscription(sku);
    setPlayBusy(false);
    if (res.ok) {
      setStatusMsg("Subscription active — verifying with Google Play…");
    } else if (!res.cancelled) {
      setStatusMsg(res.error ?? "Google Play Billing is activating soon.");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="zerocut-upgrade-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-2xl border-2 border-line bg-panel p-6 text-cream"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 mb-4">
          <div>
            <span className="inline-block bg-gold text-ink font-mono text-[10px] font-bold uppercase tracking-widest px-2.5 py-0.5 rounded-md mb-2">
              ZeroCut Pro
            </span>
            <h2 id="zerocut-upgrade-title" className="font-display font-extrabold text-2xl leading-tight">
              Keep editing free. Upgrade for scale.
            </h2>
            {reason && <p className="text-xs text-gold mt-1">{reason}</p>}
          </div>
          <button
            onClick={onClose}
            aria-label="Close upgrade modal"
            className="chip rounded-lg w-8 h-8 grid place-items-center text-sm hover:border-accent shrink-0"
          >
            ✕
          </button>
        </div>

        {/* Free vs Pro comparison */}
        <div className="grid sm:grid-cols-2 gap-3 mb-5">
          <div className="rounded-xl border border-line bg-ink p-4">
            <div className="font-mono text-[11px] font-bold uppercase tracking-widest text-dune-400">Free</div>
            <div className="font-display font-extrabold text-2xl mt-1">FREE <span className="text-xs font-mono text-dune-500">tier</span></div>
            <ul className="mt-3 space-y-1.5 text-xs text-dune-300">
              <li>✓ Local silence cutting &amp; timeline editor</li>
              <li>✓ On-device Whisper &amp; caption styles</li>
              <li>✓ 3 free AI Magic Cut credits on sign-in</li>
              <li>✓ MP4 export with subtle ZeroCut mark</li>
            </ul>
          </div>

          <div className="rounded-xl border-2 border-accent bg-panel2 p-4">
            <div className="font-mono text-[11px] font-bold uppercase tracking-widest text-accent">Pro</div>
            <div className="font-display font-extrabold text-2xl mt-1">
              ₹249<span className="text-xs font-mono text-dune-400">/mo</span>
              <span className="text-xs font-mono text-dune-500 ml-2">| $9/mo</span>
            </div>
            <ul className="mt-3 space-y-1.5 text-xs text-cream">
              <li>✓ <strong>Watermark-free</strong> 1080p / 4K exports</li>
              <li>✓ <strong>100 AI Magic Cut</strong> videos / month</li>
              <li>✓ Brand Kits &amp; watermark toggle</li>
              <li>✓ Priority batch queue &amp; support</li>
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
              Subscribe with Google Play — Yearly (Save 20%)
            </button>
            <p className="text-[11px] text-dune-500 text-center">
              Managed securely through your Google Play account. Cancel anytime in Play Store.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {razorpayUrl || lemonUrl ? (
              <div className="grid sm:grid-cols-2 gap-2.5">
                {razorpayUrl ? (
                  <a
                    href={razorpayUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-accent py-2.5 px-4 text-center text-xs rounded-xl"
                  >
                    India — Razorpay (₹249/mo)
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled
                    className="chip py-2.5 px-4 text-xs rounded-xl opacity-50 cursor-not-allowed"
                  >
                    Razorpay — activating soon
                  </button>
                )}
                {lemonUrl ? (
                  <a
                    href={lemonUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="chip py-2.5 px-4 text-center text-xs font-semibold rounded-xl hover:border-accent"
                  >
                    Global — LemonSqueezy ($9/mo)
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled
                    className="chip py-2.5 px-4 text-xs rounded-xl opacity-50 cursor-not-allowed"
                  >
                    LemonSqueezy — activating soon
                  </button>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-gold/40 bg-gold/10 px-4 py-3 text-xs text-gold text-center font-semibold">
                Payments activating soon — enjoy unlimited local editing free in the meantime.
              </div>
            )}
            <p className="text-[11px] text-dune-500 text-center">
              Upgrades are activated strictly via verified server-side webhook receipts.
            </p>
          </div>
        )}

        {statusMsg && (
          <p className="mt-3 text-xs text-center text-dune-200 font-mono">{statusMsg}</p>
        )}
      </div>
    </div>
  );
}
