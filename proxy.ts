import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { getSupabaseConfig, isSupabaseConfigured } from "@/lib/supabase/config";
import { isInternalPreviewEnabled } from "@/lib/preview";
import type { Database } from "@/lib/supabase/types";
import { redirectWithCookies, supabaseCookieOptions } from "@/lib/supabase/cookies";
import { getSafeNextPath, protectedRoutePrefixes, publicRoutePaths } from "@/lib/redirects";

const protectedPaths = protectedRoutePrefixes;

export async function proxy(request: NextRequest) {
  if (isInternalPreviewEnabled()) {
    return NextResponse.next({ request });
  }

  if (!isSupabaseConfigured) {
    return NextResponse.next({ request });
  }

  const response = NextResponse.next({ request });
  const { url, key } = getSupabaseConfig();
  const supabase = createServerClient<Database>(url, key, {
    cookieOptions: supabaseCookieOptions,
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value, options }) => {
          request.cookies.set(name, value);
          response.cookies.set(name, value, options);
        });
        Object.entries(headers).forEach(([key, value]) => response.headers.set(key, value));
      }
    }
  });

  const pathname = request.nextUrl.pathname;
  const isProtected = !publicRoutePaths.includes(pathname) && protectedPaths.some((path) => pathname === path || pathname.startsWith(`${path}/`));
  const needsAuthCheck = isProtected || pathname === "/login";
  if (!needsAuthCheck) {
    return response;
  }

  let user = null;

  // getClaims verifies the JWT locally against the project's signing keys, so a
  // navigation no longer waits for a round trip to Supabase Auth.
  try {
    const result = await supabase.auth.getClaims();
    if (result.error && result.error.name !== "AuthSessionMissingError") {
      return response;
    }
    user = result.data?.claims?.sub ? result.data.claims : null;
  } catch {
    return response;
  }

  if (!user && isProtected) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.search = "";
    loginUrl.searchParams.set("next", `${pathname}${request.nextUrl.search}`);
    return redirectWithCookies(loginUrl, response);
  }

  if (user) {
    try {
      const { data: assurance, error: assuranceError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (!assuranceError && assurance) {
        const needsSecondFactor = assurance.currentLevel === "aal1" && assurance.nextLevel === "aal2";
        const shouldEnforceMfa = isProtected || pathname === "/login";

        if (needsSecondFactor && shouldEnforceMfa && pathname !== "/mfa") {
          const mfaUrl = request.nextUrl.clone();
          const intendedNext = pathname === "/login"
            ? getSafeNextPath(request.nextUrl.searchParams.get("next"))
            : `${pathname}${request.nextUrl.search}`;
          mfaUrl.pathname = "/mfa";
          mfaUrl.search = "";
          mfaUrl.searchParams.set("next", intendedNext);
          return redirectWithCookies(mfaUrl, response);
        }

        if (pathname === "/mfa" && !needsSecondFactor) {
          const targetPath = getSafeNextPath(request.nextUrl.searchParams.get("next"));
          const targetUrl = new URL(targetPath, request.nextUrl.origin);
          return redirectWithCookies(targetUrl, response);
        }
      }
    } catch {
      return response;
    }
  }

  // A code-only (anonymous) session may still need the Google button: e.g. after
  // a mistyped code, /dashboard sends it to /join, whose link leads back here.
  if (user && !user.is_anonymous && pathname === "/login") {
    const dashboardUrl = request.nextUrl.clone();
    dashboardUrl.pathname = "/dashboard";
    dashboardUrl.search = "";
    return redirectWithCookies(dashboardUrl, response);
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map)$).*)"]
};
