/**
 * Keeps flights up to date, gently on the AeroDataBox quota: a flight is checked more often as it gets
 * closer (daily → every 3 hours in the last 2 days → every 20 minutes from 6 hours before departure until
 * it lands), then once more after landing and never again. One run at a time. Changes become timeline
 * events and ntfy notifications; the day-before reminder is sent once.
 */
import { tx, type DB } from "../db.js";
import { HttpError } from "../security/http.js";
import { logError, logSecurityEvent } from "../security/log.js";
import { countCall, readKey, readSettings } from "../settings.js";
import { lookupFlight, type FlightFetch, type FlightInfo } from "./aerodatabox.js";
import { sendNote, type NotifyFetch } from "./notify.js";
import { bookingReminders } from "../trips/reminders.js";
import { addEvents, columns, saveColumns, depTime, diff, isOver, noteFor, type Change, type FlightRow } from "./store.js";

const H = 3600e3;
let running = false;
export const isRefreshing = () => running;

/** When this flight should be checked next (null: never again). */
export function nextCheck(f: FlightRow, now = Date.now()): number | null {
  if (f.source === "manual") return null;
  if (isOver(f)) return f.checked_at && f.act_arr && f.checked_at > f.act_arr ? null : (f.checked_at ?? 0) + 20 * 60e3;
  const dep = depTime(f) ?? now;
  const every = dep - now > 48 * H ? 24 * H : dep - now > 6 * H ? 3 * H : 20 * 60e3;
  if (dep < now - 24 * H && !f.act_dep) return null; // long gone and never seen departing
  return (f.checked_at ?? 0) + every;
}

/** Picks the leg that matches the saved flight (same departure airport), else the first. */
export function pickLeg(legs: FlightInfo[], depIata: string): FlightInfo | undefined {
  return legs.find((l) => l.dep.airport.iata === depIata) ?? legs[0];
}

export interface Deps { settingsKey: Buffer; fetcher?: FlightFetch; notifyFetch?: NotifyFetch }

/** Refreshes one saved flight from AeroDataBox; records changes and sends notifications. */
export async function refreshFlight(db: DB, deps: Deps, f: FlightRow, now = Date.now()): Promise<Change[]> {
  const key = readKey(db, deps.settingsKey);
  if (!key) throw new HttpError(409, "flight_key_missing", "Add your RapidAPI key in Settings → Flight data first.");
  let legs: FlightInfo[];
  try {
    countCall(db, now);
    legs = await lookupFlight(key, f.number, f.flight_date, deps.fetcher);
  } catch (e) {
    db.prepare("UPDATE flights SET last_error = ?, checked_at = ? WHERE id = ?").run(e instanceof HttpError ? e.message : "Checking failed.", now, f.id);
    throw e;
  }
  const leg = pickLeg(legs, f.dep_iata);
  if (!leg) { db.prepare("UPDATE flights SET last_error = ?, checked_at = ? WHERE id = ?").run("AeroDataBox doesn't know this flight (yet).", now, f.id); return []; }
  const s = readSettings(db, f.owner_id); // the delay that counts and the language are the owner's
  const next = columns(leg);
  const changes = diff(f, next, s.delayMinutes);
  tx(db, () => {
    saveColumns(db, f.id, next, now);
    addEvents(db, f.id, changes, now);
  });
  if (f.notify) {
    const updated = db.prepare("SELECT * FROM flights WHERE id = ?").get(f.id) as unknown as FlightRow;
    for (const c of changes) {
      const n = noteFor(updated, c, s.lang, s);
      if (n && f.owner_id) await sendNote(db, deps.settingsKey, f.owner_id, n, deps.notifyFetch);
    }
  }
  return changes;
}

/** The day-before reminder, once per flight (no API call needed). */
async function reminders(db: DB, deps: Deps, now: number) {
  const rows = db.prepare(`SELECT * FROM flights WHERE notify = 1 AND act_dep IS NULL AND status NOT IN ('Canceled', 'Diverted')
    AND COALESCE(rev_dep, sched_dep) BETWEEN ? AND ? AND NOT EXISTS (SELECT 1 FROM flight_events e WHERE e.flight_id = flights.id AND e.kind = 'reminder')`).all(now + 20 * H, now + 26 * H) as unknown as FlightRow[];
  for (const f of rows) {
    if (!f.owner_id) continue;
    const s = readSettings(db, f.owner_id);
    if (!s.notifyReminder || !s.ntfyTopic) continue;
    const c: Change = { kind: "reminder", detail: {} };
    addEvents(db, f.id, [c], now);
    const n = noteFor(f, c, s.lang, s);
    if (n) await sendNote(db, deps.settingsKey, f.owner_id, n, deps.notifyFetch);
  }
}

/** Checks every flight that is due. */
export async function refreshDue(db: DB, deps: Deps, now = Date.now()): Promise<{ checked: number; changes: number; errors: string[] }> {
  if (running) return { checked: 0, changes: 0, errors: [] };
  running = true;
  const errors: string[] = [];
  let checked = 0, changes = 0;
  try {
    await reminders(db, deps, now);
    await bookingReminders(db, deps.settingsKey, now, deps.notifyFetch);
    if (!readSettings(db).keySet) return { checked, changes, errors };
    const due = (db.prepare("SELECT * FROM flights WHERE source != 'manual' ORDER BY sched_dep").all() as unknown as FlightRow[])
      .filter((f) => { const n = nextCheck(f, now); return n !== null && n <= now; }).slice(0, 30);
    for (const f of due) {
      try { changes += (await refreshFlight(db, deps, f, now)).length; checked++; }
      catch (e) {
        errors.push(e instanceof HttpError ? e.message : "Checking failed.");
        if (e instanceof HttpError && (e.code === "flight_quota" || e.code === "flight_key_refused")) break;
      }
    }
  } catch (e) { logError("refresh_failed", e); errors.push("Checking failed."); }
  finally { running = false; }
  return { checked, changes, errors: [...new Set(errors)].slice(0, 5) };
}

/** Every 5 minutes: due flights only (see nextCheck). */
export function scheduleRefresh(getDb: () => DB | undefined, deps: Deps): NodeJS.Timeout {
  const tick = () => {
    const db = getDb();
    if (!db || running || !readSettings(db).autoCheck) return;
    refreshDue(db, deps).then((r) => {
      if (r.checked || r.errors.length) logSecurityEvent(db, "flights_checked", { ip: "system", requestId: "refresh" }, { checked: r.checked, changes: r.changes, errors: r.errors.length });
    }).catch((e) => logError("refresh_failed", e));
  };
  const t = setInterval(tick, 5 * 60e3);
  t.unref();
  setTimeout(tick, 60e3).unref();
  return t;
}
