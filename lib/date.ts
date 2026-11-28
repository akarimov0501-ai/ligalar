import type { Locale } from "./i18n/locale.ts";

export const TASHKENT_TIME_ZONE = "Asia/Tashkent";
export const TASHKENT_UTC_OFFSET_MINUTES = 300;

export type DateInput = Date | string | number | null | undefined;

type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

const LOCAL_DATE_TIME_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/;

const HAS_EXPLICIT_OFFSET = /(?:Z|[+-]\d{2}:?\d{2})$/i;

// Intl has no Uzbek month data in many browsers ("M09"), and the server's ICU
// differs from the client's, so every label is built from fixed month lists.
const MONTH_NAMES_UZ = [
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
  "dekabr",
];

const MONTH_NAMES_RU_GENITIVE = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];

function pad(value: number, length = 2): string {
  return String(value).padStart(length, "0");
}

function wallClockToUtc(parts: ZonedParts & { millis: number }): Date | null {
  const { year, month, day, hour, minute, second, millis } = parts;

  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    !Number.isInteger(second) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59
  ) {
    return null;
  }

  const offsetMillis = TASHKENT_UTC_OFFSET_MINUTES * 60 * 1000;
  const localMillis = Date.UTC(year, month - 1, day, hour, minute, second, millis);
  if (Number.isNaN(localMillis)) {
    return null;
  }

  const verification = new Date(localMillis);
  if (
    verification.getUTCFullYear() !== year ||
    verification.getUTCMonth() !== month - 1 ||
    verification.getUTCDate() !== day ||
    verification.getUTCHours() !== hour ||
    verification.getUTCMinutes() !== minute ||
    verification.getUTCSeconds() !== second
  ) {
    return null;
  }

  return new Date(localMillis - offsetMillis);
}

function toDate(value: DateInput): Date | null {
  if (value === null || value === undefined) {
    return null;
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      return null;
    }
    const fromNumber = new Date(value);
    return Number.isNaN(fromNumber.getTime()) ? null : fromNumber;
  }

  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }

  if (!HAS_EXPLICIT_OFFSET.test(trimmed)) {
    const match = LOCAL_DATE_TIME_PATTERN.exec(trimmed);
    if (match) {
      return wallClockToUtc({
        year: Number(match[1]),
        month: Number(match[2]),
        day: Number(match[3]),
        hour: Number(match[4]),
        minute: Number(match[5]),
        second: match[6] ? Number(match[6]) : 0,
        millis: match[7] ? Number(match[7].padEnd(3, "0")) : 0,
      });
    }
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function getZonedParts(date: Date): ZonedParts | null {
  try {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: TASHKENT_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });

    const lookup: Record<string, string> = {};
    for (const part of formatter.formatToParts(date)) {
      if (part.type !== "literal") {
        lookup[part.type] = part.value;
      }
    }

    const parts: ZonedParts = {
      year: Number(lookup.year),
      month: Number(lookup.month),
      day: Number(lookup.day),
      hour: Number(lookup.hour),
      minute: Number(lookup.minute),
      second: Number(lookup.second),
    };

    const values = Object.values(parts);
    if (values.some((entry) => !Number.isFinite(entry))) {
      return null;
    }

    return parts;
  } catch {
    return null;
  }
}

export function formatTashkentDateTime(value: DateInput): string {
  const date = toDate(value);
  if (!date) {
    return "";
  }

  const parts = getZonedParts(date);
  if (!parts) {
    return "";
  }

  return `${pad(parts.day)}.${pad(parts.month)}.${parts.year}, ${pad(parts.hour)}:${pad(parts.minute)}`;
}

export function formatTashkentLongDate(value: DateInput, locale: Locale = "uz"): string {
  const date = toDate(value);
  if (!date) {
    return "";
  }

  const parts = getZonedParts(date);
  if (!parts) {
    return "";
  }

  const monthName = (locale === "ru" ? MONTH_NAMES_RU_GENITIVE : MONTH_NAMES_UZ)[parts.month - 1] ?? "";
  if (!monthName) {
    return "";
  }

  const time = `${pad(parts.hour)}:${pad(parts.minute)}`;
  return locale === "ru"
    ? `${parts.day} ${monthName} ${parts.year} г., ${time}`
    : `${parts.day} ${monthName} ${parts.year} yil, ${time}`;
}

export function isoToTashkentDateTimeInput(value: DateInput): string {
  const date = toDate(value);
  if (!date) {
    return "";
  }

  const parts = getZonedParts(date);
  if (!parts) {
    return "";
  }

  return `${pad(parts.year, 4)}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}`;
}

