/**
 * Keeps packages up to date: registers new numbers with 17TRACK and fetches the tracking of packages
 * that are still on the way. One run at a time; delivered packages are checked once a day until you
 * confirm you received them, then never again.
 */
import { tx, type DB } from "../db.js";
import { HttpError } from "../security/http.js";
import { logError, logInfo, logSecurityEvent } from "../security/log.js";
import type { TrackerFactory } from "../settings.js";
import { readSettings } from "../settings.js";
import type { TrackInfo } from "./seventeen.js";
import { cleanPostcode, guessCarrier } from "./carriers.js";

export interface ParcelRow {
  id: string; number: string; carrier_code: number | null; carrier_name: string; name: string; shop: string; postcode: string;
  status: string; sub_status: string; last_event_at: number | null; last_event_text: string; last_event_place: string;
  eta_from: number | null; eta_to: number | null; events_json: string; registered: number; last_error: string;
  created_at: number; updated_at: number; checked_at: number | null; delivered_at: number | null; received_at: number | null; carrier_custom: string;
  track_note: string; followup_at: number | null; owner_id: string | null;
}

let running = false;
/** Told about packages whose status changed (app.ts sends the phone notifications). */
export type ChangeHook = (db: DB, changes: { parcel: ParcelRow; status: string }[]) => Promise<void>;
let onChange: ChangeHook | null = null;
export const setChangeHook = (fn: ChangeHook | null) => { onChange = fn; };
export const isRefreshing = () => running;

/** After asking the service to fetch fresh news, read again this much later (instead of at the next regular check). */
export const FOLLOW_UP_MS = 15 * 60e3;

/** How long a package may stay without any news from the carrier before the app explains why. */
export const SILENT_AFTER_MS = 6 * 3600e3;

/** Saves fresh tracking. Returns the new status when it changed in a way worth telling you. */
function apply(db: DB, p: ParcelRow, info: TrackInfo, now: number): string | null {
  db.prepare("UPDATE parcels SET followup_at = ? WHERE id = ?").run(info.refreshAsked ? now + FOLLOW_UP_MS : null, p.id);
  // the service is still fetching from the carrier: keep what we knew unless it brings real checkpoints
  // (a placeholder "being updated" status must never replace a status we already had)
  if ((info.status === "pending" || info.inProgress) && p.status !== "pending" && (info.status === "pending" || !info.events.length)) {
    db.prepare("UPDATE parcels SET checked_at = ?, last_error = '', track_note = ? WHERE id = ?").run(now, info.note ?? "", p.id);
    return null;
  }
  const deliveredAt = info.status === "Delivered" ? p.delivered_at ?? info.latest?.at ?? now : null;
  // the service asked the carrier and got nothing back: after a few hours, say so and what usually helps
  const silent = info.status === "NotFound" && !info.events.length && now - p.created_at > SILENT_AFTER_MS;
  const carrier = p.carrier_custom || info.carrierName || p.carrier_name;
  const hint = !silent ? "" : [
    `The tracking service asked ${carrier || "the carrier"} but gets nothing back for this number.`,
    /postnl/i.test(carrier) && !p.postcode ? "PostNL only shares the details with your postcode: add it under Details." : "Check the number and the carrier under Details.",
    "“Track at …” shows the package on the carrier's own site.",
  ].join(" ");
  db.prepare(`UPDATE parcels SET carrier_code = COALESCE(?, carrier_code), carrier_name = CASE WHEN ? <> '' THEN ? ELSE carrier_name END, status = ?, sub_status = ?,
      last_event_at = ?, last_event_text = ?, last_event_place = ?, eta_from = ?, eta_to = ?, events_json = ?, last_error = ?, checked_at = ?, updated_at = ?, delivered_at = ?, track_note = ?
    WHERE id = ?`).run(info.carrierCode, info.carrierName, info.carrierName, info.status, info.subStatus, info.latest?.at ?? null, info.latest?.text ?? "", info.latest?.place ?? "",
    info.etaFrom, info.etaTo, JSON.stringify(info.events), hint, now, now, deliveredAt, info.note ?? "", p.id);
  return info.status !== p.status && NOTIFY_STATUSES.has(info.status) ? info.status : null;
}
/** 17TRACK's "Carrier cannot be detected" (and the same in other words): the number alone doesn't say who carries it. */
export const UNDETECTED = /carrier.{0,20}(cannot|can't|could not|couldn't|not|unable to) (be )?(detect|identif|determin)/i;

