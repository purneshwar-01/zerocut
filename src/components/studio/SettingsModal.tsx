import { useEffect, useState } from "react";
import { clearByokKeys, readByokKeys, saveByokKeys } from "@/lib/byok";
import { useAuth } from "@/lib/auth";
import { clearLocalDatabase } from "@/lib/db";

/* Subtle Studio Settings modal.
   - Contains collapsed/hidden "Advanced (BYOK)" disclosure toggle
   - Contains Danger Zone -> Delete Account with typed "DELETE" confirmation */

export default function SettingsModal({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved?: (msg: string) => void;
}) {
  const { user, signOut, getAccessToken } = useAuth();
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [groqKey, setGroqKey] = useState("");
  const [geminiKey, setGeminiKey] = useState("");

  const [dangerOpen, setDangerOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteErr, setDeleteErr] = useState("");

  useEffect(() => {
    if (!open) return;
    const cur = readByokKeys();
    setEnabled(cur.enabled);
    setGroqKey(cur.groqKey);
    setGeminiKey(cur.geminiKey);
    setAdvancedOpen(false);
    setDangerOpen(false);
    setDeleteConfirm("");
    setDeleteErr("");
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

  const handleDeleteAccount = async () => {
    if (deleteConfirm.trim() !== "DELETE") return;
    setDeleting(true);
    setDeleteErr("");
    try {
      const base = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, "");
      if (user && base) {
        const token = await getAccessToken();
        if (!token) throw new Error("Session expired — please sign in again.");
        const res = await fetch(`${base}/api/account`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) throw new Error(`Deletion failed (${res.status})`);
      }
      await clearLocalDatabase();
      if (user) await signOut();
      onSaved?.("Account and local data deleted permanently");
      onClose();
    } catch (e) {
      setDeleteErr((e as Error).message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="zerocut-settings-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-line bg-panel p-5 text-cream max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 id="zerocut-settings-title" className="font-display font-bold text-lg">
            Studio Settings
          </h2>
          <button
            onClick={onClose}
            aria-label="Close settings"
            className="chip rounded-lg w-8 h-8 grid place-items-center text-sm hover:border-accent"
          >
            ✕
          </button>
        </div>

        <p className="text-xs text-dune-400 leading-relaxed mb-4">
          All video decoding, silence detection, timeline edits, and exports stay
          on your device. AI Magic Cut uploads only compact 16 kHz audio (max 15 MB).
        </p>

        {/* Collapsed / hidden Advanced (BYOK) toggle */}
        <div className="border border-line rounded-xl bg-panel2 overflow-hidden mb-3">
          <button
            type="button"
            onClick={() => setAdvancedOpen((v) => !v)}
            aria-expanded={advancedOpen}
            className="w-full flex items-center justify-between px-3.5 py-2.5 text-left text-xs font-semibold text-dune-300 hover:text-cream"
          >
            <span>Advanced (BYOK)</span>
            <span className="font-mono text-dune-500">{advancedOpen ? "▾" : "▸"}</span>
          </button>

          {advancedOpen && (
            <div className="px-3.5 pb-3.5 pt-1 border-t border-line space-y-3">
              <p className="text-[11px] text-dune-400 leading-relaxed">
                Optional: use your own provider keys stored only in this browser&apos;s{" "}
                <code className="font-mono text-dune-200">localStorage</code>. Keys are sent
                only as request headers when running AI Magic Cut and are never logged.
              </p>

              <label className="flex items-center gap-2 text-xs text-cream cursor-pointer">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                />
                Use my own keys (skip ZeroCut credits)
              </label>

              <div>
                <label htmlFor="byok-groq" className="block text-[11px] text-dune-400 mb-1">
                  Groq API Key (required for BYOK — Whisper STT + Llama fallback)
                </label>
                <input
                  id="byok-groq"
                  type="password"
                  autoComplete="off"
                  value={groqKey}
                  onChange={(e) => setGroqKey(e.target.value)}
                  placeholder="gsk_…"
                  className="w-full bg-ink border border-line rounded-lg px-2.5 py-1.5 text-xs font-mono focus:outline-none focus:border-accent"
                />
              </div>

              <div>
                <label htmlFor="byok-gemini" className="block text-[11px] text-dune-400 mb-1">
                  Gemini API Key (optional — primary LLM blueprint pass)
                </label>
                <input
                  id="byok-gemini"
                  type="password"
                  autoComplete="off"
                  value={geminiKey}
                  onChange={(e) => setGeminiKey(e.target.value)}
                  placeholder="AIza…"
                  className="w-full bg-ink border border-line rounded-lg px-2.5 py-1.5 text-xs font-mono focus:outline-none focus:border-accent"
                />
              </div>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={handleClear}
                  className="text-[11px] text-cut hover:underline"
                >
                  Clear stored keys
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Danger Zone -> Delete Account */}
        <div className="border border-cut/40 rounded-xl bg-cut/5 overflow-hidden">
          <button
            type="button"
            onClick={() => setDangerOpen((v) => !v)}
            aria-expanded={dangerOpen}
            className="w-full flex items-center justify-between px-3.5 py-2.5 text-left text-xs font-semibold text-cut"
          >
            <span>Danger Zone — Delete Account</span>
            <span className="font-mono">{dangerOpen ? "▾" : "▸"}</span>
          </button>

          {dangerOpen && (
            <div className="px-3.5 pb-3.5 pt-2 border-t border-cut/30 space-y-2.5">
              <p className="text-[11px] text-dune-300 leading-relaxed">
                {user
                  ? `Permanently delete ${user.email}, cloud credits, project metadata, and local IndexedDB data.`
                  : "Clears all locally stored IndexedDB projects and caches on this browser."}
              </p>
              <input
                type="text"
                value={deleteConfirm}
                onChange={(e) => setDeleteConfirm(e.target.value)}
                placeholder='Type "DELETE" to confirm'
                autoComplete="off"
                className="w-full bg-ink border border-cut/50 rounded-lg px-2.5 py-1.5 text-xs font-mono text-cream focus:outline-none focus:border-cut"
              />
              {deleteErr && <p className="text-[11px] text-cut">{deleteErr}</p>}
              <button
                type="button"
                disabled={deleting || deleteConfirm.trim() !== "DELETE"}
                onClick={() => void handleDeleteAccount()}
                className="w-full rounded-lg bg-cut text-cream text-xs font-bold py-2 disabled:opacity-40"
              >
                {deleting ? "Deleting…" : user ? "Permanently Delete Account" : "Clear All Local Data"}
              </button>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 mt-5">
          <button
            type="button"
            onClick={onClose}
            className="chip rounded-lg px-3.5 py-2 text-xs hover:border-accent"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="btn-accent rounded-lg px-4 py-2 text-xs"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
