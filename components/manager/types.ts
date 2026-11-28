import type { MatchEventType, Tournament } from "@/lib/supabase/types";

export type TeamDraft = {
  id?: string;
  name: string;
  shortName: string;
  groupName: string;
  isActive: boolean;
  crestFile?: File | null;
  crestRemoved?: boolean;
};

export type MatchDraft = {
  id?: string;
  homeTeamId: string;
  awayTeamId: string;
  kickoffAt: string;
  roundNumber: number;
  venue: string;
  bracketNodeId?: string | null;
};

export type ResultDraft = {
  matchId: string;
  homeScore: number;
  awayScore: number;
  // Playoff matches with a level score: the team that won on penalties.
  penaltyWinnerId: string | null;
  // Optional goal scorers for an open match, one name per goal (recorded in the protocol first).
  homeScorers: string[];
  awayScorers: string[];
};

export type ProtocolEventType = Extract<MatchEventType, "goal" | "yellow_card" | "red_card">;

export type MatchEventDraft = {
  matchId: string;
  teamId: string;
  eventType: ProtocolEventType;
  playerName: string;
  minute: number | null;
  note: string;
};

// groupCount null keeps the groups set on the teams; sequential plays a round on one pitch, an hour apart.
// playoffSize: how many teams the planned playoff takes (0 = none); its days are kept free.
export type DrawDraft = { groupCount: number | null; sequential: boolean; playoffSize: number };

export type TournamentDraft = {
  name: string;
  season: string;
  startDate: string;
  endDate: string;
  status: Tournament["status"];
  startStage: Tournament["start_stage"];
};
