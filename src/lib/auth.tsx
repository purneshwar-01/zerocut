/* Auth context (Sprint 1A).
   Exposes `loading` so /studio shows a clean loading screen without flashing
   Studio UI while the Supabase session initializes. */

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
  plan: string; // "free" | "pro" | "lifetime"
  isLifetime?: boolean;
  credits: number | null;
}

interface AuthApi {
  configured: boolean;
  loading: boolean;
  user: AuthUser | null;
  plan: PlanInfo | null;
  signInWithGoogle: (redirectPath?: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshPlan: () => Promise<void>;
  getAccessToken: () => Promise<string | null>;
}

const Ctx = createContext<AuthApi>({
  configured: supabaseConfigured,
  loading: supabaseConfigured,
  user: null,
  plan: null,
  signInWithGoogle: async () => {},
  signOut: async () => {},
  refreshPlan: async () => {},
  getAccessToken: async () => null,
});

export const useAuth = (): AuthApi => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [plan, setPlan] = useState<PlanInfo | null>(null);
  const [loading, setLoading] = useState<boolean>(supabaseConfigured);

  // session bootstrap + listener
  useEffect(() => {
    const sb = getSupabase();
    if (!sb) {
      setLoading(false);
      return;
    }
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
        if (!cancelled) setUser(null);
      } finally {
        if (!cancelled) setLoading(false);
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

  const fetchPlan = useCallback(async () => {
    const base = import.meta.env.VITE_API_BASE_URL as string | undefined;
    if (!base) {
      setPlan({ plan: "free", credits: null });
      return;
    }
    const sb = getSupabase();
    if (!sb) return;
    try {
      const { data } = await sb.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return;
      const res = await fetch(`${base.replace(/\/+$/, "")}/api/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(String(res.status));
      const j = (await res.json()) as { plan?: string; isLifetime?: boolean; credits?: number };
      const isLifetime = j.isLifetime === true || j.plan === "lifetime";
      setPlan({
        plan: isLifetime ? "lifetime" : j.plan ?? "free",
        isLifetime,
        credits: typeof j.credits === "number" ? j.credits : null,
      });
    } catch {
      setPlan({ plan: "free", credits: null });
    }
  }, []);

  useEffect(() => {
    if (!user) {
      setPlan(null);
      return;
    }
    void fetchPlan();
  }, [user, fetchPlan]);

  const getAccessToken = useCallback(async (): Promise<string | null> => {
    const sb = getSupabase();
    if (!sb) return null;
    try {
      const { data } = await sb.auth.getSession();
      return data.session?.access_token ?? null;
    } catch {
      return null;
    }
  }, []);

  const signInWithGoogle = useCallback(async (redirectPath?: string) => {
    const sb = getSupabase();
    if (!sb) return;
    const nextPath = redirectPath && redirectPath.startsWith("/") ? redirectPath : window.location.pathname;
    await sb.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: window.location.origin + nextPath,
      },
    });
  }, []);

  const signOut = useCallback(async () => {
    const sb = getSupabase();
    if (sb) await sb.auth.signOut();
    setUser(null);
    setPlan(null);
  }, []);

  const value = useMemo(
    () => ({
      configured: supabaseConfigured,
      loading,
      user,
      plan,
      signInWithGoogle,
      signOut,
      refreshPlan: fetchPlan,
      getAccessToken,
    }),
    [loading, user, plan, signInWithGoogle, signOut, fetchPlan, getAccessToken]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
