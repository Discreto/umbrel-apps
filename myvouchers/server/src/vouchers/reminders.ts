/**
 * The background work, every hour inside the app: expiry reminders (ntfy) and the daily offers check.
 *
 * Reminders: for each active voucher with an expiry date and reminders on, the person's reminder days (e.g. 30,
 * 7 and 1 day before) are thresholds. When the voucher is within one that hasn't been sent for this expiry date,
 * one notification goes out (only the nearest threshold, so a voucher added a week before expiry doesn't get
 * three at once) and every threshold it has passed is marked sent. Changing the expiry date arms them again.
 * Notifications never contain the code or PIN: a topic on ntfy.sh can be read by anyone who knows it.
 */
import type { DB } from "../db.js";
import { logError, logSecurityEvent } from "../security/log.js";
import { readSettings } from "../settings.js";
import { checkOffers, type OfferDeps } from "./offers.js";
import { sendNote } from "./notify.js";
import { daysLeft, money, type VoucherRow } from "./store.js";

const H = 3600e3;
let running = false;

function expiryText(v: VoucherRow, left: number, lang: "en" | "pt"): string {
  const value = money(v.balance ?? v.amount, v.currency, lang);
  const [y, m, d] = (v.expires_on ?? "").split("-").map(Number);
  const date = new Intl.DateTimeFormat(lang === "pt" ? "pt-PT" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(Date.UTC(y!, m! - 1, d!));
  const what = v.title ? `${v.title}${value ? ` (${value})` : ""}` : value;
  if (lang === "pt") {
    const when = left === 0 ? "expira hoje" : left === 1 ? "expira amanhã" : `expira daqui a ${left} dias, a ${date}`;
    return `${what ? `${what}: ` : ""}${when}. Use-o antes de expirar.`;
  }
  const when = left === 0 ? "expires today" : left === 1 ? "expires tomorrow" : `expires in ${left} days, on ${date}`;
  return `${what ? `${what}: ` : "Your voucher "}${when}. Use it before it's gone.`;
}

/** Sends the reminders that are due. Returns how many were sent. */
export async function sendReminders(db: DB, deps: OfferDeps, now = new Date()): Promise<number> {
  const rows = db.prepare("SELECT * FROM vouchers WHERE status = 'active' AND remind = 1 AND expires_on IS NOT NULL").all() as unknown as VoucherRow[];
  let sent = 0;
  for (const v of rows) {
    const left = daysLeft(v.expires_on, now);
    if (left === null || left < 0) continue;
    const s = readSettings(db, v.owner_id);
    if (!s.ntfyTopic || !s.remindDays.length) continue;
    const done = new Set((db.prepare("SELECT days FROM voucher_reminders WHERE voucher_id = ? AND expires_on = ?").all(v.id, v.expires_on) as { days: number }[]).map((r) => r.days));
    const due = s.remindDays.filter((d) => left <= d && !done.has(d));
    if (!due.length) continue;
    const ok = await sendNote(db, deps.settingsKey, v.owner_id, {
      title: s.lang === "pt" ? `Vale ${v.organisation}` : `${v.organisation} voucher`,
      message: expiryText(v, left, s.lang), tags: ["hourglass"], priority: left <= 1 ? 4 : 3, click: v.website || undefined,
    }, deps.notifyFetch);
    if (!ok) continue; // tried again next hour
    const ins = db.prepare("INSERT OR IGNORE INTO voucher_reminders (voucher_id, days, expires_on, sent_at) VALUES (?, ?, ?, ?)");
    for (const d of s.remindDays.filter((x) => left <= x)) ins.run(v.id, d, v.expires_on, now.getTime());
    sent++;
  }
  return sent;
}

/** Offers pages not read for 20 hours (about once a day), 20 at most per run. */
export async function checkDueOffers(db: DB, deps: OfferDeps, now = Date.now()): Promise<{ checked: number; found: number }> {
  if (!readSettings(db).offersCheck) return { checked: 0, found: 0 };
  const today = new Date(now).toISOString().slice(0, 10);
  const due = db.prepare(`SELECT * FROM vouchers WHERE status = 'active' AND offers_url != '' AND (expires_on IS NULL OR expires_on >= ?)
    AND (offers_checked_at IS NULL OR offers_checked_at < ?) ORDER BY COALESCE(offers_checked_at, 0) LIMIT 20`).all(today, now - 20 * H) as unknown as VoucherRow[];
  let found = 0;
  for (const v of due) found += (await checkOffers(db, deps, v, now)).found.length;
  return { checked: due.length, found };
}

export function scheduleWork(getDb: () => DB | undefined, deps: OfferDeps): NodeJS.Timeout {
  const tick = () => {
    const db = getDb();
    if (!db || running) return;
    running = true;
    (async () => {
      const reminders = await sendReminders(db, deps);
      const offers = await checkDueOffers(db, deps);
      if (offers.checked) logSecurityEvent(db, "offers_checked", { ip: "system", requestId: "schedule" }, { checked: offers.checked, found: offers.found, reminders });
    })().catch((e) => logError("schedule_failed", e)).finally(() => { running = false; });
  };
  const t = setInterval(tick, H);
  t.unref();
  setTimeout(tick, 60e3).unref();
  return t;
}
