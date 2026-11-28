import { getServerI18n, localizeMetadata } from "@/lib/i18n/server";
import { LoadErrorState, SupabaseConfigState } from "@/components/page-states";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ScheduleView } from "./schedule-view";
import { getCaptainTournamentView, getTournamentWorkspace } from "@/lib/tournament-data";
import { isInternalPreviewEnabled } from "@/lib/preview";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient, getPathForUserWithoutMembership, getServerUser, type ServerUser } from "@/lib/supabase/server";
import { logServerError } from "@/lib/observability";
import { hasTournamentSlot } from "@/lib/subscription";
import { SubscriptionClosedState } from "@/components/subscription-closed-state";
import type { AppRole, MatchRow, TeamRow, Tournament } from "@/lib/supabase/types";
import type { WorkspaceStanding } from "@/lib/tournament-data";

const baseMetadata: Metadata = {
  title: "Turnir jadvali",
  robots: { index: false, follow: false }
};
export const dynamic = "force-dynamic";

const roleLabels: Partial<Record<AppRole, string>> & { captain: string; viewer: string } = {
  admin: "Liga admini",
  captain: "Jamoa sardori",
  viewer: "Kuzatuvchi"
};

const previewTournament: Tournament = {
  id: "preview-tournament",
  organization_id: "preview-organization",
  name: "Toshkent IT Cup 2026",
  season: "2026",
  status: "active",
  start_date: "2026-04-01",
  end_date: "2026-06-30",
  roster_limit: 15,
  team_entry_mode: "organizer",
  start_stage: "group",
  archived_at: null,
  created_by: "preview-admin",
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z"
};

