/**
 * Mortgage maths in integer cents: monthly schedules for annuity, linear and interest-only
 * loan parts, with extra repayments, rate changes, tax relief and month notes.
 *
 * Each month's interest is rounded to the cent (as banks charge it): balance × rate / 12.
 * extraMode decides what an extra repayment does:
 *   "term"    – keep paying the same, so the loan ends earlier (linear: same fixed repayment)
 *   "payment" – keep the end date, so the monthly payment goes down
 * A rate event (a new fixed period or a renegotiated rate) applies from the month of its date on;
 * the months before keep the old rate. An annuity payment is worked out again over the months left.
 */
import { divRound, type Cents } from "./money";
import type { ExtraMode, MortgageEvent, MortgagePart } from "./types";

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

type EventLike = Pick<MortgageEvent, "date" | "type" | "valueCents" | "rateBp" | "note">;

export function schedule(p: MortgagePart, events: EventLike[], includeExtras = true): ScheduleRow[] {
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
    // the first payment as the bank charged it (often a partial month): its interest, and the rate that works out to
    const firstOwn = i === 0 && p.firstInterestCents !== null;
    const interest = firstOwn ? p.firstInterestCents! : monthlyInterest(balance, rate);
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
    rows.push({ month: ym, date: `${ym}-${String(day).padStart(2, "0")}`, rateBp: firstOwn && p.principalCents > 0 ? Math.round((p.firstInterestCents! * 12 * 10000) / p.principalCents) : rate, debtStartCents: debtStart, interestCents: interest,
      principalCents: principal, extraCents: extra, paymentCents: gross, reliefCents: relief, netCents: gross - relief,
      balanceCents: balance, repaidCents: repaid, note: (notes[ym] || []).join(" · ") });
    if (balance <= 0) break;
  }
  return rows;
}

export interface MortgageMonth extends ScheduleRow { done: boolean; baseBalanceCents: Cents; bankPaidCents: Cents | null; differenceCents: Cents | null }
export interface MortgageEventSummary extends MortgageEvent {
  /** type rate: interest this rate change saves (negative: costs) compared with keeping the rate before it */
  savedCents: Cents | null;
}
export interface MortgagePartSummary extends MortgagePart {
  /** fixedUntil of the latest rate change that has started, else the loan part's own */
  currentFixedUntil: string | null;
  balanceCents: Cents; repaidCents: Cents; monthlyPaymentCents: Cents; monthlyNetCents: Cents; currentRateBp: number;
  interestPaidCents: Cents; interestRemainingCents: Cents; interestTotalCents: Cents; interestTotalNetCents: Cents;
  interestWithoutExtrasCents: Cents; interestWithoutExtrasNetCents: Cents; extrasTotalCents: Cents;
  endMonth: string | null; endWithoutExtras: string | null; monthsLeft: number; events: MortgageEventSummary[];
  /** what's left of this part at the end of each calendar year (for a chart per loan part) */
  balanceByYear: Record<string, Cents>;
}
/** Extra repayments per calendar year against the penalty-free limit (limitCents 0 = no limit). */
export interface ExtraYear { year: string; extraCents: Cents; limitCents: Cents; leftCents: Cents | null; overCents: Cents }
export interface MortgageOverview {
  today: string;
  parts: MortgagePartSummary[];
  totals: Record<string, number | string | null>;
  years: { year: string; interestCents: Cents; principalCents: Cents; extraCents: Cents; paymentCents: Cents; reliefCents: Cents; netCents: Cents; balanceCents: Cents; baseBalanceCents: Cents }[];
  months: MortgageMonth[];
  extraYears: ExtraYear[];
}

const interestOf = (rows: ScheduleRow[]) => rows.reduce((a, r) => a + r.interestCents, 0);
const extraTotal = (a: number, e: { type: string; valueCents: number }) => a + (e.type === "extra" ? e.valueCents : 0);

/** Penalty-free extra repayments per calendar year: limitBp of everything borrowed (1000 = 10%). */
export const yearlyExtraLimit = (parts: Pick<MortgagePart, "principalCents">[], limitBp: number): Cents =>
  limitBp > 0 ? divRound(parts.reduce((a, p) => a + p.principalCents, 0) * limitBp, 10000) : 0;

