import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { trackingUrl } from "../server/src/track/carriers.js";
import { blockedAddress } from "../server/src/notify.js";
import { setUp, startApp, type Client, type TestApp } from "./helpers.js";

const KEY = "fakepkgekey_0000000000000000";
const NOTIFY = { ntfyServer: "https://127.0.0.1", ntfyTopic: "my-parcels_1", lang: "en" };
let app: TestApp, client: Client;
beforeEach(async () => {
  app = await startApp({ withKey: false });
  ({ client } = await setUp(app));
  await client.put("/api/settings/keys/pkge", { key: KEY });
});
afterEach(async () => { await app.close(); });

describe("keeping packages up to date", () => {
  it("reads the finished result before asking pkge.net to look again", async () => {
    app.pkge.packages.set("3SABCD123456789", { status: 3, courier: { id: 1, name: "PostNL" }, checkpoints: [{ date: "2026-11-30T12:00:00+01:00", title: "Sorted", location: "Nieuwegein" }] });
    const r = await client.post("/api/parcels", { number: "3SABCD123456789", name: "Shoes" });
    const calls = app.pkge.calls.filter((c) => c.path === "/packages/update" || (c.path === "/packages" && c.method === "GET")).map((c) => c.path);
    expect(calls).toEqual(["/packages", "/packages/update"]);
    expect(r.data.parcel.status).toBe("InTransit");
  });

  it("an answer saying 'being updated' doesn't wipe what was known", async () => {
    app.pkge.packages.set("3SKEEP123456789", { status: 3, courier: { id: 1, name: "PostNL" }, checkpoints: [{ date: "2026-11-30T12:00:00+01:00", title: "Sorted", location: "Hub" }] });
    const r = await client.post("/api/parcels", { number: "3SKEEP123456789", name: "Lamp" });
    app.pkge.packages.set("3SKEEP123456789", { status: 1, last_status: "Receiving status...", checkpoints: [] });
    const c = await client.post(`/api/parcels/${r.data.parcel.id}/check`, {});
    expect(c.status).toBe(200);
    const p = (await client.get(`/api/parcels/${r.data.parcel.id}`)).data;
    expect(p.status).toBe("InTransit");
    expect(p.events.map((e: { text: string }) => e.text)).toEqual(["Sorted"]);
  });
});

describe("notifications", () => {
  it("tells your phone when a package changes, through ntfy and Home Assistant", async () => {
    expect((await client.put("/api/settings/notifications", { ...NOTIFY, haWebhook: "http://127.0.0.1:8123/api/webhook/parcels-abc123" })).status).toBe(200);
    const s = (await client.get("/api/settings/notifications")).data;
    expect(s).toMatchObject({ ntfyTopic: "my-parcels_1", haWebhookSet: true, haWebhookHint: "127.0.0.1:8123" });
    expect(JSON.stringify(s)).not.toContain("parcels-abc123"); // the webhook id is a secret
    app.pkge.packages.set("3SNOTE123456789", { status: 3, courier: { id: 1, name: "PostNL" }, checkpoints: [{ date: "2026-11-30T12:00:00+01:00", title: "Sorted", location: "Hub" }] });
    const r = await client.post("/api/parcels", { number: "3SNOTE123456789", name: "Shoes" });
    expect(app.notes.map((n) => n.url)).toEqual(["https://127.0.0.1/my-parcels_1", "http://127.0.0.1:8123/api/webhook/parcels-abc123"]);
    expect(app.notes[0]!.headers.Title).toBe("On its way: Shoes");
    expect(JSON.parse(app.notes[1]!.body)).toMatchObject({ title: "On its way: Shoes", message: "PostNL · Sorted" });
    // no change, no note
    await client.post(`/api/parcels/${r.data.parcel.id}/check`, {});
    expect(app.notes).toHaveLength(2);
    app.pkge.packages.set("3SNOTE123456789", { status: 5, courier: { id: 1, name: "PostNL" }, checkpoints: [{ date: "2026-12-01T12:00:00+01:00", title: "Delivered", location: "Home" }] });
    await client.post(`/api/parcels/${r.data.parcel.id}/check`, {});
    expect(app.notes.at(-2)!.headers.Title).toBe("Delivered: Shoes");
    expect(JSON.parse(app.notes.at(-1)!.body).title).toBe("Delivered: Shoes");
  });

  it("writes in Portuguese when chosen, and the test needs something set up", async () => {
    expect((await client.post("/api/settings/notifications/test", {})).status).toBe(409);
    await client.put("/api/settings/notifications", { ...NOTIFY, lang: "pt" });
    expect((await client.post("/api/settings/notifications/test", {})).status).toBe(200);
    expect(app.notes[0]!.body).toContain("As notificações funcionam");
  });

  it("refuses unsafe or wrong addresses, and needs a recent password", async () => {
    for (const bad of [{ ntfyServer: "http://169.254.169.254" }, { ntfyServer: "file:///etc/passwd" }, { ntfyServer: "https://ntfy.sh/topic" }, { ntfyTopic: "../x" },
      { haWebhook: "http://127.0.0.1:8123/api/services/notify" }, { haWebhook: "http://169.254.169.254/api/webhook/abcdefgh12" }, { haWebhook: "http://u:p@127.0.0.1/api/webhook/abcdefgh12" }])
      expect((await client.put("/api/settings/notifications", { ...NOTIFY, ...bad })).status, JSON.stringify(bad)).toBe(400);
    expect(blockedAddress("::ffff:169.254.1.1")).toBe(true);
    expect(blockedAddress("192.168.1.20")).toBe(false); // Home Assistant on the LAN is fine
    app.db.prepare("UPDATE sessions SET reauth_at = ?").run(Date.now() - 6 * 60 * 1000);
    expect((await client.put("/api/settings/notifications", NOTIFY)).data.error).toBe("reauth");
  });
});

describe("carriers", () => {
  it("lets you name the carrier, and links to its tracking page", async () => {
    app.pkge.undetectable.add("AB123456789CD");
    const r = await client.post("/api/parcels", { number: "AB123456789CD", name: "Gift", carrier: "GLS" });
    expect(r.data.parcel).toMatchObject({ carrier: "GLS", carrierCustom: "GLS", trackUrl: "https://gls-group.com/NL/nl/pakket-volgen?match=AB123456789CD" });
    const e = await client.req("PATCH", `/api/parcels/${r.data.parcel.id}`, { json: { name: "Gift", shop: "", postcode: "", carrier: "DPD" } });
    expect(e.data.parcel.trackUrl).toBe("https://tracking.dpd.de/status/nl_NL/parcel/AB123456789CD");
    expect((await client.req("PATCH", `/api/parcels/${r.data.parcel.id}`, { json: { name: "Gift", shop: "", postcode: "", carrier: "<b>" } })).status).toBe(400);
  });

  it("builds each carrier's own link", () => {
    expect(trackingUrl("DHL", "JVGL06215313001147651776")).toBe("https://my.dhlecommerce.nl/home/tracktrace/JVGL06215313001147651776");
    expect(trackingUrl("PostNL", "3SABCD123456789", "1234AB")).toBe("https://jouw.postnl.nl/track-and-trace/3SABCD123456789-NL-1234AB");
    expect(trackingUrl("DHL Express", "1234567890")).toContain("tracking-express");
    expect(trackingUrl("", "TBA123456789000")).toBe("https://track.amazon.com/tracking/TBA123456789000");
    expect(trackingUrl("Some Courier", "XYZ123456")).toBe("https://t.17track.net/en#nums=XYZ123456");
  });
});
