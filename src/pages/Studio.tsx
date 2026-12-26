import { Link } from "react-router-dom";
import ErrorBoundary from "@/components/ErrorBoundary";
import StudioApp from "@/components/studio/StudioApp";
import { useAuth } from "@/lib/auth";

function GoogleG({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.25-4.53 6.16-4.53z"
      />
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.57 5.57 0 0 1-2.4 3.58l3.58 2.78c2.08-1.92 3.84-4.74 3.84-8.6z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09a6.6 6.6 0 0 1 0-4.18L2.18 7.07a11 11 0 0 0 0 9.86l3.66-2.84z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.58-2.78c-.98.66-2.23 1.06-3.7 1.06-2.91 0-5.29-1.93-6.16-4.53l-3.66 2.84C3.99 20.53 7.7 23 12 23z"
      />
    </svg>
  );
}

/* Hard Auth Gate for /studio (Sprint 1A).
   No unauthenticated bypass; shows minimal loading state while session initializes. */
export default function Studio() {
  const { configured, loading, user, signInWithGoogle } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-ink text-cream flex flex-col items-center justify-center gap-3 p-6">
        <img src="/icon.svg" alt="ZeroCut" className="w-10 h-10" />
        <div className="font-mono text-xs text-dune-400">Checking session…</div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-paper text-ink flex flex-col items-center justify-center px-5 py-12">
        <Link to="/" className="inline-flex items-center gap-2.5 mb-8">
          <img src="/icon.svg" alt="ZeroCut" className="w-9 h-9" />
          <span className="font-display font-extrabold text-2xl tracking-tight">
            Zero<span className="text-brand">Cut</span>
          </span>
        </Link>

        <div className="card-ink max-w-md w-full p-8 text-center shadow-[6px_6px_0_0_var(--color-ink)] hover:transform-none hover:shadow-[6px_6px_0_0_var(--color-ink)]">
          <span className="tag px-3 py-1 text-[11px] font-mono uppercase tracking-widest mb-5 inline-flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-keep" />
            Studio Access
          </span>

          <h1 className="font-display font-extrabold text-3xl leading-tight">
            Sign in with Google to open ZeroCut Studio
          </h1>

          <p className="text-dune-600 text-sm mt-3 leading-relaxed">
            Includes <strong className="text-ink">3 Free AI Magic Cuts</strong> · No credit card required.
            Your video stays on your device.
          </p>

          <div className="mt-7 space-y-3">
            {configured ? (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="btn btn-primary w-full py-3.5 text-sm normal-case tracking-normal flex items-center justify-center gap-2.5"
              >
                <GoogleG className="w-5 h-5 bg-white rounded-full p-0.5" />
                <span>Sign in with Google</span>
              </button>
            ) : (
              <div className="rounded-xl border-2 border-ink bg-sand px-4 py-3 text-xs text-ink font-medium">
                Authentication is not configured in this environment.
              </div>
            )}

            <Link to="/" className="btn btn-ghost w-full py-3 text-xs">
              Back to Home
            </Link>
          </div>

          <p className="mt-6 text-[11px] text-dune-500">
            By continuing you agree to our{" "}
            <Link to="/terms" className="underline hover:text-ink">Terms</Link> and{" "}
            <Link to="/privacy" className="underline hover:text-ink">Privacy Policy</Link>.
          </p>
        </div>
      </div>
    );
  }

  return (
    <ErrorBoundary variant="studio">
      <StudioApp />
    </ErrorBoundary>
  );
}
