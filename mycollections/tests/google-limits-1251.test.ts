/** Google's 429s on Google Search through Gemini (1.25.1): a short limit, a daily quota and a block are not the same. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { geminiRetry, limitKind, rateLimitOf } from "../server/src/ai/gemini.js";
import { groundedPaused, groundPacing, resetGroundPause } from "../server/src/ai/chat.js";
import { reportLinePt } from "../web/src/lib/report-pt.js";
import { aiCalls, Client, fakeGemini, GEMINI_TEST_KEY, setUp, startApp, TAVILY_TEST_KEY, type TestApp } from "./helpers.js";

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4c40000000049454e44ae426082", "hex");
const AI = { provider: "gemini", ollamaUrl: "http://127.0.0.1:11434", ollamaModel: "qwen2.5vl:3b", claudeModel: "claude-haiku-5-5", geminiModel: "gemini-3.5-flash-lite" };
const err = (message: string, violations?: unknown[], retryDelay?: string) => ({ code: 429, status: "RESOURCE_EXHAUSTED", message, details: [
  ...(violations ? [{ "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations }] : []), ...(retryDelay ? [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay }] : [])] });
const PLAN = "You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://ai.google.dev/gemini-api/docs/rate-limits.";
const MINUTE = err(`${PLAN} limit: 15, model: gemini-3.5-flash-lite`, [{ quotaId: "GenerateRequestsPerMinutePerProjectPerModel", quotaValue: "15" }], "12s");
const ZERO = err(`${PLAN} * Quota exceeded for metric: search_grounding, limit: 0, model: gemini-3.5-flash-lite`, [{ quotaId: "SearchGroundingRequestsPerDayPerProjectPerModel-FreeTier", quotaDimensions: { model: "gemini-3.5-flash-lite" } }], "34s");
/** What an Umbrel logged on every scan: no quota, no waiting time. */
const BARE = { code: 429, status: "RESOURCE_EXHAUSTED", message: PLAN };
const of = (error: unknown, headers = {}) => rateLimitOf(new Response("", { status: 429, headers }), { error });