const previewTeams: TeamRow[] = [
  { id: "preview-team-apex", organization_id: "preview-organization", tournament_id: "preview-tournament", name: "Apex Stars", short_name: "AS", group_name: "A guruhi", crest_url: null, is_active: true, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" },
  { id: "preview-team-phoenix", organization_id: "preview-organization", tournament_id: "preview-tournament", name: "Phoenix FC", short_name: "PF", group_name: "A guruhi", crest_url: null, is_active: true, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" },
  { id: "preview-team-cyber", organization_id: "preview-organization", tournament_id: "preview-tournament", name: "Cyber Lions", short_name: "CL", group_name: "A guruhi", crest_url: null, is_active: true, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" }
];

const previewMatches: MatchRow[] = [
  { id: "preview-match-1", organization_id: "preview-organization", tournament_id: "preview-tournament", home_team_id: "preview-team-apex", away_team_id: "preview-team-cyber", kickoff_at: "2026-04-12T14:00:00.000Z", status: "completed", home_score: 3, away_score: 1, venue: "IT Park Arena", referee_id: null, minute: null, round_number: 1, bracket_node_id: null, winner_team_id: null, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" },
  { id: "preview-match-2", organization_id: "preview-organization", tournament_id: "preview-tournament", home_team_id: "preview-team-phoenix", away_team_id: "preview-team-cyber", kickoff_at: "2026-04-19T16:00:00.000Z", status: "scheduled", home_score: 0, away_score: 0, venue: "Milliy stadion", referee_id: null, minute: null, round_number: 2, bracket_node_id: null, winner_team_id: null, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" }
];

const previewStandings: Record<string, WorkspaceStanding[]> = {
  "A guruhi": [
    { teamId: "preview-team-apex", rank: 1, name: "Apex Stars", shortName: "AS", groupName: "A guruhi", played: 1, wins: 1, draws: 0, losses: 0, goalsFor: 3, goalsAgainst: 1, difference: 2, points: 3, form: ["G"], zone: "playoff" },
    { teamId: "preview-team-cyber", rank: 2, name: "Cyber Lions", shortName: "CL", groupName: "A guruhi", played: 1, wins: 0, draws: 0, losses: 1, goalsFor: 1, goalsAgainst: 3, difference: -2, points: 0, form: ["M"], zone: "ordinary" },
    { teamId: "preview-team-phoenix", rank: 3, name: "Phoenix FC", shortName: "PF", groupName: "A guruhi", played: 0, wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0, difference: 0, points: 0, form: [], zone: "ordinary" }
  ]
};

async function loadFullName(supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>, user: ServerUser) {
  const { data: profile } = await supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle();
  return profile?.full_name || (typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name : "") || user.email?.split("@")[0] || "Liga admini";
}

type SchedulePageProps = {
  searchParams: Promise<{ tournament?: string }>;
};

export default async function SchedulePage({ searchParams }: SchedulePageProps) {
  const { t } = await getServerI18n();
  const { tournament: tournamentId } = await searchParams;
  const preview = isInternalPreviewEnabled();
  if (preview) {
    return <ScheduleView preview user={{ fullName: "Preview admin", email: "preview@example.com", roleLabel: "Preview rejimi" }} tournamentId={previewTournament.id} organizationName={t("Toshkent shahar ligasi")} tournament={previewTournament} teams={previewTeams} matches={previewMatches} bracketNodes={[]} groups={["A guruhi"]} rounds={[1, 2]} standingsByGroup={previewStandings} />;
  }

  if (!isSupabaseConfigured) return <SupabaseConfigState description="Jadvalni ko‘rish uchun environment o‘zgaruvchilarini qo‘shing va migration’ni ishga tushiring." />;

  const supabase = await createSupabaseServerClient();
  const user = await getServerUser(supabase);
  if (!user) redirect("/login?next=/schedule");

  // The display name does not depend on the workspace: fetch it in parallel.
  const fullNameRequest = loadFullName(supabase, user);
  let workspace;
  try {
    workspace = await getTournamentWorkspace(user.id, supabase, tournamentId, user.is_anonymous);
  } catch (error) {
    logServerError("schedule", error);
    return <ScheduleLoadError />;
  }

  if (!workspace) {
    // Captains are not organization members; their seat opens the tournament they play in.
    let captainView: Awaited<ReturnType<typeof getCaptainTournamentView>>;
    try {
      captainView = await getCaptainTournamentView(supabase, tournamentId);
    } catch (error) {
      logServerError("schedule-captain", error);
      return <ScheduleLoadError />;
    }
    if (!captainView) redirect(await getPathForUserWithoutMembership(supabase, user));
    if (captainView.access === "none") return <SubscriptionClosedState />;

    const fullName = await fullNameRequest;
    return <ScheduleView preview={false} user={{ fullName, email: user.email ?? "", roleLabel: roleLabels.captain, isAnonymous: user.is_anonymous, isCaptain: true, seatCode: captainView.seatCode }} tournamentId={captainView.tournament.id} organizationName={captainView.organizationName} tournament={captainView.tournament} tournaments={captainView.tournaments} teams={captainView.teams} matches={captainView.matches} bracketNodes={captainView.bracketNodes} groups={captainView.groups} rounds={captainView.rounds} standingsByGroup={captainView.standingsByGroup} />;
  }
  if (workspace.subscription.access === "none") {
    if (workspace.isOrganizer) redirect("/subscription");
    return <SubscriptionClosedState />;
  }

  const fullName = await fullNameRequest;
  const ownSeat = user.is_anonymous ? workspace.invites.find((invite) => invite.holder_user_id === user.id) : undefined;

  return <ScheduleView preview={false} canManage={workspace.role === "admin"} user={{ fullName, email: user.email ?? "", roleLabel: roleLabels[workspace.role] ?? roleLabels.viewer, isAnonymous: user.is_anonymous, canCreateTournament: workspace.isOrganizer && hasTournamentSlot(workspace.subscription), seatCode: ownSeat ? { code: ownSeat.code, kind: ownSeat.kind } : undefined }} tournamentId={workspace.tournament?.id} organizationName={workspace.organizationName} tournament={workspace.tournament} tournaments={workspace.tournaments} teams={workspace.teams} matches={workspace.matches} bracketNodes={workspace.bracketNodes} groups={workspace.groups} rounds={workspace.rounds} standingsByGroup={workspace.standingsByGroup} />;
}

function ScheduleLoadError() {
  return <LoadErrorState title="Jadvalni yuklab bo‘lmadi" description="Supabase yoki server bilan bog‘lanishda vaqtinchi xato yuz berdi." retryHref="/schedule" />;
}

export const generateMetadata = () => localizeMetadata(baseMetadata);
