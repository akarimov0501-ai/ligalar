import type { BracketNodeRow, BracketStage, MatchRow, MatchStatus, TeamRow } from "@/lib/supabase/types";

export const bracketStageLabels: Record<BracketStage, string> = {
  round_of_16: "1/8 final",
  quarterfinal: "Chorak final",
  semifinal: "Yarim final",
  final: "Final"
};

// Playoff matches are stored with a reserved round_number per stage so they
// never collide with group-stage rounds.
export const bracketStageRound: Record<BracketStage, number> = {
  round_of_16: 90,
  quarterfinal: 91,
  semifinal: 92,
  final: 93
};

// Group-stage rounds stay below the reserved playoff rounds.
export const MAX_GROUP_ROUND = 89;

const stageByRound = new Map(
  (Object.entries(bracketStageRound) as Array<[BracketStage, number]>).map(([stage, round]) => [round, stage])
);

export function getRoundLabel(roundNumber: number, isPlayoff: boolean) {
  const stage = isPlayoff ? stageByRound.get(roundNumber) : undefined;
  return stage ? bracketStageLabels[stage] : `${roundNumber}-tur`;
}

// A playoff match always has a winner: the higher score, or on a level score
// the penalty shoot-out winner picked by the organizer. Null means undecided.
export function resolvePlayoffWinner(match: Pick<MatchRow, "home_team_id" | "away_team_id">, homeScore: number, awayScore: number, penaltyWinnerId: string | null) {
  if (homeScore > awayScore) return match.home_team_id;
  if (awayScore > homeScore) return match.away_team_id;
  return penaltyWinnerId === match.home_team_id || penaltyWinnerId === match.away_team_id ? penaltyWinnerId : null;
}

// The team that went through on penalties, or null when the score decided the match.
export function getPenaltyWinnerId(match: Pick<MatchRow, "status" | "bracket_node_id" | "home_score" | "away_score" | "winner_team_id">) {
  return match.status === "completed" && match.bracket_node_id && match.home_score === match.away_score ? match.winner_team_id : null;
}

// Mirrors public.create_tournament_bracket: 2 (final only), 4, 8 or 16 entrants.
export const bracketSizes = [2, 4, 8, 16] as const;
export type BracketSize = (typeof bracketSizes)[number];

export const bracketFirstStage: Record<BracketSize, BracketStage> = {
  2: "final",
  4: "semifinal",
  8: "quarterfinal",
  16: "round_of_16"
};

export function getBracketSizeOptions(teamCount: number): BracketSize[] {
  return bracketSizes.filter((size) => size <= teamCount);
}

// Bracket sizes with byes: a bracket may have empty slots as long as more than half of them hold a
// team (fewer would fit a smaller bracket). A team facing an empty slot goes straight to the next stage.
export function getBracketSizeOptionsWithByes(teamCount: number): BracketSize[] {
  return bracketSizes.filter((size) => (size === 2 ? teamCount >= 2 : teamCount > size / 2));
}

// Two teams per group by default (half the teams in a single league), rounded up to a bracket size.
export function getDefaultBracketSize(teamCount: number, groupCount: number): BracketSize | null {
  const options = getBracketSizeOptions(teamCount);
  const target = groupCount > 1 ? groupCount * 2 : Math.floor(teamCount / 2);
  return options.find((size) => size >= target) ?? options[options.length - 1] ?? null;
}

// A cup that starts with the playoff gives every team a place: the smallest bracket that holds
// them all, with byes for the empty slots (16 at most).
export function getKnockoutBracketSize(teamCount: number): BracketSize | null {
  const options = getBracketSizeOptionsWithByes(teamCount);
  return options.find((size) => size >= teamCount) ?? options[options.length - 1] ?? null;
}

// A group table in rank order (calculateGroupStandings).
export type SeedingGroup = {
  groupName: string;
  // `played` lets teams from groups of different sizes be compared per game.
  standings: Array<{ teamId: string; name: string; points: number; difference: number; goalsFor: number; played?: number }>;
};

export type PlayoffEntrant = { teamId: string; groupName: string; place: number };

// A seed in bracket placement: an entrant, or a bye (teamId null) that its opponent skips.
type BracketSeed = { teamId: string | null; groupName: string };

type SeedingRow = SeedingGroup["standings"][number];

// Teams from different groups: a team in a smaller group plays fewer matches, so when the
// match counts differ points, goal difference and goals are compared per game.
function compareRecords(first: SeedingRow, second: SeedingRow) {
  const perGame = first.played !== undefined && second.played !== undefined && first.played !== second.played && first.played > 0 && second.played > 0;
  const rate = (row: SeedingRow, value: number) => perGame ? value / row.played! : value;
  for (const key of ["points", "difference", "goalsFor"] as const) {
    const gap = rate(second, second[key]) - rate(first, first[key]);
    if (Math.abs(gap) > 1e-9) return gap;
  }
  return first.name.localeCompare(second.name);
}

