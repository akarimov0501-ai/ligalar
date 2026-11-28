import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { advanceLocalBracket, arrangeBracket, buildLocalBracket, countBracketMatches, drawPlayoff, findSameGroupPairs, getBracketSizeOptions, getBracketSizeOptionsWithByes, hasEmptyBracketPair, getDefaultBracketSize, getKnockoutBracketSize, getPenaltyWinnerId, getPlayoffDateWarning, getPlayoffEntrantIds, getPlayoffZoneTeamIds, getRoundLabel, resolvePlayoffWinner, seedPlayoff, selectPlayoffEntrants, summarizePlayoff, type SeedingGroup } from "../lib/bracket.ts";

// Groups "A", "B", … whose teams are named by group and place ("A1", "A2", …) and ranked in that order.
function groups(...sizes: number[]): SeedingGroup[] {
  return sizes.map((size, index) => {
    const groupName = String.fromCharCode(65 + index);
    return {
      groupName,
      standings: Array.from({ length: size }, (_, place) => ({ teamId: `${groupName}${place + 1}`, name: `${groupName}${place + 1}`, points: 10 - place * 3, difference: 0, goalsFor: 0 }))
    };
  });
}

function pairs(slots: Array<string | null>) {
  return slots.flatMap((team, index) => index % 2 === 0 ? [`${team}-${slots[index + 1] ?? "bye"}`] : []);
}

describe("getRoundLabel", () => {
  it("names playoff stages by their reserved round number", () => {
    assert.equal(getRoundLabel(90, true), "1/8 final");
    assert.equal(getRoundLabel(93, true), "Final");
  });

  it("keeps numeric labels for group rounds, even in the reserved range", () => {
    assert.equal(getRoundLabel(3, false), "3-tur");
    assert.equal(getRoundLabel(92, false), "92-tur");
  });
});

describe("playoff winners", () => {
  const match = { home_team_id: "home", away_team_id: "away" };

  it("takes the higher score and ignores a stale penalty pick", () => {
    assert.equal(resolvePlayoffWinner(match, 2, 1, null), "home");
    assert.equal(resolvePlayoffWinner(match, 0, 3, "home"), "away");
  });

  it("needs a penalty winner from the two teams when the score is level", () => {
    assert.equal(resolvePlayoffWinner(match, 1, 1, "away"), "away");
    assert.equal(resolvePlayoffWinner(match, 1, 1, null), null);
    assert.equal(resolvePlayoffWinner(match, 1, 1, "other"), null);
  });

  it("reports a penalty winner only for completed level playoff matches", () => {
    const base = { status: "completed" as const, bracket_node_id: "node", home_score: 2, away_score: 2, winner_team_id: "away" };
    assert.equal(getPenaltyWinnerId(base), "away");
    assert.equal(getPenaltyWinnerId({ ...base, home_score: 3 }), null);
    assert.equal(getPenaltyWinnerId({ ...base, bracket_node_id: null }), null);
    assert.equal(getPenaltyWinnerId({ ...base, status: "live" as const }), null);
  });
});

