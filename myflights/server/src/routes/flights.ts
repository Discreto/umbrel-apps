/**
 * Flights: look up by number + date, add (from AeroDataBox, or by hand without a key), list upcoming and
 * past, details with the timeline of changes, edit your own notes or the flight itself, refresh, delete, and read flights from a
 * booking PDF or e-mail text. Every route is behind the session and CSRF middleware (app.ts). Single-owner
 * app: every id is looked up and is 404 when unknown or malformed.
 */
import { Router, type Response } from "express";
import { z } from "zod";
import { tx, type DB } from "../db.js";
import { newId } from "../security/crypto.js";
import { ctx, HttpError, notFound } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { rateLimit } from "../security/ratelimit.js";
import { countCall, readKey } from "../settings.js";
import { idParam, parseBody } from "../validation.js";
import { cleanFlightNumber, lookupAirport, lookupFlight, zoneOffset, type FlightFetch, type FlightInfo } from "../flights/aerodatabox.js";
import { distanceKm } from "../flights/inbound.js";
import { findFlights, pdfText } from "../flights/extract.js";
import type { NotifyFetch } from "../flights/notify.js";
import { nextCheck, refreshFlight } from "../flights/refresh.js";
import { columns, delayMinutes, isOver, saveColumns, type FlightRow } from "../flights/store.js";
import { placeInTrips } from "../trips/group.js";

const MAX_FLIGHTS = 2000;
const plain = (max: number) => z.string().trim().max(max).regex(/^[^<>\u0000-\u0008\u000b-\u001f]*$/, "Use plain text.");
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the date as YYYY-MM-DD.").refine((d) => Number.isFinite(Date.parse(d)), "That date doesn't exist.");
const numberSchema = z.string().max(12).transform((s, c) => { const n = cleanFlightNumber(s); if (!n) { c.addIssue({ code: "custom", message: "Enter a flight number like KL1234 or TP 1351." }); return z.NEVER; } return n; });
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Times are like 14:05.");
const offsetSchema = z.number().int().min(-720).max(840);
const iata = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Airports are 3-letter codes like LIS or AMS.");
/** The trip to add a flight to (one of the person's own, checked below); without it the flight finds its trip. */
const tripIdSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/).optional();
/** A trip id sent by the browser, only when it is this person's own trip [A01-2]. */
export function ownTrip(db: DB, ownerId: string, tripId: string | undefined): string | null {
  if (!tripId) return null;
  if (!db.prepare("SELECT 1 FROM trips WHERE id = ? AND owner_id = ?").get(tripId, ownerId)) throw notFound();
  return tripId;
}

export function view(f: FlightRow) {
  return {
    id: f.id, number: f.number, date: f.flight_date, airline: f.airline, airlineIata: f.airline_iata, status: f.status,
    dep: { iata: f.dep_iata, name: f.dep_name, city: f.dep_city, country: f.dep_country, lat: f.dep_lat, lon: f.dep_lon, offset: f.dep_offset, scheduled: f.sched_dep, revised: f.rev_dep, actual: f.act_dep, terminal: f.dep_terminal, gate: f.dep_gate, checkIn: f.dep_checkin },
    arr: { iata: f.arr_iata, name: f.arr_name, city: f.arr_city, country: f.arr_country, lat: f.arr_lat, lon: f.arr_lon, offset: f.arr_offset, scheduled: f.sched_arr, revised: f.rev_arr, actual: f.act_arr, terminal: f.arr_terminal, gate: f.arr_gate, baggage: f.baggage },
    aircraft: f.aircraft, distanceKm: f.distance_km, seat: f.seat, bookingRef: f.booking_ref, note: f.note, notify: !!f.notify, source: f.source, needsConfirm: !!f.needs_confirm, sourceEmail: f.email_import_id, tripId: f.trip_id,
    delay: delayMinutes(f), over: isOver(f), lastError: f.last_error, checkedAt: f.checked_at, nextCheck: nextCheck(f),
  };
}
const legView = (l: FlightInfo, i: number) => ({ index: i, number: l.number, airline: l.airline, status: l.status, from: l.dep.airport, to: l.arr.airport, departs: l.dep.scheduled, depOffset: l.dep.offset, arrives: l.arr.scheduled, arrOffset: l.arr.offset });

