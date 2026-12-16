import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { webSearch } from "../server/src/ai/research/search.js";
import { addPerson, aiCalls, SERPAPI_TEST_KEY, BRAVE_TEST_KEY, Client, fakeAi, PASSWORD, RAPIDAPI_TEST_KEY, SERPER_TEST_KEY, setUp, VISION_TEST_KEY, startApp, type TestApp, TAVILY_TEST_KEY } from "./helpers.js";

describe("Settings → APIs", () => {
  let app: TestApp, client: Client;
  beforeEach(async () => { app = await startApp(); ({ client } = await setUp(app)); });
  afterEach(async () => { await app.close(); });

  it("lists every API with only whether a key is saved, and keeps keys encrypted", async () => {
    const r = await client.get("/api/settings/apis");
    expect(r.status).toBe(200);
    expect(Object.keys(r.data.apis).sort()).toEqual(["anthropic", "brave", "gemini", "googlelens", "googlevision", "rapidapi", "serper", "tavily"]);
    expect(r.data.apis.rapidapi).toEqual({ keySet: false, keyHint: "" });
    const saved = await client.put("/api/settings/apis/rapidapi", { key: RAPIDAPI_TEST_KEY });
    expect(saved.status).toBe(200);
    expect(saved.data.apis.rapidapi).toEqual({ keySet: true, keyHint: "…rrrr" });
    expect(saved.text).not.toContain("r".repeat(20));
    const row = app.db.prepare("SELECT value, encrypted FROM settings WHERE key = 'rapidapi_key'").get() as { value: string; encrypted: number };
    expect(row.encrypted).toBe(1);
    expect(row.value).not.toContain("r".repeat(20));
    expect((await client.del("/api/settings/apis/rapidapi")).data.apis.rapidapi).toEqual({ keySet: false, keyHint: "" });
    expect(app.db.prepare("SELECT 1 FROM settings WHERE key = 'rapidapi_key'").get()).toBeUndefined();
  });

  it("tries a SerpApi (Google Lens) key before saving it and leaves web search alone (1.5.11)", async () => {
    const shape = await client.put("/api/settings/apis/googlelens", { key: "not-a-key" });
    expect(shape.status).toBe(400);
    const bad = await client.put("/api/settings/apis/googlelens", { key: "b".repeat(64) });
    expect(bad.status).toBe(400);
    expect(bad.text).toContain("SerpApi says the key isn't valid");
    expect(bad.text).not.toContain("b".repeat(20));                                                       // the key is never echoed
    expect(app.db.prepare("SELECT 1 FROM settings WHERE key = 'serpapi_key'").get()).toBeUndefined();     // not saved
    const ok = await client.put("/api/settings/apis/googlelens", { key: SERPAPI_TEST_KEY });
    expect(ok.status).toBe(200);
    expect(ok.data.apis.googlelens).toEqual({ keySet: true, keyHint: "…aaaa" });
    expect((await client.get("/api/settings/search")).data.provider).toBe("none");
  });

  it("tries a Google Cloud Vision key before saving it, says why Google refuses one, and leaves web search alone (1.5.9)", async () => {
    const bad = await client.put("/api/settings/apis/googlevision", { key: `AIza${"x".repeat(35)}` });
    expect(bad.status).toBe(400);
    expect(bad.text).toContain("isn't valid");
    const noBilling = await client.put("/api/settings/apis/googlevision", { key: `AIza${"x".repeat(34)}b` });
    expect(noBilling.status).toBe(400);
    expect(noBilling.text).toContain("no billing account");
    expect(app.db.prepare("SELECT 1 FROM settings WHERE key = 'googlevision_key'").get()).toBeUndefined();   // not saved
    const ok = await client.put("/api/settings/apis/googlevision", { key: VISION_TEST_KEY });
    expect(ok.status).toBe(200);
    expect(ok.data.apis.googlevision).toEqual({ keySet: true, keyHint: "…tttt" });
    const call = aiCalls.filter((c) => c.url === "https://vision.googleapis.com/v1/images:annotate").at(-1)!;
    expect(call.url).not.toContain("AIza");                                                              // key in a header only
    expect((await client.get("/api/settings/search")).data.provider).toBe("none");
  });

  it("keeps a key saved before this menu existed (the Tavily and Anthropic keys)", async () => {
    expect((await client.put("/api/settings/search", { provider: "tavily", key: TAVILY_TEST_KEY })).status).toBe(200);
    const ai = await client.put("/api/settings/ai", { provider: "anthropic", ollamaUrl: "http://127.0.0.1:11434", ollamaModel: "qwen2.5vl:3b", claudeModel: "claude-haiku-5-5", key: "sk-ant-" + "a".repeat(40) });
    expect(ai.status).toBe(200);
    const r = (await client.get("/api/settings/apis")).data.apis;
    expect(r.tavily).toEqual({ keySet: true, keyHint: "…tttt" });
    expect(r.anthropic).toEqual({ keySet: true, keyHint: "…aaaa" });
  });

  it("refuses malformed keys, unknown APIs and non-admins", async () => {
    expect((await client.put("/api/settings/apis/tavily", { key: "sk-not-tavily" })).status).toBe(400);
    expect((await client.put("/api/settings/apis/brave", { key: "short" })).status).toBe(400);
    expect((await client.put("/api/settings/apis/serper", { key: "s".repeat(30) + "\n<script>" })).status).toBe(400);
    expect((await client.put("/api/settings/apis/rapidapi", { key: RAPIDAPI_TEST_KEY, url: "https://evil.example" })).status).toBe(400); // no extra fields
    expect((await client.put("/api/settings/apis/openai", { key: "sk-" + "o".repeat(40) })).status).toBe(404);
    expect((await client.put("/api/settings/apis/__proto__", { key: TAVILY_TEST_KEY })).status).toBe(404);
    expect((await client.put("/api/settings/apis/tavily", { key: "x".repeat(5000) })).status).toBe(400);
    const { client: other } = await addPerson(app, client);
    expect((await other.get("/api/settings/apis")).status).toBe(403);
    expect((await other.put("/api/settings/apis/tavily", { key: TAVILY_TEST_KEY })).status).toBe(403);
    expect((await other.del("/api/settings/apis/tavily")).status).toBe(403);
    expect((await client.get("/api/settings/apis")).data.apis.tavily.keySet).toBe(false);
  });

  it("logs key changes without the key", async () => {
    await client.put("/api/settings/apis/serper", { key: SERPER_TEST_KEY });
    const ev = (await client.get("/api/security/events?limit=5")).data.events.find((e: { event: string }) => e.event === "settings_change");
    expect(ev.detail).toMatchObject({ api: "serper", settingKeys: ["serper_key", "search_provider"] });
    expect(JSON.stringify(ev)).not.toContain("s".repeat(20));
  });

  it("web research can use only a search service that has a key", async () => {
    expect((await client.put("/api/settings/search", { provider: "brave" })).status).toBe(400);
    await client.put("/api/settings/apis/brave", { key: BRAVE_TEST_KEY });
    const r = await client.get("/api/settings/search");
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ provider: "brave", keySet: true, ready: ["brave"] });
    // an older page sending a key with the choice: it must fit the chosen service
    expect((await client.put("/api/settings/search", { provider: "serper", key: TAVILY_TEST_KEY })).status).toBe(400);
    expect((await client.put("/api/settings/search", { provider: "serper", key: SERPER_TEST_KEY })).status).toBe(200);
    // removing the chosen service's key switches research to another service with a key, or off
    await client.del("/api/settings/apis/serper");
    expect((await client.get("/api/settings/search")).data).toMatchObject({ provider: "brave", keySet: true, ready: ["brave"] });
    await client.del("/api/settings/apis/brave");
    expect((await client.get("/api/settings/search")).data).toMatchObject({ provider: "none", ready: [] });
  });

  it("the first web search API added is chosen for research; a later one doesn't replace it", async () => {
    expect((await client.get("/api/settings/search")).data.provider).toBe("none");
    await client.put("/api/settings/apis/anthropic", { key: "sk-ant-" + "a".repeat(40) });
    expect((await client.get("/api/settings/search")).data.provider).toBe("none");     // not a search API
    await client.put("/api/settings/apis/tavily", { key: TAVILY_TEST_KEY });
    expect((await client.get("/api/settings/search")).data).toMatchObject({ provider: "tavily", keySet: true });
    await client.put("/api/settings/apis/serper", { key: SERPER_TEST_KEY });
    expect((await client.get("/api/settings/search")).data.provider).toBe("tavily");
  });

  it("each search service is called at its own address with its key in its header, and answers are cleaned", async () => {
    expect((await client.post("/api/auth/reauth", { password: PASSWORD })).status).toBe(200);
    for (const [id, key, host] of [
      ["rapidapi", RAPIDAPI_TEST_KEY, "https://real-time-web-search.p.rapidapi.com/search?"],
      ["brave", BRAVE_TEST_KEY, "https://api.search.brave.com/res/v1/web/search?"],
      ["serper", SERPER_TEST_KEY, "https://google.serper.dev/search"],
    ] as const) {
      await client.put(`/api/settings/apis/${id}`, { key });
      expect((await client.put("/api/settings/search", { provider: id })).status).toBe(200);
      aiCalls.length = 0;
      const results = await webSearch(app.db, app.settingsKey, "Rio 2016 lanyard", 8, fakeAi);
      expect(aiCalls).toHaveLength(1);
      expect(aiCalls[0]!.url.startsWith(host)).toBe(true);
      expect(results.map((x) => x.url)).toEqual([
        "https://www.olympics.com/en/olympic-games/rio-2016", "https://shop.example.com/rio-lanyard", "https://en.wikipedia.org/wiki/2016_Summer_Olympics", "https://museum.example.org/collection/rio-lanyard",
        "https://colnect.com/en/lanyards/item/412345-Rio_2016_Volunteer_Lanyard",
      ]); // javascript: dropped
      expect(results.every((x) => x.content === "" && !x.snippet.includes("<"))).toBe(true);
      expect(results[0]!.snippet).toBe("Rio 2016 Olympic Games");
      // limited to some websites: "site:" terms in the query (Brave reads only a few); odd domain names are left out
      aiCalls.length = 0;
      await webSearch(app.db, app.settingsKey, "Rio 2016 lanyard", 5, fakeAi, { domains: ["colnect.com", "numista.com", "worthpoint.com", "ebay.com", "delcampe.net", "x y"] });
      const sent = id === "serper" ? (aiCalls[0]!.body as { q: string }).q : new URL(aiCalls[0]!.url).searchParams.get("q");
      expect(sent).toBe(id === "brave" ? "Rio 2016 lanyard (site:colnect.com OR site:numista.com OR site:worthpoint.com OR site:ebay.com)"
        : "Rio 2016 lanyard (site:colnect.com OR site:numista.com OR site:worthpoint.com OR site:ebay.com OR site:delcampe.net)");
    }
    // a wrong key is reported as such, without the key
    app.db.prepare("DELETE FROM settings WHERE key = 'serper_key'").run();
    await client.put("/api/settings/apis/serper", { key: "z".repeat(40) });
    await expect(webSearch(app.db, app.settingsKey, "x", 3, fakeAi)).rejects.toMatchObject({ code: "search_key_rejected" });
  });
});

describe("upgrading from 1.2.0", () => {
  it("chooses the search API whose key was saved without choosing it, once", async () => {
    const app = await startApp();
    try {
      const { client } = await setUp(app);
      await client.put("/api/settings/apis/tavily", { key: TAVILY_TEST_KEY });
      // as 1.2.0 left it: a key, no service chosen, migration not run yet
      app.db.prepare("UPDATE settings SET value = 'none' WHERE key = 'search_provider'").run();
      app.db.prepare("DELETE FROM settings WHERE key = 'search_auto_v1'").run();
      const { settingsRouter } = await import("../server/src/routes/settings.js");
      settingsRouter(() => app.db, app.dataDir, app.settingsKey);
      expect((await client.get("/api/settings/search")).data).toMatchObject({ provider: "tavily", keySet: true });
      // once only: switching research off afterwards stays off
      await client.put("/api/settings/search", { provider: "none" });
      settingsRouter(() => app.db, app.dataDir, app.settingsKey);
      expect((await client.get("/api/settings/search")).data.provider).toBe("none");
    } finally { await app.close(); }
  });
});