describe("bracket sizes", () => {
  it("offers only the sizes the active teams can fill", () => {
    assert.deepEqual(getBracketSizeOptions(3), [2]);
    assert.deepEqual(getBracketSizeOptions(12), [2, 4, 8]);
    assert.deepEqual(getBracketSizeOptions(1), []);
  });

  it("defaults to two teams per group, or half of a single league", () => {
    assert.equal(getDefaultBracketSize(8, 2), 4);
    assert.equal(getDefaultBracketSize(16, 4), 8);
    assert.equal(getDefaultBracketSize(12, 3), 8);
    assert.equal(getDefaultBracketSize(8, 1), 4);
    assert.equal(getDefaultBracketSize(4, 1), 2);
    assert.equal(getDefaultBracketSize(6, 3), 4);
    assert.equal(getDefaultBracketSize(1, 1), null);
    // A cup that starts with the playoff gives every team a place, with byes for the empty slots.
    assert.equal(getKnockoutBracketSize(8), 8);
    assert.equal(getKnockoutBracketSize(12), 16);
    assert.equal(getKnockoutBracketSize(6), 8);
    assert.equal(getKnockoutBracketSize(7), 8);
    assert.equal(getKnockoutBracketSize(15), 16);
    assert.equal(getKnockoutBracketSize(3), 4);
    assert.equal(getKnockoutBracketSize(40), 16);
    assert.equal(getKnockoutBracketSize(1), null);
  });

  it("offers a bracket with byes while more than half of its slots hold a team", () => {
    assert.deepEqual(getBracketSizeOptionsWithByes(6), [2, 4, 8]);
    assert.deepEqual(getBracketSizeOptionsWithByes(4), [2, 4]);
    assert.deepEqual(getBracketSizeOptionsWithByes(5), [2, 4, 8]);
    assert.deepEqual(getBracketSizeOptionsWithByes(9), [2, 4, 8, 16]);
    assert.deepEqual(getBracketSizeOptionsWithByes(1), []);
  });
});

describe("best of a place across groups of different sizes", () => {
  it("compares points per game, so a team from a smaller group is not held back", () => {
    const table: SeedingGroup[] = [
      { groupName: "A", standings: [{ teamId: "A1", name: "A1", points: 9, difference: 6, goalsFor: 7, played: 3 }, { teamId: "A2", name: "A2", points: 4, difference: 1, goalsFor: 4, played: 3 }] },
      { groupName: "B", standings: [{ teamId: "B1", name: "B1", points: 6, difference: 4, goalsFor: 5, played: 2 }, { teamId: "B2", name: "B2", points: 3, difference: 0, goalsFor: 2, played: 2 }] },
      { groupName: "C", standings: [{ teamId: "C1", name: "C1", points: 6, difference: 3, goalsFor: 4, played: 2 }, { teamId: "C2", name: "C2", points: 1, difference: -2, goalsFor: 1, played: 2 }] }
    ];
    // Raw points would take A2 (4); per game B2 has 1.5 against A2's 1.33.
    assert.deepEqual(selectPlayoffEntrants(table, 4)!.map((entrant) => entrant.teamId), ["A1", "B1", "C1", "B2"]);
  });
});

