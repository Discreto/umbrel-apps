/**
 * Subscriptions outside a request of the page itself: the figures from a person's database, exchange rates, the
 * daily phone notifications and the private calendar address. Runs on Node and, without phone and calendar, in
 * the browser preview.
 */
import {
  buildViews, detectSubscriptions, mergeSubscriptions, paymentsBetween, savingTips, subscriptionStats, suggestLinks,
  type Account, type Category, type Rates, type Subscription, type SubscriptionItem, type Transaction, type Trip,
} from "@finances/shared";
import { and, eq, lt } from "drizzle-orm";
import * as S from "./db/schema";
import type { DB } from "./db/types";
import { HttpError } from "./errors";
import type { makeCipher } from "./security/crypto";
import { log } from "./security/log";

export type Lang = "en" | "pt";
export interface Note { title: string; message: string; tags?: string[]; priority?: 1 | 2 | 3 | 4 | 5; click?: string }
/** ntfy.ts on Node; not there in the browser preview. */
export interface Ntfy {
  /** The address as it will be used, or an HttpError saying what is wrong with it. */
  check(server: string): Promise<string>;
  send(to: { server: string; topic: string; token: string }, note: Note): Promise<void>;
}
type Cipher = ReturnType<typeof makeCipher>;

/** What the European Central Bank publishes a rate for, besides the euro. */
export const CURRENCIES = ["USD", "GBP", "CHF", "AUD", "BRL", "CAD", "CNY", "CZK", "DKK", "HKD", "HUF", "IDR", "ILS", "INR", "ISK", "JPY", "KRW", "MXN", "MYR", "NOK", "NZD", "PHP", "PLN", "RON", "SEK", "SGD", "THB", "TRY", "ZAR"];
/** Settings kept from the browser and the exports: a person's notification address and token. */
export const PRIVATE_SETTINGS = new Set(["ntfy_server", "ntfy_topic", "ntfy_token", "phone_lang"]);

const settingsOf = (db: DB): Record<string, string> => Object.fromEntries(db.select().from(S.settings).all().map((r) => [r.key, r.value]));
const saveSetting = (db: DB, key: string, value: string) => { db.insert(S.settings).values({ key, value }).onConflictDoUpdate({ target: S.settings.key, set: { value } }).run(); };

// ---------------------------------------------------------------- the figures
export function subscriptionData(db: DB, today: string, rates: Rates | null) {
  const settings = settingsOf(db);
  const domains = Object.fromEntries(db.select().from(S.merchantDomains).all().map((r) => [r.merchant.toLowerCase(), r.domain]));
  const views = buildViews(db.select().from(S.transactions).all() as Transaction[], db.select().from(S.categories).all() as Category[], db.select().from(S.trips).all() as Trip[], settings.home_country || "NL", domains);
  const payers: Record<number, Record<string, string>> = {};
  for (const p of db.select().from(S.subscriptionPayers).all()) (payers[p.subscriptionId] ||= {})[String(p.year)] = p.payer;
  const accountNames = Object.fromEntries((db.select().from(S.accounts).all() as Account[]).filter((a) => a.name).map((a) => [a.account, a.name]));
  return mergeSubscriptions(detectSubscriptions(views, today), db.select().from(S.subscriptions).all() as Subscription[], payers,
    settings.household_name || "Us", +today.slice(0, 4), today, { rates, accountNames });
}

/** Everything the Subscriptions screen shows. */
export function subscriptionScreen(db: DB, today: string, rates: Rates | null, otherCurrencies: boolean) {
  const data = subscriptionData(db, today, rates), year = data.year;
  const minY = Math.min(year - 2, ...db.select({ d: S.transactions.date }).from(S.transactions).all().map((t) => +t.d.slice(0, 4)));
  const dismissed = new Set(db.select().from(S.subscriptionLinkDismissals).all().map((d) => `${d.subscriptionId}|${d.bankKey}`));
  const budget = settingsOf(db).subscriptions_budget_cents;
  return { ...data, today, years: Array.from({ length: year + 4 - minY }, (_, k) => minY + k), linkSuggestions: suggestLinks(data.items, dismissed),
    stats: subscriptionStats(data.items, data.household, today), tips: savingTips(data.items, today), budgetCents: budget ? Number(budget) : null,
    currencies: ["EUR", ...(otherCurrencies ? CURRENCIES : [])], ratesDate: rates?.date ?? null };
}

