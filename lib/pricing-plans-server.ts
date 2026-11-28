import "server-only";
import { createClient } from "@supabase/supabase-js";
import { isInternalPreviewEnabled } from "@/lib/preview";
import { fallbackPricingPlans } from "@/lib/pricing-plans";
import { logServerError } from "@/lib/observability";
import { isSupabaseConfigured, supabaseKey, supabaseUrl } from "@/lib/supabase/config";
import type { Database, PricingPlanSummary } from "@/lib/supabase/types";

// Prices change rarely: the list is cached for 5 minutes across requests.
const PLANS_REVALIDATE_SECONDS = 300;

// The active plans for the public /pricing page, read without a session (anon may call
// list_pricing_plans). Falls back to the last known plans when the database is unavailable.
export async function loadPublicPricingPlans(): Promise<PricingPlanSummary[]> {
  if (!isSupabaseConfigured || isInternalPreviewEnabled()) return fallbackPricingPlans;

  try {
    const supabase = createClient<Database>(supabaseUrl, supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: (input, init) => fetch(input, { ...init, next: { revalidate: PLANS_REVALIDATE_SECONDS } }) }
    });
    const { data, error } = await supabase.rpc("list_pricing_plans");
    if (error || !data || data.length === 0) throw error ?? new Error("No pricing plans");
    return data;
  } catch (error) {
    logServerError("pricing-plans", error);
    return fallbackPricingPlans;
  }
}
