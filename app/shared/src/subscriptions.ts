/** Find subscriptions and recurring bills in the bank data and merge them with your own entries. Cents throughout. */
import { daysBetween } from "./analytics";
import type { Cents } from "./money";
import { CATALOG_BY_ID, SUBSCRIPTION_CATALOG } from "./subscription-catalog";
import type { Period, Subscription, TransactionView } from "./types";

/** Days between payments, to recognise a cycle in the bank data. Daily ones are only ever entered by hand. */
export const PERIODS: Record<Exclude<Period, "daily">, [number, number]> = { weekly: [5, 9], monthly: [25, 35], quarterly: [80, 100], yearly: [330, 400] };
/** Cents per period → cents per month, as an exact fraction: [numerator, denominator]. */
export const ALL_PERIODS: Period[] = ["daily", "weekly", "monthly", "quarterly", "yearly"];
const PER_MONTH: Record<Period, [number, number]> = { daily: [365, 12], weekly: [52, 12], monthly: [1, 1], quarterly: [1, 3], yearly: [1, 12] };
const SUBSCRIPTION_CATEGORIES = new Set(["Subscriptions", "Entertainment"]);
export const monthlyCents = (amount: Cents, period: Period, interval = 1) => Math.round((amount * PER_MONTH[period][0]) / (PER_MONTH[period][1] * Math.max(1, interval)));

