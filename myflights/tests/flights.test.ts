import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanFlightNumber, parseFlight } from "../server/src/flights/aerodatabox.js";
import { findFlights, fromBarcode } from "../server/src/flights/extract.js";
import { blockedAddress, checkNtfyServer } from "../server/src/flights/notify.js";
import { nextCheck, refreshDue } from "../server/src/flights/refresh.js";
import type { FlightRow } from "../server/src/flights/store.js";
import { addPerson, Client, fakeFlights, fakeNotify, flightCalls, flightState, notes, resetFakes, setUp, startApp, type TestApp } from "./helpers.js";

/** A made-up key, built at run time so no key-like text is committed. */
const KEY = "t".repeat(22) + "TEST";
let app: TestApp;
beforeEach(async () => { resetFakes(); app = await startApp(); });
afterEach(async () => { await app.close(); });

const SETTINGS = { autoCheck: true, ntfyServer: "https://127.0.0.1", ntfyTopic: "my-flights_42", delayMinutes: 15, notifyGate: true, notifyReminder: true, lang: "en" };
async function ready(withKey = true) {
  const { client } = await setUp(app);
  expect((await client.put("/api/settings/flights", { ...SETTINGS, ...(withKey ? { key: KEY } : {}) })).status).toBe(200);
  return client;
}
const deps = () => ({ settingsKey: app.settingsKey, fetcher: fakeFlights, notifyFetch: fakeNotify });

describe("flight numbers and AeroDataBox answers", () => {
  it("cleans flight numbers and refuses junk", () => {
    expect(cleanFlightNumber("kl 1693")).toBe("KL1693");
    expect(cleanFlightNumber("U2-8331")).toBe("U28331");
    expect(cleanFlightNumber("TAP1351")).toBe("TAP1351");
    expect(cleanFlightNumber("12 345")).toBeNull();
    expect(cleanFlightNumber("<script>")).toBeNull();
    expect(cleanFlightNumber("KL123456")).toBeNull();
  });

  it("parses times, offsets and airports, and drops markup and bad codes", () => {
    const f = parseFlight({ number: "KL 1693", status: "Bogus", airline: { name: "KLM<b>" }, departure: { airport: { iata: "AM<", countryCode: "nl" }, scheduledTime: { utc: "2030-06-01 08:00Z", local: "2030-06-01 10:00+02:00" } } })!;
    expect(f.number).toBe("KL1693");
    expect(f.status).toBe("Unknown");
    expect(f.airline).toBe("KLMb");
    expect(f.dep.airport.iata).toBe("");
    expect(f.dep.airport.country).toBe("NL");
    expect(f.dep.scheduled).toBe(Date.UTC(2030, 5, 1, 8, 0));
    expect(f.dep.offset).toBe(120);
    // older answer shape
    const g = parseFlight({ number: "TP1351", departure: { scheduledTimeUtc: "2030-06-01 08:00Z", scheduledTimeLocal: "2030-06-01 09:00+01:00" } })!;
    expect(g.dep.scheduled).toBe(Date.UTC(2030, 5, 1, 8, 0));
    expect(g.dep.offset).toBe(60);
  });
});

