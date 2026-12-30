/* Supabase client — OPTIONAL. ZeroCut is guest-first: every feature works
   locally with zero login. If the env vars below are not set, this module
   reports `configured: false` and the auth UI simply does not render. */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabaseConfigured = Boolean(url && anonKey);

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient | null {
  if (!supabaseConfigured) return null;
  if (!client) {
    try {
      client = createClient(url!, anonKey!, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      });
    } catch (e) {
      console.warn("Supabase init failed — running in guest mode.", e);
      return null;
    }
  }
  return client;
}
