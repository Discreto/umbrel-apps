import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { migrate } from "../server/src/db.js";
import { addEmailCost, costDate, findCost, parseAmount, readOldCosts } from "../server/src/expenses/email.js";
import { importNote } from "../server/src/flights/inbound.js";
import { saveSource } from "../server/src/flights/sources.js";
import { addPerson, Client, resetFakes, setUp, startApp, type TestApp } from "./helpers.js";

let app: TestApp;
beforeEach(async () => { resetFakes(); app = await startApp(); });
afterEach(async () => { await app.close(); });

const flight = (number: string, date: string, from: string, to: string) => ({ number, date, from, to, departs: "08:00", arrives: "11:00", depOffset: 60, arrOffset: 120 });
const hotel = { kind: "hotel", title: "Hotel Pulitzer", start: { date: "2030-05-01", time: "15:00", tz: "Europe/Amsterdam", city: "Amsterdam", country: "NL" }, end: { date: "2030-05-05", time: "11:00", tz: "Europe/Amsterdam" } };
const expense = (type: string, id: string, o: Record<string, unknown> = {}) => ({ on: { type, id }, category: "food", description: "Dinner", amount: 4250, currency: "EUR", date: "2030-05-02", ...o });

describe("the cost in an e-mail", () => {
  it.each([
    ["Total price: € 312.40", 31240, "EUR"],
    ["Base fare EUR 200.00\nTaxes EUR 112.40\nTotal: EUR 312.40", 31240, "EUR"],
    ["Subtotal € 280,00\nTotal de taxas € 32,40\nPreço total\n312,40 €", 31240, "EUR"],
    ["Totaalbedrag: € 1.234,50", 123450, "EUR"],
    ["Total amount paid (GBP) 1,234.50", 123450, "GBP"],
    ["Total price for 2 passengers: CHF 1'050.00", 105000, "CHF"],
    ["Total: JPY 24,500", 24500, "JPY"],
    ["Total 25.000 miles + € 84,30", 8430, "EUR"],
    ["Gesamtpreis 99,9 EUR", 9990, "EUR"],
    // KILROY: the "Total" row has "Taxes (included in price)" on the line under it, then the amounts
    ["Payment Discount(Included in the price) 4072 EUR\n358 EUR\n-119 EUR \n Total \n Taxes (included in price) 4430 EUR \n445 EUR", 443000, "EUR"],
  ])("reads %j", (text, amount, currency) => { expect(findCost(text)).toEqual({ amount, currency, confirm: false }); });

  it("asks to confirm when totals differ or the currency is just $", () => {
    expect(findCost("Total price: € 156.20 per person\nTotal price: € 312.40")).toEqual({ amount: 31240, currency: "EUR", confirm: true });
    expect(findCost("Total: $80.00")).toEqual({ amount: 8000, currency: "USD", confirm: true });
  });

  it("finds nothing without a total, a currency or a real one", () => {
    for (const t of ["Flight KL1693 on 1 June 2030", "Total: 312.40", "Seat upgrade € 20.00", "Subtotal € 20.00", "Sub-total € 20.00", "Total: ABC 20.00", "Total: € 0.00", "Total nights: 4", "Total taxes € 20.00", ""]) expect(findCost(t)).toBeNull();
    expect(parseAmount("9".repeat(12), "EUR")).toBeNull();
  });

  it("dates it when the booking was first sent, never after it arrived", () => {
    const at = Date.UTC(2030, 0, 15);
    expect(costDate("Date: 3 March 2029\nHello", undefined, at)).toBe("2029-03-03");
    expect(costDate("Hello", "2031-01-01T00:00:00Z", at)).toBe("2030-01-15");
  });
});

