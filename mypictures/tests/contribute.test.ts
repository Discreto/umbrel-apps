import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addPerson, Client, setUp, startApp, type TestApp } from "./helpers.js";

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);

let app: TestApp;
beforeEach(async () => { app = await startApp(); });
afterEach(async () => { await app.close(); });

const upload = async (c: Client, folder = "") => (await c.req("POST", "/api/photos", { body: JPEG, headers: { "content-type": "image/jpeg", "x-folder": folder } })).data.id as string;
const ids = (r: { data: { photos: { id: string }[] } }) => r.data.photos.map((p) => p.id).sort();

/** The admin's folder "Family", shared with Bruno (view-only unless canAdd), and Carla who it isn't shared with. */
async function family(canAdd?: boolean) {
  const { client: admin } = await setUp(app);
  const bruno = await addPerson(app, admin, "bruno");
  const carla = await addPerson(app, admin, "carla");
  const folder = (await admin.post("/api/folders", { name: "Family" })).data.id as string;
  const sub = (await admin.post("/api/folders", { name: "Christmas", parentId: folder })).data.id as string;
  expect((await admin.post(`/api/folders/${folder}/share`, { people: [bruno.id], share: true, ...(canAdd === undefined ? {} : { canAdd }) })).status).toBe(200);
  return { admin, bruno, carla, folder, sub };
}

