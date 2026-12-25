import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/lib/auth";
import { clearLocalDatabase } from "@/lib/db";

/* Publicly accessible Web Account Deletion page (Google Play Store requirement). */

export default function DeleteAccount() {
  const { configured, user, signInWithGoogle, signOut, getAccessToken } = useAuth();
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  const handleDelete = async () => {
    if (confirmText.trim() !== "DELETE") return;
    const base = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, "");
    if (!base) {
      setMessage({
        tone: "err",
        text: "API endpoint is not configured in this build. Local browser data will still be cleared below.",
      });
      await clearLocalDatabase();
      return;
    }

    setBusy(true);
    setMessage(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        setMessage({ tone: "err", text: "Please sign in first to delete your cloud account." });
        return;
      }
      const res = await fetch(`${base}/api/account`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        throw new Error(`Account deletion failed (${res.status})`);
      }
      await clearLocalDatabase();
      await signOut();
      setConfirmText("");
      setMessage({
        tone: "ok",
        text: "Your ZeroCut account, cloud metadata, and local browser projects have been permanently deleted.",
      });
    } catch (e) {
      setMessage({ tone: "err", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-paper text-ink px-5 py-12">
      <div className="max-w-2xl mx-auto">
        <Link to="/" className="inline-flex items-center gap-2 font-display font-bold text-lg mb-8">
          <img src="/icon.svg" alt="ZeroCut" className="w-7 h-7" />
          Zero<span className="text-brand">Cut</span>
        </Link>

        <div className="card-ink p-8 space-y-5">
          <div>
            <div className="font-mono text-xs font-bold uppercase tracking-widest text-cut mb-2">
              Account Deletion
            </div>
            <h1 className="font-display font-extrabold text-3xl">Delete your ZeroCut account</h1>
            <p className="text-sm text-dune-600 mt-2 leading-relaxed">
              This permanently removes your Supabase Auth user, profile, credit balance, project
              metadata, usage logs, and all locally cached IndexedDB projects on this browser. This
              action cannot be undone.
            </p>
          </div>

          {!user ? (
            <div className="rounded-xl border-2 border-ink bg-sand p-5 space-y-3">
              <p className="text-sm text-ink font-medium">
                Sign in with the Google account you want to delete, or clear local browser data
                if you only used ZeroCut as a guest.
              </p>
              <div className="flex flex-wrap gap-3">
                {configured && (
                  <button
                    onClick={() => void signInWithGoogle()}
                    className="btn btn-primary px-5 py-2.5 text-xs"
                  >
                    Sign in with Google
                  </button>
                )}
                <button
                  onClick={() => {
                    void clearLocalDatabase().then(() =>
                      setMessage({ tone: "ok", text: "Local browser projects and caches cleared." })
                    );
                  }}
                  className="btn btn-ghost px-5 py-2.5 text-xs"
                >
                  Clear local data only
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border-2 border-cut bg-cream p-5 space-y-4">
              <div className="text-sm">
                Signed in as <strong className="font-mono">{user.email}</strong>
              </div>
              <div>
                <label htmlFor="delete-confirm" className="block text-xs font-bold uppercase tracking-wider text-dune-600 mb-1.5">
                  Type DELETE to confirm permanent account deletion
                </label>
                <input
                  id="delete-confirm"
                  type="text"
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder="DELETE"
                  autoComplete="off"
                  className="w-full rounded-lg border-2 border-ink bg-paper px-3 py-2 font-mono text-sm focus:outline-none focus:border-brand"
                />
              </div>
              <button
                type="button"
                disabled={busy || confirmText.trim() !== "DELETE"}
                onClick={() => void handleDelete()}
                className="btn px-5 py-2.5 text-xs bg-cut text-cream border-2 border-ink disabled:opacity-40"
                style={{ boxShadow: "4px 4px 0 0 #171410" }}
              >
                {busy ? "Deleting account…" : "Permanently delete account"}
              </button>
            </div>
          )}

          {message && (
            <div
              role="status"
              className={`rounded-xl border-2 p-3.5 text-sm font-medium ${
                message.tone === "ok"
                  ? "border-keep bg-keep/10 text-ink"
                  : "border-cut bg-cut/10 text-cut"
              }`}
            >
              {message.text}
            </div>
          )}

          <div className="pt-2 text-xs text-dune-600 flex flex-wrap gap-4">
            <Link to="/privacy" className="underline hover:text-ink">Privacy Policy</Link>
            <Link to="/terms" className="underline hover:text-ink">Terms of Service</Link>
            <Link to="/studio" className="underline hover:text-ink">Back to Studio</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
