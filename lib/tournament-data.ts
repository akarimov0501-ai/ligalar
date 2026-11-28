import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { calculateGroupStandings } from "@/lib/standings";
import { getPlayoffEntrantIds, getPlayoffZoneTeamIds } from "@/lib/bracket";
import { isVisibleTournament } from "@/lib/tournament-archive";
import { emptySubscriptionStatus } from "@/lib/subscription";
import type { AppRole, BracketNodeRow, Database, Invite, MatchRow, OrganizationAccess, OrganizationMemberSummary, SubscriptionStatus, TeamRow, Tournament, TournamentCode } from "@/lib/supabase/types";
import type { SeatCode } from "@/lib/sign-out";

// "playoff": the team is in (or, before the bracket exists, on course for) the playoff.
export type StandingZone = "playoff" | "ordinary";

export type WorkspaceStanding = {
  teamId: string;
  rank: number;
  name: string;
  shortName: string;
  groupName: string;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  difference: number;
  points: number;
  form: Array<"G" | "D" | "M">;
  zone: StandingZone;
};

export type WorkspaceMember = OrganizationMemberSummary & {
  email: string | null;
};

export type OrganizationContext = {
  organizationId: string;
  organizationName: string;
  role: AppRole;
  members: WorkspaceMember[];
  tournaments: Tournament[];
  subscription: SubscriptionStatus;
  // The Google organizer (not someone holding one of the organization's invite seats).
  isOrganizer: boolean;
  // Invite seats and codes; loaded for admins only (RLS hides them from others).
  invites: Invite[];
};

export type TournamentWorkspace = OrganizationContext & {
  tournament: Tournament | null;
  teams: TeamRow[];
  matches: MatchRow[];
  bracketNodes: BracketNodeRow[];
  // The tournament's shared captain/viewer codes; admins only (RLS).
  accessCodes: TournamentCode[];
  groups: string[];
  rounds: number[];
  standingsByGroup: Record<string, WorkspaceStanding[]>;
};

// A captain's view of the tournament they play in (captains are not organization members).
export type CaptainTournamentView = {
  organizationName: string;
  access: OrganizationAccess;
  seatCode: SeatCode | undefined;
  tournament: Tournament;
  tournaments: Tournament[];
  teams: TeamRow[];
  matches: MatchRow[];
  bracketNodes: BracketNodeRow[];
  groups: string[];
  rounds: number[];
  standingsByGroup: Record<string, WorkspaceStanding[]>;
};

type SupabaseDatabaseClient = SupabaseClient<Database>;

function buildTournamentTables(teams: TeamRow[], matches: MatchRow[], bracketNodes: BracketNodeRow[]) {
  const groups = Array.from(new Set(teams.filter((team) => team.is_active).map((team) => team.group_name))).sort((first, second) => first.localeCompare(second));
  const rounds = Array.from(new Set(matches.map((match) => match.round_number))).sort((first, second) => first - second);
  const tables = groups.map((groupName) => ({ groupName, standings: calculateGroupStandings(teams, matches, groupName) }));
  const playoffZone = getPlayoffZoneTeamIds(tables, getPlayoffEntrantIds(bracketNodes, matches));
  const standingsByGroup = Object.fromEntries(tables.map(({ groupName, standings }) => [
    groupName,
    standings.map((row): WorkspaceStanding => ({ ...row, zone: playoffZone.has(row.teamId) ? "playoff" : "ordinary" }))
  ]));
  return { groups, rounds, standingsByGroup };
}

