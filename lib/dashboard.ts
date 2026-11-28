import type { SupabaseClient } from "@supabase/supabase-js";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { calculateGroupStandings } from "@/lib/standings";
import { getPlayoffEntrantIds, getPlayoffZoneTeamIds, summarizePlayoff, type PlayoffStageSummary } from "@/lib/bracket";
import { getTournamentOutcome } from "@/lib/tournament-outcome";
import type { AppRole, BracketNodeRow, Database, Match, MatchEvent, MatchStatus, Team, TournamentStartStage } from "@/lib/supabase/types";
import { logServerError } from "@/lib/observability";
import { tashkentDateOf } from "@/lib/date";
import { countExpectedMatches } from "@/lib/match-list";
import type { SeatCode } from "@/lib/sign-out";

export type DashboardUser = {
  id: string;
  email: string;
  fullName: string;
  role: AppRole | null;
  isAnonymous: boolean;
  // Google organizer with a running subscription.
  canCreateTournament: boolean;
  // Personal code of the seat a code-only session holds.
  seatCode?: SeatCode;
};

export type LiveMatch = {
  id: string;
  homeTeam: string;
  awayTeam: string;
  homeShortName: string;
  awayShortName: string;
  homeScore: number;
  awayScore: number;
  minute: number | null;
  status: MatchStatus;
  venue: string | null;
  events: string[];
};

export type UpcomingMatch = {
  id: string;
  homeTeam: string;
  awayTeam: string;
  homeShortName: string;
  awayShortName: string;
  kickoffAt: string;
  venue: string | null;
  status: MatchStatus;
};

export type StandingRow = {
  teamId: string;
  name: string;
  shortName: string;
  groupName: string;
  played: number;
  goalDifference: number;
  points: number;
  zone: "playoff" | "ordinary";
};

export type TournamentEvent = {
  id: string;
  type: MatchEvent["event_type"];
  title: string;
  description: string;
  createdAt: string;
  teamName: string | null;
};

export type DashboardTournamentOption = { id: string; name: string; season: string; status: string };

export type DashboardSnapshot = {
  organizationId: string | null;
  organizationName: string;
  // The shown tournament and the organization's other open tournaments (several can run at once).
  tournamentId: string | null;
  tournaments: DashboardTournamentOption[];
  tournamentName: string;
  tournamentSeason: string;
  tournamentStatus: string;
  // A playoff-start cup has no group table: the dashboard shows its bracket instead.
  startStage: TournamentStartStage;
  // Set once the tournament is completed and its winner is known.
  championName: string | null;
  activeGroup: string;
  hasOrganization: boolean;
  hasTournament: boolean;
  activeTeams: number;
  totalTeams: number;
  completedMatches: number;
  totalMatches: number;
  goals: number;
  yellowCards: number;
  redCards: number;
  liveMatch: LiveMatch | null;
  // Today's and earlier scheduled matches still waiting for a result (the first few, and how many).
  pendingResults: UpcomingMatch[];
  pendingResultCount: number;
  upcomingMatches: UpcomingMatch[];
  standings: StandingRow[];
  playoff: PlayoffStageSummary[];
  events: TournamentEvent[];
  lastUpdated: string;
};

type DashboardResult = {
  snapshot: DashboardSnapshot;
  role: AppRole | null;
  error: string | null;
};

function createEmptySnapshot(organizationName = "Ligalar.uz"): DashboardSnapshot {
  return {
    organizationId: null,
    organizationName,
    tournamentId: null,
    tournaments: [],
    tournamentName: "Hali turnir yo‘q",
    tournamentSeason: "",
    tournamentStatus: "draft",
    startStage: "group",
    championName: null,
    activeGroup: "A guruhi",
    hasOrganization: false,
    hasTournament: false,
    activeTeams: 0,
    totalTeams: 0,
    completedMatches: 0,
    totalMatches: 0,
    goals: 0,
    yellowCards: 0,
    redCards: 0,
    liveMatch: null,
    pendingResults: [],
    pendingResultCount: 0,
    upcomingMatches: [],
    standings: [],
    playoff: [],
    events: [],
    lastUpdated: new Date().toISOString()
  };
}