describe("expenses", () => {
  async function ready() {
    const { client: c } = await setUp(app);
    const out = (await c.post("/api/flights/manual", flight("TP662", "2030-05-01", "LIS", "AMS"))).data.flight;
    const back = (await c.post("/api/flights/manual", flight("TP663", "2030-05-05", "AMS", "LIS"))).data.flight;
    const h = (await c.post("/api/bookings", hotel)).data.booking;
    return { c, out, back, h, trip: out.tripId as string };
  }

  it("adds them to a trip, a flight and a booking, and totals each currency", async () => {
    const { c, out, h, trip } = await ready();
    expect((await c.post("/api/expenses", expense("trip", trip))).status).toBe(201);
    expect((await c.post("/api/expenses", expense("flight", out.id, { category: "flight", amount: 31240 }))).data.expense).toMatchObject({ tripId: trip, flightId: out.id, bookingId: null });
    expect((await c.post("/api/expenses", expense("booking", h.id, { category: "hotel", amount: 2000, currency: "GBP" }))).status).toBe(201);
    const t = (await c.get(`/api/trips/${trip}`)).data;
    expect(t.expenses).toHaveLength(3);
    expect(t.trip.spent).toEqual([{ currency: "EUR", amount: 35490 }, { currency: "GBP", amount: 2000 }]);
    expect(t.currency).toBe("GBP");
    expect((await c.get("/api/trips")).data.trips[0].spent).toHaveLength(2);
    expect((await c.get(`/api/flights/${out.id}/expenses`)).data.expenses).toHaveLength(1);
    expect((await c.get(`/api/bookings/${h.id}/expenses`)).data.expenses).toHaveLength(1);
  });

  it("edits and deletes one", async () => {
    const { c, h, trip } = await ready();
    const e = (await c.post("/api/expenses", expense("trip", trip))).data.expense;
    expect((await c.put(`/api/expenses/${e.id}`, expense("booking", h.id, { amount: 100, category: "hotel" }))).data.expense).toMatchObject({ amount: 100, bookingId: h.id, category: "hotel" });
    expect((await c.del(`/api/expenses/${e.id}`)).status).toBe(200);
    expect((await c.get(`/api/trips/${trip}`)).data.trip.spent).toEqual([]);
  });

  it("follows a moved booking, outlives a deleted one, and goes with its trip", async () => {
    const { c, out, back, h, trip } = await ready();
    const e = (await c.post("/api/expenses", expense("booking", h.id))).data.expense;
    const to = (await c.put(`/api/bookings/${h.id}/trip`, { tripId: "new" })).data.tripId;
    expect((await c.get(`/api/trips/${to}`)).data.expenses[0].id).toBe(e.id);
    expect((await c.del(`/api/bookings/${h.id}`)).status).toBe(200);
    // only the expense is left: the trip stays, dated by it
    const left = (await c.get(`/api/trips/${to}`)).data;
    expect(left).toMatchObject({ items: [], expenses: [{ id: e.id, bookingId: null }], trip: { start: Date.UTC(2030, 4, 2, 12) } });
    expect((await c.get("/api/trips")).data.trips).toHaveLength(2);
    expect((await c.del(`/api/trips/${to}`)).status).toBe(200);
    expect((app.db.prepare("SELECT COUNT(*) AS n FROM expenses").get() as { n: number }).n).toBe(0);
    await c.del(`/api/flights/${out.id}`); await c.del(`/api/flights/${back.id}`);
    expect((await c.get(`/api/trips/${trip}`)).status).toBe(404);
  });

  it("refuses bad input", async () => {
    const { c, trip } = await ready();
    for (const o of [{ amount: 0 }, { amount: -5 }, { amount: 1.5 }, { amount: "10" }, { amount: 1e12 }, { currency: "XYZ" }, { currency: "eur" }, { category: "bribes" }, { date: "2030-02-30" }, { description: "<b>x</b>" }, { extra: 1 }, { on: { type: "user", id: trip } }, { on: { type: "trip", id: "1" } }])
      expect((await c.post("/api/expenses", expense("trip", trip, o))).status).toBe(400);
    const e = (await c.post("/api/expenses", expense("trip", trip))).data.expense;
    expect((await c.req("PATCH", `/api/expenses/${e.id}`, { json: { confirmed: false } })).status).toBe(400);
  });

  it("is private: 401 without a session, 404 for someone else's, 403 from another site", async () => {
    const { c, out, h, trip } = await ready();
    const e = (await c.post("/api/expenses", expense("trip", trip))).data.expense;
    const anon = new Client(app.base);
    expect((await anon.post("/api/expenses", expense("trip", trip))).status).toBe(401);
    expect((await anon.get(`/api/flights/${out.id}/expenses`)).status).toBe(401);
    const other = (await addPerson(app, c)).client;
    for (const [type, id] of [["trip", trip], ["flight", out.id], ["booking", h.id]] as const) expect((await other.post("/api/expenses", expense(type, id))).status).toBe(404);
    expect((await other.put(`/api/expenses/${e.id}`, expense("trip", trip))).status).toBe(404);
    expect((await other.req("PATCH", `/api/expenses/${e.id}`, { json: { confirmed: true } })).status).toBe(404);
    expect((await other.del(`/api/expenses/${e.id}`)).status).toBe(404);
    expect((await other.get(`/api/flights/${out.id}/expenses`)).status).toBe(404);
    expect((await other.get(`/api/bookings/${h.id}/expenses`)).status).toBe(404);
    // moving one's own expense into someone else's trip
    const mine = (await other.post("/api/bookings", hotel)).data.booking;
    const own = (await other.post("/api/expenses", expense("booking", mine.id))).data.expense;
    expect((await other.put(`/api/expenses/${own.id}`, expense("trip", trip))).status).toBe(404);
    const crossSite = new Client(app.base, "https://evil.example"); crossSite.cookie = c.cookie;
    expect((await crossSite.del(`/api/expenses/${e.id}`)).status).toBe(403);
  });

  it("reads one cost from an e-mail for the whole reservation, once", async () => {
    const { c, out, back, trip } = await ready();
    const user = (app.db.prepare("SELECT id FROM users").get() as { id: string }).id, imp = "11111111-1111-4111-8111-111111111111";
    app.db.prepare("INSERT INTO email_imports (id, user_id, received_at, msg_hash, status) VALUES (?, ?, ?, 'h', 'added')").run(imp, user, Date.UTC(2030, 0, 15));
    app.db.prepare("UPDATE flights SET email_import_id = ?").run(imp);
    saveSource(app.dataDir, imp, Buffer.from("From: a@example.com\r\nSubject: Booking\r\nDate: Mon, 14 Jan 2030 10:00:00 +0000\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nTP662 and TP663\r\nTotal price: EUR 312.40\r\n"));
    expect(await readOldCosts(app.db, app.dataDir)).toBe(1);
    const [e] = (await c.get(`/api/trips/${trip}`)).data.expenses;
    expect(e).toMatchObject({ amount: 31240, currency: "EUR", category: "flight", description: "TP662, TP663", date: "2030-01-14", source: "email", needsConfirm: false, flightId: out.id });
    expect((await c.get(`/api/flights/${back.id}/expenses`)).data.expenses[0].id).toBe(e.id);
    await c.del(`/api/expenses/${e.id}`);
    expect(await readOldCosts(app.db, app.dataDir)).toBe(0);
    // with a hotel in the same e-mail it can't tell what the total is for
    app.db.prepare("UPDATE bookings SET email_import_id = ?").run(imp);
    expect(addEmailCost(app.db, user, imp, "Total: € 500.00", "2030-01-14")).toMatchObject({ confirm: true });
    expect(addEmailCost(app.db, user, imp, "Total: € 500.00", "2030-01-14")).toBeNull();
    const mixed = (await c.get(`/api/trips/${trip}`)).data;
    expect(mixed.trip.needsConfirm).toBe(1);
    expect(mixed.expenses[0]).toMatchObject({ category: "other", needsConfirm: true });
    expect((await c.req("PATCH", `/api/expenses/${mixed.expenses[0].id}`, { json: { confirmed: true } })).data.expense.needsConfirm).toBe(false);
  });

  it("says the cost in the notification, and exports and deletes expenses with everything else", async () => {
    expect(importNote({ status: "added", via: "rules", added: [{ id: "1", number: "TP662", date: "2030-05-01", from: "LIS", to: "AMS" }], cost: { amount: 31240, currency: "EUR", confirm: true } }, "Booking", "en").message).toContain("Cost: €312.40 (confirm the amount)");
    const { c, trip } = await ready();
    await c.post("/api/expenses", expense("trip", trip));
    expect((await c.get("/api/export/all")).data.expenses).toHaveLength(1);
    expect((await c.post("/api/data/delete-all", { confirm: "DELETE" })).status).toBe(200);
    expect((app.db.prepare("SELECT COUNT(*) AS n FROM expenses").get() as { n: number }).n).toBe(0);
    migrate(app.db); // again: nothing to do
  });
});
