import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { migrate } from "../server/src/db.js";
import { Client, setUp, startApp, type TestApp } from "./helpers.js";

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
const OTHER_PW = "copper lantern meadow sixteen";

let app: TestApp;
beforeEach(async () => { app = await startApp(); });
afterEach(async () => { await app.close(); });

const upload = async (c: Client, folder = "") => (await c.req("POST", "/api/photos", { body: JPEG, headers: { "content-type": "image/jpeg", "x-folder": folder } })).data.id as string;
const ids = (r: { data: { photos: { id: string }[] } }) => r.data.photos.map((p) => p.id).sort();
async function second(admin: Client) {
  const r = await admin.post("/api/admin/users", { username: "bruno", password: OTHER_PW });
  const c = new Client(app.base);
  await c.post("/api/auth/login", { username: "bruno", password: OTHER_PW });
  return { client: c, id: r.data.user.id as string };
}

describe("a photo in several folders", () => {
  it("adds to a second folder, lists it in both, counts it once, and takes it out of one", async () => {
    const { client } = await setUp(app);
    const trips = (await client.post("/api/folders", { name: "Trips" })).data.id;
    const family = (await client.post("/api/folders", { name: "Family" })).data.id;
    const a = await upload(client, trips), b = await upload(client);

    expect((await client.post("/api/photos/folders", { ids: [a, b], folderId: family, add: true })).status).toBe(200);
    expect(ids(await client.get(`/api/photos?folder=${trips}`))).toEqual([a]);
    expect(ids(await client.get(`/api/photos?folder=${family}`))).toEqual([a, b].sort());
    expect((await client.get(`/api/photos/${a}`)).data.photo.folderIds.sort()).toEqual([trips, family].sort());
    // adding again changes nothing
    expect((await client.post("/api/photos/folders", { ids: [a], folderId: family, add: true })).status).toBe(200);

    const f = (await client.get("/api/folders")).data;
    expect(f.folders.find((x: { id: string }) => x.id === family).count).toBe(2);
    expect(f.folders.find((x: { id: string }) => x.id === trips).count).toBe(1);
    expect(f.total).toBe(2); // each item once
    expect(f.notInFolder).toBe(0);

    expect((await client.post("/api/photos/folders", { ids: [a], folderId: trips, add: false })).status).toBe(200);
    expect((await client.get(`/api/photos/${a}`)).data.photo.folderIds).toEqual([family]);
    expect((await client.post("/api/photos/folders", { ids: [b], folderId: family, add: false })).status).toBe(200);
    expect(ids(await client.get("/api/photos?folder=none"))).toEqual([b]);
  });

  it("Move takes an item out of every other folder; Move to none clears them all", async () => {
    const { client } = await setUp(app);
    const x = (await client.post("/api/folders", { name: "X" })).data.id, y = (await client.post("/api/folders", { name: "Y" })).data.id, z = (await client.post("/api/folders", { name: "Z" })).data.id;
    const a = await upload(client, x);
    await client.post("/api/photos/folders", { ids: [a], folderId: y, add: true });
    expect((await client.post("/api/photos/move", { ids: [a], folderId: z })).status).toBe(200);
    expect((await client.get(`/api/photos/${a}`)).data.photo.folderIds).toEqual([z]);
    await client.post("/api/photos/folders", { ids: [a], folderId: x, add: true });
    expect((await client.post("/api/photos/move", { ids: [a], folderId: null })).status).toBe(200);
    expect((await client.get(`/api/photos/${a}`)).data.photo.folderIds).toEqual([]);
  });

  it("deleting a folder keeps its items in their other folders, and moves them up a level", async () => {
    const { client } = await setUp(app);
    const top = (await client.post("/api/folders", { name: "Top" })).data.id;
    const mid = (await client.post("/api/folders", { name: "Mid", parentId: top })).data.id;
    const other = (await client.post("/api/folders", { name: "Other" })).data.id;
    const a = await upload(client, mid), b = await upload(client, top);
    await client.post("/api/photos/folders", { ids: [a, b], folderId: other, add: true });
    await client.post("/api/photos/folders", { ids: [b], folderId: mid, add: true });
    expect((await client.del(`/api/folders/${mid}`)).status).toBe(200);
    expect((await client.get(`/api/photos/${a}`)).data.photo.folderIds.sort()).toEqual([top, other].sort());
    expect((await client.get(`/api/photos/${b}`)).data.photo.folderIds.sort()).toEqual([top, other].sort()); // not twice in Top
    // a top-level folder: its items just leave it
    expect((await client.del(`/api/folders/${other}`)).status).toBe(200);
    expect((await client.get(`/api/photos/${a}`)).data.photo.folderIds).toEqual([top]);
    expect((await client.get("/api/photos")).data.total).toBe(2);
  });

  it("shared folders and folder links include items whose other folder it is", async () => {
    const { client: admin } = await setUp(app);
    const { client: other, id: otherId } = await second(admin);
    const home = (await admin.post("/api/folders", { name: "Home" })).data.id;
    const share = (await admin.post("/api/folders", { name: "For Bruno" })).data.id;
    const a = await upload(admin, home), hidden = await upload(admin, home);
    await admin.post("/api/photos/folders", { ids: [a], folderId: share, add: true });
    await admin.post(`/api/folders/${share}/share`, { people: [otherId], share: true });

    expect(ids(await other.get(`/api/photos?scope=shared&folder=${share}`))).toEqual([a]);
    expect((await other.get(`/api/photos/${a}/file`)).status).toBe(200);
    expect((await other.get(`/api/photos/${hidden}/file`)).status).toBe(404);
    // the owner's folders aren't shown to someone else
    expect((await other.get(`/api/photos/${a}`)).data.photo.folderIds).toEqual([]);
    const sf = (await other.get("/api/shared-folders")).data.folders;
    expect(sf[0]).toMatchObject({ count: 1, covers: [a] });

    const link = await admin.post("/api/links", { folderId: share, title: "x" });
    expect((await admin.get("/api/links")).data.links.find((l: { id: string }) => l.id === link.data.id)).toMatchObject({ count: 1 });

    // taken out of the shared folder: no longer visible
    await admin.post("/api/photos/folders", { ids: [a], folderId: share, add: false });
    expect((await other.get(`/api/photos/${a}/file`)).status).toBe(404);
  });

  it("refuses someone else's folder or photo (404) and malformed requests (400)", async () => {
    const { client: admin } = await setUp(app);
    const { client: other } = await second(admin);
    const mine = (await admin.post("/api/folders", { name: "Mine" })).data.id;
    const theirsFolder = (await other.post("/api/folders", { name: "Theirs" })).data.id;
    const pid = await upload(admin);
    const theirs = await upload(other);
    expect((await other.post("/api/photos/folders", { ids: [theirs], folderId: mine, add: true })).status).toBe(404);
    expect((await other.post("/api/photos/folders", { ids: [pid], folderId: theirsFolder, add: true })).status).toBe(404);
    expect((await other.post("/api/photos/folders", { ids: [pid], folderId: theirsFolder, add: false })).status).toBe(404);
    expect((await admin.get(`/api/photos/${pid}`)).data.photo.folderIds).toEqual([]);
    expect((await admin.post("/api/photos/folders", { ids: [pid], folderId: null, add: true })).status).toBe(400);
    expect((await admin.post("/api/photos/folders", { ids: [pid], folderId: mine })).status).toBe(400);
    expect((await admin.post("/api/photos/folders", { ids: [], folderId: mine, add: true })).status).toBe(400);
    expect((await admin.post("/api/photos/folders", { ids: [pid], folderId: mine, add: true, extra: 1 })).status).toBe(400);
  });
});

