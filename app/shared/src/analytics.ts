/** Read-side calculations: effective country/trip, period summaries, holidays, accounts, net worth. Cents throughout. */
import { COUNTRIES, countryName } from "./countries";
import { domainFor, merchantKey } from "./categorize";
import type { Cents } from "./money";
import type { Account, AccountInfo, Category, ImportRecord, Transaction, TransactionView, Trip, TripExtra } from "./types";

const dayNumber = (iso: string) => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000);
export const daysBetween = (a: string, b: string) => dayNumber(b) - dayNumber(a);

/**
 * Add category info, merchant, logo website and the effective country/trip:
 * country set by hand or detected → country of a trip linked by hand → country of the trip
 * whose dates include the transaction → home. A transaction removed from its holiday by hand (tripExcluded)
 * doesn't count towards the holiday of its dates.
 */
export function buildViews(txs: Transaction[], categories: Category[], trips: Trip[], home: string, merchantDomains: Record<string, string>): TransactionView[] {
  const cats = new Map(categories.map((c) => [c.id, c]));
  const tripById = new Map(trips.map((t) => [t.id, t]));
  const byStart = [...trips].sort((a, b) => (a.startDate < b.startDate ? 1 : -1));
  return txs.map((t) => {
    const c = t.categoryId !== null ? cats.get(t.categoryId) : undefined;
    const inRange = byStart.filter((tr) => t.date >= tr.startDate && t.date <= tr.endDate);
    const linked = t.tripId ? tripById.get(t.tripId) : undefined;
    const merchant = merchantKey(t.counterparty, t.description);
    return {
      ...t,
      category: c?.name ?? null, categoryColor: c?.color ?? null, categoryKind: c?.kind ?? null, categoryFixed: c?.fixed ?? false,
      categoryIcon: c?.icon ?? null, categoryParent: c?.parentId ?? null,
      effTripId: t.tripId ?? (t.tripExcluded ? null : inRange[0]?.id ?? null),
      effCountry: t.country || linked?.country || inRange.find((tr) => tr.country)?.country || home,
      merchant, logoDomain: domainFor(merchant, `${t.counterparty} ${t.description}`, merchantDomains),
    };
  }).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id));
}

/** Real spending: money out that isn't a transfer between your own accounts. */
export const isSpend = (t: TransactionView) => t.amountCents < 0 && t.categoryKind !== "transfer" && !t.transferId;
export const isIncome = (t: TransactionView) => t.amountCents > 0 && t.categoryKind !== "transfer" && !t.transferId;

export interface CategoryTotal { id: number | null; name: string; color: string; icon: string; amountCents: Cents; children: CategoryTotal[] }
export interface Summary {
  start: string; end: string; incomeCents: Cents; spendCents: Cents; netCents: Cents; count: number; uncategorized: number; transfersCents: Cents;
  byCategory: CategoryTotal[];
  byCountry: { code: string; name: string; amountCents: Cents }[];
  months: string[]; monthIncomeCents: Cents[];
  monthSeries: { name: string; color: string; values: Cents[] }[];
  subSeries: Record<string, { name: string; color: string; icon: string; values: Cents[] }[]>;
}

export function defaultRange(txs: { date: string }[], todayIso: string): { start: string; end: string } {
  const last = txs.reduce((m, t) => (t.date > m ? t.date : m), "") || todayIso;
  const tot = +last.slice(0, 4) * 12 + +last.slice(5, 7) - 1 - 11;
  return { start: `${Math.floor(tot / 12)}-${String((tot % 12) + 1).padStart(2, "0")}-01`, end: last };
}

