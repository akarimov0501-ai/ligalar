import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { crc32, columnName, createXlsx } from "../lib/xlsx.ts";
import { formatArchiveRemaining, isArchiveExpired, isVisibleTournament } from "../lib/tournament-archive.ts";
import { getTournamentOutcome } from "../lib/tournament-outcome.ts";
import { buildTournamentExportSheets, tournamentExportFilename } from "../lib/tournament-export.ts";
import type { BracketNodeRow, MatchRow, TeamRow, Tournament } from "../lib/supabase/types.ts";

const stamp = "2026-01-01T00:00:00.000Z";

function team(id: string, group = "A"): TeamRow {
  return { id, organization_id: "o", tournament_id: "t", name: `Team ${id}`, short_name: id.toUpperCase(), group_name: group, crest_url: null, is_active: true, created_at: stamp, updated_at: stamp };
}

function match(id: string, home: string, away: string, homeScore: number, awayScore: number, extra: Partial<MatchRow> = {}): MatchRow {
  return { id, organization_id: "o", tournament_id: "t", home_team_id: home, away_team_id: away, kickoff_at: stamp, status: "completed", home_score: homeScore, away_score: awayScore, venue: null, referee_id: null, minute: null, round_number: 1, bracket_node_id: null, winner_team_id: null, created_at: stamp, updated_at: stamp, ...extra };
}

describe("archive retention", () => {
  const archivedAt = "2026-09-30T10:00:00.000Z";
  const archivedMs = Date.parse(archivedAt);

  it("keeps an archive visible for exactly 2 days", () => {
    assert.equal(isArchiveExpired({ archived_at: null }), false);
    assert.equal(isVisibleTournament({ archived_at: archivedAt }, archivedMs + 48 * 3_600_000 - 1), true);
    assert.equal(isVisibleTournament({ archived_at: archivedAt }, archivedMs + 48 * 3_600_000), false);
  });

  it("describes the remaining time in Uzbek", () => {
    assert.equal(formatArchiveRemaining(archivedAt, archivedMs), "2 kun qoldi");
    assert.equal(formatArchiveRemaining(archivedAt, archivedMs + 5_000), "2 kun qoldi");
    assert.equal(formatArchiveRemaining(archivedAt, archivedMs + 48 * 3_600_000 - 60_000), "1 soatdan kam qoldi");
    assert.equal(formatArchiveRemaining(archivedAt, archivedMs + 2 * 3_600_000), "1 kun 22 soat qoldi");
    assert.equal(formatArchiveRemaining(archivedAt, archivedMs + 46 * 3_600_000), "2 soat qoldi");
    assert.equal(formatArchiveRemaining(archivedAt, archivedMs + 48 * 3_600_000), "o‘chirilmoqda");
  });
});

describe("getTournamentOutcome", () => {
  const teams = [team("a"), team("b"), team("c")];

  it("crowns the single-group leader once every match is decided", () => {
    const matches = [match("1", "a", "b", 2, 0), match("2", "b", "c", 1, 1), match("3", "a", "c", 3, 1)];
    assert.deepEqual(getTournamentOutcome(teams, matches, []), { finished: true, championTeamId: "a", groupWinners: [{ groupName: "A", teamId: "a" }] });
  });

  it("is not finished while a match is still open (cancelled ones are ignored)", () => {
    const matches = [match("1", "a", "b", 2, 0), match("2", "b", "c", 0, 0, { status: "scheduled" }), match("3", "a", "c", 0, 0, { status: "cancelled" })];
    assert.equal(getTournamentOutcome(teams, matches, []).finished, false);
  });

  it("uses the playoff final winner when there is a bracket", () => {
    const nodes = [{ id: "final", stage: "final" }] as Pick<BracketNodeRow, "id" | "stage">[];
    const groupDone = [match("1", "a", "b", 2, 0)];
    assert.equal(getTournamentOutcome(teams, groupDone, nodes).finished, false);
    const withFinal = [...groupDone, match("f", "a", "c", 0, 2, { bracket_node_id: "final", round_number: 93, winner_team_id: "c" })];
    const outcome = getTournamentOutcome(teams, withFinal, nodes);
    assert.equal(outcome.finished, true);
    assert.equal(outcome.championTeamId, "c");
  });

  it("reports group winners but no single champion for several groups", () => {
    const groups = [team("a", "A"), team("b", "A"), team("c", "B"), team("d", "B")];
    const outcome = getTournamentOutcome(groups, [match("1", "a", "b", 1, 0), match("2", "c", "d", 0, 3)], []);
    assert.equal(outcome.championTeamId, null);
    assert.deepEqual(outcome.groupWinners, [{ groupName: "A", teamId: "a" }, { groupName: "B", teamId: "d" }]);
  });
});

