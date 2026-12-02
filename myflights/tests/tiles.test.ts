import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Client, setUp, startApp, tileCalls, type TestApp } from "./helpers.js";

let app: TestApp;
beforeEach(async () => { tileCalls.length = 0; app = await startApp(); });
afterEach(async () => { await app.close(); });

describe("map tiles", () => {
  it("fetches a tile once from OpenStreetMap and serves it from the cache after", async () => {
    const { client } = await setUp(app);
    const a = await client.get("/api/map-tiles/5/15/10.png");
    expect(a.status).toBe(200);
    expect(a.headers.get("content-type")).toBe("image/png");
    expect(tileCalls).toEqual(["https://tile.openstreetmap.org/5/15/10.png"]);
    expect((await client.get("/api/map-tiles/5/15/10.png")).status).toBe(200);
    expect(tileCalls).toHaveLength(1);
    expect(fs.statSync(path.join(app.dataDir, "tiles", "5", "15", "10.png")).mode & 0o777).toBe(0o600);
  });

  it("refuses anything but valid tile numbers, and needs a sign-in", async () => {
    const { client } = await setUp(app);
    for (const bad of ["11/0/0.png", "5/32/0.png", "5/0/32.png", "-1/0/0.png", "5/..%2F..%2Fetc/passwd", "a/b/c.png"])
      expect((await client.get(`/api/map-tiles/${bad}`)).status, bad).toBe(404);
    expect(tileCalls).toHaveLength(0);
    expect((await new Client(app.base).get("/api/map-tiles/1/0/0.png")).status).toBe(401);
  });
});