/** Totals per top-level category (with sub-categories inside), per country and per month. */
export function buildSummary(views: TransactionView[], categories: Category[], start: string, end: string): Summary {
  const items = views.filter((t) => t.date >= start && t.date <= end);
  const byId = new Map(categories.map((c) => [c.id, c]));
  const unc = { id: null as number | null, name: "Uncategorized", color: "#4B5563", icon: "circle-help", parentId: null as number | null };
  const tops = new Map<string, CategoryTotal>(), children = new Map<string, Map<string, CategoryTotal>>();
  const byCountry = new Map<string, Cents>(), monthTop = new Map<string, Map<string, Cents>>(), monthChild = new Map<string, Map<string, Map<string, Cents>>>(), monthIncome = new Map<string, Cents>();
  let income = 0, spend = 0, transfers = 0;
  const hasKids = (id: number | null) => id !== null && categories.some((c) => c.parentId === id);
  const add = <K>(m: Map<K, number>, k: K, v: number) => m.set(k, (m.get(k) || 0) + v);
  for (const t of items) {
    const mon = t.date.slice(0, 7);
    if (isSpend(t)) {
      const amount = -t.amountCents;
      spend += amount;
      const cat = (t.categoryId !== null && byId.get(t.categoryId)) || unc;
      const top = (cat.parentId !== null && byId.get(cat.parentId)) || cat;
      const tt = tops.get(top.name) || { id: top.id, name: top.name, color: top.color, icon: top.icon, amountCents: 0, children: [] };
      tt.amountCents += amount; tops.set(top.name, tt);
      add(monthTop.get(mon) || monthTop.set(mon, new Map()).get(mon)!, top.name, amount);
      if (cat !== top || hasKids(top.id)) {
        const childName = cat !== top ? cat.name : `${top.name} (other)`;
        const kids = children.get(top.name) || children.set(top.name, new Map()).get(top.name)!;
        const k = kids.get(childName) || { id: cat.id, name: childName, color: cat.color, icon: cat.icon, amountCents: 0, children: [] };
        k.amountCents += amount; kids.set(childName, k);
        const mc = monthChild.get(top.name) || monthChild.set(top.name, new Map()).get(top.name)!;
        add(mc.get(mon) || mc.set(mon, new Map()).get(mon)!, childName, amount);
      }
      add(byCountry, t.effCountry, amount);
    } else if (isIncome(t)) {
      income += t.amountCents;
      add(monthIncome, mon, t.amountCents);
    } else if (t.amountCents > 0) {
      transfers += t.amountCents;
    }
  }
  const months = [...new Set([...monthTop.keys(), ...monthIncome.keys()])].sort();
  const byCategory = [...tops.values()].sort((a, b) => b.amountCents - a.amountCents);
  for (const top of byCategory) top.children = [...(children.get(top.name)?.values() || [])].sort((a, b) => b.amountCents - a.amountCents);
  const subSeries: Summary["subSeries"] = {};
  for (const top of byCategory) if (top.children.length)
    subSeries[top.name] = top.children.map((ch) => ({ name: ch.name, color: ch.color, icon: ch.icon, values: months.map((m) => monthChild.get(top.name)?.get(m)?.get(ch.name) || 0) }));
  return {
    start, end, incomeCents: income, spendCents: spend, netCents: income - spend, count: items.length,
    uncategorized: items.filter((t) => t.categoryId === null).length, transfersCents: transfers, byCategory,
    byCountry: [...byCountry.entries()].map(([code, amountCents]) => ({ code, name: countryName(code), amountCents })).sort((a, b) => b.amountCents - a.amountCents),
    months, monthIncomeCents: months.map((m) => monthIncome.get(m) || 0),
    monthSeries: byCategory.map((c) => ({ name: c.name, color: c.color, values: months.map((m) => monthTop.get(m)?.get(c.name) || 0) })),
    subSeries,
  };
}

// ---------------------------------------------------------------- holidays

export interface TripTotal extends Trip { countryName: string; totalCents: Cents; days: number; perDayCents: Cents; count: number; extrasCents: Cents; countries: string[]; byCategory: { name: string; amountCents: Cents }[] }

/** Holiday cost: spending in the trip's dates (minus fixed costs like the mortgage), plus anything linked to it by hand. */
export const tripSpending = (trip: Trip, views: TransactionView[]) =>
  views.filter((t) => (t.effTripId === trip.id || t.tripId === trip.id) && isSpend(t) && (t.tripId === trip.id || !t.categoryFixed));