export function getPreviewDashboardSnapshot(): DashboardSnapshot {
  return {
    organizationId: null,
    organizationName: "Toshkent shahar ligasi",
    tournamentId: null,
    tournaments: [],
    tournamentName: "Toshkent IT Cup 2025",
    tournamentSeason: "2025",
    tournamentStatus: "active",
    startStage: "group",
    championName: null,
    activeGroup: "A guruhi",
    hasOrganization: true,
    hasTournament: true,
    activeTeams: 16,
    totalTeams: 16,
    completedMatches: 38,
    totalMatches: 64,
    goals: 142,
    yellowCards: 12,
    redCards: 3,
    liveMatch: {
      id: "preview-live-match",
      homeTeam: "Phoenix FC",
      awayTeam: "Cyber Lions",
      homeShortName: "PFC",
      awayShortName: "CYB",
      homeScore: 2,
      awayScore: 1,
      minute: 67,
      status: "live",
      venue: "Bunyodkor Akademiyasi maydoni",
      events: ["A. Karimov 18′", "S. Qosimov 54′ (PFC)", "D. Bekov 41′ (CYB)"]
    },
    // Same id as the open match of the /manage preview, so the "enter result" shortcut works there.
    pendingResults: [
      {
        id: "preview-match-2",
        homeTeam: "Phoenix FC",
        awayTeam: "Cyber Lions",
        homeShortName: "PF",
        awayShortName: "CL",
        kickoffAt: "2026-04-19T16:00:00.000Z",
        venue: "Bunyodkor Akademiyasi maydoni",
        status: "scheduled"
      }
    ],
    pendingResultCount: 1,
    upcomingMatches: [
      {
        id: "preview-upcoming-1",
        homeTeam: "Devs United",
        awayTeam: "FinTech Stars",
        homeShortName: "DEV",
        awayShortName: "FIN",
        kickoffAt: "2026-09-25T14:30:00.000Z",
        venue: "Chig‘atoy stadioni",
        status: "scheduled"
      },
      {
        id: "preview-upcoming-2",
        homeTeam: "Algaritm FK",
        awayTeam: "Cloud Warriors",
        homeShortName: "ALG",
        awayShortName: "CLD",
        kickoffAt: "2026-09-25T16:00:00.000Z",
        venue: "Chig‘atoy 2-maydon",
        status: "scheduled"
      }
    ],
    standings: [
      { teamId: "preview-pfc", name: "Phoenix FC", shortName: "PFC", groupName: "A guruhi", played: 5, goalDifference: 8, points: 13, zone: "playoff" },
      { teamId: "preview-dev", name: "Devs United", shortName: "DEV", groupName: "A guruhi", played: 4, goalDifference: 5, points: 10, zone: "playoff" },
      { teamId: "preview-cyb", name: "Cyber Lions", shortName: "CYB", groupName: "A guruhi", played: 5, goalDifference: 2, points: 8, zone: "ordinary" },
      { teamId: "preview-fin", name: "FinTech Stars", shortName: "FIN", groupName: "A guruhi", played: 4, goalDifference: -1, points: 6, zone: "ordinary" }
    ],
    playoff: [],
    events: [
      { id: "preview-event-1", type: "goal", title: "Sardor Alimov het-trik qayd etdi", description: "Phoenix FC hujumchisi ushbu mavsumdagi 8-golini kiritib, to‘purlar ro‘yxatida yakka peshqadamga aylandi.", createdAt: "2026-09-25T12:42:00.000Z", teamName: "Phoenix FC" },
      { id: "preview-event-2", type: "red_card", title: "Jasur T. diskvalifikatsiya qilindi", description: "Cyber Lions yarim himoyachisi qo‘pol o‘yini uchun qizil kartochka oldi.", createdAt: "2026-09-25T12:15:00.000Z", teamName: "Cyber Lions" },
      { id: "preview-event-3", type: "note", title: "Yangi jamoa arizasi qabul qilindi", description: "Payme Tech jamoasi B guruhidagi zaxira o‘rniga biriktirildi.", createdAt: "2026-09-25T10:40:00.000Z", teamName: "Payme Tech" }
    ],
    lastUpdated: new Date().toISOString()
  };
}

