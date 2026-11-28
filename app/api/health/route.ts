import { isSupabaseConfigured, supabaseKey, supabaseUrl } from "@/lib/supabase/config";

export const dynamic = "force-dynamic";

// A paused or unreachable Supabase project makes every page fail, so uptime
// monitors should see it here too, not only `{ status: "ok" }` from Next.js.
async function checkSupabase() {
  if (!isSupabaseConfigured) return false;
  try {
    const response = await fetch(new URL("/auth/v1/health", supabaseUrl), {
      headers: { apikey: supabaseKey },
      cache: "no-store",
      signal: AbortSignal.timeout(5000)
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function GET() {
  const supabaseReachable = await checkSupabase();
  return Response.json(
    { status: supabaseReachable ? "ok" : "degraded", supabaseConfigured: isSupabaseConfigured, supabaseReachable, timestamp: new Date().toISOString() },
    { status: supabaseReachable ? 200 : 503, headers: { "Cache-Control": "no-store" } }
  );
}