/** Spending in the holiday's dates that was removed from it by hand (shown so it can be put back). */
export const tripRemoved = (trip: Trip, views: TransactionView[]) =>
  views.filter((t) => t.tripExcluded && !t.tripId && t.date >= trip.startDate && t.date <= trip.endDate && isSpend(t) && !t.categoryFixed);

/** extras: spending added by hand (cash…); categories: to name an extra's category; home: left out of the countries. */
export function tripTotals(trip: Trip, views: TransactionView[], extras: TripExtra[] = [], categories: Category[] = [], home = ""): TripTotal {
  const spent = tripSpending(trip, views);
  const mine = extras.filter((e) => e.tripId === trip.id);
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  const byCat = new Map<string, Cents>();
  for (const t of spent) byCat.set(t.category || "Uncategorized", (byCat.get(t.category || "Uncategorized") || 0) - t.amountCents);
  for (const e of mine) { const n = (e.categoryId !== null && catName.get(e.categoryId)) || "Uncategorized"; byCat.set(n, (byCat.get(n) || 0) + e.amountCents); }
  const extrasCents = mine.reduce((a, e) => a + e.amountCents, 0);
  const days = daysBetween(trip.startDate, trip.endDate) + 1, total = -spent.reduce((a, t) => a + t.amountCents, 0) + extrasCents;
  // every country money was spent in during the holiday, the most first; the holiday's own country leads
  const byCountry = new Map<string, Cents>();
  for (const t of spent) if (t.effCountry && t.effCountry !== home) byCountry.set(t.effCountry, (byCountry.get(t.effCountry) || 0) - t.amountCents);
  const countries = [...byCountry.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  if (trip.country) { const i = countries.indexOf(trip.country); if (i > 0) countries.splice(i, 1); if (i !== 0) countries.unshift(trip.country); }
  return { ...trip, countryName: countryName(trip.country), totalCents: total, days, perDayCents: days > 0 ? Math.round(total / days) : total, count: spent.length + mine.length, extrasCents, countries,
    byCategory: [...byCat.entries()].map(([name, amountCents]) => ({ name, amountCents })).sort((a, b) => b.amountCents - a.amountCents) };
}

/** Group foreign transactions that are close together into suggested holidays. */
/** A suggestion's key, to dismiss it: "PT:2025-07-15:2025-07-19". */
export const suggestionKey = (s: { country: string; startDate: string; endDate: string }) => `${s.country}:${s.startDate}:${s.endDate}`;

/** ignored: countries left out (e.g. online shops abroad); dismissed: suggestion keys you removed. */
export function tripSuggestions(txs: Transaction[], trips: Trip[], home: string, ignored: string[] = [], dismissed: string[] = []) {
  const skip = new Set(ignored), gone = new Set(dismissed);
  const foreign = txs.filter((t) => t.country && t.country !== home && !skip.has(t.country)).sort((a, b) => (a.date < b.date ? -1 : 1));
  type G = { start: string; end: string; countries: Record<string, number>; count: number; spentCents: number };
  const groups: G[] = [];
  for (const t of foreign) {
    const g = groups[groups.length - 1], spent = t.amountCents < 0 ? -t.amountCents : 0;
    if (g && daysBetween(g.end, t.date) <= 4) { g.end = t.date; g.countries[t.country!] = (g.countries[t.country!] || 0) + 1; g.count++; g.spentCents += spent; }
    else groups.push({ start: t.date, end: t.date, countries: { [t.country!]: 1 }, count: 1, spentCents: spent });
  }
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return groups.filter((g) => g.count >= 2 && !trips.some((tr) => !(g.end < tr.startDate || g.start > tr.endDate))).map((g) => {
    const code = Object.entries(g.countries).sort((a, b) => b[1] - a[1])[0][0];
    return { name: `${COUNTRIES[code]?.name || code} ${MONTHS[+g.start.slice(5, 7) - 1]} ${g.start.slice(0, 4)}`, country: code, startDate: g.start, endDate: g.end,
      count: g.count, spentCents: g.spentCents, countries: Object.entries(g.countries).map(([c, n]) => ({ code: c, count: n })) };
  }).map((x) => ({ ...x, key: suggestionKey(x) })).filter((x) => !gone.has(x.key)).reverse();
}

// ---------------------------------------------------------------- accounts & net worth

/** Oldest first; within a day in the order of the bank files, so the last balance of a day is the closing one. */
export function inFileOrder(txs: Transaction[], imports: ImportRecord[]): Transaction[] {
  const order = new Map(imports.map((x, i) => [x.id, i]));
  return [...txs].sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : (order.get(a.importId ?? -1) ?? 0) - (order.get(b.importId ?? -1) ?? 0) || a.pos - b.pos));
}

