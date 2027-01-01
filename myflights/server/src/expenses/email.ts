/**
 * The cost in a booking e-mail: a "total" label with an amount and a currency after it (English, Portuguese, Dutch,
 * German, French, Spanish). Fixed rules only: the local AI is never asked for an amount, so it can't make one up.
 * Threat note: docs/security/threat-model.md, "Expenses (2.1.0)".
 */
import PostalMime from "postal-mime";
import type { DB } from "../db.js";
import { logError, logSecurityEvent } from "../security/log.js";
import { emailText, PARSE_LIMITS, sentDate } from "../flights/inbound.js";
import { hasSource, readRaw } from "../flights/sources.js";
import type { Kind } from "../trips/bookings.js";
import { categoryOf, currencyDigits, expenseCount, insertExpense, MAX_AMOUNT, MAX_EXPENSES, validCurrency } from "./store.js";

export interface Cost { amount: number; currency: string; confirm: boolean }

const SYMBOLS: Record<string, string> = { "€": "EUR", "£": "GBP", "US$": "USD", "R$": "BRL", "CA$": "CAD", "A$": "AUD", "$": "USD", "ZŁ": "PLN" };
const CUR = "(?:US\\$|CA\\$|R\\$|A\\$|[€£$]|zł|(?<![A-Za-z])[A-Z]{3}(?![A-Za-z]))";
// 1,234.50 · 1.234,50 · 1 234,50 · 1'234.50 · 312.4 · 312
const NUM = "(?:\\d{1,3}(?:[.,'’ \\u00a0\\u202f]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)(?![\\d%])";
const AMOUNT = new RegExp(`(${CUR})[\\s):]{0,4}(${NUM})|(?<![\\d.,])(${NUM})[ \\u00a0\\u202f]?(${CUR})`, "g");

/** Labels that say it is the whole price. */
const STRONG = /\b(?:grand total|total (?:price|amount|cost|paid|charged|fare|due|to pay)|(?:amount|total) (?:paid|charged)|total (?:a pagar|pago|da reserva|geral)|(?:pre[çc]o|valor|montante|custo|importe|precio|prix|montant) total|valor pago|totaal(?:bedrag|prijs)|totale prijs|gesamt(?:preis|betrag|summe))(?![\p{L}])/giu;
/** Just "total", but not a subtotal or a total of taxes, discounts, miles… on the same line (a "Taxes" line under
 *  a "Total" row, as in KILROY's table, is a new line, not the total's subject). */
const PLAIN = /(?<![\p{L}]|sub[\s-])(?:total|totaal|gesamt)(?![\p{L}])(?![^\S\n]*(?:(?:of|de|do|das|dos|van)\s+)?(?:tax|vat|iva|btw|impost|taxa|discount|descont|korting|saving|poupan|mile|milha|point|ponto|night|noite|guest|passenger|passageir|time|duration|dura))/giu;