// The table of one group; the playoff zone is decided across all groups (getPlayoffZoneTeamIds).
function buildStandings(teams: Team[], matches: Match[], groupName: string, bracketNodes: Array<Pick<BracketNodeRow, "stage" | "home_team_id" | "away_team_id">>): StandingRow[] {
  const groups = Array.from(new Set(teams.filter((team) => team.is_active !== false).map((team) => team.group_name)));
  const tables = groups.map((group) => ({ groupName: group, standings: calculateGroupStandings(teams, matches, group) }));
  const playoffZone = getPlayoffZoneTeamIds(tables, getPlayoffEntrantIds(bracketNodes, matches));
  const standings = tables.find((table) => table.groupName === groupName)?.standings ?? [];

  return standings.map((row) => {
    const zone: StandingRow["zone"] = playoffZone.has(row.teamId) ? "playoff" : "ordinary";

    return {
      teamId: row.teamId,
      name: row.name,
      shortName: row.shortName,
      groupName: row.groupName,
      played: row.played,
      goalDifference: row.difference,
      points: row.points,
      zone
    };
  });
}

function toMatchSummary(match: Match, teamMap: Map<string, Team>): LiveMatch {
  const homeTeam = teamMap.get(match.home_team_id);
  const awayTeam = teamMap.get(match.away_team_id);

  return {
    id: match.id,
    homeTeam: homeTeam?.name ?? "Noma’lum jamoa",
    awayTeam: awayTeam?.name ?? "Noma’lum jamoa",
    homeShortName: homeTeam?.short_name ?? "—",
    awayShortName: awayTeam?.short_name ?? "—",
    homeScore: match.home_score,
    awayScore: match.away_score,
    minute: match.minute,
    status: match.status,
    venue: match.venue,
    events: []
  };
}

