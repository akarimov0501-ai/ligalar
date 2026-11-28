import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseLocale } from "../lib/i18n/locale.ts";
import { getI18n, translate } from "../lib/i18n/translate.ts";
import { formatTashkentLongDate } from "../lib/date.ts";
import { createMatchResultShareCard, createStandingsShareCard } from "../lib/share-card.ts";
import { buildTournamentExportSheets } from "../lib/tournament-export.ts";
import { formatArchiveRemaining } from "../lib/tournament-archive.ts";
import type { Tournament } from "../lib/supabase/types.ts";

describe("Uzbek and Russian localization", () => {
  it("localizes workbook labels and archive messages while preserving tournament names", () => {
    const tournament: Tournament = { id: "t", organization_id: "o", name: "Cup & <Final>", season: "2026", status: "completed", start_date: null, end_date: null, roster_limit: 15, archived_at: null, created_by: "u", created_at: "", updated_at: "" };
    const sheets = buildTournamentExportSheets({ locale: "ru", organizationName: "League", tournament, teams: [], matches: [], bracketNodes: [], events: [], players: [], exportedAt: new Date("2026-09-30T00:00:00Z") });
    assert.deepEqual(sheets.map((sheet) => sheet.name), ["Турнир", "Таблица группы", "Матчи", "Бомбардиры", "Протокол", "Составы", "Команды"]);
    assert.deepEqual(sheets[0].rows.find((row) => row[0] === "Турнир"), ["Турнир", "Cup & <Final>"]);
    assert.deepEqual(sheets[0].rows.find((row) => row[0] === "Статус"), ["Статус", "Завершён"]);
    assert.deepEqual(sheets[1].rows[0].slice(3, 7), ["И", "В", "Н", "П"]);
    const { t } = getI18n("ru");
    assert.equal(t(formatArchiveRemaining("2026-09-30T00:00:00Z", Date.parse("2026-09-30T00:00:00Z"))), "осталось 2 дн.");
    assert.equal(t("“Cup & <Final>” arxivdan tiklandi."), "«Cup & <Final>» восстановлен из архива.");
  });
  it("validates the saved locale and keeps Uzbek as the default", () => {
    assert.equal(parseLocale("ru"), "ru");
    for (const input of [null, undefined, "en", "RU", "ru; Path=/", {}]) assert.equal(parseLocale(input), "uz");
    assert.equal(translate("  Yangi turnir  ", "uz"), "  Yangi turnir  ");
  });

  it("translates complete messages and preserves whitespace and interpolated user data", () => {
    const { t } = getI18n("ru");
    assert.equal(t(" Yangi turnir "), " Новый турнир ");
    assert.equal(t("Boshqaruv paneli"), "Панель управления");
    assert.equal(t("Alpha & <Beta> turniri muvaffaqiyatli yaratildi."), "Турнир Alpha & <Beta> успешно создан.");
    assert.equal(t("Tashkilot nomi 120 ta belgidan oshmasligi kerak."), "Название организации не должно превышать 120 символов.");
    assert.equal(t("Phoenix FC"), "Phoenix FC");
    assert.equal(t("amateur_15d"), "amateur_15d");
  });

  it("keeps numbers and elements intact when localizing display values", () => {
    const { localize } = getI18n("ru");
    assert.equal(localize(42), 42);
    assert.equal(localize(null), null);
    assert.deepEqual(localize(["Kirish", false, 2]), ["Войти", false, 2]);
  });

  it("uses Russian singular, few and many forms in counters", () => {
    const { unit } = getI18n("ru");
    assert.equal(unit(1, "ta jamoa"), "команда");
    assert.equal(unit(2, "ta jamoa"), "команды");
    assert.equal(unit(5, "ta jamoa"), "команд");
    assert.equal(unit(21, "ta jamoa"), "команда");
    assert.equal(unit(11, "ta jamoa"), "команд");
    assert.equal(unit(0, "ta gol"), "голов");
    assert.equal(getI18n("uz").unit(1, "ta jamoa"), "ta jamoa");
    assert.equal(getI18n("ru").count(3, "ta a’zo"), "3 участника");
    assert.equal(getI18n("uz").count(3, "ta a’zo"), "3 ta a’zo");
  });

  it("fills {0} templates from params without touching user data", () => {
    assert.equal(getI18n("ru").t("{0} jamoasini tahrirlash", "Chempion"), "Редактировать команду Chempion");
    assert.equal(getI18n("uz").t("{0} jamoasini tahrirlash", "Chempion"), "Chempion jamoasini tahrirlash");
    assert.equal(getI18n("ru").t("{0} dan {1}", 2, 1), "2 : 1");
    assert.equal(getI18n("ru").t("Noma’lum shablon {0}", "x"), "Noma’lum shablon x");
  });

  it("renders Russian month names without changing Tashkent time", () => {
    const date = "2026-09-30T20:30:00.000Z";
    assert.equal(formatTashkentLongDate(date), "1 oktabr 2026 yil, 01:30");
    assert.match(formatTashkentLongDate(date, "ru"), /1 октября 2026.*01:30/);
  });

  it("localizes exported graphics and safely escapes names", () => {
    const card = createMatchResultShareCard({ locale: "ru", tournamentName: "Cup & <Final>", season: "2026", roundNumber: 3, homeName: "Alpha", homeShortName: "A", awayName: "Beta", awayShortName: "B", homeScore: 2, awayScore: 1, dateLabel: "30 сентября", venue: "" });
    assert.match(card.svg, /Cup &amp; &lt;Final&gt;/);
    assert.match(card.svg, /ЗАВЕРШЁН/);
    assert.match(card.svg, /3-й тур/);
    assert.match(card.svg, />—</);
    assert.doesNotMatch(card.svg, /YAKUNLANGAN|MAYDON|SANA/);
    const standings = createStandingsShareCard({ locale: "ru", organizationName: "League", tournamentName: "Cup", season: "2026", groupName: "A", rows: [] });
    assert.match(standings.svg, /КОМАНДА/);
    assert.match(standings.svg, /Таблица создана с помощью Ligalar.uz/);
  });
});
