import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth";

/* Compact circular Google profile photo avatar with dropdown menu.
   Shows user email, remaining AI credits, and Sign Out.
   Landing navbar (variant="light") renders NOTHING when logged out. */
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

  return (
    <div ref={wrapRef} className="relative flex items-center gap-2 shrink-0">
      {isDark && plan && plan.credits !== null && (
        <span
          className="hidden sm:inline chip rounded-md px-2 py-1 text-[11px] font-mono font-bold text-gold tabular-nums"
          title={`Plan: ${plan.plan} · ${plan.credits} AI credits left`}
        >
          {plan.credits} cr
        </span>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Account menu"
        className={`w-[34px] h-[34px] rounded-full border-2 overflow-hidden grid place-items-center transition-transform hover:scale-105 focus:outline-none ${
          isDark
            ? "border-accent bg-panel2 text-cream"
            : "border-ink bg-cream text-ink"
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
          className={`absolute right-0 top-[42px] w-60 rounded-xl border-2 p-3 z-50 ${
            isDark
              ? "bg-panel border-line text-cream shadow-[4px_4px_0_0_#000]"
              : "bg-cream border-ink text-ink shadow-[4px_4px_0_0_var(--color-ink)]"
          }`}
        >
          <div className="pb-2.5 mb-2.5 border-b border-current/15">
            {user.name && user.name !== user.email && (
              <div className="text-xs font-bold truncate">{user.name}</div>
            )}
            <div className={`text-[11px] font-mono truncate ${isDark ? "text-dune-400" : "text-dune-600"}`}>
              {user.email}
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px] font-mono">
              <span className={isDark ? "text-dune-400" : "text-dune-600"}>
                Plan: <strong className={isDark ? "text-cream uppercase" : "text-ink uppercase"}>{plan?.plan ?? "free"}</strong>
              </span>
              {plan && plan.credits !== null && (
                <span className={`font-bold tabular-nums ${isDark ? "text-gold" : "text-brand"}`}>
                  {plan.credits} AI credits
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              void signOut();
            }}
            className={`w-full text-left rounded-lg px-2.5 py-2 text-xs font-bold transition-colors ${
              isDark
                ? "text-cut hover:bg-cut/15"
                : "text-brand hover:bg-sand"
            }`}
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