describe("playoff byes", () => {
  it("gives the byes to the top seeds and never leaves a pair without a team", () => {
    // 6 teams from two groups in an 8-team bracket: the group winners skip the quarterfinal.
    assert.deepEqual(pairs(seedPlayoff(groups(3, 3), 8)!), ["A1-bye", "B2-A3", "B1-bye", "A2-B3"]);
    for (let teamCount = 3; teamCount <= 16; teamCount += 1) {
      for (const size of getBracketSizeOptionsWithByes(teamCount).filter((option) => option > 2)) {
        for (const groupCount of [1, 2, 3, 4]) {
          const sizes = Array.from({ length: groupCount }, (_, index) => Math.floor(teamCount / groupCount) + (index < teamCount % groupCount ? 1 : 0)).filter((count) => count > 0);
          const slots = seedPlayoff(groups(...sizes), size)!;
          assert.equal(slots.length, size);
          assert.equal(hasEmptyBracketPair(slots), false, `${teamCount} teams, ${groupCount} groups, size ${size}`);
          assert.equal(slots.filter((slot) => slot === null).length, Math.max(0, size - teamCount));
          assert.equal(new Set(slots.filter(Boolean)).size, Math.min(size, teamCount));
          // A bye always sits on the away side.
          slots.forEach((slot, index) => { if (index % 2 === 0) assert.notEqual(slot, null); });
        }
      }
    }
  });

  it("flags first-round pairs of group-mates, ignoring byes", () => {
    const groupOf = (teamId: string) => teamId[0];
    assert.deepEqual(findSameGroupPairs(seedPlayoff(groups(2, 2), 4)!, groupOf), []);
    // Picking A2 as A1's opponent swaps B1 into A2's slot, so B1 meets B2.
    assert.deepEqual(findSameGroupPairs(["A1", "A2", "B1", "B2"], groupOf), [0, 1]);
    assert.deepEqual(findSameGroupPairs(["A1", null, "B1", "B2"], groupOf), [1]);
    assert.deepEqual(findSameGroupPairs(["A1", "x"], () => undefined), []);
  });

  it("draws a cup of 7 into an 8-team bracket with one bye", () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const slots = drawPlayoff(["a", "b", "c", "d", "e", "f", "g"], 8, random);
    assert.equal(slots.filter((slot) => slot === null).length, 1);
    assert.equal(hasEmptyBracketPair(slots), false);
    assert.equal(new Set(slots.filter(Boolean)).size, 7);
  });

  it("moves a bye team to the next stage in the local bracket", () => {
    const nodes = buildLocalBracket(["a", null, "b", "c", "d", null, "e", "f"], { organization_id: "o", tournament_id: "t" }, "now");
    const semis = nodes.filter((node) => node.stage === "semifinal").sort((first, second) => first.slot_number - second.slot_number);
    assert.deepEqual([semis[0].home_team_id, semis[0].away_team_id, semis[1].home_team_id, semis[1].away_team_id], ["a", null, "d", null]);
    const summary = summarizePlayoff(nodes, [], [{ id: "a", name: "A", short_name: "A" }]);
    const quarter = summary[0].pairs[0];
    assert.deepEqual([quarter.bye, quarter.winnerId, summary[0].pairs[1].bye], [true, "a", false]);
    // A semifinal waiting for its second team is not a bye.
    assert.equal(summary[1].pairs[0].bye, false);
    // 6 teams in 8 slots play 5 matches: two quarterfinal pairs are byes.
    assert.equal(countBracketMatches(nodes), 5);
    assert.equal(countBracketMatches(nodes.filter((node) => node.stage === "quarterfinal"), nodes), 2);
    assert.equal(countBracketMatches(nodes.filter((node) => node.stage === "semifinal"), nodes), 2);
  });
});

describe("playoff seeding", () => {
  it("crosses two groups so group-mates can only meet in the final", () => {
    assert.deepEqual(pairs(seedPlayoff(groups(4, 4), 4)!), ["A1-B2", "B1-A2"]);
    assert.deepEqual(pairs(seedPlayoff(groups(4, 4), 8)!), ["A1-B4", "B2-A3", "B1-A4", "A2-B3"]);
    assert.deepEqual(pairs(seedPlayoff(groups(3, 3), 2)!), ["A1-B1"]);
  });

  it("pairs winners with runners-up from other groups and splits each group across the halves", () => {
    const slots = seedPlayoff(groups(4, 4, 4, 4), 8)!;
    assert.deepEqual(pairs(slots), ["A1-C2", "D1-B2", "B1-D2", "C1-A2"]);
    const topHalf = slots.slice(0, 4).map((team) => team[0]).sort();
    assert.deepEqual(topHalf, ["A", "B", "C", "D"]);
  });

  it("seeds a single league table 1 v N, with 1 and 2 in opposite halves", () => {
    assert.deepEqual(pairs(seedPlayoff(groups(8), 4)!), ["A1-A4", "A2-A3"]);
    assert.deepEqual(pairs(seedPlayoff(groups(10), 8)!), ["A1-A8", "A4-A5", "A2-A7", "A3-A6"]);
  });

  it("fills spare places with the best next-placed teams", () => {
    const table = groups(4, 4, 4);
    table[1].standings[1] = { ...table[1].standings[1], points: 9 };
    table[2].standings[1] = { ...table[2].standings[1], points: 7, difference: 5 };
    const entrants = selectPlayoffEntrants(table, 4)!;
    assert.deepEqual(entrants.map((entrant) => entrant.teamId), ["A1", "B1", "C1", "B2"]);
    assert.equal(entrants[3].place, 2);
  });

  it("keeps group-mates apart in the first round with an odd number of groups", () => {
    for (const size of [4, 8]) {
      const slots = seedPlayoff(groups(4, 4, 4), size)!;
      assert.equal(new Set(slots).size, size);
      for (const pair of pairs(slots)) {
        const [home, away] = pair.split("-");
        assert.notEqual(home[0], away[0], `${pair} in a ${size}-team bracket`);
      }
    }
  });

  it("swaps a lower seed away from its group-mate", () => {
    const seeds = [
      { teamId: "A1", groupName: "A", place: 1 },
      { teamId: "B1", groupName: "B", place: 1 },
      { teamId: "C1", groupName: "C", place: 1 },
      { teamId: "A2", groupName: "A", place: 2 }
    ];
    assert.deepEqual(pairs(arrangeBracket(seeds)), ["A1-C1", "B1-A2"]);
  });

  it("fills a bracket with byes, but not past half of its slots", () => {
    assert.deepEqual(seedPlayoff(groups(2, 1), 4), ["A1", null, "B1", "A2"]);
    assert.equal(seedPlayoff(groups(2, 1), 8), null);
  });
});

