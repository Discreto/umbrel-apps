/**
 * Trips and the bookings that aren't flights (hotel, car, train, bus, ferry, restaurant, activity, other).
 *
 * Threat note (2.0.0, December 2026):
 * - Entry points: /api/trips, /api/trips/:id, /api/bookings, /api/bookings/:id, /api/{flights|bookings}/:id/trip.
 *   All behind the session and CSRF middleware (app.ts) like every other route; nothing new is public.
 * - Trust boundary: the browser. Every id is a UUID looked up together with the signed-in person (owner_id), so
 *   someone else's trip, booking or flight is a 404, the same as one that doesn't exist [A01-2]. A trip id sent
 *   when adding or moving something is checked the same way (routes/flights.ts ownTrip).
 * - Data: names, places, confirmation codes and notes the person types (plain text: no markup or control
 *   characters, length limits), dates checked to exist, time zones only from the server's own list [A05-4].
 *   Rendered by React (escaped); never HTML. At most 2000 bookings per person (Pi-class storage) [A06-3].
 * - Abuse cases: reading or changing another person's trip (IDOR: owner_id on every query), filling the disk (caps),
 *   markup in a name reaching the calendar feed (ics.ts escapes every text value).
 * - Logged: booking added/edited/deleted and trip deleted, with ids only, never names or codes [A09-2].
 */
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { tx, type DB } from "../db.js";
import { newId } from "../security/crypto.js";
import { ctx, HttpError, notFound } from "../security/http.js";
import { logError, logSecurityEvent } from "../security/log.js";
import { idParam, parseBody } from "../validation.js";
import { zoneOffset } from "../flights/aerodatabox.js";
import type { FlightRow } from "../flights/store.js";
import { BOOKING_COLUMNS, bookingColumns, bookingSchema, bookingView, plain, type BookingRow } from "../trips/bookings.js";
import { destinationOf, homeOf, items, placeInTrips, type Item } from "../trips/group.js";
import { expenseView, lastCurrency, totals, tripExpenses } from "../expenses/store.js";
import { pictureType, readCover, removeCover, saveCover, sweepCovers } from "../trips/covers.js";
import type { Photo, PhotoFinder, Place } from "../trips/photos.js";
import { readMaps } from "../settings.js";
import { rateLimit } from "../security/ratelimit.js";
import { ownTrip, view as flightView } from "./flights.js";

const MAX_BOOKINGS = 2000;
const DAY = 24 * 3600e3;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

interface LegRow { dep_iata: string; dep_lat: number | null; dep_lon: number | null; arr_iata: string; arr_city: string; arr_lat: number | null; arr_lon: number | null }
interface TripRow { id: string; owner_id: string; name: string; note: string; cover: string; cover_kind: "auto" | "chosen" | "own" | "map"; cover_credit: string; cover_place: string; cover_tried: number; created_at: number; updated_at: number }

