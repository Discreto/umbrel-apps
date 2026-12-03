import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanNumber, cleanPostcode, guessCarrier } from "../server/src/track/carriers.js";
import { parseCarrierList, parseTrackInfo, pickCarrier, resetCarrierCache } from "../server/src/track/seventeen.js";
import { refreshParcels } from "../server/src/track/refresh.js";
import { defaultTrackerFactory } from "../server/src/settings.js";
import { addPerson, BASES, setUp, startApp, type Client, type TestApp } from "./helpers.js";

const iso = (d: Date) => d.toISOString();
const hoursAgo = (h: number) => iso(new Date(Date.now() - h * 3600e3));

describe("tracking numbers", () => {
  it("cleans numbers and recognises PostNL and DHL", () => {
    expect(cleanNumber(" 3s abcd-1234 567 ")).toBe("3SABCD1234567");
    expect(cleanNumber("abc")).toBeNull();
    expect(cleanNumber("3SABCD1234567<script>")).toBeNull();
    expect(cleanNumber("x".repeat(41))).toBeNull();
    expect(guessCarrier("3SABCD1234567").name).toBe("PostNL");
    expect(guessCarrier("RR123456789NL").name).toBe("PostNL");
    expect(guessCarrier("JVGL0123456789012345").name).toBe("DHL");
    expect(guessCarrier("JJD000390007766554433").name).toBe("DHL");
    expect(guessCarrier("1234567890").name).toBe("DHL Express");
    expect(guessCarrier("1Z999AA10123456784").key).toBe("other");
    expect(cleanPostcode("1234 ab")).toBe("NL-1234AB");
    expect(cleanPostcode("")).toBe("");
    expect(cleanPostcode("12345")).toBeNull();
    // with the country, the way 17TRACK asks for it
    expect(cleanPostcode("fr-1000 aa")).toBe("FR-1000 AA");
    expect(cleanPostcode("FR - 75001")).toBe("FR-75001");
    expect(cleanPostcode("gb-sw1a  1aa")).toBe("GB-SW1A 1AA");
    expect(cleanPostcode("pt-1000-001")).toBe("PT-1000-001");
    expect(cleanPostcode("NL-1234 ab")).toBe("NL-1234AB");
    // refused: a Dutch-looking country with a non-Dutch postcode, no country, odd characters, too long
    for (const bad of ["NL-75001", "75001", "FR-", "FR-<b>", "F-1000", "FR-1000AA'; --", "FR-12345678901"]) expect(cleanPostcode(bad), bad).toBeNull();
  });

  it("reads 17TRACK answers defensively", () => {
    expect(parseTrackInfo(null)).toBeNull();
    expect(parseTrackInfo({ number: 5 })).toBeNull();
    const t = parseTrackInfo({ number: "X1", carrier: "nope", track_info: { latest_status: { status: "Weird" }, tracking: { providers: [{ events: [{ description: "<b>Hi</b>", time_utc: "not a date" }, "junk"] }] } } })!;
    expect(t).toMatchObject({ number: "X1", carrierCode: null, status: "NotFound", latest: { text: "<b>Hi</b>", at: null } });
    expect(t.events).toHaveLength(1); // the junk event is dropped
  });
});

describe("carrier codes from 17TRACK's list", () => {
  it("parses the list defensively and picks the same name first", () => {
    expect(parseCarrierList("not json")).toEqual([]);
    expect(parseCarrierList(JSON.stringify([{ key: "1", _name: "X" }, { key: 5, _name: "" }, { key: 7, _name: "GLS" }, null]))).toEqual([{ key: 7, name: "GLS" }]);
    const list = [{ key: 1, name: "PostNL International" }, { key: 2, name: "PostNL" }, { key: 3, name: "DPD (NL)" }, { key: 4, name: "DPD (DE) Germany" }];
    expect(pickCarrier(list, "postnl")).toBe(2);
    expect(pickCarrier(list, "DPD")).toBe(3); // the shortest that starts with it
    expect(pickCarrier(list, "Budbee")).toBeNull();
    expect(pickCarrier(list, "")).toBeNull();
  });
});

