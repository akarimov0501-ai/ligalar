export type DrawTeam = {
  id: string;
  groupName: string;
};

export type DrawFixture = {
  homeTeamId: string;
  awayTeamId: string;
  groupName: string;
  roundNumber: number;
};

export function shuffle<T>(items: T[], random: () => number) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(random() * (index + 1));
    [result[index], result[randomIndex]] = [result[randomIndex], result[index]];
  }
  return result;
}

function buildGroupRoundRobin(teams: DrawTeam[], random: () => number) {
  if (teams.length < 2) return [];

  const shuffled = shuffle(teams, random);
  const rotation: Array<DrawTeam | null> = [...shuffled];
  if (rotation.length % 2 === 1) rotation.push(null);

  const fixtures: DrawFixture[] = [];
  const rounds = rotation.length - 1;
  const half = rotation.length / 2;

  for (let roundIndex = 0; roundIndex < rounds; roundIndex += 1) {
    for (let pairIndex = 0; pairIndex < half; pairIndex += 1) {
      const left = rotation[pairIndex];
      const right = rotation[rotation.length - 1 - pairIndex];
      if (!left || !right) continue;

      const swapSides = (roundIndex + pairIndex) % 2 === 1;
      fixtures.push({
        homeTeamId: swapSides ? right.id : left.id,
        awayTeamId: swapSides ? left.id : right.id,
        groupName: left.groupName,
        roundNumber: roundIndex + 1
      });
    }

    const fixed = rotation[0];
    const rotating = rotation.slice(1);
    rotating.unshift(rotating.pop() ?? null);
    rotation.splice(0, rotation.length, fixed, ...rotating);
  }

  return fixtures;
}

const DAY_MS = 86_400_000;
const EVENING_KICKOFF_MINUTES = 18 * 60;
const EARLIEST_KICKOFF_MINUTES = 9 * 60;
const LATEST_KICKOFF_MINUTES = 23 * 60;
const SLOT_MINUTES = 60;