describe("xlsx writer", () => {
  it("computes standard CRC-32 and column names", () => {
    assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
    assert.deepEqual([0, 25, 26, 701, 702].map(columnName), ["A", "Z", "AA", "ZZ", "AAA"]);
  });

  it("produces a zip with one worksheet per sheet and escaped text", () => {
    const bytes = createXlsx([{ name: "Jadval", rows: [["Jamoa", "Ochko"], ["<Apex & Co>", 7]] }, { name: "Jadval", rows: [["x"]] }]);
    const view = new DataView(bytes.buffer);
    assert.equal(view.getUint32(0, true), 0x04034b50);
    assert.equal(view.getUint32(bytes.length - 22, true), 0x06054b50);
    assert.equal(view.getUint16(bytes.length - 12, true), 7);
    const text = new TextDecoder().decode(bytes);
    assert.match(text, /xl\/worksheets\/sheet2\.xml/);
    assert.match(text, /&lt;Apex &amp; Co&gt;/);
    assert.match(text, /<c r="B2"><v>7<\/v><\/c>/);
    assert.match(text, /name="Jadval 2"/);
  });
});

describe("tournament export", () => {
  const tournament: Tournament = { id: "t", organization_id: "o", name: "Toshkent Cup", season: "2026", status: "completed", start_date: "2026-04-01", end_date: "2026-06-30", roster_limit: 15, archived_at: null, created_by: "u", created_at: stamp, updated_at: stamp };

  it("builds every sheet with the champion and playoff stage names", () => {
    const teams = [team("a"), team("b")];
    const sheets = buildTournamentExportSheets({
      organizationName: "Liga",
      tournament,
      teams,
      matches: [match("f", "a", "b", 1, 0, { bracket_node_id: "final", round_number: 93, winner_team_id: "a" })],
      bracketNodes: [{ id: "final", stage: "final" } as BracketNodeRow],
      events: [{ id: "e", organization_id: "o", tournament_id: "t", match_id: "f", team_id: "a", player_name: "Jasur", event_type: "goal", minute: 12, note: null, created_at: stamp }],
      players: [],
      exportedAt: new Date(stamp)
    });
    assert.deepEqual(sheets.map((sheet) => sheet.name), ["Turnir", "Guruh jadvali", "O‘yinlar", "To‘purarlar", "Protokol", "Tarkiblar", "Jamoalar"]);
    assert.deepEqual(sheets[0].rows.find((row) => row[0] === "Chempion"), ["Chempion", "Team a"]);
    assert.equal(sheets[2].rows[1][0], "Final");
    assert.deepEqual(sheets[3].rows[1], [1, "Jasur", "Team a", 1]);
  });

  it("exports the bracket instead of the group table for a cup that starts with the playoff", () => {
    const teams = [team("a"), team("b"), team("c"), team("d")];
    const nodes = [
      { id: "s1", stage: "semifinal", slot_number: 1, home_team_id: "a", away_team_id: "d" },
      { id: "s2", stage: "semifinal", slot_number: 2, home_team_id: "b", away_team_id: "c" },
      { id: "final", stage: "final", slot_number: 1, home_team_id: "a", away_team_id: null }
    ] as BracketNodeRow[];
    const sheets = buildTournamentExportSheets({
      organizationName: "Liga",
      tournament: { ...tournament, status: "active", start_stage: "playoff" },
      teams,
      matches: [match("m1", "a", "d", 1, 1, { bracket_node_id: "s1", round_number: 92, winner_team_id: "a" })],
      bracketNodes: nodes,
      events: [],
      players: [],
      exportedAt: new Date(stamp)
    });
    assert.deepEqual(sheets.map((sheet) => sheet.name), ["Turnir", "Pley-off", "O‘yinlar", "To‘purarlar", "Protokol", "Tarkiblar", "Jamoalar"]);
    assert.deepEqual(sheets[1].rows.slice(1), [
      ["Yarim final", 1, "Team a", 1, 1, "Team d", "Team a (pen.)"],
      ["Yarim final", 2, "Team b", "", "", "Team c", ""],
      ["Final", 1, "Team a", "", "", "", ""]
    ]);
  });

  it("makes a safe file name", () => {
    assert.equal(tournamentExportFilename({ name: "Toshkent IT Cup!", season: "2026" }), "ligalar-toshkent-it-cup-2026.xlsx");
  });
});