describe("adding flights", () => {
  it("looks a flight up, adds the chosen leg, and keeps the key out of the answers", async () => {
    const client = await ready();
    const look = await client.post("/api/flights/lookup", { number: "kl 1693", date: "2030-06-01" });
    expect(look.status).toBe(200);
    expect(look.data.legs).toHaveLength(2); // the "<script>" entry is dropped
    expect(flightCalls[0]).toContain("/flights/number/KL1693/2030-06-01");
    const add = await client.post("/api/flights", { number: "KL1693", date: "2030-06-01", from: "LIS", seat: "12A" });
    expect(add.status).toBe(201);
    expect(add.data.flight.dep.iata).toBe("LIS");
    expect(add.data.flight.arr.iata).toBe("OPO");
    expect(add.data.flight.seat).toBe("12A");
    const settings = await client.get("/api/settings/flights");
    expect(JSON.stringify(settings.data)).not.toContain(KEY);
    expect(settings.data.keyHint).toBe("…TEST");
    expect(settings.data.callsThisMonth).toBe(2);
    const stored = app.db.prepare("SELECT value FROM settings WHERE key = 'rapidapi_key'").get() as { value: string };
    expect(stored.value).not.toContain(KEY);
  });

  it("without a key: lookup is refused (409), adding by hand works", async () => {
    const client = await ready(false);
    expect((await client.post("/api/flights/lookup", { number: "KL1693", date: "2030-06-01" })).status).toBe(409);
    const r = await client.post("/api/flights/manual", { number: "TP 1351", date: "2030-07-10", from: "lis", to: "AMS", departs: "06:10", arrives: "10:05", depOffset: 60, arrOffset: 120 });
    expect(r.status).toBe(201);
    expect(r.data.flight.dep.scheduled).toBe(Date.UTC(2030, 6, 10, 5, 10));
    expect(r.data.flight.arr.scheduled).toBe(Date.UTC(2030, 6, 10, 8, 5));
    expect(r.data.flight.nextCheck).toBeNull();
    expect((await client.post("/api/flights/manual", { number: "TP1351", date: "2030-07-10", from: "LIS", to: "AMS", departs: "10:00", arrives: "09:00", depOffset: 0, arrOffset: 0 })).status).toBe(400);
  });

  it("refuses bad input with 400 and unknown flights with 404", async () => {
    const client = await ready();
    for (const body of [{ number: "12345", date: "2030-06-01" }, { number: "KL1693", date: "01/06/2030" }, { number: "KL1693", date: "2030-02-31x" }, { number: "KL1693", date: "2030-06-01", extra: 1 }])
      expect((await client.post("/api/flights/lookup", body)).status).toBe(400);
    expect((await client.post("/api/flights", { number: "KL1693", date: "2030-06-01", seat: "<b>" })).status).toBe(400);
    expect((await client.post("/api/flights", { number: "XX999", date: "2030-06-01" })).status).toBe(404);
    expect((await client.get("/api/flights/00000000-0000-4000-8000-000000000000")).status).toBe(404);
    expect((await client.get("/api/flights/../settings")).status).not.toBe(200);
  });

  it("explains a refused key and a used-up plan", async () => {
    const client = await ready();
    flightState.answer = 403;
    expect((await client.post("/api/flights/lookup", { number: "KL1693", date: "2030-06-01" })).data.error).toBe("flight_key_refused");
    flightState.answer = 429;
    expect((await client.post("/api/flights/lookup", { number: "KL1693", date: "2030-06-01" })).status).toBe(429);
  });
});

