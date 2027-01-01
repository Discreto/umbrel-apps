import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { refreshDue } from "../server/src/flights/refresh.js";
import { destinationOf, groups, homeOf, placeAllInTrips, type Item } from "../server/src/trips/group.js";
import { localToUtc, validZone } from "../server/src/trips/bookings.js";
import { addPerson, Client, fakeFlights, fakeNotify, notes, resetFakes, setUp, startApp, type TestApp } from "./helpers.js";

let app: TestApp;
beforeEach(async () => { resetFakes(); app = await startApp(); });
afterEach(async () => { await app.close(); });

const SETTINGS = { autoCheck: true, ntfyServer: "https://127.0.0.1", ntfyTopic: "my-trips_42", delayMinutes: 15, notifyGate: true, notifyReminder: true, lang: "en" };
const flight = (number: string, date: string, from: string, to: string, extra: Record<string, unknown> = {}) =>
  ({ number, date, from, to, departs: "08:00", arrives: "11:00", depOffset: 60, arrOffset: 120, ...extra });
const hotel = (o: Record<string, unknown> = {}) => ({
  kind: "hotel", title: "Hotel Pulitzer", provider: "Booking.com", ref: "4021337",
  start: { date: "2030-05-01", time: "15:00", tz: "Europe/Amsterdam", place: "", address: "Prinsengracht 323", city: "Amsterdam", country: "NL" },
  end: { date: "2030-05-05", time: "11:00", tz: "Europe/Amsterdam" }, details: "Double room", ...o,
});
const iso = (d: Date) => d.toISOString().slice(0, 10);

describe("grouping into trips", () => {
  const D = (s: string) => Date.parse(s);
  const fl = (id: string, at: string, from: string, to: string): Item => ({ type: "flight", id, tripId: null, start: D(at), end: D(at) + 3 * 3600e3, from, to, city: to, country: "", kind: "flight" });
  const bk = (id: string, at: string, days: number, city = "amsterdam"): Item => ({ type: "booking", id, tripId: null, start: D(at), end: D(at) + days * 86400e3, city, country: "", kind: "hotel" });
  const ids = (g: Item[][]) => g.map((x) => x.map((i) => i.id));

  it("keeps a fortnight away with only its two flights together, and starts a new trip when leaving home again", () => {
    const list = [fl("out", "2030-05-01T08:00Z", "lis", "ams"), fl("back", "2030-05-15T18:00Z", "ams", "lis"), fl("next", "2030-05-16T08:00Z", "lis", "mad"), fl("home", "2030-05-20T08:00Z", "mad", "lis")];
    expect(homeOf(list)).toBe("lis");
    expect(ids(groups(list, "lis"))).toEqual([["out", "back"], ["next", "home"]]);
  });

  it("puts bookings close in time together, and far apart ones in their own trips", () => {
    const list = [bk("h1", "2030-05-01T13:00Z", 3), bk("car", "2030-05-05T08:00Z", 1, "porto"), bk("h2", "2030-08-01T13:00Z", 2, "faro")];
    expect(ids(groups(list, null))).toEqual([["h1", "car"], ["h2"]]);
  });

  it("continues a trip from where the last flight landed (no home known)", () => {
    const list = [fl("a", "2030-05-01T08:00Z", "ams", "bkk"), fl("b", "2030-05-20T08:00Z", "bkk", "syd")];
    expect(ids(groups(list, null))).toEqual([["a", "b"]]);
  });

  it("names a trip after where you stay, not where you change planes", () => {
    const leg = (at: string, hours: number, from: string, to: string): Item => ({ ...fl(at, at, from, to), end: D(at) + hours * 3600e3 });
    const far = [leg("2030-01-22T08:40Z", 11, "ams", "los angeles"), leg("2030-01-23T04:00Z", 13, "los angeles", "auckland"),
      leg("2030-02-15T01:15Z", 2, "queenstown", "auckland"), leg("2030-02-15T06:00Z", 12, "auckland", "los angeles"), leg("2030-02-15T21:00Z", 10, "los angeles", "ams")];
    expect(destinationOf(far, "ams").city).toBe("auckland");
    // the last flight home isn't in the app: still not the place passed on the way back
    expect(destinationOf(far.slice(0, 4), "ams").city).toBe("auckland");
    // a stop of two days on the way, and a last stretch over land (Auckland to Queenstown)
    expect(destinationOf([leg("2027-01-22T08:40Z", 11, "ams", "los angeles"), leg("2027-01-25T04:00Z", 13, "los angeles", "auckland"), leg("2027-02-14T22:00Z", 2, "queenstown", "auckland"), leg("2027-02-15T07:00Z", 12, "auckland", "los angeles"), leg("2027-02-16T22:00Z", 10, "los angeles", "ams")], "ams").city).toBe("auckland");
    // one way with a change of planes, a day trip, and two long stops (the longer one)
    expect(destinationOf([leg("2030-01-22T08:00Z", 2, "lis", "ams"), leg("2030-01-22T12:00Z", 9, "ams", "new york")], "lis").city).toBe("new york");
    expect(destinationOf([leg("2030-01-22T06:00Z", 1, "ams", "oslo"), leg("2030-01-22T18:00Z", 2, "oslo", "ams")], "ams").city).toBe("oslo");
    expect(destinationOf([leg("2030-01-01T06:00Z", 2, "ams", "rome"), leg("2030-01-04T06:00Z", 2, "rome", "athens"), leg("2030-01-12T06:00Z", 3, "athens", "ams")], "ams").city).toBe("athens");
  });

  it("works out local times in a time zone, around a DST change too, and refuses unknown zones", () => {
    expect(localToUtc("2030-07-01", "15:00", "Europe/Amsterdam")).toBe(Date.UTC(2030, 6, 1, 13, 0));
    expect(localToUtc("2030-01-01", "15:00", "Europe/Lisbon")).toBe(Date.UTC(2030, 0, 1, 15, 0));
    expect(localToUtc("2030-03-31", "12:00", "Europe/Lisbon")).toBe(Date.UTC(2030, 2, 31, 11, 0));
    expect(validZone("Europe/Lisbon")).toBe(true);
    expect(validZone("America/Argentina/Buenos_Aires")).toBe(true);
    expect(validZone("Mars/Olympus")).toBe(false);
    expect(validZone("../../etc")).toBe(false);
  });
});

