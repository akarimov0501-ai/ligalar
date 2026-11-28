import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMatchResultShareCard, createStandingsShareCard, matchResultShareInput, scoreFontSize, teamNameLines } from "../lib/share-card.ts";
import { getRoundLabel } from "../lib/bracket.ts";
import { formatTashkentLongDate } from "../lib/date.ts";

describe("share card SVG generation", () => {
  it("builds a match result card with escaped text and a PNG filename", () => {
    const card = createMatchResultShareCard({
      tournamentName: "IT & Media Cup <Final>",
      season: "2026",
      roundNumber: 3,
      homeName: "Alpha & Co",
      homeShortName: "ALP",
      awayName: "Bravo <Team>",
      awayShortName: "BRV",
      homeScore: 2,
      awayScore: 1,
      dateLabel: "28 sentabr 2026 yil, 19:00",
      venue: "Markaziy stadion"
    });

    assert.equal(card.width, 1200);
    assert.equal(card.height, 1200);
    assert.match(card.filename, /^natija-alpha-co-bravo-team\.png$/);
    assert.match(card.svg, /IT &amp; Media Cup &lt;Final&gt;/);
    assert.match(card.svg, /Alpha &amp; Co/);
    assert.match(card.svg, /Bravo &lt;Team&gt;/);
    assert.match(card.svg, />2:1</);
    // Without crests only the brand logo is drawn over its text fallback.
    assert.deepEqual(card.images.map((image) => image.url), ["/brand/ligalar-logo.png"]);
  });

  it("places team crests over the initials boxes of a match card", () => {
    const crestBase = "https://abc.supabase.co/storage/v1/object/public/team-crests/org";
    const card = createMatchResultShareCard({
      tournamentName: "Ligalar Cup",
      season: "2026",
      roundNumber: 1,
      homeName: "Alfa",
      homeShortName: "ALF",
      homeCrestUrl: `${crestBase}/home.png?v=1`,
      awayName: "Bravo",
      awayShortName: "BRV",
      awayCrestUrl: null,
      homeScore: 1,
      awayScore: 0,
      dateLabel: "1 oktabr",
      venue: "Stadion"
    });

    // The crest sits straight on the grey team panel instead of a white tile.
    assert.deepEqual(card.images[0], { url: `${crestBase}/home.png?v=1`, x: 154, y: 486, size: 180, radius: 44, background: "#eef3f0", padding: 0.04 });
    assert.equal(card.images.length, 2);
    // Initials stay in the SVG as the fallback when a crest cannot be loaded.
    assert.match(card.svg, />A</);
    assert.match(card.svg, />B</);
  });

  it("ignores crest URLs that are not https", () => {
    const card = createMatchResultShareCard({
      tournamentName: "Ligalar Cup",
      season: "2026",
      roundNumber: 1,
      homeName: "Alfa",
      homeShortName: "ALF",
      homeCrestUrl: "javascript:alert(1)",
      awayName: "Bravo",
      awayShortName: "BRV",
      awayCrestUrl: "  ",
      homeScore: 0,
      awayScore: 0,
      dateLabel: "1 oktabr",
      venue: "Stadion"
    });

    assert.deepEqual(card.images.map((image) => image.url), ["/brand/ligalar-logo.png"]);
  });

  it("shows a dash when the venue is missing", () => {
    const card = createMatchResultShareCard({
      tournamentName: "Ligalar Cup",
      season: "2026",
      roundNumber: 1,
      homeName: "Alfa",
      homeShortName: "ALF",
      awayName: "Bravo",
      awayShortName: "BRV",
      homeScore: 0,
      awayScore: 0,
      dateLabel: "1 oktabr",
      venue: "  "
    });
    assert.match(card.svg, />—</);
    assert.doesNotMatch(card.svg, /Maydon ko‘rsatilmagan/);
  });

  it("wraps long team names instead of running off the card", () => {
    const card = createMatchResultShareCard({
      tournamentName: "Ligalar Cup",
      season: "2026",
      roundNumber: 1,
      homeName: "Toshkent Yoshlar Futbol Akademiyasi",
      homeShortName: "TYF",
      awayName: "Alfa",
      awayShortName: "ALF",
      homeScore: 1,
      awayScore: 1,
      dateLabel: "1 oktabr",
      venue: "Stadion"
    });
    assert.match(card.svg, /<tspan x="244">Toshkent Yoshlar<\/tspan><tspan x="244" dy="\d+">Futbol Akademiyasi<\/tspan>/);
  });

  it("places a standings crest on each row that has one", () => {
    const card = createStandingsShareCard({
      organizationName: "Toshkent ligasi",
      tournamentName: "Ligalar Cup",
      season: "2026",
      groupName: "A guruhi",
      rows: [
        { rank: 1, name: "Alfa", shortName: "ALF", crestUrl: "https://abc.supabase.co/a.png", played: 1, wins: 1, draws: 0, losses: 0, difference: 2, points: 3, zone: "playoff" },
        { rank: 2, name: "Bravo", shortName: "BRV", played: 1, wins: 0, draws: 0, losses: 1, difference: -2, points: 0, zone: "ordinary" },
        { rank: 3, name: "Delta", shortName: "DLT", crestUrl: "https://abc.supabase.co/d.webp", played: 0, wins: 0, draws: 0, losses: 0, difference: 0, points: 0, zone: "ordinary" }
      ]
    });

    assert.deepEqual(card.images.map(({ url, x, y, size }) => ({ url, x, y, size })), [
      { url: "https://abc.supabase.co/a.png", x: 148, y: 510, size: 48 },
      { url: "https://abc.supabase.co/d.webp", x: 148, y: 510 + 2 * 74, size: 48 },
      { url: "/brand/ligalar-logo.png", x: 510, y: 30, size: 180 }
    ]);
    // Only a playoff place gets the green rank badge, and then the legend shows.
    assert.equal(card.svg.match(/<circle cx="105"/g)?.length, 1);
    assert.match(card.svg, /Pley-off/);
  });

  it("builds a standings card whose height grows with the table", () => {
    const rows = Array.from({ length: 16 }, (_, index) => ({
      rank: index + 1,
      name: `Jamoa ${index + 1}`,
      shortName: `J${index + 1}`,
      played: 7,
      wins: 4,
      draws: 2,
      losses: 1,
      difference: index === 15 ? -3 : 5,
      points: 14,
      zone: index < 2 ? "playoff" as const : "ordinary" as const
    }));

    const card = createStandingsShareCard({
      organizationName: "Toshkent ligasi",
      tournamentName: "Ligalar Cup",
      season: "2026",
      groupName: "A guruhi",
      rows
    });

    assert.equal(card.width, 1200);
    assert.ok(card.height > 1200);
    assert.match(card.filename, /^jadval-ligalar-cup-a-guruhi\.png$/);
    assert.match(card.svg, /A guruhi/);
    assert.match(card.svg, /Jamoa 16/);
    assert.match(card.svg, />-3</);
  });
});

