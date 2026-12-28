/**
 * Investment holdings: how many of a fund, share or coin you own, at which price, and what it's worth.
 * Quantities are whole numbers of 1/100,000,000 (`quantityE8`), prices whole numbers of 1/10,000 euro (`priceE4`),
 * so nothing goes through floating point.
 */
import { divRound, type Cents } from "./money";

export const HOLDING_KINDS = ["fund", "share", "bond", "crypto", "cash", "other"] as const;
export type HoldingKind = (typeof HOLDING_KINDS)[number];
export interface Holding {
  id: number; account: string; name: string; ticker: string; kind: HoldingKind;
  quantityE8: number; priceE4: number;
  /** the day you entered this price */ priceDate: string;
  /** what you paid for all of it; null: not known */ costCents: Cents | null;
}
export interface HoldingView extends Holding {
  accountName: string; valueCents: Cents;
  /** null when you didn't enter what you paid */ gainCents: Cents | null;
}
export interface HoldingsOverview {
  /** the most valuable first */ items: HoldingView[];
  valueCents: Cents;
  /** over the holdings with a known cost only */ costCents: Cents; gainCents: Cents;
  /** some holdings have no cost, so they aren't in the gain */ partial: boolean;
  byKind: { kind: HoldingKind; valueCents: Cents }[];
}

export const QUANTITY_MAX = 10_000_000 * 1e8, PRICE_MAX = 10_000_000 * 1e4, VALUE_MAX: Cents = 10_000_000_000;

/** Quantity times price, rounded to the cent. */
export function holdingValue(quantityE8: number, priceE4: number): Cents {
  const unit = BigInt(1e10); // 1e8 (quantity) x 1e4 (price) per euro = 1e10 per cent
  return Number((BigInt(quantityE8) * BigInt(priceE4) + unit / BigInt(2)) / unit);
}

/** Text to a whole number of 1/10^decimals: "12,5" and "12.5" alike, "1.234,56" too. null: not a number, or more decimals than fit. */
export function parseScaled(text: string, decimals: number): number | null {
  let s = text.trim().replace(/[\s€]/g, "");
  if (s.includes(",") && s.includes(".")) {
    const sep = s.lastIndexOf(",") > s.lastIndexOf(".") ? "," : ".", other = sep === "," ? "." : ",";
    if (!new RegExp(`^\\d{1,3}(\\${other}\\d{3})+\\${sep}\\d+$`).test(s)) return null;
    s = s.split(other).join("");
  }
  const m = s.replace(",", ".").match(/^(\d*)(?:\.(\d*))?$/);
  if (!m || !(m[1] || m[2])) return null;
  const frac = (m[2] ?? "").replace(/0+$/, "");
  if (frac.length > decimals) return null;
  const n = Number((m[1] || "0") + frac.padEnd(decimals, "0"));
  return Number.isSafeInteger(n) ? n : null;
}
/** 1250000000 with 8 decimals → "12,5"; at least `min` decimals. */
export function scaledText(n: number, decimals: number, min = 0): string {
  const s = String(n).padStart(decimals + 1, "0"), frac = s.slice(-decimals).replace(/0+$/, "").padEnd(min, "0");
  return s.slice(0, -decimals) + (frac ? `,${frac}` : "");
}

export function holdingsOverview(holdings: Holding[], accountNames: Map<string, string>): HoldingsOverview {
  const items = holdings.map((h): HoldingView => {
    const valueCents = holdingValue(h.quantityE8, h.priceE4);
    return { ...h, accountName: accountNames.get(h.account) || h.account, valueCents, gainCents: h.costCents === null ? null : valueCents - h.costCents };
  }).sort((a, b) => b.valueCents - a.valueCents || a.name.localeCompare(b.name));
  const known = items.filter((i) => i.costCents !== null), sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  return {
    items, valueCents: sum(items.map((i) => i.valueCents)), costCents: sum(known.map((i) => i.costCents!)), gainCents: sum(known.map((i) => i.gainCents!)),
    partial: items.some((i) => i.costCents === null && i.kind !== "cash"),
    byKind: HOLDING_KINDS.map((kind) => ({ kind, valueCents: sum(items.filter((i) => i.kind === kind).map((i) => i.valueCents)) })).filter((k) => k.valueCents > 0).sort((a, b) => b.valueCents - a.valueCents),
  };
}

/** Gain as a percentage of what was paid, with one decimal; null without a cost. */
export const gainPercent = (gainCents: Cents, costCents: Cents): number | null => (costCents > 0 ? divRound(gainCents * 1000, costCents) / 10 : null);