/** Every account with its latest known balance: from the bank file, or the one you typed (which wins). */
export function accountsInfo(txs: Transaction[], accounts: Account[], imports: ImportRecord[]): AccountInfo[] {
  const sorted = inFileOrder(txs, imports);
  const stats = new Map<string, { count: number; first: string; last: string; transfers: number }>(), latest = new Map<string, [Cents, string]>();
  for (const t of sorted) {
    const s = stats.get(t.account) || { count: 0, first: t.date, last: t.date, transfers: 0 };
    s.count++; s.last = t.date; if (t.transferId) s.transfers++;
    stats.set(t.account, s);
    if (t.balanceCents !== null) latest.set(t.account, [t.balanceCents, t.date]);
  }
  const meta = new Map(accounts.map((a) => [a.account, a]));
  const keys = [...new Set([...stats.keys(), ...meta.keys()])].sort((a, b) => (stats.get(b)?.count || 0) - (stats.get(a)?.count || 0));
  return keys.map((acc) => {
    const st = stats.get(acc), m = meta.get(acc);
    let bal: Cents | null = null, date: string | null = null, source: AccountInfo["balanceSource"] = null;
    if (latest.has(acc)) { [bal, date] = latest.get(acc)!; source = "bank file"; }
    if (m && m.manualBalanceCents !== null) { bal = m.manualBalanceCents; date = m.manualDate; source = "entered by you"; }
    return {
      account: acc, name: m?.name || "", kind: m?.kind || (acc.toLowerCase().includes("spaar") ? "savings" : "bank"), hidden: m?.hidden || false,
      manualBalanceCents: m?.manualBalanceCents ?? null, manualDate: m?.manualDate ?? null,
      count: st?.count || 0, first: st?.first || null, last: st?.last || null, transfers: st?.transfers || 0,
      balanceCents: bal, balanceDate: date, balanceSource: source, hasTransactions: !!st,
    };
  });
}

export function netWorth(accounts: AccountInfo[], propertyValueCents: Cents, mortgageBalanceCents: Cents) {
  const shown = accounts.filter((a) => !a.hidden);
  const cash = shown.reduce((a, x) => a + (x.balanceCents ?? 0), 0);
  return { accounts: shown, cashCents: cash, propertyValueCents, mortgageBalanceCents, netWorthCents: cash + propertyValueCents - mortgageBalanceCents,
    missing: shown.filter((a) => a.balanceCents === null).map((a) => a.name || a.account) };
}

// ---------------------------------------------------------------- one month at a glance

export interface MonthReport {
  month: string; previous: string; months: string[];
  spendCents: Cents; incomeCents: Cents; netCents: Cents; prevSpendCents: Cents; prevIncomeCents: Cents;
  /** biggest categories this month, with the same category the month before */
  categories: { id: number | null; name: string; color: string; icon: string; amountCents: Cents; prevCents: Cents }[];
  /** biggest single payments this month (transfers between your accounts left out) */
  payments: { id: number; date: string; name: string; amountCents: Cents; categoryId: number | null; logoDomain: string | null }[];
  transfersCents: Cents; count: number; uncategorized: number;
}