/** A written number in the currency's smallest unit, or null. The last . or , with 1-2 digits after it is the decimal mark. */
export function parseAmount(raw: string, currency: string): number | null {
  const digits = currencyDigits(currency);
  const m = /^(.*?)(?:[.,](\d{1,2}))?$/.exec(raw.trim());
  const whole = (m?.[1] ?? "").replace(/[.,'’\s]/g, "");
  if (!/^\d{1,12}$/.test(whole)) return null;
  const n = Math.round(Number(`${whole}.${m?.[2] ?? "0"}`) * 10 ** digits);
  return Number.isSafeInteger(n) && n > 0 && n <= MAX_AMOUNT ? n : null;
}

/** What the e-mail says the booking cost, or null. `confirm` when it names different totals or just "$". */
export function findCost(text: string): Cost | null {
  for (const label of [STRONG, PLAIN]) {
    const found = new Map<string, Cost>();
    for (const l of text.matchAll(label)) {
      const after = text.slice(l.index + l[0].length, l.index + l[0].length + 80);
      for (const m of after.matchAll(AMOUNT)) {
        const sign = (m[1] ?? m[4]!).toUpperCase(), currency = SYMBOLS[sign] ?? sign;
        if (!validCurrency(currency)) continue;
        const amount = parseAmount(m[2] ?? m[3]!, currency);
        if (amount !== null) found.set(`${currency}${amount}`, { amount, currency, confirm: sign === "$" });
        break;
      }
    }
    if (!found.size) continue;
    const all = [...found.values()];
    // different totals (per person, per night, in the hotel's currency…): the largest in the first one's currency
    const best = all.filter((c) => c.currency === all[0]!.currency).reduce((a, b) => (b.amount > a.amount ? b : a));
    return { ...best, confirm: best.confirm || all.length > 1 };
  }
  return null;
}

/**
 * Adds the e-mail's cost to the trip of the flights and bookings it is the source of: one expense for the whole
 * reservation, linked to the first of them. Call after they are placed in trips. Each e-mail is read for a cost once
 * (email_imports.cost_checked), so one the person deleted doesn't come back.
 */
export function addEmailCost(db: DB, userId: string, importId: string, text: string, date: string): Cost | null {
  db.prepare("UPDATE email_imports SET cost_checked = 1 WHERE id = ? AND user_id = ?").run(importId, userId);
  const flights = db.prepare("SELECT id, trip_id, number FROM flights WHERE owner_id = ? AND email_import_id = ? AND trip_id IS NOT NULL ORDER BY COALESCE(sched_dep, 0), rowid").all(userId, importId) as { id: string; trip_id: string; number: string }[];
  const bookings = db.prepare("SELECT id, trip_id, title, kind FROM bookings WHERE owner_id = ? AND email_import_id = ? AND trip_id IS NOT NULL ORDER BY start_at, rowid").all(userId, importId) as { id: string; trip_id: string; title: string; kind: Kind }[];
  const first = flights[0] ?? bookings[0];
  const cost = first ? findCost(text) : null;
  if (!first || !cost || expenseCount(db, userId) >= MAX_EXPENSES) return null;
  // already entered by hand, or read from another e-mail about the same booking
  if (db.prepare("SELECT 1 FROM expenses WHERE owner_id = ? AND trip_id = ? AND amount = ? AND currency = ?").get(userId, first.trip_id, cost.amount, cost.currency)) return null;
  const kinds = new Set([...flights.map(() => categoryOf("flight")), ...bookings.map((b) => categoryOf(b.kind))]);
  const confirm = cost.confirm || kinds.size > 1;
  const category = kinds.size === 1 ? [...kinds][0]! : "other";
  const description = [...flights.map((f) => f.number), ...bookings.map((b) => b.title)].join(", ").slice(0, 120);
  const id = insertExpense(db, {
    owner_id: userId, trip_id: first.trip_id, flight_id: flights[0]?.id ?? null, booking_id: flights.length ? null : bookings[0]!.id,
    category, description, amount: cost.amount, currency: cost.currency, spent_on: date, note: "", source: "email", needs_confirm: confirm ? 1 : 0, email_import_id: importId,
  });
  logSecurityEvent(db, "expense_added", { ip: "system", requestId: "email", userId }, { expenseId: id, category, source: "email" });
  return { ...cost, confirm };
}

/** E-mails kept before 2.1.0, once each: the costs in them. Marked first, so a damaged one is never tried again. */
export async function readOldCosts(db: DB, dataDir: string): Promise<number> {
  const old = db.prepare("SELECT id, user_id, received_at FROM email_imports WHERE cost_checked = 0 AND status <> 'reading' ORDER BY received_at").all() as { id: string; user_id: string; received_at: number }[];
  let added = 0;
  for (const i of old) {
    db.prepare("UPDATE email_imports SET cost_checked = 1 WHERE id = ?").run(i.id);
    if (!hasSource(dataDir, i.id)) continue;
    try {
      const mail = await PostalMime.parse(readRaw(dataDir, i.id), PARSE_LIMITS);
      const text = await emailText(mail);
      if (addEmailCost(db, i.user_id, i.id, text, costDate(text, mail.date, i.received_at))) added++;
    } catch (e) { logError("email_cost_failed", e, { importId: i.id }); }
  }
  return added;
}

/** The day it was booked: when the e-mail was first sent, else when it arrived. */
export function costDate(text: string, header: string | undefined, receivedAt: number): string {
  const sent = sentDate(text, header)?.getTime();
  return new Date(sent !== undefined && sent <= receivedAt && sent > Date.UTC(1990, 0, 1) ? sent : receivedAt).toISOString().slice(0, 10);
}