// requestedTournamentId (?tournament=) picks one of the open tournaments; otherwise the newest active one.
export async function getDashboardSnapshot(userId: string, client?: SupabaseClient<Database>, requestedTournamentId?: string): Promise<DashboardResult> {
  const empty = createEmptySnapshot();

  if (!isSupabaseConfigured) {
    return {
      snapshot: empty,
      role: null,
      error: "Supabase environment o‘zgaruvchilari sozlanmagan."
    };
  }

  try {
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
      return { snapshot: empty, role: null, error: "Hisobga biriktirilgan liga topilmadi." };
    }

    if (!membership) {
      return {
        snapshot: empty,
        role: null,
        error: "Hisobingizga biriktirilgan liga yo‘q."
      };
    }

    const organizationId = membership.organization_id;
    const role = membership.role;
    empty.organizationId = organizationId;
    const { data: organization, error: organizationError } = await supabase
      .from("organizations")
      .select("id, name")
      .eq("id", organizationId)
      .maybeSingle();

    if (organizationError || !organization) {
      return { snapshot: { ...empty, hasOrganization: true }, role, error: "Liga ma’lumotlari yuklanmadi." };
    }

    const { data: tournaments, error: tournamentsError } = await supabase
      .from("tournaments")
      .select("id, name, season, status, start_stage")
      .eq("organization_id", organizationId)
      .is("archived_at", null)
      .order("created_at", { ascending: false })
      .limit(20);

    if (tournamentsError) {
      return { snapshot: { ...empty, organizationName: organization.name, hasOrganization: true }, role, error: "Turnir ma’lumotlari yuklanmadi." };
    }

    const tournament = tournaments?.find((item) => item.id === requestedTournamentId) ?? tournaments?.find((item) => item.status === "active") ?? tournaments?.[0];
    empty.tournaments = (tournaments ?? []).map(({ id, name, season, status }) => ({ id, name, season, status }));
    empty.tournamentId = tournament?.id ?? null;
    if (!tournament) {
      return {
        snapshot: { ...empty, organizationName: organization.name, hasOrganization: true },
        role,
        error: null
      };
    }

    const [teamsResult, matchesResult, bracketResult] = await Promise.all([
      supabase.from("teams").select("id, organization_id, tournament_id, name, short_name, group_name, crest_url, is_active, created_at, updated_at").eq("organization_id", organizationId).eq("tournament_id", tournament.id).order("name", { ascending: true }),
      supabase.from("matches").select("id, organization_id, tournament_id, home_team_id, away_team_id, kickoff_at, status, home_score, away_score, venue, referee_id, minute, round_number, bracket_node_id, winner_team_id, created_at").eq("organization_id", organizationId).eq("tournament_id", tournament.id).order("kickoff_at", { ascending: true }),
      supabase.from("bracket_nodes").select("id, stage, slot_number, home_team_id, away_team_id").eq("organization_id", organizationId).eq("tournament_id", tournament.id)
    ]);

    if (teamsResult.error || matchesResult.error || bracketResult.error) {
      return {
        snapshot: { ...empty, organizationName: organization.name, hasOrganization: true, hasTournament: true },
        role,
        error: "Turnir ko‘rsatkichlari to‘liq yuklanmadi."
      };
    }

    const teams = teamsResult.data ?? [];
    const matches = matchesResult.data ?? [];
    const bracketNodes = bracketResult.data ?? [];
    let events: MatchEvent[] = [];
    let yellowCards = 0;
    let redCards = 0;
    const matchIds = matches.map((match) => match.id);

    if (matchIds.length > 0) {
      const [eventsResult, yellowCardsResult, redCardsResult] = await Promise.all([
        supabase.from("match_events").select("id, organization_id, tournament_id, match_id, team_id, player_name, event_type, minute, note, created_at").eq("organization_id", organizationId).eq("tournament_id", tournament.id).order("created_at", { ascending: false }).limit(3),
        supabase.from("match_events").select("id", { count: "exact", head: true }).eq("organization_id", organizationId).eq("tournament_id", tournament.id).eq("event_type", "yellow_card"),
        supabase.from("match_events").select("id", { count: "exact", head: true }).eq("organization_id", organizationId).eq("tournament_id", tournament.id).eq("event_type", "red_card")
      ]);

      if (eventsResult.error || yellowCardsResult.error || redCardsResult.error) {
        return {
          snapshot: { ...empty, organizationName: organization.name, hasOrganization: true, hasTournament: true },
          role,
          error: "Turnir hodisalari to‘liq yuklanmadi."
        };
      }

      events = eventsResult.data ?? [];
      yellowCards = yellowCardsResult.count ?? 0;
      redCards = redCardsResult.count ?? 0;
    }

    const teamMap = new Map(teams.map((team) => [team.id, team]));
    const groupName = teams.find((team) => team.is_active !== false)?.group_name ?? "A guruhi";
    const startsWithPlayoff = tournament.start_stage === "playoff";
    const standings = startsWithPlayoff ? [] : buildStandings(teams, matches, groupName, bracketNodes);
    const championId = tournament.status === "completed" ? getTournamentOutcome(teams, matches, bracketNodes).championTeamId : null;
    const completedMatches = matches.filter((match) => match.status === "completed");
    const liveMatch = matches.find((match) => match.status === "live" || match.status === "halftime");
    // Match day: everything scheduled up to today waits for a result; later days are "upcoming".
    const today = tashkentDateOf(new Date());
    const toFixture = (match: Match): UpcomingMatch => {
      const homeTeam = teamMap.get(match.home_team_id);
      const awayTeam = teamMap.get(match.away_team_id);
      return {
        id: match.id,
        homeTeam: homeTeam?.name ?? "Noma’lum jamoa",
        awayTeam: awayTeam?.name ?? "Noma’lum jamoa",
        homeShortName: homeTeam?.short_name ?? "—",
        awayShortName: awayTeam?.short_name ?? "—",
        kickoffAt: match.kickoff_at,
        venue: match.venue,
        status: match.status
      };
    };
    const pendingMatches = matches.filter((match) => match.status === "scheduled" && tashkentDateOf(match.kickoff_at) <= today);
    const upcomingMatches = matches
      .filter((match) => match.status === "scheduled" && tashkentDateOf(match.kickoff_at) > today)
      .slice(0, 2)
      .map(toFixture);

    const eventTitles: Record<MatchEvent["event_type"], (event: MatchEvent) => string> = {
      goal: (event) => `${event.player_name} gol qayd etdi`,
      yellow_card: (event) => `${event.player_name} sariq kartochka oldi`,
      red_card: (event) => `${event.player_name} qizil kartochka oldi`,
      substitution: (event) => `${event.player_name} o‘yin maydonidan chiqdi`,
      note: (event) => event.note ?? "Turnir hodisasi qayd etildi"
    };

    const tournamentEvents: TournamentEvent[] = events.map((event) => ({
      id: event.id,
      type: event.event_type,
      title: eventTitles[event.event_type](event),
      description: event.note ?? (event.minute === null ? "O‘yin protokoliga qo‘shildi." : `${event.minute}′ daqiqada qayd etilgan turnir hodisasi.`),
      createdAt: event.created_at,
      teamName: teamMap.get(event.team_id)?.name ?? null
    }));

    const liveMatchSummary = liveMatch ? toMatchSummary(liveMatch, teamMap) : null;
    if (liveMatchSummary && liveMatch) {
      const { data: liveEvents, error: liveEventsError } = await supabase
        .from("match_events")
        .select("id, organization_id, tournament_id, match_id, team_id, player_name, event_type, minute, note, created_at")
        .eq("organization_id", organizationId)
        .eq("tournament_id", tournament.id)
        .eq("match_id", liveMatch.id)
        .order("minute", { ascending: true });

      if (liveEventsError) {
        return { snapshot: { ...empty, organizationName: organization.name, hasOrganization: true, hasTournament: true }, role, error: "Jonli o‘yin hodisalari yuklanmadi." };
      }

      const liveEventLabels: Record<MatchEvent["event_type"], string> = {
        goal: "Gol",
        yellow_card: "Sariq",
        red_card: "Qizil",
        substitution: "Almashtirish",
        note: "Hodisa"
      };
      liveMatchSummary.events = (liveEvents ?? []).map((event) => `${event.player_name}${event.minute === null ? "" : ` ${event.minute}′`} ${liveEventLabels[event.event_type]}`);
    }

    return {
      snapshot: {
        organizationId,
        organizationName: organization.name,
        tournamentId: tournament.id,
        tournaments: empty.tournaments,
        tournamentName: tournament.name,
        tournamentSeason: tournament.season,
        tournamentStatus: tournament.status,
        startStage: tournament.start_stage,
        championName: championId ? teamMap.get(championId)?.name ?? null : null,
        activeGroup: groupName,
        hasOrganization: true,
        hasTournament: true,
        activeTeams: teams.filter((team) => team.is_active !== false).length,
        totalTeams: teams.length,
        completedMatches: completedMatches.length,
        totalMatches: countExpectedMatches({ status: tournament.status, startStage: tournament.start_stage, teams, matches, bracketNodes }),
        goals: completedMatches.reduce((total, match) => total + match.home_score + match.away_score, 0),
        yellowCards,
        redCards,
        liveMatch: liveMatchSummary,
        pendingResults: pendingMatches.slice(0, 5).map(toFixture),
        pendingResultCount: pendingMatches.length,
        upcomingMatches,
        standings,
        playoff: startsWithPlayoff ? summarizePlayoff(bracketNodes, matches, teams) : [],
        events: tournamentEvents,
        lastUpdated: new Date().toISOString()
      },
      role,
      error: null
    };
  } catch (error) {
    logServerError("dashboard-snapshot", error);
    return { snapshot: empty, role: null, error: "Boshqaruv paneli ma’lumotlarini yuklab bo‘lmadi." };
  }
}

