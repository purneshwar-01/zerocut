import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/lib/auth";

/* Paper & Ink Avatar + Dropdown Menu.
   - Landing (light): cream surface, ink border, hard ink offset shadow
   - Studio (dark): panel surface, line border, hard offset shadow
   - Clean header: NO credits badge pill beside avatar; credits live inside dropdown
   - Menu items: "Sign out" and "Delete account" (/delete-account) */
export default function AuthButton({ variant }: { variant: "light" | "dark" }) {
  const { configured, user, plan, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setImgFailed(false);
  }, [user?.avatarUrl]);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!configured || !user) return null;

  const initial = (user.name || user.email || "?").trim().charAt(0).toUpperCase();
  const isDark = variant === "dark";
  const isLifetime = plan?.plan === "lifetime" || plan?.isLifetime === true;

  return (
    <div ref={wrapRef} className="relative flex items-center shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Account menu"
        className={`w-[34px] h-[34px] rounded-full border-2 overflow-hidden grid place-items-center transition-transform hover:scale-105 focus:outline-none ${
          isDark
            ? "border-accent bg-panel2 text-cream"
            : "border-ink bg-cream text-ink shadow-[2px_2px_0_0_var(--color-ink)]"
        }`}
      >
        {user.avatarUrl && !imgFailed ? (
          <img
            src={user.avatarUrl}
            alt={user.name || user.email}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <span className="text-xs font-bold leading-none">{initial}</span>
        )}
      </button>

      {open && (
        <div
          role="menu"
          className={`absolute right-0 top-[44px] w-64 rounded-xl border-2 overflow-hidden z-50 ${
            isDark
              ? "bg-panel border-line text-cream shadow-[5px_5px_0_0_#0a0907]"
              : "bg-cream border-ink text-ink shadow-[5px_5px_0_0_var(--color-ink)]"
          }`}
        >
          {/* User identity & plan/credits */}
          <div className={`px-4 py-3.5 border-b-2 ${isDark ? "border-line bg-panel2/60" : "border-ink bg-sand/60"}`}>
            {user.name && user.name !== user.email && (
              <div className="font-display font-bold text-sm truncate leading-tight">
                {user.name}
              </div>
            )}
            <div className={`text-[11px] font-mono truncate mt-0.5 ${isDark ? "text-dune-400" : "text-dune-600"}`}>
              {user.email}
            </div>
            <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] font-mono">
              <span
                className={`px-2 py-0.5 rounded-md font-bold uppercase tracking-wider text-[10px] border ${
                  isLifetime
                    ? isDark
                      ? "bg-accent/20 border-accent text-accent"
                      : "bg-brand text-cream border-ink"
                    : isDark
                      ? "bg-ink border-line text-cream"
                      : "bg-cream border-ink text-ink"
                }`}
              >
                {isLifetime ? "LIFETIME" : plan?.plan ?? "free"}
              </span>
              {isLifetime ? (
                <span className={`font-bold ${isDark ? "text-keep" : "text-ink"}`}>
                  Unlimited edits
                </span>
              ) : (
                plan && plan.credits !== null && (
                  <span className={`font-bold tabular-nums ${isDark ? "text-gold" : "text-brand"}`}>
                    {plan.credits} {plan.credits === 1 ? "credit" : "credits"}
                  </span>
                )
              )}
            </div>
          </div>

          {/* Menu actions */}
          <div className="p-1.5 space-y-0.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                void signOut();
              }}
              className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-bold transition-colors ${
                isDark
                  ? "text-cream hover:bg-panel2"
                  : "text-ink hover:bg-sand"
              }`}
            >
              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5M21 12H9" />
              </svg>
              <span>Sign out</span>
            </button>

            <div className={`my-1 border-t ${isDark ? "border-line" : "border-ink/15"}`} />

            <Link
              to="/delete-account"
              role="menuitem"
              onClick={() => setOpen(false)}
              className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-bold transition-colors ${
                isDark
                  ? "text-cut hover:bg-cut/15"
                  : "text-brand hover:bg-brand/10"
              }`}
            >
              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
              </svg>
              <span>Delete account</span>
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