export function flightsRouter(getDb: () => DB, settingsKey: Buffer, fetcher?: FlightFetch, notifyFetch?: NotifyFetch): Router {
  const r = Router();
  const lookupLimit = rateLimit("flight-lookup", 60, 60 * 60_000);
  const key = (db: DB) => { const k = readKey(db, settingsKey); if (!k) throw new HttpError(409, "flight_key_missing", "Add your RapidAPI key in Settings → Flight data first, or add the flight by hand."); return k; };
  /** Everyone has their own flights: every query is scoped to the signed-in person; others' are 404 [A01-2]. */
  const me = (res: Response) => res.locals.userId as string;
  const load = (db: DB, res: Response, id: string) => { const f = db.prepare("SELECT * FROM flights WHERE id = ? AND owner_id = ?").get(id, me(res)) as FlightRow | undefined; if (!f) throw notFound(); return f; };
  const full = (db: DB, f: FlightRow) => ({
    ...view(f),
    events: (db.prepare("SELECT at, kind, detail FROM flight_events WHERE flight_id = ? ORDER BY at DESC, id DESC LIMIT 100").all(f.id) as { at: number; kind: string; detail: string }[])
      .map((e) => ({ at: e.at, kind: e.kind, detail: JSON.parse(e.detail) as Record<string, unknown> })),
  });
  const room = (db: DB, res: Response) => { if ((db.prepare("SELECT COUNT(*) AS n FROM flights WHERE owner_id = ?").get(me(res)) as { n: number }).n >= MAX_FLIGHTS) throw new HttpError(409, "too_many", "That's the most flights this app keeps. Delete old ones first."); };

  /** Upcoming (not landed, cancelled or diverted; soonest first) or past (newest first). */
  r.get("/flights", (req, res) => {
    const past = req.query.scope === "past";
    const rows = getDb().prepare("SELECT * FROM flights WHERE owner_id = ? ORDER BY COALESCE(sched_dep, 0)").all(me(res)) as unknown as FlightRow[];
    const dayAgo = Date.now() - 24 * 3600e3;
    // a flight stays under Upcoming until a day after it lands
    const isPast = (f: FlightRow) => isOver(f) && ((f.act_arr ?? f.rev_arr ?? f.sched_arr ?? f.sched_dep ?? 0) < dayAgo || f.status === "Canceled") || (!f.act_dep && (f.sched_arr ?? f.sched_dep ?? Infinity) < dayAgo - 24 * 3600e3);
    const list = rows.filter((f) => isPast(f) === past);
    res.json({ flights: (past ? list.reverse() : list).slice(0, 500).map(view) });
  });

  /** What AeroDataBox knows about a number on a date (nothing is saved). */
  r.post("/flights/lookup", lookupLimit, async (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({ number: numberSchema, date: dateSchema }).strict(), req.body);
    const k = key(db);
    countCall(db);
    const legs = await lookupFlight(k, b.number, b.date, fetcher);
    res.json({ legs: legs.map(legView) });
  });

  /** Adds a flight: looked up again here (the browser's copy isn't trusted), choosing the leg by departure airport. */
  r.post("/flights", lookupLimit, async (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({ number: numberSchema, date: dateSchema, from: iata.optional(), seat: plain(10).default(""), bookingRef: plain(20).default(""), tripId: tripIdSchema }).strict(), req.body);
    room(db, res);
    ownTrip(db, me(res), b.tripId);
    const k = key(db);
    countCall(db);
    const legs = await lookupFlight(k, b.number, b.date, fetcher);
    const leg = b.from ? legs.find((l) => l.dep.airport.iata === b.from) : legs[0];
    if (!leg) throw new HttpError(404, "flight_not_found", "AeroDataBox doesn't know this flight on that date. Check the number and date, or add it by hand.");
    const id = newId(), now = Date.now();
    tx(db, () => {
      // checked again: the trip may have gone while AeroDataBox answered
      const trip = ownTrip(db, me(res), b.tripId);
      db.prepare("INSERT INTO flights (id, owner_id, number, flight_date, seat, booking_ref, source, trip_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'api', ?, ?, ?)").run(id, me(res), leg.number, b.date, b.seat, b.bookingRef, trip, now, now);
      saveColumns(db, id, columns(leg), now);
      placeInTrips(db, me(res), now);
    });
    logSecurityEvent(db, "flight_added", ctx(req, res), { flightId: id, source: "api" });
    res.status(201).json({ flight: full(db, load(db, res, id)) });
  });

  /** By hand (no key needed): times are local at each airport, with that airport's UTC offset. */
  r.post("/flights/manual", (req, res) => {
    const db = getDb();
    const time = timeSchema, offset = offsetSchema;
    const b = parseBody(z.object({
      number: numberSchema, date: dateSchema, from: iata, to: iata, departs: time, arrives: time, arrivesNextDay: z.boolean().default(false),
      depOffset: offset, arrOffset: offset, airline: plain(80).default(""), seat: plain(10).default(""), bookingRef: plain(20).default(""), tripId: tripIdSchema,
    }).strict(), req.body);
    room(db, res);
    const trip = ownTrip(db, me(res), b.tripId);
    const at = (date: string, hm: string, off: number, plusDay = 0) => Date.parse(`${date}T${hm}:00Z`) + plusDay * 86400e3 - off * 60_000;
    const dep = at(b.date, b.departs, b.depOffset), arr = at(b.date, b.arrives, b.arrOffset, b.arrivesNextDay ? 1 : 0);
    if (arr <= dep) throw new HttpError(400, "bad_request", "The arrival must be after the departure (tick “next day” if it lands the day after).");
    const id = newId(), now = Date.now();
    tx(db, () => {
      db.prepare(`INSERT INTO flights (id, owner_id, number, flight_date, airline, status, dep_iata, arr_iata, dep_offset, arr_offset, sched_dep, sched_arr, seat, booking_ref, source, trip_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'Expected', ?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?, ?, ?)`).run(id, me(res), b.number, b.date, b.airline, b.from, b.to, b.depOffset, b.arrOffset, dep, arr, b.seat, b.bookingRef, trip, now, now);
      placeInTrips(db, me(res), now);
    });
    logSecurityEvent(db, "flight_added", ctx(req, res), { flightId: id, source: "manual" });
    res.status(201).json({ flight: full(db, load(db, res, id)) });
  });

  r.get("/flights/:id", (req, res) => {
    const db = getDb();
    res.json({ flight: full(db, load(db, res, idParam(req, "id"))) });
  });

  r.patch("/flights/:id", (req, res) => {
    const db = getDb();
    const f = load(db, res, idParam(req, "id"));
    const b = parseBody(z.object({ seat: plain(10).optional(), bookingRef: plain(20).optional(), note: plain(1000).optional(), notify: z.boolean().optional(), confirmed: z.literal(true).optional() }).strict(), req.body);
    db.prepare("UPDATE flights SET seat = ?, booking_ref = ?, note = ?, notify = ?, needs_confirm = ?, updated_at = ? WHERE id = ?")
      .run(b.seat ?? f.seat, b.bookingRef ?? f.booking_ref, b.note ?? f.note,
        // a flight from an e-mail was added without notifications until confirmed; confirming an upcoming one turns them on
        b.notify !== undefined ? (b.notify ? 1 : 0) : b.confirmed && f.needs_confirm && (f.sched_dep ?? 0) > Date.now() ? 1 : f.notify,
        b.confirmed ? 0 : f.needs_confirm, Date.now(), f.id);
    res.json({ flight: full(db, load(db, res, f.id)) });
  });

  /**
   * Corrects the flight itself (number, date, airports, local times, airline), e.g. an old booking that was added
   * on the wrong year. When AeroDataBox knows the number on the new date (leaving from that airport), its details
   * are taken and the flight keeps being checked. Otherwise (e.g. too far back) the times entered are kept and the
   * airports looked up at AeroDataBox when a key is set (name, country, coordinates, time zone on that date); else
   * an unchanged airport keeps what it had and a new one uses the offset sent. Either way what AeroDataBox said
   * about the old date (real times, gates, belt, aircraft, changes) is cleared; the second kind is kept as one
   * added by hand.
   */
  r.put("/flights/:id/details", lookupLimit, async (req, res) => {
    const db = getDb();
    const f = load(db, res, idParam(req, "id"));
    const b = parseBody(z.object({
      number: numberSchema, date: dateSchema, from: iata, to: iata, departs: timeSchema, arrives: timeSchema, arrivesNextDay: z.boolean().default(false),
      airline: plain(80).default(""), depOffset: offsetSchema.optional(), arrOffset: offsetSchema.optional(),
    }).strict(), req.body);
    if (b.from === b.to) throw new HttpError(400, "bad_request", "The two airports must be different.");
    const k = readKey(db, settingsKey);
    if (k) {
      // AeroDataBox knows this flight on the new date: take its details and keep checking it like any other
      countCall(db);
      const legs = await lookupFlight(k, b.number, b.date, fetcher);
      const leg = legs.find((l) => l.dep.airport.iata === b.from && l.arr.airport.iata === b.to) ?? legs.find((l) => l.dep.airport.iata === b.from);
      if (leg) {
        const now = Date.now();
        tx(db, () => {
          db.prepare("UPDATE flights SET number = ?, flight_date = ?, source = 'api', notify = CASE WHEN needs_confirm = 1 THEN 1 ELSE notify END, needs_confirm = 0, last_error = '', checked_at = NULL WHERE id = ? AND owner_id = ?").run(leg.number, b.date, f.id, me(res));
          saveColumns(db, f.id, columns(leg), now);
          db.prepare("DELETE FROM flight_events WHERE flight_id = ?").run(f.id);
        });
        logSecurityEvent(db, "flight_edited", ctx(req, res), { flightId: f.id, source: "api" });
        res.json({ flight: full(db, load(db, res, f.id)) });
        return;
      }
    }
    const noon = Date.parse(`${b.date}T12:00:00Z`);
    const side = async (code: string, was: "dep" | "arr", sent: number | undefined) => {
      const info = k ? (countCall(db), await lookupAirport(k, code, fetcher)) : null;
      if (info) return { iata: code, name: info.name, city: info.city, country: info.country, lat: info.lat, lon: info.lon, offset: zoneOffset(info.timeZone, noon) ?? sent ?? 0 };
      if (f[`${was}_iata`] === code) return { iata: code, name: f[`${was}_name`], city: f[`${was}_city`], country: f[`${was}_country`], lat: f[`${was}_lat`], lon: f[`${was}_lon`], offset: f[`${was}_offset`] ?? sent ?? 0 };
      if (sent === undefined) throw new HttpError(400, "bad_request", "That airport code wasn't found. Check the codes.");
      return { iata: code, name: "", city: "", country: "", lat: null, lon: null, offset: sent };
    };
    const dep = await side(b.from, "dep", b.depOffset), arr = await side(b.to, "arr", b.arrOffset);
    const at = (hm: string, off: number, plusDay = 0) => Date.parse(`${b.date}T${hm}:00Z`) + plusDay * 86400e3 - off * 60_000;
    const depAt = at(b.departs, dep.offset), arrAt = at(b.arrives, arr.offset, b.arrivesNextDay ? 1 : 0);
    if (arrAt <= depAt) throw new HttpError(400, "bad_request", "The arrival must be after the departure (tick “next day” if it lands the day after).");
    const now = Date.now();
    tx(db, () => {
      db.prepare(`UPDATE flights SET number = ?, flight_date = ?, airline = ?, airline_iata = ?, status = 'Unknown',
          dep_iata = ?, dep_name = ?, dep_city = ?, dep_country = ?, dep_lat = ?, dep_lon = ?, dep_offset = ?,
          arr_iata = ?, arr_name = ?, arr_city = ?, arr_country = ?, arr_lat = ?, arr_lon = ?, arr_offset = ?,
          sched_dep = ?, rev_dep = NULL, act_dep = NULL, sched_arr = ?, rev_arr = NULL, act_arr = NULL,
          dep_terminal = '', dep_gate = '', dep_checkin = '', arr_terminal = '', arr_gate = '', baggage = '', aircraft = '',
          distance_km = ?, source = 'manual', needs_confirm = 0, last_error = '', checked_at = NULL, updated_at = ? WHERE id = ? AND owner_id = ?`)
        .run(b.number, b.date, b.airline || (b.number.slice(0, 2) === f.number.slice(0, 2) ? f.airline : ""), /^[A-Z0-9]{2}\d/.test(b.number) ? b.number.slice(0, 2) : "",
          dep.iata, dep.name, dep.city, dep.country, dep.lat, dep.lon, dep.offset, arr.iata, arr.name, arr.city, arr.country, arr.lat, arr.lon, arr.offset,
          depAt, arrAt, distanceKm(dep, arr), now, f.id, me(res));
      db.prepare("DELETE FROM flight_events WHERE flight_id = ?").run(f.id);
    });
    logSecurityEvent(db, "flight_edited", ctx(req, res), { flightId: f.id });
    res.json({ flight: full(db, load(db, res, f.id)) });
  });

  r.post("/flights/:id/refresh", rateLimit("flight-refresh", 30, 60 * 60_000), async (req, res) => {
    const db = getDb();
    const f = load(db, res, idParam(req, "id"));
    if (f.source === "manual") throw new HttpError(409, "manual_flight", "This flight was added by hand, so there's nothing to check.");
    const changes = await refreshFlight(db, { settingsKey, fetcher, notifyFetch }, f);
    res.json({ changes: changes.length, flight: full(db, load(db, res, f.id)) });
  });

  r.delete("/flights/:id", (req, res) => {
    const db = getDb();
    const f = load(db, res, idParam(req, "id"));
    tx(db, () => {
      db.prepare("DELETE FROM flights WHERE id = ? AND owner_id = ?").run(f.id, me(res));
      placeInTrips(db, me(res));
    });
    logSecurityEvent(db, "delete", ctx(req, res), { what: "flight", flightId: f.id });
    res.json({ ok: true });
  });

  /** Flight numbers and dates found in a PDF (raw body) or in pasted text ({ text }). Suggestions only. */
  r.post("/flights/extract", rateLimit("flight-extract", 30, 60 * 60_000), async (req, res) => {
    const db = getDb();
    let text: string;
    if (Buffer.isBuffer(req.body)) {
      text = await pdfText(req.body);
      logSecurityEvent(db, "flight_file_read", ctx(req, res), { bytes: req.body.length });
    } else {
      text = parseBody(z.object({ text: z.string().min(1).max(60_000) }).strict(), req.body).text;
    }
    const flights = findFlights(text);
    if (!flights.length && !text.trim()) throw new HttpError(400, "bad_file", "No text was found in this file. Is it a scan? Add the flight by its number instead.");
    res.json({ flights });
  });

  return r;
}