describe("matchResultShareInput", () => {
  const tournament = { name: "Toshkent Kubogi", season: "2026" };
  const match = { round_number: 92, bracket_node_id: "node-1", home_score: 3, away_score: 1, kickoff_at: "2026-10-20T14:00:00.000Z", venue: null };

  it("labels the round, falls back for a missing venue and team, and formats the Tashkent date", () => {
    const input = matchResultShareInput({ locale: "uz", tournament, match, home: { name: "Alfa", short_name: "ALF" } });
    assert.equal(input.tournamentName, "Toshkent Kubogi");
    assert.equal(input.roundLabel, getRoundLabel(92, true));
    assert.equal(input.homeName, "Alfa");
    assert.equal(input.awayName, "Noma’lum jamoa");
    assert.equal(input.awayShortName, "?");
    assert.equal(input.homeScore, 3);
    assert.equal(input.venue, "—");
    assert.equal(input.dateLabel, formatTashkentLongDate(match.kickoff_at, "uz"));
    assert.match(createMatchResultShareCard(input).svg, /Alfa/);
  });

  it("passes the teams' crest URLs to the card", () => {
    const crestUrl = "https://abc.supabase.co/storage/v1/object/public/team-crests/org/team.png?v=2";
    const input = matchResultShareInput({ locale: "uz", tournament, match, home: { name: "Alfa", short_name: "ALF", crest_url: crestUrl }, away: { name: "Bravo", short_name: "BRV", crest_url: null } });
    assert.equal(input.homeCrestUrl, crestUrl);
    assert.equal(input.awayCrestUrl, null);
    assert.deepEqual(createMatchResultShareCard(input).images.map((image) => image.url), [crestUrl, "/brand/ligalar-logo.png"]);
  });
});

describe("teamNameLines", () => {
  it("keeps a short name on one line at full size", () => {
    assert.deepEqual(teamNameLines("Bektemir Bo‘ri"), { lines: ["Bektemir Bo‘ri"], fontSize: 34 });
  });

  it("breaks a long name at a word boundary", () => {
    assert.deepEqual(teamNameLines("Uchtepa Qoplonlari"), { lines: ["Uchtepa", "Qoplonlari"], fontSize: 34 });
  });

  it("shrinks and then clips a line that is still too long", () => {
    const shrunk = teamNameLines("Toshkent Yoshlar Futbol Akademiyasi");
    assert.deepEqual(shrunk.lines, ["Toshkent Yoshlar", "Futbol Akademiyasi"]);
    assert.ok(shrunk.fontSize < 34 && shrunk.fontSize >= 26);

    const single = teamNameLines("Qoraqalpog‘istonliklarjamoasi");
    assert.equal(single.fontSize, 26);
    assert.equal(single.lines.length, 1);
    assert.ok(single.lines[0].endsWith("…"));
  });
});

describe("scoreFontSize", () => {
  it("shrinks two-digit scores to fit the score block", () => {
    assert.equal(scoreFontSize("2:0"), 150);
    assert.equal(scoreFontSize("10:2"), 124);
    assert.equal(scoreFontSize("10:10"), 104);
  });
});
