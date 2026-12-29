import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import AuthButton from "@/components/AuthButton";
import { useAuth } from "@/lib/auth";
import { isNativeAndroid } from "@/lib/nativeBridge";

export default function Nav() {
  const { user, configured, signInWithGoogle } = useAuth();
  const androidNative = isNativeAndroid();
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const fn = () => setScrolled(window.scrollY > 12);
    fn();
    window.addEventListener("scroll", fn, { passive: true });
    return () => window.removeEventListener("scroll", fn);
  }, []);

  return (
    <header
      className={`fixed top-0 inset-x-0 z-50 transition-all border-b-2 ${
        scrolled ? "bg-paper border-ink shadow-[0_2px_0_0_var(--color-ink)]" : "bg-paper border-transparent"
      }`}
    >
      <nav className="max-w-6xl mx-auto flex items-center justify-between px-5 h-[72px]">
        <Link to="/" className="flex items-center gap-2.5">
          <img src="/icon.svg" alt="ZeroCut logo" className="w-9 h-9" />
          <span className="font-display font-extrabold text-2xl tracking-tight">
            Zero<span className="text-brand">Cut</span>
          </span>
        </Link>
        <div className="hidden md:flex items-center gap-8 text-[15px] font-medium text-dune-600">
          <a href="#how" className="hover:text-ink transition-colors underline-offset-4 hover:underline decoration-2">How it works</a>
          <a href="#features" className="hover:text-ink transition-colors underline-offset-4 hover:underline decoration-2">Features</a>
          {!androidNative && (
            <a href="#pricing" className="hover:text-ink transition-colors underline-offset-4 hover:underline decoration-2">Pricing</a>
          )}
          <a href="#compare" className="hover:text-ink transition-colors underline-offset-4 hover:underline decoration-2">Compare</a>
          <a href="#faq" className="hover:text-ink transition-colors underline-offset-4 hover:underline decoration-2">FAQ</a>
        </div>
        <div className="flex items-center gap-3">
          {user || !configured ? (
            <Link to="/studio" className="btn btn-primary text-sm px-5 py-2.5">
              Open Studio →
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => void signInWithGoogle("/studio")}
              className="btn btn-primary text-sm px-5 py-2.5"
            >
              Open Studio →
            </button>
          )}
          {/* Signed-in circular avatar sits cleanly to the RIGHT of Open Studio */}
          {user && <AuthButton variant="light" />}
        </div>
      </nav>
    </header>
  );
}