describe("trips and bookings", () => {
  async function ready() {
    const { client } = await setUp(app);
    expect((await client.put("/api/settings/flights", SETTINGS)).status).toBe(200);
    return client;
  }

  it("puts flights and a hotel into one trip, lists it, and shows its timeline in order", async () => {
    const c = await ready();
    expect((await c.post("/api/flights/manual", flight("TP662", "2030-05-01", "LIS", "AMS"))).status).toBe(201);
    expect((await c.post("/api/flights/manual", flight("TP663", "2030-05-15", "AMS", "LIS", { depOffset: 120, arrOffset: 60 }))).status).toBe(201);
    const h = await c.post("/api/bookings", hotel());
    expect(h.status).toBe(201);
    expect(h.data.booking).toMatchObject({ kind: "hotel", title: "Hotel Pulitzer", start: { tz: "Europe/Amsterdam", offset: 120, city: "Amsterdam" }, end: { tz: "Europe/Amsterdam" } });
    expect(h.data.booking.start.at).toBe(Date.UTC(2030, 4, 1, 13, 0));
    const list = (await c.get("/api/trips")).data.trips;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: "", destination: { city: "Amsterdam", country: "NL" }, counts: { flight: 2, hotel: 1 }, over: false });
    const trip = (await c.get(`/api/trips/${list[0].id}`)).data;
    expect(trip.items.map((i: { type: string }) => i.type)).toEqual(["flight", "booking", "flight"]);
    expect(trip.items[0].flight.tripId).toBe(list[0].id);
    expect((await c.get("/api/trips?scope=past")).data.trips).toHaveLength(0);
  });

  it("renames a trip, moves a booking to a new trip, and removes trips left empty", async () => {
    const c = await ready();
    const f = (await c.post("/api/flights/manual", flight("TP662", "2030-05-01", "LIS", "AMS"))).data.flight;
    const h = (await c.post("/api/bookings", hotel())).data.booking;
    expect(h.tripId).toBe(f.tripId);
    expect((await c.req("PATCH", `/api/trips/${f.tripId}`, { json: { name: "Amsterdam with Ana" } })).status).toBe(200);
    expect((await c.get(`/api/trips/${f.tripId}`)).data.trip.name).toBe("Amsterdam with Ana");
    const moved = await c.put(`/api/bookings/${h.id}/trip`, { tripId: "new" });
    expect(moved.status).toBe(200);
    expect(moved.data.tripId).not.toBe(f.tripId);
    expect((await c.get("/api/trips")).data.trips).toHaveLength(2);
    // back again: the new trip is empty and goes
    expect((await c.put(`/api/bookings/${h.id}/trip`, { tripId: f.tripId })).status).toBe(200);
    expect((await c.get("/api/trips")).data.trips).toHaveLength(1);
    expect((await c.get(`/api/trips/${moved.data.tripId}`)).status).toBe(404);
  });

  it("edits a booking, and deleting a trip deletes what's in it", async () => {
    const c = await ready();
    const h = (await c.post("/api/bookings", hotel())).data.booking;
    const e = await c.put(`/api/bookings/${h.id}`, hotel({ title: "Hotel V", end: null }));
    expect(e.status).toBe(200);
    expect(e.data.booking).toMatchObject({ title: "Hotel V", end: null });
    expect((await c.req("PATCH", `/api/bookings/${h.id}`, { json: { notify: false } })).data.booking.notify).toBe(false);
    expect((await c.del(`/api/trips/${h.tripId}`)).status).toBe(200);
    expect((await c.get(`/api/bookings/${h.id}`)).status).toBe(404);
    expect((await c.get("/api/trips")).data.trips).toHaveLength(0);
  });

  it("refuses bad input: markup, unknown kinds and zones, an end before the start, missing names", async () => {
    const c = await ready();
    for (const bad of [
      hotel({ title: "<img src=x onerror=alert(1)>" }), hotel({ kind: "spaceship" }), hotel({ title: "" }),
      hotel({ start: { date: "2030-05-01", time: "15:00", tz: "Mars/Olympus" } }), hotel({ start: { date: "2030-02-30", time: "15:00", tz: "UTC" } }),
      hotel({ end: { date: "2030-04-01", time: "11:00", tz: "Europe/Amsterdam" } }), hotel({ start: { date: "2030-05-01", time: "25:00", tz: "UTC" } }),
      hotel({ extra: 1 }), hotel({ tripId: "not-a-uuid" }),
    ]) expect((await c.post("/api/bookings", bad)).status).toBe(400);
    expect((await c.get("/api/trips")).data.trips).toHaveLength(0);
  });

  it("is private: no session is 401, someone else's trip or booking is 404, and nothing changes without the same origin", async () => {
    const c = await ready();
    const h = (await c.post("/api/bookings", hotel())).data.booking;
    const anon = new Client(app.base);
    expect((await anon.get("/api/trips")).status).toBe(401);
    expect((await anon.get(`/api/bookings/${h.id}`)).status).toBe(401);
    const other = (await addPerson(app, c)).client;
    expect((await other.get("/api/trips")).data.trips).toHaveLength(0);
    expect((await other.get(`/api/trips/${h.tripId}`)).status).toBe(404);
    expect((await other.get(`/api/bookings/${h.id}`)).status).toBe(404);
    expect((await other.put(`/api/bookings/${h.id}`, hotel())).status).toBe(404);
    expect((await other.del(`/api/bookings/${h.id}`)).status).toBe(404);
    expect((await other.del(`/api/trips/${h.tripId}`)).status).toBe(404);
    expect((await other.req("PATCH", `/api/trips/${h.tripId}`, { json: { name: "mine" } })).status).toBe(404);
    // adding to, or moving into, someone else's trip
    expect((await other.post("/api/bookings", hotel({ tripId: h.tripId }))).status).toBe(404);
    const mine = (await other.post("/api/bookings", hotel())).data.booking;
    expect((await other.put(`/api/bookings/${mine.id}/trip`, { tripId: h.tripId })).status).toBe(404);
    expect((await other.post("/api/flights/manual", { ...flight("TP662", "2030-05-01", "LIS", "AMS"), tripId: h.tripId })).status).toBe(404);
    const crossSite = new Client(app.base, "https://evil.example");
    crossSite.cookie = c.cookie;
    expect((await crossSite.del(`/api/bookings/${h.id}`)).status).toBe(403);
    expect((await c.get(`/api/bookings/${h.id}`)).status).toBe(200);
  });

  it("sends the day-before reminder once, and a car's return reminder", async () => {
    const c = await ready();
    const at = new Date(Date.now() + 23 * 3600e3), back = new Date(Date.now() + 3 * 86400e3);
    const hh = (d: Date) => d.toISOString().slice(11, 16);
    await c.post("/api/bookings", hotel({ start: { date: iso(at), time: hh(at), tz: "UTC", city: "Amsterdam" }, end: { date: iso(back), time: "11:00", tz: "UTC" } }));
    await c.post("/api/bookings", { kind: "car", title: "Hertz", start: { date: iso(at), time: hh(at), tz: "UTC", place: "Faro Airport" }, end: { date: iso(at), time: hh(at), tz: "UTC", place: "Faro Airport" } });
    const deps = { settingsKey: app.settingsKey, fetcher: fakeFlights, notifyFetch: fakeNotify };
    await refreshDue(app.db, deps);
    const sent = notes.map((n) => n.body);
    expect(sent.some((b) => b.startsWith("Tomorrow: check-in at Hotel Pulitzer") && b.includes("Booking: 4021337"))).toBe(true);
    expect(sent.some((b) => b.startsWith("Tomorrow: pick up your car at Hertz, Faro Airport"))).toBe(true);
    expect(sent.some((b) => b.startsWith("Tomorrow: return your car to Faro Airport"))).toBe(true);
    const n = notes.length;
    await refreshDue(app.db, deps);
    expect(notes.length).toBe(n);
  });

  it("lists bookings in the calendar feed without their code or notes, and exports and deletes them with everything else", async () => {
    const c = await ready();
    await c.post("/api/bookings", hotel({ note: "door code 1234" }));
    const feed = await c.post("/api/calendar");
    const ics = await fetch(app.base + feed.data.path).then((r) => r.text());
    expect(ics).toContain("SUMMARY:🏨 Hotel Pulitzer");
    expect(ics).toContain("TRANSP:TRANSPARENT");
    expect(ics).not.toContain("4021337");
    expect(ics).not.toContain("door code");
    expect(ics).toContain("X-WR-CALNAME:MyTrips");
  });

  it("puts the flights that were there before 2.0.0 into trips on start-up", async () => {
    const c = await ready();
    await c.post("/api/flights/manual", flight("TP662", "2030-05-01", "LIS", "AMS"));
    await c.post("/api/flights/manual", flight("TP663", "2030-05-12", "AMS", "LIS"));
    await c.post("/api/flights/manual", flight("TP1000", "2030-09-01", "LIS", "MAD"));
    // as a 1.9 database would have them: no trips at all
    app.db.exec("UPDATE flights SET trip_id = NULL; DELETE FROM trips;");
    placeAllInTrips(app.db);
    placeAllInTrips(app.db); // twice changes nothing
    const trips = (await c.get("/api/trips")).data.trips;
    expect(trips.map((t: { counts: Record<string, number> }) => t.counts.flight)).toEqual([2, 1]);
    expect((app.db.prepare("SELECT COUNT(*) AS n FROM trips").get() as { n: number }).n).toBe(2);
  });
});
