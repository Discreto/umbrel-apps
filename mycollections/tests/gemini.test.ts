import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { geminiRetry, waitFor, GEMINI_TRIES, type Schema } from "../server/src/ai/gemini.js";
import { groundedPaused, resetGroundPause } from "../server/src/ai/chat.js";
import { LOOK_SCHEMA, READ_SCHEMA } from "../server/src/ai/research/schemas.js";
import { envKey } from "../server/src/apis.js";
import { aiDefaults } from "../server/src/config.js";
import { queriesFor, type Observation } from "../server/src/ai/research/pipeline.js";
import { webSearch } from "../server/src/ai/research/search.js";
import { addPerson, aiCalls, Client, fakeAi, fakeGemini, fakeSynth, pageCalls, GEMINI_TEST_KEY, TAVILY_TEST_KEY, setUp, startApp, type TestApp } from "./helpers.js";

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4c40000000049454e44ae426082", "hex");
const AI = { provider: "gemini", ollamaUrl: "http://127.0.0.1:11434", ollamaModel: "qwen2.5vl:3b", claudeModel: "claude-haiku-5-5" };
const isGemini = (u: string) => u.startsWith("https://generativelanguage.googleapis.com/") && u.endsWith(":generateContent");

async function describeNow(c: Client, photo: string) {
  const start = await c.post(`/api/photos/${photo}/describe`, {});
  if (start.status !== 202) return start;
  for (let i = 0; i < 100; i++) {
    const r = await c.get(`/api/describe-jobs/${start.data.job}`);
    if (r.data.status !== "running") return r;
    await new Promise((ok) => setTimeout(ok, 20));
  }
  throw new Error("job never finished");
}

