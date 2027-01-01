import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addPerson, Client, setUp, startApp, type TestApp } from "./helpers.js";

const FANTASTIC = "zpka_" + "f".repeat(30); // made up, low entropy so secret scanners don't take it for a real one

describe("Settings → APIs", () => {
  let app: TestApp, client: Client;
  beforeEach(async () => { app = await startApp(); ({ client } = await setUp(app)); });
  afterEach(async () => { await app.close(); });

  it("lists the APIs with only whether a key is saved; saves and removes the fantastic.jobs key", async () => {
    expect((await client.get("/api/settings/apis")).data).toEqual({ apis: { anthropic: { keySet: false, keyHint: "" }, fantastic: { keySet: false, keyHint: "" } }, myKeys: { managed: false, port: 0 } });
    const r = await client.put("/api/settings/apis/fantastic", { key: FANTASTIC });
    expect(r.status).toBe(200);
    expect(r.data.apis.fantastic.keySet).toBe(true);
    expect(r.text).not.toContain("f".repeat(20));
    expect((await client.get("/api/jobfeed")).data.settings.fantasticKeySet).toBe(true);   // the key the job feed uses
    expect((await client.del("/api/settings/apis/fantastic")).data.apis.fantastic.keySet).toBe(false);
  });

  it("refuses unknown APIs, malformed keys and non-admins", async () => {
    expect((await client.put("/api/settings/apis/openai", { key: "sk-" + "o".repeat(40) })).status).toBe(404);
    expect((await client.put("/api/settings/apis/anthropic", { key: "short" })).status).toBe(400);
    expect((await client.put("/api/settings/apis/anthropic", { key: "sk-ant-" + "a".repeat(30) + "<x>" })).status).toBe(400);
    expect((await client.put("/api/settings/apis/fantastic", { key: FANTASTIC, url: "https://evil.example" })).status).toBe(400);
    const { client: other } = await addPerson(app, client);
    expect((await other.get("/api/settings/apis")).status).toBe(403);
    expect((await other.put("/api/settings/apis/fantastic", { key: FANTASTIC })).status).toBe(403);
    expect((await other.del("/api/settings/apis/anthropic")).status).toBe(403);
  });
});