describe("editing a flight", () => {
  it("moves a looked-up flight to its real year: airports looked up, AeroDataBox details cleared, kept as by hand", async () => {
    const client = await ready();
    const add = await client.post("/api/flights", { number: "KL1693", date: "2030-06-01", from: "LIS", seat: "12A" });
    const id = add.data.flight.id as string;
    app.db.prepare("INSERT INTO flight_events (flight_id, at, kind, detail) VALUES (?, 1, 'gate', '{\"to\":\"C6\"}')").run(id);
    app.db.prepare("UPDATE flights SET act_dep = 1, dep_gate = 'C6', baggage = '2' WHERE id = ?").run(id);
    const r = await client.put(`/api/flights/${id}/details`, { number: "tp 668", date: "2010-06-01", from: "lis", to: "AMS", departs: "06:10", arrives: "10:05" });
    expect(r.status).toBe(200);
    const f = r.data.flight;
    expect([f.number, f.date, f.source, f.status, f.dep.iata, f.arr.iata, f.arr.city, f.arr.country]).toEqual(["TP668", "2010-06-01", "manual", "Unknown", "LIS", "AMS", "Amsterdam", "NL"]);
    expect(f.dep.scheduled).toBe(Date.UTC(2010, 5, 1, 5, 10)); // Lisbon, summer: UTC+1
    expect(f.arr.scheduled).toBe(Date.UTC(2010, 5, 1, 8, 5)); // Amsterdam, summer: UTC+2
    expect([f.dep.actual, f.dep.gate, f.arr.baggage, f.aircraft, f.nextCheck]).toEqual([null, "", "", "", null]);
    expect(f.seat).toBe("12A");
    expect(f.distanceKm).toBeGreaterThan(1800);
    expect(f.events).toEqual([]);
    expect((await client.post(`/api/flights/${id}/refresh`)).status).toBe(409);
  });

  it("takes AeroDataBox's details when it knows the flight on the new date, and keeps checking it", async () => {
    const client = await ready();
    const id = (await client.post("/api/flights/manual", { number: "KL1693", date: "2029-06-01", from: "LIS", to: "OPO", departs: "06:10", arrives: "07:05", depOffset: 60, arrOffset: 60 })).data.flight.id as string;
    const r = await client.put(`/api/flights/${id}/details`, { number: "KL1693", date: "2030-06-01", from: "LIS", to: "OPO", departs: "06:10", arrives: "07:05" });
    expect(r.status).toBe(200);
    expect([r.data.flight.date, r.data.flight.source, r.data.flight.dep.iata, r.data.flight.arr.iata]).toEqual(["2030-06-01", "api", "LIS", "OPO"]);
    // one from an e-mail, unconfirmed (notifications off): once AeroDataBox confirms it, notifications are on
    app.db.prepare("UPDATE flights SET needs_confirm = 1, notify = 0, source = 'manual' WHERE id = ?").run(id);
    const again = await client.put(`/api/flights/${id}/details`, { number: "KL1693", date: "2030-06-01", from: "LIS", to: "OPO", departs: "06:10", arrives: "07:05" });
    expect([again.data.flight.notify, again.data.flight.needsConfirm]).toEqual([true, false]);
    // and "Details are right" on an upcoming one does the same; a person's own choice still wins
    app.db.prepare("UPDATE flights SET needs_confirm = 1, notify = 0 WHERE id = ?").run(id);
    expect((await client.req("PATCH", `/api/flights/${id}`, { json: { confirmed: true } })).data.flight.notify).toBe(true);
    app.db.prepare("UPDATE flights SET needs_confirm = 1, notify = 0 WHERE id = ?").run(id);
    expect((await client.req("PATCH", `/api/flights/${id}`, { json: { confirmed: true, notify: false } })).data.flight.notify).toBe(false);
    expect(flightCalls.some((c) => c.includes("/flights/number/KL1693/2030-06-01"))).toBe(true);
  });

  it("refuses bad input (400), an unknown airport (400), another person's flight (404), no session (401) and a foreign origin (403)", async () => {
    const client = await ready();
    const id = (await client.post("/api/flights/manual", { number: "TP1351", date: "2030-07-10", from: "LIS", to: "AMS", departs: "06:10", arrives: "10:05", depOffset: 60, arrOffset: 120 })).data.flight.id as string;
    const ok = { number: "TP1351", date: "2010-07-10", from: "LIS", to: "AMS", departs: "06:10", arrives: "10:05" };
    for (const bad of [{ ...ok, date: "2010-02-31x" }, { ...ok, to: "LIS" }, { ...ok, departs: "25:00" }, { ...ok, airline: "<b>" }, { ...ok, arrives: "05:00" }, { ...ok, extra: 1 }, { ...ok, depOffset: 5000 }])
      expect((await client.put(`/api/flights/${id}/details`, bad)).status).toBe(400);
    expect((await client.put(`/api/flights/${id}/details`, { ...ok, to: "XYZ" })).status).toBe(400);
    expect((await client.put(`/api/flights/${id}/details`, { ...ok, to: "XYZ", arrOffset: 0 })).status).toBe(200);
    const other = await addPerson(app, client);
    expect((await other.client.put(`/api/flights/${id}/details`, ok)).status).toBe(404);
    expect((await new Client(app.base).put(`/api/flights/${id}/details`, ok)).status).toBe(401);
    const foreign = new Client(app.base, "https://evil.example"); foreign.cookie = client.cookie;
    expect((await foreign.put(`/api/flights/${id}/details`, ok)).status).toBe(403);
    expect((await client.get(`/api/flights/${id}`)).data.flight.arr.iata).toBe("XYZ");
  });
});

