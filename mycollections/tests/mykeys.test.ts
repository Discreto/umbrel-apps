/** Keys from MyKeys: the app's side, with a stand-in that seals its answers like the real one (tested in mykeys/tests/keys.test.ts). */
import { afterEach, beforeEach, expect, it } from "vitest";
import { apiKey, ownKeys } from "../server/src/apis.js";
import { MyKeysLink } from "../server/src/mykeys/client.js";
import { seal, secretFor, unseal, type Question } from "../server/src/mykeys/seal.js";
import { Client, GEMINI_TEST_KEY, startApp, setUp, type TestApp } from "./helpers.js";

const SECRET = secretFor("ab".repeat(32), "mycollections"), OWN = GEMINI_TEST_KEY, SHARED = `AIza${"s".repeat(35)}`, CLAUDE = `sk-ant-${"c".repeat(40)}`;
/** what MyKeys has and answers; up = false: not installed or stopped */
const mk = { up: false, keys: {} as Record<string, string>, taken: [] as string[], asked: [] as Question[], secret: SECRET };
const fetcher: typeof fetch = async (_url, init) => {
  if (!mk.up) throw new Error("not there");
  const q = JSON.parse(String(init!.body)) as { nonce: string; box: string };
  expect(String(init!.body)).not.toContain(OWN);
  mk.asked.push(unseal(SECRET, "mycollections", "question", q.nonce, q.box) as Question);
  return new Response(JSON.stringify({ box: seal(mk.secret, "mycollections", "answer", q.nonce, { v: 1, keys: mk.keys, taken: mk.taken, port: 3981, home: "1".repeat(32) }) }));
};
let t: TestApp, link: MyKeysLink, c: Client;
beforeEach(async () => {
  Object.assign(mk, { up: false, keys: {}, taken: [], asked: [], secret: SECRET });
  t = await startApp((db, settingsKey) => ({ myKeys: (link = new MyKeysLink({ db, settingsKey, own: ownKeys(db, settingsKey), fetcher, config: { url: "http://mykeys.test/v1/sync", app: "mycollections", secret: SECRET } })) }));
  c = (await setUp(t)).client;
});
afterEach(() => t.close());
const apis = async () => (await c.get("/api/settings/apis")).data;

it("without MyKeys, keys are added here as before", async () => {
  expect((await c.put("/api/settings/apis/gemini", { key: OWN })).status).toBe(200);
  expect(await apis()).toMatchObject({ myKeys: { managed: false }, apis: { gemini: { keySet: true } } });
  expect(apiKey(t.db, t.settingsKey, "gemini")).toBe(OWN);
});

it("moves a saved key over only when MyKeys has it, and then uses the one from there", async () => {
  await c.put("/api/settings/apis/gemini", { key: OWN });
  mk.up = true;
  await apis();   // opening the page asks
  expect(mk.asked[0]!.offers).toEqual([{ service: "gemini", key: OWN }]);
  expect(apiKey(t.db, t.settingsKey, "gemini")).toBe(OWN);   // nobody decided yet: nothing changed
  mk.keys = { gemini: SHARED, anthropic: CLAUDE }; mk.taken = ["gemini"];
  const r = await apis();
  expect(r).toMatchObject({ myKeys: { managed: true, port: 3981 }, apis: { gemini: { keySet: true, keyHint: "…ssss", shared: true }, anthropic: { shared: true } } });
  expect(JSON.stringify(r)).not.toContain(SHARED);
  expect(ownKeys(t.db, t.settingsKey).gemini!.read()).toBe("");
  mk.up = false;   // MyKeys is stopped: the copy stays
  expect(await link.sync()).toBe(false);
  expect(apiKey(t.db, t.settingsKey, "gemini")).toBe(SHARED);
  expect(JSON.stringify(t.db.prepare("SELECT value FROM settings").all())).not.toContain(SHARED);
});

it("a key removed in MyKeys is gone here, and the chosen AI stays what it was", async () => {
  mk.up = true; mk.keys = { gemini: SHARED };
  await link.sync();
  const was = (await c.get("/api/settings/ai")).data;
  expect((await c.put("/api/settings/ai", { provider: "gemini", ollamaUrl: "http://127.0.0.1:11434", ollamaModel: was.ollamaModel, claudeModel: was.claudeModel })).status).toBe(200);
  mk.keys = {};
  expect((await apis()).apis.gemini.keySet).toBe(false);
  expect(apiKey(t.db, t.settingsKey, "gemini")).toBe("");
  expect((await c.get("/api/settings/ai")).data.provider).toBe("gemini");
});

it("while MyKeys has the keys they can't be changed here, and a false answer changes nothing", async () => {
  mk.up = true; mk.keys = { gemini: SHARED };
  await link.sync();
  expect((await c.put("/api/settings/apis/gemini", { key: OWN })).status).toBe(409);
  expect((await c.del("/api/settings/apis/gemini")).status).toBe(409);
  const ai = (await c.get("/api/settings/ai")).data;
  expect((await c.put("/api/settings/ai", { provider: "anthropic", ollamaUrl: "http://127.0.0.1:11434", ollamaModel: ai.ollamaModel, claudeModel: ai.claudeModel, key: CLAUDE })).status).toBe(409);
  expect((await c.put("/api/settings/search", { provider: "tavily", key: `tvly-${"t".repeat(24)}` })).status).toBe(409);
  mk.secret = secretFor("cd".repeat(32), "mycollections"); mk.keys = { gemini: OWN };
  expect(await link.sync()).toBe(false);
  expect(apiKey(t.db, t.settingsKey, "gemini")).toBe(SHARED);
  expect((await new Client(t.base).get("/api/settings/apis")).status).toBe(401);
});

it("checks whether the RapidAPI key works for web search, for admins only", async () => {
  expect((await c.post("/api/settings/apis/rapidapi/check", {})).status).toBe(409);   // no key yet
  mk.up = true; mk.keys = { rapidapi: "r".repeat(50) };
  await link.sync();
  const r = await c.post("/api/settings/apis/rapidapi/check", {});
  expect([200, 502]).toContain(r.status);
  expect(r.text).not.toContain("rrrr");
  expect((await new Client(t.base).post("/api/settings/apis/rapidapi/check", {})).status).toBe(401);
});
