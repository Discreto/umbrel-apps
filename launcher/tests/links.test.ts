import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanLink } from "../server/src/routes/links.js";
import { migrate } from "../server/src/db.js";
import { addPerson, setUp, startApp, type Client, type TestApp } from "./helpers.js";

describe("tiles", () => {
  it("accepts only plain http(s) links", () => {
    expect(cleanLink("myparcels.example.com")).toBe("https://myparcels.example.com/");
    expect(cleanLink("http://192.168.178.56:8123")).toBe("http://192.168.178.56:8123/");
    for (const bad of ["", "javascript:alert(1)", "data:text/html,x", "https://u:p@x.example.com", "ftp://x.example.com", "x".repeat(501)]) expect(cleanLink(bad), bad).toBeNull();
  });

  let app: TestApp, client: Client;
  beforeEach(async () => { app = await startApp(); ({ client } = await setUp(app)); });
  afterEach(async () => { await app.close(); });

  it("adds, edits, reorders and removes tiles", async () => {
    const a = await client.post("/api/links", { name: "MyParcels", url: "myparcels.example.com", note: "Packages", icon: "myparcels" });
    expect(a.status).toBe(201);
    expect(a.data.link).toMatchObject({ name: "MyParcels", url: "https://myparcels.example.com/", icon: "myparcels", position: 0 });
    const b = await client.post("/api/links", { name: "Home Assistant", url: "https://ha.example.com" });
    expect(b.data.link.position).toBe(1);
    expect((await client.post("/api/links", { name: "Again", url: "https://ha.example.com" })).status).toBe(400); // no duplicates
    expect((await client.post("/api/links", { name: "x", url: "https://x.example.com", icon: "evil" })).status).toBe(400);
    expect((await client.req("PATCH", `/api/links/${b.data.link.id}`, { json: { name: "HA" } })).data.link).toMatchObject({ name: "HA", url: "https://ha.example.com/" });
    expect((await client.req("PATCH", `/api/links/${b.data.link.id}`, { json: { url: "javascript:x" } })).status).toBe(400);
    expect((await client.req("PUT", "/api/links-order", { json: { ids: [b.data.link.id, a.data.link.id] } })).status).toBe(200);
    expect((await client.get("/api/links")).data.links.map((l: { name: string }) => l.name)).toEqual(["HA", "MyParcels"]);
    expect((await client.req("PUT", "/api/links-order", { json: { ids: [b.data.link.id] } })).status).toBe(400); // every tile once
    expect((await client.del(`/api/links/${a.data.link.id}`)).status).toBe(200);
    expect((await client.get("/api/links")).data.links).toHaveLength(1);
  });

  it("lists the known apps and remembers which were added automatically", async () => {
    const c = await client.get("/api/catalogue");
    expect(c.data.autoAdd).toBe(true);
    expect(c.data.seen).toEqual([]);
    expect(c.data.apps.find((a: { sub: string }) => a.sub === "dashboard")).toMatchObject({ name: "Umbrel", auto: true });
    expect(c.data.apps.find((a: { sub: string }) => a.sub === "homeassistant").auto).toBe(false);
    expect((await client.post("/api/catalogue/seen", { subs: ["myflights", "dashboard", "evil"] })).status).toBe(200);
    expect((await client.get("/api/catalogue")).data.seen).toEqual(["myflights", "dashboard"]); // unknown names dropped
    expect((await client.post("/api/catalogue/seen", { subs: "x" })).status).toBe(400);
    // MyGallery moved from mypictures. to mygallery.: the old name counts as the new one
    await client.post("/api/catalogue/seen", { subs: ["mypictures"] });
    expect((await client.get("/api/catalogue")).data.seen).toContain("mygallery");
    expect((await client.put("/api/catalogue/auto-add", { autoAdd: false })).status).toBe(200);
    expect((await client.get("/api/catalogue")).data.autoAdd).toBe(false);
    expect((await client.put("/api/catalogue/auto-add", { autoAdd: "no" })).status).toBe(400);
  });

  it("knows the icons of the store apps, Umbrel and the suggested apps", async () => {
    for (const icon of ["mycollections", "mypictures", "myflights", "umbrel", "homeassistant", "files"])
      expect((await client.post("/api/links", { name: icon, url: `https://${icon}.example.com`, icon })).status).toBe(201);
  });

  it("exports and deletes everything", async () => {
    await client.post("/api/links", { name: "Files", url: "https://files.example.com" });
    const ex = await client.get("/api/export/all");
    expect(ex.status).toBe(200);
    expect(ex.text).toContain("files.example.com");
    expect((await client.post("/api/data/delete-all", { confirm: "DELETE" })).status).toBe(200);
    expect((await client.get("/api/links")).data.links).toEqual([]);
  });
});

describe("each person their own tiles", () => {
  let app: TestApp;
  beforeEach(async () => { app = await startApp(); });
  afterEach(async () => { await app.close(); });

  it("someone else's tiles are invisible and untouchable (404), and delete-all only deletes yours", async () => {
    const { client: admin } = await setUp(app);
    const { client: other } = await addPerson(app, admin);
    const mine = (await admin.post("/api/links", { name: "Mine", url: "https://mine.example.com" })).data.link.id as string;
    expect((await other.get("/api/links")).data.links).toEqual([]);
    expect((await other.req("PATCH", `/api/links/${mine}`, { json: { name: "Taken" } })).status).toBe(404);
    expect((await other.del(`/api/links/${mine}`)).status).toBe(404);
    expect((await other.put("/api/links-order", { ids: [mine] })).status).toBe(400);
    // the same address is fine for someone else
    expect((await other.post("/api/links", { name: "Theirs", url: "https://mine.example.com" })).status).toBe(201);
    expect((await other.post("/api/data/delete-all", { confirm: "DELETE" })).status).toBe(200);
    expect((await admin.get("/api/links")).data.links.map((l: { name: string }) => l.name)).toEqual(["Mine"]);
    // catalogue choices are per person too
    expect((await other.put("/api/catalogue/auto-add", { autoAdd: false })).status).toBe(200);
    expect((await admin.get("/api/catalogue")).data.autoAdd).toBe(true);
  });

  it("existing tiles go to the admin when updating from a single-person version", async () => {
    const { client: admin } = await setUp(app);
    await admin.post("/api/links", { name: "Old", url: "https://old.example.com" });
    app.db.exec("UPDATE links SET owner_id = NULL; DELETE FROM schema_migrations WHERE version = 2; ALTER TABLE users DROP COLUMN role; ALTER TABLE users DROP COLUMN status; DROP INDEX links_owner; ALTER TABLE links DROP COLUMN owner_id;");
    migrate(app.db);
    expect((await admin.get("/api/links")).data.links).toHaveLength(1);
    expect((await admin.get("/api/auth/status")).data.user.role).toBe("admin");
  });
});
