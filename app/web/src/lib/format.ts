import { dayShort, monthShort } from "@/lib/i18n";
import { formatEuro, parseCents, parseTypedCents } from "@finances/shared";

/** € 1.234,56 from integer cents. */
/** "€ 1.234" with a non-breaking space, so an amount never splits across two lines. */
const keep = (s: string) => s.replace("€ ", "€\u00a0");
export const money = (cents: number | null | undefined, round = false) => keep(formatEuro(Math.round(cents || 0), { round }));
export const moneySigned = (cents: number, round = false) => keep(formatEuro(cents, { round, sign: true }));
export const pct = (n: number | null | undefined) => `${(n || 0).toFixed(1)}%`;
export const monthLabel = (ym: string) => `${monthShort(+ym.slice(5, 7) - 1)} ${ym.slice(2, 4)}`;
export const monthLong = (ym: string | null | undefined) => (ym ? `${monthShort(+ym.slice(5, 7) - 1)} ${ym.slice(0, 4)}` : "–");
export const dateLabel = (d: string | null | undefined) => (d ? `${+d.slice(8, 10)} ${monthShort(+d.slice(5, 7) - 1)} ${d.slice(0, 4)}` : "–");
/** "1.234,56" or "10.000" (ten thousand) typed by the user → cents (exact); "" → null. */
export const euroInput = (text: string): number | null => (text.trim() === "" ? null : parseTypedCents(text));
/** Cents → text for an input field: 123456 → "1234,56". */
export const centsToInput = (c: number | null | undefined) => (c === null || c === undefined ? "" : `${c < 0 ? "-" : ""}${Math.floor(Math.abs(c) / 100)},${String(Math.abs(c) % 100).padStart(2, "0")}`);
/** Basis points → "1,59"; text → basis points. */
export const bpToInput = (bp: number | null | undefined) => (bp === null || bp === undefined ? "" : centsToInput(bp));
export const bpInput = (text: string): number | null => (text.trim() === "" ? null : parseCents(text));
export const bpLabel = (bp: number) => `${(bp / 100).toFixed(2)}%`;

/** A date range without repeats: "19–25 Jun 2026", "28 Jun – 3 Jul 2026", "28 Dec 2025 – 3 Jan 2026". */
export function dateRange(a: string, b: string): string {
  if (!a || !b) return dateLabel(a || b);
  const [ay, am, ad] = [a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10)], [by, bm, bd] = [b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)];
  if (a === b) return dateLabel(a);
  if (ay === by && am === bm) return `${ad}–${bd} ${monthShort(bm)} ${by}`;
  if (ay === by) return `${ad} ${monthShort(am)} – ${bd} ${monthShort(bm)} ${by}`;
  return `${dateLabel(a)} – ${dateLabel(b)}`;
}

export { dayShort, monthShort };
/** The twelve short month names in the chosen language. */
export const monthsShort = () => Array.from({ length: 12 }, (_, i) => monthShort(i));
