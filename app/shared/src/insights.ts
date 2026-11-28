/**
 * Figures for the tax return that can be worked out from the uploaded bank files.
 * Everything in integer cents. These are aids: the official annual statements (jaaropgaaf,
 * lender's jaaroverzicht, bank's 1 January statement) remain the source for the return.
 */
import type { Account, Category, Transaction } from "./types";
import type { Cents } from "./money";
import { merchantKey } from "./categorize";

export interface BalanceOnDate {
  account: string; name: string; kind: Account["kind"];
  /** Balance at the start of the day (e.g. 1 January), or null when the files don't show it. */
  cents: Cents | null;
  /** How it was found: the last balance before the date, or worked back from the first transaction after it. */
  how: "before" | "worked back" | "missing";
  /** Date of the balance used. */
  from: string | null;
  /** True when the balance used is more than 31 days away from the date (files may have a gap). */
  check: boolean;
}

const dayDiff = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86_400_000);

/** Balances at the start of `date` for every account with a balance column in its files. */
export function balancesOn(date: string, txs: Transaction[], accounts: Account[]): BalanceOnDate[] {
  const byAccount = new Map<string, Transaction[]>();
  for (const t of txs) if (t.balanceCents !== null) byAccount.set(t.account, [...(byAccount.get(t.account) || []), t]);
  const meta = new Map(accounts.map((a) => [a.account, a]));
  const names = [...new Set([...txs.map((t) => t.account), ...accounts.map((a) => a.account)])].filter(Boolean);
  return names.map((acc): BalanceOnDate => {
    const m = meta.get(acc);
    const base = { account: acc, name: m?.name || acc, kind: m?.kind || (acc.toLowerCase().includes("spaar") ? "savings" : "bank") } as const;
    const list = (byAccount.get(acc) || []).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.pos - b.pos));
    if (!list.length) return { ...base, cents: null, how: "missing", from: null, check: false };
    const before = list.filter((t) => t.date < date);
    if (before.length) {
      const last = before[before.length - 1];
      return { ...base, cents: last.balanceCents, how: "before", from: last.date, check: dayDiff(last.date, date) > 31 && !list.some((t) => t.date >= date && dayDiff(date, t.date) <= 31) };
    }
    const first = list[0];
    // the balance before the first transaction = its balance minus its amount (same-day transactions are in file order)
    const sameDay = list.filter((t) => t.date === first.date);
    const opening = (sameDay[0].balanceCents as number) - sameDay[0].amountCents;
    return { ...base, cents: opening, how: "worked back", from: first.date, check: dayDiff(date, first.date) > 7 };
  });
}

export interface IncomeSource { payer: string; totalCents: Cents; count: number; months: number; regular: boolean; lastDate: string }

/** Money received in a year, per payer: credits in income categories or not categorized yet (credits in expense
 *  categories are refunds). Regular = paid in 6 or more months (likely an employer or a benefit). */
export function incomeByPayer(year: number, txs: Transaction[], categories: Category[]): IncomeSource[] {
  const income = new Set(categories.filter((c) => c.kind === "income").map((c) => c.id));
  const groups = new Map<string, { payer: string; total: number; count: number; months: Set<string>; last: string }>();
  for (const t of txs) {
    if (!t.date.startsWith(`${year}-`) || t.amountCents <= 0 || t.transferId || (t.categoryId !== null && !income.has(t.categoryId))) continue;
    const payer = merchantKey(t.counterparty || t.description || "") || t.counterparty || "Unknown";
    const key = payer.toLowerCase();
    const g = groups.get(key) || { payer, total: 0, count: 0, months: new Set<string>(), last: t.date };
    g.total += t.amountCents; g.count++; g.months.add(t.date.slice(0, 7)); if (t.date > g.last) g.last = t.date;
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => ({ payer: g.payer, totalCents: g.total, count: g.count, months: g.months.size, regular: g.months.size >= 6, lastDate: g.last }))
    .sort((a, b) => b.totalCents - a.totalCents);
}

/** Net money paid to (negative) and received from (positive) the Belastingdienst in a year, from the transactions' names. */
export function taxOfficeFlows(year: number, txs: Transaction[]) {
  let paid = 0, received = 0;
  for (const t of txs) {
    if (!t.date.startsWith(`${year}-`) || t.transferId) continue;
    if (!/belastingdienst/i.test(`${t.counterparty} ${t.description}`)) continue;
    if (t.amountCents < 0) paid -= t.amountCents; else received += t.amountCents;
  }
  return { paidCents: paid, receivedCents: received };
}

/** Mortgage interest for a year from the schedule, and how many of that year's payments the bank files confirm. */
export function mortgageInterestForYear(year: number, months: { month: string; interestCents: number; paymentCents: number; bankPaidCents: number | null }[]) {
  const rows = months.filter((m) => m.month.startsWith(`${year}-`));
  return {
    interestCents: rows.reduce((a, r) => a + r.interestCents, 0),
    scheduleMonths: rows.length,
    bankMonths: rows.filter((r) => r.bankPaidCents !== null && r.bankPaidCents > 0).length,
    bankPaidCents: rows.reduce((a, r) => a + (r.bankPaidCents ?? 0), 0),
    schedulePaymentsCents: rows.reduce((a, r) => a + r.paymentCents, 0),
  };
}
