/**
 * Calendar feed: each person can make one private address that Google Calendar (or Apple Calendar, Outlook)
 * subscribes to, and that lists their own flights as iCalendar.
 *
 * Threat note: the feed is read without a session (calendar servers can't sign in), so the address itself is
 * the key. It carries 256 random bits; it is looked up by its SHA-256 and also kept encrypted (AES-256-GCM with
 * the settings key, bound to its owner) so its owner can see and copy it again in Settings (the owner's choice,
 * December 2026: it is shared with family calendars). Only its owner's session reads it back. Making a new one
 * or turning it off revokes the old one at once. It is only readable (GET), lists only its owner's flights, and
 * stops when the owner's account is turned off or removed. The token is in the query string, never the path,
 * so request logs (which record the path) never contain it. Seat, booking reference and notes stay out of the
 * feed. Making the address needs the password again (it decides where data goes), and the public route is
 * rate-limited per IP [A06-2].
 */
import { Router, type Request, type Response } from "express";
import { type DB } from "../db.js";
import { requireRecentAuth } from "../security/auth.js";
import { decrypt, encrypt, randomToken, sha256 } from "../security/crypto.js";
import { ctx, notFound } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { readPublicAddress } from "../security/public-address.js";
import { rateLimit } from "../security/ratelimit.js";
import { readSettings } from "../settings.js";
import { flightsCalendar } from "../flights/ics.js";
import type { FlightRow } from "../flights/store.js";
import type { BookingRow } from "../trips/bookings.js";

export const FEED_PATH = "/api/public/calendar.ics";
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/** The public feed needs no session: requireSession lets this one GET through (app.ts). */
export const isFeedRequest = (req: Request) => (req.method === "GET" || req.method === "HEAD") && req.path === FEED_PATH;

interface FeedRow { user_id: string; created_at: number; last_used_at: number | null }

export function calendarRouter(getDb: () => DB, settingsKey: Buffer): Router {
  const r = Router();
  const me = (res: Response) => res.locals.userId as string;
  const aad = (userId: string) => `calendar_feed:${userId}`;
  /** The owner's address (path + token), or null for one made before it was kept (only its hash). */
  const pathOf = (userId: string, enc: string | null) => {
    if (!enc) return null;
    try { return `${FEED_PATH}?k=${decrypt(settingsKey, enc, aad(userId))}`; } catch { return null; }
  };

  r.get("/calendar", (_req, res) => {
    const db = getDb();
    const row = db.prepare("SELECT created_at, last_used_at, token_enc FROM calendar_feeds WHERE user_id = ?").get(me(res)) as (Omit<FeedRow, "user_id"> & { token_enc: string | null }) | undefined;
    res.json({ on: !!row, createdAt: row?.created_at ?? null, lastUsedAt: row?.last_used_at ?? null, path: row ? pathOf(me(res), row.token_enc) : null, publicAddress: readPublicAddress(db).url });
  });

  /** A new address (the old one stops working). */
  r.post("/calendar", rateLimit("calendar-new", 10, 60 * 60_000), requireRecentAuth, (req, res) => {
    const db = getDb();
    const token = randomToken(32);
    db.prepare("INSERT INTO calendar_feeds (user_id, token_hash, created_at, last_used_at, token_enc) VALUES (?, ?, ?, NULL, ?) ON CONFLICT(user_id) DO UPDATE SET token_hash = excluded.token_hash, created_at = excluded.created_at, last_used_at = NULL, token_enc = excluded.token_enc")
      .run(me(res), sha256(token), Date.now(), encrypt(settingsKey, token, aad(me(res))));
    logSecurityEvent(db, "calendar_feed_created", ctx(req, res));
    res.status(201).json({ path: `${FEED_PATH}?k=${token}` });
  });

  r.delete("/calendar", (req, res) => {
    const db = getDb();
    const gone = db.prepare("DELETE FROM calendar_feeds WHERE user_id = ?").run(me(res)).changes;
    if (gone) logSecurityEvent(db, "calendar_feed_removed", ctx(req, res));
    res.json({ ok: true });
  });

  // ---- the feed itself (no session; the token is the key)
  const feedLimit = rateLimit("calendar-feed", 60, 10 * 60_000);
  r.get("/public/calendar.ics", feedLimit, (req, res) => {
    const k = typeof req.query.k === "string" ? req.query.k : "";
    if (!TOKEN_RE.test(k)) throw notFound();
    const db = getDb();
    const feed = db.prepare("SELECT f.user_id, f.created_at, f.last_used_at FROM calendar_feeds f JOIN users u ON u.id = f.user_id WHERE f.token_hash = ? AND u.status = 'active'")
      .get(sha256(k)) as FeedRow | undefined;
    if (!feed) throw notFound();
    const now = Date.now();
    // remember when a calendar last read it (at most every 10 minutes: no write on every poll)
    if (!feed.last_used_at || now - feed.last_used_at > 10 * 60_000) db.prepare("UPDATE calendar_feeds SET last_used_at = ? WHERE user_id = ?").run(now, feed.user_id);
    const flights = db.prepare("SELECT * FROM flights WHERE owner_id = ? ORDER BY COALESCE(sched_dep, 0) DESC LIMIT 2000").all(feed.user_id) as unknown as FlightRow[];
    const { lang } = readSettings(db, feed.user_id);
    res.setHeader("Content-Type", "text/calendar; charset=utf-8");
    res.setHeader("Content-Disposition", 'inline; filename="mytrips.ics"');
    const bookings = db.prepare("SELECT * FROM bookings WHERE owner_id = ? ORDER BY start_at DESC LIMIT 2000").all(feed.user_id) as unknown as BookingRow[];
    res.send(flightsCalendar(flights, lang, now, readPublicAddress(db).url, bookings));
  });

  return r;
}