function addDays(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function formatClock(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

// Day offset (from the start date) of every draw round: spread evenly over the tournament dates,
// several rounds on one day when there are more rounds than days, a week apart without an end date.
function getRoundDays(roundCount: number, startDate: string, endDate: string | null) {
  if (!endDate || endDate < startDate) return Array.from({ length: roundCount }, (_, index) => index * 7);
  const dayCount = Math.round((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / DAY_MS) + 1;
  return Array.from({ length: roundCount }, (_, index) => {
    if (roundCount === 1) return 0;
    return roundCount <= dayCount
      ? Math.round((dayCount - 1) * index / (roundCount - 1))
      : Math.floor(index * dayCount / roundCount);
  });
}

// Start minutes of `count` kickoffs an hour apart on one day: from 18:00 when they fit by 23:00,
// otherwise earlier (not before 09:00), squeezing the gap for very long days.
function dayKickoffMinutes(count: number, latestFirst: number) {
  const first = Math.max(EARLIEST_KICKOFF_MINUTES, Math.min(latestFirst, LATEST_KICKOFF_MINUTES - (count - 1) * SLOT_MINUTES));
  const step = count > 1 ? Math.max(1, Math.min(SLOT_MINUTES, Math.floor((LATEST_KICKOFF_MINUTES - first) / (count - 1)))) : 0;
  return Array.from({ length: count }, (_, index) => first + index * step);
}

export type GroupStageWindow = { endDate: string | null; reservedDays: number; fits: boolean };

// The last day the group draw may use: one day per playoff stage (2 → final, 4 → semifinal +
// final, …) stays free at the end of the tournament. When the dates are too short for that, the
// whole period is used and `fits` is false so the organizer can be warned before the draw.
export function getGroupStageWindow(startDate: string, endDate: string | null, playoffSize: number): GroupStageWindow {
  const stageCount = playoffSize >= 2 ? Math.round(Math.log2(playoffSize)) : 0;
  if (!endDate || endDate < startDate || stageCount === 0) return { endDate, reservedDays: 0, fits: true };
  const groupEnd = addDays(endDate, -stageCount);
  if (groupEnd < startDate) return { endDate, reservedDays: 0, fits: false };
  return { endDate: groupEnd, reservedDays: stageCount, fits: true };
}

// Kickoff of every draw round as a Tashkent wall-clock "YYYY-MM-DDTHH:mm".
// Rounds are spread over the tournament dates at 18:00. With more rounds than
// days, a day holds several rounds an hour apart (ending at 18:00), so a team
// never gets two matches at the same time. Without an end date each round gets
// its own week.
export function scheduleDrawRounds(roundCount: number, startDate: string, endDate: string | null) {
  if (roundCount < 1) return [];
  const dayOfRound = getRoundDays(roundCount, startDate, endDate);
  const roundsOnDay = new Map<number, number>();
  for (const day of dayOfRound) roundsOnDay.set(day, (roundsOnDay.get(day) ?? 0) + 1);

  const usedSlots = new Map<number, number>();
  return dayOfRound.map((day) => {
    const rounds = roundsOnDay.get(day) ?? 1;
    const slot = usedSlots.get(day) ?? 0;
    usedSlots.set(day, slot + 1);
    // Several rounds on one day end at 18:00 (the evening slot stays the last one).
    const minutes = dayKickoffMinutes(rounds, EVENING_KICKOFF_MINUTES - (rounds - 1) * SLOT_MINUTES);
    return `${addDays(startDate, day)}T${formatClock(minutes[slot])}`;
  });
}

// Kickoff of every fixture (same order as given). Simultaneous: a round's matches start together
// (several pitches). Sequential: one pitch, so a day's matches follow each other an hour apart
// from 18:00, round by round.
export function scheduleDrawFixtures(fixtures: Array<Pick<DrawFixture, "roundNumber">>, startDate: string, endDate: string | null, sequential: boolean) {
  const roundCount = Math.max(0, ...fixtures.map((fixture) => fixture.roundNumber));
  if (roundCount < 1) return [];
  if (!sequential) {
    const roundKickoffs = scheduleDrawRounds(roundCount, startDate, endDate);
    return fixtures.map((fixture) => roundKickoffs[fixture.roundNumber - 1]);
  }

  const dayOfRound = getRoundDays(roundCount, startDate, endDate);
  // Fixtures ordered by round, keeping their order inside a round.
  const order = fixtures.map((fixture, index) => ({ fixture, index })).sort((first, second) => first.fixture.roundNumber - second.fixture.roundNumber || first.index - second.index);
  const perDay = new Map<number, number[]>();
  for (const { fixture, index } of order) {
    const day = dayOfRound[fixture.roundNumber - 1];
    perDay.set(day, [...(perDay.get(day) ?? []), index]);
  }

  const kickoffs: string[] = new Array(fixtures.length);
  for (const [day, indices] of perDay) {
    const minutes = dayKickoffMinutes(indices.length, EVENING_KICKOFF_MINUTES);
    indices.forEach((fixtureIndex, slot) => {
      kickoffs[fixtureIndex] = `${addDays(startDate, day)}T${formatClock(minutes[slot])}`;
    });
  }
  return kickoffs;
}

export type DrawDayLoad = { maxMatchesPerDay: number; minGapMinutes: number | null };

// How packed the drawn schedule gets: the busiest day and the shortest gap between two kickoffs
// on one day (null when no day has two). A gap under an hour means the dates are too short for
// the matches, so the organizer is warned before the draw.
export function getDrawDayLoad(groupSizes: number[], startDate: string, endDate: string | null, sequential: boolean): DrawDayLoad {
  const fixtures = groupSizes.filter((size) => size >= 2).flatMap((size) => {
    const rounds = size % 2 === 0 ? size - 1 : size;
    return Array.from({ length: rounds }, (_, round) => Array.from({ length: Math.floor(size / 2) }, () => ({ roundNumber: round + 1 }))).flat();
  });
  const byDay = new Map<string, number[]>();
  for (const kickoff of scheduleDrawFixtures(fixtures, startDate, endDate, sequential)) {
    const minutes = Number(kickoff.slice(11, 13)) * 60 + Number(kickoff.slice(14, 16));
    byDay.set(kickoff.slice(0, 10), [...(byDay.get(kickoff.slice(0, 10)) ?? []), minutes]);
  }
  let maxMatchesPerDay = 0;
  let minGapMinutes: number | null = null;
  for (const minutes of byDay.values()) {
    maxMatchesPerDay = Math.max(maxMatchesPerDay, minutes.length);
    const times = [...new Set(minutes)].sort((first, second) => first - second);
    for (let index = 1; index < times.length; index += 1) {
      const gap = times[index] - times[index - 1];
      minGapMinutes = minGapMinutes === null ? gap : Math.min(minGapMinutes, gap);
    }
  }
  return { maxMatchesPerDay, minGapMinutes };
}

// "A guruhi", "B guruhi", … — the same names the team form suggests.
export function getGroupName(index: number) {
  return `${String.fromCharCode(65 + index)} guruhi`;
}

// Group counts a draw can split the teams into: every group keeps at least two teams.
export function getDrawGroupCounts(teamCount: number) {
  return Array.from({ length: Math.max(1, Math.min(8, Math.floor(teamCount / 2))) }, (_, index) => index + 1);
}

// Random, balanced split (group sizes differ by at most one): team id -> group name.
export function assignRandomGroups(teamIds: string[], groupCount: number, random: () => number = Math.random) {
  const count = Math.max(1, Math.floor(groupCount));
  return new Map(shuffle(teamIds, random).map((teamId, index) => [teamId, getGroupName(index % count)]));
}

// Matches and rounds of a single round robin in groups of the given sizes.
export function countRoundRobin(groupSizes: number[]) {
  const playable = groupSizes.filter((size) => size >= 2);
  return {
    matches: playable.reduce((total, size) => total + size * (size - 1) / 2, 0),
    rounds: Math.max(0, ...playable.map((size) => size % 2 === 0 ? size - 1 : size))
  };
}

export function generateRandomRoundRobinDraw(
  teams: DrawTeam[],
  random: () => number = Math.random
) {
  const groups = new Map<string, DrawTeam[]>();

  for (const team of teams) {
    const groupName = team.groupName.trim();
    if (!groupName) continue;
    const current = groups.get(groupName) ?? [];
    current.push({ ...team, groupName });
    groups.set(groupName, current);
  }

  return Array.from(groups.values()).flatMap((groupTeams) =>
    buildGroupRoundRobin(groupTeams, random)
  );
}