// Who reaches the playoff, strongest seed first: every group winner, then every runner-up, and so on.
// A place that does not fit entirely sends its best teams by points, goal difference and goals scored.
export function selectPlayoffEntrants(groups: SeedingGroup[], size: number): PlayoffEntrant[] | null {
  const entrants: PlayoffEntrant[] = [];
  for (let place = 1; entrants.length < size; place += 1) {
    const tier = groups.flatMap((group) => {
      const row = group.standings[place - 1];
      return row ? [{ row, groupName: group.groupName }] : [];
    });
    if (tier.length === 0) return null;
    const remaining = size - entrants.length;
    const picked = tier.length <= remaining ? tier : [...tier].sort((first, second) => compareRecords(first.row, second.row)).slice(0, remaining);
    entrants.push(...picked.map(({ row, groupName }) => ({ teamId: row.teamId, groupName, place })));
  }
  return entrants;
}

// Recursively splits the seeds into bracket halves. Seeds snake between the halves (1, 2, 2, 1, 1, 2, …),
// which is the standard seeding, but a team goes to the other half when that half has fewer of its
// group-mates, so teams from one group meet as late as possible.
function splitIntoHalves(seeds: BracketSeed[]): BracketSeed[] {
  if (seeds.length <= 2) return seeds;
  const capacity = seeds.length / 2;
  const halves: [BracketSeed[], BracketSeed[]] = [[], []];
  seeds.forEach((entrant, index) => {
    const preferred = index % 4 === 0 || index % 4 === 3 ? 0 : 1;
    const other = 1 - preferred;
    const groupMates = (half: number) => halves[half].filter((team) => team.groupName === entrant.groupName).length;
    const target = halves[preferred].length >= capacity
      || (halves[other].length < capacity && groupMates(other) < groupMates(preferred)) ? other : preferred;
    halves[target].push(entrant);
  });
  return [...splitIntoHalves(halves[0]), ...splitIntoHalves(halves[1])];
}

// Places the seeds into first-round slots: [slot 1 home, slot 1 away, slot 2 home, …].
// Odd group counts can still leave two group-mates in one first-round pair; swapping the lower
// seed with another pair's lower seed fixes that when it does not create a new same-group pair.
// A bracket with more slots than entrants gets empty slots (null) as its lowest seeds, so the
// strongest entrants get the byes and no pair is left without a team.
export function arrangeBracket(seeds: PlayoffEntrant[], size = seeds.length): Array<string | null> {
  const byes = Array.from({ length: Math.max(0, size - seeds.length) }, (_, index): BracketSeed => ({ teamId: null, groupName: `bye-${index}` }));
  const slots = splitIntoHalves([...seeds, ...byes]);
  for (let home = 0; home < slots.length; home += 2) {
    if (slots[home + 1].teamId === null || slots[home].groupName !== slots[home + 1].groupName) continue;
    for (let away = 1; away < slots.length; away += 2) {
      if (away === home + 1 || slots[away].teamId === null) continue;
      if (slots[away].groupName !== slots[home].groupName && slots[home + 1].groupName !== slots[away - 1].groupName) {
        [slots[home + 1], slots[away]] = [slots[away], slots[home + 1]];
        break;
      }
    }
  }
  // A bye always sits on the away side of its pair, opposite a team.
  for (let home = 0; home < slots.length; home += 2) {
    if (slots[home].teamId === null) [slots[home], slots[home + 1]] = [slots[home + 1], slots[home]];
  }
  return slots.map((entrant) => entrant.teamId);
}

// create_tournament_bracket refuses a first-round pair without a team.
export function hasEmptyBracketPair(slots: Array<string | null>) {
  for (let home = 0; home < slots.length; home += 2) if (!slots[home] && !slots[home + 1]) return true;
  return false;
}

// First-round pairs (by index) whose two teams come from the same group: seeding keeps
// group-mates apart, but a manual change (or the swap it makes) can bring them together.
export function findSameGroupPairs(slots: Array<string | null>, groupOf: (teamId: string) => string | undefined) {
  const pairs: number[] = [];
  for (let home = 0; home < slots.length; home += 2) {
    const [first, second] = [slots[home], slots[home + 1]];
    if (first && second && groupOf(first) !== undefined && groupOf(first) === groupOf(second)) pairs.push(home / 2);
  }
  return pairs;
}

// A first-round pair with one team: that team had a bye and went through without a match.
export function isByeNode(node: Pick<BracketNodeRow, "stage" | "home_team_id" | "away_team_id">, nodes: Array<Pick<BracketNodeRow, "stage">>) {
  const firstStage = stageOrder.find((stage) => nodes.some((item) => item.stage === stage));
  return node.stage === firstStage && Boolean(node.home_team_id) !== Boolean(node.away_team_id);
}