// ---------------------------------------------------------------- exchange rates (one set for the whole app, main database)
export type FetchRates = () => Promise<Rates | null>;
export function storedRates(mainDb: DB): Rates | null {
  try {
    const v = JSON.parse(mainDb.select().from(S.settings).where(eq(S.settings.key, "fx_rates")).get()?.value || "null") as (Rates & { at: number }) | null;
    return v && typeof v.date === "string" && v.rates && typeof v.rates === "object" ? v : null;
  } catch { return null; }
}
/** Reads the rates again when they are over 20 hours old; keeps the old ones when that fails. */
export async function refreshRates(mainDb: DB, fetchRates: FetchRates, now: number): Promise<Rates | null> {
  const old = storedRates(mainDb) as (Rates & { at?: number }) | null;
  if (old?.at && now - old.at < 20 * 3600e3) return old;
  const fresh = await fetchRates().catch(() => null);
  if (!fresh) { log("warn", "rates_not_read"); return old; }
  saveSetting(mainDb, "fx_rates", JSON.stringify({ ...fresh, at: now }));
  return fresh;
}

// ---------------------------------------------------------------- phone notifications
export interface PhoneSettings { server: string; topic: string; tokenSet: boolean; lang: Lang }
export function phoneSettings(db: DB): PhoneSettings {
  const s = settingsOf(db);
  return { server: s.ntfy_server || "https://ntfy.sh", topic: s.ntfy_topic || "", tokenSet: !!s.ntfy_token, lang: s.phone_lang === "pt" ? "pt" : "en" };
}
/** token: undefined keeps the saved one, null removes it. */
export async function savePhoneSettings(db: DB, cipher: Cipher, v: { server: string; topic: string; lang: Lang; token?: string | null }) {
  const enc = v.token ? await cipher.encrypt(v.token) : "";
  db.transaction((tx) => {
    saveSetting(tx as unknown as DB, "ntfy_server", v.server);
    saveSetting(tx as unknown as DB, "ntfy_topic", v.topic);
    saveSetting(tx as unknown as DB, "phone_lang", v.lang);
    if (v.token !== undefined) saveSetting(tx as unknown as DB, "ntfy_token", enc);
  });
}
export async function sendNote(db: DB, cipher: Cipher, ntfy: Ntfy, note: Note): Promise<void> {
  const s = phoneSettings(db), token = settingsOf(db).ntfy_token;
  if (!s.topic) throw new HttpError(409, "Choose an ntfy topic and save it first.");
  await ntfy.send({ server: s.server, topic: s.topic, token: token ? await cipher.decrypt(token) : "" }, note);
}

const LOCALE = { en: "en-GB", pt: "pt-PT" };
const euros = (cents: number, lang: Lang) => new Intl.NumberFormat(LOCALE[lang], { style: "currency", currency: "EUR" }).format(cents / 100);
const longDate = (iso: string, lang: Lang) => new Intl.DateTimeFormat(LOCALE[lang], { day: "numeric", month: "long", timeZone: "UTC" }).format(Date.parse(`${iso}T00:00:00Z`));