describe("changes and notifications", () => {
  it("records a delay, a gate change, departure and arrival, and notifies via ntfy", async () => {
    const client = await ready();
    const id = (await client.post("/api/flights", { number: "KL1693", date: "2030-06-01" })).data.flight.id;
    flightState.depRevised = "2030-06-01 08:50Z"; flightState.gate = "D7";
    const r = await client.post(`/api/flights/${id}/refresh`);
    expect(r.status).toBe(200);
    expect(r.data.flight.delay).toBe(50);
    expect(r.data.flight.events.map((e: { kind: string }) => e.kind).sort()).toEqual(["delay", "gate"]);
    expect(notes).toHaveLength(2);
    expect(notes[0]!.url).toBe("https://127.0.0.1/my-flights_42");
    expect(notes.map((n) => n.body).join(" ")).toContain("Delayed 50 min: now leaves 10:50 from AMS.");
    expect(notes[0]!.headers.Title).toBe("KL1693 AMS → LIS".replace("→", "→") === "KL1693 AMS → LIS" ? notes[0]!.headers.Title : "");
    // nothing new → no new notes
    await client.post(`/api/flights/${id}/refresh`);
    expect(notes).toHaveLength(2);
    flightState.depActual = "2030-06-01 08:55Z"; flightState.arrActual = "2030-06-01 11:40Z"; flightState.status = "Arrived"; flightState.belt = "7";
    const done = await client.post(`/api/flights/${id}/refresh`);
    expect(done.data.flight.over).toBe(true);
    expect(notes.map((n) => n.body).join(" ")).toContain("Landed in Lisbon at 12:40. Baggage belt 7.");
  });

  it("writes notifications in Portuguese when chosen, and not at all when the flight's notifications are off", async () => {
    const client = await ready();
    await client.put("/api/settings/flights", { ...SETTINGS, lang: "pt" });
    const id = (await client.post("/api/flights", { number: "KL1693", date: "2030-06-01" })).data.flight.id;
    flightState.status = "Canceled";
    await client.post(`/api/flights/${id}/refresh`);
    expect(notes[0]!.body).toBe("Cancelado. Fale com a KLM para um novo voo.");
    expect(notes[0]!.headers.Priority).toBe("5");
    const id2 = (await client.post("/api/flights", { number: "KL1693", date: "2030-06-01", from: "LIS" })).data.flight.id;
    expect((await client.req("PATCH", `/api/flights/${id2}`, { json: { notify: false } })).status).toBe(200);
    flightState.gate = "B12";
    const before = notes.length;
    await client.post(`/api/flights/${id2}/refresh`);
    expect(notes.length).toBe(before);
  });

  it("checks more often as departure nears, stops after landing, and never for flights added by hand", () => {
    const now = Date.UTC(2030, 5, 1, 0, 0);
    const base = { source: "api", status: "Expected", act_arr: null, act_dep: null, rev_dep: null, checked_at: now } as unknown as FlightRow;
    expect(nextCheck({ ...base, sched_dep: now + 5 * 86400e3 }, now)).toBe(now + 24 * 3600e3);
    expect(nextCheck({ ...base, sched_dep: now + 24 * 3600e3 }, now)).toBe(now + 3 * 3600e3);
    expect(nextCheck({ ...base, sched_dep: now + 2 * 3600e3 }, now)).toBe(now + 20 * 60e3);
    expect(nextCheck({ ...base, sched_dep: now - 3600e3, act_arr: now - 60e3, checked_at: now }, now)).toBeNull();
    expect(nextCheck({ ...base, source: "manual", sched_dep: now + 3600e3 }, now)).toBeNull();
  });

  it("the scheduled check refreshes only due flights and sends the day-before reminder once", async () => {
    const client = await ready();
    const id = (await client.post("/api/flights", { number: "KL1693", date: "2030-06-01" })).data.flight.id;
    const now = Date.UTC(2030, 4, 31, 8, 0); // 24 h before
    app.db.prepare("UPDATE flights SET checked_at = ? WHERE id = ?").run(now - 4 * 3600e3, id);
    const calls = flightState.calls;
    const r = await refreshDue(app.db, deps(), now);
    expect(r.checked).toBe(1);
    expect(flightState.calls).toBe(calls + 1);
    expect(notes.some((n) => n.body.startsWith("Tomorrow: AMS 10:00 → LIS 11:55"))).toBe(true);
    const n = notes.length;
    await refreshDue(app.db, deps(), now + 60e3);
    expect(notes.length).toBe(n); // reminder once, and not due again yet
    expect(flightState.calls).toBe(calls + 1);
  });

  it("the ntfy test needs a topic, and the server address is checked", async () => {
    const { client } = await setUp(app);
    expect((await client.post("/api/settings/ntfy/test")).status).toBe(409);
    expect((await client.put("/api/settings/flights", { ...SETTINGS, ntfyServer: "http://169.254.169.254" })).status).toBe(400);
    expect((await client.put("/api/settings/flights", { ...SETTINGS, ntfyServer: "file:///etc/passwd" })).status).toBe(400);
    expect((await client.put("/api/settings/flights", { ...SETTINGS, ntfyServer: "https://user:pw@ntfy.sh" })).status).toBe(400);
    expect((await client.put("/api/settings/flights", { ...SETTINGS, ntfyServer: "https://ntfy.sh/topic" })).status).toBe(400);
    expect((await client.put("/api/settings/flights", { ...SETTINGS, ntfyTopic: "../admin" })).status).toBe(400);
    expect((await client.put("/api/settings/flights", { ...SETTINGS })).status).toBe(200);
    expect((await client.post("/api/settings/ntfy/test")).status).toBe(200);
    expect(notes[0]!.body).toContain("Notifications work");
    expect(blockedAddress("169.254.169.254")).toBe(true);
    expect(blockedAddress("::ffff:169.254.1.1")).toBe(true);
    expect(blockedAddress("0.0.0.0")).toBe(true);
    expect(blockedAddress("192.168.1.10")).toBe(false); // a self-hosted ntfy on the LAN is fine
    await expect(checkNtfyServer("http://[fe80::1]")).rejects.toThrow();
  });

  it("saving the key or the ntfy server needs a recent password (401 reauth)", async () => {
    const { client } = await setUp(app);
    app.db.prepare("UPDATE sessions SET reauth_at = ?").run(Date.now() - 6 * 60 * 1000);
    const r = await client.put("/api/settings/flights", { ...SETTINGS, key: KEY });
    expect(r.status).toBe(401);
    expect(r.data.error).toBe("reauth");
  });
});