// Matches the bracket will play: every pair except the byes (6 teams in 8 slots: 5, not 7).
export function countBracketMatches(nodes: Array<Pick<BracketNodeRow, "stage" | "home_team_id" | "away_team_id">>, allNodes = nodes) {
  return nodes.filter((node) => !isByeNode(node, allNodes)).length;
}

const stageOrder: BracketStage[] = ["round_of_16", "quarterfinal", "semifinal", "final"];

export type PlayoffTeamSummary = { id: string; name: string; shortName: string };

export type PlayoffPairSummary = {
  id: string;
  slot: number;
  home: PlayoffTeamSummary | null;
  away: PlayoffTeamSummary | null;
  // The score once the match is under way; null before kickoff or without a match.
  homeScore: number | null;
  awayScore: number | null;
  status: MatchStatus | null;
  kickoffAt: string | null;
  winnerId: string | null;
  penalties: boolean;
  // A first-round pair with one team: it went through without a match.
  bye: boolean;
};

export type PlayoffStageSummary = { stage: BracketStage; pairs: PlayoffPairSummary[] };

// The bracket as viewers read it: every stage in playing order with its pairs, scores and winners.
// Serializable, so the dashboard can build it on the server.
export function summarizePlayoff(
  nodes: Array<Pick<BracketNodeRow, "id" | "stage" | "slot_number" | "home_team_id" | "away_team_id">>,
  matches: Array<Pick<MatchRow, "bracket_node_id" | "status" | "home_score" | "away_score" | "winner_team_id" | "home_team_id" | "away_team_id" | "kickoff_at">>,
  teams: Array<Pick<TeamRow, "id" | "name" | "short_name">>
): PlayoffStageSummary[] {
  const teamById = new Map(teams.map((team) => [team.id, team]));
  const matchByNode = new Map(matches.filter((match) => match.bracket_node_id && match.status !== "cancelled").map((match) => [match.bracket_node_id!, match]));
  const team = (teamId: string | null): PlayoffTeamSummary | null => {
    if (!teamId) return null;
    const row = teamById.get(teamId);
    return { id: teamId, name: row?.name ?? "Noma’lum jamoa", shortName: row?.short_name ?? "?" };
  };
  return stageOrder
    .map((stage) => ({
      stage,
      pairs: nodes
        .filter((node) => node.stage === stage)
        .sort((first, second) => first.slot_number - second.slot_number)
        .map((node): PlayoffPairSummary => {
          const match = matchByNode.get(node.id);
          const started = match && match.status !== "scheduled";
          const winnerId = match?.status === "completed" ? match.winner_team_id ?? resolvePlayoffWinner(match, match.home_score, match.away_score, null) : null;
          const bye = isByeNode(node, nodes);
          return {
            id: node.id,
            slot: node.slot_number,
            home: team(node.home_team_id),
            away: team(node.away_team_id),
            homeScore: started ? match.home_score : null,
            awayScore: started ? match.away_score : null,
            status: match?.status ?? null,
            kickoffAt: match?.kickoff_at ?? null,
            winnerId: bye ? node.home_team_id ?? node.away_team_id : winnerId,
            penalties: Boolean(winnerId && match && match.home_score === match.away_score),
            bye
          };
        })
    }))
    .filter(({ pairs }) => pairs.length > 0);
}

// The teams placed in the first playoff stage: from the bracket nodes, or — where the nodes are
// not readable (captains) — from the scheduled playoff matches. Empty while there is no playoff.
export function getPlayoffEntrantIds(
  nodes: Array<Pick<BracketNodeRow, "stage" | "home_team_id" | "away_team_id">>,
  matches: Array<Pick<MatchRow, "home_team_id" | "away_team_id"> & Partial<Pick<MatchRow, "bracket_node_id" | "round_number">>> = []
): string[] {
  const firstStage = stageOrder.find((stage) => nodes.some((node) => node.stage === stage));
  if (firstStage) {
    return nodes
      .filter((node) => node.stage === firstStage)
      .flatMap((node) => [node.home_team_id, node.away_team_id])
      .filter((teamId): teamId is string => Boolean(teamId));
  }
  const playoffMatches = matches.filter((match) => match.bracket_node_id);
  if (playoffMatches.length === 0) return [];
  const firstRound = Math.min(...playoffMatches.map((match) => match.round_number ?? 0));
  return playoffMatches.filter((match) => (match.round_number ?? 0) === firstRound).flatMap((match) => [match.home_team_id, match.away_team_id]);
}

export type ZoneGroup = { groupName: string; standings: Array<SeedingGroup["standings"][number] & { played: number }> };

