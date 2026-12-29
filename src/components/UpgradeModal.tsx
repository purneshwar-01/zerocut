import { useEffect, useState } from "react";
import { isNativeAndroid, purchasePlaySubscription, type PlaySubscriptionSku } from "@/lib/nativeBridge";
import { trackEvent } from "@/lib/analytics";

/* Paper & Ink themed 3-tier Pricing / Upgrade Modal (ZeroCut V2.5).
   STRICT PLAY STORE COMPLIANCE:
   - On Capacitor Android (isNativeAndroid() === true): hides ALL external web checkout
     links (Razorpay / LemonSqueezy / Dodo) and shows ONLY Google Play Billing.
   - On Web: displays Free / Pro Monthly / Founder Lifetime with clean placeholder
     state when checkout URLs are unset. */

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="zerocut-upgrade-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl rounded-2xl border-2 border-line bg-panel p-6 text-cream my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <span className="inline-block bg-gold text-ink font-mono text-[10px] font-bold uppercase tracking-widest px-2.5 py-0.5 rounded-md mb-2">
              ZeroCut Plans
            </span>
            <h2 id="zerocut-upgrade-title" className="font-display font-extrabold text-2xl leading-tight">
              Edit faster. Export in 4K. Keep your brand clean.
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

        {/* Free vs Pro Monthly vs Founder Lifetime */}
        <div className="grid md:grid-cols-3 gap-3 mb-5">
          <div className="rounded-xl border border-line bg-ink p-4 flex flex-col">
            <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-dune-400">Free</div>
            <div className="font-display font-extrabold text-2xl mt-1">
              ₹0 <span className="text-xs font-mono text-dune-500">forever</span>
            </div>
            <ul className="mt-3 space-y-1.5 text-xs text-dune-300 flex-1">
              <li>✓ 1 Free AI Edit on sign-in</li>
              <li>✓ Up to 3 min videos</li>
              <li>✓ 720p @ 30fps MP4 export</li>
              <li>✓ Subtle ZeroCut watermark</li>
              <li>✓ Full timeline &amp; manual cuts</li>
            </ul>
          </div>

          <div className="rounded-xl border-2 border-accent bg-panel2 p-4 flex flex-col">
            <div className="flex items-center justify-between gap-1">
              <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-accent">Pro Monthly</span>
              <span className="px-1.5 py-0.5 rounded bg-accent text-ink font-mono text-[9px] font-bold uppercase">Popular</span>
            </div>
            <div className="font-display font-extrabold text-2xl mt-1">
              ₹399<span className="text-xs font-mono text-dune-400">/mo</span>
              <span className="block text-[11px] font-mono text-dune-400 mt-0.5">$12/mo global</span>
            </div>
            <ul className="mt-3 space-y-1.5 text-xs text-cream flex-1">
              <li>✓ Unlimited AI Edits <span className="text-dune-400">(60/mo fair use)</span></li>
              <li>✓ Up to 30 min videos</li>
              <li>✓ <strong>1080p &amp; 4K @ 60fps</strong> exports</li>
              <li>✓ <strong>No ZeroCut watermark</strong></li>
              <li>✓ All 4 Palettes + Custom Brand Accent</li>
            </ul>
          </div>

          <div className="rounded-xl border-2 border-gold bg-ink p-4 flex flex-col">
            <div className="flex items-center justify-between gap-1">
              <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-gold">Founder Lifetime</span>
              <span className="px-1.5 py-0.5 rounded bg-gold/20 text-gold border border-gold/40 font-mono text-[8px] font-bold uppercase">50 spots</span>
            </div>
            <div className="font-display font-extrabold text-2xl mt-1">
              ₹2,499 <span className="text-xs font-mono text-dune-400">once</span>
              <span className="block text-[11px] font-mono text-dune-400 mt-0.5">$49 one-time global</span>
            </div>
            <ul className="mt-3 space-y-1.5 text-xs text-cream flex-1">
              <li>✓ Everything in Pro forever</li>
              <li>✓ All future caption &amp; motion packs</li>
              <li>✓ Zero monthly subscription tax</li>
              <li>✓ Priority creator feature requests</li>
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
                    India — Razorpay (₹399/mo)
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
                    Global — Checkout ($12/mo)
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled
                    className="chip py-2.5 px-4 text-xs rounded-xl opacity-50 cursor-not-allowed"
                  >
                    Global Checkout — activating soon
                  </button>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-gold/40 bg-gold/10 px-4 py-3 text-xs text-gold text-center font-semibold">
                Payments activating soon — join priority access while enjoying local editing free.
              </div>
            )}
            <p className="text-[11px] text-dune-500 text-center">
              Upgrades activate strictly via verified server-side webhook receipts.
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