describe("packages the service can't place by number alone", () => {
  let app: TestApp; let client: Client;
  beforeEach(async () => { resetCarrierCache(); app = await startApp(); ({ client } = await setUp(app)); });
  afterEach(async () => { await app.close(); });

  it("sends the carrier you picked, retries with the one the number looks like, and otherwise asks you to pick", async () => {
    const regs = () => app.track.calls.filter((c) => c.path === "register").map((c) => c.body as { number: string; carrier?: number }[]).flat();
    // you picked DPD: its code goes along from the start
    app.track.undetected.add("ABC123456789");
    const a = await client.post("/api/parcels", { number: "ABC123456789", name: "Shoes", carrier: "DPD" });
    expect(a.status).toBe(201);
    expect(a.data.warning).not.toMatch(/carrier/i);
    expect(regs().find((r) => r.number === "ABC123456789")?.carrier).toBe(900003);
    // no carrier picked, but it looks like PostNL: refused, then accepted with PostNL's code
    app.track.undetected.add("3SFOOD1234567");
    const b = await client.post("/api/parcels", { number: "3SFOOD1234567", name: "Food" });
    expect(b.data.warning).not.toMatch(/carrier/i);
    expect(regs().filter((r) => r.number === "3SFOOD1234567").map((r) => r.carrier)).toEqual([undefined, 900001]);
    // nothing to go on: a clear ask instead of the service's words
    app.track.undetected.add("ZZ99887766");
    const c = await client.post("/api/parcels", { number: "ZZ99887766", name: "Book" });
    expect(c.data.warning).toMatch(/Enter the carrier under Details/);
    // picking the carrier under Details registers it again, with that carrier
    const d = await client.req("PATCH", `/api/parcels/${c.data.parcel.id}`, { json: { name: "Book", shop: "", postcode: "", carrier: "PostNL" } });
    expect(d.status).toBe(200);
    expect(d.data.parcel.error).not.toMatch(/carrier/i);
    expect(regs().filter((r) => r.number === "ZZ99887766").at(-1)?.carrier).toBe(900001);
    expect(app.track.listCalls).toBe(1); // the list is read once, then kept
  });
});

describe("packages that need the postcode", () => {
  let app: TestApp; let client: Client;
  beforeEach(async () => { app = await startApp(); ({ client } = await setUp(app)); });
  afterEach(async () => { await app.close(); });

  it("asks for country and postcode in plain words, then sends them as 17TRACK wants", async () => {
    const params = () => app.track.calls.filter((c) => c.path === "register").map((c) => c.body as { number: string; param?: string }[]).flat().filter((r) => r.number === "CB123456789FR").map((r) => r.param);
    app.track.needsParam.add("CB123456789FR");
    const a = await client.post("/api/parcels", { number: "CB123456789FR", name: "Wine" });
    expect(a.status).toBe(201);
    expect(a.data.warning).toMatch(/needs the country and postcode/);
    expect(a.data.warning).not.toMatch(/param/);
    const id = a.data.parcel.id as string;
    // a bad postcode is refused (400) and nothing is sent
    expect((await client.req("PATCH", `/api/parcels/${id}`, { json: { name: "Wine", shop: "", postcode: "75001" } })).status).toBe(400);
    const d = await client.req("PATCH", `/api/parcels/${id}`, { json: { name: "Wine", shop: "", postcode: "fr-1000 aa" } });
    expect(d.status).toBe(200);
    expect(d.data.parcel.postcode).toBe("FR-1000 AA");
    expect(d.data.parcel.error).not.toMatch(/postcode/);
    expect(params()).toEqual([undefined, "FR-1000 AA"]);
  });

  it("an older Dutch-only postcode is sent with NL- and shown with it", async () => {
    const r = await client.post("/api/parcels", { number: "3SABCD7654321", name: "Lamp", postcode: "1234AB" });
    expect(r.data.parcel.postcode).toBe("NL-1234AB");
    expect(r.data.parcel.trackUrl).toBe("https://jouw.postnl.nl/track-and-trace/3SABCD7654321-NL-1234AB");
  });
});

