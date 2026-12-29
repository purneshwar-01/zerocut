import { useEffect } from "react";
import { LOCAL_WHISPER_MODELS, type LocalWhisperModelId } from "@/lib/localWhisper";
import { clearLocalDatabase } from "@/lib/db";

/* ZeroCut V3.0A Local Settings Modal:
   Zero API keys, zero accounts, zero BYOK. Only local on-device AI model preference
   and one-click local cache clearing. */

export default function SettingsModal({
  open,
  modelId,
  onChangeModel,
  onClose,
  onSaved,
}: {
  open: boolean;
  modelId: LocalWhisperModelId;
  onChangeModel: (id: LocalWhisperModelId) => void;
  onClose: () => void;
  onSaved?: (msg: string) => void;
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

  const handleClearCache = async () => {
    await clearLocalDatabase();
    if (typeof indexedDB !== "undefined") {
      try {
        indexedDB.deleteDatabase("zerocut_transcript_cache");
      } catch {
        /* ignore */
      }
    }
    onSaved?.("Cleared local projects & transcript cache");
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="zc-settings-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border-2 border-line bg-panel p-6 text-cream shadow-[6px_6px_0_0_#0b0a08]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 mb-5">
          <div>
            <div className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-accent mb-1">
              On-Device AI
            </div>
            <h2 id="zc-settings-title" className="font-display font-extrabold text-xl">
              Studio Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="chip rounded-lg w-8 h-8 grid place-items-center text-sm hover:border-accent shrink-0"
          >
            ✕
          </button>
        </div>

        <div className="space-y-5">
          <div>
            <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-dune-400 mb-2">
              Local Whisper Speech-to-Text Model
            </div>
            <div className="space-y-2">
              {LOCAL_WHISPER_MODELS.map((m) => {
                const selected = modelId === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      onChangeModel(m.id);
                      onSaved?.(`Switched local model to ${m.label}`);
                    }}
                    className={`w-full text-left rounded-xl p-3 border-2 transition-colors ${
                      selected
                        ? "border-accent bg-accent/15 text-cream"
                        : "border-line bg-panel2 text-dune-300 hover:border-dune-500"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold">{m.label}</span>
                      {selected && (
                        <span className="text-[10px] font-mono font-bold text-accent uppercase">Active</span>
                      )}
                    </div>
                    <div className="text-[11px] font-mono text-dune-400 mt-0.5">{m.sizeNote}</div>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-dune-500 mt-2 leading-relaxed">
              Downloaded once from Hugging Face CDN and cached locally in your browser. Zero video or
              audio ever leaves your device.
            </p>
          </div>

          <div className="pt-4 border-t border-line flex items-center justify-between gap-3">
            <div className="text-[11px] text-dune-400">
              Clear saved local projects &amp; transcript cache
            </div>
            <button
              type="button"
              onClick={() => void handleClearCache()}
              className="chip rounded-lg px-3 py-1.5 text-xs font-mono font-bold text-cut hover:border-cut shrink-0"
            >
              Clear Data
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
