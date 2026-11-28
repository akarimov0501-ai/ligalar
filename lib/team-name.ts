// Club-type words that say nothing about the team ("Chilonzor FC" → CHI, not FC).
const genericWords = new Set(["FC", "FK", "SC", "CF", "AFC", "CLUB", "KLUB", "JAMOASI", "TEAM", "UNITED"]);

// The short name suggested while a new team's name is typed: the first three letters of
// its first meaningful word, upper case ("Yunusobod Yulduzi" → YUN). Apostrophes such as
// the Uzbek ‘ and ’ are dropped. Returns "" when the name has no letters.
// A short name already taken in the tournament (`taken`) is replaced by one that is free:
// the name's number ("Test 02" → T02, "Paxtakor 2" → PA2), its initials ("Real Sociedad" → RS),
// or a counter ("TES2").
export function suggestShortName(name: string, taken: Iterable<string> = []) {
  const words = name.toUpperCase().replace(/[‘’'`ʻʼ]/g, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const meaningful = words.filter((item) => !genericWords.has(item));
  const word = meaningful[0] ?? words[0] ?? "";
  const base = word.slice(0, 3);
  const used = new Set(Array.from(taken, (item) => item.trim().toUpperCase()));
  if (!base || !used.has(base)) return base;
  const isNumber = (item: string) => /^\p{N}+$/u.test(item);
  const number = words.filter(isNumber).join("").slice(-3);
  const letters = meaningful.find((item) => !isNumber(item)) ?? word;
  const initials = meaningful.filter((item) => !isNumber(item)).map((item) => item[0]).join("").slice(0, 3);
  const candidates = [
    number ? `${letters.slice(0, Math.max(1, 3 - number.length))}${number}` : "",
    initials.length >= 2 ? initials : "",
    ...Array.from({ length: 98 }, (_, index) => `${base}${index + 2}`)
  ];
  return candidates.find((candidate) => candidate && !used.has(candidate)) ?? base;
}
