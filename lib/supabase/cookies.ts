import { NextResponse } from "next/server";
import { isInternalPreviewEnabled } from "@/lib/preview";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
// The same check as proxy.ts: a stray INTERNAL_PREVIEW_ENABLED on production (not a
// Vercel preview) must not drop the Secure flag from the session cookies.
const secure = process.env.NODE_ENV === "production" && !isInternalPreviewEnabled() && (!siteUrl || siteUrl.startsWith("https://"));

export const supabaseCookieOptions = {
  path: "/",
  sameSite: "lax" as const,
  secure
};

// Redirects while keeping the cookies (refreshed session) and headers already set on response.
export function redirectWithCookies(url: URL, response: NextResponse) {
  const redirect = NextResponse.redirect(url);
  response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
  response.headers.forEach((value, key) => {
    if (key.toLowerCase() !== "location") redirect.headers.set(key, value);
  });
  return redirect;
}
