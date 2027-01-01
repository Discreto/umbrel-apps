/** Keys from MyKeys: the app's side, with a stand-in that seals its answers like the real one (tested in mykeys/tests/keys.test.ts). */
import { afterEach, beforeEach, expect, it } from "vitest";
import { ownKeys, pinProvider } from "../server/src/settings.js";
import { MyKeysLink } from "../server/src/mykeys/client.js";
import { seal, secretFor, unseal, type Question } from "../server/src/mykeys/seal.js";
import { Client, startApp, setUp, type TestApp, addPerson } from "./helpers.js";

const SECRET = secretFor("ab".repeat(32), "myparcels"), OWN = "o".repeat(32), SHARED = "s".repeat(32);
/** what MyKeys has and answers; up = false: not installed or stopped */
const mk = { up: false, keys: {} as Record<string, string>, taken: [] as string[], asked: [] as Question[], secret: SECRET };
const fetcher: typeof fetch = async (_url, init) => {
  if (!mk.up) throw new Error("not there");
  const q = JSON.parse(String(init!.body)) as { nonce: string; box: string };
  expect(String(init!.body)).not.toContain(OWN);
  mk.asked.push(unseal(SECRET, "myparcels", "question", q.nonce, q.box) as Question);
  return new Response(JSON.stringify({ box: seal(mk.secret, "myparcels", "answer", q.nonce, { v: 1, keys: mk.keys, taken: mk.taken, port: 3981, home: "1".repeat(32) }) }));
};
let t: TestApp, link: MyKeysLink, c: Client;
beforeEach(async () => {
  Object.assign(mk, { up: false, keys: {}, taken: [], asked: [], secret: SECRET });
  t = await startApp({ withKey: false, more: (db, settingsKey) => ({ myKeys: (link = new MyKeysLink({ db, settingsKey, own: ownKeys(db, settingsKey), fetcher, config: { url: "http://mykeys.test/v1/sync", app: "myparcels", secret: SECRET }, onChange: () => pinProvider(db) })) }) });
  c = (await setUp(t)).client;
});
afterEach(() => t.close());
const settings = async () => (await c.get("/api/settings")).data;

it("moves a saved key over only when MyKeys has it, and then uses the one from there", async () => {
  expect((await c.put("/api/settings/keys/17track", { key: OWN })).status).toBe(200);
  mk.up = true;
  await settings();   // opening Settings asks
  expect(mk.asked[0]!.offers).toEqual([{ service: "17track", key: OWN }]);
  mk.keys = { "17track": SHARED }; mk.taken = ["17track"];
  const s = await settings();
  expect(s).toMatchObject({ provider: "17track", myKeys: { managed: true, port: 3981 }, keys: { "17track": { set: true, hint: "…ssss", shared: true }, pkge: { set: false } } });
  expect(JSON.stringify(s) + JSON.stringify(t.db.prepare("SELECT value FROM settings").all())).not.toContain(SHARED);
  expect(ownKeys(t.db, t.settingsKey)["17track"]!.read()).toBe("");
  mk.up = false;   // MyKeys is stopped: the copy stays
  expect(await link.sync()).toBe(false);
  expect((await settings()).keys["17track"].set).toBe(true);
});

it("a key that comes or goes never switches the tracking service", async () => {
  mk.up = true; mk.keys = { "17track": SHARED };
  expect((await settings()).provider).toBe("17track");   // the only one there is
  mk.keys = { "17track": SHARED, pkge: OWN };
  expect((await settings()).provider).toBe("17track");
  mk.keys = { pkge: OWN };
  expect(await settings()).toMatchObject({ provider: "17track", trackKeySet: false, keys: { pkge: { set: true } } });
});

it("while MyKeys has the keys they can't be changed here, and a false answer changes nothing", async () => {
  mk.up = true; mk.keys = { pkge: SHARED };
  await link.sync();
  expect((await c.put("/api/settings/keys/pkge", { key: OWN })).status).toBe(409);
  expect((await c.del("/api/settings/keys/pkge")).status).toBe(409);
  mk.secret = secretFor("cd".repeat(32), "myparcels"); mk.keys = {};
  expect(await link.sync()).toBe(false);
  expect((await settings()).keys.pkge.set).toBe(true);
  const asked = mk.asked.length, { client } = await addPerson(t, c);
  await client.get("/api/settings");
  expect(mk.asked.length).toBe(asked);   // only an admin's page asks MyKeys
});
