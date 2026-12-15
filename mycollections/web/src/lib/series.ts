/** Items grouped by series or edition (1.7.0); no browser APIs, so the tests can use it too. */
/** "  Amadora  BD " → "amadora bd": series compared case-insensitively, spaces trimmed. "Unknown" is no series. */
export const seriesKey = (s: string) => { const k = s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase(); return k === "unknown" || k === "desconhecido" || k === "—" ? "" : k; };
/** What grouping needs of an item. */
type Grouped = { series: string; valueCents: number | null; quantity: number };
export interface SeriesGroup<T extends Grouped = Grouped> { key: string; label: string; items: T[]; valueCents: number | null }
/**
 * Items by series or edition (1.7.0), in the order the first item of each series comes in the sorted list, the
 * sort kept inside each group. The label is the spelling used most. Items without a series come last, in one
 * group with key "" (shown without a header when no item has a series).
 */
export function seriesGroups<T extends Grouped>(items: T[]): SeriesGroup<T>[] {
  const by = new Map<string, T[]>(), alone: T[] = [];
  for (const i of items) { const k = seriesKey(i.series); if (!k) { alone.push(i); continue; } const g = by.get(k); if (g) g.push(i); else by.set(k, [i]); }
  const out: SeriesGroup<T>[] = [...by.entries()].map(([key, list]) => {
    const spell = new Map<string, number>();
    for (const i of list) { const s = i.series.trim().replace(/\s+/g, " "); spell.set(s, (spell.get(s) ?? 0) + 1); }
    // the spelling used most; on a tie the one with more capitals ("Amadora BD" over "amadora bd")
    const caps = (x: string) => x.length - x.replace(/\p{Lu}/gu, "").length;
    const label = [...spell.entries()].sort((a, b) => b[1] - a[1] || caps(b[0]) - caps(a[0]))[0]![0];
    const priced = list.filter((i) => i.valueCents !== null);
    return { key, label, items: list, valueCents: priced.length ? priced.reduce((s, i) => s + i.valueCents! * Math.max(1, i.quantity || 1), 0) : null };
  });
  if (alone.length) out.push({ key: "", label: "", items: alone, valueCents: null });
  return out;
}
