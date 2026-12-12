import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { forgetQueue } from "../server/src/ai/queue.js";
import { aiCalls, closeSlowGate, slowGate, fakeQueue, Client, setUp, startApp, type TestApp } from "./helpers.js";

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4c40000000049454e44ae426082", "hex");
const TOKEN = `mycollections.${"a".repeat(64)}`;

describe("the shared AI Queue", () => {
  let app: TestApp, client: Client;
  beforeEach(async () => {
    process.env.AI_QUEUE_URL = "http://ai-queue.test";
    process.env.AI_QUEUE_TOKEN = TOKEN;
    fakeQueue.up = true; fakeQueue.position = null; forgetQueue();
    app = await startApp(); ({ client } = await setUp(app));
    aiCalls.length = 0;
  });
  afterEach(async () => { delete process.env.AI_QUEUE_URL; delete process.env.AI_QUEUE_TOKEN; slowGate.open(); await app.close(); });

  async function photo() {
    const c = (await client.post("/api/collections", { name: "Pins" })).data.id;
    const item = (await client.post(`/api/collections/${c}/items`, { name: "X" })).data.item;
    return (await client.req("POST", `/api/items/${item.id}/photos`, { body: PNG, headers: { "content-type": "image/png" } })).data.id as string;
  }
  const chats = () => aiCalls.filter((x) => x.url.endsWith("/api/chat"));

  it("sends Ollama calls through the queue with this app's token and the run's ticket, and shows who is ahead there", async () => {
    app.db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('ollama_model', 'slow-model')").run();
    closeSlowGate();
    const ph = await photo();
    const start = await client.post(`/api/photos/${ph}/describe`, {});
    expect(start.status).toBe(202);
    for (let i = 0; i < 50 && !chats().length; i++) await new Promise((ok) => setTimeout(ok, 10));
    const call = chats()[0]!;
    expect(call.url).toBe("http://ai-queue.test/api/chat");
    expect(call.headers).toMatchObject({ authorization: `Bearer ${TOKEN}`, "x-queue-label": "MyCollections", "x-queue-model": "slow-model" });
    const ticket = call.headers!["x-queue-ticket"]!;
    expect(ticket).toMatch(/^[A-Za-z0-9_-]{16}$/);

    // two requests from other apps are ahead in the shared line (names come back cleaned, each once)
    fakeQueue.position = { position: 2, ahead: ["CV Matcher", "CV Matcher<script>"] };
    const r = await client.get(`/api/describe-jobs/${start.data.job}`);
    expect(r.data).toMatchObject({ status: "running", stage: "looking", ahead: 0, shared: { ahead: 2, apps: ["CV Matcher", "CV Matcherscript"] } });
    expect(r.data.step).toMatchObject({ done: 0 });                                          // 1.5.6: how far the run is (the photo's look is the first call)
    expect(r.data.step.total).toBeGreaterThanOrEqual(2);
    expect(aiCalls.some((x) => x.url === `http://ai-queue.test/queue/position?ticket=${ticket}` && x.headers?.authorization === `Bearer ${TOKEN}`)).toBe(true);
    // its turn: nothing about the shared line any more
    fakeQueue.position = { position: 0, ahead: [] };
    expect((await client.get(`/api/describe-jobs/${start.data.job}`)).data.shared).toBeUndefined();
    slowGate.open();
    let done: any;
    for (let i = 0; i < 100; i++) { done = (await client.get(`/api/describe-jobs/${start.data.job}`)).data; if (done.status !== "running") break; await new Promise((ok) => setTimeout(ok, 20)); }
    expect(done.status).toBe("done");
    // every call of the run used the same ticket, and the token went only to the queue
    expect(new Set(chats().map((c) => c.headers!["x-queue-ticket"]))).toEqual(new Set([ticket]));
    expect(aiCalls.filter((x) => x.headers?.authorization?.includes(TOKEN)).every((x) => x.url.startsWith("http://ai-queue.test/"))).toBe(true);
    expect((await client.get("/api/settings/ai")).data.queue).toBe(true);
  });

  it("a different Ollama address in Settings is used directly, without the queue or its token", async () => {
    app.db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('ollama_url', 'http://127.0.0.1:11434')").run();
    const ph = await photo();
    const start = await client.post(`/api/photos/${ph}/describe`, {});
    let r: any;
    for (let i = 0; i < 50; i++) { r = (await client.get(`/api/describe-jobs/${start.data.job}`)).data; if (r.status !== "running") break; await new Promise((ok) => setTimeout(ok, 20)); }
    expect(r.status).toBe("done");
    expect(chats().every((c) => c.url === "http://127.0.0.1:11434/api/chat" && !c.headers?.authorization)).toBe(true);
    expect((await client.get("/api/settings/ai")).data.queue).toBe(false);
  });

  it("without the queue (not installed, not answering, or no valid token) Ollama is called directly", async () => {
    fakeQueue.up = false; forgetQueue();
    expect((await client.get("/api/settings/ai")).data.queue).toBe(false);
    process.env.AI_QUEUE_TOKEN = "not-a-token"; fakeQueue.up = true; forgetQueue();
    expect((await client.get("/api/settings/ai")).data.queue).toBe(false);
    expect(aiCalls.filter((x) => x.url.startsWith("http://ai-queue.test/"))).toHaveLength(1); // only the health check while it was down
  });
});
