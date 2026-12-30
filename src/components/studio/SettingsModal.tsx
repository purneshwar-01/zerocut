import { useEffect, useState } from "react";
import { clearByokKeys, readByokKeys, saveByokKeys } from "@/lib/byok";

/* Dark Paper & Ink Studio Settings Modal (Sprint 1C).
   Cleanly presents optional Advanced (BYOK) API key settings.
   Account deletion now lives in the Avatar dropdown -> /delete-account. */

export default function SettingsModal({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved?: (msg: string) => void;
}) {
  const [enabled, setEnabled] = useState(false);
  const [groqKey, setGroqKey] = useState("");
  const [geminiKey, setGeminiKey] = useState("");

  useEffect(() => {
    if (!open) return;
    const cur = readByokKeys();
    setEnabled(cur.enabled);
    setGroqKey(cur.groqKey);
    setGeminiKey(cur.geminiKey);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSave = () => {
    saveByokKeys({ enabled, groqKey, geminiKey });
    onSaved?.(
      enabled && groqKey.trim().length >= 10
        ? "BYOK keys saved locally in this browser (credits skipped)"
        : "Settings saved"
    );
    onClose();
  };

  const handleClear = () => {
    clearByokKeys();
    setEnabled(false);
    setGroqKey("");
    setGeminiKey("");
    onSaved?.("Cleared local BYOK keys");
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="zerocut-settings-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border-2 border-line bg-panel text-cream overflow-hidden shadow-[6px_6px_0_0_#0a0907]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-line bg-panel2/60">
          <div>
            <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-accent block">
              Preferences
            </span>
            <h2 id="zerocut-settings-title" className="font-display font-bold text-lg leading-tight mt-0.5">
              Studio Settings
            </h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close settings"
            className="chip rounded-lg w-8 h-8 grid place-items-center text-sm hover:border-accent"
          >
            ✕
          </button>
        </div>

        {/* Body — Advanced (BYOK) */}
        <div className="p-6 space-y-5">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <h3 className="font-display font-bold text-sm text-cream">
                Advanced (BYOK)
              </h3>
              <span className="chip rounded-md px-2 py-0.5 text-[10px] font-mono text-dune-400">
                Optional
              </span>
            </div>
            <p className="text-xs text-dune-400 leading-relaxed">
              Use your own provider API keys stored only in this browser&apos;s{" "}
              <code className="font-mono text-dune-200">localStorage</code>. Keys are sent only
              when running AI Magic Cut and are never logged.
            </p>
          </div>

          <label className="flex items-center gap-2.5 rounded-xl border border-line bg-panel2 px-3.5 py-2.5 text-xs font-medium text-cream cursor-pointer">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
            />
            <span>Use my own keys (skip ZeroCut credits)</span>
          </label>

          <div className="space-y-4">
            <div>
              <label htmlFor="byok-groq" className="block font-mono text-[10px] font-bold uppercase tracking-wider text-dune-400 mb-1.5">
                Groq API Key <span className="text-dune-500 normal-case font-sans">(required for BYOK)</span>
              </label>
              <input
                id="byok-groq"
                type="password"
                autoComplete="off"
                value={groqKey}
                onChange={(e) => setGroqKey(e.target.value)}
                placeholder="gsk_…"
                className="w-full bg-ink border border-line rounded-xl px-3 py-2 text-xs font-mono text-cream placeholder:text-dune-600 focus:outline-none focus:border-accent"
              />
            </div>

            <div>
              <label htmlFor="byok-gemini" className="block font-mono text-[10px] font-bold uppercase tracking-wider text-dune-400 mb-1.5">
                Gemini API Key <span className="text-dune-500 normal-case font-sans">(optional)</span>
              </label>
              <input
                id="byok-gemini"
                type="password"
                autoComplete="off"
                value={geminiKey}
                onChange={(e) => setGeminiKey(e.target.value)}
                placeholder="AIza…"
                className="w-full bg-ink border border-line rounded-xl px-3 py-2 text-xs font-mono text-cream placeholder:text-dune-600 focus:outline-none focus:border-accent"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-line">
            <button
              type="button"
              onClick={handleClear}
              className="text-xs font-semibold text-cut hover:underline"
            >
              Clear stored keys
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="chip rounded-lg px-3.5 py-2 text-xs font-semibold hover:border-accent"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="btn-accent rounded-lg px-4 py-2 text-xs"
              >
                Save settings
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
