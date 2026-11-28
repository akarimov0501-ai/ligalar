import type { ReactNode } from "react";
import { intlLocale, type Locale } from "./locale.ts";
import { ru, ruPlurals } from "./ru.ts";

type Param = string | number;

const normalize = (value: string) => value.replace(/\s+/g, " ").trim();
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Keep the caller's surrounding whitespace around a translated message.
const keepEdges = (value: string, result: string) => (value.match(/^\s*/)?.[0] ?? "") + result + (value.match(/\s*$/)?.[0] ?? "");
const fill = (template: string, params: readonly Param[]) =>
  template.replace(/\{(\d+)\}/g, (placeholder, index: string) => String(params[Number(index)] ?? placeholder));

type Pattern = { regex: RegExp; indices: number[]; target: string };
let patterns: Pattern[] | null = null;

// Fallback for messages that arrive as finished Uzbek text (lib helpers, database messages):
// recover the parameters by matching the `{0}` templates. Call sites should pass params to t() instead.
function getPatterns() {
  patterns ??= Object.entries(ru)
    .filter(([source]) => /\{\d+\}/.test(source))
    .sort(([a], [b]) => b.replace(/\{\d+\}/g, "").length - a.replace(/\{\d+\}/g, "").length)
    .map(([source, target]) => ({
      regex: new RegExp("^" + source.split(/\{\d+\}/).map(escapeRegex).join("([\\s\\S]*?)") + "$"),
      indices: [...source.matchAll(/\{(\d+)\}/g)].map((match) => Number(match[1])),
      target
    }));
  return patterns;
}

function matchPattern(source: string): string | undefined {
  for (const pattern of getPatterns()) {
    const match = pattern.regex.exec(source);
    if (!match) continue;
    const params = new Map(pattern.indices.map((index, i) => [index, match[i + 1]]));
    return pattern.target.replace(/\{(\d+)\}/g, (_, index: string) => params.get(Number(index)) ?? "");
  }
  return undefined;
}

// Translate a whole Uzbek message. With params, `value` is a `{0}` template looked up directly.
export function translate(value: string, locale: Locale, params: readonly Param[] = []): string {
  if (locale === "uz") return params.length > 0 ? fill(value, params) : value;
  const source = normalize(value);
  const direct = ru[source];
  if (params.length > 0) return fill(direct ?? value, params);
  const result = direct ?? matchPattern(source);
  if (result === undefined) return value;
  return source === value ? result : keepEdges(value, result);
}

const ruPluralRules = new Intl.PluralRules(intlLocale("ru"));

function createI18n(locale: Locale) {
  const t = (value: string, ...params: Param[]) => translate(value, locale, params);
  const unit = (count: number, noun: string): string => {
    if (locale === "uz") return noun;
    const forms = ruPlurals[noun];
    if (!forms) return t(noun);
    const plural = ruPluralRules.select(count);
    return forms[plural === "one" ? 0 : plural === "few" ? 1 : 2];
  };
  // "5 ta jamoa" / "5 команд": the number followed by its correctly declined noun.
  const count = (value: number, noun: string) => `${value} ${unit(value, noun)}`;
  // Translate display strings passed through as ReactNode; elements and numbers are returned as-is.
  const localize = <T extends ReactNode>(value: T): T => {
    if (typeof value === "string") return t(value) as T;
    if (Array.isArray(value)) return value.map((child) => localize(child)) as unknown as T;
    return value;
  };
  return { locale, t, unit, count, localize };
}

export type I18n = ReturnType<typeof createI18n>;

const instances: Partial<Record<Locale, I18n>> = {};

export function getI18n(locale: Locale): I18n {
  return (instances[locale] ??= createI18n(locale));
}
