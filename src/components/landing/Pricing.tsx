import { Link } from "react-router-dom";
import { useAuth } from "@/lib/auth";
import { isNativeAndroid } from "@/lib/nativeBridge";

/* Paper & Ink Pricing Section on / — matches UpgradeModal.tsx 1:1.
   STRICT PLAY STORE COMPLIANCE: completely hidden inside Capacitor Android native app. */

export default function Pricing() {
  const { user, configured, signInWithGoogle } = useAuth();
  if (isNativeAndroid()) return null;

  const handleCta = () => {
    if (!user && configured) {
      void signInWithGoogle("/studio");
    }
  };

  return (
    <section id="pricing" className="py-24 px-5 bg-sand border-y-2 border-ink">
      <div className="max-w-6xl mx-auto">
        <div className="text-center">
          <div className="font-mono text-sm font-bold uppercase tracking-[0.25em] text-brand mb-4">
            Pricing
          </div>
          <h2 className="font-display font-extrabold tracking-tight leading-[1.02] text-4xl md:text-6xl">
            Start free.
            <br />
            <span className="text-dune-600">Scale when you ship daily.</span>
          </h2>
        </div>

        <div className="mt-14 grid md:grid-cols-3 gap-5 items-stretch">
          {/* Free */}
          <div className="card-ink bg-cream p-7 flex flex-col">
            <div className="font-mono text-xs font-bold uppercase tracking-widest text-dune-500">
              Free
            </div>
            <div className="font-display font-extrabold text-4xl mt-2 text-ink">
              ₹0 <span className="text-sm font-mono text-dune-500">forever</span>
            </div>
            <ul className="mt-6 space-y-2.5 text-sm text-dune-700 flex-1">
              <li>✓ 1 Free AI Edit on sign-in</li>
              <li>✓ Up to 3 min videos</li>
              <li>✓ 720p @ 30fps MP4 export</li>
              <li>✓ Subtle ZeroCut watermark</li>
              <li>✓ Full timeline &amp; manual cuts</li>
            </ul>
            {user || !configured ? (
              <Link to="/studio" className="btn btn-ghost mt-7 text-center py-3 text-sm">
                Start Free →
              </Link>
            ) : (
              <button type="button" onClick={handleCta} className="btn btn-ghost mt-7 py-3 text-sm">
                Start Free →
              </button>
            )}
          </div>

          {/* Pro Monthly */}
          <div className="card-ink bg-ink text-cream p-7 flex flex-col shadow-[6px_6px_0_0_var(--color-brand)]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs font-bold uppercase tracking-widest text-accent">
                Pro Monthly
              </span>
              <span className="px-2 py-0.5 rounded bg-accent text-ink font-mono text-[10px] font-bold uppercase">
                Popular
              </span>
            </div>
            <div className="font-display font-extrabold text-4xl mt-2">
              ₹399<span className="text-sm font-mono text-dune-400">/mo</span>
            </div>
            <div className="font-mono text-xs text-dune-400 mt-1">$12/mo global</div>
            <ul className="mt-6 space-y-2.5 text-sm text-cream flex-1">
              <li>✓ Unlimited AI Edits <span className="text-dune-400">(60/mo fair use)</span></li>
              <li>✓ Up to 30 min videos</li>
              <li>✓ <strong>1080p &amp; 4K @ 60fps</strong> MP4 export</li>
              <li>✓ <strong>No ZeroCut watermark</strong></li>
              <li>✓ All 4 Palettes + Custom Accent</li>
            </ul>
            {user || !configured ? (
              <Link to="/studio" className="btn btn-primary mt-7 text-center py-3 text-sm">
                Open Studio to Upgrade →
              </Link>
            ) : (
              <button type="button" onClick={handleCta} className="btn btn-primary mt-7 py-3 text-sm">
                Get Started →
              </button>
            )}
          </div>

          {/* Founder Lifetime */}
          <div className="card-ink bg-cream p-7 flex flex-col">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs font-bold uppercase tracking-widest text-brand">
                Founder Lifetime
              </span>
              <span className="px-2 py-0.5 rounded bg-gold text-ink border border-ink font-mono text-[10px] font-bold uppercase">
                50 spots
              </span>
            </div>
            <div className="font-display font-extrabold text-4xl mt-2 text-ink">
              ₹2,499 <span className="text-sm font-mono text-dune-500">once</span>
            </div>
            <div className="font-mono text-xs text-dune-600 mt-1">$49 one-time global</div>
            <ul className="mt-6 space-y-2.5 text-sm text-dune-700 flex-1">
              <li>✓ Everything in Pro forever</li>
              <li>✓ All future caption &amp; motion packs</li>
              <li>✓ Zero monthly subscription tax</li>
              <li>✓ Priority creator feature requests</li>
            </ul>
            {user || !configured ? (
              <Link to="/studio" className="btn btn-ghost mt-7 text-center py-3 text-sm">
                Claim Founder Access →
              </Link>
            ) : (
              <button type="button" onClick={handleCta} className="btn btn-ghost mt-7 py-3 text-sm">
                Claim Founder Access →
              </button>
            )}
          </div>
        </div>

        <p className="mt-8 text-center font-mono text-xs text-dune-600">
          Payments activating soon — sign in to edit locally and try your free AI edit today.
        </p>
      </div>
    </section>
  );
}
