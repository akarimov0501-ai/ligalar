export const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
export const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "";
export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseKey);

export function getConfiguredSiteOrigin(fallback: string) {
  if (!siteUrl) {
    return fallback;
  }

  try {
    return new URL(siteUrl).origin;
  } catch {
    return fallback;
  }
}

export function getSupabaseConfig() {
  if (!isSupabaseConfigured) {
    throw new Error("Supabase environment variables are not configured");
  }

  return { url: supabaseUrl, key: supabaseKey };
}

