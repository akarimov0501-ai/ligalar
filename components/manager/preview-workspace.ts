import type { MatchRow, TeamRow, Tournament } from "@/lib/supabase/types";
import type { TournamentWorkspace } from "@/lib/tournament-data";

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

export const previewTeams: TeamRow[] = [
  { id: "preview-team-apex", organization_id: "preview-organization", tournament_id: "preview-tournament", name: "Apex Stars", short_name: "AS", group_name: "A guruhi", crest_url: null, is_active: true, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" },
  { id: "preview-team-phoenix", organization_id: "preview-organization", tournament_id: "preview-tournament", name: "Phoenix FC", short_name: "PF", group_name: "A guruhi", crest_url: null, is_active: true, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" },
  { id: "preview-team-cyber", organization_id: "preview-organization", tournament_id: "preview-tournament", name: "Cyber Lions", short_name: "CL", group_name: "A guruhi", crest_url: null, is_active: true, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" }
];

const previewMatches: MatchRow[] = [
  { id: "preview-match-1", organization_id: "preview-organization", tournament_id: "preview-tournament", home_team_id: "preview-team-apex", away_team_id: "preview-team-cyber", kickoff_at: "2026-04-12T14:00:00.000Z", status: "completed", home_score: 3, away_score: 1, venue: "IT Park Arena", referee_id: null, minute: null, round_number: 1, bracket_node_id: null, winner_team_id: null, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" },
  { id: "preview-match-2", organization_id: "preview-organization", tournament_id: "preview-tournament", home_team_id: "preview-team-phoenix", away_team_id: "preview-team-cyber", kickoff_at: "2026-04-19T16:00:00.000Z", status: "scheduled", home_score: 0, away_score: 0, venue: "Milliy stadion", referee_id: null, minute: null, round_number: 2, bracket_node_id: null, winner_team_id: null, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" }
];

export function createPreviewWorkspace(): TournamentWorkspace {
  return {
    organizationId: "preview-organization",
    organizationName: "Toshkent shahar ligasi",
    role: "admin",
    members: [
      { user_id: "preview-admin", full_name: "Preview admin", email: "preview@example.com", role: "admin", status: "active" }
    ],
    tournaments: [previewTournament],
    subscription: { access: "full", plan_code: "amateur_30d", plan_name: "Havaskor 1 oy", plan_category: "amateur", starts_at: null, expires_at: null, read_only_until: null, team_limit: 8, staff_invite_limit: 7, tournament_limit: 2, tournaments_used: 1, extension_available: false },
    isOrganizer: true,
    invites: [],
    tournament: previewTournament,
    teams: previewTeams,
    matches: previewMatches,
    bracketNodes: [],
    accessCodes: [
      { id: "preview-code-captain", organization_id: "preview-organization", tournament_id: "preview-tournament", kind: "captain", code: "CAPTN23456", created_at: "2026-01-01T00:00:00.000Z" },
      { id: "preview-code-viewer", organization_id: "preview-organization", tournament_id: "preview-tournament", kind: "viewer", code: "VWERS23456", created_at: "2026-01-01T00:00:00.000Z" }
    ],
    groups: ["A guruhi"],
    rounds: [1, 2],
    standingsByGroup: {
      "A guruhi": [
        { teamId: "preview-team-apex", rank: 1, name: "Apex Stars", shortName: "AS", groupName: "A guruhi", played: 1, wins: 1, draws: 0, losses: 0, goalsFor: 3, goalsAgainst: 1, difference: 2, points: 3, form: ["G"], zone: "playoff" },
        { teamId: "preview-team-cyber", rank: 2, name: "Cyber Lions", shortName: "CL", groupName: "A guruhi", played: 1, wins: 0, draws: 0, losses: 1, goalsFor: 1, goalsAgainst: 3, difference: -2, points: 0, form: ["M"], zone: "ordinary" },
        { teamId: "preview-team-phoenix", rank: 3, name: "Phoenix FC", shortName: "PF", groupName: "A guruhi", played: 0, wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0, difference: 0, points: 0, form: [], zone: "ordinary" }
      ]
    }
  };
}
