/* Guest-first auth context. When Supabase is not configured, everything is a
   safe no-op: users stay guests and the local (IndexedDB) experience is intact. */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { getSupabase, supabaseConfigured } from "./supabase";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  avatarUrl: string;
}

export interface PlanInfo {
  plan: string; // "free" | "pro"
  credits: number | null;
}

interface AuthApi {
  configured: boolean;
  user: AuthUser | null;
  plan: PlanInfo | null;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthApi>({
  configured: supabaseConfigured,
  user: null,
  plan: null,
  signInWithGoogle: async () => {},
  signOut: async () => {},
});

export const useAuth = (): AuthApi => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [plan, setPlan] = useState<PlanInfo | null>(null);

  // session bootstrap + listener
  useEffect(() => {
    const sb = getSupabase();
    if (!sb) return;
    let cancelled = false;
    const applySession = async () => {
      try {
        const { data } = await sb.auth.getSession();
        if (cancelled) return;
        const u = data.session?.user;
        setUser(
          u
            ? {
                id: u.id,
                email: u.email ?? "",
                name:
                  (u.user_metadata?.full_name as string | undefined) ??
                  (u.email ?? ""),
                avatarUrl: (u.user_metadata?.avatar_url as string | undefined) ?? "",
              }
            : null
        );
      } catch {
        /* guest mode */
      }
    };
    void applySession();
    const { data: sub } = sb.auth.onAuthStateChange(() => {
      void applySession();
    });
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  // plan + credits via the API worker (best-effort; badge only)
  useEffect(() => {
    if (!user) {
      setPlan(null);
      return;
    }
    const base = import.meta.env.VITE_API_BASE_URL as string | undefined;
    if (!base) {
      setPlan({ plan: "free", credits: null });
      return;
    }
    const sb = getSupabase();
    if (!sb) return;
    let cancelled = false;
    void (async () => {
      try {
        const { data } = await sb.auth.getSession();
        const token = data.session?.access_token;
        if (!token || cancelled) return;
        const res = await fetch(`${base.replace(/\/+$/, "")}/api/me`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) throw new Error(String(res.status));
        const j = (await res.json()) as { plan?: string; credits?: number };
        if (!cancelled) {
          setPlan({
            plan: j.plan ?? "free",
            credits: typeof j.credits === "number" ? j.credits : null,
          });
        }
      } catch {
        if (!cancelled) setPlan({ plan: "free", credits: null });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  const signInWithGoogle = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) return;
    await sb.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: window.location.origin + window.location.pathname,
      },
    });
  }, []);

  const signOut = useCallback(async () => {
    const sb = getSupabase();
    if (sb) await sb.auth.signOut();
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({ configured: supabaseConfigured, user, plan, signInWithGoogle, signOut }),
    [user, plan, signInWithGoogle, signOut]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
