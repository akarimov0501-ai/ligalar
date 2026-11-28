import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  TASHKENT_UTC_OFFSET_MINUTES,
  formatTashkentDateTime,
  formatTashkentLongDate,
  formatTashkentDayMonth,
  formatTashkentTime,
  formatDateOnly,
  formatDateTimeInput,
  isKickoffWithinTournament,
  isoToTashkentDateTimeInput,
  suggestNextKickoff,
  suggestPlayoffKickoff,
  tashkentDateOf,
  tashkentDateTimeInputToIso,
  tournamentKickoffBounds
} from "../lib/date.ts";

describe("formatTashkentDateTime", () => {
  it("formats a UTC timestamp in Asia/Tashkent", () => {
    assert.equal(formatTashkentDateTime("2026-04-12T14:00:00.000Z"), "12.04.2026, 19:00");
  });

  it("treats a naive string as Tashkent wall-clock time", () => {
    assert.equal(formatTashkentDateTime("2026-04-12T19:00"), "12.04.2026, 19:00");
  });

  it("respects an explicit offset in the input", () => {
    assert.equal(formatTashkentDateTime("2026-04-12T19:00:00+05:00"), "12.04.2026, 19:00");
    // 19:00 UTC is 00:00 the next day in Tashkent (+05:00).
    assert.equal(formatTashkentDateTime("2026-04-12T19:00:00+00:00"), "13.04.2026, 00:00");
  });

  it("pads single-digit day and month", () => {
    assert.equal(formatTashkentDateTime("2026-01-05T05:00:00.000Z"), "05.01.2026, 10:00");
  });

  it("accepts a Date and an epoch millisecond value", () => {
    const iso = "2026-04-12T14:00:00.000Z";
    assert.equal(formatTashkentDateTime(new Date(iso)), "12.04.2026, 19:00");
    assert.equal(formatTashkentDateTime(Date.parse(iso)), "12.04.2026, 19:00");
  });

  it("returns an empty string for missing or invalid input", () => {
    assert.equal(formatTashkentDateTime(null), "");
    assert.equal(formatTashkentDateTime(undefined), "");
    assert.equal(formatTashkentDateTime(""), "");
    assert.equal(formatTashkentDateTime("   "), "");
    assert.equal(formatTashkentDateTime("not-a-date"), "");
    assert.equal(formatTashkentDateTime(new Date("nope")), "");
  });
});

describe("formatTashkentLongDate", () => {
  it("uses an Uzbek month name", () => {
    assert.equal(formatTashkentLongDate("2026-04-12T14:00:00.000Z"), "12 aprel 2026 yil, 19:00");
  });

  it("maps every month to a name", () => {
    const names = Array.from({ length: 12 }, (_, month) =>
      formatTashkentLongDate(new Date(Date.UTC(2026, month, 15, 10, 0)))
    );
    assert.deepEqual(names.map((value) => value.split(" ")[1]), [
      "yanvar",
      "fevral",
      "mart",
      "aprel",
      "may",
      "iyun",
      "iyul",
      "avgust",
      "sentabr",
      "oktabr",
      "noyabr",
      "dekabr"
    ]);
  });
});

describe("isoToTashkentDateTimeInput", () => {
  it("produces a value suitable for datetime-local", () => {
    assert.equal(isoToTashkentDateTimeInput("2026-04-12T14:00:00.000Z"), "2026-04-12T19:00");
  });

  it("returns an empty string for invalid input", () => {
    assert.equal(isoToTashkentDateTimeInput("bad"), "");
  });
});

describe("tashkentDateTimeInputToIso", () => {
  it("converts Tashkent wall-clock time to UTC ISO", () => {
    assert.equal(tashkentDateTimeInputToIso("2026-04-12T19:00"), "2026-04-12T14:00:00.000Z");
  });

  it("accepts seconds and fractional seconds", () => {
    assert.equal(tashkentDateTimeInputToIso("2026-04-12T19:00:30"), "2026-04-12T14:00:30.000Z");
    assert.equal(tashkentDateTimeInputToIso("2026-04-12T19:00:30.5"), "2026-04-12T14:00:30.500Z");
  });

  it("accepts a space separator", () => {
    assert.equal(tashkentDateTimeInputToIso("2026-04-12 19:00"), "2026-04-12T14:00:00.000Z");
  });

  it("rejects out-of-range and impossible values", () => {
    assert.equal(tashkentDateTimeInputToIso("2026-13-01T10:00"), "");
    assert.equal(tashkentDateTimeInputToIso("2026-02-30T10:00"), "");
    assert.equal(tashkentDateTimeInputToIso("2026-04-12T25:00"), "");
    assert.equal(tashkentDateTimeInputToIso("2026-04-12T10:61"), "");
    assert.equal(tashkentDateTimeInputToIso("2026-04-12"), "");
    assert.equal(tashkentDateTimeInputToIso(""), "");
  });

  it("rejects non-string input", () => {
    assert.equal(tashkentDateTimeInputToIso(null), "");
    assert.equal(tashkentDateTimeInputToIso(12345), "");
  });
});