describe("getPlayoffDateWarning", () => {
  it("warns when the days after the group stage are fewer than the playoff stages", () => {
    assert.deepEqual(getPlayoffDateWarning("2026-10-10", "2026-10-10", 4), { daysLeft: 0, stageCount: 2, endDate: "2026-10-10" });
    assert.deepEqual(getPlayoffDateWarning("2026-10-10", "2026-10-11", 8), { daysLeft: 1, stageCount: 3, endDate: "2026-10-11" });
  });

  it("stays quiet when every stage can get its own day or the dates are open", () => {
    assert.equal(getPlayoffDateWarning("2026-10-10", "2026-10-12", 4), null);
    assert.equal(getPlayoffDateWarning("2026-10-10", "2026-10-11", 2), null);
    assert.equal(getPlayoffDateWarning(null, "2026-10-11", 4), null);
    assert.equal(getPlayoffDateWarning("2026-10-10", null, 4), null);
  });
});

describe("local bracket (preview mode)", () => {
  it("links every stage to the next like create_tournament_bracket", () => {
    const nodes = buildLocalBracket(["A1", "B2", "B1", "A2"], { organization_id: "o", tournament_id: "t" }, "now");
    assert.deepEqual(nodes.map((node) => [node.stage, node.slot_number, node.home_team_id, node.away_team_id, node.next_node_id, node.next_slot]), [
      ["final", 1, null, null, null, null],
      ["semifinal", 1, "A1", "B2", "local-final-1", "home"],
      ["semifinal", 2, "B1", "A2", "local-final-1", "away"]
    ]);
  });

  it("moves a winner into the next stage slot", () => {
    const nodes = buildLocalBracket(["A1", "B2", "B1", "A2"], { organization_id: "o", tournament_id: "t" }, "now");
    const advanced = advanceLocalBracket(advanceLocalBracket(nodes, "local-semifinal-2", "A2"), "local-semifinal-1", "A1");
    const final = advanced.find((node) => node.stage === "final");
    assert.equal(final?.home_team_id, "A1");
    assert.equal(final?.away_team_id, "A2");
    assert.equal(advanceLocalBracket(advanced, "local-final-1", "A1"), advanced);
  });
});

