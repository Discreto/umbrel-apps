import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Client, PASSWORD, setUp, startApp, type TestApp } from "./helpers.js";

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(50, 1)]);
const OTHER_PW = "copper lantern meadow sixteen";

let app: TestApp;
beforeEach(async () => { app = await startApp(); });
afterEach(async () => { await app.close(); });

async function upload(c: Client, buf: Buffer, headers: Record<string, string> = {}) {
  return c.req("POST", "/api/photos", { body: buf, headers: { "content-type": "image/jpeg", ...headers } });
}
/** The admin adds a second person, who then signs in on their own client. */
async function second(admin: Client, name = "bruno") {
  const r = await admin.post("/api/users", { username: name, password: OTHER_PW });
  expect(r.status).toBe(201);
  expect(r.data.recoveryCodes).toHaveLength(10);
  const c = new Client(app.base);
  expect((await c.post("/api/auth/login", { username: name, password: OTHER_PW })).status).toBe(200);
  return { client: c, id: r.data.id as string };
}

describe("uploads", () => {
  it("stores a JPEG under a random name with mode 0600 and tags it with its year", async () => {
    const { client } = await setUp(app);
    const r = await upload(client, JPEG, { "x-taken-at": String(Date.UTC(2019, 5, 1)), "x-file-name": encodeURIComponent("beach.jpg"), "x-tags": "Holiday,%3Cb%3E" });
    expect(r.status).toBe(201);
    const list = await client.get("/api/photos");
    expect(list.data.total).toBe(1);
    expect(list.data.photos[0].tags).toEqual(["2019", "Holiday"]); // "<b>" dropped
    const row = app.db.prepare("SELECT stored_name FROM photos").get() as { stored_name: string };
    expect(row.stored_name).toMatch(/^[0-9a-f]{32}\.bin$/);
    const st = fs.statSync(path.join(app.dataDir, "photos", row.stored_name));
    expect(st.mode & 0o777).toBe(0o600);
  });

  it("serves the file with its real type, nosniff and a sandboxing CSP", async () => {
    const { client } = await setUp(app);
    const id = (await upload(client, PNG)).data.id;
    const f = await client.get(`/api/photos/${id}/file`);
    expect(f.status).toBe(200);
    expect(f.headers.get("content-type")).toBe("image/png");
    expect(f.headers.get("x-content-type-options")).toBe("nosniff");
    expect(f.headers.get("content-security-policy")).toContain("sandbox");
  });

  it("refuses files that aren't JPEG, PNG or WebP by their bytes (415)", async () => {
    const { client } = await setUp(app);
    expect((await upload(client, Buffer.from("<svg onload=alert(1)>"))).status).toBe(415);
    expect((await client.req("POST", "/api/photos", { body: "hello", headers: { "content-type": "text/plain" } })).status).toBe(415);
    expect((await client.get("/api/photos")).data.total).toBe(0);
  });

  it("refuses a photo over 40 MB (413) and a thumbnail over 1 MB (413)", async () => {
    const { client } = await setUp(app);
    expect((await upload(client, Buffer.alloc(41 * 1024 * 1024, 0xff))).status).toBe(413);
    const id = (await upload(client, JPEG)).data.id;
    expect((await client.req("POST", `/api/photos/${id}/thumb`, { body: Buffer.alloc(2 * 1024 * 1024, 0xff), headers: { "content-type": "image/jpeg" } })).status).toBe(413);
    expect((await client.req("POST", `/api/photos/${id}/thumb`, { body: PNG, headers: { "content-type": "image/jpeg" } })).status).toBe(415);
    expect((await client.req("POST", `/api/photos/${id}/thumb`, { body: JPEG, headers: { "content-type": "image/jpeg" } })).status).toBe(200);
  });
});

describe("tags", () => {
  it("adds and removes tags in bulk and filters by all the chosen tags", async () => {
    const { client } = await setUp(app);
    const a = (await upload(client, JPEG)).data.id, b = (await upload(client, JPEG)).data.id;
    expect((await client.post("/api/photos/tags", { ids: [a, b], add: ["Family"] })).status).toBe(200);
    expect((await client.post("/api/photos/tags", { ids: [a], add: ["Porto"] })).status).toBe(200);
    expect((await client.get("/api/photos?tags=family")).data.total).toBe(2);
    expect((await client.get("/api/photos?tags=Family,Porto")).data.total).toBe(1);
    expect((await client.post("/api/photos/tags", { ids: [a], remove: ["Porto"] })).status).toBe(200);
    expect((await client.get("/api/photos?tags=Porto")).data.total).toBe(0);
    const tags = (await client.get("/api/tags")).data.tags;
    expect(tags.find((t: { tag: string }) => t.tag === "Family").count).toBe(2);
  });
});

