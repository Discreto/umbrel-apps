/**
 * Trips: every flight and booking belongs to one trip of its owner. A new flight or booking (and, after the update
 * to 2.0.0, every flight that was already there) is put in a trip by date and place:
 *
 * - "Home" is the city the person flies from and to most (null until there are flights).
 * - Things close in time (within 2 days of the trip's last one) go together.
 * - While away from home (a flight left home, or landed elsewhere, and none has come back yet), anything in the next
 *   30 days goes together, so a fortnight away with only the two flights is one trip.
 * - A flight that leaves from where the previous one landed (not home) within 30 days continues the trip.
 * - Once a flight has landed back home the trip is over: only something within 12 hours still joins it, and a flight
 *   leaving home again always starts a new trip.
 *
 * Only items without a trip are placed; what a person moved by hand stays where they put it. A trip left with
 * nothing in it (no expenses either) is removed.
 */
import type { DB } from "../db.js";
import { newId } from "../security/crypto.js";
import { arrTime, depTime } from "../flights/store.js";

const H = 3600e3, DAY = 24 * H;

export interface Item {
  type: "flight" | "booking"; id: string; tripId: string | null; start: number; end: number;
  /** flights: where it leaves from and lands (city, else airport code) */
  from?: string; to?: string;
  /** where it is (a flight: where it lands; "" when only its airport code is known) */
  city: string; country: string; kind: string;
  /** a flight's arrival airport code */
  code?: string;
}

const place = (city: string, iata: string) => (city || iata).trim().toLowerCase();

interface FlightBits { id: string; trip_id: string | null; flight_date: string; sched_dep: number | null; rev_dep: number | null; act_dep: number | null; sched_arr: number | null; rev_arr: number | null; act_arr: number | null; dep_city: string; dep_iata: string; arr_city: string; arr_iata: string; arr_country: string }
interface BookingBits { id: string; trip_id: string | null; kind: string; start_at: number; end_at: number | null; start_city: string; start_country: string; end_city: string; end_country: string }

/** A person's flights and bookings as trip items. */
export function items(db: DB, ownerId: string, tripId?: string): Item[] {
  const where = tripId ? "owner_id = ? AND trip_id = ?" : "owner_id = ?";
  const args = tripId ? [ownerId, tripId] : [ownerId];
  const flights = db.prepare(`SELECT id, trip_id, flight_date, sched_dep, rev_dep, act_dep, sched_arr, rev_arr, act_arr, dep_city, dep_iata, arr_city, arr_iata, arr_country FROM flights WHERE ${where}`).all(...args) as unknown as FlightBits[];
  const bookings = db.prepare(`SELECT id, trip_id, kind, start_at, end_at, start_city, start_country, end_city, end_country FROM bookings WHERE ${where}`).all(...args) as unknown as BookingBits[];
  const out: Item[] = [];
  for (const f of flights) {
    const start = depTime(f) ?? (Date.parse(`${f.flight_date}T12:00:00Z`) || 0);
    out.push({ type: "flight", id: f.id, tripId: f.trip_id, start, end: Math.max(start, arrTime(f) ?? start), from: place(f.dep_city, f.dep_iata), to: place(f.arr_city, f.arr_iata), city: f.arr_city, code: f.arr_iata, country: f.arr_country, kind: "flight" });
  }
  for (const b of bookings) out.push({ type: "booking", id: b.id, tripId: b.trip_id, start: b.start_at, end: Math.max(b.start_at, b.end_at ?? b.start_at), city: b.start_city || b.end_city, country: b.start_country || b.end_country, kind: b.kind });
  return out.sort((a, b) => a.start - b.start || (a.type === b.type ? 0 : a.type === "flight" ? -1 : 1));
}

/** The city the person flies from and to most, or null. */
export function homeOf(list: Item[]): string | null {
  const n = new Map<string, number>();
  for (const it of list) if (it.type === "flight") for (const p of [it.from, it.to]) if (p) n.set(p, (n.get(p) ?? 0) + 1);
  let best: string | null = null, most = 0;
  for (const [p, c] of n) if (c > most) { best = p; most = c; }
  return best;
}