describe("migration 7", () => {
  it("keeps each item in the folder it was in, and can run again", async () => {
    const { client } = await setUp(app);
    const f = (await client.post("/api/folders", { name: "Old" })).data.id;
    const a = await upload(client), b = await upload(client);
    // as 1.0.x left it: the folder on the photo row, no photo_folders table
    app.db.exec("DROP TABLE photo_folders; DELETE FROM schema_migrations WHERE version = 7;");
    app.db.prepare("UPDATE photos SET folder_id = ? WHERE id = ?").run(f, a);
    migrate(app.db);
    migrate(app.db);
    expect((await client.get(`/api/photos/${a}`)).data.photo.folderIds).toEqual([f]);
    expect((await client.get(`/api/photos/${b}`)).data.photo.folderIds).toEqual([]);
    expect((await client.get("/api/folders")).data).toMatchObject({ notInFolder: 1, total: 2 });
  });
});

describe("folder covers", () => {
  it("uses the chosen photos in order, drops one taken out, and goes back to the latest", async () => {
    const { client } = await setUp(app);
    const f = (await client.post("/api/folders", { name: "Trips" })).data.id;
    const sub = (await client.post("/api/folders", { name: "Porto", parentId: f })).data.id;
    const a = await upload(client, f), b = await upload(client, f), c = await upload(client, sub);
    const folder = async () => (await client.get("/api/folders")).data.folders.find((x: { id: string }) => x.id === f);
    expect((await folder()).coverChosen).toBe(false);
    expect((await client.put(`/api/folders/${f}/cover`, { ids: [c, a] })).status).toBe(200); // a subfolder's photo is fine
    expect(await folder()).toMatchObject({ covers: [c, a], coverChosen: true });
    await client.post("/api/photos/folders", { ids: [c], folderId: sub, add: false });
    expect((await folder()).covers).toEqual([a]);
    expect((await client.put(`/api/folders/${f}/cover`, { ids: [] })).status).toBe(200);
    expect(await folder()).toMatchObject({ coverChosen: false });
    expect((await folder()).covers.sort()).toEqual([a, b].sort());
  });

  it("a shared folder shows its chosen cover to the people it's shared with", async () => {
    const { client: admin } = await setUp(app);
    const { client: other, id: otherId } = await second(admin);
    const f = (await admin.post("/api/folders", { name: "Shared" })).data.id;
    const a = await upload(admin, f); await upload(admin, f);
    await admin.put(`/api/folders/${f}/cover`, { ids: [a] });
    await admin.post(`/api/folders/${f}/share`, { people: [otherId], share: true });
    expect((await other.get("/api/shared-folders")).data.folders[0].covers).toEqual([a]);
  });

  it("refuses photos outside the folder (400), someone else's folder or photo (404), and more than 4 (400)", async () => {
    const { client: admin } = await setUp(app);
    const { client: other } = await second(admin);
    const f = (await admin.post("/api/folders", { name: "Mine" })).data.id;
    const inside = await upload(admin, f), outside = await upload(admin);
    const theirs = await upload(other);
    expect((await admin.put(`/api/folders/${f}/cover`, { ids: [outside] })).status).toBe(400);
    expect((await admin.put(`/api/folders/${f}/cover`, { ids: [theirs] })).status).toBe(404);
    expect((await other.put(`/api/folders/${f}/cover`, { ids: [] })).status).toBe(404);
    expect((await admin.put(`/api/folders/${f}/cover`, { ids: [inside, inside, inside, inside, inside] })).status).toBe(400);
    expect((await admin.put(`/api/folders/${f}/cover`, { ids: "x" })).status).toBe(400);
  });

  it("a folder's total counts everything below it, each item once; count stays what it holds itself", async () => {
    const { client } = await setUp(app);
    const top = (await client.post("/api/folders", { name: "Wedding" })).data.id;
    const a = (await client.post("/api/folders", { name: "Ceremony", parentId: top })).data.id;
    const b = (await client.post("/api/folders", { name: "Party", parentId: top })).data.id;
    const deep = (await client.post("/api/folders", { name: "Dance", parentId: b })).data.id;
    const x = await upload(client, a); await upload(client, b); await upload(client, deep);
    await client.post("/api/photos/folders", { ids: [x], folderId: b, add: true }); // in two subfolders: counts once
    const f = (await client.get("/api/folders")).data.folders as { id: string; count: number; total: number }[];
    const by = (id: string) => f.find((y) => y.id === id)!;
    expect([by(top).count, by(top).total]).toEqual([0, 3]);
    expect([by(b).count, by(b).total]).toEqual([2, 3]);
    expect([by(a).total, by(deep).total]).toEqual([1, 1]);
  });
});
