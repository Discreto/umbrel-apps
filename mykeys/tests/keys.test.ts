import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type DB } from "../server/src/db.js";
import { MyKeysLink, myKeysConfig, myKeysState, sharedKey, type OwnKeys } from "../server/src/mykeys/client.js";
import { seal, secretFor, unseal, type Answer } from "../server/src/mykeys/seal.js";
import { syncHandler } from "../server/src/sync.js";
import { addPerson, Client, setUp, startApp, type TestApp } from "./helpers.js";

const CLIENT_KEY = "c".repeat(64), G1 = "AIza" + "a".repeat(35), G2 = "AIza" + "b".repeat(35), RAPID = "r".repeat(50), SK = "sk-ant-" + "s".repeat(40);
const secret = (app: string) => secretFor(CLIENT_KEY, app);

let app: TestApp, admin: Client, door: http.Server, url: string;
const dbs: { db: DB; dir: string }[] = [];
const openDoor = async (t: TestApp) => {
  const s = http.createServer(syncHandler({ db: t.db, settingsKey: t.settingsKey, clientKey: CLIENT_KEY, uiPort: 3981 }));
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  return { s, url: `http://127.0.0.1:${(s.address() as AddressInfo).port}` };
};
beforeEach(async () => { app = await startApp(); ({ client: admin } = await setUp(app)); ({ s: door, url } = await openDoor(app)); });
afterEach(async () => {
  door.closeAllConnections(); await new Promise((r) => door.close(r)); await app.close();
  for (const { db, dir } of dbs.splice(0)) { db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

/** An app with its own database and, per service, a key of its own. */
function anApp(id: string, own: Record<string, string>, at = url) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mykeys-app-")), db = openDatabase(dir), key = Buffer.alloc(32, 9), changes: string[][] = [];
  dbs.push({ db, dir });
  const keys: OwnKeys = Object.fromEntries(Object.keys(own).map((s) => [s, { read: () => own[s]!, drop: () => { own[s] = ""; } }]));
  const link = (to: string) => new MyKeysLink({ db, settingsKey: key, own: keys, config: { url: `${to}/v1/sync`, app: id, secret: secret(id) }, onChange: (c) => changes.push(c) });
  let l = link(at);
  return { db, own, changes, sync: () => l.sync(), moveTo: (to: string) => { l = link(to); }, key: (s: string) => sharedKey(db, key, s) || own[s] };
}
const overview = async () => (await admin.get("/api/keys")).data;
const found = async () => (await overview()).found as { service: string; app: string; ending: string }[];

describe("the page's routes", () => {
  it("never send a key back, and keep it encrypted", async () => {
    const r = await admin.put("/api/keys/gemini", { key: G1 });
    expect(r.status).toBe(200);
    expect(r.data.services.gemini).toMatchObject({ keySet: true, keyHint: "…aaaa", apps: { mylingo: true, mycollections: true } });
    expect(r.text).not.toContain("a".repeat(10));
    expect((app.db.prepare("SELECT value FROM keys").get() as { value: string }).value).not.toContain("aaaa");
    expect(JSON.stringify(app.db.prepare("SELECT * FROM security_events").all())).not.toContain("aaaaaa");
  });
  it("are for admins only", async () => {
    const { client } = await addPerson(app, admin);
    for (const [m, u, json] of [["GET", "/api/keys"], ["PUT", "/api/keys/gemini", { key: G1 }], ["DELETE", "/api/keys/gemini"], ["PUT", "/api/keys/gemini/apps/mylingo", { allowed: true }], ["POST", "/api/found/gemini/mylingo/use", {}], ["POST", "/api/found/gemini/mylingo/drop", {}], ["POST", "/api/data/delete-all", { confirm: "DELETE" }]] as const)
      expect((await client.req(m, u, json ? { json } : {})).status, `${m} ${u}`).toBe(403);
  });
  it("account requests start closed", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mykeys-new-")), db = openDatabase(dir);
    dbs.push({ db, dir });
    expect(db.prepare("SELECT value FROM settings WHERE key = 'signup_open'").get()).toEqual({ value: "0" });
  });
  it("refuse a key the service refuses, and save one it can't be asked about", async () => {
    const asked: { url: string; headers: Record<string, string> }[] = [];
    let status = 401;
    const t = await startApp({ fetcher: (async (u: string, i: RequestInit) => { asked.push({ url: u, headers: i.headers as Record<string, string> }); return new Response("{}", { status }); }) as unknown as typeof fetch });
    const { client } = await setUp(t);
    const r = await client.put("/api/keys/anthropic", { key: SK });
    expect([r.status, r.data.error]).toEqual([400, "key_refused"]);
    expect(r.text).not.toContain("ssss");
    expect(asked[0]!.url).toBe("https://api.anthropic.com/v1/models?limit=1");
    status = 503;
    expect((await client.put("/api/keys/anthropic", { key: SK })).status).toBe(200);
    await t.close();
  });
});

describe("an app's keys", () => {
  it("are only those of its services, and only when it is allowed", async () => {
    await admin.put("/api/keys/gemini", { key: G1 }); await admin.put("/api/keys/rapidapi", { key: RAPID });
    const songs = anApp("mysongs", { rapidapi: "", gemini: "" }), lingo = anApp("mylingo", { gemini: "", anthropic: "" });
    expect(await songs.sync()).toBe(true);
    expect([songs.key("rapidapi"), songs.key("gemini")]).toEqual([RAPID, ""]);
    await lingo.sync();
    expect(lingo.key("gemini")).toBe(G1);
    expect(lingo.changes).toEqual([["gemini"]]);
    expect(myKeysState(lingo.db)).toEqual({ managed: true, port: 3981 });
    await admin.put("/api/keys/gemini/apps/mylingo", { allowed: false });
    await lingo.sync();
    expect(lingo.key("gemini")).toBe("");
    expect((await overview()).apps.find((a: { id: string }) => a.id === "mysongs").has).toEqual(["rapidapi"]);
  });
  it("are kept encrypted, and go on working while MyKeys is stopped", async () => {
    await admin.put("/api/keys/gemini", { key: G1 });
    const lingo = anApp("mylingo", { gemini: "" });
    await lingo.sync();
    expect(JSON.stringify(lingo.db.prepare("SELECT * FROM settings").all())).not.toContain(G1);
    lingo.moveTo("http://127.0.0.1:1");
    expect(await lingo.sync()).toBe(false);
    expect(lingo.key("gemini")).toBe(G1);
    expect(myKeysState(lingo.db, Date.now() + 2 * 60 * 60_000).managed).toBe(false);
  });
  it("change and go with the key in MyKeys", async () => {
    await admin.put("/api/keys/gemini", { key: G1 });
    const lingo = anApp("mylingo", { gemini: "" });
    await lingo.sync();
    await admin.put("/api/keys/gemini", { key: G2 }); await lingo.sync();
    expect(lingo.key("gemini")).toBe(G2);
    await admin.del("/api/keys/gemini"); await lingo.sync();
    expect(lingo.key("gemini")).toBe("");
  });
});

describe("moving the keys apps already have", () => {
  it("an app keeps using its own key until someone decides, then gets it back from MyKeys", async () => {
    const lingo = anApp("mylingo", { gemini: G1 });
    await lingo.sync(); await lingo.sync();
    expect(lingo.own.gemini).toBe(G1);
    expect(await found()).toEqual([{ service: "gemini", app: "mylingo", ending: "…aaaa" }]);
    expect((await admin.post("/api/found/gemini/mylingo/use")).data.services.gemini.keySet).toBe(true);
    await lingo.sync();
    expect([lingo.own.gemini, lingo.key("gemini")]).toEqual(["", G1]);
    expect(await found()).toEqual([]);
  });
  it("two apps with the same key need one decision; a different key waits and isn't lost", async () => {
    const lingo = anApp("mylingo", { gemini: G1 }), cards = anApp("mycollections", { gemini: G1 });
    await lingo.sync(); await cards.sync();
    await admin.post("/api/found/gemini/mylingo/use");
    expect(await found()).toEqual([]);
    const other = anApp("mycollections", { gemini: G2 });
    await other.sync(); await other.sync();
    expect([other.own.gemini, other.key("gemini")]).toEqual(["", G1]);
    expect(await found()).toEqual([{ service: "gemini", app: "mycollections", ending: "…bbbb" }]);
    await admin.post("/api/found/gemini/mycollections/use"); await lingo.sync();
    expect(lingo.key("gemini")).toBe(G2);
  });
  it("a key that isn't wanted is erased here and let go by the app", async () => {
    const lingo = anApp("mylingo", { gemini: G1 });
    await lingo.sync();
    expect((await admin.post("/api/found/gemini/mylingo/drop")).status).toBe(200);
    expect(app.db.prepare("SELECT value FROM offers").get()).toEqual({ value: "" });
    await lingo.sync();
    expect(lingo.key("gemini")).toBe("");
    await lingo.sync();
    expect(app.db.prepare("SELECT 1 FROM offers").get()).toBeUndefined();
  });
  it("ignores a key for a service the app can't use, or without the form of one", async () => {
    const songs = anApp("mysongs", { gemini: G1, rapidapi: "<script>" });
    await songs.sync();
    expect(await found()).toEqual([]);
    expect([songs.own.gemini, songs.own.rapidapi]).toEqual([G1, "<script>"]);
  });
  it("a MyKeys that was installed anew finds the keys again in the apps", async () => {
    await admin.put("/api/keys/gemini", { key: G1 });
    const lingo = anApp("mylingo", { gemini: "", anthropic: "" });
    await lingo.sync();
    const anew = await startApp(), { client } = await setUp(anew), d = await openDoor(anew);
    lingo.moveTo(d.url);
    expect(await lingo.sync()).toBe(true); await lingo.sync();
    expect(lingo.key("gemini")).toBe(G1);
    expect((await client.get("/api/keys")).data.found).toEqual([{ service: "gemini", app: "mylingo", ending: "…aaaa" }]);
    await client.post("/api/found/gemini/mylingo/use"); await lingo.sync();
    expect(lingo.key("gemini")).toBe(G1);
    await client.del("/api/keys/gemini"); await lingo.sync();
    expect(lingo.key("gemini")).toBe("");
    d.s.closeAllConnections(); d.s.close(); await anew.close();
  });
});

describe("the apps' door", () => {
  const nonce = () => crypto.randomUUID().replaceAll("-", "");
  const ask = (body: unknown, headers: Record<string, string> = {}, where = "/v1/sync") => fetch(url + where, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
  const question = (id: string, s: Buffer, n = nonce(), at = Date.now(), inner = n) => ({ app: id, nonce: n, box: seal(s, id, "question", n, { v: 1, at, nonce: inner, offers: [] }) });
  beforeEach(async () => { await admin.put("/api/keys/gemini", { key: G1 }); });

  it("answers only in a box for that app and that question", async () => {
    const q = question("mylingo", secret("mylingo")), r = await ask(q), text = await r.text();
    expect(r.status).toBe(200);
    expect(text).not.toContain("AIza");
    const box = (JSON.parse(text) as { box: string }).box;
    expect((unseal(secret("mylingo"), "mylingo", "answer", q.nonce, box) as Answer).keys).toEqual({ gemini: G1 });
    expect(() => unseal(secret("mysongs"), "mylingo", "answer", q.nonce, box)).toThrow();
    expect(() => unseal(secret("mylingo"), "mylingo", "answer", nonce(), box)).toThrow();
  });
  it("refuses another app's secret, an unknown app, an old or repeated question and a changed box", async () => {
    const good = question("mylingo", secret("mylingo"));
    expect((await ask(good)).status).toBe(200);
    const flipped = Buffer.from(good.box, "base64"); flipped[20]! ^= 1;
    for (const [name, q] of Object.entries({
      "another app's secret": question("mylingo", secret("mysongs")), "unknown app": question("nobody", secret("nobody")), repeated: good,
      old: question("mylingo", secret("mylingo"), nonce(), Date.now() - 6 * 60_000), "other nonce": question("mylingo", secret("mylingo"), nonce(), Date.now(), nonce()), changed: { ...good, nonce: nonce(), box: flipped.toString("base64") },
    })) { const r = await ask(q); expect([r.status, await r.text()], name).toEqual([403, '{"error":"refused"}']); }
    expect(app.db.prepare("SELECT COUNT(*) AS n FROM security_events WHERE event = 'sync_refused'").get()).toEqual({ n: 6 });
  });
  it("refuses browsers, other addresses, nonsense and large bodies", async () => {
    const q = question("mylingo", secret("mylingo"));
    expect((await ask(q, { origin: "http://evil.example" })).status).toBe(404);
    expect((await ask(q, {}, "/api/keys")).status).toBe(404);
    expect((await fetch(`${url}/v1/sync`)).status).toBe(404);
    for (const bad of ["{", "[]", { app: "mylingo" }, { ...q, extra: 1 }, { ...q, app: "__proto__" }]) expect((await ask(bad)).status, JSON.stringify(bad).slice(0, 40)).toBe(400);
    expect(await ask("x".repeat(40_000)).then((r) => r.status, () => 413)).toBe(413);
  });
  it("is not on the page's port", async () => {
    expect((await admin.post("/v1/sync", question("mylingo", secret("mylingo")))).status).toBe(404);
  });
  it("an app believes only MyKeys", async () => {
    const fake = http.createServer((_q, s) => { s.writeHead(200); s.end(JSON.stringify({ box: seal(Buffer.alloc(32, 1), "mylingo", "answer", "x", { v: 1, keys: { gemini: G2 }, taken: ["gemini"], port: 0, home: "0".repeat(32) }) })); });
    await new Promise<void>((r) => fake.listen(0, "127.0.0.1", r));
    const lingo = anApp("mylingo", { gemini: G1 }, `http://127.0.0.1:${(fake.address() as AddressInfo).port}`);
    expect(await lingo.sync()).toBe(false);
    expect([lingo.own.gemini, lingo.key("gemini")]).toEqual([G1, G1]);
    fake.closeAllConnections(); fake.close();
  });
  it("reads its address and secret only in their exact form", () => {
    const t = `mylingo.${"a".repeat(64)}`, u = "http://umbrel-apps-mykeys_web_1:8081";
    expect(myKeysConfig({ MYKEYS_URL: u, MYKEYS_TOKEN: t })?.url).toBe(`${u}/v1/sync`);
    for (const [a, b] of [["", t], [u, ""], [u, "mylingo.short"], ["ftp://x", t], ["http://u:p@x", t], ["http://x/path", t], ["nope", t]]) expect(myKeysConfig({ MYKEYS_URL: a, MYKEYS_TOKEN: b })).toBeNull();
  });
});
