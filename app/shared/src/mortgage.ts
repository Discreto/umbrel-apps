/**
 * Mortgage maths in integer cents: monthly schedules for annuity, linear and interest-only
 * loan parts, with extra repayments, rate changes, tax relief and month notes.
 *
 * Each month's interest is rounded to the cent (as banks charge it): balance × rate / 12.
 * extraMode decides what an extra repayment does:
 *   "term"    – keep paying the same, so the loan ends earlier (linear: same fixed repayment)
 *   "payment" – keep the end date, so the monthly payment goes down
 */
import { divRound, type Cents } from "./money";
import type { MortgageEvent, MortgagePart } from "./types";

export interface ScheduleRow {
  month: string; date: string; rateBp: number; debtStartCents: Cents; interestCents: Cents; principalCents: Cents;
  extraCents: Cents; paymentCents: Cents; reliefCents: Cents; netCents: Cents; balanceCents: Cents; repaidCents: Cents; note: string;
}

const addMonths = (ym: string, k: number) => {
  const t = +ym.slice(0, 4) * 12 + (+ym.slice(5, 7) - 1) + k;
  return `${String(Math.floor(t / 12)).padStart(4, "0")}-${String((t % 12) + 1).padStart(2, "0")}`;
};

/** Interest for one month in cents: balance × (bp / 10000) / 12, rounded. */
export const monthlyInterest = (balanceCents: Cents, rateBp: number) => divRound(balanceCents * rateBp, 120000);

/** Fixed monthly payment of an annuity in cents (the formula needs a power, the result is rounded). */
export function annuityPayment(balanceCents: Cents, rateBp: number, months: number): Cents {
  if (months <= 0) return balanceCents;
  if (rateBp === 0) return divRound(balanceCents, months);
  const r = rateBp / 120000;
  return Math.round((balanceCents * r) / (1 - Math.pow(1 + r, -months)));
}

export function schedule(p: MortgagePart, events: Pick<MortgageEvent, "date" | "type" | "valueCents" | "rateBp" | "note">[], includeExtras = true): ScheduleRow[] {
  const start = p.startDate.slice(0, 7), day = Math.min(+(p.startDate.slice(8, 10) || 1), 28), term = p.termMonths;
  const rates: Record<string, number> = {}, extras: Record<string, number> = {}, notes: Record<string, string[]> = {};
  for (const e of [...events].sort((a, b) => (a.date < b.date ? -1 : 1))) {
    const k = e.date.slice(0, 7);
    if (e.type === "rate") rates[k] = e.rateBp;
    else if (e.type === "extra" && includeExtras) extras[k] = (extras[k] || 0) + e.valueCents;
    if (e.note) (notes[k] ||= []).push(e.note);
  }
  const fixedPrincipal = divRound(p.principalCents, term);
  let balance = p.principalCents, rate = p.rateBp, payment: number | null = null, repaid = 0;
  const rows: ScheduleRow[] = [];
  for (let i = 0; i < term; i++) {
    const ym = addMonths(start, i);
    if (ym in rates) { rate = rates[ym]; if (p.extraMode === "payment" || p.type === "annuity") payment = null; }
    const remaining = term - i, debtStart = balance;
    const interest = i === 0 && p.firstInterestCents !== null ? p.firstInterestCents : monthlyInterest(balance, rate);
    let principal: number;
    if (p.type === "annuity") {
      if (payment === null) payment = annuityPayment(balance, rate, remaining);
      principal = Math.min(payment - monthlyInterest(balance, rate), balance);
    } else if (p.type === "linear") {
      principal = p.extraMode === "term" ? Math.min(fixedPrincipal, balance) : divRound(balance, remaining);
      if (remaining === 1) principal = balance;
    } else {
      principal = remaining === 1 ? balance : 0;
    }
    balance -= principal;
    const extra = Math.min(extras[ym] || 0, balance);
    if (extra) { balance -= extra; if (p.extraMode === "payment") payment = null; }
    repaid += principal + extra;
    const gross = interest + principal, relief = divRound(interest * p.taxReliefBp, 10000);
    rows.push({ month: ym, date: `${ym}-${String(day).padStart(2, "0")}`, rateBp: rate, debtStartCents: debtStart, interestCents: interest,
      principalCents: principal, extraCents: extra, paymentCents: gross, reliefCents: relief, netCents: gross - relief,
      balanceCents: balance, repaidCents: repaid, note: (notes[ym] || []).join(" · ") });
    if (balance <= 0) break;
  }
  return rows;
}