function extraYearsOf(months: { month: string; extraCents: Cents }[], limitCents: Cents, alsoYear: string): ExtraYear[] {
  const by = new Map<string, number>([[alsoYear, 0]]);
  for (const m of months) if (m.extraCents) by.set(m.month.slice(0, 4), (by.get(m.month.slice(0, 4)) || 0) + m.extraCents);
  return [...by.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([year, extraCents]) => ({
    year, extraCents, limitCents, leftCents: limitCents ? Math.max(0, limitCents - extraCents) : null, overCents: limitCents ? Math.max(0, extraCents - limitCents) : 0 }));
}

/** bankPaid: { "YYYY-MM": cents paid to the mortgage according to your bank transactions }
 *  extraLimitBp: penalty-free extra repayments per calendar year, share of everything borrowed (0 = no limit) */
export function mortgageOverview(parts: MortgagePart[], events: MortgageEvent[], todayIso: string, propertyValueCents: Cents | null, bankPaid: Record<string, Cents> = {}, extraLimitBp = 0): MortgageOverview {
  const now = todayIso.slice(0, 7);
  const sum = (rows: ScheduleRow[], f: (r: ScheduleRow) => number) => rows.reduce((a, r) => a + f(r), 0);
  const summaries: MortgagePartSummary[] = [];
  const scheds: [MortgagePart, Map<string, ScheduleRow>, string, Map<string, Cents>][] = [];
  for (const p of parts) {
    const evs = events.filter((e) => e.partId === p.id);
    const rows = schedule(p, evs), base = schedule(p, evs, false);
    const done = rows.filter((r) => r.date < todayIso), todo = rows.filter((r) => r.date >= todayIso);
    const balance = done.length ? done[done.length - 1].balanceCents : p.principalCents;
    const interest = interestOf(rows);
    const sorted = [...evs].sort((a, b) => (a.date < b.date ? -1 : 1));
    const started = sorted.filter((e) => e.type === "rate" && e.fixedUntil && e.date.slice(0, 7) <= now).pop();
    summaries.push({
      ...p, currentFixedUntil: started?.fixedUntil ?? p.fixedUntil, balanceCents: balance, repaidCents: p.principalCents - balance,
      monthlyPaymentCents: todo[0]?.paymentCents ?? 0, monthlyNetCents: todo[0]?.netCents ?? 0, currentRateBp: todo[0]?.rateBp ?? p.rateBp,
      interestPaidCents: sum(done, (r) => r.interestCents), interestRemainingCents: sum(todo, (r) => r.interestCents),
      interestTotalCents: sum(rows, (r) => r.interestCents), interestTotalNetCents: sum(rows, (r) => r.interestCents - r.reliefCents),
      interestWithoutExtrasCents: sum(base, (r) => r.interestCents), interestWithoutExtrasNetCents: sum(base, (r) => r.interestCents - r.reliefCents),
      extrasTotalCents: sum(rows, (r) => r.extraCents), endMonth: rows.at(-1)?.month ?? null, endWithoutExtras: base.at(-1)?.month ?? null,
      monthsLeft: todo.length,
      balanceByYear: Object.fromEntries(rows.map((r) => [r.month.slice(0, 4), r.balanceCents])),
      events: sorted.map((e) => ({ ...e, savedCents: e.type === "rate" ? interestOf(schedule(p, evs.filter((x) => x !== e))) - interest : null })),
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
  const extraLimitCents = yearlyExtraLimit(parts, extraLimitBp);
  return {
    today: now, parts: summaries, months, years: [...yearMap.values()], extraYears: extraYearsOf(months, extraLimitCents, now.slice(0, 4)),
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
      extraLimitBp, extraLimitCents, plannedExtrasCents: events.filter((e) => e.date.slice(0, 7) >= now).reduce(extraTotal, 0),
    },
  };
}

// ------------------------------------------------------------------ what-if simulations

/** A what-if on top of what is entered: one-off and yearly extra repayments, and optionally a new rate. */
export interface MortgageScenario {
  oneOffs: { date: string; amountCents: Cents }[];
  /** the same extra repayment every year, in `month` (1–12), from `fromYear` up to `toYear` (null: until the loan is repaid) */
  yearly: { amountCents: Cents; month: number; fromYear: number; toYear: number | null } | null;
  /** the same extra repayment every month, from `from` ("YYYY-MM") until the loan is repaid */
  monthly?: { amountCents: Cents; from: string } | null;
  /** keep the future extra repayments already entered on the loan parts (false: leave them out) */
  keepPlanned: boolean;
  /** what if the rate of every loan part changes on `date` (a renegotiation) */
  rate: { date: string; rateBp: number } | null;
  /** null: each loan part's own setting */
  extraMode: ExtraMode | null;
  /** loan part that gets the extra repayments; "auto": the highest rate first, the rest to the next part */
  target: number | "auto";
  /** lower an extra repayment that would go over the yearly penalty-free limit */
  respectLimit: boolean;
}
export interface SimulationOutcome {
  endMonth: string | null;
  monthsLeft: number;
  /** from this month on: interest, interest after tax relief, everything paid (monthly payments + extra repayments) */
  interestCents: Cents; interestNetCents: Cents; paidCents: Cents; extrasCents: Cents;
  monthlyNowCents: Cents;
  years: { year: string; balanceCents: Cents; paymentCents: Cents }[];
  extraYears: ExtraYear[];
}
export interface SimulationResult {
  plan: SimulationOutcome;
  scenario: SimulationOutcome;
  /** each extra repayment of the scenario: what was asked, what was paid and why less */
  extras: { date: string; requestedCents: Cents; appliedCents: Cents; reason: "" | "limit" | "repaid"; parts: { partId: number; cents: Cents }[] }[];
  monthsSooner: number;
  interestSavedCents: Cents;
  interestSavedNetCents: Cents;
}

const monthIndex = (ym: string) => +ym.slice(0, 4) * 12 + +ym.slice(5, 7);

function outcome(parts: MortgagePart[], byPart: Map<number, EventLike[]>, now: string, limitCents: Cents): SimulationOutcome {
  const rows = parts.flatMap((p) => schedule(p, byPart.get(p.id) || []));
  const todo = rows.filter((r) => r.month >= now);
  const months = new Map<string, { balanceCents: Cents; paymentCents: Cents; extraCents: Cents }>();
  for (const r of rows) {
    const m = months.get(r.month) || { balanceCents: 0, paymentCents: 0, extraCents: 0 };
    m.balanceCents += r.balanceCents; m.paymentCents += r.paymentCents; m.extraCents += r.extraCents;
    months.set(r.month, m);
  }
  // a part that is repaid has no rows any more; one that has not started yet still owes its principal
  const keys = [...months.keys()].sort();
  for (const p of parts) {
    const first = schedule(p, [])[0]?.month;
    if (first) for (const k of keys) if (k < first) months.get(k)!.balanceCents += p.principalCents;
  }
  const years = new Map<string, { year: string; balanceCents: Cents; paymentCents: Cents; n: number }>();
  for (const k of keys) {
    const m = months.get(k)!, y = years.get(k.slice(0, 4)) || { year: k.slice(0, 4), balanceCents: 0, paymentCents: 0, n: 0 };
    y.balanceCents = m.balanceCents; y.paymentCents += m.paymentCents; y.n++;
    years.set(y.year, y);
  }
  const end = keys.at(-1) ?? null;
  return {
    endMonth: end, monthsLeft: end && end >= now ? monthIndex(end) - monthIndex(now) + 1 : 0,
    interestCents: todo.reduce((a, r) => a + r.interestCents, 0), interestNetCents: todo.reduce((a, r) => a + r.interestCents - r.reliefCents, 0),
    paidCents: todo.reduce((a, r) => a + r.paymentCents + r.extraCents, 0), extrasCents: todo.reduce((a, r) => a + r.extraCents, 0),
    monthlyNowCents: months.get(now)?.paymentCents ?? todo.filter((r) => r.month === todo[0]?.month).reduce((a, r) => a + r.paymentCents, 0),
    years: [...years.values()].map(({ year, balanceCents, paymentCents, n }) => ({ year, balanceCents, paymentCents: divRound(paymentCents, n) })),
    extraYears: extraYearsOf(keys.map((k) => ({ month: k, extraCents: months.get(k)!.extraCents })), limitCents, now.slice(0, 4)),
  };
}

/** The plan (everything entered) next to the scenario, from today's month on. Extra repayments in the past always count. */
export function simulateMortgage(parts: MortgagePart[], events: MortgageEvent[], todayIso: string, sc: MortgageScenario, extraLimitBp = 0): SimulationResult {
  const now = todayIso.slice(0, 7), limitCents = yearlyExtraLimit(parts, extraLimitBp);
  const planEvents = new Map(parts.map((p) => [p.id, events.filter((e) => e.partId === p.id) as EventLike[]]));
  const plan = outcome(parts, planEvents, now, limitCents);

  const simParts = parts.map((p) => (sc.extraMode ? { ...p, extraMode: sc.extraMode } : p));
  const simEvents = new Map(simParts.map((p) => [p.id, (planEvents.get(p.id) || []).filter((e) => e.type !== "extra" || sc.keepPlanned || e.date.slice(0, 7) < now)]));
  if (sc.rate && sc.rate.date.slice(0, 7) >= now)
    for (const p of simParts) simEvents.get(p.id)!.push({ date: sc.rate.date, type: "rate", valueCents: 0, rateBp: sc.rate.rateBp, note: "" });

  // the scenario's extra repayments, in date order, from this month on
  const wanted: { date: string; amountCents: Cents }[] = sc.oneOffs.filter((o) => o.amountCents > 0 && o.date.slice(0, 7) >= now);
  if (sc.yearly && sc.yearly.amountCents > 0) {
    const last = Math.min(sc.yearly.toYear ?? 9999, +(plan.endMonth ?? now).slice(0, 4));
    for (let y = sc.yearly.fromYear; y <= last; y++) {
      const date = `${y}-${String(sc.yearly.month).padStart(2, "0")}-01`;
      if (date.slice(0, 7) >= now) wanted.push({ date, amountCents: sc.yearly.amountCents });
    }
  }
  if (sc.monthly && sc.monthly.amountCents > 0 && /^\d{4}-\d{2}$/.test(sc.monthly.from)) {
    const endYm = plan.endMonth ?? now;
    for (let ym = sc.monthly.from < now ? now : sc.monthly.from, n = 0; ym <= endYm && n < 720; ym = addMonths(ym, 1), n++) wanted.push({ date: `${ym}-01`, amountCents: sc.monthly.amountCents });
  }
  wanted.sort((a, b) => (a.date < b.date ? -1 : 1));

  const usedInYear = new Map<string, number>();
  for (const list of simEvents.values()) for (const e of list) if (e.type === "extra") usedInYear.set(e.date.slice(0, 4), (usedInYear.get(e.date.slice(0, 4)) || 0) + e.valueCents);
  const rateAt = (p: MortgagePart, ym: string) => schedule(p, simEvents.get(p.id)!).find((r) => r.month === ym)?.rateBp ?? -1;
  const extras: SimulationResult["extras"] = [];
  for (const w of wanted) {
    const y = w.date.slice(0, 4), ym = w.date.slice(0, 7);
    let amount = w.amountCents, reason: SimulationResult["extras"][number]["reason"] = "";
    if (sc.respectLimit && limitCents) {
      const room = Math.max(0, limitCents - (usedInYear.get(y) || 0));
      if (room < amount) { amount = room; reason = "limit"; }
    }
    const order = sc.target === "auto" ? [...simParts].sort((a, b) => rateAt(b, ym) - rateAt(a, ym)) : simParts.filter((p) => p.id === sc.target);
    const got: { partId: number; cents: Cents }[] = [];
    let left = amount;
    for (const p of order) {
      if (left <= 0) break;
      const row = schedule(p, simEvents.get(p.id)!).find((r) => r.month === ym);
      const cents = Math.min(left, row?.balanceCents ?? 0);
      if (cents <= 0) continue;
      simEvents.get(p.id)!.push({ date: w.date, type: "extra", valueCents: cents, rateBp: 0, note: "" });
      got.push({ partId: p.id, cents }); left -= cents;
    }
    const applied = amount - left;
    if (applied < amount) reason = "repaid";
    if (applied === 0 && reason === "repaid") continue; // the loan is already repaid: nothing to pay, nothing to show
    usedInYear.set(y, (usedInYear.get(y) || 0) + applied);
    extras.push({ date: w.date, requestedCents: w.amountCents, appliedCents: applied, reason, parts: got });
  }
  const scenario = outcome(simParts, simEvents, now, limitCents);
  return {
    plan, scenario, extras,
    monthsSooner: plan.endMonth && scenario.endMonth ? monthIndex(plan.endMonth) - monthIndex(scenario.endMonth) : 0,
    interestSavedCents: plan.interestCents - scenario.interestCents,
    interestSavedNetCents: plan.interestNetCents - scenario.interestNetCents,
  };
}
