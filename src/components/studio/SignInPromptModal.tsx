import { useEffect } from "react";

/* Clean guest-first prompt shown when a guest clicks "AI Magic Cut". */

export default function SignInPromptModal({
  open,
  configured,
  onClose,
  onSignIn,
  onLocalFallback,
}: {
  open: boolean;
  configured: boolean;
  onClose: () => void;
  onSignIn: () => void;
  onLocalFallback: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="zerocut-ai-signin-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-line bg-panel p-6 text-cream"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="inline-block bg-accent text-ink font-mono text-[10px] font-bold uppercase tracking-widest px-2.5 py-1 rounded-md mb-3">
          AI Magic Cut
        </div>
        <h2 id="zerocut-ai-signin-title" className="font-display font-bold text-xl">
          Sign in to unlock AI Magic Cut
        </h2>
        <p className="text-xs text-dune-400 leading-relaxed mt-2">
          Get word-level English/Hinglish transcription, smart retake &amp; filler removal,
          creator captions, zoom cues, opening hook, and copy pack in one click. Only compact
          16 kHz audio (max 15 MB) is processed — your video never leaves this device.
        </p>

        <div className="mt-5 space-y-2.5">
          {configured ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onSignIn();
              }}
              className="btn-accent w-full py-2.5 text-sm rounded-xl"
            >
              Sign in with Google
            </button>
          ) : (
            <div className="rounded-xl border border-line bg-panel2 px-3 py-2.5 text-xs text-dune-300">
              Accounts are not configured in this build yet. Local silence cutting works
              100% free with zero sign-in.
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              onClose();
              onLocalFallback();
            }}
            className="chip w-full py-2.5 text-xs font-semibold rounded-xl hover:border-accent"
          >
            Continue with free local silence cut
          </button>
        </div>
      </div>
    </div>
  );
}