export function dueNote(i: SubscriptionItem, lang: Lang): Note {
  const n = i.daysUntil ?? 0, date = longDate(i.nextDate!, lang), amount = euros(i.amountCents, lang);
  const when = lang === "pt" ? (n === 0 ? "hoje" : n === 1 ? "amanhã" : `daqui a ${n} dias, a ${date}`) : n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days, on ${date}`;
  const message = lang === "pt" ? `${amount} ${when}.${i.autoRenew ? "" : " Não se renova sozinha: renove-a se a quiser manter."}` : `${amount} ${when}.${i.autoRenew ? "" : " It doesn't renew by itself: renew it if you want to keep it."}`;
  return { title: i.name, message, tags: ["credit_card"], priority: n <= 1 ? 4 : 3, click: i.url || undefined };
}
export function cancelNote(i: SubscriptionItem, lang: Lang): Note {
  const next = i.nextDate ? (lang === "pt" ? ` O próximo pagamento é a ${longDate(i.nextDate, lang)}.` : ` The next payment is on ${longDate(i.nextDate, lang)}.`) : "";
  return lang === "pt" ? { title: `Cancelar ${i.name}?`, message: `Pediu para ser lembrado de cancelar.${next}`, tags: ["scissors"], priority: 4, click: i.url || undefined }
    : { title: `Cancel ${i.name}?`, message: `You asked to be reminded to cancel it.${next}`, tags: ["scissors"], priority: 4, click: i.url || undefined };
}

/** Sends one person's reminders that are due and not sent yet. Returns how many went out; a failed one is tried again next time. */
export async function sendDueNotes(db: DB, cipher: Cipher, ntfy: Ntfy, today: string, rates: Rates | null): Promise<number> {
  const { topic, lang } = phoneSettings(db);
  if (!topic) return 0;
  let sent = 0;
  for (const i of subscriptionData(db, today, rates).items) {
    if (i.id === null) continue;
    const due: ["due" | "cancel", string, Note][] = [];
    if (i.remindNow) due.push(["due", i.nextDate!, dueNote(i, lang)]);
    if (i.cancelNow) due.push(["cancel", i.cancelBy, cancelNote(i, lang)]);
    for (const [kind, date, note] of due) {
      if (db.select().from(S.subscriptionNotices).where(and(eq(S.subscriptionNotices.subscriptionId, i.id), eq(S.subscriptionNotices.kind, kind), eq(S.subscriptionNotices.date, date))).get()) continue;
      try { await sendNote(db, cipher, ntfy, note); }
      catch (e) { log("warn", "notification_failed", { kind, error: e instanceof HttpError ? e.message : "error" }); return sent; } // the server is the problem: don't try the rest now
      db.insert(S.subscriptionNotices).values({ subscriptionId: i.id, kind, date }).onConflictDoNothing().run();
      sent++;
    }
  }
  db.delete(S.subscriptionNotices).where(lt(S.subscriptionNotices.date, `${+today.slice(0, 4) - 2}${today.slice(4)}`)).run();
  return sent;
}

// ---------------------------------------------------------------- calendar (iCalendar, RFC 5545)
/** Escape a TEXT value [3.3.11]; control characters (CR/LF included) can't break out of a line. */
export const icsText = (s: string) => s.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
/** Fold a content line at 75 octets, never inside a UTF-8 character [3.1]. */
export function fold(line: string): string {
  const enc = new TextEncoder(), out: string[] = [];
  let cur = "", size = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (size + n > (out.length ? 74 : 75)) { out.push(cur); cur = ""; size = 0; }
    cur += ch; size += n;
  }
  return [...out, cur].join("\r\n ");
}
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);
/** A stable name for a subscription without a row of its own (found in the bank data). */
const shortHash = (s: string) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0; return h.toString(36); };

/** The payments of the last month and the next 13, and the days you want to cancel something, as all-day events. */
export function subscriptionsCalendar(db: DB, today: string, now: number, rates: Rates | null): string {
  const { lang } = phoneSettings(db), data = subscriptionData(db, today, rates);
  const day = (iso: string) => iso.replace(/-/g, ""), stamp = `${new Date(now).toISOString().slice(0, 19).replace(/[-:]/g, "")}Z`;
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MyFinances//Umbrel//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${lang === "pt" ? "Subscrições" : "Subscriptions"}`, "REFRESH-INTERVAL;VALUE=DURATION:PT12H", "X-PUBLISHED-TTL:PT12H"];
  const event = (uid: string, date: string, summary: string, url: string) => {
    lines.push("BEGIN:VEVENT", `UID:${uid}@myfinances`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${day(date)}`, `DTEND;VALUE=DATE:${day(addDays(date, 1))}`,
      `SUMMARY:${icsText(summary)}`, ...(url ? [`URL:${url.replace(/[\r\n]/g, "")}`] : []), "TRANSP:TRANSPARENT", "END:VEVENT");
  };
  const ref = (i: SubscriptionItem) => (i.id !== null ? `s${i.id}` : `b${shortHash(i.key)}`);
  // one that is paid every few days would only fill the calendar
  const items = data.items.filter((i) => !(i.period === "daily" && i.intervalCount < 7));
  for (const d of paymentsBetween(items, addDays(today, -31), addDays(today, 396), today, data.household)) event(`${ref(d.item)}-${d.date}`, d.date, `${d.item.name} · ${euros(d.amountCents, lang)}`, d.item.url);
  for (const i of items) if (i.cancelBy && !i.ended && !i.hidden) event(`${ref(i)}-cancel`, i.cancelBy, lang === "pt" ? `Cancelar ${i.name}` : `Cancel ${i.name}`, i.url);
  return [...lines, "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
}
