/**
 * Expenses: what a trip cost. Each belongs to one trip of its owner and may be for one flight or booking in it.
 * Amounts are whole numbers of the currency's smallest unit (cents; yen have none) and are never converted: totals
 * are per currency. Threat note: docs/security/threat-model.md, "Expenses (2.1.0)".
 */
import { z } from "zod";
import type { DB } from "../db.js";
import { newId } from "../security/crypto.js";
import { plain, type Kind } from "../trips/bookings.js";

export const CATEGORIES = ["flight", "hotel", "car", "transport", "food", "activity", "shopping", "other"] as const;
export type Category = (typeof CATEGORIES)[number];
export const MAX_EXPENSES = 5000;
export const MAX_AMOUNT = 1_000_000_000;

export interface ExpenseRow {
  id: string; owner_id: string; trip_id: string; flight_id: string | null; booking_id: string | null; category: Category;
  description: string; amount: number; currency: string; spent_on: string; note: string; source: string; needs_confirm: number;
  email_import_id: string | null; created_at: number; updated_at: number;
}

const CURRENCIES = new Set(Intl.supportedValuesOf("currency"));
export const validCurrency = (c: string) => CURRENCIES.has(c);
/** Decimals of a currency: 2 for EUR, 0 for JPY. */
export const currencyDigits = (c: string) => new Intl.NumberFormat("en", { style: "currency", currency: c }).resolvedOptions().maximumFractionDigits ?? 2;
export const formatMoney = (amount: number, currency: string, lang: "en" | "pt") =>
  new Intl.NumberFormat(lang === "pt" ? "pt-PT" : "en-GB", { style: "currency", currency }).format(amount / 10 ** currencyDigits(currency));

export const realDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the date as YYYY-MM-DD.")
  .refine((d) => Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d && d >= "1990-01-01" && d <= "2100-12-31", "That date doesn't exist.");

export const expenseSchema = z.object({
  /** what it is for: the trip as a whole, or one flight or booking (its trip is then the expense's) */
  on: z.object({ type: z.enum(["trip", "flight", "booking"]), id: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/) }).strict(),
  category: z.enum(CATEGORIES),
  description: plain(120).default(""),
  amount: z.number().int().min(1, "Enter an amount above zero.").max(MAX_AMOUNT, "That amount is too large."),
  currency: z.string().refine(validCurrency, "Pick a currency from the list."),
  date: realDate,
  note: plain(1000).default(""),
}).strict();

export const expenseView = (e: ExpenseRow) => ({
  id: e.id, tripId: e.trip_id, flightId: e.flight_id, bookingId: e.booking_id, category: e.category, description: e.description,
  amount: e.amount, currency: e.currency, date: e.spent_on, note: e.note, source: e.source, needsConfirm: !!e.needs_confirm, sourceEmail: e.email_import_id,
});

export const tripExpenses = (db: DB, ownerId: string, tripId: string) =>
  db.prepare("SELECT * FROM expenses WHERE owner_id = ? AND trip_id = ? ORDER BY spent_on, created_at, rowid").all(ownerId, tripId) as unknown as ExpenseRow[];

/** The total in each currency, largest first. */
export function totals(list: Pick<ExpenseRow, "amount" | "currency">[]): { currency: string; amount: number }[] {
  const sum = new Map<string, number>();
  for (const e of list) sum.set(e.currency, (sum.get(e.currency) ?? 0) + e.amount);
  return [...sum].map(([currency, amount]) => ({ currency, amount })).sort((a, b) => b.amount - a.amount || a.currency.localeCompare(b.currency));
}

/** The currency a new expense starts with: the one this person used last, else euros. */
export const lastCurrency = (db: DB, ownerId: string) =>
  (db.prepare("SELECT currency FROM expenses WHERE owner_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").get(ownerId) as { currency: string } | undefined)?.currency ?? "EUR";

export const expenseCount = (db: DB, ownerId: string) => (db.prepare("SELECT COUNT(*) AS n FROM expenses WHERE owner_id = ?").get(ownerId) as { n: number }).n;

export function categoryOf(kind: Kind | "flight"): Category {
  if (kind === "train" || kind === "bus" || kind === "ferry") return "transport";
  return kind === "restaurant" ? "food" : kind;
}

export function insertExpense(db: DB, e: Omit<ExpenseRow, "id" | "created_at" | "updated_at">, now = Date.now()): string {
  const id = newId();
  db.prepare(`INSERT INTO expenses (id, owner_id, trip_id, flight_id, booking_id, category, description, amount, currency, spent_on, note, source, needs_confirm, email_import_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, e.owner_id, e.trip_id, e.flight_id, e.booking_id, e.category, e.description, e.amount, e.currency, e.spent_on, e.note, e.source, e.needs_confirm, e.email_import_id, now, now);
  return id;
}