describe("shared folders where people can add", () => {
  it("view-only by default: an upload into the shared folder lands outside it, in the uploader's own photos", async () => {
    const { admin, bruno, folder } = await family();
    const own = await upload(admin, folder);
    expect((await bruno.client.get("/api/shared-folders")).data.folders[0].canAdd).toBe(false);
    const p = await upload(bruno.client, folder);
    expect(ids(await admin.get(`/api/photos?folder=${folder}`))).toEqual([own]);
    expect(ids(await bruno.client.get("/api/photos?folder=none"))).toEqual([p]);
    expect((await admin.get(`/api/photos/${p}`)).status).toBe(404);
  });

  it("with Can add: the upload is in the folder for the owner and everyone it is shared with, and stays the uploader's", async () => {
    const { admin, bruno, carla, folder, sub } = await family(true);
    const dora = await addPerson(app, admin, "dora");
    await admin.post(`/api/folders/${folder}/share`, { people: [dora.id], share: true });
    expect((await admin.get(`/api/folders/${folder}/sharing`)).data.people).toEqual([
      { id: bruno.id, name: "bruno", canAdd: true }, { id: dora.id, name: "dora", canAdd: false }]);
    expect((await bruno.client.get("/api/shared-folders")).data.folders[0].canAdd).toBe(true);

    const own = await upload(admin, folder);
    const p = await upload(bruno.client, folder);
    const q = await upload(bruno.client, sub); // a subfolder of the shared one counts too
    // the owner sees it in their folder, read-only, with who added it
    expect(ids(await admin.get(`/api/photos?folder=${folder}`))).toEqual([own, p].sort());
    const seen = (await admin.get(`/api/photos/${p}`)).data.photo;
    expect(seen).toMatchObject({ mine: false, owner: "bruno", folderIds: [] });
    expect((await admin.get(`/api/photos/${p}/file`)).status).toBe(200);
    expect((await admin.get("/api/folders")).data.folders.find((f: { id: string }) => f.id === folder).count).toBe(2);
    // the uploader sees it in the shared folder, owns it, and the owner's folder ids don't leak into their own list
    expect(ids(await bruno.client.get(`/api/photos?scope=shared&folder=${folder}`))).toEqual([own, p, q].sort());
    expect((await bruno.client.get(`/api/photos/${p}`)).data.photo).toMatchObject({ mine: true, folderIds: [] });
    expect((await bruno.client.get("/api/folders")).data.notInFolder).toBe(2);
    // someone else it is shared with sees it; someone it isn't shared with doesn't
    expect(ids(await dora.client.get(`/api/photos?scope=shared&folder=${folder}`))).toEqual([own, p, q].sort());
    expect((await carla.client.get(`/api/photos/${p}`)).status).toBe(404);
    expect((await carla.client.get(`/api/photos?scope=shared&folder=${folder}`)).status).toBe(404);
  });

  it("the uploader can't change or delete the owner's photos, nor the folder; Dora (view-only) can't add", async () => {
    const { admin, bruno, folder } = await family(true);
    const dora = await addPerson(app, admin, "dora");
    await admin.post(`/api/folders/${folder}/share`, { people: [dora.id], share: true, canAdd: false });
    const own = await upload(admin, folder);
    expect((await bruno.client.post("/api/photos/delete", { ids: [own] })).status).toBe(404);
    expect((await bruno.client.req("PATCH", `/api/photos/${own}`, { json: { caption: "mine now" } })).status).toBe(404);
    expect((await bruno.client.post("/api/photos/folders", { ids: [own], folderId: folder, add: false })).status).toBe(404);
    expect((await bruno.client.req("PATCH", `/api/folders/${folder}`, { json: { name: "Taken" } })).status).toBe(404);
    expect((await bruno.client.post(`/api/folders/${folder}/share`, { people: [dora.id], share: true, canAdd: true })).status).toBe(404);
    // moving an existing photo into someone else's folder is not "adding": refused
    const loose = await upload(bruno.client);
    expect((await bruno.client.post("/api/photos/folders", { ids: [loose], folderId: folder, add: true })).status).toBe(404);
    expect((await bruno.client.post("/api/photos/move", { ids: [loose], folderId: folder })).status).toBe(404);
    const d = await upload(dora.client, folder);
    expect(ids(await admin.get(`/api/photos?folder=${folder}`))).toEqual([own]);
    expect((await admin.get(`/api/photos/${d}`)).status).toBe(404);
  });

  it("the owner can take someone's photo out of the folder but not delete or edit it; the uploader still has it", async () => {
    const { admin, bruno, folder } = await family(true);
    const p = await upload(bruno.client, folder);
    expect((await admin.post("/api/photos/delete", { ids: [p] })).status).toBe(404);
    expect((await admin.req("PATCH", `/api/photos/${p}`, { json: { caption: "x" } })).status).toBe(404);
    expect((await admin.post("/api/photos/folders", { ids: [p], folderId: folder, add: false })).status).toBe(200);
    expect(ids(await admin.get(`/api/photos?folder=${folder}`))).toEqual([]);
    expect((await admin.get(`/api/photos/${p}`)).status).toBe(404);
    expect((await bruno.client.get(`/api/photos/${p}`)).status).toBe(200);
  });

  it("turning Can add off (or stopping the share) stops new uploads going in; what was added stays", async () => {
    const { admin, bruno, folder } = await family(true);
    const before = await upload(bruno.client, folder);
    // sharing again without canAdd keeps the current setting
    await admin.post(`/api/folders/${folder}/share`, { people: [bruno.id], share: true });
    expect((await bruno.client.get("/api/shared-folders")).data.folders[0].canAdd).toBe(true);
    await admin.post(`/api/folders/${folder}/share`, { people: [bruno.id], share: true, canAdd: false });
    const after = await upload(bruno.client, folder);
    expect(ids(await admin.get(`/api/photos?folder=${folder}`))).toEqual([before]);
    expect(ids(await bruno.client.get("/api/photos?folder=none"))).toContain(after);
    await admin.post(`/api/folders/${folder}/share`, { people: [bruno.id], share: false });
    expect((await bruno.client.get(`/api/photos?scope=shared&folder=${folder}`)).status).toBe(404);
  });

  it("a bad canAdd is 400, and the upload is logged as going into someone else's folder", async () => {
    const { admin, bruno, folder } = await family(true);
    expect((await admin.post(`/api/folders/${folder}/share`, { people: [bruno.id], share: true, canAdd: "yes" })).status).toBe(400);
    await upload(bruno.client, folder);
    const ev = app.db.prepare("SELECT detail FROM security_events WHERE event = 'photo_added' ORDER BY rowid DESC LIMIT 1").get() as { detail: string } | undefined;
    expect(ev?.detail ?? "").toContain(folder);
  });

  it("nobody signed in gets 401 on the sharing routes", async () => {
    const { folder } = await family(true);
    const anon = new Client(app.base);
    expect((await anon.get(`/api/folders/${folder}/sharing`)).status).toBe(401);
    expect((await anon.post(`/api/folders/${folder}/share`, { people: ["x"], share: true, canAdd: true })).status).toBe(401);
    expect((await anon.req("POST", "/api/photos", { body: JPEG, headers: { "content-type": "image/jpeg", "x-folder": folder } })).status).toBe(401);
  });
});
