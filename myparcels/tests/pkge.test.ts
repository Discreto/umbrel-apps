import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parsePkgePackage, pkgeStatus, saysDelivered } from "../server/src/track/pkge.js";
import { setUp, startApp, type Client, type TestApp } from "./helpers.js";

const KEY = "fakepkgekey_0000000000000000";

describe("pkge.net answers", () => {
  it("maps pkge.net statuses to MyParcels statuses", () => {
    expect([-1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, null].map(pkgeStatus)).toEqual(
      ["pending", "pending", "pending", "NotFound", "InTransit", "AvailableForPickup", "Delivered", "DeliveryFailure", "Exception", "InfoReceived", "InTransit", "pending"]);
  });
  it("reads a Package object defensively, newest checkpoint first", () => {
    expect(parsePkgePackage({ track_number: 5 })).toBeNull();
    const p = parsePkgePackage({ track_number: "3SABCD123456789", status: 3, courier: { id: 1, name: "PostNL" }, est_delivery_date_from: "2026-12-02T00:00:00+01:00", est_delivery_date_to: null,
      checkpoints: [{ date: "2026-11-30T08:00:00+01:00", title: "Sorted", location: "Nieuwegein" }, { date: "2026-11-30T12:00:00+01:00", title: "<b>Out for delivery</b>", location: null }, "junk", { date: "bad", title: "" }] })!;
    expect(p).toMatchObject({ number: "3SABCD123456789", carrierCode: 1, carrierName: "PostNL", status: "InTransit", latest: { text: "<b>Out for delivery</b>" } });
    expect(p.events.map((e) => e.text)).toEqual(["<b>Out for delivery</b>", "Sorted"]);
    expect(p.etaTo).toBe(Date.parse("2026-12-02T00:00:00+01:00")); // "from" alone is the exact date
  });
});

describe("pkge.net while it's updating", () => {
  it("ignores its placeholder checkpoint and marks the answer as in progress", () => {
    const p = parsePkgePackage({ track_number: "3SABCD123456789", status: -1, updating: true, last_status: "Receiving status...",
      checkpoints: [{ id: "", date: "2026-12-01T10:00:00+01:00", title: "Tracking has started", location: "Your package may not have been sent yet" }] })!;
    expect(p.events).toEqual([]);
    expect(p.inProgress).toBe(true);
    expect(p.note).toMatch(/status -1, updating/);
  });
  it("trusts the carrier's own 'delivered' when pkge.net's status lags behind", () => {
    const p = parsePkgePackage({ track_number: "3SABCD123456789", status: 3, checkpoints: [{ id: "a", date: "2026-12-01T10:00:00+01:00", title: "Pakket is bezorgd", location: "Utrecht" }] })!;
    expect(p.status).toBe("Delivered");
    expect(saysDelivered("Your parcel was delivered")).toBe(true);
    expect(saysDelivered("Not delivered: nobody home")).toBe(false);
    expect(saysDelivered("Delivery attempt: not delivered")).toBe(false);
    expect(saysDelivered("Sorted at the depot")).toBe(false);
  });
});

