import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addPerson, Client, setUp, startApp, tileCalls, type TestApp } from "./helpers.js";

let app: TestApp;
beforeEach(async () => { tileCalls.length = 0; app = await startApp(); });
afterEach(async () => { await app.close(); });

describe("map tiles", () => {
  it("fetches a tile once from OpenStreetMap and serves it from the cache after, also for the quiet map", async () => {
    const { client } = await setUp(app);
    const a = await client.get("/api/map-tiles/standard/5/15/10.png");
    expect(a.status).toBe(200);
    expect(a.headers.get("content-type")).toBe("image/png");
    expect(tileCalls).toEqual(["https://tile.openstreetmap.org/5/15/10.png"]);
    expect((await client.get("/api/map-tiles/quiet/5/15/10.png")).status).toBe(200);
    expect(tileCalls).toHaveLength(1);
    expect(fs.statSync(path.join(app.dataDir, "tiles", "5", "15", "10.png")).mode & 0o777).toBe(0o600);
  });

  it("keeps each style's tiles apart, and serves a JPEG as a JPEG", async () => {
    const { client } = await setUp(app);
    for (const s of ["humanitarian", "cycling", "topographic"]) expect((await client.get(`/api/map-tiles/${s}/5/15/10.png`)).status).toBe(200);
    const sat = await client.get("/api/map-tiles/satellite/5/15/10.png");
    expect(sat.headers.get("content-type")).toBe("image/jpeg");
    expect(tileCalls.map((u) => new URL(u).host)).toEqual(["a.tile.openstreetmap.fr", "a.tile-cyclosm.openstreetmap.fr", "a.tile.opentopomap.org", "tiles.maps.eox.at"]);
    expect(tileCalls[3]).toMatch(/\/5\/10\/15\.jpg$/); // row before column there
    expect(fs.readdirSync(path.join(app.dataDir, "tiles")).sort()).toEqual(["cycling", "humanitarian", "satellite", "topographic"]);
  });

  it("refuses unknown styles and anything but valid tile numbers, and needs a sign-in", async () => {
    const { client } = await setUp(app);
    for (const bad of ["standard/11/0/0.png", "standard/5/32/0.png", "standard/5/0/32.png", "standard/-1/0/0.png", "standard/5/..%2F..%2Fetc/passwd", "standard/a/b/c.png", "constructor/1/0/0.png", "..%2Fcovers/1/0/0.png", "https:%2F%2Fevil.example/1/0/0.png"])
      expect((await client.get(`/api/map-tiles/${bad}`)).status, bad).toBe(404);
    expect(tileCalls).toHaveLength(0);
    expect((await new Client(app.base).get("/api/map-tiles/standard/1/0/0.png")).status).toBe(401);
  });

  it("remembers each person's own map style", async () => {
    const { client } = await setUp(app);
    const { client: other } = await addPerson(app, client);
    expect((await client.get("/api/settings/maps")).data).toEqual({ style: "quiet", autoPhotos: true });
    expect((await client.put("/api/settings/maps", { style: "topographic", autoPhotos: false })).data).toEqual({ style: "topographic", autoPhotos: false });
    expect((await other.get("/api/settings/maps")).data.style).toBe("quiet");
    expect((await client.put("/api/settings/maps", { style: "https://evil.example", autoPhotos: true })).status).toBe(400);
    const anon = new Client(app.base);
    expect((await anon.get("/api/settings/maps")).status).toBe(401);
    expect((await anon.put("/api/settings/maps", { style: "quiet", autoPhotos: true })).status).toBe(401);
  });
});
