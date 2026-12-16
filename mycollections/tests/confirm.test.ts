import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addPerson, Client, setUp, startApp, type TestApp, TAVILY_TEST_KEY } from "./helpers.js";

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4c40000000049454e44ae426082", "hex");

// "Confirm what the AI read before searching" (1.11.0): the run stops after the photo is read, the owner corrects it
describe("confirm what the AI read before searching", () => {
  let app: TestApp, client: Client;
  beforeEach(async () => { app = await startApp(); ({ client } = await setUp(app)); });
  afterEach(async () => { await app.close(); });

  const poll = async (job: string, until: (d: any) => boolean) => {
    for (let i = 0; i < 200; i++) { const d = (await client.get(`/api/describe-jobs/${job}`)).data; if (until(d)) return d; await new Promise((ok) => setTimeout(ok, 20)); }
    throw new Error("never");
  };

  it("is off by default, only an admin turns it on, and the run waits for the owner's corrections", async () => {
    expect((await client.get("/api/settings/ai")).data.confirmReading).toBe(false);
    expect((await new Client(app.base).put("/api/settings/ai/confirm-reading", { on: true })).status).toBe(401);
    const { client: other } = await addPerson(app, client);
    expect((await other.put("/api/settings/ai/confirm-reading", { on: true })).status).toBe(403);
    expect((await client.put("/api/settings/ai/confirm-reading", { on: "yes" })).status).toBe(400);
    expect((await client.put("/api/settings/ai/confirm-reading", { on: true })).data).toEqual({ confirmReading: true });

    const c = (await client.post("/api/collections", { name: "Lanyards" })).data.id;
    const item = (await client.post(`/api/collections/${c}/items`, { name: "Teal" })).data.item;
    const ph = (await client.req("POST", `/api/items/${item.id}/photos`, { body: PNG, headers: { "content-type": "image/png" } })).data.id;
    app.db.prepare("INSERT INTO settings (key, value) VALUES ('ollama_url', 'http://127.0.0.1:11434')").run();
    await client.put("/api/settings/search", { provider: "tavily", key: TAVILY_TEST_KEY });
    const job = (await client.post(`/api/photos/${ph}/describe`, {})).data.job as string;
    const waiting = await poll(job, (d) => d.stage === "confirming");
    expect(waiting.reading).toEqual({ category: "lanyard", country: "", inscriptions: ["RIO 2016", "OLYMPI"] });
    // only the owner of the run, a well-formed reading, and only while it waits
    expect((await other.post(`/api/describe-jobs/${job}/reading`, { reading: null })).status).toBe(404);
    expect((await client.post(`/api/describe-jobs/${job}/reading`, { reading: { category: "x", country: "y", inscriptions: "RIO" } })).status).toBe(400);
    expect((await client.post(`/api/describe-jobs/${job}/reading`, { reading: { category: "<b>", country: "", inscriptions: [] } })).status).toBe(400);
    expect((await client.post(`/api/describe-jobs/${job}/reading`, { reading: { category: "lanyard", country: "Brazil", inscriptions: Array(13).fill("x") } })).status).toBe(400);
    expect((await client.post(`/api/describe-jobs/${job}/reading`, { reading: { category: "Woven lanyard", country: "Brazil", inscriptions: ["RIO 2016", ""] } })).status).toBe(200);
    const done = await poll(job, (d) => d.status !== "running");
    expect(done.status).toBe("done");
    expect(done.suggestion).toMatchObject({ category: "woven lanyard", country: "Brazil", inscriptions: ["RIO 2016"] });
    expect(JSON.stringify(done)).not.toContain("trace");          // the run's trace goes to the log only
    expect((await client.post(`/api/describe-jobs/${job}/reading`, { reading: null })).status).toBe(409);
    expect((await client.post("/api/describe-jobs/00000000-0000-4000-8000-000000000000/reading", { reading: null })).status).toBe(404);
  });

  it("off: the run doesn't stop", async () => {
    const c = (await client.post("/api/collections", { name: "Lanyards" })).data.id;
    const item = (await client.post(`/api/collections/${c}/items`, { name: "Teal" })).data.item;
    const ph = (await client.req("POST", `/api/items/${item.id}/photos`, { body: PNG, headers: { "content-type": "image/png" } })).data.id;
    app.db.prepare("INSERT INTO settings (key, value) VALUES ('ollama_url', 'http://127.0.0.1:11434')").run();
    const job = (await client.post(`/api/photos/${ph}/describe`, {})).data.job as string;
    const done = await poll(job, (d) => d.status !== "running");
    expect(done.status).toBe("done");
  });
});