/** Items (sorted by start) split into trips, by the rules at the top of this file. */
export function groups(sorted: Item[], home: string | null): Item[][] {
  const out: Item[][] = [];
  let cur: Item[] | null = null, end = 0, away = false, back = false, landed = "";
  for (const it of sorted) {
    let join = false;
    if (cur) {
      const gap = it.start - end;
      const leavesHome = it.type === "flight" && !!home && it.from === home;
      if (back) join = gap <= 12 * H && !leavesHome;
      else join = gap <= 2 * DAY || (away && gap <= 30 * DAY) || (it.type === "flight" && !!landed && it.from === landed && landed !== home && gap <= 30 * DAY);
    }
    if (!join) { cur = []; out.push(cur); end = 0; away = false; back = false; landed = ""; }
    cur!.push(it);
    end = Math.max(end, it.end);
    if (it.type === "flight") {
      landed = it.to ?? "";
      if (home && it.to === home) { back = true; away = false; }
      else if (home) away = true;
    }
  }
  return out;
}

/** Where a trip goes: the city of the first place away from home the person flies to and stays over a day (a change
 *  of planes isn't where the trip goes; when no stop is that long, the longest one), else the first booking's city (a
 *  hotel's first), else the airport code where a flight lands (away from home first). */
export function destinationOf(list: Item[], home: string | null): { city: string; country: string } {
  const flights = list.filter((i) => i.type === "flight");
  const stops = flights.map((f, i) => {
    const next = flights[i + 1];
    // nothing flies on from the last place: that is where the trip ends up, unless it was only passed on the way back
    const stay = next ? next.start - f.end : flights.slice(0, i).some((x) => x.to === f.to || x.from === f.to) ? 0 : Infinity;
    return { f, stay };
  }).filter(({ f }) => f.to && f.to !== home);
  const named = stops.filter(({ f }) => f.city);
  const main = named.find((x) => x.stay > DAY) ?? named.reduce<(typeof named)[number] | undefined>((a, x) => (!a || x.stay > a.stay ? x : a), undefined);
  if (main) return { city: main.f.city, country: main.f.country };
  const b = list.find((i) => i.type === "booking" && i.kind === "hotel" && i.city) ?? list.find((i) => i.type === "booking" && i.city);
  if (b) return { city: b.city, country: b.country };
  const f = stops.find(({ f: x }) => x.code)?.f ?? flights.find((x) => x.city || x.code);
  return f ? { city: f.city || f.code || "", country: f.country } : { city: "", country: "" };
}

/** Puts this person's flights and bookings that have no trip into one (an existing trip they fit, else a new one),
 *  then removes their empty trips. Idempotent: run after anything is added, moved or deleted. */
export function placeInTrips(db: DB, ownerId: string, now = Date.now()): void {
  const list = items(db, ownerId);
  if (list.some((i) => !i.tripId)) {
    const setFlight = db.prepare("UPDATE flights SET trip_id = ? WHERE id = ? AND owner_id = ?");
    const setBooking = db.prepare("UPDATE bookings SET trip_id = ? WHERE id = ? AND owner_id = ?");
    for (const g of groups(list, homeOf(list))) {
      const loose = g.filter((i) => !i.tripId);
      if (!loose.length) continue;
      // the trip most of the group is in already, else a new one
      const count = new Map<string, number>();
      for (const i of g) if (i.tripId) count.set(i.tripId, (count.get(i.tripId) ?? 0) + 1);
      let tripId = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      if (!tripId) {
        tripId = newId();
        db.prepare("INSERT INTO trips (id, owner_id, name, note, created_at, updated_at) VALUES (?, ?, '', '', ?, ?)").run(tripId, ownerId, now, now);
      }
      for (const i of loose) (i.type === "flight" ? setFlight : setBooking).run(tripId, i.id, ownerId);
    }
  }
  db.prepare(`DELETE FROM trips WHERE owner_id = ? AND NOT EXISTS (SELECT 1 FROM flights WHERE trip_id = trips.id) AND NOT EXISTS (SELECT 1 FROM bookings WHERE trip_id = trips.id)
    AND NOT EXISTS (SELECT 1 FROM expenses WHERE trip_id = trips.id)`).run(ownerId);
}

/** Everyone's: on start-up (the update to 2.0.0 puts the flights that are there into trips). */
export function placeAllInTrips(db: DB): void {
  for (const { id } of db.prepare("SELECT id FROM users").all() as { id: string }[]) placeInTrips(db, id);
}
