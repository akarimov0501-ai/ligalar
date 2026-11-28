import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type { Database } from "./types";
import { supabaseCookieOptions } from "./cookies";
import { getSupabaseConfig } from "./config";

export type ServerUser = {
  id: string;
  email?: string;
  is_anonymous: boolean;
  user_metadata: Record<string, unknown>;
};

// Reads the signed-in user from the verified JWT claims instead of asking
// Supabase Auth, which saves a network round trip on every page render.
export async function getServerUser(supabase: SupabaseClient<Database>): Promise<ServerUser | null> {
  const { data, error } = await supabase.auth.getClaims();
  if (error && error.name !== "AuthSessionMissingError") {
    throw error;
  }
  const claims = data?.claims;
  if (!claims?.sub) return null;
  return {
    id: claims.sub,
    email: claims.email || undefined,
    is_anonymous: claims.is_anonymous === true,
    user_metadata: claims.user_metadata ?? {}
  };
}

export async function createSupabaseServerClient() {
  const cookieStore = await cookies();
  const { url, key } = getSupabaseConfig();

  return createServerClient<Database>(url, key, {
    cookieOptions: supabaseCookieOptions,
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          return;
        }
      }
    }
  });
}


// Captains are never organization members. Without a membership, captains go
// to their portal, code-only (anonymous) sessions back to /join, and Google
// accounts to "create an organization".
export async function getPathForUserWithoutMembership(supabase: SupabaseClient<Database>, user: Pick<ServerUser, "is_anonymous">) {
  const { data: seats, error } = await supabase.rpc("get_captain_seats");
  if (!error && seats && seats.length > 0) return "/captain";
  return user.is_anonymous ? "/join" : "/onboarding";
}
