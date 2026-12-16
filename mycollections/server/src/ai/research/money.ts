/**
 * Prices in any common currency, and euros from the European Central Bank's daily reference rates (1.5.10).
 * The rates come from one fixed address (no user-supplied URL), are cached for 12 hours and are only numbers:
 * when they can't be fetched, prices in other currencies stay out of the value (the report says so).
 */
import type { AiFetch } from "../../ai.js";

export const ECB_RATES = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";
export interface Rates { date: string; perEuro: Record<string, number> }

/** Currency marks, longest first so "US$" wins over "$". Words are matched as whole words, lowercased. */
const MARKS: [string, string][] = [
  ["us$", "USD"], ["ca$", "CAD"], ["c$", "CAD"], ["au$", "AUD"], ["a$", "AUD"], ["nz$", "NZD"], ["hk$", "HKD"], ["s$", "SGD"], ["r$", "BRL"], ["mx$", "MXN"],
  ["cn¥", "CNY"], ["¥", "JPY"], ["円", "JPY"], ["€", "EUR"], ["£", "GBP"], ["$", "USD"], ["zł", "PLN"], ["₩", "KRW"], ["₹", "INR"],
];
const CODES = ["EUR", "USD", "GBP", "JPY", "CHF", "CAD", "AUD", "NZD", "HKD", "SGD", "BRL", "MXN", "CNY", "PLN", "SEK", "NOK", "DKK", "CZK", "HUF", "KRW", "INR", "TRY", "ZAR", "RON"];
const WORDS: Record<string, string> = { euro: "EUR", euros: "EUR", eur: "EUR", dollars: "USD", dollar: "USD", pounds: "GBP", yen: "JPY", rmb: "CNY", yuan: "CNY", reais: "BRL", francs: "CHF" };

/** The currency a price is written in, or "" when it doesn't say. */
export function currencyOf(v: string): string {
  const low = v.toLowerCase();
  const words = low.split(/[^a-z]+/).filter(Boolean);
  for (const w of words) { const c = WORDS[w] ?? (CODES.includes(w.toUpperCase()) ? w.toUpperCase() : ""); if (c) return c; }
  for (const [m, c] of MARKS) if (low.includes(m)) return c;
  return "";
}

/** "4,50", "1.200,00", "1,200.00", "12.90" → cents (the last separator is decimal when 1 or 2 digits follow it). */
function cents(num: string): number | null {
  let t = num.replace(/[  ]/g, "");
  const dec = Math.max(t.lastIndexOf("."), t.lastIndexOf(","));
  t = dec >= 0 && t.length - dec - 1 <= 2 ? t.slice(0, dec).replace(/[.,]/g, "") + "." + t.slice(dec + 1) : t.replace(/[.,]/g, "");
  const n = Number(t);
  return Number.isFinite(n) && n > 0 && n <= 10_000_000 ? Math.round(n * 100) : null;
}

/** A price as written ("$12.90 to $16.90", "€ 4,50", "1.200 JPY") → its currency and up to two amounts in that currency's cents. */
export function readPrice(v: string): { currency: string; amounts: number[] } | null {
  const currency = currencyOf(v);
  if (!currency) return null;
  const nums = v.slice(0, 80).match(/\d{1,3}(?:[.  ]\d{3})+(?:,\d{1,2})?|\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:[.,]\d{1,2})?/g) ?? [];
  const amounts = nums.slice(0, 2).map(cents).filter((x): x is number => x !== null);
  return amounts.length ? { currency, amounts } : null;
}

/** An amount in a currency's cents → euro cents, or null when there's no rate for it. */
export function toEuroCents(amount: number, currency: string, rates: Rates | null): number | null {
  if (currency === "EUR") return amount;
  const r = rates?.perEuro[currency];
  return r && r > 0 ? Math.round(amount / r) : null;
}

/** The ECB's daily XML → rates per euro; null when it isn't that file. */
export function parseRates(xml: string): Rates | null {
  const date = xml.match(/time=['"](\d{4}-\d{2}-\d{2})['"]/)?.[1];
  const perEuro: Record<string, number> = {};
  for (const m of xml.slice(0, 20_000).matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"](\d{1,7}(?:\.\d{1,6})?)['"]/g)) {
    const n = Number(m[2]); if (n > 0) perEuro[m[1]!] = n;
  }
  return date && Object.keys(perEuro).length ? { date, perEuro } : null;
}

/**
 * When the ECB can't be reached (1.18.4): fixed, rounded rates per euro for the currencies collectors' listings use
 * most, so a $19.95 or R$75 listing still gives a ballpark. The report says the rates are approximate.
 */
export const APPROXIMATE_RATES: Rates = { date: "approximate", perEuro: { USD: 1.1, GBP: 0.85, BRL: 6, CHF: 0.95, JPY: 160, CAD: 1.5, AUD: 1.65, MXN: 20, PLN: 4.3, SEK: 11.5, DKK: 7.45, NOK: 11.7, CZK: 25 } };
let cache: { at: number; rates: Rates } | null = null;
/** Today's rates (cached 12 h; the last good ones are kept when a fetch fails); null when none could be fetched. */
export async function euroRates(fetcher: AiFetch, now = Date.now()): Promise<Rates | null> {
  if (cache && now - cache.at < 12 * 3600_000) return cache.rates;
  try {
    const res = await fetcher(ECB_RATES, { redirect: "error", signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return cache?.rates ?? APPROXIMATE_RATES;
    const rates = parseRates((await res.text()).slice(0, 50_000));
    if (rates) cache = { at: now, rates };
    return cache?.rates ?? APPROXIMATE_RATES;
  } catch {
    // degraded, not failed: the last good rates, else approximate ones (the report says so)
    return cache?.rates ?? APPROXIMATE_RATES;
  }
}
export const resetRates = () => { cache = null; };