describe("other people's photos", () => {
  it("someone else's photo is 404 until it is shared, and then view-only", async () => {
    const { client: admin } = await setUp(app);
    const { client: other, id: otherId } = await second(admin);
    const pid = (await upload(admin, JPEG)).data.id;

    expect((await other.get(`/api/photos/${pid}`)).status).toBe(404);
    expect((await other.get(`/api/photos/${pid}/file`)).status).toBe(404);
    expect((await other.get("/api/photos?scope=shared")).data.total).toBe(0);
    // can't share, tag, caption or delete what isn't theirs
    expect((await other.post("/api/photos/share", { ids: [pid], people: [otherId], share: true })).status).toBe(404);

    expect((await admin.post("/api/photos/share", { ids: [pid], people: [otherId], share: true })).status).toBe(200);
    expect((await other.get(`/api/photos/${pid}/file`)).status).toBe(200);
    expect((await other.get("/api/photos?scope=shared")).data.total).toBe(1);
    expect((await other.get("/api/photos")).data.total).toBe(0); // not in their own photos
    expect((await other.post("/api/photos/tags", { ids: [pid], add: ["x"] })).status).toBe(404);
    expect((await other.req("PATCH", `/api/photos/${pid}`, { json: { caption: "mine now" } })).status).toBe(404);
    expect((await other.post("/api/photos/delete", { ids: [pid] })).status).toBe(404);
    expect((await other.post("/api/links", { ids: [pid] })).status).toBe(404);
    expect((await admin.get(`/api/photos/${pid}`)).status).toBe(200);

    expect((await admin.post("/api/photos/share", { ids: [pid], people: [otherId], share: false })).status).toBe(200);
    expect((await other.get(`/api/photos/${pid}/file`)).status).toBe(404);
    const denied = app.db.prepare("SELECT COUNT(*) AS n FROM security_events WHERE event = 'permission_denied'").get() as { n: number };
    expect(denied.n).toBeGreaterThan(0);
  });

  it("deleting a photo removes its files", async () => {
    const { client } = await setUp(app);
    const id = (await upload(client, JPEG)).data.id;
    const row = app.db.prepare("SELECT stored_name FROM photos").get() as { stored_name: string };
    expect((await client.post("/api/photos/delete", { ids: [id] })).status).toBe(200);
    expect(fs.existsSync(path.join(app.dataDir, "photos", row.stored_name))).toBe(false);
  });
});

describe("people", () => {
  it("only the admin adds or removes people, with a recent password; not themselves", async () => {
    const { client: admin } = await setUp(app);
    const { client: other, id: otherId } = await second(admin);
    expect((await other.post("/api/users", { username: "carla", password: OTHER_PW })).status).toBe(403);
    expect((await other.del(`/api/users/${otherId}`)).status).toBe(403);
    expect((await admin.post("/api/users", { username: "bruno", password: OTHER_PW })).status).toBe(409);
    expect((await admin.post("/api/users", { username: "carla", password: "short" })).status).toBe(400);
    const adminId = (await admin.get("/api/users")).data.users.find((u: { admin: boolean }) => u.admin).id;
    expect((await admin.del(`/api/users/${adminId}`)).status).toBe(400);
    app.db.prepare("UPDATE sessions SET reauth_at = ?").run(Date.now() - 6 * 60 * 1000);
    expect((await admin.del(`/api/users/${otherId}`)).data.error).toBe("reauth");
    expect((await admin.post("/api/auth/reauth", { password: PASSWORD })).status).toBe(200);
    await upload(other, JPEG);
    expect((await admin.del(`/api/users/${otherId}`)).status).toBe(200);
    expect((await other.get("/api/photos")).status).toBe(401);
    expect((app.db.prepare("SELECT COUNT(*) AS n FROM photos").get() as { n: number }).n).toBe(0);
  });

  it("the activity log and the public address are the admin's", async () => {
    const { client: admin } = await setUp(app);
    const { client: other } = await second(admin);
    expect((await other.get("/api/security/events")).status).toBe(403);
    expect((await other.put("/api/settings/public-address", { url: "", redirect: false })).status).toBe(403);
    expect((await admin.get("/api/security/events")).status).toBe(200);
  });
});

