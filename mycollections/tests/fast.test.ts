import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { aiCalls, Client, setUp, startApp, type TestApp, TAVILY_TEST_KEY } from "./helpers.js";
import { aiDefaults, ConfigError, loadConfig } from "../server/src/config.js";
import { contextFor } from "../server/src/ai/chat.js";
import { forVision } from "../server/src/ai/research/pipeline.js";
import { cacheGet, cacheKey, cachePut, CACHE_TTL } from "../server/src/ai/research/cache.js";
import { parseArgs } from "../server/src/cli/research.js";

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4c40000000049454e44ae426082", "hex");

describe("faster research on a CPU (1.9.0)", () => {
  let app: TestApp, client: Client;
  beforeEach(async () => { app = await startApp(); ({ client } = await setUp(app)); });
  afterEach(async () => { await app.close(); vi.unstubAllEnvs(); });

  const run = async (ph: string) => {
    const start = await client.post(`/api/photos/${ph}/describe`, {});
    expect(start.status).toBe(202);
    let r: any;
    for (let i = 0; i < 200; i++) { r = (await client.get(`/api/describe-jobs/${start.data.job}`)).data; if (r.status !== "running") break; await new Promise((ok) => setTimeout(ok, 20)); }
    return r;
  };
  const photoItem = async () => {
    const c = (await client.post("/api/collections", { name: "Lanyards" })).data.id;
    const item = (await client.post(`/api/collections/${c}/items`, { name: "Lanyard" })).data.item;
    return (await client.req("POST", `/api/items/${item.id}/photos`, { body: PNG, headers: { "content-type": "image/png" } })).data.id as string;
  };

  it("reads the photo with the vision model and the pages with the text model, with a small context and temperature 0", async () => {
    const ph = await photoItem();
    app.db.prepare("INSERT INTO settings (key, value) VALUES ('ollama_url', 'http://127.0.0.1:11434'), ('ollama_text_model', 'qwen2.5:3b')").run();
    await client.put("/api/settings/search", { provider: "tavily", key: TAVILY_TEST_KEY });
    aiCalls.length = 0;
    expect((await run(ph)).status).toBe("done");
    const chats = aiCalls.filter((x) => x.url.endsWith("/api/chat")).map((x) => x.body as any);
    expect(chats[0]).toMatchObject({ model: "qwen2.5vl:3b", options: { num_ctx: 4096, temperature: 0 } });
    expect(chats[0].messages[0].images).toHaveLength(1);
    expect(chats.slice(1).length).toBeGreaterThan(1);
    expect(chats.slice(1).every((b) => b.model === "qwen2.5:3b" && b.options.num_ctx === 4096 && b.options.temperature === 0 && !b.messages[0].images)).toBe(true);
    expect(chats[0].messages[0].content).not.toContain("interpreted");                     // no guessed subjects asked for
    // the same item again: the searches come from this Umbrel's cache, no search service called
    aiCalls.length = 0;
    expect((await run(ph)).status).toBe("done");
    expect(aiCalls.filter((x) => x.url === "https://api.tavily.com/search")).toHaveLength(0);
  });

  it("lets the vision model read while the text model isn't downloaded", async () => {
    const ph = await photoItem();
    app.db.prepare("INSERT INTO settings (key, value) VALUES ('ollama_url', 'http://127.0.0.1:11434'), ('ollama_text_model', 'missing-model')").run();
    await client.put("/api/settings/search", { provider: "tavily", key: TAVILY_TEST_KEY });
    aiCalls.length = 0;
    expect((await run(ph)).status).toBe("done");
    const models = aiCalls.filter((x) => x.url.endsWith("/api/chat")).map((x) => (x.body as any).model);
    expect(models.slice(0, 3)).toEqual(["qwen2.5vl:3b", "missing-model", "qwen2.5vl:3b"]);  // look; the next text step tried with the text model, then the vision model
  });

  it("only takes a model name for the text model, or none", async () => {
    const base = { provider: "ollama", ollamaUrl: "http://127.0.0.1:11434", ollamaModel: "qwen2.5vl:3b", claudeModel: "claude-haiku-5-5" };
    expect((await client.put("/api/settings/ai", { ...base, ollamaTextModel: "qwen 2.5; rm -rf" })).status).toBe(400);
    expect((await client.put("/api/settings/ai", { ...base, ollamaTextModel: "x".repeat(200) })).status).toBe(400);
    const ok = await client.put("/api/settings/ai", { ...base, ollamaTextModel: "qwen2.5:3b" });
    expect(ok.status).toBe(200);
    expect(ok.data.ollamaTextModel).toBe("qwen2.5:3b");
    expect((await client.put("/api/settings/ai", { ...base, ollamaTextModel: "" })).data.ollamaTextModel).toBe("");
    const anon = new Client(app.base);
    expect((await anon.put("/api/settings/ai", { ...base, ollamaTextModel: "qwen2.5:3b" })).status).toBe(401);
  });

  it("takes its defaults from the environment until Settings are saved", async () => {
    vi.stubEnv("OLLAMA_TEXT_MODEL", "qwen2.5:3b");
    vi.stubEnv("OLLAMA_VISION_MODEL", "gemma3:4b");
    const ai = (await client.get("/api/settings/ai")).data;
    expect(ai).toMatchObject({ ollamaModel: "gemma3:4b", ollamaTextModel: "qwen2.5:3b" });
    expect(ai.textModels[0].name).toBe("qwen2.5:3b");
  });
});