export interface CategoryBudget {
  id: number; name: string; color: string; icon: string;
  budgetCents: Cents | null; spentCents: Cents;
  /** average per month over the (up to three) months before with bank data; null: none */ usualCents: Cents | null;
}
export interface MonthBudgets {
  /** every main expense category: the ones with a budget first, the most used up on top */ items: CategoryBudget[];
  /** together, for the categories with a budget */ budgetCents: Cents; spentCents: Cents;
  /** spent on everything without a budget, uncategorised payments included */ otherCents: Cents;
}

const lastDay = (ym: string) => `${ym}-${String(new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate()).padStart(2, "0")}`;
const prevMonth = (ym: string) => { const t = +ym.slice(0, 4) * 12 + +ym.slice(5, 7) - 2; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`; };

/** How much went out in a month, compared with the month before, and where it went. */
export function monthReport(views: TransactionView[], categories: Category[], month: string): MonthReport {
  const previous = prevMonth(month);
  const now = buildSummary(views, categories, `${month}-01`, lastDay(month));
  const before = buildSummary(views, categories, `${previous}-01`, lastDay(previous));
  const prevBy = new Map(before.byCategory.map((c) => [c.name, c.amountCents]));
  const months = [...new Set(views.map((t) => t.date.slice(0, 7)))].sort().reverse();
  const payments = views.filter((t) => t.date.slice(0, 7) === month && isSpend(t)).sort((a, b) => a.amountCents - b.amountCents).slice(0, 8)
    .map((t) => ({ id: t.id, date: t.date, name: t.merchant || t.counterparty || t.description || "–", amountCents: -t.amountCents, categoryId: t.categoryId, logoDomain: t.logoDomain }));
  return {
    month, previous, months,
    spendCents: now.spendCents, incomeCents: now.incomeCents, netCents: now.netCents, prevSpendCents: before.spendCents, prevIncomeCents: before.incomeCents,
    categories: now.byCategory.slice(0, 8).map((c) => ({ id: c.id, name: c.name, color: c.color, icon: c.icon, amountCents: c.amountCents, prevCents: prevBy.get(c.name) ?? 0 })),
    payments, transfersCents: now.transfersCents, count: now.count, uncategorized: now.uncategorized,
  };
}

/** Each main expense category's budget next to what was spent in a month (its sub-categories included). */
export function monthBudgets(views: TransactionView[], categories: Category[], month: string): MonthBudgets {
  const spentIn = (ym: string) => new Map(buildSummary(views, categories, `${ym}-01`, lastDay(ym)).byCategory.map((c) => [c.id, c.amountCents]));
  const now = spentIn(month), withData = new Set(views.map((t) => t.date.slice(0, 7)));
  const before: string[] = [];
  for (let m = prevMonth(month), k = 0; k < 3; m = prevMonth(m), k++) if (withData.has(m)) before.push(m);
  const past = before.map(spentIn);
  const used = (i: CategoryBudget) => (i.budgetCents ? i.spentCents / i.budgetCents : i.spentCents > 0 ? Infinity : 0);
  const items = categories.filter((c) => c.kind === "expense" && c.parentId === null).map((c): CategoryBudget => ({
    id: c.id, name: c.name, color: c.color, icon: c.icon, budgetCents: c.budgetCents, spentCents: now.get(c.id) ?? 0,
    usualCents: past.length ? Math.round(past.reduce((a, p) => a + (p.get(c.id) ?? 0), 0) / past.length) : null,
  })).sort((a, b) => Number(b.budgetCents !== null) - Number(a.budgetCents !== null)
    || (a.budgetCents !== null && used(a) !== used(b) ? (used(b) > used(a) ? 1 : -1) : 0)
    || b.spentCents - a.spentCents || (b.usualCents ?? 0) - (a.usualCents ?? 0) || a.name.localeCompare(b.name));
  const set = items.filter((i) => i.budgetCents !== null), spentCents = set.reduce((a, i) => a + i.spentCents, 0);
  return { items, budgetCents: set.reduce((a, i) => a + i.budgetCents!, 0), spentCents, otherCents: [...now.values()].reduce((a, v) => a + v, 0) - spentCents };
}
