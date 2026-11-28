import { localizeMetadata } from "@/lib/i18n/server";
import { LoadErrorState, SupabaseConfigState } from "@/components/page-states";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { TournamentManager } from "@/components/tournament-manager";
import { getTournamentWorkspace } from "@/lib/tournament-data";
import { isInternalPreviewEnabled } from "@/lib/preview";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient, getPathForUserWithoutMembership, getServerUser } from "@/lib/supabase/server";
import { logServerError } from "@/lib/observability";
import { SubscriptionClosedState } from "@/components/subscription-closed-state";

const baseMetadata: Metadata = {
  title: "Turnir boshqaruvi",
  robots: { index: false, follow: false }
};
export const dynamic = "force-dynamic";

type ManagePageProps = {
  searchParams: Promise<{ tournament?: string; result?: string; tab?: string }>;
};

export default async function ManagePage({ searchParams }: ManagePageProps) {
  const { tournament: tournamentId, result: resultMatchId, tab } = await searchParams;
  const preview = isInternalPreviewEnabled();
  if (preview) {
    return <TournamentManager key="preview" preview user={{ id: "preview-admin", fullName: "Preview admin", email: "preview@example.com", role: "admin" }} workspace={null} initialResultMatchId={resultMatchId} initialTab={tab} />;
  }

  if (!isSupabaseConfigured) return <SupabaseConfigState description="Turnir boshqaruvini yoqish uchun environment o‘zgaruvchilarini qo‘shing va migration’ni ishga tushiring." />;

  const supabase = await createSupabaseServerClient();
  const user = await getServerUser(supabase);
  if (!user) redirect("/login?next=/manage");

  // The display name does not depend on the workspace: fetch it in parallel.
  const profileRequest = supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle().then(({ data }) => data);
  let workspace: Awaited<ReturnType<typeof getTournamentWorkspace>>;
  try {
    workspace = await getTournamentWorkspace(user.id, supabase, tournamentId, user.is_anonymous);
  } catch (error) {
    logServerError("manage", error);
    return <LoadErrorState title="Turnirni yuklab bo‘lmadi" description="Supabase yoki server bilan bog‘lanishda vaqtinchi xato yuz berdi." retryHref="/manage" />;
  }

  if (!workspace) redirect(await getPathForUserWithoutMembership(supabase, user));
  if (workspace.subscription.access === "none") {
    if (workspace.isOrganizer) redirect("/subscription");
    return <SubscriptionClosedState />;
  }

  const profile = await profileRequest;
  const fullName = profile?.full_name || (typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name : "") || user.email?.split("@")[0] || "Liga admini";

  const ownSeat = user.is_anonymous ? workspace.invites.find((invite) => invite.holder_user_id === user.id) : undefined;

  return <TournamentManager key={`${workspace.tournament?.id ?? "none"}-${workspace.teams.length}-${workspace.matches.length}`} user={{ id: user.id, fullName, email: user.email ?? "", role: workspace.role, isAnonymous: user.is_anonymous, seatCode: ownSeat ? { code: ownSeat.code, kind: ownSeat.kind } : undefined }} workspace={workspace} preview={false} initialResultMatchId={resultMatchId} initialTab={tab} />;
}

export const generateMetadata = () => localizeMetadata(baseMetadata);