describe("the AI settings in the environment (1.9.0)", () => {
  it("validates them at startup and ignores a bad one later", () => {
    expect(() => loadConfig({ OLLAMA_TEXT_MODEL: "not a model!" })).toThrow(ConfigError);
    expect(() => loadConfig({ ENABLE_LENS_FALLBACK: "maybe" })).toThrow(ConfigError);
    expect(loadConfig({ OLLAMA_VISION_MODEL: "qwen2.5vl:3b", ENABLE_LENS_FALLBACK: "false" })).toMatchObject({ OLLAMA_VISION_MODEL: "qwen2.5vl:3b", ENABLE_LENS_FALLBACK: false });
    expect(aiDefaults({})).toEqual({ ENABLE_LENS_FALLBACK: true });
    expect(aiDefaults({ ENABLE_LENS_FALLBACK: "0", OLLAMA_TEXT_MODEL: "qwen2.5:3b" })).toEqual({ ENABLE_LENS_FALLBACK: false, OLLAMA_TEXT_MODEL: "qwen2.5:3b" });
    expect(aiDefaults({ OLLAMA_TEXT_MODEL: "bad name!" })).toEqual({ ENABLE_LENS_FALLBACK: true });
  });
});

describe("smaller photos and context for the model (1.9.0)", () => {
  it("sends photos of at most 896 px, and the stored photo when it can't be read", async () => {
    const big = await sharp({ create: { width: 2400, height: 1200, channels: 3, background: { r: 200, g: 30, b: 30 } } }).png().toBuffer();
    const v = await forVision({ bytes: big, mime: "image/png" });
    expect(v.mime).toBe("image/jpeg");
    expect(await sharp(v.bytes).metadata()).toMatchObject({ width: 896, height: 448 });
    const odd = { bytes: Buffer.from("not an image"), mime: "image/png" };
    expect(await forVision(odd)).toBe(odd);
  });

  it("keeps 4,096 tokens of context, a little more for several photos", () => {
    expect([contextFor(0), contextFor(1), contextFor(2), contextFor(4), contextFor(9)]).toEqual([4096, 4096, 4396, 4996, 6496]);
  });
});

describe("the search cache (1.9.0)", () => {
  it("answers within a week, then forgets; keys don't hold the search words", async () => {
    const { openDatabase } = await import("../server/src/db.js");
    const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mc-cache-")), db = openDatabase(dir);
    const key = cacheKey("search", ["tavily", "Rio 2016 lanyard"]);
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    cachePut(db, key, "search", [{ url: "https://a.example/" }], 1_000);
    expect(cacheGet(db, key, 1_000 + CACHE_TTL - 1)).toEqual([{ url: "https://a.example/" }]);
    expect(cacheGet(db, key, 1_000 + CACHE_TTL + 1)).toBeUndefined();
    expect(cacheGet(db, cacheKey("search", ["brave", "Rio 2016 lanyard"]))).toBeUndefined();   // another service: its own answer
    db.close(); fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe("the timing command (1.9.0)", () => {
  it("takes --limit from 1 to 50 and nothing else", () => {
    expect(parseArgs([])).toEqual({ limit: 5 });
    expect(parseArgs(["--limit", "3"])).toEqual({ limit: 3 });
    expect(parseArgs(["--limit=10"])).toEqual({ limit: 10 });
    expect(() => parseArgs(["--limit", "0"])).toThrow();
    expect(() => parseArgs(["--limit", "500"])).toThrow();
    expect(() => parseArgs(["--limit", "two"])).toThrow();
    expect(() => parseArgs(["--delete"])).toThrow("Unknown option");
  });
});
