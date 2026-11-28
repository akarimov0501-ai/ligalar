import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { getConfiguredSiteOrigin, getSupabaseConfig, isSupabaseConfigured } from "@/lib/supabase/config";
import { getSafeNextPath } from "@/lib/redirects";
import type { Database } from "@/lib/supabase/types";
import { redirectWithCookies, supabaseCookieOptions } from "@/lib/supabase/cookies";

function readRequestCookies(request: Request) {
  const header = request.headers.get("cookie");
  if (!header) return [];

  return header.split(";").flatMap((entry) => {
    const separator = entry.indexOf("=");
    if (separator < 0) return [];
    const name = entry.slice(0, separator).trim();
    const rawValue = entry.slice(separator + 1).trim();
    if (!name) return [];
    try {
      return [{ name, value: decodeURIComponent(rawValue) }];
    } catch {
      return [{ name, value: rawValue }];
    }
  });
}

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const siteOrigin = getConfiguredSiteOrigin(requestUrl.origin);
  const code = requestUrl.searchParams.get("code");
  const next = getSafeNextPath(requestUrl.searchParams.get("next"));

  if (!isSupabaseConfigured) {
    return NextResponse.redirect(new URL("/login?error=configuration", siteOrigin));
  }

  if (!code) {
    // Supabase forwards provider errors here, e.g. when the user cancels the Google consent screen.
    const providerError = requestUrl.searchParams.get("error");
    const reason = providerError === "access_denied" ? "oauth_cancelled" : providerError ? "oauth_failed" : "missing_code";
    return NextResponse.redirect(new URL(`/login?error=${reason}`, siteOrigin));
  }

  const { url, key } = getSupabaseConfig();
  const requestCookies = readRequestCookies(request);
  const response = NextResponse.redirect(new URL(next, siteOrigin));
  const supabase = createServerClient<Database>(url, key, {
    cookieOptions: supabaseCookieOptions,
    cookies: {
      getAll() {
        return requestCookies;
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers).forEach(([key, value]) => response.headers.set(key, value));
      }
    }
  });

  try {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      return redirectWithCookies(new URL("/login?error=invalid_callback", siteOrigin), response);
    }
  } catch {
    return redirectWithCookies(new URL("/login?error=invalid_callback", siteOrigin), response);
  }

  return response;
}