const isoAddMonths = (iso: string, k: number) => {
  const y = +iso.slice(0, 4), m = +iso.slice(5, 7) - 1 + k, d = +iso.slice(8, 10);
  const yy = y + Math.floor(m / 12), mm = ((m % 12) + 12) % 12;
  const last = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
  return `${yy}-${String(mm + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
};
const isoAddDays = (iso: string, n: number) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/** The k-th payment counted from `start` (k = 0 is `start` itself); always from the start date, so the 31st stays the 31st where it exists. */
function cycleDate(start: string, period: Period, interval: number, k: number): string {
  const n = Math.max(1, interval) * k;
  if (period === "daily") return isoAddDays(start, n);
  if (period === "weekly") return isoAddDays(start, 7 * n);
  return isoAddMonths(start, (period === "quarterly" ? 3 : period === "yearly" ? 12 : 1) * n);
}
const CYCLE_DAYS: Record<Period, number> = { daily: 1, weekly: 7, monthly: 30.4375, quarterly: 91.3125, yearly: 365.25 };
/** The first k whose payment is on or after `from` (0 when the start is). */
function firstCycle(start: string, period: Period, interval: number, from: string): number {
  if (start >= from) return 0;
  let k = Math.max(0, Math.floor(daysBetween(start, from) / (CYCLE_DAYS[period] * Math.max(1, interval))) - 2);
  while (cycleDate(start, period, interval, k) < from) k++;
  return k;
}
export const nextDate = (last: string, period: Period, interval = 1): string => cycleDate(last, period, interval, 1);
/** The first payment on or after today, counting cycles from the first payment date. */
export function nextFromStart(start: string, period: Period, interval: number, todayIso: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return null;
  return cycleDate(start, period, interval, firstCycle(start, period, interval, todayIso));
}
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export interface Detected {
  key: string; name: string; period: Period; amountCents: Cents; previousAmountCents: Cents | null; priceChangeCents: Cents;
  lastDate: string; nextDate: string | null; firstDate: string; count: number; active: boolean; paidLast12mCents: Cents;
  categoryId: number | null; category: string | null; logoDomain: string | null; section: "subscriptions" | "bills";
  /** the account the last payment came from */ account: string;
  /** what was really paid, oldest first */ payments: Payment[];
}
export interface Payment { date: string; amountCents: Cents }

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
    const period = (Object.keys(PERIODS) as (keyof typeof PERIODS)[]).find((p) => med >= PERIODS[p][0] && med <= PERIODS[p][1]);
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
      account: last.account, payments: items.map((t) => ({ date: t.date, amountCents: -t.amountCents })),
    });
  }
  return found;
}

export interface SubscriptionItem extends Omit<Detected, "firstDate" | "lastDate" | "count" | "paidLast12mCents"> {
  id: number | null; source: "bank" | "manual";
  /** "manual" when you added it yourself; with source "bank" too once it's linked to its bank payments */
  origin: "manual" | "bank"; notes: string; payDay: string; shared: boolean; hidden: boolean; ended: boolean;
  intervalCount: number; startDate: string; remindDays: number | null; catalogId: string; daysUntil: number | null; remindNow: boolean;
  firstDate: string | null; lastDate: string | null; count: number; paidLast12mCents: Cents | null;
  monthlyCents: Cents; yearlyCents: Cents; payers: Record<string, string>; payerThisYear: string; youPay: boolean; counts: boolean;
  /** the price as entered, in its own currency (amountCents is always in euros) */
  currency: string; priceCents: Cents; /** no exchange rate for its currency yet: left out of the totals */ noRate: boolean;
  /** true when you typed the price yourself; false: it follows the bank payments */ ownPrice: boolean;
  /** what it is grouped under: your own choice, else the catalogue's or the bank category */ group: string; ownGroup: string; autoGroup: string;
  paymentMethod: string; ownPaymentMethod: string; url: string; autoRenew: boolean; cancelBy: string; cancelNow: boolean;
  endedOn: string; replacedBy: number | null;
}

/** Exchange rates as the European Central Bank publishes them: units of each currency for one euro. */
export interface Rates { date: string; rates: Record<string, number> }
/** Cents of another currency in euro cents; null when there is no rate. */
export function toEuroCents(cents: Cents, currency: string, rates?: Rates | null): Cents | null {
  if (!currency || currency === "EUR") return cents;
  const r = rates && Object.hasOwn(rates.rates, currency) ? rates.rates[currency] : 0;
  return r > 0 ? Math.round(cents / r) : null;
}
export interface MergeOptions { rates?: Rates | null; /** names you gave your accounts, by account number */ accountNames?: Record<string, string> }
/** "NL11INGB0001234567" → "INGB ··4567": enough to recognise, short enough to read. */
const accountLabel = (account: string, names: Record<string, string>) =>
  names[account] || (/^[A-Z]{2}\d{2}[A-Z0-9]{8,30}$/.test(account) ? `${account.slice(4, 8)} ··${account.slice(-4)}` : account);

export function mergeSubscriptions(detected: Detected[], stored: Subscription[], payers: Record<number, Record<string, string>>, household: string, year: number, todayIso = new Date().toISOString().slice(0, 10), { rates = null, accountNames = {} }: MergeOptions = {}) {
  const byKey = new Map(stored.filter((s) => s.key).map((s) => [s.key!, s]));
  const out: SubscriptionItem[] = [];
  const base = { monthlyCents: 0, yearlyCents: 0, payers: {}, payerThisYear: "", youPay: true, counts: true, intervalCount: 1, startDate: "", remindDays: null, catalogId: "", daysUntil: null, remindNow: false,
    currency: "EUR", priceCents: 0, noRate: false, ownPrice: false, group: "", ownGroup: "", autoGroup: "", paymentMethod: "", ownPaymentMethod: "", url: "", autoRenew: true, cancelBy: "", cancelNow: false, endedOn: "", replacedBy: null };
  const own = (s: Subscription) => ({ ownGroup: s.category || "", ownPaymentMethod: s.paymentMethod || "", url: s.url || "", autoRenew: s.autoRenew !== false,
    cancelBy: s.cancelBy || "", endedOn: s.ended ? s.endedOn || "" : "", replacedBy: s.ended ? s.replacedBy ?? null : null });
  const priced = (item: SubscriptionItem, s: Subscription) => {
    if (s.amountCents === null) return;
    const euros = toEuroCents(s.amountCents, s.currency, rates);
    Object.assign(item, { ownPrice: true, currency: s.currency || "EUR", priceCents: s.amountCents, amountCents: euros ?? 0, noRate: euros === null });
  };
  for (const d of detected) {
    const s = byKey.get(d.key);
    byKey.delete(d.key);
    const item: SubscriptionItem = { ...d, ...base, priceCents: d.amountCents, id: s?.id ?? null, source: "bank", origin: s?.origin === "manual" ? "manual" : "bank", notes: "", payDay: "", shared: false, hidden: false, ended: false };
    if (s) {
      Object.assign(item, { notes: s.notes, payDay: s.payDay, shared: s.shared, hidden: s.hidden, ended: s.ended,
        intervalCount: s.intervalCount || 1, startDate: s.startDate || "", remindDays: s.remindDays ?? null, catalogId: s.catalogId || "", ...own(s) });
      // a first payment date you entered wins over the date guessed from the bank data
      if (s.startDate && item.active) item.nextDate = nextFromStart(s.startDate, item.period, item.intervalCount, todayIso);
      const cat = s.catalogId ? CATALOG_BY_ID.get(s.catalogId) : undefined;
      if (cat && !item.logoDomain) item.logoDomain = cat.domain;
      if (s.name) item.name = s.name;
      priced(item, s);
      if (s.period) item.period = s.period;
      if (s.shared) item.section = "subscriptions";
    }
    out.push(item);
  }
  for (const s of stored) {
    if (s.key && !byKey.has(s.key)) continue; // merged above
    const cat = s.catalogId ? CATALOG_BY_ID.get(s.catalogId) : undefined;
    const item: SubscriptionItem = { ...base, id: s.id, key: s.key || "", name: s.name, period: s.period, amountCents: s.amountCents || 0, previousAmountCents: null, priceChangeCents: 0,
      lastDate: null, nextDate: s.startDate && !s.ended ? nextFromStart(s.startDate, s.period, s.intervalCount || 1, todayIso) : null,
      firstDate: s.startDate || null, count: 0, active: !s.ended, paidLast12mCents: null, categoryId: null, category: cat ? cat.category : null, logoDomain: cat ? cat.domain : null,
      section: "subscriptions", source: "manual", origin: "manual", notes: s.notes, payDay: s.payDay, shared: s.shared, hidden: s.hidden, ended: s.ended,
      intervalCount: s.intervalCount || 1, startDate: s.startDate || "", remindDays: s.remindDays ?? null, catalogId: s.catalogId || "", ...own(s), account: "", payments: [] };
    priced(item, s);
    out.push(item);
  }
  const me = (household || "Us").trim().toLowerCase();
  for (const i of out) {
    // the bank category "Subscriptions" says nothing here: recognise the service instead
    i.autoGroup = (CATALOG_BY_ID.get(i.catalogId) ?? recognise(i.name, i.logoDomain))?.category || (i.category === "Subscriptions" ? "" : i.category) || "";
    i.group = i.ownGroup || i.autoGroup;
    i.paymentMethod = i.ownPaymentMethod || (i.account ? accountLabel(i.account, accountNames) : "");
    if (i.url) i.logoDomain = hostOf(i.url) || i.logoDomain;
    i.monthlyCents = monthlyCents(i.amountCents || 0, i.period, i.intervalCount);
    i.yearlyCents = i.monthlyCents * 12;
    i.payers = i.id ? payers[i.id] || {} : {};
    i.payerThisYear = i.payers[String(year)] || "";
    i.youPay = !i.shared || !i.payerThisYear || i.payerThisYear.trim().toLowerCase() === me;
    if (!i.youPay) { i.active = true; i.nextDate = null; } // running, someone else pays this year
    i.counts = i.active && !i.ended && !i.hidden;
    // the reminder to cancel stays up for a week, or until you mark it as cancelled
    i.cancelNow = !!i.cancelBy && !i.ended && !i.hidden && i.cancelBy <= todayIso && daysBetween(i.cancelBy, todayIso) <= 7;
    i.daysUntil = i.nextDate ? daysBetween(todayIso, i.nextDate) : null;
    i.remindNow = i.counts && i.youPay && i.remindDays !== null && i.daysUntil !== null && i.daysUntil >= 0 && i.daysUntil <= i.remindDays;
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
      toCancel: out.filter((i) => i.cancelNow).map((i) => ({ id: i.id, name: i.name, cancelBy: i.cancelBy, nextDate: i.nextDate, amountCents: i.amountCents })),
      reminders: out.filter((i) => i.remindNow).sort((a, b) => (a.daysUntil ?? 0) - (b.daysUntil ?? 0))
        .map((i) => ({ id: i.id, name: i.name, nextDate: i.nextDate!, daysUntil: i.daysUntil!, amountCents: i.amountCents })),
      upcoming: out.filter((i) => i.counts && i.youPay && i.daysUntil !== null && i.daysUntil >= 0 && i.daysUntil <= 31).sort((a, b) => (a.daysUntil ?? 0) - (b.daysUntil ?? 0))
        .map((i) => ({ id: i.id, key: i.key, name: i.name, nextDate: i.nextDate!, daysUntil: i.daysUntil!, amountCents: i.amountCents, logoDomain: i.logoDomain, categoryId: i.categoryId })),
    },
  };
}

/** The service in the catalogue that a name from the bank ("Netflix.com", "Spotify Family") or its website stands for. */
function recognise(name: string, domain: string | null) {
  const n = squash(name);
  // short names such as NOS or AD must match in full
  const byName = SUBSCRIPTION_CATALOG.filter((e) => { const c = squash(e.name); return c.length >= 5 ? n.startsWith(c) : n === c; }).sort((a, b) => b.name.length - a.name.length)[0];
  if (byName || !domain) return byName;
  const bySite = SUBSCRIPTION_CATALOG.filter((e) => e.domain === domain);
  return bySite.length === 1 ? bySite[0] : undefined; // amazon.com could be several
}
const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };

// ------------------------------------------------------------------ calendar, statistics and saving tips

export interface Due { item: SubscriptionItem; date: string; amountCents: Cents; /** seen in the bank data or, for one you added yourself, already past; false: expected (or not in your bank files yet) */ paid: boolean }

const paysIn = (i: SubscriptionItem, year: string, household: string) => {
  const who = i.shared ? (i.payers[year] || "").trim().toLowerCase() : "";
  return !who || who === household.trim().toLowerCase();
};

/**
 * Every payment of yours from `from` to `to` (inclusive), oldest first. What the bank data shows is used as it is;
 * after that, payments are counted on from the first payment date (or the last payment seen). Years someone
 * else pays are left out, and so is everything after a subscription was cancelled.
 */
export function paymentsBetween(items: SubscriptionItem[], from: string, to: string, todayIso: string, household: string): Due[] {
  const out: Due[] = [];
  for (const item of items) {
    if (item.hidden) continue;
    for (const p of item.payments) if (p.date >= from && p.date <= to) out.push({ item, date: p.date, amountCents: p.amountCents, paid: true });
    const anchor = item.startDate || item.lastDate;
    if (!anchor || item.noRate || (item.source === "bank" && !item.counts)) continue;
    // cancelled: a manual one still shows what was paid until then
    if (item.ended && (item.source === "bank" || !item.endedOn)) continue;
    // bank payments up to the last one are known; the next one is at least most of a cycle later (it moves around weekends)
    const after = item.source === "bank" && item.lastDate ? isoAddDays(item.lastDate, Math.max(1, Math.floor(CYCLE_DAYS[item.period] * item.intervalCount * 0.6))) : "";
    const floor = after > from ? after : from;
    const until = item.ended && item.endedOn < to ? item.endedOn : to;
    for (let k = firstCycle(anchor, item.period, item.intervalCount, floor), n = 0; n < 1200; k++, n++) {
      const date = cycleDate(anchor, item.period, item.intervalCount, k);
      if (date > until) break;
      if (paysIn(item, date.slice(0, 4), household)) out.push({ item, date, amountCents: item.amountCents, paid: item.source === "manual" && date < todayIso });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.item.name.localeCompare(b.item.name)));
}

export interface Slice { name: string; monthlyCents: Cents; count: number }
export interface SubscriptionStats {
  byGroup: Slice[]; byMethod: Slice[]; byPayer: Slice[];
  months: { month: string; paidCents: Cents; expectedCents: Cents }[];
  averageCents: Cents; mostExpensive: { name: string; monthlyCents: Cents } | null;
  /** still to be paid this month */ dueThisMonthCents: Cents; next12mCents: Cents;
  /** per month: what cancelled subscriptions cost, less what replaced them */ savedMonthlyCents: Cents; cancelledCount: number;
}
/** Figures about your subscriptions (fixed bills are left out: Month and Trends cover those). */
export function subscriptionStats(items: SubscriptionItem[], household: string, todayIso: string): SubscriptionStats {
  const subs = items.filter((i) => i.section === "subscriptions" && !i.hidden);
  const running = subs.filter((i) => i.counts && !i.noRate), mine = running.filter((i) => i.youPay);
  const split = (list: SubscriptionItem[], name: (i: SubscriptionItem) => string): Slice[] => {
    const m = new Map<string, Slice>();
    for (const i of list) { const k = name(i), s = m.get(k) || { name: k, monthlyCents: 0, count: 0 }; s.monthlyCents += i.monthlyCents; s.count++; m.set(k, s); }
    return [...m.values()].sort((a, b) => b.monthlyCents - a.monthlyCents || a.name.localeCompare(b.name));
  };
  const thisMonth = todayIso.slice(0, 7), first = `${thisMonth}-01`;
  const from = isoAddMonths(first, -6), end = isoAddDays(isoAddMonths(first, 13), -1); // 6 months back, this one and 12 ahead
  const dues = paymentsBetween(subs, from, end, todayIso, household);
  const months = Array.from({ length: 19 }, (_, k) => ({ month: isoAddMonths(from, k).slice(0, 7), paidCents: 0, expectedCents: 0 }));
  const byMonth = new Map(months.map((m) => [m.month, m]));
  for (const d of dues) { const m = byMonth.get(d.date.slice(0, 7))!; if (d.paid) m.paidCents += d.amountCents; else m.expectedCents += d.amountCents; }
  const total = mine.reduce((a, i) => a + i.monthlyCents, 0);
  const cancelled = subs.filter((i) => i.ended && !i.noRate), byId = new Map(items.filter((i) => i.id !== null).map((i) => [i.id, i]));
  const replacements = new Set(cancelled.map((i) => i.replacedBy).filter((id): id is number => id !== null && !!byId.get(id)?.counts));
  return {
    byGroup: split(mine, (i) => i.group), byMethod: split(mine, (i) => i.paymentMethod), byPayer: split(running, (i) => (i.youPay ? household : i.payerThisYear.trim())),
    months, averageCents: mine.length ? Math.round(total / mine.length) : 0,
    mostExpensive: mine.length ? (({ name, monthlyCents }) => ({ name, monthlyCents }))([...mine].sort((a, b) => b.monthlyCents - a.monthlyCents)[0]) : null,
    dueThisMonthCents: dues.filter((d) => !d.paid && d.date >= todayIso && d.date.startsWith(thisMonth)).reduce((a, d) => a + d.amountCents, 0),
    next12mCents: dues.filter((d) => !d.paid && d.date >= todayIso && d.date < isoAddMonths(todayIso, 12)).reduce((a, d) => a + d.amountCents, 0),
    savedMonthlyCents: cancelled.reduce((a, i) => a + i.monthlyCents, 0) - [...replacements].reduce((a, id) => a + byId.get(id)!.monthlyCents, 0),
    cancelledCount: cancelled.length,
  };
}

export type SavingTip =
  | { kind: "still_charged"; id: number | null; key: string; name: string; date: string; amountCents: Cents }
  | { kind: "same_kind"; group: string; names: string[]; monthlyCents: Cents }
  | { kind: "price_up"; id: number | null; key: string; name: string; fromCents: Cents; toCents: Cents; yearlyCents: Cents };
/** Groups where several at once usually overlap, and from how many on. */
const OVERLAP: Record<string, number> = { "Video streaming": 3, "Music & audio": 2 };
/** Where money may be saved, worked out on the Umbrel from your own data (nothing is sent anywhere). */
export function savingTips(items: SubscriptionItem[], todayIso: string): SavingTip[] {
  const tips: SavingTip[] = [];
  for (const i of items) {
    const last = i.payments.at(-1);
    if (i.ended && !i.hidden && i.endedOn && last && last.date > i.endedOn) tips.push({ kind: "still_charged", id: i.id, key: i.key, name: i.name, date: last.date, amountCents: last.amountCents });
  }
  const mine = items.filter((i) => i.counts && i.youPay && i.section === "subscriptions");
  for (const [group, from] of Object.entries(OVERLAP)) {
    const same = mine.filter((i) => i.group === group);
    if (same.length >= from) tips.push({ kind: "same_kind", group, names: same.map((i) => i.name), monthlyCents: same.reduce((a, i) => a + i.monthlyCents, 0) });
  }
  const yearAgo = isoAddMonths(todayIso, -12);
  for (const i of mine) {
    // only a rise of the last year: the first payment at today's price
    const since = i.payments.slice(i.payments.findLastIndex((p) => p.amountCents !== i.amountCents) + 1)[0];
    if (i.priceChangeCents > 0 && i.previousAmountCents !== null && !i.ownPrice && since && since.date >= yearAgo) tips.push({ kind: "price_up", id: i.id, key: i.key, name: i.name, fromCents: i.previousAmountCents, toCents: i.amountCents, yearlyCents: monthlyCents(i.priceChangeCents, i.period, i.intervalCount) * 12 });
  }
  return tips;
}

// ------------------------------------------------------------------ linking your own subscriptions to bank payments

const STOP = new Set(["the", "www", "com", "net", "plus", "premium", "subscription", "abonnement", "payment", "payments", "betaling", "inc", "ltd", "europe", "nederland", "online", "services"]);
const squash = (v: string) => v.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
const words = (v: string) => v.toLowerCase().normalize("NFKD").split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w));
const stem = (domain: string | null | undefined) => (domain || "").toLowerCase().replace(/^www\./, "").split(".")[0] || "";

export interface LinkSuggestion {
  subscriptionId: number; name: string; bankKey: string; bankName: string; bankAmountCents: Cents; period: Period;
  lastDate: string | null; count: number; amountClose: boolean;
}

/** How likely bank payments `b` are your own subscription `m`: 0 = not, higher = more alike. */
export function linkScore(m: Pick<SubscriptionItem, "name" | "catalogId" | "amountCents" | "period">, b: Pick<SubscriptionItem, "name" | "key" | "logoDomain" | "amountCents" | "period">): number {
  const mn = squash(m.name), bn = squash(`${b.name} ${b.key}`);
  const cat = m.catalogId ? CATALOG_BY_ID.get(m.catalogId) : undefined;
  const st = stem(cat?.domain);
  const nameHit = (mn.length >= 3 && bn.includes(mn)) || (squash(b.name).length >= 3 && mn.includes(squash(b.name)))
    || words(m.name).some((w) => words(`${b.name} ${b.key}`).includes(w))
    || (st.length >= 3 && (bn.includes(st) || stem(b.logoDomain) === st));
  if (!nameHit) return 0;
  const close = !!m.amountCents && !!b.amountCents && Math.abs(m.amountCents - b.amountCents) <= Math.max(100, m.amountCents * 0.2);
  return 2 + (close ? 1 : 0) + (m.period === b.period ? 1 : 0);
}

/**
 * For each subscription you added yourself that isn't linked yet, the bank payments that look like
 * it (best first), skipping pairs you said no to (`dismissed`: "id|bankKey") and bank payments that
 * are already linked to one of your subscriptions.
 */
export function suggestLinks(items: SubscriptionItem[], dismissed: Set<string>): LinkSuggestion[] {
  const mine = items.filter((i) => i.origin === "manual" && i.source === "manual" && i.id !== null && !i.ended);
  const bank = items.filter((i) => i.source === "bank" && i.origin === "bank" && !i.hidden && i.key);
  const pairs: { m: SubscriptionItem; b: SubscriptionItem; score: number }[] = [];
  for (const m of mine) for (const b of bank) {
    if (dismissed.has(`${m.id}|${b.key}`)) continue;
    const score = linkScore(m, b);
    if (score > 0) pairs.push({ m, b, score });
  }
  pairs.sort((x, y) => y.score - x.score);
  const usedM = new Set<number>(), usedB = new Set<string>(), out: LinkSuggestion[] = [];
  for (const { m, b, score } of pairs) {
    if (usedM.has(m.id!) || usedB.has(b.key)) continue;
    usedM.add(m.id!); usedB.add(b.key);
    out.push({ subscriptionId: m.id!, name: m.name, bankKey: b.key, bankName: b.name, bankAmountCents: b.amountCents, period: b.period, lastDate: b.lastDate, count: b.count, amountClose: score >= 3 });
  }
  return out;
}
