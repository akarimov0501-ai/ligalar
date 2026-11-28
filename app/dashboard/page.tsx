import { localizeMetadata } from "@/lib/i18n/server";
import { LoadErrorState, SupabaseConfigState } from "@/components/page-states";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DashboardView } from "./dashboard-view";
import { getDashboardSnapshot, getPreviewDashboardSnapshot } from "@/lib/dashboard";
import { isInternalPreviewEnabled } from "@/lib/preview";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient, getPathForUserWithoutMembership, getServerUser } from "@/lib/supabase/server";
import { logServerError } from "@/lib/observability";
import { emptySubscriptionStatus, hasTournamentSlot } from "@/lib/subscription";
import { SubscriptionClosedState } from "@/components/subscription-closed-state";

const baseMetadata: Metadata = {
  title: "Boshqaruv paneli",
  robots: { index: false, follow: false }
};
export const dynamic = "force-dynamic";

async function loadDashboardData(requestedTournamentId?: string) {
  const supabase = await createSupabaseServerClient();
  const user = await getServerUser(supabase);
  if (!user) return null;

  const { data: membership, error: membershipError } = await supabase
    .from("organization_members")
    .select("organization_id, role")
    .eq("user_id", user.id)
    .eq("status", "active")
    .order("created_at", { ascending: true })
    .order("organization_id", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (membershipError) throw new Error("Membership check failed");
  if (!membership) return { onboarding: true as const, redirectTo: await getPathForUserWithoutMembership(supabase, user) };

  const [{ data: profile }, { data: subscriptionRows }, { data: ownSeats }, { snapshot, role, error }] = await Promise.all([
    supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
    supabase.rpc("get_subscription_status", { target_organization_id: membership.organization_id }),
    supabase.from("invites").select("kind, code").eq("organization_id", membership.organization_id).eq("holder_user_id", user.id),
    getDashboardSnapshot(user.id, supabase, requestedTournamentId)
  ]);
  const subscription = subscriptionRows?.[0] ?? emptySubscriptionStatus;
  const isOrganizer = membership.role === "admin" && !user.is_anonymous && !(ownSeats ?? []).some((seat) => seat.kind === "staff");
  const seatCode = user.is_anonymous ? ownSeats?.[0] : undefined;
  if (subscription.access === "none" && isOrganizer) return { onboarding: true as const, redirectTo: "/subscription" };
  if (subscription.access === "none") return { closed: true as const };

  const metadataName = typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name : "";
  return {
    onboarding: false as const,
    user: { id: user.id, email: user.email ?? "", fullName: profile?.full_name || metadataName || user.email?.split("@")[0] || "Ligalar.uz foydalanuvchisi", role, isAnonymous: user.is_anonymous, canCreateTournament: isOrganizer && hasTournamentSlot(subscription), seatCode },
    snapshot,
    subscription,
    isOrganizer,
    error
  };
}

type DashboardPageProps = {
  searchParams: Promise<{ new?: string; tournament?: string }>;
};

export default async function DashboardPage({ searchParams }: DashboardPageProps) {
  const { new: openNew, tournament: requestedTournamentId } = await searchParams;
  const openCreate = openNew === "1";
  const preview = isInternalPreviewEnabled();
  if (preview) {
    return <DashboardView preview user={{ id: "preview-admin", email: "preview@example.com", fullName: "Preview admin", role: "admin", isAnonymous: false, canCreateTournament: true }} snapshot={getPreviewDashboardSnapshot()} subscription={null} isOrganizer error={null} openCreate={openCreate} />;
  }

  if (!isSupabaseConfigured) return <SupabaseConfigState description="Vercel’da quyidagi environment o‘zgaruvchilarini qo‘shing va Supabase migration’ni ishga tushiring." needsSiteUrl />;

  let data: Awaited<ReturnType<typeof loadDashboardData>> = null;
  try {
    data = await loadDashboardData(requestedTournamentId);
  } catch (error) {
    logServerError("dashboard", error);
    return <LoadErrorState title="Boshqaruv panelini ochib bo‘lmadi" description="Sessiya yoki server bilan bog‘lanishda vaqtinchi xato yuz berdi." retryHref="/dashboard" withLogin />;
  }

  if (!data) redirect("/login");
  if ("closed" in data) return <SubscriptionClosedState />;
  if (data.onboarding) redirect(data.redirectTo);
  return <DashboardView user={data.user} snapshot={data.snapshot} subscription={data.subscription} isOrganizer={data.isOrganizer} error={data.error} preview={false} openCreate={openCreate} />;
}

export const generateMetadata = () => localizeMetadata(baseMetadata);
