import { useAuth } from "@/lib/auth";

/* Google "G" mark — inline SVG so no external asset is needed. */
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

/* Themed auth widget.
   variant="light" -> landing Nav (paper surfaces)
   variant="dark"  -> Studio header (ink surfaces)
   Guest-first: renders NOTHING when Supabase is not configured. */
export default function AuthButton({ variant }: { variant: "light" | "dark" }) {
  const { configured, user, plan, signInWithGoogle, signOut } = useAuth();

  if (!configured) return null;

  if (!user) {
    return (
      <button
        onClick={() => void signInWithGoogle()}
        className={
          variant === "dark"
            ? "chip rounded-lg px-3 py-1.5 text-xs font-semibold hover:border-accent transition-colors flex items-center gap-2"
            : "tag px-4 py-2 text-[13px] hover:bg-sand transition-colors flex items-center gap-2"
        }
        aria-label="Sign in with Google"
      >
        <GoogleG className="w-4 h-4" />
        {variant === "dark" ? "Sign in" : "Sign in with Google"}
      </button>
    );
  }

  const initial = (user.name || user.email || "?").trim().charAt(0).toUpperCase();

  return (
    <div className="flex items-center gap-2">
      {plan && (
        <span
          className={`hidden sm:inline rounded-md px-2 py-1 text-[11px] font-mono font-bold ${
            variant === "dark" ? "chip text-gold" : "tag text-[11px] text-dune-600"
          }`}
          title={
            plan.credits === null
              ? `Plan: ${plan.plan}`
              : `Plan: ${plan.plan} · ${plan.credits} credits left`
          }
        >
          {plan.plan}
          {plan.credits !== null ? ` · ${plan.credits} credits` : ""}
        </span>
      )}
      {user.avatarUrl ? (
        <img
          src={user.avatarUrl}
          alt={user.name || user.email}
          referrerPolicy="no-referrer"
          className={`w-7 h-7 rounded-full border-2 object-cover ${
            variant === "dark" ? "border-accent" : "border-ink"
          }`}
        />
      ) : (
        <span
          className={`w-7 h-7 rounded-full border-2 grid place-items-center text-xs font-bold ${
            variant === "dark"
              ? "border-accent bg-panel2 text-cream"
              : "border-ink bg-cream text-ink"
          }`}
        >
          {initial}
        </span>
      )}
      <button
        onClick={() => void signOut()}
        className={
          variant === "dark"
            ? "chip rounded-lg px-2.5 py-1.5 text-xs text-dune-400 hover:text-cream hover:border-accent transition-colors"
            : "text-[13px] font-medium text-dune-600 hover:text-ink underline-offset-4 hover:underline decoration-2"
        }
        aria-label="Sign out"
      >
        Sign out
      </button>
    </div>
  );
}
