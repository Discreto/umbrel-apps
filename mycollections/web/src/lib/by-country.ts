/** The country filter and the "By country" order (1.21.0); no browser APIs, so the tests can use it too. */
import { findPlace } from "./places.js";

type Placed = { country: string; name: string };
/** One country of the collection: the key filtered on (its English name), its name shown, its flag code ("" for a region). */
export interface CountryCount { key: string; label: string; code: string; count: number }
/** The filter's value for items with no country. */
export const NO_COUNTRY = "\u0000none";

/** An item's country as filtered and sorted: "Portugal", "PT" and "portugal" are one country. Null when it has none. */
export function countryOf(text: string, lang: string): { key: string; label: string; code: string } | null {
  const v = (text ?? "").normalize("NFC").trim().replace(/\s+/g, " ");
  if (!v) return null;
  const p = findPlace(v, lang);
  return p ? { key: p.english, label: p.label, code: p.code } : { key: v.toLowerCase(), label: v, code: "" };
}
const compare = (lang: string) => (a: string, b: string) => a.localeCompare(b, lang, { sensitivity: "base" });

/** The countries in these items with how many items each, by name in `lang`; items with no country are counted apart. */
export function countryCounts(items: Placed[], lang: string): { countries: CountryCount[]; none: number } {
  const m = new Map<string, CountryCount>();
  let none = 0;
  for (const i of items) {
    const c = countryOf(i.country, lang);
    if (!c) { none++; continue; }
    const x = m.get(c.key);
    if (x) x.count++; else m.set(c.key, { ...c, count: 1 });
  }
  const by = compare(lang);
  return { countries: [...m.values()].sort((a, b) => by(a.label, b.label)), none };
}

/** The items of one country (`key` from countryCounts), those with none (NO_COUNTRY), or all of them (""). */
export function inCountry<T extends Placed>(items: T[], key: string, lang: string): T[] {
  if (!key) return items;
  return items.filter((i) => { const c = countryOf(i.country, lang); return key === NO_COUNTRY ? !c : c?.key === key; });
}

/** "By country": by the country's name in `lang`, then by the item's name; items with no country last. */
export function sortByCountry<T extends Placed>(items: T[], lang: string): T[] {
  const by = compare(lang);
  const named = items.map((i) => ({ i, c: countryOf(i.country, lang)?.label ?? "" }));
  return named.sort((a, b) => (!a.c !== !b.c ? (a.c ? -1 : 1) : by(a.c, b.c) || by(a.i.name, b.i.name))).map((x) => x.i);
}

/** Sorted items under one heading per country (the photos view), in the same order. */
export function countryGroups<T extends Placed>(items: T[], lang: string, noCountry: string): { label: string; code: string; items: T[] }[] {
  const out: { key: string; label: string; code: string; items: T[] }[] = [];
  for (const i of sortByCountry(items, lang)) {
    const c = countryOf(i.country, lang) ?? { key: NO_COUNTRY, label: noCountry, code: "" };
    const last = out.at(-1);
    if (last && last.key === c.key) last.items.push(i); else out.push({ ...c, items: [i] });
  }
  return out.map(({ label, code, items }) => ({ label, code, items }));
}
