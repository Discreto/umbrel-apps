/** Find subscriptions and recurring bills in the bank data and merge them with your own entries. Cents throughout. */
import { daysBetween } from "./analytics";
import type { Cents } from "./money";
import type { Period, Subscription, TransactionView } from "./types";

export const PERIODS: Record<Period, [number, number]> = { weekly: [5, 9], monthly: [25, 35], quarterly: [80, 100], yearly: [330, 400] };
/** Cents per period → cents per month, as an exact fraction: [numerator, denominator]. */
const PER_MONTH: Record<Period, [number, number]> = { weekly: [52, 12], monthly: [1, 1], quarterly: [1, 3], yearly: [1, 12] };
const SUBSCRIPTION_CATEGORIES = new Set(["Subscriptions", "Entertainment"]);
export const monthlyCents = (amount: Cents, period: Period) => Math.round((amount * PER_MONTH[period][0]) / PER_MONTH[period][1]);

const isoAddMonths = (iso: string, k: number) => {
  const y = +iso.slice(0, 4), m = +iso.slice(5, 7) - 1 + k, d = +iso.slice(8, 10);
  const yy = y + Math.floor(m / 12), mm = ((m % 12) + 12) % 12;
  const last = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
  return `${yy}-${String(mm + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
};
export function nextDate(last: string, period: Period): string {
  if (period === "weekly") { const d = new Date(last + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 7); return d.toISOString().slice(0, 10); }
  return isoAddMonths(last, period === "quarterly" ? 3 : period === "yearly" ? 12 : 1);
}
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export interface Detected {
  key: string; name: string; period: Period; amountCents: Cents; previousAmountCents: Cents | null; priceChangeCents: Cents;
  lastDate: string; nextDate: string | null; firstDate: string; count: number; active: boolean; paidLast12mCents: Cents;
  categoryId: number | null; category: string | null; logoDomain: string | null; section: "subscriptions" | "bills";
}

export function detectSubscriptions(views: TransactionView[], todayIso: string): Detected[] {
  const groups = new Map<string, TransactionView[]>();
  for (const t of views) {
    if (t.amountCents >= 0 || t.categoryKind === "transfer" || t.categoryKind === "income" || t.transferId) continue;
    const key = (t.merchant || t.counterparty || "").trim().toLowerCase();
    if (key) groups.set(key, [...(groups.get(key) || []), t]);
  }
  const yearAgo = isoAddMonths(todayIso, -12);
  const found: Detected[] = [];
  for (const [key, list] of groups) {
    const byDay = new Map<string, TransactionView>();
    [...list].sort((a, b) => (a.date < b.date ? -1 : 1)).forEach((t) => { if (!byDay.has(t.date)) byDay.set(t.date, t); });
    const items = [...byDay.values()];
    if (items.length < 2) continue;
    const gaps = items.slice(1).map((t, i) => daysBetween(items[i].date, t.date));
    const med = median(gaps);
    const period = (Object.keys(PERIODS) as Period[]).find((p) => med >= PERIODS[p][0] && med <= PERIODS[p][1]);
    if (!period || ((period === "weekly" || period === "monthly") && items.length < 3)) continue;
    if (gaps.filter((g) => Math.abs(g - med) <= Math.max(4, med * 0.35)).length / gaps.length < 0.7) continue;
    const amounts = items.map((t) => -t.amountCents), last = items[items.length - 1], recent = amounts.slice(-4);
    // bills may vary (energy), subscriptions change price now and then; anything else (a café
    // you visit monthly) must cost exactly the same every time to count
    const subCat = !last.category || SUBSCRIPTION_CATEGORIES.has(last.category);
    const limitPct = last.categoryFixed ? 200 : subCat ? 130 : period === "yearly" || period === "quarterly" ? 102 : 105;
    if (Math.max(...recent) * 100 > Math.max(Math.min(...recent), 1) * limitPct) continue;
    const pd = (PERIODS[period][0] + PERIODS[period][1]) / 2;
    const active = daysBetween(last.date, todayIso) <= pd * 1.6 + 5;
    const lastAmount = amounts[amounts.length - 1];
    const prev = [...amounts.slice(0, -1)].reverse().find((a) => a !== lastAmount) ?? null;
    found.push({
      key, name: last.merchant || last.counterparty, period, amountCents: lastAmount, previousAmountCents: prev, priceChangeCents: prev !== null ? lastAmount - prev : 0,
      lastDate: last.date, nextDate: active ? nextDate(last.date, period) : null, firstDate: items[0].date, count: items.length, active,
      paidLast12mCents: items.filter((t) => t.date >= yearAgo).reduce((a, t) => a - t.amountCents, 0),
      categoryId: last.categoryId, category: last.category, logoDomain: last.logoDomain,
      section: last.categoryFixed && last.category !== "Subscriptions" ? "bills" : "subscriptions",
    });
  }
  return found;
}

export interface SubscriptionItem extends Omit<Detected, "firstDate" | "lastDate" | "count" | "paidLast12mCents"> {
  id: number | null; source: "bank" | "manual"; notes: string; payDay: string; shared: boolean; hidden: boolean; ended: boolean;
  firstDate: string | null; lastDate: string | null; count: number; paidLast12mCents: Cents | null;
  monthlyCents: Cents; yearlyCents: Cents; payers: Record<string, string>; payerThisYear: string; youPay: boolean; counts: boolean;
}

export function mergeSubscriptions(detected: Detected[], stored: Subscription[], payers: Record<number, Record<string, string>>, household: string, year: number) {
  const byKey = new Map(stored.filter((s) => s.key).map((s) => [s.key!, s]));
  const out: SubscriptionItem[] = [];
  const base = { monthlyCents: 0, yearlyCents: 0, payers: {}, payerThisYear: "", youPay: true, counts: true };
  for (const d of detected) {
    const s = byKey.get(d.key);
    byKey.delete(d.key);
    const item: SubscriptionItem = { ...d, ...base, id: s?.id ?? null, source: "bank", notes: "", payDay: "", shared: false, hidden: false, ended: false };
    if (s) {
      Object.assign(item, { notes: s.notes, payDay: s.payDay, shared: s.shared, hidden: s.hidden, ended: s.ended });
      if (s.name) item.name = s.name;
      if (s.amountCents !== null) item.amountCents = s.amountCents;
      if (s.period) item.period = s.period;
      if (s.shared) item.section = "subscriptions";
    }
    out.push(item);
  }
  for (const s of stored) {
    if (s.key && !byKey.has(s.key)) continue; // merged above
    out.push({ ...base, id: s.id, key: s.key || "", name: s.name, period: s.period, amountCents: s.amountCents || 0, previousAmountCents: null, priceChangeCents: 0,
      lastDate: null, nextDate: null, firstDate: null, count: 0, active: !s.ended, paidLast12mCents: null, categoryId: null, category: null, logoDomain: null,
      section: "subscriptions", source: "manual", notes: s.notes, payDay: s.payDay, shared: s.shared, hidden: s.hidden, ended: s.ended });
  }
  const me = (household || "Us").trim().toLowerCase();
  for (const i of out) {
    i.monthlyCents = monthlyCents(i.amountCents || 0, i.period);
    i.yearlyCents = i.monthlyCents * 12;
    i.payers = i.id ? payers[i.id] || {} : {};
    i.payerThisYear = i.payers[String(year)] || "";
    i.youPay = !i.shared || !i.payerThisYear || i.payerThisYear.trim().toLowerCase() === me;
    if (!i.youPay) { i.active = true; i.nextDate = null; } // running, someone else pays this year
    i.counts = i.active && !i.ended && !i.hidden;
  }
  out.sort((a, b) => (a.counts === b.counts ? b.monthlyCents - a.monthlyCents : a.counts ? -1 : 1));
  const subs = out.filter((i) => i.counts && i.section === "subscriptions"), bills = out.filter((i) => i.counts && i.section === "bills");
  return {
    items: out, household: household || "Us", year,
    totals: {
      subscriptionsMonthlyCents: subs.filter((i) => i.youPay).reduce((a, i) => a + i.monthlyCents, 0),
      subscriptionsYearlyCents: subs.filter((i) => i.youPay).reduce((a, i) => a + i.yearlyCents, 0),
      subscriptionsCount: subs.length, sharedByOthers: subs.filter((i) => !i.youPay).map((i) => i.name),
      billsMonthlyCents: bills.reduce((a, i) => a + i.monthlyCents, 0), billsCount: bills.length,
      priceIncreases: out.filter((i) => i.counts && i.priceChangeCents > 0).map((i) => i.name),
    },
  };
}
