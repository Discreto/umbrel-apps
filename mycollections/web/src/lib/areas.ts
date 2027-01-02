/**
 * The area a lanyard or pin belongs to (1.30.0): football clubs, telecommunications, conferences… The item keeps the
 * English name of a known area (shown in the page's language); any other area is kept as typed. No browser APIs.
 */
export const AREAS = [
  "Advertising", "Agriculture", "Airlines and airports", "Animals", "Banks and insurance", "Beer, wine and spirits",
  "Cafés, bars and restaurants", "Cars and motorsport", "Charities and associations", "Cities and countries", "Clothing and footwear", "Conferences and trade fairs",
  "Construction and property", "Culture and museums", "Education", "Energy", "Environment", "Festivals and concerts",
  "Food and drink", "Football clubs", "Games and children", "Government and public services", "Health", "Hotels and tourism",
  "Industry", "Jobs and training", "Media", "Nightlife and parties", "Other sports", "Pharmaceuticals",
  "Plain, no print", "Police, fire and military", "Politics", "Radio and television", "Religion", "Science and research",
  "Security", "Shops and brands", "Supermarkets and shopping centres", "Technology", "Telecommunications", "Transport",
] as const;
const KNOWN = new Map(AREAS.map((a) => [a.toLowerCase(), a as string]));
const keyOf = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
/** The area as kept: a known one in its own spelling, else as typed. */
export const areaValue = (s: string, pt: (s: string) => string = (x) => x): string => {
  const k = keyOf(s);
  return KNOWN.get(k) ?? AREAS.find((a) => keyOf(pt(a)) === k) ?? s.trim().replace(/\s+/g, " ");
};
/** The area as shown. */
export const areaName = (s: string, t: (s: string) => string): string => { const a = KNOWN.get(keyOf(s)); return a ? t(a) : s; };

export interface AreaAlbum<T> { key: string; label: string; items: T[]; valueCents: number | null }
/** Items by area, in alphabetical order in the page's language; those without one last (key ""). */
export function areaAlbums<T extends { area: string; valueCents: number | null; quantity: number }>(items: T[], t: (s: string) => string, locale: string): AreaAlbum<T>[] {
  const by = new Map<string, T[]>();
  for (const i of items) { const k = keyOf(i.area ?? ""); const g = by.get(k); if (g) g.push(i); else by.set(k, [i]); }
  return [...by.entries()].map(([key, list]) => {
    const priced = list.filter((i) => i.valueCents !== null);
    return { key, label: areaName(list[0]!.area.trim(), t), items: list, valueCents: priced.length ? priced.reduce((s, i) => s + i.valueCents! * Math.max(1, i.quantity || 1), 0) : null };
  }).sort((a, b) => Number(!a.key) - Number(!b.key) || a.label.localeCompare(b.label, locale, { sensitivity: "base", numeric: true }));
}
