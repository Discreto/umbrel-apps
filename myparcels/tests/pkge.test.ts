import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parsePkgePackage, pkgeStatus } from "../server/src/track/pkge.js";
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
