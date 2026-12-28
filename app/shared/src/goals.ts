/** Savings goals: what is saved of a target, and what it takes to get there in time. Cents throughout. */
import type { Cents } from "./money";
import type { AccountInfo, Goal, Transaction } from "./types";

export interface GoalView extends Goal {
  /** in the linked account, or typed by you; null: the account has no balance yet */ currentCents: Cents | null;
  /** the date of that balance, for a linked account */ balanceDate: string | null;
  accountName: string;
  leftCents: Cents; done: boolean;
  /** the target date has passed without reaching it */ late: boolean;
  /** needed per month to be there in time; null without a date, or when it's done or late */ perMonthCents: Cents | null;
  /** what the account grew per month lately, from its bank files; null: not known */ paceCents: Cents | null;
  /** when it gets there at that pace: YYYY-MM */ expectedMonth: string | null;
}

const monthNo = (iso: string) => +iso.slice(0, 4) * 12 + +iso.slice(5, 7) - 1;
const monthText = (n: number) => `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;

/** Monthly change of an account over its last three full months with bank data; null with less than three. */
export function accountPace(txs: Pick<Transaction, "account" | "date" | "amountCents">[], account: string, todayIso: string): Cents | null {
  const mine = txs.filter((t) => t.account === account);
  if (!mine.length) return null;
  const first = Math.min(...mine.map((t) => monthNo(t.date))), last = Math.max(...mine.map((t) => monthNo(t.date)));
  // the month of the last payment may be unfinished: count up to the month before it, and never the current one
  const end = Math.min(last, monthNo(todayIso)) - 1, start = end - 2;
  if (first > start || monthNo(todayIso) - end > 4) return null; // too short, or too old to say anything about now
  return Math.round(mine.reduce((a, t) => (monthNo(t.date) >= start && monthNo(t.date) <= end ? a + t.amountCents : a), 0) / 3);
}

export function goalViews(goals: Goal[], accounts: AccountInfo[], txs: Transaction[], todayIso: string): GoalView[] {
  const byAccount = new Map(accounts.map((a) => [a.account, a]));
  return goals.map((g): GoalView => {
    const acc = g.account ? byAccount.get(g.account) : undefined;
    const currentCents = g.account ? acc?.balanceCents ?? null : g.savedCents;
    const leftCents = Math.max(0, g.targetCents - Math.max(0, currentCents ?? 0));
    const done = leftCents === 0, late = !done && g.targetDate !== "" && g.targetDate < todayIso;
    const months = g.targetDate ? Math.max(1, monthNo(g.targetDate) - monthNo(todayIso)) : 0;
    const paceCents = acc?.balanceSource === "bank file" ? accountPace(txs, acc.account, todayIso) : null;
    return {
      ...g, currentCents, balanceDate: acc?.balanceDate ?? null, accountName: acc?.name || g.account, leftCents, done, late,
      perMonthCents: g.targetDate && !done && !late ? Math.ceil(leftCents / months) : null, paceCents,
      expectedMonth: !done && currentCents !== null && paceCents !== null && paceCents > 0 && leftCents / paceCents <= 600 ? monthText(monthNo(todayIso) + Math.ceil(leftCents / paceCents)) : null,
    };
  }).sort((a, b) => Number(a.done) - Number(b.done) || (a.targetDate || "9999").localeCompare(b.targetDate || "9999") || a.name.localeCompare(b.name));
}
