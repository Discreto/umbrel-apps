/** Keys from MyKeys: the app's side, with a stand-in that seals its answers like the real one (tested in mykeys/tests/keys.test.ts). */
import { afterEach, beforeEach, expect, it } from "vitest";
import { defaultAiFactory, ownKeys, saveApiKey, useAnthropic } from "../server/src/settings.js";
import { MyKeysLink } from "../server/src/mykeys/client.js";
import { seal, secretFor, unseal, type Question } from "../server/src/mykeys/seal.js";
import { Client, startApp, setUp, type TestApp } from "./helpers.js";

const SECRET = secretFor("ab".repeat(32), "cvmatcher"), OWN = `sk-ant-${"o".repeat(40)}`, SHARED = `sk-ant-${"s".repeat(40)}`, FANTASTIC = "f".repeat(40);
let key: Buffer;
/** what MyKeys has and answers; up = false: not installed or stopped */
const mk = { up: false, keys: {} as Record<string, string>, taken: [] as string[], asked: [] as Question[], secret: SECRET };
const fetcher: typeof fetch = async (_url, init) => {
  if (!mk.up) throw new Error("not there");
  const q = JSON.parse(String(init!.body)) as { nonce: string; box: string };
  expect(String(init!.body)).not.toContain(OWN);
  mk.asked.push(unseal(SECRET, "cvmatcher", "question", q.nonce, q.box) as Question);
  return new Response(JSON.stringify({ box: seal(mk.secret, "cvmatcher", "answer", q.nonce, { v: 1, keys: mk.keys, taken: mk.taken, port: 3981, home: "1".repeat(32) }) }));
};
let t: TestApp, link: MyKeysLink, c: Client;
beforeEach(async () => {
  Object.assign(mk, { up: false, keys: {}, taken: [], asked: [], secret: SECRET });
  t = await startApp({ more: (db, settingsKey) => { key = settingsKey; return { myKeys: (link = new MyKeysLink({ db, settingsKey, own: ownKeys(db, settingsKey), fetcher, config: { url: "http://mykeys.test/v1/sync", app: "cvmatcher", secret: SECRET } })) }; } });
  c = (await setUp(t)).client;
});
afterEach(() => t.close());
const settings = async () => (await c.get("/api/settings")).data, apis = async () => (await c.get("/api/settings/apis")).data;
const inDb = () => JSON.stringify(t.db.prepare("SELECT value FROM settings").all());

it("moves the saved keys over only when MyKeys has them, and Claude stays in use", async () => {
  saveApiKey(t.db, key, OWN);
  await c.put("/api/settings/apis/fantastic", { key: FANTASTIC });
  mk.up = true;
  await apis();   // opening the page asks
  expect(mk.asked[0]!.offers).toEqual([{ service: "anthropic", key: OWN }, { service: "fantastic", key: FANTASTIC }]);
  expect(await settings()).toMatchObject({ aiKeySet: true, aiReady: true });
  mk.keys = { anthropic: SHARED, fantastic: FANTASTIC }; mk.taken = ["anthropic", "fantastic"];
  const r = await apis();
  expect(r).toMatchObject({ myKeys: { managed: true, port: 3981 }, apis: { anthropic: { keySet: true, keyHint: "…ssss", shared: true }, fantastic: { keySet: true, shared: true } } });
  expect(JSON.stringify([r, await settings(), await (await c.get("/api/jobfeed")).data])).not.toContain(SHARED);
  expect(ownKeys(t.db, key).anthropic!.read() + ownKeys(t.db, key).fantastic!.read()).toBe("");
  expect(await settings()).toMatchObject({ provider: "anthropic", aiReady: true, aiKeyHint: "…ssss" });
  expect(inDb()).not.toContain(SHARED);
  mk.up = false;   // MyKeys is stopped: the copy stays in use
  expect(await link.sync()).toBe(false);
  expect(defaultAiFactory(key, "https://api.anthropic.com")(t.db).model).toBeTruthy();
});

it("a key that arrives turns nothing on: an admin chooses Claude first", async () => {
  mk.up = true; mk.keys = { anthropic: SHARED };
  await link.sync();
  expect(await settings()).toMatchObject({ aiKeySet: true, aiReady: false });
  expect((await c.get("/api/jobfeed")).data.ai).toBeNull();
  expect(() => defaultAiFactory(key, "https://api.anthropic.com")(t.db)).toThrow("Choose an AI in Settings first.");
  useAnthropic(t.db);
  expect(await settings()).toMatchObject({ aiReady: true });
  mk.keys = {};   // removed in MyKeys: gone here, and the choice stays
  await link.sync();
  expect(await settings()).toMatchObject({ provider: "anthropic", aiKeySet: false, aiReady: false });
});

it("while MyKeys has the keys they can't be changed here, and a false answer changes nothing", async () => {
  mk.up = true; mk.keys = { anthropic: SHARED };
  await link.sync();
  for (const id of ["anthropic", "fantastic"]) {
    expect((await c.put(`/api/settings/apis/${id}`, { key: id === "anthropic" ? OWN : FANTASTIC })).status).toBe(409);
    expect((await c.del(`/api/settings/apis/${id}`)).status).toBe(409);
  }
  expect((await c.del("/api/settings/ai-key")).status).toBe(409);
  expect(() => saveApiKey(t.db, key, OWN)).toThrow("MyKeys looks after the keys now.");
  mk.secret = secretFor("cd".repeat(32), "cvmatcher"); mk.keys = {};
  expect(await link.sync()).toBe(false);
  expect(await settings()).toMatchObject({ aiKeySet: true });
  expect((await new Client(t.base).get("/api/settings/apis")).status).toBe(401);
});