describe("packages", () => {
  let app: TestApp, client: Client;
  beforeEach(async () => { app = await startApp(); ({ client } = await setUp(app)); });
  afterEach(async () => { await app.close(); });

  it("adds a package, registers it with 17TRACK and shows its tracking", async () => {
    app.track.tracking.set("3SABCD1234567", { status: "InTransit", events: [{ time: hoursAgo(2), text: "Sorted at the parcel centre", place: "Nieuwegein" }, { time: hoursAgo(20), text: "Shipment announced" }], eta: [iso(new Date(Date.now() + 86400e3)), iso(new Date(Date.now() + 86400e3))] });
    const r = await client.post("/api/parcels", { number: "3SABCD 1234567", name: "Headphones", shop: "Coolblue", postcode: "1234 ab" });
    expect(r.status).toBe(201);
    expect(r.data.warning).toBe("");
    expect(r.data.parcel).toMatchObject({ number: "3SABCD1234567", name: "Headphones", shop: "Coolblue", postcode: "NL-1234AB", carrier: "PostNL", status: "InTransit", group: "transit",
      latest: { text: "Sorted at the parcel centre", place: "Nieuwegein" } });
    // registered with the postcode as PostNL's extra parameter, our key as the token
    const reg = app.track.calls.find((c) => c.path === "register")!;
    expect(reg.body).toEqual([{ number: "3SABCD1234567", param: "NL-1234AB" }]);
    expect(reg.token).toBe("fake17token_000000000000");
    const d = (await client.get(`/api/parcels/${r.data.parcel.id}`)).data;
    expect(d.events.map((e: { text: string }) => e.text)).toEqual(["Sorted at the parcel centre", "Shipment announced"]);
    // the same number twice is refused
    expect((await client.post("/api/parcels", { number: "3SABCD1234567", name: "Again" })).status).toBe(409);
  });

  it("groups packages and moves a delivered one to the archive when you confirm it", async () => {
    app.track.tracking.set("3SAAAA1111111", { status: "OutForDelivery", events: [{ time: hoursAgo(1), text: "Out for delivery" }] });
    app.track.tracking.set("JVGL0000000000000001", { status: "Delivered", events: [{ time: hoursAgo(3), text: "Delivered at the door" }], provider: "DHL Parcel" });
    app.track.tracking.set("3SBBBB2222222", { status: "DeliveryFailure", events: [{ time: hoursAgo(5), text: "Not at home" }] });
    const ids: Record<string, string> = {};
    for (const [n, name] of [["3SAAAA1111111", "Shoes"], ["JVGL0000000000000001", "Book"], ["3SBBBB2222222", "Lamp"], ["3SCCCC3333333", "Mug"]]) ids[name!] = (await client.post("/api/parcels", { number: n, name })).data.parcel.id;
    const list = (await client.get("/api/parcels")).data;
    const group = (name: string) => list.parcels.find((p: { name: string }) => p.name === name).group;
    expect([group("Shoes"), group("Book"), group("Lamp"), group("Mug")]).toEqual(["today", "delivered", "problem", "waiting"]);
    expect(list.parcels.find((p: { name: string }) => p.name === "Book").carrier).toBe("DHL Parcel");
    expect(list.parcels.find((p: { name: string }) => p.name === "Mug").error).toContain("No tracking information yet");

    expect((await client.post(`/api/parcels/${ids.Book}/received`, {})).status).toBe(200);
    expect(app.track.stopped.has("JVGL0000000000000001")).toBe(true);
    const after = (await client.get("/api/parcels")).data;
    expect(after.parcels.map((p: { name: string }) => p.name)).not.toContain("Book");
    expect(after.counts).toEqual({ active: 3, archived: 1 });
    const archive = (await client.get("/api/parcels?view=archived")).data.parcels;
    expect(archive).toEqual([expect.objectContaining({ name: "Book", group: "archived", receivedAt: expect.any(Number) })]);
    // archived packages aren't checked any more
    expect((await client.post(`/api/parcels/${ids.Book}/check`, {})).status).toBe(409);
    // the same number can be followed again, and a restore is refused while it is
    const again = await client.post("/api/parcels", { number: "JVGL0000000000000001", name: "Book (return)" });
    expect(again.status).toBe(201);
    expect((await client.post(`/api/parcels/${ids.Book}/restore`, {})).status).toBe(409);
    await client.del(`/api/parcels/${again.data.parcel.id}`);
    expect((await client.post(`/api/parcels/${ids.Book}/restore`, {})).status).toBe(200);
    expect((await client.get("/api/parcels")).data.counts).toEqual({ active: 4, archived: 0 });
  });

  it("edits, checks and deletes a package", async () => {
    app.track.tracking.set("3SDDDD4444444", { status: "InfoReceived", events: [{ time: hoursAgo(10), text: "Announced" }] });
    const id = (await client.post("/api/parcels", { number: "3SDDDD4444444", name: "Desk" })).data.parcel.id;
    expect((await client.req("PATCH", `/api/parcels/${id}`, { json: { name: "Standing desk", shop: "IKEA", postcode: "" } })).data.parcel).toMatchObject({ name: "Standing desk", shop: "IKEA" });
    app.track.tracking.set("3SDDDD4444444", { status: "InTransit", events: [{ time: hoursAgo(1), text: "In the van" }, { time: hoursAgo(10), text: "Announced" }] });
    const c = await client.post(`/api/parcels/${id}/check`, {});
    expect(c.data.parcel).toMatchObject({ status: "InTransit", latest: { text: "In the van" } });
    expect((await client.del(`/api/parcels/${id}`)).status).toBe(200);
    expect(app.track.stopped.has("3SDDDD4444444")).toBe(true);
    expect((await client.get(`/api/parcels/${id}`)).status).toBe(404);
  });

  it("keeps the package when 17TRACK refuses or fails, and says why", async () => {
    app.track.reject.set("3SEEEE5555555", "Carrier not supported.");
    const a = await client.post("/api/parcels", { number: "3SEEEE5555555", name: "Gift" });
    expect(a.status).toBe(201);
    expect(a.data.warning).toContain("Carrier not supported");
    expect(a.data.parcel).toMatchObject({ status: "NotFound", error: "Carrier not supported." });
    app.track.status = 401;
    const b = await client.post("/api/parcels", { number: "3SFFFF6666666", name: "Cable" });
    expect(b.status).toBe(201);
    expect(b.data.warning).toMatch(/refused the API key/);
    expect((await client.post(`/api/parcels/${b.data.parcel.id}/check`, {})).status).toBe(409);
    app.track.status = 503;
    expect((await client.post(`/api/parcels/${b.data.parcel.id}/check`, {})).status).toBe(502);
  });

  it("without a key the package is saved and the app asks for a pkge.net key (the default service)", async () => {
    const other = await startApp({ withKey: false });
    try {
      const { client: c } = await setUp(other);
      const r = await c.post("/api/parcels", { number: "3SGGGG7777777", name: "Plant" });
      expect(r.status).toBe(201);
      expect(r.data.warning).toMatch(/pkge.net API key in Settings/);
      expect(other.track.calls).toHaveLength(0);
      expect((await c.get("/api/settings")).data.trackKeySet).toBe(false);
    } finally { await other.close(); }
  });

  it("checks a key before saving it, and the background check only asks for packages that are due", async () => {
    const t = await client.post("/api/settings/keys/17track/test", { key: "anotherfake17token_00000" });
    expect(t.data.quota).toEqual({ total: 200, used: 0, remaining: 200 });
    app.track.status = 401;
    expect((await client.post("/api/settings/keys/17track/test", { key: "anotherfake17token_00000" })).status).toBe(409);
    app.track.status = 200;
    app.track.tracking.set("3SHHHH8888888", { status: "InTransit", events: [{ time: hoursAgo(1), text: "Moving" }] });
    await client.post("/api/parcels", { number: "3SHHHH8888888", name: "Chair" });
    const tracker = defaultTrackerFactory(app.settingsKey, BASES, app.track.fetch);
    const before = app.track.calls.length;
    expect(await refreshParcels(app.db, tracker)).toEqual({ updated: 0, errors: [] }); // checked a moment ago: not due
    expect(app.track.calls.length).toBe(before);
    const later = await refreshParcels(app.db, tracker, { now: Date.now() + 5 * 3600e3 });
    expect(later.updated).toBe(1);
  });

  it("exports and deletes everything", async () => {
    await client.post("/api/parcels", { number: "3SIIII9999999", name: "Socks" });
    const ex = await client.get("/api/export/all");
    expect(ex.status).toBe(200);
    expect(ex.text).toContain("Socks");
    expect((await client.post("/api/data/delete-all", { confirm: "DELETE" })).status).toBe(200);
    expect((await client.get("/api/parcels")).data.counts).toEqual({ active: 0, archived: 0 });
  });
});

