import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { emptyOldTrash, removeOrphans, TRASH_DAYS } from "../server/src/routes/photos.js";
import { Client, setUp, startApp, type TestApp } from "./helpers.js";

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
const OTHER_PW = "copper lantern meadow sixteen";

let app: TestApp;
beforeEach(async () => { app = await startApp(); });
afterEach(async () => { await app.close(); });

const upload = async (c: Client, headers: Record<string, string> = {}) =>
  (await c.req("POST", "/api/photos", { body: JPEG, headers: { "content-type": "image/jpeg", ...headers } })).data.id as string;
const ids = (r: { data: { photos: { id: string }[] } }) => r.data.photos.map((p) => p.id).sort();
async function second(admin: Client) {
  const r = await admin.post("/api/admin/users", { username: "bruno", password: OTHER_PW });
  const c = new Client(app.base);
  await c.post("/api/auth/login", { username: "bruno", password: OTHER_PW });
  return { client: c, id: r.data.user.id as string };
}

describe("favourites", () => {
  it("each person marks their own, also on photos shared with them; not on photos they can't see", async () => {
    const { client: admin } = await setUp(app);
    const bruno = await second(admin);
    const a = await upload(admin), b = await upload(admin), hidden = await upload(admin);
    await admin.post("/api/photos/share", { ids: [b], people: [bruno.id], share: true });

    expect((await admin.post("/api/photos/favourite", { ids: [a], on: true })).status).toBe(200);
    expect((await bruno.client.post("/api/photos/favourite", { ids: [b], on: true })).status).toBe(200);
    expect(ids(await admin.get("/api/photos?list=favourites"))).toEqual([a]);
    expect(ids(await bruno.client.get("/api/photos?list=favourites"))).toEqual([b]);
    expect((await admin.get(`/api/photos/${a}`)).data.photo.favourite).toBe(true);
    expect((await admin.get(`/api/photos/${b}`)).data.photo.favourite).toBe(false);
    // not shared with Bruno: as if it didn't exist
    expect((await bruno.client.post("/api/photos/favourite", { ids: [hidden], on: true })).status).toBe(404);
    // unshared later: it drops off his favourites
    await admin.post("/api/photos/share", { ids: [b], people: [bruno.id], share: false });
    expect(ids(await bruno.client.get("/api/photos?list=favourites"))).toEqual([]);
    expect((await admin.post("/api/photos/favourite", { ids: [a], on: false })).status).toBe(200);
    expect(ids(await admin.get("/api/photos?list=favourites"))).toEqual([]);
  });
});

describe("archive", () => {
  it("takes photos off the timeline but keeps them in folders; only the owner can archive", async () => {
    const { client: admin } = await setUp(app);
    const bruno = await second(admin);
    const trips = (await admin.post("/api/folders", { name: "Trips" })).data.id;
    const a = await upload(admin, { "x-folder": trips }), b = await upload(admin);
    expect((await admin.post("/api/photos/archive", { ids: [a], on: true })).status).toBe(200);
    expect(ids(await admin.get("/api/photos"))).toEqual([b]);
    expect(ids(await admin.get("/api/photos?list=archive"))).toEqual([a]);
    expect(ids(await admin.get(`/api/photos?folder=${trips}`))).toEqual([a]);
    expect((await admin.get(`/api/photos/${a}`)).data.photo.archived).toBe(true);
    await admin.post("/api/photos/share", { ids: [b], people: [bruno.id], share: true });
    expect((await bruno.client.post("/api/photos/archive", { ids: [b], on: true })).status).toBe(404);
    expect((await admin.post("/api/photos/archive", { ids: [a], on: false })).status).toBe(200);
    expect(ids(await admin.get("/api/photos"))).toEqual([a, b].sort());
  });
});