describe("packages with pkge.net", () => {
  let app: TestApp, client: Client;
  beforeEach(async () => {
    app = await startApp({ withKey: false });
    ({ client } = await setUp(app));
    expect((await client.post("/api/settings/keys/pkge/test", { key: KEY })).data.quota).toMatchObject({ carriers: 2 }); // costs no packages
    expect((await client.put("/api/settings/keys/pkge", { key: KEY })).status).toBe(200);
  });
  afterEach(async () => { await app.close(); });

  it("adds a PostNL package with the postcode, refreshes it and shows its checkpoints", async () => {
    expect((await client.get("/api/settings")).data).toMatchObject({ provider: "pkge", keys: { pkge: { set: true }, "17track": { set: false } } });
    app.pkge.packages.set("3SABCD123456789", { status: 3, courier: { id: 1, name: "PostNL" }, last_status: "Sorted",
      checkpoints: [{ date: "2026-11-30T08:00:00+01:00", title: "Shipment announced", location: null }, { date: "2026-11-30T12:00:00+01:00", title: "Sorted", location: "Nieuwegein" }],
      est_delivery_date_from: new Date(Date.now() + 3 * 86400e3).toISOString(), est_delivery_date_to: new Date(Date.now() + 4 * 86400e3).toISOString() });
    const r = await client.post("/api/parcels", { number: "3SABCD123456789", name: "Shoes", postcode: "1234 AB" });
    expect(r.status).toBe(201);
    expect(r.data.warning).toBe("");
    expect(r.data.parcel).toMatchObject({ carrier: "PostNL", status: "InTransit", group: "transit", latest: { text: "Sorted", place: "Nieuwegein" } });
    const add = app.pkge.calls.find((c) => c.method === "POST" && c.path === "/packages")!;
    expect(add.query).toEqual({ trackNumber: "3SABCD123456789", courierId: "-1" }); // pkge.net recognises the carrier
    expect(add.form).toEqual({ zip: "1234AB", destinationCountry: "NL" });           // PostNL needs the postcode
    expect(add.key).toBe(KEY);
    expect(app.pkge.calls.some((c) => c.path === "/packages/update")).toBe(true);
    expect((await client.get(`/api/parcels/${r.data.parcel.id}`)).data.events.map((e: { text: string }) => e.text)).toEqual(["Sorted", "Shipment announced"]);
  });

  it("delivered, received: archived and removed from pkge.net", async () => {
    app.pkge.packages.set("JVGL0000000000000001", { status: 5, courier: { id: 2, name: "DHL" }, checkpoints: [{ date: "2026-11-30T09:00:00+01:00", title: "Delivered", location: "Amsterdam" }] });
    const r = await client.post("/api/parcels", { number: "JVGL0000000000000001", name: "Book" });
    expect(r.data.parcel).toMatchObject({ status: "Delivered", group: "delivered" });
    expect(app.pkge.calls.find((c) => c.method === "POST" && c.path === "/packages")!.form).toEqual({}); // no postcode given
    expect((await client.post(`/api/parcels/${r.data.parcel.id}/received`, {})).status).toBe(200);
    expect(app.pkge.added.has("JVGL0000000000000001")).toBe(false);
  });

  it("a check while pkge.net is updating keeps what was known; the next real answer moves it on", async () => {
    app.pkge.packages.set("3SUPDT123456789", { status: 3, courier: { id: 1, name: "PostNL" }, checkpoints: [{ id: "1", date: "2026-11-30T12:00:00+01:00", title: "Sorted", location: "Nieuwegein" }] });
    const r = await client.post("/api/parcels", { number: "3SUPDT123456789", name: "Coat" });
    expect(r.data.parcel.status).toBe("InTransit");
    app.pkge.packages.set("3SUPDT123456789", { status: -1, updating: true, checkpoints: [{ id: "", date: "2026-12-01T10:00:00+01:00", title: "Tracking has started", location: null }] });
    await client.post(`/api/parcels/${r.data.parcel.id}/check`, {});
    const mid = (await client.get(`/api/parcels/${r.data.parcel.id}`)).data;
    expect(mid).toMatchObject({ status: "InTransit", latest: { text: "Sorted" } });
    expect(mid.trackNote).toMatch(/updating/);
    app.pkge.packages.set("3SUPDT123456789", { status: 5, courier: { id: 1, name: "PostNL" }, checkpoints: [{ id: "2", date: "2026-12-02T09:00:00+01:00", title: "Delivered", location: "Utrecht" }, { id: "1", date: "2026-11-30T12:00:00+01:00", title: "Sorted", location: "Nieuwegein" }] });
    await client.post(`/api/parcels/${r.data.parcel.id}/check`, {});
    expect((await client.get(`/api/parcels/${r.data.parcel.id}`)).data).toMatchObject({ status: "Delivered", group: "delivered" });
  });

  it("reads again 15 minutes after asking pkge.net for fresh news, not hours later", async () => {
    const { refreshParcels, FOLLOW_UP_MS } = await import("../server/src/track/refresh.js");
    app.pkge.packages.set("3SFOLW123456789", { status: 3, courier: { id: 1, name: "PostNL" }, checkpoints: [{ id: "1", date: "2026-11-30T12:00:00+01:00", title: "Sorted", location: null }] });
    const r = await client.post("/api/parcels", { number: "3SFOLW123456789", name: "Mug" });
    const row = () => app.db.prepare("SELECT status, followup_at, checked_at FROM parcels WHERE id = ?").get(r.data.parcel.id) as { status: string; followup_at: number | null; checked_at: number };
    expect(row().followup_at).toBeGreaterThan(Date.now());
    app.pkge.packages.set("3SFOLW123456789", { status: 5, courier: { id: 1, name: "PostNL" }, checkpoints: [{ id: "2", date: "2026-12-02T09:00:00+01:00", title: "Delivered", location: null }] });
    const early = await refreshParcels(app.db, app.tracker, { now: Date.now() + 60e3 });          // not due yet
    expect(early.updated).toBe(0);
    const later = await refreshParcels(app.db, app.tracker, { now: Date.now() + FOLLOW_UP_MS + 60e3 }); // the follow-up
    expect(later.updated).toBe(1);
    expect(row().status).toBe("Delivered");
  });

  it("a postcode added later reaches pkge.net: the package is added again with it", async () => {
    const r = await client.post("/api/parcels", { number: "3SPOST123456789", name: "Chair" });
    expect(app.pkge.calls.filter((c) => c.method === "POST" && c.path === "/packages").at(-1)!.form).toEqual({});
    app.pkge.calls.length = 0;
    expect((await client.req("PATCH", `/api/parcels/${r.data.parcel.id}`, { json: { name: "Chair", shop: "", postcode: "1234 AB" } })).status).toBe(200);
    expect(app.pkge.calls.some((c) => c.method === "DELETE" && c.path === "/packages")).toBe(true);
    expect(app.pkge.calls.filter((c) => c.method === "POST" && c.path === "/packages").at(-1)!.form).toEqual({ zip: "1234AB", destinationCountry: "NL" });
    // the same postcode again changes nothing at the service
    app.pkge.calls.length = 0;
    await client.req("PATCH", `/api/parcels/${r.data.parcel.id}`, { json: { name: "Chair!", shop: "", postcode: "1234AB" } });
    expect(app.pkge.calls).toEqual([]);
  });

  it("after hours without news from the carrier, the package says why and what helps", async () => {
    const { refreshParcels, SILENT_AFTER_MS } = await import("../server/src/track/refresh.js");
    app.pkge.packages.set("3SSILN123456789", { status: 2, courier: { id: 1, name: "PostNL" }, checkpoints: [] });
    const r = await client.post("/api/parcels", { number: "3SSILN123456789", name: "Desk" });
    expect(r.data.parcel.error).toBe("");                       // too early to worry
    await refreshParcels(app.db, app.tracker, { ids: [r.data.parcel.id], now: Date.now() + SILENT_AFTER_MS + 60e3 });
    const p = (await client.get(`/api/parcels/${r.data.parcel.id}`)).data;
    expect(p.error).toMatch(/asked PostNL but gets nothing back/);
    expect(p.error).toMatch(/postcode/);
    expect(p.trackNote).toMatch(/status 2 \(nothing from the carrier\), carrier PostNL/);
  });

  it("explains pkge.net's refusals and keeps the package", async () => {
    app.pkge.undetectable.add("XX123456789XX");
    const a = await client.post("/api/parcels", { number: "XX123456789XX", name: "Mystery" });
    expect(a.status).toBe(201);
    expect(a.data.parcel.error).toMatch(/couldn't recognise the carrier/);
    app.pkge.limitReached = true;
    const b = await client.post("/api/parcels", { number: "3SLIMT123456789", name: "Late" });
    expect(b.data.warning).toMatch(/package limit for this month/);
    app.pkge.limitReached = false;
    app.pkge.status = 401;
    expect((await client.post(`/api/parcels/${b.data.parcel.id}/check`, {})).status).toBe(409); // key refused
    app.pkge.status = 200;
    // a package pkge.net forgot is added again at the next check
    const c = await client.post("/api/parcels", { number: "3SGONE123456789", name: "Gone" });
    app.pkge.added.delete("3SGONE123456789");
    await client.post(`/api/parcels/${c.data.parcel.id}/check`, {});
    expect(app.db.prepare("SELECT registered FROM parcels WHERE number = '3SGONE123456789'").get()).toEqual({ registered: 0 });
    await client.post(`/api/parcels/${c.data.parcel.id}/check`, {});
    expect(app.pkge.added.has("3SGONE123456789")).toBe(true);
  });

  it("switching service needs a recent password and re-adds packages on the way", async () => {
    await client.post("/api/parcels", { number: "3SSWCH123456789", name: "Lamp" });
    expect((app.db.prepare("SELECT registered FROM parcels").get() as { registered: number }).registered).toBe(1);
    expect((await client.put("/api/settings/provider", { provider: "nope" })).status).toBe(400);
    expect((await client.put("/api/settings/provider", { provider: "17track" })).data.provider).toBe("17track");
    expect((app.db.prepare("SELECT registered FROM parcels").get() as { registered: number }).registered).toBe(0);
    expect((await client.post("/api/settings/keys/other/test", { key: KEY })).status).toBe(404);
    app.db.prepare("UPDATE sessions SET reauth_at = ?").run(Date.now() - 6 * 60 * 1000);
    expect((await client.put("/api/settings/provider", { provider: "pkge" })).status).toBe(401);
  });
});
