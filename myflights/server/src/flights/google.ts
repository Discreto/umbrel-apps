/**
 * Google Calendar sync: each person can sign in with Google once and pick a calendar they can write to (their own
 * or one shared with them). MyFlights then writes their flights there as events and updates or removes them as the
 * flights change, so a delay shows up in Google Calendar within about a minute instead of the hours a subscribed
 * feed takes.
 *
 * Threat note: the admin's OAuth client secret and each person's Google refresh token are stored encrypted
 * (AES-256-GCM, settings key, bound to their purpose and owner) and never sent back to the browser. Scopes are
 * the narrowest that work: calendar.events (write events) and calendar.calendarlist.readonly (list the calendars to
 * pick from). Calls go only to fixed Google hosts (no user-supplied URLs), with timeouts. The sign-in uses PKCE and
 * a single-use state that is bound to the browser that started it (a cookie) and to the person, and expires after
 * 10 minutes. Events carry the same text as the feed: no seat, booking reference or notes. Disconnecting revokes
 * the token at Google and removes the events MyFlights made.
 */
import crypto from "node:crypto";
import { getSetting, setSetting, deleteSetting, type DB } from "../db.js";
import { decrypt, encrypt, safeEqual } from "../security/crypto.js";
import { HttpError } from "../security/http.js";
import { logError } from "../security/log.js";
import { readPublicAddress } from "../security/public-address.js";
import { readSettings } from "../settings.js";
import { bookingEvent, flightEvent, nextDay, type FlightEvent } from "./ics.js";
import type { BookingRow } from "../trips/bookings.js";
import type { FlightRow } from "./store.js";

export const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const TOKEN_URL = "https://oauth2.googleapis.com/token";
export const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
export const API = "https://www.googleapis.com/calendar/v3";
export const SCOPES = ["https://www.googleapis.com/auth/calendar.events", "https://www.googleapis.com/auth/calendar.calendarlist.readonly"];
export const CALLBACK_PATH = "/api/calendar/google/callback";

export type GoogleFetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal; redirect: "error" }) => Promise<{ status: number; text: string }>;
export const defaultGoogleFetch: GoogleFetch = async (url, init) => { const r = await fetch(url, init); return { status: r.status, text: await r.text() }; };

// ---- the admin's OAuth client (Google Cloud → Credentials → OAuth client ID, type "Web application")
export const CLIENT_ID_RE = /^[0-9]{6,30}-[a-z0-9]{10,64}\.apps\.googleusercontent\.com$/;
export function readClient(db: DB, key: Buffer): { id: string; secret: string } | null {
  const id = getSetting(db, "google_client_id")?.value, enc = getSetting(db, "google_client_secret")?.value;
  if (!id || !enc) return null;
  try { return { id, secret: decrypt(key, enc, "setting:google_client_secret") }; } catch { return null; }
}
export function saveClient(db: DB, key: Buffer, id: string, secret: string | null) {
  setSetting(db, "google_client_id", id);
  if (secret) setSetting(db, "google_client_secret", encrypt(key, secret, "setting:google_client_secret"), true);
}
export function removeClient(db: DB) { deleteSetting(db, "google_client_id"); deleteSetting(db, "google_client_secret"); }
export const redirectUri = (db: DB) => { const a = readPublicAddress(db).url; return a ? a + CALLBACK_PATH : null; };

// ---- sign-in (authorization code + PKCE)
interface Pending { userId: string; verifier: string; redirect: string; expires: number }
const pending = new Map<string, Pending>();
export function startSignIn(db: DB, key: Buffer, userId: string, now = Date.now()): { url: string; state: string } {
  const client = readClient(db, key);
  if (!client) throw new HttpError(409, "google_not_set_up", "An admin has to connect MyTrips to Google first (Settings → General → Google Calendar).");
  const redirect = redirectUri(db);
  if (!redirect) throw new HttpError(409, "public_address_missing", "Google needs the app's public https address: set it under Settings → Connections → Public address.");
  for (const [k, v] of pending) if (v.expires < now) pending.delete(k);
  if (pending.size > 200) throw new HttpError(429, "rate_limited", "Too many sign-ins in progress. Please wait a few minutes.");
  const state = crypto.randomBytes(32).toString("base64url"), verifier = crypto.randomBytes(48).toString("base64url");
  pending.set(state, { userId, verifier, redirect, expires: now + 10 * 60_000 });
  const q = new URLSearchParams({
    client_id: client.id, redirect_uri: redirect, response_type: "code", scope: SCOPES.join(" "), state,
    code_challenge: crypto.createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
    access_type: "offline", prompt: "consent", include_granted_scopes: "false",
  });
  return { url: `${AUTH_URL}?${q}`, state };
}
/** The pending sign-in for this state, once (single use). */
export function takeSignIn(state: string, now = Date.now()): Pending | null {
  const p = pending.get(state);
  pending.delete(state);
  return p && p.expires >= now ? p : null;
}

