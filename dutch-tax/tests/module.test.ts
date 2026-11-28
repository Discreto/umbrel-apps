import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { createTaxRouter, memoryStorage } from "../server/src/module";

const host = () => {
  const storage = memoryStorage();
  const app = new Hono().basePath("/api");
  app.get("/health", (c) => c.json({ host: true }));
  app.route("/tax", createTaxRouter({ storage, newId: () => "f1" }));
  return { app, storage };
};

describe("module mounted in a host app", () => {
  it("serves the tax API under the host's prefix and leaves host routes alone", async () => {
    const { app } = host();
    expect(await (await app.request("/api/health")).json()).toEqual({ host: true });
    const r = await (await app.request("/api/tax/state")).json();
    expect(r.state.years).toBeTypeOf("object");
    expect(r.settings.hasKey).toBe(false);
  });
  it("saves state, settings and documents through the host storage", async () => {
    const { app, storage } = host();
    const st = (await (await app.request("/api/tax/state")).json()).state;
    await app.request("/api/tax/state", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...st, name: "Alex" }) });
    expect(JSON.parse(storage.dump().state).name).toBe("Alex");
    await app.request("/api/tax/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ apiKey: "sk-ant-test-1234" }) });
    expect(JSON.parse(storage.dump().settings).apiKey).toBe("sk-ant-test-1234");
    const up = await app.request("/api/tax/files", { method: "POST", headers: { "content-type": "text/plain", "x-file-name": "a.txt" }, body: "hello" });
    expect(up.status).toBe(200);
    const f = await app.request("/api/tax/files/f1");
    expect(await f.text()).toBe("hello");
    const exp = await (await app.request("/api/tax/export")).text();
    expect(exp).not.toContain("sk-ant-test-1234");
  });
});