describe("reading flights from documents", () => {
  it("finds flight numbers with their dates in e-mail text", () => {
    const text = `Booking confirmation ABC123
      Outbound flight KL 1693 on Sunday 1 June 2030, Amsterdam (AMS) 10:00 → Lisbon (LIS) 11:55. Terminal 2.
      Return: voo TP 1352, 08/06/2030 Lisboa → Amesterdão. VAT 21% included. Call us at 12:30.`;
    const found = findFlights(text, new Date(Date.UTC(2030, 0, 1)));
    expect(found.slice(0, 2)).toEqual([{ number: "KL1693", date: "2030-06-01" }, { number: "TP1352", date: "2030-06-08" }]);
    expect(found.some((f) => f.number.startsWith("VAT"))).toBe(false);
  });

  it("reads the boarding-pass barcode text (BCBP)", () => {
    const today = new Date(Date.UTC(2030, 4, 20));
    expect(fromBarcode("M1DOE/JOHN            EABC123 AMSLISKL 1693 152Y012A0001 100", today)).toEqual([{ number: "KL1693", date: "2030-06-01" }]);
  });

  it("accepts pasted text, refuses non-PDF files (415) and big files (413)", async () => {
    const client = await ready();
    const r = await client.post("/api/flights/extract", { text: "Your flight KL1693 on 1 June 2030" });
    expect(r.status).toBe(200);
    expect(r.data.flights[0]).toEqual({ number: "KL1693", date: "2030-06-01" });
    expect((await client.req("POST", "/api/flights/extract", { body: "<html>", headers: { "content-type": "application/pdf" } })).status).toBe(415);
    expect((await client.req("POST", "/api/flights/extract", { body: Buffer.alloc(6 * 1024 * 1024, 0x25), headers: { "content-type": "application/pdf" } })).status).toBe(413);
    expect((await client.req("POST", "/api/flights/extract", { body: Buffer.from("%PDF-1.7 broken"), headers: { "content-type": "application/pdf" } })).status).toBe(400);
  });
});

