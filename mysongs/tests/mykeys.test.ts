/** Keys from MyKeys: the app's side, with a stand-in that seals its answers like the real one (tested in mykeys/tests/keys.test.ts). */
import { afterEach, beforeEach, expect, it } from "vitest";
import { lyricsKey, ownKeys, type LyricsFetch } from "../server/src/lyrics-api.js";
import { MyKeysLink } from "../server/src/mykeys/client.js";
import { seal, secretFor, unseal, type Question } from "../server/src/mykeys/seal.js";
import { Client, startApp, setUp, type TestApp, addPerson } from "./helpers.js";

const SECRET = secretFor("ab".repeat(32), "mysongs"), OWN = "a1".repeat(25), SHARED = "s".repeat(50);
let status = 200, used = ""; const lyricsFetch: LyricsFetch = async (_url, init) => { used = JSON.stringify(init.headers); return { status, text: JSON.stringify({ tracks: [] }) }; };
/** what MyKeys has and answers; up = false: not installed or stopped */
const mk = { up: false, keys: {} as Record<string, string>, taken: [] as string[], asked: [] as Question[], secret: SECRET };
const fetcher: typeof fetch = async (_url, init) => {
  if (!mk.up) throw new Error("not there");
  const q = JSON.parse(String(init!.body)) as { nonce: string; box: string };
  expect(String(init!.body)).not.toContain(OWN);
  mk.asked.push(unseal(SECRET, "mysongs", "question", q.nonce, q.box) as Question);
  return new Response(JSON.stringify({ box: seal(mk.secret, "mysongs", "answer", q.nonce, { v: 1, keys: mk.keys, taken: mk.taken, port: 3981, home: "1".repeat(32) }) }));
};
let t: TestApp, link: MyKeysLink, c: Client;
beforeEach(async () => {
  Object.assign(mk, { up: false, keys: {}, taken: [], asked: [], secret: SECRET });
  t = await startApp((db, settingsKey) => ({ lyricsFetch, myKeys: (link = new MyKeysLink({ db, settingsKey, own: ownKeys(db, settingsKey), fetcher, config: { url: "http://mykeys.test/v1/sync", app: "mysongs", secret: SECRET } })) }));
  c = (await setUp(t)).client;
});
afterEach(() => t.close());
const apis = async () => (await c.get("/api/settings/apis")).data;
const put = (key: string) => c.put("/api/settings/apis/spotify81", { key }), check = (who = c) => who.post("/api/settings/apis/spotify81/check", {});

it("moves the saved key over only when MyKeys has it, and then uses the one from there", async () => {
  expect((await put(OWN)).status).toBe(200);
  mk.up = true;
  await apis();   // opening the page asks
  expect(mk.asked[0]!.offers).toEqual([{ service: "rapidapi", key: OWN }]);
  expect(lyricsKey(t.db, t.settingsKey)).toBe(OWN);   // nobody decided yet: nothing changed
  mk.keys = { rapidapi: SHARED }; mk.taken = ["rapidapi"];
  const r = await apis();
  expect(r).toMatchObject({ myKeys: { managed: true, port: 3981 }, apis: { spotify81: { keySet: true, keyHint: "…ssss", shared: true } } });
  expect(JSON.stringify(r) + JSON.stringify(t.db.prepare("SELECT value FROM settings").all())).not.toContain(SHARED);
  expect(ownKeys(t.db, t.settingsKey).rapidapi!.read()).toBe("");
  mk.up = false;   // MyKeys is stopped: the copy stays
  expect(await link.sync()).toBe(false);
  expect(lyricsKey(t.db, t.settingsKey)).toBe(SHARED);
  mk.up = true; mk.keys = {};   // removed in MyKeys: gone here too
  expect((await apis()).apis.spotify81.keySet).toBe(false);
});

it("while MyKeys has the keys they can't be changed here, and a false answer changes nothing", async () => {
  mk.up = true; mk.keys = { rapidapi: SHARED };
  await link.sync();
  expect((await put(OWN)).status).toBe(409);
  expect((await c.del("/api/settings/apis/spotify81")).status).toBe(409);
  mk.secret = secretFor("cd".repeat(32), "mysongs"); mk.keys = {};
  expect(await link.sync()).toBe(false);
  expect(lyricsKey(t.db, t.settingsKey)).toBe(SHARED);
  expect((await new Client(t.base).get("/api/settings/apis")).status).toBe(401);
});

it("checks whether the key works for this service, for admins only", async () => {
  expect((await check()).status).toBe(409);   // no key yet
  mk.up = true; mk.keys = { rapidapi: SHARED };
  await link.sync();
  status = 200;
  expect((await check()).data).toEqual({ ok: true });
  expect(used.includes(SHARED)).toBe(true);
  status = 403;
  const r = await check();
  expect(r.status).toBe(502);
  expect(r.text).not.toContain(SHARED);
  const { client } = await addPerson(t, c);
  expect((await check(client)).status).toBe(403);
  expect((await check(new Client(t.base))).status).toBe(401);
});