// The playoff zone in the tables: the real entrants once the bracket exists; before that the teams
// the default bracket would take (getDefaultBracketSize, as the bracket dialog suggests), shown only
// after results are in and only when not everyone goes through.
export function getPlayoffZoneTeamIds(groups: ZoneGroup[], entrantIds: string[]): Set<string> {
  if (entrantIds.length > 0) return new Set(entrantIds);
  if (!groups.some((group) => group.standings.some((row) => row.played > 0))) return new Set();
  const teamCount = groups.reduce((total, group) => total + group.standings.length, 0);
  const size = getDefaultBracketSize(teamCount, groups.length);
  if (!size || size >= teamCount) return new Set();
  return new Set((selectPlayoffEntrants(groups, size) ?? []).map((entrant) => entrant.teamId));
}

// Playoff matches must also fall within the tournament dates (validate_match_integrity),
// but the draw spreads the group rounds up to the end date. Warn before the bracket is
// created when the days left after the group stage are fewer than the playoff stages.
export type PlayoffDateWarning = { daysLeft: number; stageCount: number; endDate: string };

export function getPlayoffDateWarning(lastGroupDay: string | null, endDate: string | null, bracketSize: number): PlayoffDateWarning | null {
  if (!lastGroupDay || !endDate) return null;
  const stageCount = Math.round(Math.log2(bracketSize));
  const daysLeft = Math.max(0, Math.round((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${lastGroupDay}T00:00:00Z`)) / 86_400_000));
  return daysLeft < stageCount ? { daysLeft, stageCount, endDate } : null;
}

// A bracket larger than the teams in the tables takes all of them and gives the top seeds byes.
export function seedPlayoff(groups: SeedingGroup[], size: number): Array<string | null> | null {
  const teamCount = groups.reduce((total, group) => total + group.standings.length, 0);
  if (!getBracketSizeOptionsWithByes(teamCount).some((option) => option === size)) return null;
  const entrants = selectPlayoffEntrants(groups, Math.min(size, teamCount));
  return entrants ? arrangeBracket(entrants, size) : null;
}

// A cup drawn without a table: the teams in random order are the seeds, so the byes go to
// randomly drawn teams and are spread over the bracket.
export function drawPlayoff(teamIds: string[], size: number, random: () => number): Array<string | null> {
  const shuffled = [...teamIds];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(random() * (index + 1));
    [shuffled[index], shuffled[randomIndex]] = [shuffled[randomIndex], shuffled[index]];
  }
  return arrangeBracket(shuffled.slice(0, size).map((teamId, index) => ({ teamId, groupName: `draw-${index}`, place: 1 })), size);
}

// Preview mode has no database: build the nodes create_tournament_bracket would insert
// (entrants in bracket order, each stage linked to the next) and move winners forward locally.
export function buildLocalBracket(entrantIds: Array<string | null>, scope: Pick<BracketNodeRow, "organization_id" | "tournament_id">, now: string): BracketNodeRow[] {
  const nodes: BracketNodeRow[] = [];
  const firstRoundSize = entrantIds.length / 2;
  let parents: string[] = [];
  for (let roundSize = 1; roundSize <= firstRoundSize; roundSize *= 2) {
    const stage: BracketStage = roundSize === 1 ? "final" : roundSize === 2 ? "semifinal" : roundSize === 4 ? "quarterfinal" : "round_of_16";
    const current = Array.from({ length: roundSize }, (_, index): BracketNodeRow => ({
      id: `local-${stage}-${index + 1}`,
      ...scope,
      stage,
      slot_number: index + 1,
      home_team_id: roundSize === firstRoundSize ? entrantIds[index * 2] ?? entrantIds[index * 2 + 1] ?? null : null,
      away_team_id: roundSize === firstRoundSize && entrantIds[index * 2] ? entrantIds[index * 2 + 1] ?? null : null,
      next_node_id: roundSize > 1 ? parents[Math.floor(index / 2)] : null,
      next_slot: roundSize > 1 ? (index % 2 === 0 ? "home" : "away") : null,
      created_at: now,
      updated_at: now
    }));
    nodes.push(...current);
    parents = current.map((node) => node.id);
  }
  // Byes move their team on at once, as create_tournament_bracket does.
  const firstRound = nodes.slice(-firstRoundSize);
  return firstRound
    .filter((node) => firstRoundSize > 1 && node.home_team_id && !node.away_team_id)
    .reduce((current, node) => advanceLocalBracket(current, node.id, node.home_team_id!), nodes);
}

export function advanceLocalBracket(nodes: BracketNodeRow[], nodeId: string, winnerId: string): BracketNodeRow[] {
  const node = nodes.find((item) => item.id === nodeId);
  if (!node?.next_node_id) return nodes;
  const side = node.next_slot === "home" ? "home_team_id" : "away_team_id";
  return nodes.map((item) => item.id === node.next_node_id ? { ...item, [side]: winnerId } : item);
}