export function tripsRouter(getDb: () => DB, dataDir: string, photos: PhotoFinder): Router {
  const r = Router();
  const me = (res: Response) => res.locals.userId as string;
  const loadTrip = (db: DB, res: Response, id: string) => { const t = db.prepare("SELECT * FROM trips WHERE id = ? AND owner_id = ?").get(id, me(res)) as TripRow | undefined; if (!t) throw notFound(); return t; };
  const loadBooking = (db: DB, res: Response, id: string) => { const b = db.prepare("SELECT * FROM bookings WHERE id = ? AND owner_id = ?").get(id, me(res)) as BookingRow | undefined; if (!b) throw notFound(); return b; };

  /** A destination with where its airport is, to tell it from other places with the same name. */
  const placeOf = (d: { city: string; country: string }, legs: { to: { city: string; lat: number; lon: number } }[]): Place => {
    const at = legs.find((l) => l.to.city && l.to.city === d.city)?.to;
    return { ...d, ...(at ? { near: { lat: at.lat, lon: at.lon } } : {}) };
  };

  /** A trip in short: name, where to, first and last moment (with the local offsets there), and what's in it. */
  const summary = (t: TripRow, list: Item[], home: string | null, db: DB, now: number, autoPhotos: boolean) => {
    const expenses = tripExpenses(db, t.owner_id, t.id);
    // a trip whose bookings were all deleted keeps its expenses, and takes its dates from them
    const at = list.length ? [] : expenses.map((e) => Date.parse(`${e.spent_on}T12:00:00Z`));
    const start = Math.min(...list.map((i) => i.start), ...at), end = Math.max(...list.map((i) => i.end), ...at);
    const offsetAt = (it: Item | undefined, edge: "start" | "end") => {
      if (!it) return null;
      if (it.type === "flight") {
        const f = db.prepare("SELECT dep_offset, arr_offset FROM flights WHERE id = ?").get(it.id) as { dep_offset: number | null; arr_offset: number | null } | undefined;
        return (edge === "start" ? f?.dep_offset : f?.arr_offset ?? f?.dep_offset) ?? null;
      }
      const b = db.prepare("SELECT start_tz, end_tz FROM bookings WHERE id = ?").get(it.id) as { start_tz: string; end_tz: string | null } | undefined;
      return b ? zoneOffset(edge === "end" && b.end_tz ? b.end_tz : b.start_tz, edge === "start" ? it.start : it.end) : null;
    };
    const counts: Record<string, number> = {};
    for (const i of list) counts[i.kind] = (counts[i.kind] ?? 0) + 1;
    const confirm = (db.prepare("SELECT (SELECT COUNT(*) FROM flights WHERE trip_id = ? AND needs_confirm = 1) + (SELECT COUNT(*) FROM bookings WHERE trip_id = ? AND needs_confirm = 1) + (SELECT COUNT(*) FROM expenses WHERE trip_id = ? AND needs_confirm = 1) AS n").get(t.id, t.id, t.id) as { n: number }).n;
    // the flights' airports, in order, for the route on the map
    const legs = (db.prepare("SELECT dep_iata, dep_lat, dep_lon, arr_iata, arr_city, arr_lat, arr_lon FROM flights WHERE trip_id = ? AND owner_id = ? AND status NOT IN ('Canceled', 'CanceledUncertain') ORDER BY COALESCE(act_dep, rev_dep, sched_dep), flight_date").all(t.id, t.owner_id) as unknown as LegRow[])
      .filter((f) => f.dep_lat !== null && f.dep_lon !== null && f.arr_lat !== null && f.arr_lon !== null)
      .map((f) => ({ from: { iata: f.dep_iata, lat: f.dep_lat!, lon: f.dep_lon! }, to: { iata: f.arr_iata, city: f.arr_city, lat: f.arr_lat!, lon: f.arr_lon! } }));
    const destination = destinationOf(list, home);
    const finding = autoPhotos && photos.want(t, placeOf(destination, legs));
    return {
      cover: t.cover || null, coverKind: t.cover_kind, credit: t.cover && t.cover_credit ? JSON.parse(t.cover_credit) as unknown : null, finding, legs,
      id: t.id, name: t.name, note: t.note, destination,
      start, end, startOffset: offsetAt(list[0], "start"), endOffset: list.length ? offsetAt(list.reduce((a, b) => (b.end >= a.end ? b : a), list[0]!), "end") : null,
      counts, spent: totals(expenses), needsConfirm: confirm, over: end < now - DAY, now: start <= now && end >= now,
    };
  };

  /** Upcoming (not over yet; soonest first) or past (newest first). */
  r.get("/trips", (req, res) => {
    const db = getDb(), now = Date.now();
    const past = req.query.scope === "past";
    const all = items(db, me(res));
    const home = homeOf(all), { autoPhotos } = readMaps(db, me(res));
    const byTrip = new Map<string, Item[]>();
    for (const i of all) if (i.tripId) byTrip.set(i.tripId, [...(byTrip.get(i.tripId) ?? []), i]);
    const withExpenses = new Set((db.prepare("SELECT DISTINCT trip_id FROM expenses WHERE owner_id = ?").all(me(res)) as { trip_id: string }[]).map((e) => e.trip_id));
    const trips = (db.prepare("SELECT * FROM trips WHERE owner_id = ?").all(me(res)) as unknown as TripRow[])
      .filter((t) => byTrip.has(t.id) || withExpenses.has(t.id)).map((t) => summary(t, byTrip.get(t.id) ?? [], home, db, now, autoPhotos))
      .filter((t) => t.over === past).sort((a, b) => (past ? b.start - a.start : a.start - b.start));
    res.json({ trips: trips.slice(0, 500) });
  });

  /** One trip with everything in it, in time order. */
  r.get("/trips/:id", (req, res) => {
    const db = getDb(), now = Date.now();
    const t = loadTrip(db, res, idParam(req, "id"));
    const list = items(db, me(res), t.id);
    const expenses = tripExpenses(db, me(res), t.id);
    if (!list.length && !expenses.length) throw notFound();
    const flights = db.prepare("SELECT * FROM flights WHERE trip_id = ? AND owner_id = ?").all(t.id, me(res)) as unknown as FlightRow[];
    const bookings = db.prepare("SELECT * FROM bookings WHERE trip_id = ? AND owner_id = ?").all(t.id, me(res)) as unknown as BookingRow[];
    const fById = new Map(flights.map((f) => [f.id, f])), bById = new Map(bookings.map((b) => [b.id, b]));
    res.json({
      trip: summary(t, list, homeOf(items(db, me(res))), db, now, readMaps(db, me(res)).autoPhotos),
      items: list.map((i) => (i.type === "flight" ? { type: "flight", start: i.start, flight: flightView(fById.get(i.id)!) } : { type: "booking", start: i.start, booking: bookingView(bById.get(i.id)!, now) })),
      expenses: expenses.map(expenseView), currency: lastCurrency(db, me(res)),
    });
  });

  /** Rename a trip ("" goes back to its destination) or keep a note on it. */
  r.patch("/trips/:id", (req, res) => {
    const db = getDb();
    const t = loadTrip(db, res, idParam(req, "id"));
    const b = parseBody(z.object({ name: plain(80).optional(), note: plain(1000).optional() }).strict(), req.body);
    db.prepare("UPDATE trips SET name = ?, note = ?, updated_at = ? WHERE id = ? AND owner_id = ?").run(b.name ?? t.name, b.note ?? t.note, Date.now(), t.id, me(res));
    res.json({ ok: true });
  });

  /** The trip's cover photo. The browser asks with ?v=<cover id>, so an answer can be kept until the photo changes. */
  r.get("/trips/:id/cover", (req, res) => {
    const t = loadTrip(getDb(), res, idParam(req, "id"));
    const body = t.cover ? readCover(dataDir, t.cover) : null, type = body && pictureType(body);
    if (!body || !type) throw notFound();
    res.setHeader("Content-Type", type);
    res.setHeader("Cache-Control", "private, max-age=604800");
    res.send(body);
  });

  r.put("/trips/:id/cover", rateLimit("trip-cover", 30, 10 * 60_000), (req, res) => {
    const db = getDb();
    const t = loadTrip(db, res, idParam(req, "id"));
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!pictureType(body)) throw new HttpError(400, "bad_picture", "Choose a JPEG, PNG or WebP picture.");
    const cover = saveCover(dataDir, body);
    db.prepare("UPDATE trips SET cover = ?, cover_kind = 'own', cover_credit = '', updated_at = ? WHERE id = ? AND owner_id = ?").run(cover, Date.now(), t.id, me(res));
    removeCover(dataDir, t.cover);
    logSecurityEvent(db, "settings_change", ctx(req, res), { what: "trip_cover", tripId: t.id });
    res.json({ cover });
  });

  // ---- photos of the place (trips/photos.ts)
  const service = async <T>(ask: Promise<T>): Promise<T> => { try { return await ask; } catch (e) { logError("photos_failed", e); throw new HttpError(502, "photos_failed", "The photos couldn't be loaded. Try again in a moment."); } };

  /** Photos to choose from: of where the trip goes, or of what the person typed. */
  r.get("/trips/:id/cover/photos", rateLimit("trip-photos", 40, 10 * 60_000), async (req, res) => {
    const db = getDb();
    const t = loadTrip(db, res, idParam(req, "id"));
    const { q } = parseBody(z.object({ q: plain(80).default("") }).strict(), req.query);
    const list = items(db, me(res));
    const s = summary(t, list.filter((i) => i.tripId === t.id), homeOf(list), db, Date.now(), false);
    const found = await service(q ? photos.ofText(q) : photos.ofPlace(placeOf(s.destination, s.legs)));
    res.json({ photos: found.map((p) => ({ id: p.id, title: p.title, author: p.author, license: p.license })) });
  });
  const listed = (v: unknown): Photo => { const p = /^\d{1,12}$/.test(String(v)) ? photos.known(Number(v)) : undefined; if (!p) throw notFound(); return p; };
  r.get("/trips/:id/cover/photos/:photo", rateLimit("trip-photo", 300, 10 * 60_000), async (req, res) => {
    loadTrip(getDb(), res, idParam(req, "id"));
    const body = await service(photos.small(listed(req.params.photo)));
    res.setHeader("Content-Type", pictureType(body)!);
    res.setHeader("Cache-Control", "private, max-age=86400");
    res.send(body);
  });

  /** The cover: one of the listed photos, or the map. */
  r.post("/trips/:id/cover", rateLimit("trip-cover-choice", 30, 10 * 60_000), async (req, res) => {
    const db = getDb();
    const t = loadTrip(db, res, idParam(req, "id"));
    const b = parseBody(z.union([z.object({ photo: z.number().int().positive() }).strict(), z.object({ map: z.literal(true) }).strict()]), req.body);
    if ("photo" in b) await service(photos.use(t.id, listed(b.photo), "chosen"));
    else {
      db.prepare("UPDATE trips SET cover = '', cover_kind = 'map', cover_credit = '', updated_at = ? WHERE id = ? AND owner_id = ?").run(Date.now(), t.id, me(res));
      removeCover(dataDir, t.cover);
    }
    logSecurityEvent(db, "settings_change", ctx(req, res), { what: "trip_cover", tripId: t.id });
    res.json({ ok: true });
  });

  /** Back to the photo the app finds by itself. */
  r.delete("/trips/:id/cover", (req, res) => {
    const db = getDb();
    const t = loadTrip(db, res, idParam(req, "id"));
    db.prepare("UPDATE trips SET cover = '', cover_kind = 'auto', cover_credit = '', cover_place = '', cover_tried = 0, updated_at = ? WHERE id = ? AND owner_id = ?").run(Date.now(), t.id, me(res));
    removeCover(dataDir, t.cover);
    logSecurityEvent(db, "settings_change", ctx(req, res), { what: "trip_cover_removed", tripId: t.id });
    res.json({ ok: true });
  });

  /** A trip and everything in it (flights, bookings and expenses). The browser asks first. */
  r.delete("/trips/:id", (req, res) => {
    const db = getDb();
    const t = loadTrip(db, res, idParam(req, "id"));
    const n = tx(db, () => {
      const f = db.prepare("DELETE FROM flights WHERE trip_id = ? AND owner_id = ?").run(t.id, me(res)).changes;
      const b = db.prepare("DELETE FROM bookings WHERE trip_id = ? AND owner_id = ?").run(t.id, me(res)).changes;
      db.prepare("DELETE FROM trips WHERE id = ? AND owner_id = ?").run(t.id, me(res));
      return { flights: Number(f), bookings: Number(b) };
    });
    logSecurityEvent(db, "delete", ctx(req, res), { what: "trip", tripId: t.id, ...n });
    sweepCovers(db, dataDir);
    res.json({ ok: true });
  });

  /** Moves a flight or booking to another of the person's trips, or to a new trip of its own ("new"). */
  const move = (table: "flights" | "bookings") => (req: Request, res: Response) => {
    const db = getDb();
    const id = idParam(req, "id");
    if (!db.prepare(`SELECT 1 FROM ${table} WHERE id = ? AND owner_id = ?`).get(id, me(res))) throw notFound();
    const b = parseBody(z.object({ tripId: z.union([z.literal("new"), z.string().regex(UUID)]) }).strict(), req.body);
    const tripId = tx(db, () => {
      let to = b.tripId;
      if (to === "new") {
        to = newId();
        db.prepare("INSERT INTO trips (id, owner_id, name, note, created_at, updated_at) VALUES (?, ?, '', '', ?, ?)").run(to, me(res), Date.now(), Date.now());
      } else ownTrip(db, me(res), to);
      db.prepare(`UPDATE ${table} SET trip_id = ?, updated_at = ? WHERE id = ? AND owner_id = ?`).run(to, Date.now(), id, me(res));
      // what it cost goes with it
      db.prepare(`UPDATE expenses SET trip_id = ? WHERE ${table === "flights" ? "flight_id" : "booking_id"} = ? AND owner_id = ?`).run(to, id, me(res));
      placeInTrips(db, me(res));
      return to;
    });
    res.json({ tripId });
  };
  r.put("/flights/:id/trip", move("flights"));
  r.put("/bookings/:id/trip", move("bookings"));

  // ---- bookings

  const room = (db: DB, res: Response) => { if ((db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE owner_id = ?").get(me(res)) as { n: number }).n >= MAX_BOOKINGS) throw new HttpError(409, "too_many", "That's the most bookings this app keeps. Delete old ones first."); };
  const columnsOf = (body: unknown) => {
    const c = bookingColumns(parseBody(bookingSchema, body));
    if ("error" in c) throw new HttpError(400, "bad_request", c.error);
    return c.cols;
  };

  r.post("/bookings", (req, res) => {
    const db = getDb();
    const { tripId, ...rest } = (req.body ?? {}) as Record<string, unknown>;
    if (tripId !== undefined && (typeof tripId !== "string" || !UUID.test(tripId))) throw new HttpError(400, "bad_request", "Please check the input.");
    const cols = columnsOf(rest);
    room(db, res);
    const id = newId(), now = Date.now();
    tx(db, () => {
      const trip = ownTrip(db, me(res), tripId as string | undefined);
      db.prepare(`INSERT INTO bookings (id, owner_id, trip_id, ${BOOKING_COLUMNS.join(", ")}, source, created_at, updated_at)
        VALUES (?, ?, ?, ${BOOKING_COLUMNS.map(() => "?").join(", ")}, 'manual', ?, ?)`).run(id, me(res), trip, ...BOOKING_COLUMNS.map((k) => cols[k] ?? null), now, now);
      placeInTrips(db, me(res), now);
    });
    logSecurityEvent(db, "booking_added", ctx(req, res), { bookingId: id, kind: String(cols.kind) });
    res.status(201).json({ booking: bookingView(loadBooking(db, res, id)) });
  });

  r.get("/bookings/:id", (req, res) => {
    res.json({ booking: bookingView(loadBooking(getDb(), res, idParam(req, "id"))) });
  });

  /** Changes the booking itself (everything the form has). A changed start sends the reminder again. */
  r.put("/bookings/:id", (req, res) => {
    const db = getDb();
    const b = loadBooking(db, res, idParam(req, "id"));
    const cols = columnsOf(req.body);
    const reminded = cols.start_at === b.start_at && cols.end_at === b.end_at ? b.reminded : 0;
    db.prepare(`UPDATE bookings SET ${BOOKING_COLUMNS.map((k) => `${k} = ?`).join(", ")}, reminded = ?, needs_confirm = 0, updated_at = ? WHERE id = ? AND owner_id = ?`)
      .run(...BOOKING_COLUMNS.map((k) => cols[k] ?? null), reminded, Date.now(), b.id, me(res));
    logSecurityEvent(db, "booking_edited", ctx(req, res), { bookingId: b.id });
    res.json({ booking: bookingView(loadBooking(db, res, b.id)) });
  });

  /** Reminders on or off, the note, or "details are right" for one read from an e-mail. */
  r.patch("/bookings/:id", (req, res) => {
    const db = getDb();
    const b = loadBooking(db, res, idParam(req, "id"));
    const p = parseBody(z.object({ notify: z.boolean().optional(), note: plain(1000).optional(), confirmed: z.literal(true).optional() }).strict(), req.body);
    db.prepare("UPDATE bookings SET notify = ?, note = ?, needs_confirm = ?, updated_at = ? WHERE id = ? AND owner_id = ?")
      .run(p.notify !== undefined ? (p.notify ? 1 : 0) : b.notify, p.note ?? b.note, p.confirmed ? 0 : b.needs_confirm, Date.now(), b.id, me(res));
    res.json({ booking: bookingView(loadBooking(db, res, b.id)) });
  });

  r.delete("/bookings/:id", (req, res) => {
    const db = getDb();
    const b = loadBooking(db, res, idParam(req, "id"));
    tx(db, () => {
      db.prepare("DELETE FROM bookings WHERE id = ? AND owner_id = ?").run(b.id, me(res));
      placeInTrips(db, me(res));
    });
    logSecurityEvent(db, "delete", ctx(req, res), { what: "booking", bookingId: b.id });
    res.json({ ok: true });
  });

  return r;
}