export async function getOrganizationContext(userId: string, client?: SupabaseDatabaseClient, isAnonymous = false): Promise<OrganizationContext | null> {
  const supabase = client ?? await createSupabaseServerClient();
  const { data: membership, error: membershipError } = await supabase
    .from("organization_members")
    .select("organization_id, role")
    .eq("user_id", userId)
    .eq("status", "active")
    .order("created_at", { ascending: true })
    .order("organization_id", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (membershipError) {
    throw new Error("Membership check failed");
  }

  if (!membership) return null;

  // Members and their profiles load alongside the organization data instead of after it.
  const membersRequest = (async () => {
    const { data: memberRows, error: membersError } = await supabase
      .from("organization_members")
      .select("user_id, role, status")
      .eq("organization_id", membership.organization_id)
      .order("created_at", { ascending: true });

    if (membersError) {
      throw new Error("Members check failed");
    }

    const memberIds = (memberRows ?? []).map((member) => member.user_id);
    const { data: profileRows, error: profilesError } = memberIds.length > 0
      ? await supabase.from("profiles").select("id, full_name, email").in("id", memberIds)
      : { data: [], error: null };

    if (profilesError) {
      throw new Error("Member profiles check failed");
    }

    return { memberRows: memberRows ?? [], profileRows: profileRows ?? [] };
  })();

  const [[{ data: organization, error: organizationError }, { data: tournaments, error: tournamentsError }, { data: subscriptionRows }, { data: inviteRows }], { memberRows, profileRows }] = await Promise.all([
    Promise.all([
      supabase.from("organizations").select("id, name").eq("id", membership.organization_id).maybeSingle(),
      supabase.from("tournaments").select("*").eq("organization_id", membership.organization_id).order("created_at", { ascending: false }).limit(50),
      supabase.rpc("get_subscription_status", { target_organization_id: membership.organization_id }),
      supabase.from("invites").select("*").eq("organization_id", membership.organization_id).order("created_at", { ascending: true })
    ]),
    membersRequest
  ]);

  if (organizationError) {
    throw new Error("Organization check failed");
  }

  if (!organization) {
    throw new Error("Organization not found");
  }

  if (tournamentsError) {
    throw new Error("Tournament check failed");
  }

  const profilesById = new Map(profileRows.map((profile) => [profile.id, profile]));
  const members: WorkspaceMember[] = memberRows.map((member) => ({
    user_id: member.user_id,
    full_name: profilesById.get(member.user_id)?.full_name ?? null,
    email: profilesById.get(member.user_id)?.email ?? null,
    role: member.role,
    status: member.status
  }));

  const invites = inviteRows ?? [];
  const holdsStaffSeat = invites.some((invite) => invite.kind === "staff" && invite.holder_user_id === userId);

  return {
    organizationId: organization.id,
    organizationName: organization.name,
    role: membership.role,
    members,
    tournaments: (tournaments ?? []).filter((tournament) => isVisibleTournament(tournament)),
    subscription: subscriptionRows?.[0] ?? emptySubscriptionStatus,
    isOrganizer: membership.role === "admin" && !isAnonymous && !holdsStaffSeat,
    invites
  };
}

export async function getTournamentWorkspace(userId: string, client?: SupabaseDatabaseClient, tournamentId?: string, isAnonymous = false): Promise<TournamentWorkspace | null> {
  const context = await getOrganizationContext(userId, client, isAnonymous);
  if (!context) return null;

  const requestedTournament = tournamentId ? context.tournaments.find((item) => item.id === tournamentId) : undefined;
  // Archived tournaments are only opened explicitly (from the archive list).
  const current = context.tournaments.filter((item) => !item.archived_at);
  const tournament = requestedTournament ?? current.find((item) => item.status === "active") ?? current[0] ?? null;
  if (!tournament) {
    return {
      ...context,
      tournament: null,
      teams: [],
      matches: [],
      bracketNodes: [],
      accessCodes: [],
      groups: [],
      rounds: [],
      standingsByGroup: {}
    };
  }

  const supabase = client ?? await createSupabaseServerClient();
  const [{ data: teams, error: teamsError }, { data: matches, error: matchesError }, { data: bracketNodes, error: bracketNodesError }, { data: accessCodes }] = await Promise.all([
    supabase.from("teams").select("*").eq("organization_id", context.organizationId).eq("tournament_id", tournament.id).order("name", { ascending: true }),
    supabase.from("matches").select("*").eq("organization_id", context.organizationId).eq("tournament_id", tournament.id).order("kickoff_at", { ascending: true }),
    supabase.from("bracket_nodes").select("*").eq("organization_id", context.organizationId).eq("tournament_id", tournament.id).order("stage", { ascending: true }).order("slot_number", { ascending: true }),
    context.role === "admin"
      ? supabase.from("tournament_codes").select("*").eq("organization_id", context.organizationId).eq("tournament_id", tournament.id)
      : Promise.resolve({ data: [] as TournamentCode[] })
  ]);

  if (teamsError) {
    throw new Error("Teams check failed");
  }

  if (matchesError) {
    throw new Error("Matches check failed");
  }

  if (bracketNodesError) {
    throw new Error("Bracket check failed");
  }

  const teamRows = teams ?? [];
  const matchRows = matches ?? [];

  return {
    ...context,
    tournament,
    teams: teamRows,
    matches: matchRows,
    bracketNodes: bracketNodes ?? [],
    accessCodes: accessCodes ?? [],
    ...buildTournamentTables(teamRows, matchRows, bracketNodes ?? [])
  };
}

// Captain seats give read access to the tournaments their teams play in
// (captain_schedule_seat_release migration). Null without a captain seat.
export async function getCaptainTournamentView(supabase: SupabaseDatabaseClient, tournamentId?: string): Promise<CaptainTournamentView | null> {
  const { data: seats, error: seatsError } = await supabase.rpc("get_captain_seats");
  if (seatsError) {
    throw new Error("Captain seats check failed");
  }

  const seat = (seats ?? []).find((item) => item.tournament_id === tournamentId) ?? seats?.[0];
  if (!seat) return null;

  const tournamentIds = Array.from(new Set((seats ?? []).map((item) => item.tournament_id)));
  const [{ data: tournaments, error: tournamentsError }, { data: teams, error: teamsError }, { data: matches, error: matchesError }, { data: bracketNodes, error: bracketError }, { data: invite }] = await Promise.all([
    supabase.from("tournaments").select("*").in("id", tournamentIds).order("created_at", { ascending: false }),
    supabase.from("teams").select("*").eq("organization_id", seat.organization_id).eq("tournament_id", seat.tournament_id).order("name", { ascending: true }),
    supabase.from("matches").select("*").eq("organization_id", seat.organization_id).eq("tournament_id", seat.tournament_id).order("kickoff_at", { ascending: true }),
    supabase.from("bracket_nodes").select("*").eq("organization_id", seat.organization_id).eq("tournament_id", seat.tournament_id).order("stage", { ascending: true }).order("slot_number", { ascending: true }),
    supabase.from("invites").select("code").eq("id", seat.invite_id).maybeSingle()
  ]);

  if (tournamentsError || teamsError || matchesError || bracketError) {
    throw new Error("Captain tournament check failed");
  }

  const visibleTournaments = (tournaments ?? []).filter((item) => isVisibleTournament(item));
  const tournament = visibleTournaments.find((item) => item.id === seat.tournament_id);
  if (!tournament) return null;

  const teamRows = teams ?? [];
  const matchRows = matches ?? [];
  const bracketRows = bracketNodes ?? [];
  return {
    organizationName: seat.organization_name,
    access: seat.access,
    seatCode: invite ? { code: invite.code, kind: "captain" } : undefined,
    tournament,
    tournaments: visibleTournaments,
    teams: teamRows,
    matches: matchRows,
    bracketNodes: bracketRows,
    // Captains read the bracket of their tournament (bracket_nodes_select_captain).
    ...buildTournamentTables(teamRows, matchRows, bracketRows)
  };
}

