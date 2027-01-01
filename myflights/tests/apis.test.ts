import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addPerson, Client, setUp, startApp, type TestApp } from "./helpers.js";

const KEY = "k".repeat(50); // made up, low entropy so secret scanners don't take it for a real one

describe("Settings → APIs (AeroDataBox through RapidAPI)", () => {
  let app: TestApp, client: Client;
  beforeEach(async () => { app = await startApp(); ({ client } = await setUp(app)); });
  afterEach(async () => { await app.close(); });

  it("saves, reports and removes the key without ever sending it back", async () => {
    expect((await client.get("/api/settings/apis")).data).toEqual({ apis: { aerodatabox: { keySet: false, keyHint: "" } }, myKeys: { managed: false, port: 0 } });
    const r = await client.put("/api/settings/apis/aerodatabox", { key: KEY });
    expect(r.status).toBe(200);
    expect(r.data.apis.aerodatabox.keySet).toBe(true);
    expect(r.text).not.toContain("k".repeat(20));
    expect((await client.get("/api/settings/flights")).data.keySet).toBe(true);           // the same key the flight checks use
    expect((await client.del("/api/settings/apis/aerodatabox")).data.apis.aerodatabox.keySet).toBe(false);
  });

  it("refuses other APIs, malformed keys and non-admins", async () => {
    expect((await client.put("/api/settings/apis/aviationstack", { key: KEY })).status).toBe(404);
    expect((await client.put("/api/settings/apis/aerodatabox", { key: "short" })).status).toBe(400);
    expect((await client.put("/api/settings/apis/aerodatabox", { key: KEY, host: "evil.example" })).status).toBe(400);
    const { client: other } = await addPerson(app, client);
    expect((await other.get("/api/settings/apis")).status).toBe(403);
    expect((await other.put("/api/settings/apis/aerodatabox", { key: KEY })).status).toBe(403);
    expect((await other.del("/api/settings/apis/aerodatabox")).status).toBe(403);
  });
});