describe("playoff zone", () => {
  const played = (sizes: number[], games = 1) => groups(...sizes).map((group) => ({ ...group, standings: group.standings.map((row) => ({ ...row, played: games })) }));

  it("takes the first-stage teams from the bracket, or from the playoff matches", () => {
    const nodes = [
      { stage: "final" as const, home_team_id: "A1", away_team_id: null },
      { stage: "semifinal" as const, home_team_id: "A1", away_team_id: "A4" },
      { stage: "semifinal" as const, home_team_id: "A2", away_team_id: "A3" }
    ];
    assert.deepEqual(getPlayoffEntrantIds(nodes).sort(), ["A1", "A2", "A3", "A4"]);
    const matches = [
      { bracket_node_id: null, round_number: 7, home_team_id: "A5", away_team_id: "A6" },
      { bracket_node_id: "s1", round_number: 92, home_team_id: "A1", away_team_id: "A4" },
      { bracket_node_id: "f", round_number: 93, home_team_id: "A1", away_team_id: "A2" }
    ];
    assert.deepEqual(getPlayoffEntrantIds([], matches), ["A1", "A4"]);
    assert.deepEqual(getPlayoffEntrantIds([], matches.slice(0, 1)), []);
  });

  it("marks the real entrants once the bracket exists", () => {
    assert.deepEqual([...getPlayoffZoneTeamIds(played([8]), ["A1", "A2", "A3", "A4"])].sort(), ["A1", "A2", "A3", "A4"]);
  });

  it("projects the default bracket before it exists, and only after results", () => {
    assert.deepEqual([...getPlayoffZoneTeamIds(played([8]), [])].sort(), ["A1", "A2", "A3", "A4"]);
    assert.deepEqual([...getPlayoffZoneTeamIds(played([4, 4]), [])].sort(), ["A1", "A2", "B1", "B2"]);
    assert.equal(getPlayoffZoneTeamIds(played([8], 0), []).size, 0);
    // Two teams both reach a final-only bracket: no zone worth marking.
    assert.equal(getPlayoffZoneTeamIds(played([2]), []).size, 0);
  });
});

describe("summarizePlayoff", () => {
  const teams = ["a", "b", "c", "d"].map((id) => ({ id, name: `Team ${id}`, short_name: id.toUpperCase() }));
  const nodes = [
    { id: "final", stage: "final" as const, slot_number: 1, home_team_id: "a", away_team_id: null },
    { id: "s2", stage: "semifinal" as const, slot_number: 2, home_team_id: "b", away_team_id: "c" },
    { id: "s1", stage: "semifinal" as const, slot_number: 1, home_team_id: "a", away_team_id: "d" }
  ];
  const playoffMatch = (nodeId: string, home: string, away: string, status: "scheduled" | "live" | "completed" | "cancelled", score: [number, number], winner: string | null = null) => ({
    bracket_node_id: nodeId, home_team_id: home, away_team_id: away, status, home_score: score[0], away_score: score[1], winner_team_id: winner, kickoff_at: "2026-10-20T13:00:00Z"
  });

  it("lists the stages in playing order with pairs by slot", () => {
    const stages = summarizePlayoff(nodes, [], teams);
    assert.deepEqual(stages.map((stage) => stage.stage), ["semifinal", "final"]);
    assert.deepEqual(stages[0].pairs.map((pair) => [pair.home?.name, pair.away?.name]), [["Team a", "Team d"], ["Team b", "Team c"]]);
    assert.equal(stages[1].pairs[0].away, null);
    assert.equal(stages[0].pairs[0].status, null);
  });

  it("shows scores once a match starts and marks winners and penalty shoot-outs", () => {
    const stages = summarizePlayoff(nodes, [
      playoffMatch("s1", "a", "d", "completed", [2, 2], "d"),
      playoffMatch("s2", "b", "c", "scheduled", [0, 0]),
      playoffMatch("final", "a", "c", "cancelled", [0, 0])
    ], teams);
    const [s1, s2] = stages[0].pairs;
    assert.deepEqual([s1.homeScore, s1.awayScore, s1.winnerId, s1.penalties], [2, 2, "d", true]);
    assert.deepEqual([s2.homeScore, s2.awayScore, s2.status, s2.winnerId], [null, null, "scheduled", null]);
    // A cancelled match does not count as the pair's match.
    assert.equal(stages[1].pairs[0].status, null);
    const live = summarizePlayoff(nodes, [playoffMatch("s2", "b", "c", "live", [1, 0])], teams)[0].pairs[1];
    assert.deepEqual([live.homeScore, live.awayScore, live.winnerId], [1, 0, null]);
    const decided = summarizePlayoff(nodes, [playoffMatch("s2", "b", "c", "completed", [3, 1])], teams)[0].pairs[1];
    assert.deepEqual([decided.winnerId, decided.penalties], ["b", false]);
  });
});
