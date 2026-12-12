import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fold, flightsCalendar, icsText } from "../server/src/flights/ics.js";
import type { FlightRow } from "../server/src/flights/store.js";
import { addPerson, Client, setUp, startApp, type TestApp } from "./helpers.js";

let app: TestApp;
beforeEach(async () => { app = await startApp(); });
afterEach(async () => { await app.close(); });

const manual = { number: "TP 1351", date: "2030-07-10", from: "LIS", to: "AMS", departs: "06:10", arrives: "10:05", depOffset: 60, arrOffset: 120 };
const tokenOf = (path: string) => new URL(path, "http://x").searchParams.get("k")!;

describe("calendar feed", () => {
  it("makes a private address that lists only the owner's flights, without seat, booking reference or notes", async () => {
    const { client } = await setUp(app);
    const f = await client.post("/api/flights/manual", manual);
    await client.req("PATCH", `/api/flights/${f.data.flight.id}`, { json: { seat: "12A", bookingRef: "ABC123", note: "window please" } });
    expect((await client.get("/api/calendar")).data.on).toBe(false);
    const made = await client.post("/api/calendar");
    expect(made.status).toBe(201);
    expect(made.data.path).toMatch(/^\/api\/public\/calendar\.ics\?k=[A-Za-z0-9_-]{43}$/);
    // stored hashed and encrypted: the token itself is nowhere in the database in the clear
    expect(JSON.stringify(app.db.prepare("SELECT * FROM calendar_feeds").all())).not.toContain(tokenOf(made.data.path));
    // and its owner sees the same address again later
    expect((await client.get("/api/calendar")).data.path).toBe(made.data.path);

    const anon = new Client(app.base, null); // a calendar server: no cookie, no Origin
    const r = await anon.get(made.data.path);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toContain("text/calendar");
    expect(r.text).toContain("BEGIN:VCALENDAR");
    expect(r.text).toContain(`UID:${f.data.flight.id}@myflights`);
    expect(r.text).toContain("DTSTART:20300710T051000Z");
    expect(r.text).toContain("DTEND:20300710T080500Z");
    expect(r.text).toContain("TP1351");
    for (const secret of ["12A", "ABC123", "window"]) expect(r.text).not.toContain(secret);
    expect(r.text.split("\r\n").every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
    expect((await client.get("/api/calendar")).data).toMatchObject({ on: true });
    expect((await client.get("/api/calendar")).data.lastUsedAt).toBeTypeOf("number");

    // someone else's flights never show
    const other = await addPerson(app, client);
    await other.client.post("/api/flights/manual", { ...manual, number: "KL 1001" });
    // nor their address: each person only ever sees their own
    expect((await other.client.get("/api/calendar")).data).toMatchObject({ on: false, path: null });
    expect((await anon.get(made.data.path)).text).not.toContain("KL1001");
  });

  it("refuses wrong, malformed and revoked addresses with 404, and a new address replaces the old one", async () => {
    const { client } = await setUp(app);
    const anon = new Client(app.base, null);
    expect((await anon.get("/api/public/calendar.ics")).status).toBe(404);
    expect((await anon.get("/api/public/calendar.ics?k=short")).status).toBe(404);
    expect((await anon.get(`/api/public/calendar.ics?k=${"A".repeat(43)}`)).status).toBe(404);
    const first = (await client.post("/api/calendar")).data.path;
    const second = (await client.post("/api/calendar")).data.path;
    expect((await anon.get(first)).status).toBe(404);
    expect((await anon.get(second)).status).toBe(200);
    expect((await client.del("/api/calendar")).status).toBe(200);
    expect((await anon.get(second)).status).toBe(404);
    expect((await client.get("/api/calendar")).data).toMatchObject({ on: false, path: null });
  });

  it("an address made before 1.3.2 (hash only) keeps working but isn't shown", async () => {
    const { client } = await setUp(app);
    const path = (await client.post("/api/calendar")).data.path;
    app.db.prepare("UPDATE calendar_feeds SET token_enc = NULL").run();
    expect((await client.get("/api/calendar")).data).toMatchObject({ on: true, path: null });
    expect((await new Client(app.base, null).get(path)).status).toBe(200);
  });

  it("stops when the owner's account is turned off", async () => {
    const { client } = await setUp(app);
    const other = await addPerson(app, client);
    const path = (await other.client.post("/api/calendar")).data.path;
    const anon = new Client(app.base, null);
    expect((await anon.get(path)).status).toBe(200);
    app.db.prepare("UPDATE users SET status = 'disabled' WHERE id = ?").run(other.id);
    expect((await anon.get(path)).status).toBe(404);
  });

  it("managing the address needs a session; making one needs a recent password; only GET reads the feed", async () => {
    const { client } = await setUp(app);
    const anon = new Client(app.base);
    expect((await anon.get("/api/calendar")).status).toBe(401);
    expect((await anon.post("/api/calendar")).status).toBe(401);
    expect((await anon.del("/api/calendar")).status).toBe(401);
    const path = (await client.post("/api/calendar")).data.path;
    expect((await anon.post(path)).status).toBe(401);
    app.db.prepare("UPDATE sessions SET reauth_at = ?").run(Date.now() - 6 * 60 * 1000);
    const r = await client.post("/api/calendar");
    expect(r.status).toBe(401);
    expect(r.data.error).toBe("reauth");
  });

  it("is rate-limited per address", async () => {
    await setUp(app);
    const anon = new Client(app.base, null);
    let last = 0;
    for (let i = 0; i < 61; i++) last = (await anon.get("/api/public/calendar.ics?k=x")).status;
    expect(last).toBe(429);
  });
});

describe("iCalendar text", () => {
  it("escapes text so it can't add lines or properties", () => {
    expect(icsText("a,b;c\\d\ne\rEND:VCALENDAR")).toBe("a\\,b\\;c\\\\d\\ne END:VCALENDAR");
  });
  it("folds long lines at 75 bytes without splitting characters", () => {
    const folded = fold("DESCRIPTION:" + "é".repeat(80));
    for (const l of folded.split("\r\n")) expect(Buffer.byteLength(l)).toBeLessThanOrEqual(75);
    expect(folded.split("\r\n ").join("")).toBe("DESCRIPTION:" + "é".repeat(80));
  });
  it("marks cancelled flights and writes Portuguese", () => {
    const f = { id: "x", number: "TP1", flight_date: "2030-01-02", airline: "", status: "Canceled", dep_iata: "LIS", dep_city: "Lisboa", dep_name: "", arr_iata: "OPO", arr_city: "Porto", arr_name: "",
      sched_dep: null, rev_dep: null, act_dep: null, sched_arr: null, rev_arr: null, act_arr: null, dep_offset: null, arr_offset: null, dep_terminal: "", dep_gate: "", dep_checkin: "", arr_terminal: "", baggage: "", aircraft: "", updated_at: 0 } as unknown as FlightRow;
    const ics = flightsCalendar([f], "pt", 0);
    expect(ics).toContain("STATUS:CANCELLED");
    expect(ics).toContain("Cancelado");
    expect(ics).toContain("DTSTART;VALUE=DATE:20300102");
    expect(ics).toContain("DTEND;VALUE=DATE:20300103");
  });
});
