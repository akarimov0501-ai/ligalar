import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { assignRandomGroups, countRoundRobin, generateRandomRoundRobinDraw, getDrawDayLoad, getDrawGroupCounts, getGroupStageWindow, scheduleDrawFixtures, scheduleDrawRounds } from "../lib/draw.ts";

const fixedRandom = () => 0.25;

describe("generateRandomRoundRobinDraw", () => {
  it("creates every pair exactly once inside one group", () => {
    const teams = ["a", "b", "c", "d"].map((id) => ({ id, groupName: "A guruhi" }));
    const fixtures = generateRandomRoundRobinDraw(teams, fixedRandom);

    assert.equal(fixtures.length, 6);
    assert.equal(new Set(fixtures.map((fixture) =>
      [fixture.homeTeamId, fixture.awayTeamId].sort().join(":")
    )).size, 6);
    assert.equal(Math.max(...fixtures.map((fixture) => fixture.roundNumber)), 3);
  });

  it("supports odd team counts by giving one team a bye each round", () => {
    const teams = ["a", "b", "c"].map((id) => ({ id, groupName: "A guruhi" }));
    const fixtures = generateRandomRoundRobinDraw(teams, fixedRandom);

    assert.equal(fixtures.length, 3);
    assert.equal(Math.max(...fixtures.map((fixture) => fixture.roundNumber)), 3);
  });

  it("never pairs teams from different groups", () => {
    const fixtures = generateRandomRoundRobinDraw([
      { id: "a1", groupName: "A guruhi" },
      { id: "a2", groupName: "A guruhi" },
      { id: "b1", groupName: "B guruhi" },
      { id: "b2", groupName: "B guruhi" }
    ], fixedRandom);

    assert.equal(fixtures.length, 2);
    assert.deepEqual(new Set(fixtures.map((fixture) => fixture.groupName)), new Set(["A guruhi", "B guruhi"]));
    assert.ok(fixtures.every((fixture) => fixture.homeTeamId[0] === fixture.awayTeamId[0]));
  });

  it("changes pair ordering when the random source changes", () => {
    const teams = ["a", "b", "c", "d"].map((id) => ({ id, groupName: "A guruhi" }));
    const first = generateRandomRoundRobinDraw(teams, () => 0);
    const second = generateRandomRoundRobinDraw(teams, () => 0.999999);

    assert.notDeepEqual(first.slice(0, 2), second.slice(0, 2));
  });
});

describe("scheduleDrawRounds", () => {
  it("spreads rounds over the tournament dates at 18:00", () => {
    assert.deepEqual(scheduleDrawRounds(3, "2026-11-01", "2026-11-05"), ["2026-11-01T18:00", "2026-11-03T18:00", "2026-11-05T18:00"]);
    assert.deepEqual(scheduleDrawRounds(1, "2026-11-01", "2026-11-05"), ["2026-11-01T18:00"]);
    assert.deepEqual(scheduleDrawRounds(2, "2026-11-30", "2026-12-01"), ["2026-11-30T18:00", "2026-12-01T18:00"]);
  });

  it("puts several rounds on one day an hour apart in a one-day tournament", () => {
    assert.deepEqual(scheduleDrawRounds(3, "2026-11-01", "2026-11-01"), ["2026-11-01T16:00", "2026-11-01T17:00", "2026-11-01T18:00"]);
  });

  it("gives every round its own week without an end date", () => {
    assert.deepEqual(scheduleDrawRounds(3, "2026-11-01", null), ["2026-11-01T18:00", "2026-11-08T18:00", "2026-11-15T18:00"]);
  });

  it("never reuses a kickoff and stays inside the tournament dates", () => {
    for (let rounds = 1; rounds <= 63; rounds += 1) {
      for (let days = 1; days <= 10; days += 1) {
        const endDate = new Date(Date.UTC(2026, 10, days)).toISOString().slice(0, 10);
        const kickoffs = scheduleDrawRounds(rounds, "2026-11-01", endDate);
        assert.equal(kickoffs.length, rounds);
        assert.deepEqual([...kickoffs].sort(), kickoffs, `rounds ${rounds}, days ${days}: kickoffs must follow round order`);
        assert.equal(new Set(kickoffs).size, rounds, `rounds ${rounds}, days ${days}: duplicate kickoff`);
        for (const kickoff of kickoffs) {
          const [date, time] = kickoff.split("T");
          assert.ok(date >= "2026-11-01" && date <= endDate, `${kickoff} is outside the tournament`);
          assert.ok(time >= "09:00" && time <= "23:00", `${kickoff} is outside playing hours`);
        }
      }
    }
  });
});

