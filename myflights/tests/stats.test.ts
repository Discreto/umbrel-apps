import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { computeStats, distanceOf, greatCircleKm, realDelay } from "../server/src/flights/stats.js";
import type { FlightRow } from "../server/src/flights/store.js";
import { addPerson, Client, resetFakes, setUp, startApp, type TestApp } from "./helpers.js";

const H = 3600e3, NOW = Date.UTC(2026, 11, 12, 12);
const AP = {
  LIS: { name: "Lisbon", city: "Lisbon", country: "PT", lat: 38.77, lon: -9.13, offset: 0 },
  AMS: { name: "Schiphol", city: "Amsterdam", country: "NL", lat: 52.31, lon: 4.76, offset: 60 },
  OPO: { name: "Porto", city: "Porto", country: "PT", lat: 41.24, lon: -8.68, offset: 0 },
  JFK: { name: "John F. Kennedy", city: "New York", country: "US", lat: 40.64, lon: -73.78, offset: -300 },
} as const;
let n = 0;
/** A stored flight from `from` to `to` leaving at `dep` (UTC ms) and taking `hours`. */
function row(from: keyof typeof AP, to: keyof typeof AP, dep: number, hours: number, extra: Partial<FlightRow> = {}): FlightRow {
  const a = AP[from], b = AP[to];
  return {
    id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, number: `TP${100 + n}`, flight_date: new Date(dep).toISOString().slice(0, 10),
    airline: "TAP Air Portugal", airline_iata: "TP", status: "Expected",
    dep_iata: from, dep_name: a.name, dep_city: a.city, dep_country: a.country, dep_lat: a.lat, dep_lon: a.lon, dep_offset: a.offset,
    arr_iata: to, arr_name: b.name, arr_city: b.city, arr_country: b.country, arr_lat: b.lat, arr_lon: b.lon, arr_offset: b.offset,
    sched_dep: dep, rev_dep: null, act_dep: null, sched_arr: dep + hours * H, rev_arr: null, act_arr: null,
    dep_terminal: "", dep_gate: "", dep_checkin: "", arr_terminal: "", arr_gate: "", baggage: "",
    aircraft: "Airbus A320", distance_km: null, seat: "", booking_ref: "", note: "", notify: 1, source: "api",
    last_error: "", checked_at: null, created_at: 0, updated_at: 0, owner_id: null, needs_confirm: 0, email_import_id: null, trip_id: null, ...extra,
  };
}