// ---- tokens and API calls
const accessCache = new Map<string, { token: string; expires: number }>();
interface Account { user_id: string; refresh_enc: string; email: string; calendar_id: string; calendar_name: string; connected_at: number; last_sync_at: number | null; last_error: string }
export const readAccount = (db: DB, userId: string) => db.prepare("SELECT * FROM google_accounts WHERE user_id = ?").get(userId) as Account | undefined;
const aadOf = (userId: string) => `google_refresh:${userId}`;

export class GoogleError extends Error { constructor(public status: number, message: string) { super(message); } }

export class GoogleSync {
  private running = new Set<string>();
  private again = new Set<string>();
  constructor(private getDb: () => DB | undefined, private key: Buffer, private fetcher: GoogleFetch = defaultGoogleFetch) {}

  private async call(url: string, method: string, headers: Record<string, string>, body?: string) {
    const r = await this.fetcher(url, { method, headers, body, signal: AbortSignal.timeout(15_000), redirect: "error" });
    let json: any = null;
    try { json = r.text ? JSON.parse(r.text) : null; } catch { json = null; }
    return { status: r.status, json };
  }

  /** Swap the sign-in code for tokens; keeps the refresh token (encrypted) and the Google account's address. */
  async finishSignIn(db: DB, p: Pending, code: string): Promise<void> {
    const client = readClient(db, this.key);
    if (!client) throw new GoogleError(409, "not set up");
    const r = await this.call(TOKEN_URL, "POST", { "Content-Type": "application/x-www-form-urlencoded" }, new URLSearchParams({
      code, client_id: client.id, client_secret: client.secret, redirect_uri: p.redirect, grant_type: "authorization_code", code_verifier: p.verifier,
    }).toString());
    const refresh = r.json?.refresh_token, access = r.json?.access_token;
    if (r.status !== 200 || typeof refresh !== "string" || typeof access !== "string") throw new GoogleError(r.status, "token exchange refused");
    const granted = String(r.json?.scope ?? "").split(" ");
    if (!SCOPES.every((s) => granted.includes(s))) throw new GoogleError(403, "scopes not granted");
    accessCache.set(p.userId, { token: access, expires: Date.now() + Math.max(60, Number(r.json?.expires_in) || 3600) * 1000 - 60_000 });
    const old = readAccount(db, p.userId);
    db.prepare(`INSERT INTO google_accounts (user_id, refresh_enc, email, calendar_id, calendar_name, connected_at, last_sync_at, last_error)
      VALUES (?, ?, '', '', '', ?, NULL, '') ON CONFLICT(user_id) DO UPDATE SET refresh_enc = excluded.refresh_enc, connected_at = excluded.connected_at, last_error = ''`)
      .run(p.userId, encrypt(this.key, refresh, aadOf(p.userId)), Date.now());
    const cals = await this.calendars(p.userId).catch(() => []);
    const primary = cals.find((c) => c.primary);
    if (primary) db.prepare("UPDATE google_accounts SET email = ? WHERE user_id = ?").run(primary.id.slice(0, 200), p.userId);
    // first time: the person's own (primary) calendar until they pick another
    if (!old?.calendar_id && primary) this.setCalendar(db, p.userId, primary.id, primary.name);
  }

  private async accessToken(userId: string): Promise<string> {
    const c = accessCache.get(userId);
    if (c && c.expires > Date.now()) return c.token;
    const db = this.getDb()!;
    const acc = readAccount(db, userId), client = readClient(db, this.key);
    if (!acc || !client) throw new GoogleError(409, "not connected");
    const r = await this.call(TOKEN_URL, "POST", { "Content-Type": "application/x-www-form-urlencoded" }, new URLSearchParams({
      client_id: client.id, client_secret: client.secret, refresh_token: decrypt(this.key, acc.refresh_enc, aadOf(userId)), grant_type: "refresh_token",
    }).toString());
    if (r.status !== 200 || typeof r.json?.access_token !== "string") {
      if (r.json?.error === "invalid_grant") throw new GoogleError(401, "Google sign-in expired or was revoked: connect Google again.");
      throw new GoogleError(r.status, "Google didn't give a new access token.");
    }
    accessCache.set(userId, { token: r.json.access_token, expires: Date.now() + Math.max(60, Number(r.json.expires_in) || 3600) * 1000 - 60_000 });
    return r.json.access_token;
  }