describe("Gemini as the AI (1.14.0)", () => {
  let app: TestApp, client: Client, photo: string;
  beforeEach(async () => {
    geminiRetry.baseMs = 0; fakeGemini.busy = 0; fakeGemini.retryAfter = ""; fakeGemini.grounded = false; fakeGemini.groundQuota = false; resetGroundPause();
    app = await startApp(); ({ client } = await setUp(app));
    const c = (await client.post("/api/collections", { name: "Lanyards" })).data.id;
    const item = (await client.post(`/api/collections/${c}/items`, { name: "Teal" })).data.item;
    photo = (await client.req("POST", `/api/items/${item.id}/photos`, { body: PNG, headers: { "content-type": "image/png" } })).data.id;
  });
  afterEach(async () => { geminiRetry.baseMs = 2000; await app.close(); });

  it("describes a photo with structured JSON, temperature 0 and the key in a header only", async () => {
    expect((await client.put("/api/settings/apis/gemini", { key: GEMINI_TEST_KEY })).status).toBe(200);
    const s = await client.put("/api/settings/ai", { ...AI, geminiModel: "gemini-3.5-flash-lite" });
    expect(s.status).toBe(200);
    expect(s.data).toMatchObject({ provider: "gemini", geminiModel: "gemini-3.5-flash-lite" });
    aiCalls.length = 0;
    const r = await describeNow(client, photo);
    expect(r.data).toMatchObject({ status: "done", provider: "gemini", model: "gemini-3.5-flash-lite", suggestion: { category: "lanyard" } });
    const calls = aiCalls.filter((c) => isGemini(c.url) && !(c.body as any).tools);
    expect(calls).toHaveLength(1);                                                        // look only: no write-up since 1.20.6 (Google Search found nothing)
    expect(r.data.suggestion.report).toContain("**Google Search through Gemini:** Gemini answered without searching Google (no grounding data; finish reason STOP)");   // said, with why (1.20.2), on its own line, never among the searches (1.20.8)
    expect(r.data.suggestion.report).not.toMatch(/Searched for:[^\n]*Google Search through Gemini \(/);
    const look = calls[0]!.body as any;
    expect(look.generationConfig).toMatchObject({ temperature: 0, responseMimeType: "application/json" });
    expect(look.generationConfig.responseSchema.properties.subjects.items.properties.basis.enum).toEqual(["observed"]);
    expect(look.contents[0].parts[0].inlineData.mimeType).toMatch(/^image\/(jpeg|png)$/);
    for (const c of calls) { expect(c.url).not.toContain("AIza"); expect(c.headers?.["x-goog-api-key"]).toBe(GEMINI_TEST_KEY); }
    expect(JSON.stringify(r.data)).not.toContain(GEMINI_TEST_KEY);
  });

  it("researches as an agent (1.19.0): the model writes clean searches, reads every result at once, and the app checks each field", async () => {
    expect((await client.put("/api/settings/apis/gemini", { key: GEMINI_TEST_KEY })).status).toBe(200);
    expect((await client.put("/api/settings/ai", { ...AI, geminiModel: "gemini-3.5-flash-lite" })).status).toBe(200);
    expect((await client.put("/api/settings/apis/tavily", { key: TAVILY_TEST_KEY })).status).toBe(200);
    aiCalls.length = 0;
    const r = await describeNow(client, photo);
    expect(r.data.status).toBe("done");
    const calls = aiCalls.filter((c) => isGemini(c.url));
    expect(calls).toHaveLength(4);                                                        // look, Google Search, searches, read all
    expect(calls.filter((c) => (c.body as any).tools)).toHaveLength(1);                   // one search call per scan, also when Gemini doesn't search (1.25.1)
    expect(JSON.stringify((calls.filter((c) => (c.body as any).tools)[0]!.body as any).contents)).toContain("You MUST call Google Search before answering");
    const searches = aiCalls.filter((x) => x.url === "https://api.tavily.com/search").map((x) => x.body as any);
    // the model's searches, cleaned: always with "RIO", never brackets or OR; no site lists
    expect(searches.map((x) => x.query)).toEqual(["RIO 2016 lanyard colnect", "Rio 2016 lanyard Acme", "RIO olympic volunteer lanyard"]);   // 1.25.0: Google gave nothing, so the app's catalogue search comes first
    expect(searches[0]!.include_domains).toContain("colnect.com");
    expect(searches.slice(1).every((x) => !x.include_domains && x.max_results === 10)).toBe(true);
    const s = r.data.suggestion;
    expect(s).toMatchObject({ year: "2016", maker: "Acme", series: "", rarity: "", catalogueRef: "Colnect 412345", country: "Brazil" });   // rarity from one website only stays in the report (1.21.0)
    expect(s.valueLowCents).toBe(450);                                                    // € 99 is far from the others
    expect(s.report).toContain("The Rio 2016 Games were held in Rio de Janeiro");
    expect(s.report).toContain("The lanyard was made on the Moon.");                      // listed as unverified, never in a field
    expect(s.report).not.toContain("Simone Manuel [");
  });

  it("searches for prices with the model's guess at the series when the results give no price (1.19.2)", async () => {
    expect((await client.put("/api/settings/apis/gemini", { key: GEMINI_TEST_KEY })).status).toBe(200);
    expect((await client.put("/api/settings/ai", { ...AI, geminiModel: "gemini-3.5-flash-lite" })).status).toBe(200);
    expect((await client.put("/api/settings/apis/tavily", { key: TAVILY_TEST_KEY })).status).toBe(200);
    fakeSynth.noPrices = true;
    try {
      aiCalls.length = 0;
      const r = await describeNow(client, photo);
      expect(r.data.status).toBe("done");
      const searches = aiCalls.filter((x) => x.url === "https://api.tavily.com/search").map((x) => (x.body as any).query as string);
      // the guess with the price word, then the plain search (main word, what the item shows, its word) on a marketplace (1.19.3)
      expect(searches.slice(3)).toEqual(["RIO 2016 lanyard volunteers price", "RIO 2016 lanyard"]);   // main name and type kept with the series (1.20.2)
      expect(r.data.suggestion.series).toBe("");                                          // the guess is searched, never shown
      const onMarkets = aiCalls.filter((x) => x.url === "https://api.tavily.com/search").map((x) => x.body as any).at(-1);
      expect(onMarkets.include_domains).toContain("ebay.com");                             // the marketplace search, on marketplaces only (1.19.5)
    } finally { fakeSynth.noPrices = false; }
  });

  it("searches Google through Gemini (1.20.0): its pages are read and checked like any result, with no search service", async () => {
    expect((await client.put("/api/settings/apis/gemini", { key: GEMINI_TEST_KEY })).status).toBe(200);
    expect((await client.put("/api/settings/ai", { ...AI, geminiModel: "gemini-3.5-flash-lite" })).status).toBe(200);
    fakeGemini.grounded = true;
    aiCalls.length = 0;
    const r = await describeNow(client, photo);
    expect(r.data.status).toBe("done");
    const grounded = aiCalls.filter((c) => isGemini(c.url) && (c.body as any).tools).map((c) => c.body as any);
    expect(grounded).toHaveLength(1);
    expect(grounded[0].tools).toEqual([{ google_search: {} }]);
    expect(grounded[0].generationConfig).toMatchObject({ temperature: 0 });
    expect(grounded[0].generationConfig.responseSchema).toBeUndefined();
    expect(aiCalls.some((c) => (c.body as any)?.contents?.[0]?.parts?.some((p: any) => /short web searches/.test(p.text ?? "")))).toBe(false);   // 5 pages: no own searches
    const s = r.data.suggestion;
    expect(s.report).toContain("(Google, through Gemini)");
    expect(s.report).not.toContain("127.0.0.1");                                         // a private address is never read or listed
    expect(pageCalls.some((u) => u.includes("127.0.0.1"))).toBe(false);
    // the off switch: the search service again, nothing sent to Google Search
    expect((await client.put("/api/settings/ai/google-search", { on: false })).status).toBe(200);
    expect((await client.get("/api/settings/ai")).data.googleSearch).toBe(false);
    aiCalls.length = 0;
    await describeNow(client, photo);
    expect(aiCalls.some((c) => isGemini(c.url) && (c.body as any).tools)).toBe(false);
    fakeGemini.grounded = false;
  });

  it("pauses Google Search through Gemini after a 429 (1.20.3): logged with the quota, not retried, later items go straight to the search service", async () => {
    expect((await client.put("/api/settings/apis/gemini", { key: GEMINI_TEST_KEY })).status).toBe(200);
    expect((await client.put("/api/settings/ai", { ...AI, geminiModel: "gemini-3.5-flash-lite" })).status).toBe(200);
    expect((await client.put("/api/settings/apis/tavily", { key: TAVILY_TEST_KEY })).status).toBe(200);
    fakeGemini.groundQuota = true;
    const out: string[] = []; const write = process.stdout.write.bind(process.stdout);
    (process.stdout as any).write = (c: string) => { out.push(String(c)); return true; };
    aiCalls.length = 0;
    let r;
    try { r = await describeNow(client, photo); } finally { (process.stdout as any).write = write; }
    expect(r.data.status).toBe("done");
    expect(aiCalls.filter((c) => isGemini(c.url) && (c.body as any).tools)).toHaveLength(1);   // one try, no waiting on a dead quota
    expect(aiCalls.some((c) => c.url === "https://api.tavily.com/search")).toBe(true);           // the search service ran
    expect(r.data.suggestion.report).toMatch(/\*\*Google Search through Gemini:\*\* paused until \d\d:\d\d UTC after a daily quota ran out/);
    const line = out.find((l) => l.includes('"grounding_rate_limited"'))!;
    expect(JSON.parse(line)).toMatchObject({ quota: "SearchGroundingRequestsPerDayPerProjectPerModel", message: "Resource exhausted", kind: "daily", http: 429, status: "RESOURCE_EXHAUSTED", retryAfterSeconds: 37, action: "pause" });
    expect(groundedPaused()!.until).toBe(Date.parse((await client.get("/api/settings/ai")).data.geminiUsage.resets.day));   // when Google resets it (1.25.1)
    expect(line).not.toContain(GEMINI_TEST_KEY);
    const trace = JSON.parse(out.find((l) => l.includes('"research_trace"'))!);
    expect(trace.grounded).toMatchObject({ paused: true, quota: "SearchGroundingRequestsPerDayPerProjectPerModel", retryAfterS: 37 });
    // the next item: Google isn't asked again while paused
    aiCalls.length = 0;
    const again = await describeNow(client, photo);
    expect(again.data.status).toBe("done");
    expect(aiCalls.some((c) => isGemini(c.url) && (c.body as any).tools)).toBe(false);
    expect(again.data.suggestion.report).toContain("**Google Search through Gemini:** paused until");
    expect(groundedPaused()).not.toBeNull();
    // 1.25.0: the pause is a status with its end, never one of the searches, and the app knows when to offer Retry search
    expect(again.data.suggestion.report.match(/\*\*Searched for:\*\* .*/)?.[0] ?? "").not.toContain("paused");
    expect(again.data.suggestion.research.retryAt).toBe(groundedPaused()!.until);
    expect((await client.get("/api/settings/ai")).data.googlePausedUntil).toBe(groundedPaused()!.until);
    resetGroundPause();
    expect((await client.get("/api/settings/ai")).data.googlePausedUntil).toBeNull();
  });

  it("waits and tries again when Gemini is rate-limited, then says so clearly when it stays busy", async () => {
    await client.put("/api/settings/apis/gemini", { key: GEMINI_TEST_KEY });
    await client.put("/api/settings/ai", AI);
    fakeGemini.busy = 2;                                                                  // two 429s, then an answer
    aiCalls.length = 0;
    expect((await describeNow(client, photo)).data.status).toBe("done");
    expect(aiCalls.filter((c) => isGemini(c.url) && !(c.body as any).tools).length).toBe(3);   // 2 refused + look (no write-up, 1.20.6)
    fakeGemini.busy = 99;
    const busy = await describeNow(client, photo);
    expect(busy.data.status).toBe("failed");
    expect(JSON.stringify(busy.data)).toContain("Gemini asks to slow down");
    fakeGemini.busy = 0;
  });

  it("refuses a bad key before saving it, a wrong model name, and runs without a key", async () => {
    expect((await client.put("/api/settings/apis/gemini", { key: "not-a-key" })).status).toBe(400);     // shape
    const bad = await client.put("/api/settings/apis/gemini", { key: `AIza${"x".repeat(35)}` });
    expect(bad.status).toBe(400);
    expect(bad.text).toContain("Google refused this Gemini API key");
    expect(bad.text).not.toContain("x".repeat(20));                                       // never echoed
    expect(app.db.prepare("SELECT 1 FROM settings WHERE key = 'gemini_key'").get()).toBeUndefined();
    // model names: only Gemini's own shape (no paths, queries or other hosts)
    for (const m of ["../../evil", "gemini-x/../y", "gpt-4o", "gemini-3.5-flash-lite?key=1", "GEMINI-3"]) expect((await client.put("/api/settings/ai", { ...AI, geminiModel: m })).status).toBe(400);
    // chosen without a key: a clear message, no call to Google
    expect((await client.put("/api/settings/ai", AI)).status).toBe(200);
    aiCalls.length = 0;
    const r = await describeNow(client, photo);
    expect(JSON.stringify(r.data)).toContain("Add your Gemini API key");
    expect(aiCalls.some((c) => isGemini(c.url))).toBe(false);
    // a model Google doesn't know
    await client.put("/api/settings/apis/gemini", { key: GEMINI_TEST_KEY });
    await client.put("/api/settings/ai", { ...AI, geminiModel: "gemini-nope" });
    expect(JSON.stringify((await describeNow(client, photo)).data)).toContain("Gemini has no model called gemini-nope");
  });

  it("searches with your own SearXNG from SEARXNG_URL, never at a metadata address (1.14.0)", async () => {
    const was = process.env.SEARXNG_URL;
    try {
      delete process.env.SEARXNG_URL;
      expect((await client.put("/api/settings/search", { provider: "searxng" })).status).toBe(400);      // not set up
      expect((await client.put("/api/settings/search", { provider: "searxng", key: "x".repeat(30) })).status).toBe(400);
      process.env.SEARXNG_URL = "http://127.0.0.1:8888";
      const s = await client.put("/api/settings/search", { provider: "searxng" });
      expect(s.status).toBe(200);
      expect(s.data).toMatchObject({ provider: "searxng", keySet: true, keyHint: "" });
      const found = await webSearch(app.db, app.settingsKey, "Rio 2016 lanyard", 3, fakeAi);
      expect(found.length).toBeGreaterThan(0);
      expect(found[0]!.snippet.length).toBeGreaterThan(0);
      process.env.SEARXNG_URL = "http://169.254.169.254";
      await expect(webSearch(app.db, app.settingsKey, "Rio 2016 lanyard again", 3, fakeAi)).rejects.toThrow("can't be used for SearXNG");
      process.env.SEARXNG_URL = "http://127.0.0.1:8888/admin?x=1";
      await expect(webSearch(app.db, app.settingsKey, "another", 3, fakeAi)).rejects.toThrow("without a path");
    } finally { if (was === undefined) delete process.env.SEARXNG_URL; else process.env.SEARXNG_URL = was; }
  });

  it("is chosen by admins only, with the password confirmed", async () => {
    const { client: other } = await addPerson(app, client);
    expect((await other.put("/api/settings/ai", AI)).status).toBe(403);
    expect((await other.put("/api/settings/apis/gemini", { key: GEMINI_TEST_KEY })).status).toBe(403);
    expect((await client.put("/api/settings/ai", { ...AI, provider: "openai" })).status).toBe(400);
  });
});

describe("Gemini helpers and environment defaults (1.14.0)", () => {
  it("sends schemas Gemini accepts: no empty or repeated enum values, every required key defined (1.14.2)", () => {
    const walk = (x: Schema, at: string): void => {
      if ("enum" in x && x.enum) { for (const v of x.enum) expect(v, at).not.toBe(""); expect(new Set(x.enum).size, at).toBe(x.enum.length); }
      if (x.type === "ARRAY") walk(x.items, `${at}[]`);
      if (x.type === "OBJECT") { for (const r of x.required ?? []) expect(x.properties[r], `${at}.${r}`).toBeDefined(); for (const [k, v] of Object.entries(x.properties)) walk(v, `${at}.${k}`); }
    };
    walk(LOOK_SCHEMA, "look"); walk(READ_SCHEMA, "read");
  });

  it("waits as Google asks (Retry-After), else 2 s, 4 s, 8 s, never more than a minute", () => {
    expect(GEMINI_TRIES).toBe(4);
    expect(waitFor(new Response("", { headers: { "retry-after": "7" } }), 0)).toBe(7000);
    expect(waitFor(new Response("", { headers: { "retry-after": "9999" } }), 0)).toBe(60_000);
    expect(waitFor(null, 0)).toBe(2000);
    expect(waitFor(null, 2)).toBe(8000);
  });

  it("reads GEMINI_MODEL, SEARCH_PROVIDER and keys from the environment only when they are valid", () => {
    expect(aiDefaults({ GEMINI_MODEL: "gemini-3.1-flash-lite", SEARCH_PROVIDER: "searxng" })).toMatchObject({ GEMINI_MODEL: "gemini-3.1-flash-lite", SEARCH_PROVIDER: "searxng" });
    expect(aiDefaults({ GEMINI_MODEL: "../x" }).GEMINI_MODEL).toBeUndefined();
    expect(envKey("gemini", { GEMINI_API_KEY: GEMINI_TEST_KEY })).toBe(GEMINI_TEST_KEY);
    expect(envKey("gemini", { GEMINI_API_KEY: "nope" })).toBe("");
    // AI Studio's newer auth keys (1.14.1); never with spaces, quotes or markup
    expect(envKey("gemini", { GEMINI_API_KEY: "AQ.Ab8" + "k".repeat(40) })).toBe("AQ.Ab8" + "k".repeat(40));
    for (const bad of ["AQ.short", "AQ." + "k".repeat(30) + " x", "AQ." + "k".repeat(30) + "<b>", "AQ" + "k".repeat(30)]) expect(envKey("gemini", { GEMINI_API_KEY: bad })).toBe("");
    expect(envKey("tavily", { TAVILY_API_KEY: "tvly-" + "t".repeat(20) })).toBe("");          // only the listed ones
  });

  it("never runs the same search twice (words in other case or quotes are the same search)", () => {
    const o = { category: "enamel pin", name: "", summary: "", text: [], logos: ["Correos"], colours: [], materials: [], features: [], dates: [], marks: [], numbers: [], country: "Spain", condition: "", subjects: [], hint: "Spain, Correos", language: "Spanish", localQuery: "spain correos Enamel Pin", queries: [], lens: { guess: "", entities: [], pages: [] } } as unknown as Observation;
    const qs = queriesFor(o);
    const keys = qs.map((q) => `${q.q.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()}|${(q.domains ?? []).join()}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