describe("statistics from stored flights", () => {
  const flights = [
    // 2024: LIS→AMS on time, AMS→LIS 40 min late at arrival
    row("LIS", "AMS", Date.UTC(2024, 4, 3, 6, 10), 2.75, { status: "Arrived", act_dep: Date.UTC(2024, 4, 3, 6, 15), act_arr: Date.UTC(2024, 4, 3, 9, 0), distance_km: 1846 }),
    row("AMS", "LIS", Date.UTC(2024, 4, 10, 18), 3, { status: "Arrived", act_dep: Date.UTC(2024, 4, 10, 18, 30), act_arr: Date.UTC(2024, 4, 10, 21, 40), airline: "KLM", airline_iata: "KL", aircraft: "Embraer 195 E2" }),
    // 2026: a cancelled one, one without real times, and a long one still to come
    row("LIS", "OPO", Date.UTC(2026, 1, 1, 9), 1, { status: "Canceled" }),
    row("OPO", "LIS", Date.UTC(2026, 1, 2, 9), 1, { status: "Unknown" }),
    row("LIS", "JFK", NOW + 30 * 24 * H, 8.5, { aircraft: "Airbus A330-900" }),
  ];

  it("counts totals without cancelled flights, and works out missing distances", () => {
    const s = computeStats(flights, { year: null, scope: "all", now: NOW });
    expect(s.years).toEqual([2027, 2026, 2024]);
    expect(s.totals.flights).toBe(4);
    expect(s.totals.past).toBe(3);
    expect(s.totals.upcoming).toBe(1);
    expect(s.totals.airports).toBe(4);
    expect(s.totals.countries).toBe(3);
    expect(s.totals.airlines).toBe(2);
    expect(s.totals.aircraft).toBe(3);
    expect(s.totals.kmBasis).toBe(4);
    // the stored distance is used when there is one
    expect(s.records.longest?.from).toBe("LIS");
    expect(s.records.longest?.to).toBe("JFK");
    expect(s.records.shortest?.from).toBe("OPO");
    expect(s.totals.minutes).toBe(165 + 190 + 60 + 510);
  });

  it("top lists merge both directions of a route", () => {
    const s = computeStats(flights, { year: null, scope: "all", now: NOW });
    expect(s.top.routes[0]).toMatchObject({ a: "AMS", b: "LIS", count: 2, aCity: "Amsterdam", bCity: "Lisbon" });
    expect(s.top.airports[0]).toMatchObject({ iata: "LIS", count: 4 });
    expect(s.top.countries[0]).toMatchObject({ code: "PT", count: 4 });
    expect(s.map.airports.every((a) => a.lat !== null)).toBe(true);
    expect(s.map.routes).toHaveLength(3);
  });

  it("punctuality uses real times only and counts cancellations", () => {
    const s = computeStats(flights, { year: null, scope: "all", now: NOW });
    expect(s.punctuality).toMatchObject({ basis: 2, onTime: 1, averageDelay: 23, cancelled: 1, diverted: 0 });
    expect(s.punctuality.worst).toMatchObject({ from: "AMS", to: "LIS", minutes: 40 });
  });

  it("filters by year and by past or upcoming", () => {
    const y2024 = computeStats(flights, { year: 2024, scope: "all", now: NOW });
    expect(y2024.totals.flights).toBe(2);
    expect(y2024.periods.unit).toBe("month");
    expect(y2024.periods.items).toHaveLength(12);
    expect(y2024.periods.items[4]).toEqual({ key: "2024-05", past: 2, upcoming: 0 });
    expect(y2024.records.busiestMonth).toEqual({ month: "2024-05", count: 2 });
    const upcoming = computeStats(flights, { year: null, scope: "upcoming", now: NOW });
    expect(upcoming.totals.flights).toBe(1);
    expect(upcoming.punctuality.basis).toBe(0);
    expect(computeStats(flights, { year: null, scope: "past", now: NOW }).totals.flights).toBe(3);
  });

  it("shows years when the flights span more than two years, months otherwise", () => {
    const all = computeStats(flights, { year: null, scope: "all", now: NOW });
    expect(all.periods.unit).toBe("year");
    // the busiest month is found across years too
    expect(all.records.busiestMonth).toEqual({ month: "2024-05", count: 2 });
    expect(all.periods.items.map((p) => p.key)).toEqual(["2024", "2025", "2026", "2027"]);
    const recent = computeStats(flights.slice(2), { year: null, scope: "all", now: NOW });
    expect(recent.periods.unit).toBe("month");
    // gaps are filled, so the months follow each other
    const keys = recent.periods.items.map((p) => p.key);
    expect(keys[0]).toBe("2026-02");
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual([...keys].sort());
  });

  it("picks the earliest morning departure in the airport's own time", () => {
    const s = computeStats(flights, { year: null, scope: "all", now: NOW });
    expect(s.records.earliest).toMatchObject({ from: "LIS", time: "06:10" });
    const late = computeStats([row("AMS", "LIS", Date.UTC(2024, 0, 1, 22, 50), 3), row("LIS", "OPO", Date.UTC(2024, 0, 2, 7), 1)], { year: null, scope: "all", now: NOW });
    // 23:50 in Amsterdam is not "early", nor is a 03:30 red-eye
    expect(late.records.earliest?.time).toBe("07:00");
    const redEye = computeStats([row("LIS", "OPO", Date.UTC(2024, 0, 2, 3, 30), 1), row("LIS", "OPO", Date.UTC(2024, 0, 3, 5, 45), 1)], { year: null, scope: "all", now: NOW });
    expect(redEye.records.earliest?.time).toBe("05:45");
  });

  it("is empty but well-formed without flights", () => {
    const s = computeStats([], { year: null, scope: "all", now: NOW });
    expect(s.totals.flights).toBe(0);
    expect(s.periods.items).toEqual([]);
    expect(s.records).toEqual({ longest: null, shortest: null, earliest: null, first: null, busiestMonth: null });
    expect(s.punctuality.averageDelay).toBeNull();
  });

  it("helpers: distance from coordinates and delays", () => {
    expect(Math.round(greatCircleKm(38.77, -9.13, 52.31, 4.76))).toBeGreaterThan(1800);
    expect(distanceOf(row("LIS", "AMS", NOW, 3, { dep_lat: null }))).toBeNull();
    expect(realDelay(row("LIS", "AMS", NOW, 3))).toBeNull();
    expect(realDelay(row("LIS", "AMS", NOW, 3, { act_dep: NOW + 10 * 60_000 }))).toBe(10);
  });
});

describe("GET /api/stats", () => {
  let app: TestApp;
  beforeEach(async () => { resetFakes(); app = await startApp(); });
  afterEach(async () => { await app.close(); });

  const insert = (owner: string, f: FlightRow) => app.db.prepare(`INSERT INTO flights (id, owner_id, number, flight_date, airline, status, dep_iata, dep_country, arr_iata, arr_country, sched_dep, sched_arr, distance_km, source, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', 0, 0)`).run(f.id, owner, f.number, f.flight_date, f.airline, f.status, f.dep_iata, f.dep_country, f.arr_iata, f.arr_country, f.sched_dep, f.sched_arr, 1000);

  it("needs a session (401)", async () => {
    expect((await new Client(app.base).get("/api/stats")).status).toBe(401);
  });

  it("counts only the signed-in person's flights", async () => {
    const { client: admin } = await setUp(app);
    const { client: other, id: otherId } = await addPerson(app, admin);
    const adminId = (app.db.prepare("SELECT id FROM users WHERE username = 'reviewer'").get() as { id: string }).id;
    insert(adminId, row("LIS", "AMS", Date.UTC(2024, 4, 3, 6), 3));
    insert(adminId, row("AMS", "LIS", Date.UTC(2024, 4, 9, 6), 3));
    insert(otherId, row("LIS", "JFK", Date.UTC(2025, 4, 3, 6), 8));
    const mine = await admin.get("/api/stats");
    expect(mine.status).toBe(200);
    expect(mine.data.totals).toMatchObject({ flights: 2, km: 2000, airports: 2 });
    expect(mine.data.years).toEqual([2024]);
    const theirs = await other.get("/api/stats?year=2025&scope=past");
    expect(theirs.data.totals).toMatchObject({ flights: 1, countries: 2 });
    expect(JSON.stringify(theirs.data)).not.toContain("AMS");
  });

  it("refuses malformed filters (400)", async () => {
    const { client } = await setUp(app);
    for (const q of ["year=20x4", "year=99999", "scope=everything", "year=1800", "extra=1", "year=2024&year=2025"]) expect((await client.get(`/api/stats?${q}`)).status, q).toBe(400);
    expect((await client.get("/api/stats?year=2024&scope=upcoming")).status).toBe(200);
  });
});