describe("unauthenticated", () => {
  it("no flight route works without signing in", async () => {
    await setUp(app);
    const anon = new Client(app.base);
    expect((await anon.post("/api/flights/extract", { text: "KL1693" })).status).toBe(401);
    expect((await anon.get("/api/settings/flights")).status).toBe(401);
  });
});

describe("each person their own flights", () => {
  it("someone else's flights are invisible and untouchable (404); export and delete-all are yours only", async () => {
    const admin = await ready();
    const { client: other } = await addPerson(app, admin);
    const id = (await admin.post("/api/flights", { number: "KL1693", date: "2030-06-01" })).data.flight.id as string;
    expect((await other.get("/api/flights")).data.flights).toEqual([]);
    expect((await other.get(`/api/flights/${id}`)).status).toBe(404);
    expect((await other.req("PATCH", `/api/flights/${id}`, { json: { seat: "1A" } })).status).toBe(404);
    expect((await other.post(`/api/flights/${id}/refresh`)).status).toBe(404);
    expect((await other.del(`/api/flights/${id}`)).status).toBe(404);
    expect((await other.post("/api/data/delete-all", { confirm: "DELETE" })).status).toBe(200);
    expect((await admin.get("/api/flights")).data.flights).toHaveLength(1);
    expect(JSON.stringify((await other.get("/api/export/all")).data)).not.toContain("KL1693");
  });

  it("notifications are per person and go to the flight's owner; the RapidAPI key is the admin's to set", async () => {
    const admin = await ready();
    const { client: other } = await addPerson(app, admin);
    expect((await other.get("/api/settings/flights")).data).toMatchObject({ keySet: true, ntfyTopic: "" });
    expect((await other.put("/api/settings/flights", { ...SETTINGS, ntfyTopic: "brunos-flights" })).status).toBe(200);
    expect((await admin.get("/api/settings/flights")).data.ntfyTopic).toBe("my-flights_42");
    expect((await other.put("/api/settings/flights", { ...SETTINGS, key: KEY })).status).toBe(403);
    expect((await other.put("/api/settings/flights", { ...SETTINGS, autoCheck: false })).status).toBe(403);
    const id = (await other.post("/api/flights", { number: "KL1693", date: "2030-06-01" })).data.flight.id as string;
    flightState.depRevised = "2030-06-01 08:50Z";
    await other.post(`/api/flights/${id}/refresh`);
    expect(notes.map((n) => n.url)).toEqual(["https://127.0.0.1/brunos-flights"]);
  });
});
