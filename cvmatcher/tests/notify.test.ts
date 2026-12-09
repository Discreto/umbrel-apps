import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { migrate } from "../server/src/db.js";
import { setUp, startApp, type Client, type TestApp } from "./helpers.js";

const NOTIFY = { ntfyServer: "http://127.0.0.1:8090", ntfyTopic: "cvm-topic-123", lang: "en" };
let app: TestApp, client: Client;
beforeEach(async () => { app = await startApp(); ({ client } = await setUp(app)); });
afterEach(async () => { await app.close(); });

describe("phone notifications", () => {
  it("are ntfy only: a Home Assistant webhook is refused, and saved ones are forgotten", async () => {
    expect((await client.put("/api/settings/notifications", NOTIFY)).status).toBe(200);
    expect((await client.get("/api/settings/notifications")).data).toEqual({ ntfyServer: "http://127.0.0.1:8090", ntfyTopic: "cvm-topic-123", ntfyTokenSet: false, lang: "en" });
    expect((await client.put("/api/settings/notifications", { ...NOTIFY, haWebhook: "http://127.0.0.1:8123/api/webhook/abcdefgh12" })).status).toBe(400);
    // a webhook saved before 1.19: the migration forgets it, and leaves ntfy alone
    for (const k of ["ha_webhook:u1", "ha_webhook_hint:u1"]) app.db.prepare("INSERT INTO settings (key, value) VALUES (?, 'x')").run(k);
    app.db.prepare("DELETE FROM schema_migrations WHERE version = 8").run();
    migrate(app.db);
    const keys = (app.db.prepare("SELECT key FROM settings").all() as { key: string }[]).map((r) => r.key);
    expect(keys.filter((k) => k.startsWith("ha_webhook"))).toEqual([]);
    expect(keys.some((k) => k.startsWith("ntfy_topic:"))).toBe(true);
  });

  it("the test needs a topic, and saving needs a recent password", async () => {
    expect((await client.post("/api/settings/notifications/test", {})).status).toBe(409);
    app.db.prepare("UPDATE sessions SET reauth_at = ?").run(Date.now() - 6 * 60 * 1000);
    expect((await client.put("/api/settings/notifications", NOTIFY)).data.error).toBe("reauth");
  });
});
