import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "./types";
import { getSupabaseConfig } from "./config";
import { supabaseCookieOptions } from "./cookies";

type BrowserClientOptions = {
  persistSession?: boolean;
};

export function createSupabaseBrowserClient(options: BrowserClientOptions = {}) {
  const { url, key } = getSupabaseConfig();

  return createBrowserClient<Database>(url, key, {
    cookieOptions: supabaseCookieOptions,
    auth: {
      autoRefreshToken: true,
      detectSessionInUrl: true,
      persistSession: options.persistSession ?? true
    }
  });
}