describe("trash", () => {
  it("hides deleted items from everyone else, folders, counts and links; restore brings them back", async () => {
    const { client: admin } = await setUp(app);
    const bruno = await second(admin);
    const fam = (await admin.post("/api/folders", { name: "Family" })).data.id;
    const a = await upload(admin, { "x-folder": fam }), b = await upload(admin);
    await admin.post(`/api/folders/${fam}/share`, { people: [bruno.id], share: true });
    await admin.post("/api/photos/share", { ids: [b], people: [bruno.id], share: true });
    const token = (await admin.post("/api/links", { ids: [a, b] })).data.token as string;
    const linked = async () => ((await new Client(app.base).get(`/api/public/links/${token}`)).data.photos as { id: string }[]).map((p) => p.id).sort();
    expect(await linked()).toEqual([a, b].sort());

    expect((await admin.post("/api/photos/delete", { ids: [a, b] })).status).toBe(200);
    expect(ids(await admin.get("/api/photos"))).toEqual([]);
    expect(ids(await admin.get(`/api/photos?folder=${fam}`))).toEqual([]);
    expect(ids(await admin.get("/api/photos?list=trash"))).toEqual([a, b].sort());
    expect((await admin.get(`/api/photos/${a}`)).data.photo.trashedAt).toBeGreaterThan(0);
    const f = (await admin.get("/api/folders")).data;
    expect([f.total, f.folders[0].count, f.folders[0].total]).toEqual([0, 0, 0]);
    // Bruno: gone from what was shared with him, by folder or directly, and not reachable by id
    expect(ids(await bruno.client.get("/api/photos?scope=shared"))).toEqual([]);
    expect(ids(await bruno.client.get(`/api/photos?scope=shared&folder=${fam}`))).toEqual([]);
    expect((await bruno.client.get(`/api/photos/${b}/file`)).status).toBe(404);
    expect((await bruno.client.post("/api/photos/restore", { ids: [a] })).status).toBe(404);
    // the link shows nothing
    expect(await linked()).toEqual([]);
    expect((await new Client(app.base).get(`/api/public/links/${token}/photos/${a}`)).status).toBe(404);

    expect((await admin.post("/api/photos/restore", { ids: [a, b] })).status).toBe(200);
    expect(ids(await bruno.client.get("/api/photos?scope=shared"))).toEqual([a, b].sort());
    expect(ids(await admin.get("/api/photos?list=trash"))).toEqual([]);
  });

  it("deletes for good only from the trash, on its own after the days pass, and when emptied", async () => {
    const { client } = await setUp(app);
    const a = await upload(client), b = await upload(client), c = await upload(client);
    expect((await client.post("/api/photos/delete", { ids: [a], forever: true })).status).toBe(400);
    await client.post("/api/photos/delete", { ids: [a, b, c] });
    // a: deleted long ago
    app.db.prepare("UPDATE photos SET trashed_at = ? WHERE id = ?").run(Date.now() - (TRASH_DAYS + 1) * 86400e3, a);
    expect(emptyOldTrash(app.db, app.dataDir)).toBe(1);
    expect(ids(await client.get("/api/photos?list=trash"))).toEqual([b, c].sort());
    expect((await client.post("/api/photos/empty-trash", {})).data.deleted).toBe(2);
    expect((app.db.prepare("SELECT COUNT(*) AS n FROM photos").get() as { n: number }).n).toBe(0);
  });
});

describe("search and memories", () => {
  it("finds by name, caption and folder name, only among what you may see", async () => {
    const { client } = await setUp(app);
    const beach = (await client.post("/api/folders", { name: "Beach days" })).data.id;
    const a = await upload(client, { "x-file-name": "IMG_0042.jpg" }), b = await upload(client, { "x-folder": beach }), c = await upload(client);
    await client.req("PATCH", `/api/photos/${c}`, { json: { caption: "Avó's birthday cake" } });
    expect(ids(await client.get("/api/photos?q=img_0042"))).toEqual([a]);
    expect(ids(await client.get("/api/photos?q=beach"))).toEqual([b]);
    expect(ids(await client.get(`/api/photos?q=${encodeURIComponent("BIRTHDAY")}`))).toEqual([c]);
    expect(ids(await client.get("/api/photos?q=nothing-like-this"))).toEqual([]);
  });

  it("shows photos taken on this day in earlier years, grouped by years ago", async () => {
    const { client } = await setUp(app);
    const old = await upload(client, { "x-taken-at": String(Date.UTC(2024, 11, 27, 12)) });
    const older = await upload(client, { "x-taken-at": String(Date.UTC(2020, 11, 27, 9)) });
    await upload(client, { "x-taken-at": String(Date.UTC(2024, 11, 26, 12)) }); // another day
    await upload(client, { "x-taken-at": String(Date.UTC(2026, 11, 27, 8)) }); // this year
    const m = (await client.get("/api/photos/memories?day=12-27&year=2026")).data.memories as { yearsAgo: number; photos: { id: string }[] }[];
    expect(m.map((g) => [g.yearsAgo, g.photos.map((p) => p.id)])).toEqual([[2, [old]], [6, [older]]]);
    // anything odd in day or year falls back to today, never an error
    for (const q of ["day=13-40&year=2026", "day=x&year=abc", "day=12-27-extra&year=99999"]) expect((await client.get(`/api/photos/memories?${q}`)).status).toBe(200);
    // archived ones stay out
    await client.post("/api/photos/archive", { ids: [old], on: true });
    expect((await client.get("/api/photos/memories?day=12-27&year=2026")).data.memories.length).toBe(1);
  });
});

describe("files kept", () => {
  it("an edited version isn't removed as a leftover file", async () => {
    const { client } = await setUp(app);
    const id = await upload(client);
    expect((await client.req("POST", `/api/photos/${id}/edited`, { body: JPEG, headers: { "content-type": "image/jpeg", "x-edit": encodeURIComponent(JSON.stringify({ rotate: 90, crop: null })), "x-width": "100", "x-height": "50" } })).status).toBe(200);
    const row = app.db.prepare("SELECT edited_name FROM photos WHERE id = ?").get(id) as { edited_name: string };
    expect(removeOrphans(app.db, app.dataDir, Date.now() + 3 * 86400e3)).toBe(0);
    expect(fs.existsSync(path.join(app.dataDir, "photos", row.edited_name))).toBe(true);
  });
});
