import { getServerI18n } from "@/lib/i18n/server";
import { NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient, getServerUser } from "@/lib/supabase/server";
import { createRateLimiter, getClientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

// Promo codes are secrets: the database checks them only for a signed-in organizer and
// throttles failures per account (check_promo_code); this per-IP cap only spares the database.
const checkQuoteRateLimit = createRateLimiter({ limit: 10, windowMs: 60_000 });

type QuoteRequest = {
  planCode?: unknown;
  promoCode?: unknown;
};

function normalizePlanCode(value: unknown) {
  if (typeof value !== "string") return "";
  return value.trim().toLowerCase().slice(0, 64);
}

function normalizePromoCode(value: unknown) {
  if (typeof value !== "string") return "";
  return value.trim().toUpperCase().slice(0, 64);
}

export async function POST(request: Request) {
  const { t } = await getServerI18n();
  if (!isSupabaseConfigured) {
    return NextResponse.json({ error: "pricing_unavailable" }, { status: 503 });
  }

  const rateLimit = checkQuoteRateLimit(getClientIp(request.headers));
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "rate_limited", message: t("Juda ko‘p urinish. Birozdan keyin qayta urinib ko‘ring.") },
      { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds), "Cache-Control": "no-store" } }
    );
  }

  let body: QuoteRequest;
  try {
    body = (await request.json()) as QuoteRequest;
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const planCode = normalizePlanCode(body.planCode);
  const promoCode = normalizePromoCode(body.promoCode);

  if (!planCode || !/^[a-z0-9_]+$/.test(planCode)) {
    return NextResponse.json({ error: "invalid_plan" }, { status: 400 });
  }

  if (promoCode && !/^[A-Z0-9_-]+$/.test(promoCode)) {
    return NextResponse.json(
      { error: "invalid_promo", message: t("Promokod formati noto‘g‘ri.") },
      { status: 400 }
    );
  }

  const supabase = await createSupabaseServerClient();
  const user = await getServerUser(supabase).catch(() => null);
  if (!user || user.is_anonymous) {
    return NextResponse.json(
      { error: "login_required", message: t("Promokodni tekshirish uchun Google orqali tizimga kiring.") },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { data, error } = await supabase.rpc("check_promo_code", {
    p_plan_code: planCode,
    p_promo_code: promoCode || null
  });

  if (error?.message.includes("promo_check_rate_limited")) {
    return NextResponse.json(
      { error: "rate_limited", message: t("Juda ko‘p noto‘g‘ri promokod. 15 daqiqadan keyin qayta urinib ko‘ring.") },
      { status: 429, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (error) {
    const status = error.message.includes("pricing_plan_not_found") ? 404 : 500;
    return NextResponse.json(
      {
        error: status === 404 ? "plan_not_found" : "quote_failed",
        message: t(status === 404 ? "Tarif topilmadi." : "Narxni hisoblab bo‘lmadi.")
      },
      { status }
    );
  }

  const quote = Array.isArray(data) ? data[0] : null;
  if (!quote) {
    return NextResponse.json({ error: "quote_failed", message: t("Narx topilmadi.") }, { status: 500 });
  }

  return NextResponse.json(
    { quote },
    {
      headers: {
        "Cache-Control": "no-store"
      }
    }
  );
}