export function tashkentDateTimeInputToIso(value: DateInput): string {
  if (typeof value !== "string") {
    return "";
  }

  const match = LOCAL_DATE_TIME_PATTERN.exec(value.trim());
  if (!match) {
    return "";
  }

  const result = wallClockToUtc({
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4]),
    minute: Number(match[5]),
    second: match[6] ? Number(match[6]) : 0,
    millis: match[7] ? Number(match[7].padEnd(3, "0")) : 0,
  });

  return result ? result.toISOString() : "";
}
// Tournament dates are plain "YYYY-MM-DD" values: "DD.MM.YYYY".
export function formatDateOnly(value: string | null | undefined): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? "");
  return match ? `${match[3]}.${match[2]}.${match[1]}` : "";
}

// A datetime-local value ("YYYY-MM-DDTHH:MM") as "DD.MM.YYYY, HH:MM". The browser draws the
// field in its own locale (10/15/2026 07:00 PM), so the form repeats the value in the site format.
export function formatDateTimeInput(value: string | null | undefined): string {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(value ?? "");
  return match ? `${formatDateOnly(match[1])}, ${match[2]}` : "";
}

// Tashkent calendar day ("YYYY-MM-DD") of an instant or of a wall-clock input value.
export function tashkentDateOf(value: DateInput): string {
  return isoToTashkentDateTimeInput(value).slice(0, 10);
}

export function addDaysToDate(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

// min/max for a datetime-local kickoff input. Without an end date the year is still
// capped at four digits: browsers size the year field from max.
export function tournamentKickoffBounds(startDate: string | null, endDate: string | null) {
  return { min: startDate ? `${startDate}T00:00` : undefined, max: endDate ? `${endDate}T23:59` : "9999-12-31T23:59" };
}

// Mirrors validate_match_integrity: the kickoff's Tashkent day must fall within the tournament dates.
export function isKickoffWithinTournament(kickoff: DateInput, startDate: string | null, endDate: string | null): boolean {
  const day = tashkentDateOf(kickoff);
  if (!day) return false;
  return (!startDate || day >= startDate) && (!endDate || day <= endDate);
}

// A wall-clock kickoff for the next match: the day after the latest one at the same time,
// or an hour later on the same day when the tournament ends that day. Empty when nothing fits.
export function suggestNextKickoff(latestKickoff: DateInput, startDate: string | null, endDate: string | null): string {
  const latest = isoToTashkentDateTimeInput(latestKickoff);
  if (!latest) return startDate ? `${startDate}T18:00` : "";
  const day = latest.slice(0, 10);
  const time = latest.slice(11);
  const nextDay = addDaysToDate(day, 1);
  if (!endDate || nextDay <= endDate) return `${nextDay}T${time}`;
  const minutes = Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) + 60;
  return day <= endDate && minutes <= 23 * 60 ? `${day}T${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}` : "";
}

// A playoff stage is played on one day: its first match goes to the day after the earlier
// matches (suggestNextKickoff), the next ones an hour after the stage's latest match that day.
// So both semifinals share a day and the final keeps the next one.
export function suggestPlayoffKickoff(earlierLatest: DateInput, stageLatest: DateInput, startDate: string | null, endDate: string | null): string {
  const latest = isoToTashkentDateTimeInput(stageLatest);
  if (!latest) return suggestNextKickoff(earlierLatest, startDate, endDate);
  const minutes = Number(latest.slice(11, 13)) * 60 + Number(latest.slice(14, 16)) + 60;
  if (minutes <= 23 * 60) return `${latest.slice(0, 10)}T${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
  return suggestNextKickoff(stageLatest, startDate, endDate);
}

export function formatTashkentTime(value: DateInput): string {
  const date = toDate(value);
  const parts = date ? getZonedParts(date) : null;
  return parts ? `${pad(parts.hour)}:${pad(parts.minute)}` : "";
}

export function formatTashkentDayMonth(value: DateInput, locale: Locale = "uz"): string {
  const date = toDate(value);
  const parts = date ? getZonedParts(date) : null;
  if (!parts) return "";
  if (locale === "ru") {
    const monthName = MONTH_NAMES_RU_GENITIVE[parts.month - 1];
    return monthName ? `${parts.day} ${monthName}` : "";
  }
  const monthName = MONTH_NAMES_UZ[parts.month - 1];
  return monthName ? `${parts.day}-${monthName}` : "";
}
