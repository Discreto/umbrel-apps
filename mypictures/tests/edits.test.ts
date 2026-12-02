import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Client, setUp, startApp, type TestApp } from "./helpers.js";

const JPEG = (n: number) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, n)]);
const OTHER_PW = "copper lantern meadow sixteen";
let app: TestApp;
beforeEach(async () => { app = await startApp(); });
afterEach(async () => { await app.close(); });

async function two() {
  const { client: admin } = await setUp(app);
  await admin.post("/api/admin/users", { username: "bruno", password: OTHER_PW });
  const other = new Client(app.base);
  await other.post("/api/auth/login", { username: "bruno", password: OTHER_PW });
  const otherId = (await admin.get("/api/admin/users")).data.users.find((u: { username: string }) => u.username === "bruno").id as string;
  return { admin, other, otherId };
}
const upload = (c: Client, buf: Buffer, folder = "") => c.req("POST", "/api/photos", { body: buf, headers: { "content-type": "image/jpeg", "x-folder": folder } });
const edit = (c: Client, id: string, buf: Buffer, e: object) => c.req("POST", `/api/photos/${id}/edited`, { body: buf, headers: { "content-type": "image/jpeg", "x-edit": encodeURIComponent(JSON.stringify(e)), "x-width": "100", "x-height": "50" } });

describe("crop and rotate", () => {
  it("shows the edited copy, keeps the original, and undoes", async () => {
    const { client } = await setUp(app);
    const id = (await upload(client, JPEG(1))).data.id;
    expect((await edit(client, id, JPEG(2), { rotate: 90, crop: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, origW: 400, origH: 300 })).status).toBe(200);
    const shown = Buffer.from(await (await fetch(`${app.base}/api/photos/${id}/file`, { headers: { cookie: client.cookie } })).arrayBuffer());
    const original = Buffer.from(await (await fetch(`${app.base}/api/photos/${id}/file?original=1`, { headers: { cookie: client.cookie } })).arrayBuffer());
    expect(shown.equals(JPEG(2))).toBe(true);
    expect(original.equals(JPEG(1))).toBe(true);
    expect((await client.get("/api/photos")).data.photos[0]).toMatchObject({ edited: true, width: 100, height: 50, edit: { rotate: 90 } });
    expect((await client.del(`/api/photos/${id}/edited`)).status).toBe(200);
    expect((await client.get("/api/photos")).data.photos[0]).toMatchObject({ edited: false, width: 400, height: 300 });
  });

  it("refuses bad edits, non-JPEG copies, and other people's photos", async () => {
    const { admin, other } = await two();
    const id = (await upload(admin, JPEG(1))).data.id;
    expect((await edit(admin, id, JPEG(2), { rotate: 45, crop: null })).status).toBe(400);
    expect((await edit(admin, id, JPEG(2), { rotate: 0, crop: { x: 2, y: 0, w: 1, h: 1 } })).status).toBe(400);
    expect((await admin.req("POST", `/api/photos/${id}/edited`, { body: Buffer.from("<svg/>"), headers: { "content-type": "image/jpeg", "x-edit": encodeURIComponent('{"rotate":0,"crop":null}') } })).status).toBe(415);
    expect((await edit(other, id, JPEG(2), { rotate: 90, crop: null })).status).toBe(404);
    expect((await other.del(`/api/photos/${id}/edited`)).status).toBe(404);
  });
});

describe("sharing folders", () => {
  it("shares a folder live, with its subfolders, view-only, until it's unshared", async () => {
    const { admin, other, otherId } = await two();
    const trips = (await admin.post("/api/folders", { name: "Trips" })).data.id;
    const porto = (await admin.post("/api/folders", { name: "Porto", parentId: trips })).data.id;
    const a = (await upload(admin, JPEG(1), porto)).data.id;
    expect((await other.get(`/api/photos/${a}/file`)).status).toBe(404);
    expect((await admin.post(`/api/folders/${trips}/share`, { people: [otherId], share: true })).status).toBe(200);
    expect((await other.get(`/api/photos/${a}/file`)).status).toBe(200);
    const b = (await upload(admin, JPEG(2), porto)).data.id; // added later: shared too
    expect((await other.get("/api/photos?scope=shared")).data.total).toBe(2);
    expect((await other.get(`/api/photos?scope=shared&folder=${trips}`)).data.total).toBe(2);
    const sf = (await other.get("/api/shared-folders")).data.folders;
    expect(sf).toHaveLength(1);
    expect(sf[0]).toMatchObject({ name: "Trips", owner: "reviewer", count: 2 });
    expect((await admin.get(`/api/folders/${trips}/sharing`)).data.people.map((p: { name: string }) => p.name)).toEqual(["bruno"]);
    expect((await admin.get("/api/folders")).data.folders.find((f: { id: string }) => f.id === trips).sharedWith).toBe(1);
    // view-only
    expect((await other.post("/api/photos/move", { ids: [b], folderId: null })).status).toBe(404);
    expect((await other.post("/api/photos/delete", { ids: [b] })).status).toBe(404);
    expect((await other.post(`/api/folders/${trips}/share`, { people: [otherId], share: true })).status).toBe(404);
    expect((await other.get(`/api/folders/${trips}/sharing`)).status).toBe(404);
    // a folder not shared with you isn't listable
    const priv = (await admin.post("/api/folders", { name: "Private" })).data.id;
    expect((await other.get(`/api/photos?scope=shared&folder=${priv}`)).status).toBe(404);
    expect((await admin.post(`/api/folders/${trips}/share`, { people: [otherId], share: false })).status).toBe(200);
    expect((await other.get(`/api/photos/${a}/file`)).status).toBe(404);
    expect((await other.get("/api/photos?scope=shared")).data.total).toBe(0);
  });

  it("a folder link shows the folder's current contents", async () => {
    const { client } = await setUp(app);
    const f = (await client.post("/api/folders", { name: "Summer" })).data.id;
    const sub = (await client.post("/api/folders", { name: "Day 1", parentId: f })).data.id;
    const a = (await upload(client, JPEG(1), sub)).data.id;
    const outside = (await upload(client, JPEG(3))).data.id;
    const l = await client.post("/api/links", { folderId: f, title: "Summer" });
    expect(l.status).toBe(201);
    const anon = new Client(app.base);
    expect((await anon.get(`/api/public/links/${l.data.token}`)).data.photos.map((p: { id: string }) => p.id)).toEqual([a]);
    const b = (await upload(client, JPEG(2), f)).data.id;
    expect((await anon.get(`/api/public/links/${l.data.token}`)).data.photos).toHaveLength(2);
    expect((await anon.get(`/api/public/links/${l.data.token}/photos/${b}`)).status).toBe(200);
    expect((await anon.get(`/api/public/links/${l.data.token}/photos/${outside}`)).status).toBe(404);
    expect((await client.get("/api/links")).data.links[0]).toMatchObject({ folder: "Summer", count: 2 });
    expect((await client.post("/api/links", {})).status).toBe(400);
  });

  it("can't link or share someone else's folder", async () => {
    const { admin, other, otherId } = await two();
    const f = (await admin.post("/api/folders", { name: "Mine" })).data.id;
    expect((await other.post("/api/links", { folderId: f })).status).toBe(404);
    expect((await other.post(`/api/folders/${f}/share`, { people: [otherId], share: true })).status).toBe(404);
  });
});