describe("share links", () => {
  it("anyone with the link sees just those photos; only a hash of the token is stored", async () => {
    const { client } = await setUp(app);
    const a = (await upload(client, JPEG)).data.id, b = (await upload(client, JPEG)).data.id;
    const r = await client.post("/api/links", { ids: [a], title: "Summer" });
    expect(r.status).toBe(201);
    const token = r.data.token as string;
    expect(token.length).toBeGreaterThanOrEqual(32);
    expect(JSON.stringify(app.db.prepare("SELECT * FROM share_links").all())).not.toContain(token);

    const anon = new Client(app.base);
    const v = await anon.get(`/api/public/links/${token}`);
    expect(v.status).toBe(200);
    expect(v.data.photos.map((p: { id: string }) => p.id)).toEqual([a]);
    expect((await anon.get(`/api/public/links/${token}/photos/${a}`)).status).toBe(200);
    expect((await anon.get(`/api/public/links/${token}/photos/${b}`)).status).toBe(404); // not in the link
    expect((await anon.get(`/api/public/links/${token}/photos/${a}?download=1`)).status).toBe(404); // downloads off
    expect((await anon.get(`/api/public/links/${token}x`)).status).toBe(404);
    expect((await anon.get("/api/public/links/../photos")).status).not.toBe(200);
    // the public prefix doesn't open anything else
    expect((await anon.get(`/api/photos/${a}/file`)).status).toBe(401);
  });

  it("revoked and expired links are 404", async () => {
    const { client } = await setUp(app);
    const a = (await upload(client, JPEG)).data.id;
    const r = await client.post("/api/links", { ids: [a] });
    const anon = new Client(app.base);
    expect((await client.del(`/api/links/${r.data.id}`)).status).toBe(200);
    expect((await anon.get(`/api/public/links/${r.data.token}`)).status).toBe(404);
    expect((await client.get("/api/links")).data.links[0].revoked).toBe(true);

    const e = await client.post("/api/links", { ids: [a], expiresDays: 1 });
    app.db.prepare("UPDATE share_links SET expires_at = ? WHERE id = ?").run(Date.now() - 1000, e.data.id);
    expect((await anon.get(`/api/public/links/${e.data.token}`)).status).toBe(404);
    expect((await anon.get(`/api/public/links/${e.data.token}/photos/${a}`)).status).toBe(404);
  });

  it("someone else can't revoke your link", async () => {
    const { client: admin } = await setUp(app);
    const { client: other } = await second(admin);
    const a = (await upload(admin, JPEG)).data.id;
    const r = await admin.post("/api/links", { ids: [a] });
    expect((await other.del(`/api/links/${r.data.id}`)).status).toBe(404);
    expect((await other.get("/api/links")).data.links).toHaveLength(0);
  });

  it("a password link shows nothing until unlocked; a wrong password is refused and rate-limited", async () => {
    const { client } = await setUp(app);
    const a = (await upload(client, JPEG)).data.id;
    const r = await client.post("/api/links", { ids: [a], password: "sardines", allowDownload: true });
    const anon = new Client(app.base);
    const locked = await anon.get(`/api/public/links/${r.data.token}`);
    expect(locked.data.locked).toBe(true);
    expect(locked.data.photos).toBeUndefined();
    expect((await anon.get(`/api/public/links/${r.data.token}/photos/${a}`)).status).toBe(404);
    expect((await anon.get(`/api/public/links/${r.data.token}/photos/${a}?a=9999999999999.forged`)).status).toBe(404);
    expect((await anon.post(`/api/public/links/${r.data.token}/unlock`, { password: "anchovies" })).status).toBe(401);
    const ok = await anon.post(`/api/public/links/${r.data.token}/unlock`, { password: "sardines" });
    expect(ok.status).toBe(200);
    const q = `?a=${encodeURIComponent(ok.data.access)}`;
    expect((await anon.get(`/api/public/links/${r.data.token}${q}`)).data.photos).toHaveLength(1);
    expect((await anon.get(`/api/public/links/${r.data.token}/photos/${a}${q}&download=1`)).status).toBe(200);
    // the access key of one link doesn't open another
    const r2 = await client.post("/api/links", { ids: [a], password: "sardines" });
    expect((await anon.get(`/api/public/links/${r2.data.token}/photos/${a}${q}`)).status).toBe(404);
    let last = 0;
    for (let i = 0; i < 12; i++) last = (await anon.post(`/api/public/links/${r2.data.token}/unlock`, { password: "wrong one" })).status;
    expect(last).toBe(429);
  });

  it("a link can't include someone else's photo", async () => {
    const { client: admin } = await setUp(app);
    const { client: other } = await second(admin);
    const theirs = (await upload(other, JPEG)).data.id;
    expect((await admin.post("/api/links", { ids: [theirs] })).status).toBe(404);
  });
});