describe("each person their own packages", () => {
  let app: TestApp;
  beforeEach(async () => { app = await startApp(); });
  afterEach(async () => { await app.close(); });

  it("someone else's packages are invisible and untouchable (404); export and delete-all are yours only", async () => {
    const { client: admin } = await setUp(app);
    const { client: other } = await addPerson(app, admin);
    const id = (await admin.post("/api/parcels", { number: "3SABCD1234567", name: "Shoes" })).data.parcel.id as string;
    expect((await other.get("/api/parcels")).data.parcels).toEqual([]);
    expect((await other.get("/api/parcels")).data.counts).toEqual({ active: 0, archived: 0 });
    for (const [m, url, body] of [["GET", `/api/parcels/${id}`], ["PATCH", `/api/parcels/${id}`, { name: "Mine now", shop: "", postcode: "" }], ["DELETE", `/api/parcels/${id}`],
      ["POST", `/api/parcels/${id}/check`], ["POST", `/api/parcels/${id}/received`], ["POST", `/api/parcels/${id}/restore`]] as const)
      expect((await other.req(m, url, m === "GET" ? {} : { json: body ?? {} })).status, `${m} ${url}`).toBe(404);
    expect((await other.post("/api/data/delete-all", { confirm: "DELETE" })).status).toBe(200);
    expect((await admin.get("/api/parcels")).data.parcels).toHaveLength(1);
    expect(JSON.stringify((await other.get("/api/export/all")).data)).not.toContain("3SABCD1234567");
  });

  it("two people can follow the same number; the service stops only when nobody follows it any more", async () => {
    const { client: admin } = await setUp(app);
    const { client: other } = await addPerson(app, admin);
    const a = (await admin.post("/api/parcels", { number: "3SABCD1234567", name: "Shoes" })).data.parcel.id as string;
    const b = (await other.post("/api/parcels", { number: "3SABCD1234567", name: "Same box" })).data.parcel.id as string;
    expect((await other.post(`/api/parcels/${b}/received`)).status).toBe(200);
    expect(app.track.stopped.has("3SABCD1234567")).toBe(false);
    expect((await admin.del(`/api/parcels/${a}`)).status).toBe(200);
    expect(app.track.stopped.has("3SABCD1234567")).toBe(true);
  });

  it("phone notifications are per person; the tracking service is the admin's to set", async () => {
    const { client: admin } = await setUp(app);
    const { client: other } = await addPerson(app, admin);
    expect((await admin.put("/api/settings/notifications", { ntfyServer: "https://127.0.0.1", ntfyTopic: "admins-topic", lang: "en" })).status).toBe(200);
    expect((await other.get("/api/settings/notifications")).data.ntfyTopic).toBe("");
    expect((await other.put("/api/settings/notifications", { ntfyServer: "https://127.0.0.1", ntfyTopic: "brunos-topic", lang: "pt" })).status).toBe(200);
    expect((await admin.get("/api/settings/notifications")).data.ntfyTopic).toBe("admins-topic");
    // a change on bruno's package goes to bruno's topic only
    app.track.tracking.set("3SABCD1234567", { status: "InTransit", events: [{ time: new Date().toISOString(), text: "Sorted" }] });
    await other.post("/api/parcels", { number: "3SABCD1234567", name: "Shoes" });
    expect(app.notes.map((n) => n.url)).toEqual(["https://127.0.0.1/brunos-topic"]);
    for (const [m, url, body] of [["PUT", "/api/settings/provider", { provider: "pkge" }], ["PUT", "/api/settings/keys/pkge", { key: "placeholder" }],
      ["DELETE", "/api/settings/keys/17track"], ["PUT", "/api/settings/checking", { checkEveryHours: 6, autoCheck: true }], ["PUT", "/api/settings/public-address", { url: "", redirect: false }]] as const)
      expect((await other.req(m, url, { json: body ?? {} })).status, `${m} ${url}`).toBe(403);
  });
});