/** 17TRACK's "The 'param' field is required for this tracking. Please provide Alpha-2 country code and postal code." */
export const NEEDS_POSTCODE = /\bparam\b.{0,60}(required|missing|invalid)|(postal|post) ?code.{0,30}(required|missing|invalid)/i;

/** Statuses you hear about on your phone. */
export const NOTIFY_STATUSES = new Set(["InTransit", "OutForDelivery", "AvailableForPickup", "Delivered", "DeliveryFailure", "Exception"]);

/** Refreshes the given packages (all due ones when none are given). Returns how many were updated. */
export async function refreshParcels(db: DB, tracker: TrackerFactory, opts: { ids?: string[]; now?: number } = {}): Promise<{ updated: number; errors: string[] }> {
  if (running) throw new HttpError(409, "busy", "Packages are being checked already. Try again in a moment.");
  running = true;
  const now = opts.now ?? Date.now();
  const errors: string[] = [];
  let updated = 0;
  const changes: { parcel: ParcelRow; status: string }[] = [];
  try {
    const every = readSettings(db).checkEveryHours * 3600e3;
    const rows = (opts.ids?.length
      ? db.prepare(`SELECT * FROM parcels WHERE received_at IS NULL AND id IN (${opts.ids.map(() => "?").join(",")})`).all(...opts.ids)
      : db.prepare(`SELECT * FROM parcels WHERE received_at IS NULL AND (checked_at IS NULL OR (status <> 'Delivered' AND checked_at < ?) OR (status = 'Delivered' AND checked_at < ?) OR followup_at <= ?) ORDER BY checked_at IS NOT NULL, checked_at LIMIT 200`)
        .all(now - every + 60e3, now - 24 * 3600e3, now)) as unknown as ParcelRow[];
    if (!rows.length) return { updated, errors };
    const t = tracker(db);
    // 1. register new ones
    const fresh = rows.filter((r) => !r.registered);
    for (let i = 0; i < fresh.length; i += 40) {
      const batch = fresh.slice(i, i + 40);
      // the carrier you picked goes along; the service recognises the others itself
      const code = async (name: string) => (name && t.carrierFor ? await t.carrierFor(name).catch(() => null) : null);
      const items = [];
      for (const p of batch) items.push({ number: p.number, param: cleanPostcode(p.postcode) || undefined, carrier: await code(p.carrier_custom) });
      const r = await t.register(items);
      // "carrier cannot be detected": try again with the carrier the number looks like (PostNL, DHL)
      const undetected = r.rejected.filter((x) => UNDETECTED.test(x.message));
      const retry = [];
      for (const x of undetected) {
        const p = batch.find((b) => b.number === x.number);
        const c = p && !p.carrier_custom ? await code(guessCarrier(p.number).name) : null;
        if (p && c) retry.push({ number: p.number, param: cleanPostcode(p.postcode) || undefined, carrier: c });
      }
      if (retry.length) {
        const again = await t.register(retry);
        const ok = new Set(again.accepted.map((a) => a.number));
        r.accepted.push(...again.accepted);
        r.rejected = r.rejected.filter((x) => !ok.has(x.number));
      }
      for (const x of r.rejected) {
        if (NEEDS_POSTCODE.test(x.message)) { x.message = "This carrier needs the country and postcode the package goes to. Add them under Details, like NL-1234AB or FR-75001, then check again."; continue; }
        if (!UNDETECTED.test(x.message)) continue;
        const p = batch.find((b) => b.number === x.number);
        x.message = p?.carrier_custom
          ? `The tracking service doesn't recognise “${p.carrier_custom}” for this number. Check the number and the carrier under Details.`
          : "The tracking service can't tell the carrier from this number. Enter the carrier under Details, then check again.";
      }
      tx(db, () => {
        for (const a of r.accepted) db.prepare("UPDATE parcels SET registered = 1, carrier_code = COALESCE(?, carrier_code), last_error = '' WHERE number = ? AND received_at IS NULL").run(a.carrier, a.number);
        for (const x of r.rejected) db.prepare("UPDATE parcels SET last_error = ?, checked_at = ?, status = CASE WHEN status = 'pending' THEN 'NotFound' ELSE status END WHERE number = ? AND received_at IS NULL").run(x.message.slice(0, 200) || "17TRACK did not accept this number.", now, x.number);
      });
      for (const x of r.rejected) errors.push(x.message || "17TRACK did not accept a number.");
    }
    // 2. fetch tracking of the registered ones
    const ready = (db.prepare(`SELECT * FROM parcels WHERE received_at IS NULL AND registered = 1 AND id IN (${rows.map(() => "?").join(",")})`).all(...rows.map((r) => r.id)) as unknown as ParcelRow[]);
    for (let i = 0; i < ready.length; i += 40) {
      const batch = ready.slice(i, i + 40);
      const r = await t.trackInfo(batch.map((p) => ({ number: p.number, carrier: p.carrier_code })));
      tx(db, () => {
        for (const info of r.infos) {
          const p = batch.find((b) => b.number === info.number);
          if (p) {
            const changed = apply(db, p, info, now); updated++;
            if (changed) changes.push({ parcel: p, status: changed });
            // one line per package and check, so "why doesn't it update?" can be answered from the logs (no tracking number)
            logInfo("parcel_checked", { parcel: p.id.slice(0, 8), was: p.status, now: info.status, events: info.events.length, service: info.note ?? "" });
          }
        }
        for (const x of r.rejected) {
          // the service forgot the package (404): add it again at the next check
          if (x.code === 404) db.prepare("UPDATE parcels SET registered = 0, last_error = ?, checked_at = NULL WHERE number = ? AND received_at IS NULL").run(x.message.slice(0, 200), x.number);
          else db.prepare("UPDATE parcels SET last_error = ?, checked_at = ? WHERE number = ? AND received_at IS NULL").run(x.message.slice(0, 200) || "No tracking yet.", now, x.number);
        }
      });
    }
  } catch (e) {
    errors.push(e instanceof HttpError ? e.message : "Checking packages failed.");
    if (!(e instanceof HttpError)) logError("refresh_failed", e);
    else if (opts.ids?.length) throw e;
  } finally {
    running = false;
  }
  if (changes.length && onChange) {
    const fresh = changes.map((c) => ({ parcel: (db.prepare("SELECT * FROM parcels WHERE id = ?").get(c.parcel.id) as ParcelRow | undefined) ?? c.parcel, status: c.status }));
    await onChange(db, fresh).catch((e) => logError("notify_failed", e));
  }
  return { updated, errors: [...new Set(errors)].slice(0, 5) };
}

/** Checks due packages every 15 minutes (each package at most every few hours, as set). */
export function scheduleRefresh(getDb: () => DB | undefined, tracker: TrackerFactory): NodeJS.Timeout {
  const tick = () => {
    const db = getDb();
    if (!db || running) return;
    const s = readSettings(db);
    if (!s.autoCheck || !s.trackKeySet) return;
    refreshParcels(db, tracker).then((r) => {
      logInfo("parcels_check", { updated: r.updated, errors: r.errors });
      if (r.updated || r.errors.length) logSecurityEvent(db, "parcels_checked", { ip: "system", requestId: "refresh" }, { updated: r.updated, errors: r.errors.length });
    }).catch((e) => logError("refresh_failed", e));
  };
  const t = setInterval(tick, 15 * 60e3);
  t.unref();
  setTimeout(tick, 60e3).unref();
  return t;
}
