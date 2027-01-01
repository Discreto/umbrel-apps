/** The Anthropic key from MyKeys, with a stand-in that seals its answers like the real one (tested in mykeys/tests/keys.test.ts). */
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, it } from "vitest";
import { createApp } from "../server/src/app";
import { orderedMigrations, runMigrations } from "../server/src/db/migrate";
import * as schema from "../server/src/db/schema";
import { seed as seedDb } from "../server/src/db/seed";
import { MyKeysLink, myKeysState, sharedKey, forgetShared } from "../server/src/mykeys/client";
import { ownKeys } from "../server/src/mykeys/host";
import { seal, secretFor, unseal, type Question } from "../server/src/mykeys/seal";
import { peopleData } from "../server/src/people-data";
import { setLogSink } from "../server/src/security/log";

const MIG = join(__dirname, "../server/drizzle");
const migrations = orderedMigrations(JSON.parse(readFileSync(join(MIG, "meta/_journal.json"), "utf8")),
  Object.fromEntries(readdirSync(MIG).filter((f) => f.endsWith(".sql")).map((f) => [f.replace(/\.sql$/, ""), readFileSync(join(MIG, f), "utf8")])));
const fresh = () => { const d = drizzle(new Database(":memory:"), { schema }); runMigrations(d, migrations); seedDb(d); return d; };

const SECRET = secretFor("ab".repeat(32), "myfinances"), OWN = `sk-ant-${"o".repeat(40)}`, SHARED = `sk-ant-${"s".repeat(40)}`, PASSWORD = "correct horse battery staple", KEY = new Uint8Array(32).fill(7);
const mk = { up: false, keys: {} as Record<string, string>, taken: [] as string[], asked: [] as Question[], secret: SECRET };
const fetcher: typeof fetch = async (_url, init) => {
  if (!mk.up) throw new Error("not there");
  const q = JSON.parse(String(init!.body)) as { nonce: string; box: string };
  expect(String(init!.body)).not.toContain(OWN);
  mk.asked.push(unseal(SECRET, "myfinances", "question", q.nonce, q.box) as Question);
  return new Response(JSON.stringify({ box: seal(mk.secret, "myfinances", "answer", q.nonce, { v: 1, keys: mk.keys, taken: mk.taken, port: 3981, home: "1".repeat(32) }) }));
};
let app: ReturnType<typeof createApp>, db: ReturnType<typeof fresh>, link: MyKeysLink, me: string, logs: string[];
const req = async (method: string, path: string, body?: unknown, cookie = me) => {
  const res = await app.request(`/api${path}`, { method, headers: { "sec-fetch-site": "same-origin", ...(cookie ? { cookie } : {}), "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, text, data: JSON.parse(text), cookie: (res.headers.get("set-cookie") || "").split(";")[0]! };
};
beforeEach(async () => {
  Object.assign(mk, { up: false, keys: {}, taken: [], asked: [], secret: SECRET });
  logs = []; setLogSink((l) => logs.push(l));
  db = fresh();
  const key = Buffer.from(KEY);
  link = new MyKeysLink({ db, settingsKey: key, own: ownKeys(db, KEY), fetcher, config: { url: "http://mykeys.test/v1/sync", app: "myfinances", secret: SECRET } });
  app = createApp({ db, secretKey: KEY, people: peopleData({ open: fresh, remove: () => {} }),
    myKeys: { key: () => sharedKey(db, key, "anthropic"), forget: () => forgetShared(db, "anthropic"), state: () => myKeysState(db), sync: () => link.sync() } });
  me = (await req("POST", "/auth/setup", { username: "alex", password: PASSWORD }, "")).cookie;
});
const tax = async (cookie = me) => (await req("GET", "/tax/state", undefined, cookie)).data.settings as { hasKey: boolean; keyHint: string; managed?: boolean; model: string };
const everything = () => JSON.stringify([db.select().from(schema.settings).all(), db.select().from(schema.taxKv).all()]);

it("moves the key saved in Taxes over only when MyKeys has it, and keeps the model", async () => {
  expect((await req("PUT", "/tax/settings", { apiKey: OWN, model: "claude-test" })).status).toBe(200);
  mk.up = true;
  expect((await req("GET", "/settings/apis")).data).toMatchObject({ shared: false, myKeys: { managed: true } });   // opening the page asks
  expect(mk.asked[0]!.offers).toEqual([{ service: "anthropic", key: OWN }]);
  expect(await tax()).toMatchObject({ hasKey: true, keyHint: "…oooo" });   // nobody decided yet: nothing changed
  mk.keys = { anthropic: SHARED }; mk.taken = ["anthropic"];
  expect((await req("GET", "/settings/apis")).data).toEqual({ shared: true, myKeys: { managed: true, port: 3981 } });
  expect(ownKeys(db, KEY).anthropic!.read()).toBe("");
  expect(await tax()).toMatchObject({ hasKey: true, keyHint: "…ssss", managed: true, model: "claude-test" });
  // another model is saved without a second copy of the key
  expect((await req("PUT", "/tax/settings", { model: "claude-other" })).status).toBe(200);
  expect(ownKeys(db, KEY).anthropic!.read()).toBe("");
  const all = everything() + logs.join("") + (await req("GET", "/settings")).text + (await req("GET", "/export/all.json")).text + (await req("GET", "/tax/export")).text;
  expect(all).not.toContain(SHARED);
  expect((await req("GET", "/settings")).text + (await req("GET", "/export/all.json")).text).not.toContain("mykeys");
  mk.up = false;   // MyKeys is stopped: the copy stays
  expect(await link.sync()).toBe(false);
  expect(await tax()).toMatchObject({ hasKey: true, model: "claude-other" });
});

it("while MyKeys has the keys they can't be changed here, and a false answer changes nothing", async () => {
  mk.up = true; mk.keys = { anthropic: SHARED };
  await link.sync();
  expect((await req("PUT", "/tax/settings", { apiKey: OWN })).status).toBe(409);
  expect((await req("PUT", "/tax/settings", { clearKey: true })).status).toBe(409);
  mk.secret = secretFor("cd".repeat(32), "myfinances"); mk.keys = {};
  expect(await link.sync()).toBe(false);
  expect((await tax()).hasKey).toBe(true);
  mk.secret = SECRET;   // removed in MyKeys: gone here too
  await link.sync();
  expect(await tax()).toMatchObject({ hasKey: false, managed: true });
  expect((await req("GET", "/settings/apis", undefined, "")).status).toBe(401);
});

it("the owner's key is not given to the other people: they keep their own", async () => {
  mk.up = true; mk.keys = { anthropic: SHARED };
  await link.sync();
  expect((await req("POST", "/admin/users", { username: "bruno", password: "copper lantern meadow sixteen", role: "user" })).status).toBe(201);
  const b = (await req("POST", "/auth/login", { username: "bruno", password: "copper lantern meadow sixteen" }, "")).cookie;
  expect((await tax(b)).hasKey).toBe(false);
  expect((await req("PUT", "/tax/settings", { apiKey: OWN }, b)).status).toBe(200);
  expect(await tax(b)).toMatchObject({ hasKey: true, keyHint: "…oooo" });
  expect((await tax()).keyHint).toBe("…ssss");
  expect((await req("GET", "/settings/apis", undefined, b)).status).toBe(403);
});