export interface MortgageMonth extends ScheduleRow { done: boolean; baseBalanceCents: Cents; bankPaidCents: Cents | null; differenceCents: Cents | null }
export interface MortgagePartSummary extends MortgagePart {
  balanceCents: Cents; repaidCents: Cents; monthlyPaymentCents: Cents; monthlyNetCents: Cents; currentRateBp: number;
  interestPaidCents: Cents; interestRemainingCents: Cents; interestTotalCents: Cents; interestTotalNetCents: Cents;
  interestWithoutExtrasCents: Cents; interestWithoutExtrasNetCents: Cents; extrasTotalCents: Cents;
  endMonth: string | null; endWithoutExtras: string | null; monthsLeft: number; events: MortgageEvent[];
}
export interface MortgageOverview {
  today: string;
  parts: MortgagePartSummary[];
  totals: Record<string, number | string | null>;
  years: { year: string; interestCents: Cents; principalCents: Cents; extraCents: Cents; paymentCents: Cents; reliefCents: Cents; netCents: Cents; balanceCents: Cents; baseBalanceCents: Cents }[];
  months: MortgageMonth[];
}

/** bankPaid: { "YYYY-MM": cents paid to the mortgage according to your bank transactions } */
export function mortgageOverview(parts: MortgagePart[], events: MortgageEvent[], todayIso: string, propertyValueCents: Cents | null, bankPaid: Record<string, Cents> = {}): MortgageOverview {
  const now = todayIso.slice(0, 7);
  const sum = (rows: ScheduleRow[], f: (r: ScheduleRow) => number) => rows.reduce((a, r) => a + f(r), 0);
  const summaries: MortgagePartSummary[] = [];
  const scheds: [MortgagePart, Map<string, ScheduleRow>, string, Map<string, Cents>][] = [];
  for (const p of parts) {
    const evs = events.filter((e) => e.partId === p.id);
    const rows = schedule(p, evs), base = schedule(p, evs, false);
    const done = rows.filter((r) => r.date < todayIso), todo = rows.filter((r) => r.date >= todayIso);
    const balance = done.length ? done[done.length - 1].balanceCents : p.principalCents;
    summaries.push({
      ...p, balanceCents: balance, repaidCents: p.principalCents - balance,
      monthlyPaymentCents: todo[0]?.paymentCents ?? 0, monthlyNetCents: todo[0]?.netCents ?? 0, currentRateBp: todo[0]?.rateBp ?? p.rateBp,
      interestPaidCents: sum(done, (r) => r.interestCents), interestRemainingCents: sum(todo, (r) => r.interestCents),
      interestTotalCents: sum(rows, (r) => r.interestCents), interestTotalNetCents: sum(rows, (r) => r.interestCents - r.reliefCents),
      interestWithoutExtrasCents: sum(base, (r) => r.interestCents), interestWithoutExtrasNetCents: sum(base, (r) => r.interestCents - r.reliefCents),
      extrasTotalCents: sum(rows, (r) => r.extraCents), endMonth: rows.at(-1)?.month ?? null, endWithoutExtras: base.at(-1)?.month ?? null,
      monthsLeft: todo.length, events: [...evs].sort((a, b) => (a.date < b.date ? -1 : 1)),
    });
    scheds.push([p, new Map(rows.map((r) => [r.month, r])), rows[0]?.month ?? now, new Map(base.map((r) => [r.month, r.balanceCents]))]);
  }
  const allMonths = [...new Set(scheds.flatMap(([, bm, , base]) => [...bm.keys(), ...base.keys()]))].sort();
  const months: MortgageMonth[] = allMonths.map((ym) => {
    const m: MortgageMonth = { month: ym, date: "", rateBp: 0, debtStartCents: 0, interestCents: 0, principalCents: 0, extraCents: 0, paymentCents: 0,
      reliefCents: 0, netCents: 0, balanceCents: 0, repaidCents: 0, note: "", done: false, baseBalanceCents: 0, bankPaidCents: null, differenceCents: null };
    const notes: string[] = [];
    for (const [p, bm, first, base] of scheds) {
      m.baseBalanceCents += base.get(ym) ?? (ym < first ? p.principalCents : 0);
      const r = bm.get(ym);
      if (r) {
        for (const k of ["debtStartCents", "interestCents", "principalCents", "extraCents", "paymentCents", "reliefCents", "netCents", "balanceCents", "repaidCents"] as const) m[k] += r[k];
        m.rateBp = Math.max(m.rateBp, r.rateBp);
        if (r.date > m.date) m.date = r.date;
        if (r.note) notes.push(r.note);
      } else if (ym < first) { m.balanceCents += p.principalCents; m.debtStartCents += p.principalCents; }
      else m.repaidCents += p.principalCents;
    }
    m.note = notes.join(" · ");
    m.done = !!m.date && m.date < todayIso;
    if (ym in bankPaid) {
      m.bankPaidCents = bankPaid[ym];
      m.differenceCents = m.bankPaidCents - (m.paymentCents + (m.bankPaidCents >= m.paymentCents + m.extraCents / 2 ? m.extraCents : 0));
    }
    return m;
  });
  const yearMap = new Map<string, MortgageOverview["years"][number]>();
  for (const r of months) {
    const y = r.month.slice(0, 4);
    const acc = yearMap.get(y) || { year: y, interestCents: 0, principalCents: 0, extraCents: 0, paymentCents: 0, reliefCents: 0, netCents: 0, balanceCents: 0, baseBalanceCents: 0 };
    acc.interestCents += r.interestCents; acc.principalCents += r.principalCents; acc.extraCents += r.extraCents;
    acc.paymentCents += r.paymentCents; acc.reliefCents += r.reliefCents; acc.netCents += r.netCents;
    acc.balanceCents = r.balanceCents; acc.baseBalanceCents = r.baseBalanceCents;
    yearMap.set(y, acc);
  }
  const S = (k: keyof MortgagePartSummary) => summaries.reduce((a, p) => a + (p[k] as number), 0);
  const original = parts.reduce((a, p) => a + p.principalCents, 0), balance = S("balanceCents");
  const end = summaries.map((p) => p.endMonth).filter(Boolean).sort().pop() || null;
  const endBase = summaries.map((p) => p.endWithoutExtras).filter(Boolean).sort().pop() || null;
  const mi = (ym: string) => +ym.slice(0, 4) * 12 + +ym.slice(5, 7);
  return {
    today: now, parts: summaries, months, years: [...yearMap.values()],
    totals: {
      originalCents: original, balanceCents: balance, repaidCents: original - balance,
      monthlyPaymentCents: S("monthlyPaymentCents"), monthlyNetCents: S("monthlyNetCents"),
      interestPaidCents: S("interestPaidCents"), interestRemainingCents: S("interestRemainingCents"),
      interestTotalCents: S("interestTotalCents"), interestTotalNetCents: S("interestTotalNetCents"),
      interestSavedCents: S("interestWithoutExtrasCents") - S("interestTotalCents"),
      interestSavedNetCents: S("interestWithoutExtrasNetCents") - S("interestTotalNetCents"),
      extrasTotalCents: S("extrasTotalCents"), grossTotalCents: months.reduce((a, r) => a + r.paymentCents, 0),
      netTotalCents: months.reduce((a, r) => a + r.netCents, 0),
      endMonth: end, endWithoutExtras: endBase, monthsSaved: end && endBase ? mi(endBase) - mi(end) : 0,
      propertyValueCents: propertyValueCents, ltvPercent: propertyValueCents ? (balance / propertyValueCents) * 100 : null,
      equityCents: propertyValueCents ? propertyValueCents - balance : null,
      bankPaidTotalCents: months.reduce((a, r) => a + (r.bankPaidCents ?? 0), 0),
    },
  };
}
