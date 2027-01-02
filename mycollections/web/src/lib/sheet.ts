/** A series laid out as a catalogue sheet (1.28.0); no browser APIs, so the tests use it too. */
export interface SheetPlace<T> { no: number | null; item: T | null }
export interface Sheet<T> { places: SheetPlace<T>[]; /** different ones you have, of `total` */ have: number; missing: number; /** items without a number yet */ unnumbered: number }
/**
 * The items by their number in the series, those without one last. When the series' total is known and every item has its
 * number, the numbers you miss are empty places (an item without a number might be one of them, so then none is shown).
 * A series whose items have no order (1.30.0: `numbered` false, as most lanyards) keeps the list's order and has no numbers.
 * `whole` is false when the items shown are only a part (a search, a country, the wishlist): nothing is missing then.
 */
export function seriesSheet<T extends { seriesNo: number | null }>(items: T[], total: number | null, whole = true, numbered = true): Sheet<T> {
  if (!numbered) return { places: items.map((item) => ({ no: null, item })), have: items.length, missing: 0, unnumbered: 0 };
  const ordered = items.filter((i) => i.seriesNo !== null).sort((a, b) => a.seriesNo! - b.seriesNo!), rest = items.filter((i) => i.seriesNo === null);
  const own = new Set(ordered.map((i) => i.seriesNo!));
  const places: SheetPlace<T>[] = [...ordered.map((item) => ({ no: item.seriesNo, item })), ...rest.map((item) => ({ no: null, item }))];
  const missing = total ? Array.from({ length: total }, (_, k) => k + 1).filter((n) => !own.has(n)) : [];
  if (whole && !rest.length) { places.push(...missing.map((no) => ({ no, item: null }))); places.sort((a, b) => a.no! - b.no!); }
  return { places, have: own.size + rest.length, missing: whole && !rest.length ? missing.length : 0, unnumbered: rest.length };
}
/** A series' date as typed: "2007-06" or "06/2007" → year and month to show in the page's language; anything else as it is. */
export function seriesMonth(s: string): string | null {
  const m = s.match(/^(\d{4})-(\d{1,2})$/), n = s.match(/^(\d{1,2})[/.-](\d{4})$/), y = m?.[1] ?? n?.[2], mo = Number(m?.[2] ?? n?.[1] ?? 0);
  return y && mo >= 1 && mo <= 12 ? `${y}-${String(mo).padStart(2, "0")}` : null;
}