  private async api(userId: string, method: string, path: string, body?: unknown) {
    const go = async () => this.call(API + path, method, { Authorization: `Bearer ${await this.accessToken(userId)}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body ? JSON.stringify(body) : undefined);
    let r = await go();
    if (r.status === 401) { accessCache.delete(userId); r = await go(); }
    return r;
  }

  /** Calendars this person can write to (owner or writer), primary first. */
  async calendars(userId: string): Promise<{ id: string; name: string; primary: boolean }[]> {
    const r = await this.api(userId, "GET", "/users/me/calendarList?minAccessRole=writer&maxResults=250");
    if (r.status !== 200 || !Array.isArray(r.json?.items)) throw new GoogleError(r.status, "Google didn't list your calendars.");
    return (r.json.items as any[]).filter((c) => typeof c?.id === "string" && c.id.length <= 300)
      .map((c) => ({ id: c.id as string, name: String(c.summaryOverride || c.summary || c.id).slice(0, 200), primary: c.primary === true }))
      .sort((a, b) => Number(b.primary) - Number(a.primary));
  }

  setCalendar(db: DB, userId: string, id: string, name: string) {
    const acc = readAccount(db, userId);
    if (acc?.calendar_id && acc.calendar_id !== id) void this.removeEvents(userId, acc.calendar_id);
    db.prepare("UPDATE google_accounts SET calendar_id = ?, calendar_name = ? WHERE user_id = ?").run(id, name, userId);
    if (acc?.calendar_id !== id) db.prepare("DELETE FROM google_events WHERE user_id = ?").run(userId);
    this.kick(userId);
  }

  /** Remove the events MyFlights made in a calendar (best effort). */
  async removeEvents(userId: string, calendarId: string) {
    const db = this.getDb();
    if (!db) return;
    const rows = db.prepare("SELECT event_id FROM google_events WHERE user_id = ? AND calendar_id = ?").all(userId, calendarId) as { event_id: string }[];
    for (const r of rows) await this.api(userId, "DELETE", `/calendars/${encodeURIComponent(calendarId)}/events/${r.event_id}`).catch(() => null);
  }

  async disconnect(db: DB, userId: string) {
    const acc = readAccount(db, userId);
    if (!acc) return;
    if (acc.calendar_id) await this.removeEvents(userId, acc.calendar_id).catch(() => null);
    try { await this.call(REVOKE_URL, "POST", { "Content-Type": "application/x-www-form-urlencoded" }, new URLSearchParams({ token: decrypt(this.key, acc.refresh_enc, aadOf(userId)) }).toString()); } catch { /* removed here anyway */ }
    accessCache.delete(userId);
    db.prepare("DELETE FROM google_events WHERE user_id = ?").run(userId);
    db.prepare("DELETE FROM google_accounts WHERE user_id = ?").run(userId);
  }

  /** Sync soon (after a flight changed). Runs again after the current run if one is going. */
  kick(userId: string) {
    if (this.running.has(userId)) { this.again.add(userId); return; }
    void this.sync(userId);
  }

  async syncAll() {
    const db = this.getDb();
    if (!db) return;
    for (const { user_id } of db.prepare("SELECT user_id FROM google_accounts WHERE calendar_id <> ''").all() as { user_id: string }[]) await this.sync(user_id);
  }

  /** Bring the person's calendar in line with their flights: only events whose content changed are written. */
  async sync(userId: string): Promise<{ written: number; removed: number } | null> {
    const db = this.getDb();
    if (!db || this.running.has(userId)) return null;
    const acc = readAccount(db, userId);
    if (!acc?.calendar_id || !readClient(db, this.key)) return null;
    this.running.add(userId);
    let written = 0, removed = 0;
    try {
      const cal = `/calendars/${encodeURIComponent(acc.calendar_id)}/events`;
      const { lang } = readSettings(db, userId);
      const appUrl = readPublicAddress(db).url;
      const flights = db.prepare("SELECT * FROM flights WHERE owner_id = ? ORDER BY COALESCE(sched_dep, 0) DESC LIMIT 2000").all(userId) as unknown as FlightRow[];
      const bookings = db.prepare("SELECT * FROM bookings WHERE owner_id = ? ORDER BY start_at DESC LIMIT 2000").all(userId) as unknown as BookingRow[];
      const events = [...flights.map((f) => flightEvent(f, lang, appUrl)), ...bookings.map((b) => bookingEvent(b, lang, appUrl))];
      const known = new Map((db.prepare("SELECT flight_id, event_id, hash FROM google_events WHERE user_id = ?").all(userId) as { flight_id: string; event_id: string; hash: string }[]).map((r) => [r.flight_id, r]));
      for (const e of events) {
        if (!e) continue;
        const f = { id: e.id };
        const body = googleEvent(e, appUrl), hash = crypto.createHash("sha256").update(JSON.stringify(body)).digest("hex");
        const k = known.get(f.id);
        known.delete(f.id);
        if (k && safeEqual(k.hash, hash)) continue;
        const id = eventId(f.id);
        let r = await this.api(userId, "PUT", `${cal}/${id}`, { ...body, id });
        if (r.status === 404) r = await this.api(userId, "POST", cal, { ...body, id });
        if (r.status === 409) r = await this.api(userId, "PUT", `${cal}/${id}`, { ...body, id });
        if (r.status !== 200) throw new GoogleError(r.status, r.status === 403 || r.status === 404 ? "MyTrips can't write to that calendar any more. Pick another one." : `Google refused an event (${r.status}).`);
        db.prepare("INSERT INTO google_events (user_id, flight_id, calendar_id, event_id, hash) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id, flight_id) DO UPDATE SET calendar_id = excluded.calendar_id, event_id = excluded.event_id, hash = excluded.hash")
          .run(userId, f.id, acc.calendar_id, id, hash);
        written++;
      }
      // flights that are gone: remove their events
      for (const k of known.values()) {
        const r = await this.api(userId, "DELETE", `${cal}/${k.event_id}`);
        if (r.status !== 204 && r.status !== 200 && r.status !== 404 && r.status !== 410) throw new GoogleError(r.status, `Google refused to remove an event (${r.status}).`);
        db.prepare("DELETE FROM google_events WHERE user_id = ? AND flight_id = ?").run(userId, k.flight_id);
        removed++;
      }
      db.prepare("UPDATE google_accounts SET last_sync_at = ?, last_error = '' WHERE user_id = ?").run(Date.now(), userId);
      return { written, removed };
    } catch (e) {
      const msg = e instanceof GoogleError ? e.message : "Couldn't reach Google. MyTrips tries again in a minute.";
      if (!(e instanceof GoogleError)) logError("google_sync_failed", e);
      try { db.prepare("UPDATE google_accounts SET last_error = ? WHERE user_id = ?").run(msg.slice(0, 200), userId); } catch { /* db closed */ }
      return null;
    } finally {
      this.running.delete(userId);
      if (this.again.delete(userId)) void this.sync(userId);
    }
  }
}

/** Google's event ids: 5–1024 characters from a–v and 0–9. A flight's id is a UUID (hex), so it fits as it is. */
export const eventId = (flightId: string) => "mf" + flightId.toLowerCase().replace(/[^0-9a-f]/g, "");

export function googleEvent(e: FlightEvent, appUrl: string) {
  const when = (ms: number) => ({ dateTime: new Date(ms).toISOString(), timeZone: "UTC" });
  return {
    summary: e.summary, location: e.location, description: e.description,
    ...(e.start ? { start: when(e.start), end: when(e.end ?? e.start) } : { start: { date: e.date }, end: { date: nextDay(e.date!) } }),
    status: "confirmed", transparency: e.free ? "transparent" : "opaque",
    extendedProperties: { private: { myflights: e.id } },
    ...(appUrl ? { source: { title: "MyTrips", url: `${appUrl}/#${e.path}` } } : {}),
  };
}

/** Every minute: sync everyone connected (only changed flights cost a call). */
export function scheduleGoogleSync(sync: GoogleSync): NodeJS.Timeout {
  const t = setInterval(() => { sync.syncAll().catch((e) => logError("google_sync_failed", e)); }, 60_000);
  t.unref();
  return t;
}