describe("reading Google's 429", () => {
  it("tells a short limit, a daily quota and a block apart", () => {
    expect(of(MINUTE)).toMatchObject({ kind: "minute", info: { http: 429, status: "RESOURCE_EXHAUSTED", quota: "GenerateRequestsPerMinutePerProjectPerModel", limit: "15", retryAfterS: 12 } });
    expect(of(ZERO)).toMatchObject({ kind: "blocked", info: { reason: "zero", limit: "0", retryAfterS: 34 } });   // even with a waiting time and "PerDay"
    expect(of(err("x", [{ quotaId: "RequestsPerMinute", quotaValue: "0" }]))).toMatchObject({ kind: "blocked", info: { reason: "zero" } });
    expect(of(BARE)).toMatchObject({ kind: "blocked", info: { reason: "tier", quota: "", limit: "", retryAfterS: null } });
    expect(of(err("Your prepayment credits are depleted."))).toMatchObject({ kind: "blocked", info: { reason: "spend" } });
    expect(of(err(PLAN, [{ quotaId: "SearchGroundingRequestsPerMonthPerProject", quotaValue: "5000" }]))).toMatchObject({ kind: "blocked", info: { reason: "month" } });
    expect(of(err(PLAN, [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel", quotaValue: "1500" }]))).toMatchObject({ kind: "daily" });
    expect(of({ message: "Resource has been exhausted (e.g. check quota)." })).toMatchObject({ kind: "minute" });
    expect(of(BARE, { "retry-after": "20" })).toMatchObject({ kind: "minute" });                                    // Google says when: a short limit
    expect(limitKind({ quota: "", limits: [], retryAfterS: 5, message: "limit: 0.5 of something, limit: 10" }).kind).toBe("minute");
  });
  it("never passes on a key, a project number or markup", () => {
    const x = of({ message: `<b>no</b> AIza${"x".repeat(35)} projects/12345 project_number:777`, details: [{ metadata: { consumer: "projects/998877" } }] });
    expect(JSON.stringify(x.info)).not.toMatch(/AIza|12345|777|998877|<b>/);
  });
});

describe("a scan when Google refuses the search", () => {
  let app: TestApp, client: Client, photo: string;
  const searches = () => aiCalls.filter((c) => (c.body as any)?.tools);
  const scan = async () => {
    aiCalls.length = 0;
    const s = await client.post(`/api/photos/${photo}/describe`, {});
    for (let i = 0; i < 200; i++) { const r = (await client.get(`/api/describe-jobs/${s.data.job}`)).data; if (r.status !== "running") { expect(r.status).toBe("done"); return r.suggestion; } await new Promise((ok) => setTimeout(ok, 20)); }
    throw new Error("job never finished");
  };
  const settings = async () => (await client.get("/api/settings/ai")).data;
  beforeEach(async () => {
    geminiRetry.baseMs = 0; Object.assign(fakeGemini, { busy: 0, grounded: true, groundQuota: false, groundErrors: [], groundStuck: false }); resetGroundPause();
    app = await startApp(); ({ client } = await setUp(app));
    const c = (await client.post("/api/collections", { name: "Pins" })).data.id, item = (await client.post(`/api/collections/${c}/items`, { name: "Pin" })).data.item;
    photo = (await client.req("POST", `/api/items/${item.id}/photos`, { body: PNG, headers: { "content-type": "image/png" } })).data.id;
    await client.put("/api/settings/apis/gemini", { key: GEMINI_TEST_KEY });
    await client.put("/api/settings/ai", AI);
    await client.put("/api/settings/apis/tavily", { key: TAVILY_TEST_KEY });
  });
  afterEach(async () => { geminiRetry.baseMs = 2000; groundPacing.secondMs = 0; Object.assign(fakeGemini, { grounded: false, groundErrors: [], groundStuck: false }); resetGroundPause(); await app.close(); });

  it("sends google_search on one call only, and never on the photo, query or reading calls", async () => {
    for (const grounded of [true, false]) {
      fakeGemini.grounded = grounded;
      await scan();
      const gemini = aiCalls.filter((c) => c.url.endsWith(":generateContent"));
      expect(gemini.length).toBeGreaterThan(1);
      expect(searches()).toHaveLength(1);
      expect((searches()[0]!.body as any).tools).toEqual([{ google_search: {} }]);
      expect((searches()[0]!.body as any).contents[0].parts.some((p: any) => p.inlineData)).toBe(false);
    }
    // an answer without searching isn't a completed search
    expect((await settings()).geminiUsage).toMatchObject({ grounded: { day: 1 }, refused: { day: 0 }, failed: { day: 0 } });
  });

  it("waits as long as Google asks after a per-minute limit, then finishes with Google's pages", async () => {
    fakeGemini.groundErrors = [MINUTE];
    groundPacing.secondMs = 20;                                                        // 12 s → 240 ms
    const t0 = Date.now(), s = await scan();
    expect(Date.now() - t0).toBeGreaterThanOrEqual(235);
    expect(searches()).toHaveLength(2);
    expect(s.report).toContain("(Google, through Gemini)");
    expect(s.research.retryAt).toBeUndefined();
    expect(s.research.refusal).toBeUndefined();
    const a = await settings();
    expect(a.googleRefusal).toBeNull();
    expect(a.geminiUsage).toMatchObject({ grounded: { day: 1 }, refused: { day: 1 }, left: { day: 1499 } });
  });

  it("pauses for about a minute, not five, when the per-minute limit stays", async () => {
    fakeGemini.groundErrors = [MINUTE]; fakeGemini.groundStuck = true;
    const s = await scan();
    expect(searches()).toHaveLength(2);
    expect(s.research.retryAt - Date.now()).toBeGreaterThan(30_000);
    expect(s.research.retryAt - Date.now()).toBeLessThanOrEqual(60_000);
    expect(s.research.refusal).toMatchObject({ kind: "minute", limit: "15", retryAfterS: 12 });
    await scan();
    expect(searches()).toHaveLength(0);                                                 // paused: the next scan doesn't ask
  });

  it.each([["limit 0", ZERO, "zero", "the limit for this key's project is 0"], ["no quota given, only plan and billing", BARE, "tier", "seems to have no Google Search quota"]])("says it is blocked, with no retry time: %s", async (_n, body, reason, words) => {
    fakeGemini.groundErrors = [body]; fakeGemini.groundStuck = true;
    const s = await scan();
    expect(searches()).toHaveLength(1);                                                 // not tried again in the scan
    expect(s.research.retryAt).toBeUndefined();
    expect(groundedPaused()).toBeNull();
    expect(s.research.refusal).toMatchObject({ kind: "blocked", reason, http: 429, status: "RESOURCE_EXHAUSTED", model: "gemini-3.5-flash-lite" });
    expect(s.research.refusal.body).toContain("RESOURCE_EXHAUSTED");
    const line = s.report.split("\n").find((l: string) => l.startsWith("**Google Search through Gemini:**"))!;
    expect(line).toContain("blocked by Google, so waiting won't help");
    expect(line).toContain(words);
    expect(line).not.toContain("paused until");
    expect(reportLinePt(line)).toMatch(/^\*\*Pesquisa Google através do Gemini:\*\* bloqueada pela Google, por isso esperar não resolve: o (limite|projeto) .*Resposta da Google: HTTP 429/);
    const a = await settings();
    expect(a.googlePausedUntil).toBeNull();
    expect(a.googleRefusal).toMatchObject({ kind: "blocked", reason });
    expect(a.geminiUsage).toMatchObject({ grounded: { day: 0 }, refused: { day: 1, month: 1 }, left: { day: 1500, month: 5000 } });
    expect(JSON.stringify(a)).not.toContain(GEMINI_TEST_KEY);
    // solved at Google's side: the next scan notices by itself
    fakeGemini.groundErrors = [];
    expect((await scan()).research.refusal).toBeUndefined();
    expect((await settings()).googleRefusal).toBeNull();
  });

  it("forgets the refusal and the pause when the model or the key changes", async () => {
    fakeGemini.groundErrors = [err(PLAN, [{ quotaId: "RequestsPerDayPerProject", quotaValue: "20" }])]; fakeGemini.groundStuck = true;
    await scan();
    expect(groundedPaused()).not.toBeNull();
    await client.put("/api/settings/ai", { ...AI, geminiModel: "gemini-3.5-flash" });
    expect(groundedPaused()).toBeNull();
    expect((await settings()).googleRefusal).toBeNull();
  });
});
