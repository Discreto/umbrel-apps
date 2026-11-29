import { formatEuro, parseCents, parseTypedCents } from "@finances/shared";

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** € 1.234,56 from integer cents. */
export const money = (cents: number | null | undefined, round = false) => formatEuro(Math.round(cents || 0), { round });
export const moneySigned = (cents: number, round = false) => formatEuro(cents, { round, sign: true });
export const pct = (n: number | null | undefined) => `${(n || 0).toFixed(1)}%`;
export const monthLabel = (ym: string) => `${MONTHS[+ym.slice(5, 7) - 1]} ${ym.slice(2, 4)}`;
export const monthLong = (ym: string | null | undefined) => (ym ? `${MONTHS[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}` : "–");
export const dateLabel = (d: string | null | undefined) => (d ? `${+d.slice(8, 10)} ${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}` : "–");
/** "1.234,56" or "10.000" (ten thousand) typed by the user → cents (exact); "" → null. */
export const euroInput = (text: string): number | null => (text.trim() === "" ? null : parseTypedCents(text));
/** Cents → text for an input field: 123456 → "1234,56". */
export const centsToInput = (c: number | null | undefined) => (c === null || c === undefined ? "" : `${c < 0 ? "-" : ""}${Math.floor(Math.abs(c) / 100)},${String(Math.abs(c) % 100).padStart(2, "0")}`);
/** Basis points → "1,59"; text → basis points. */
export const bpToInput = (bp: number | null | undefined) => (bp === null || bp === undefined ? "" : centsToInput(bp));
export const bpInput = (text: string): number | null => (text.trim() === "" ? null : parseCents(text));
export const bpLabel = (bp: number) => `${(bp / 100).toFixed(2)}%`;
