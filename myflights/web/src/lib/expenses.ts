/** Expenses on the client: types, categories, money in the app's language, and API calls. */
import { BedDouble, CarFront, Plane, Receipt, ShoppingBag, Ticket, TrainFront, UtensilsCrossed, type LucideIcon } from "lucide-react";
import { api } from "./api";
import { locale } from "./i18n";
import type { Kind } from "./trips";

export type Category = "flight" | "hotel" | "car" | "transport" | "food" | "activity" | "shopping" | "other";
export interface Expense {
  id: string; tripId: string; flightId: string | null; bookingId: string | null; category: Category; description: string;
  /** in the currency's smallest unit (cents) */
  amount: number; currency: string; date: string; note: string; source: "manual" | "email"; needsConfirm: boolean; sourceEmail: string | null;
}
export interface Money { currency: string; amount: number }
export type On = { type: "trip" | "flight" | "booking"; id: string };

export const CATEGORY: Record<Category, { icon: LucideIcon; label: string }> = {
  flight: { icon: Plane, label: "Flights" }, hotel: { icon: BedDouble, label: "Accommodation" }, car: { icon: CarFront, label: "Car and fuel" },
  transport: { icon: TrainFront, label: "Transport" }, food: { icon: UtensilsCrossed, label: "Food and drink" }, activity: { icon: Ticket, label: "Activities" },
  shopping: { icon: ShoppingBag, label: "Shopping" }, other: { icon: Receipt, label: "Other costs" },
};
export const CATEGORIES = Object.keys(CATEGORY) as Category[];
/** The category an expense for a booking of this kind starts with. */
export const categoryOf = (k: Kind | "flight"): Category => (k === "train" || k === "bus" || k === "ferry" ? "transport" : k === "restaurant" ? "food" : k);

/** The usual ones first, then every other currency the browser knows. */
export const currencies = (): string[] => {
  const usual = ["EUR", "GBP", "USD", "CHF", "DKK", "SEK", "NOK", "PLN", "CZK", "BRL"];
  try { return [...new Set([...usual, ...Intl.supportedValuesOf("currency")])]; } catch { return usual; }
};
export const digitsOf = (currency: string) => { try { return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2; } catch { return 2; } };

/** "€42.50" / "42,50 €". */
export function money(m: Money): string {
  const value = m.amount / 10 ** digitsOf(m.currency);
  try { return new Intl.NumberFormat(locale(), { style: "currency", currency: m.currency }).format(value); } catch { return `${value} ${m.currency}`; }
}
/** Totals in several currencies: "€354.90 + £20.00". */
export const moneyList = (list: Money[]) => list.map(money).join(" + ");
export function totals(list: Expense[]): Money[] {
  const sum = new Map<string, number>();
  for (const e of list) sum.set(e.currency, (sum.get(e.currency) ?? 0) + e.amount);
  return [...sum].map(([currency, amount]) => ({ currency, amount })).sort((a, b) => b.amount - a.amount);
}

/** What someone typed ("42,50", "1.234,50", "1,234.50", "1234") in the smallest unit, or null. A single mark with
 *  exactly three digits after it separates thousands. */
export function parseAmount(text: string, currency: string): number | null {
  const s = text.replace(/[\s'’]/g, ""), digits = digitsOf(currency);
  if (!/^\d[\d.,]*$/.test(s)) return null;
  const at = Math.max(s.lastIndexOf("."), s.lastIndexOf(","));
  const after = at < 0 ? 0 : s.length - at - 1;
  const decimal = at >= 0 && after !== 3;
  if (decimal && after > digits) return null;
  const n = Math.round(Number(`${(decimal ? s.slice(0, at) : s).replace(/[.,]/g, "")}.${decimal ? s.slice(at + 1) || "0" : "0"}`) * 10 ** digits);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}
/** An amount as the form shows it: "42,50" in Portuguese, "42.50" in English. */
export const amountText = (m: Money) => new Intl.NumberFormat(locale(), { minimumFractionDigits: digitsOf(m.currency), maximumFractionDigits: digitsOf(m.currency), useGrouping: false }).format(m.amount / 10 ** digitsOf(m.currency));

export const itemExpenses = (type: "flights" | "bookings", id: string) => api<{ expenses: Expense[]; currency: string }>("GET", `/api/${type}/${encodeURIComponent(id)}/expenses`);