describe("round trip", () => {
  it("datetime-local -> ISO -> datetime-local is stable", () => {
    for (const wallClock of ["2026-01-01T00:00", "2026-06-30T23:59", "2026-12-31T12:34"]) {
      const iso = tashkentDateTimeInputToIso(wallClock);
      assert.equal(isoToTashkentDateTimeInput(iso), wallClock);
    }
  });

  it("uses a fixed +05:00 offset", () => {
    assert.equal(TASHKENT_UTC_OFFSET_MINUTES, 300);
    const iso = tashkentDateTimeInputToIso("2026-04-12T19:00");
    const offsetMinutes = (Date.parse(iso) - Date.parse("2026-04-12T19:00:00.000Z")) / 60000;
    assert.equal(-offsetMinutes, TASHKENT_UTC_OFFSET_MINUTES);
  });
});


describe("short Uzbek labels", () => {
  it("formats time and day-month in Tashkent without relying on Intl month data", () => {
    assert.equal(formatTashkentTime("2026-09-25T14:30:00.000Z"), "19:30");
    assert.equal(formatTashkentDayMonth("2026-09-25T14:30:00.000Z"), "25-sentabr");
    assert.equal(formatTashkentDayMonth("2026-12-31T20:00:00.000Z"), "1-yanvar");
    assert.equal(formatTashkentTime("not a date"), "");
  });
});

describe("tournament date range", () => {
  it("formats plain tournament dates", () => {
    assert.equal(formatDateOnly("2026-10-09"), "09.10.2026");
    assert.equal(formatDateOnly(null), "");
    assert.equal(formatDateOnly("202618-10-09"), "");
  });

  it("repeats a datetime-local value in the site format", () => {
    assert.equal(formatDateTimeInput("2026-10-15T19:00"), "15.10.2026, 19:00");
    assert.equal(formatDateTimeInput("2026-10-15T07:05:30"), "15.10.2026, 07:05");
    assert.equal(formatDateTimeInput("20261-10-15T19:00"), "");
    assert.equal(formatDateTimeInput(""), "");
  });

  it("takes the Tashkent day of an instant or a wall-clock value", () => {
    assert.equal(tashkentDateOf("2026-10-09T19:30:00.000Z"), "2026-10-10");
    assert.equal(tashkentDateOf("2026-10-09T23:30"), "2026-10-09");
    assert.equal(tashkentDateOf("202618-10-09T18:00"), "");
  });

  it("checks a kickoff against the tournament days like the database", () => {
    assert.equal(isKickoffWithinTournament("2026-10-09T00:00", "2026-10-09", "2026-10-10"), true);
    assert.equal(isKickoffWithinTournament("2026-10-10T23:59", "2026-10-09", "2026-10-10"), true);
    assert.equal(isKickoffWithinTournament("2026-10-11T00:00", "2026-10-09", "2026-10-10"), false);
    assert.equal(isKickoffWithinTournament("2026-10-08T23:59", "2026-10-09", null), false);
    assert.equal(isKickoffWithinTournament("2030-01-01T10:00", null, null), true);
    assert.equal(isKickoffWithinTournament("202618-10-09T18:00", null, null), false);
  });

  it("caps the year at four digits even without an end date", () => {
    assert.deepEqual(tournamentKickoffBounds("2026-10-09", "2026-10-10"), { min: "2026-10-09T00:00", max: "2026-10-10T23:59" });
    assert.deepEqual(tournamentKickoffBounds(null, null), { min: undefined, max: "9999-12-31T23:59" });
  });

  it("suggests the next free day, or an hour later on the last day", () => {
    assert.equal(suggestNextKickoff("2026-10-09T13:00:00.000Z", "2026-10-09", "2026-10-12"), "2026-10-10T18:00");
    assert.equal(suggestNextKickoff("2026-10-12T13:00:00.000Z", "2026-10-09", "2026-10-12"), "2026-10-12T19:00");
    assert.equal(suggestNextKickoff("2026-10-12T18:30:00.000Z", "2026-10-09", "2026-10-12"), "");
    assert.equal(suggestNextKickoff(null, "2026-10-09", "2026-10-12"), "2026-10-09T18:00");
    assert.equal(suggestNextKickoff(null, null, null), "");
  });

  it("keeps a playoff stage on one day and the next stage on the following day", () => {
    // Group stage ends 23.10 at 20:00 (15:00Z); the tournament ends 25.10.
    assert.equal(suggestPlayoffKickoff("2026-10-23T15:00:00.000Z", null, "2026-10-15", "2026-10-25"), "2026-10-24T20:00");
    // The second semifinal goes an hour after the first, the same day.
    assert.equal(suggestPlayoffKickoff("2026-10-23T15:00:00.000Z", "2026-10-24T15:00:00.000Z", "2026-10-15", "2026-10-25"), "2026-10-24T21:00");
    // The final follows the semifinals on the next day.
    assert.equal(suggestPlayoffKickoff("2026-10-24T16:00:00.000Z", null, "2026-10-15", "2026-10-25"), "2026-10-25T21:00");
    // A stage that would run past 23:00 moves on to the next day.
    assert.equal(suggestPlayoffKickoff(null, "2026-10-24T18:00:00.000Z", "2026-10-15", "2026-10-25"), "2026-10-25T23:00");
  });
});
