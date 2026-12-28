/** Net worth at the end of each month, worked out from bank balances, balances you entered, the home and the mortgage. Cents throughout. */
import { inFileOrder } from "./analytics";
import type { Cents } from "./money";
import { schedule } from "./mortgage";
import type { AccountInfo, ImportRecord, MortgageEvent, MortgagePart, Transaction, Valuation } from "./types";

export interface NetWorthMonth { month: string; netWorthCents: Cents; cashCents: Cents; investmentsCents: Cents; homeCents: Cents; mortgageCents: Cents }
export interface NetWorthHistory {
  /** oldest first; the last one is now */ months: NetWorthMonth[];
  /** accounts (and "home") whose first known value also stands in for the months before it */ assumed: { account: string | null; name: string; since: string }[];
}
interface Input { txs: Transaction[]; imports: ImportRecord[]; accounts: AccountInfo[]; valuations: Valuation[]; parts: MortgagePart[]; events: MortgageEvent[]; propertyValueCents: Cents; mortgageBalanceCents: Cents; todayIso: string }

const MAX_MONTHS = 240;
const nextMonth = (ym: string) => (ym.slice(5) === "12" ? `${+ym.slice(0, 4) + 1}-01` : `${ym.slice(0, 5)}${String(+ym.slice(5) + 1).padStart(2, "0")}`);
const endOf = (ym: string) => `${ym}-31`; // only compared as text, so the 31st works for every month

/** The balance on any day: the last one known before it (or the first one known), plus or minus the payments in between. */
function balanceOn(acc: AccountInfo, txs: Transaction[], valuations: Valuation[]): { at: (day: string) => Cents; first: string } | null {
  const known = new Map<string, Cents>();
  for (const t of txs) if (t.balanceCents !== null) known.set(t.date, t.balanceCents); // the last one of a day
  for (const v of valuations) known.set(v.date, v.valueCents);
  const manual = acc.manualBalanceCents, since = acc.manualDate ?? "";
  if (manual !== null && since) known.set(since, manual);
  if (!known.size) return null;
  const days = [...known.keys()].sort(), sums: [string, Cents][] = [];
  let total = 0;
  for (const t of txs) { total += t.amountCents; if (sums.length && sums[sums.length - 1][0] === t.date) sums[sums.length - 1][1] = total; else sums.push([t.date, total]); }
  const paidUntil = (day: string) => sums.findLast(([d]) => d <= day)?.[1] ?? 0;
  return {
    first: days[0],
    // a balance you entered stays as it is until you change it, like everywhere else in the app
    at: (day) => {
      if (manual !== null && day >= since) return manual;
      const from = days.findLast((d) => d <= day) ?? days[0];
      return known.get(from)! + paidUntil(day) - paidUntil(from);
    },
  };
}

export function netWorthHistory({ txs, imports, accounts, valuations, parts, events, propertyValueCents, mortgageBalanceCents, todayIso }: Input): NetWorthHistory {
  const now = todayIso.slice(0, 7), sorted = inFileOrder(txs, imports);
  const shown = accounts.filter((a) => !a.hidden).flatMap((a) => {
    const mine = sorted.filter((t) => t.account === a.account), b = balanceOn(a, mine, valuations.filter((v) => v.subject === "account" && v.account === a.account));
    return b ? [{ a, hasTx: mine.length > 0, ...b }] : [];
  });
  const homes = propertyValueCents ? valuations.filter((v) => v.subject === "home").sort((a, b) => (a.date < b.date ? -1 : 1)) : [];
  // the home counts from the mortgage's start (or a value you entered before that), not before you had it
  const bought = parts.length ? [...parts.map((p) => p.startDate), ...homes.map((h) => h.date)].sort()[0] : "";
  const homeAt = (day: string) => (!propertyValueCents || (bought && day < bought) ? 0 : homes.findLast((h) => h.date <= day)?.valueCents ?? homes[0]?.valueCents ?? propertyValueCents);
  const loans = parts.map((p) => ({ p, rows: schedule(p, events.filter((e) => e.partId === p.id)) }));
  const debtAt = (day: string) => loans.reduce((a, { p, rows }) => a + (day < p.startDate ? 0 : rows.findLast((r) => r.date <= day)?.balanceCents ?? p.principalCents), 0);

  let start = [...(sorted.length ? [sorted[0].date] : []), ...shown.map((s) => s.first), ...homes.map((h) => h.date)].sort()[0]?.slice(0, 7) ?? now;
  const months: string[] = [];
  for (let m = start > now ? now : start; m <= now; m = nextMonth(m)) months.push(m);
  if (months.length > MAX_MONTHS) months.splice(0, months.length - MAX_MONTHS);
  start = months[0];
  const point = (month: string): NetWorthMonth => {
    const day = endOf(month), sum = (invest: boolean) => shown.reduce((a, s) => ((s.a.kind === "investment") === invest ? a + (month === now ? s.a.balanceCents ?? 0 : s.at(day)) : a), 0);
    const cashCents = sum(false), investmentsCents = sum(true);
    const homeCents = month === now ? propertyValueCents : homeAt(day), mortgageCents = month === now ? mortgageBalanceCents : debtAt(day);
    return { month, cashCents, investmentsCents, homeCents, mortgageCents, netWorthCents: cashCents + investmentsCents + homeCents - mortgageCents };
  };
  const homeSince = homes[0]?.date ?? todayIso;
  return {
    months: months.map(point),
    assumed: [...shown.filter((s) => !s.hasTx && s.first.slice(0, 7) > start).map((s) => ({ account: s.a.account, name: s.a.name || s.a.account, since: s.first })),
      ...(propertyValueCents && homeSince.slice(0, 7) > (bought.slice(0, 7) > start ? bought.slice(0, 7) : start) ? [{ account: null, name: "", since: homeSince }] : [])],
  };
}