describe("scheduleDrawFixtures", () => {
  const roundOf = (...rounds: number[]) => rounds.map((roundNumber) => ({ roundNumber }));

  it("starts a round's matches together when they are played at the same time", () => {
    assert.deepEqual(scheduleDrawFixtures(roundOf(1, 1, 2, 2), "2026-11-01", "2026-11-02", false), ["2026-11-01T18:00", "2026-11-01T18:00", "2026-11-02T18:00", "2026-11-02T18:00"]);
  });

  it("plays a day's matches one after another from 18:00 on a single pitch", () => {
    assert.deepEqual(scheduleDrawFixtures(roundOf(1, 1, 1, 1, 2, 2, 2, 2), "2026-11-01", "2026-11-02", true), [
      "2026-11-01T18:00", "2026-11-01T19:00", "2026-11-01T20:00", "2026-11-01T21:00",
      "2026-11-02T18:00", "2026-11-02T19:00", "2026-11-02T20:00", "2026-11-02T21:00"
    ]);
  });

  it("keeps rounds in order on a shared day and never double-books the pitch", () => {
    const fixtures = roundOf(2, 1, 2, 1, 3, 3);
    const kickoffs = scheduleDrawFixtures(fixtures, "2026-11-01", "2026-11-01", true);
    assert.equal(new Set(kickoffs).size, fixtures.length);
    const firstRoundLatest = Math.max(...kickoffs.filter((_, index) => fixtures[index].roundNumber === 1).map((kickoff) => Date.parse(`${kickoff}:00Z`)));
    const secondRoundEarliest = Math.min(...kickoffs.filter((_, index) => fixtures[index].roundNumber === 2).map((kickoff) => Date.parse(`${kickoff}:00Z`)));
    assert.ok(firstRoundLatest < secondRoundEarliest);
    for (const kickoff of kickoffs) assert.ok(kickoff.slice(11) >= "09:00" && kickoff.slice(11) <= "23:00");
  });
});

describe("draw groups", () => {
  it("offers group counts that keep at least two teams per group", () => {
    assert.deepEqual(getDrawGroupCounts(2), [1]);
    assert.deepEqual(getDrawGroupCounts(7), [1, 2, 3]);
    assert.deepEqual(getDrawGroupCounts(8), [1, 2, 3, 4]);
    assert.equal(getDrawGroupCounts(40).length, 8);
  });

  it("splits the teams into balanced groups at random", () => {
    const ids = ["a", "b", "c", "d", "e", "f", "g"];
    const groups = assignRandomGroups(ids, 2, fixedRandom);
    assert.equal(groups.size, ids.length);
    const sizes = [...groups.values()].reduce((counts, group) => counts.set(group, (counts.get(group) ?? 0) + 1), new Map<string, number>());
    assert.deepEqual([...sizes.keys()].sort(), ["A guruhi", "B guruhi"]);
    assert.deepEqual([...sizes.values()].sort(), [3, 4]);
    assert.notDeepEqual([...assignRandomGroups(ids, 2, () => 0).entries()], [...assignRandomGroups(ids, 2, () => 0.999999).entries()]);
  });

  it("counts the matches and rounds of the group round robins", () => {
    assert.deepEqual(countRoundRobin([8]), { matches: 28, rounds: 7 });
    assert.deepEqual(countRoundRobin([4, 4]), { matches: 12, rounds: 3 });
    assert.deepEqual(countRoundRobin([4, 3]), { matches: 9, rounds: 3 });
  });
});

describe("getGroupStageWindow", () => {
  it("keeps one free day per playoff stage at the end of the tournament", () => {
    assert.deepEqual(getGroupStageWindow("2026-10-13", "2026-10-20", 4), { endDate: "2026-10-18", reservedDays: 2, fits: true });
    assert.deepEqual(getGroupStageWindow("2026-10-13", "2026-10-20", 2), { endDate: "2026-10-19", reservedDays: 1, fits: true });
    assert.deepEqual(getGroupStageWindow("2026-10-13", "2026-10-20", 8), { endDate: "2026-10-17", reservedDays: 3, fits: true });
  });

  it("uses the whole period without a playoff or an end date", () => {
    assert.deepEqual(getGroupStageWindow("2026-10-13", "2026-10-20", 0), { endDate: "2026-10-20", reservedDays: 0, fits: true });
    assert.deepEqual(getGroupStageWindow("2026-10-13", null, 4), { endDate: null, reservedDays: 0, fits: true });
  });

  it("reports when the dates are too short for the playoff", () => {
    assert.deepEqual(getGroupStageWindow("2026-10-13", "2026-10-14", 4), { endDate: "2026-10-14", reservedDays: 0, fits: false });
    assert.deepEqual(getGroupStageWindow("2026-10-13", "2026-10-13", 2), { endDate: "2026-10-13", reservedDays: 0, fits: false });
  });

  it("lets the draw end before the reserved days", () => {
    const window = getGroupStageWindow("2026-10-13", "2026-10-20", 4);
    assert.deepEqual(scheduleDrawRounds(3, "2026-10-13", window.endDate), ["2026-10-13T18:00", "2026-10-16T18:00", "2026-10-18T18:00"]);
  });
});

describe("getDrawDayLoad", () => {
  it("flags a schedule whose kickoffs fall under an hour apart", () => {
    // 15 teams in one league over 3 days on one pitch: 35 matches on the busiest day, 24 minutes apart.
    assert.deepEqual(getDrawDayLoad([15], "2026-11-01", "2026-11-03", true), { maxMatchesPerDay: 35, minGapMinutes: 24 });
    // 7 teams in groups of 4 and 3 over 9 days: three matches an hour apart on a match day.
    assert.deepEqual(getDrawDayLoad([4, 3], "2026-10-15", "2026-10-23", true), { maxMatchesPerDay: 3, minGapMinutes: 60 });
    // Several pitches: one round per day kicks off together.
    assert.deepEqual(getDrawDayLoad([4, 4], "2026-10-15", "2026-10-23", false), { maxMatchesPerDay: 4, minGapMinutes: null });
  });
});
