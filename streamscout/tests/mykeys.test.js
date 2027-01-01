"use strict";
// Keys from MyKeys, with a stand-in that seals its answers like the real one (tested in mykeys/tests/keys.test.ts).
const assert = require("node:assert/strict");
const http = require("node:http");
const { test, before, after } = require("node:test");
const { startUpstream, startApp, client, setupAccount, FAKE_KEY } = require("./helpers");

const SHARED = "fake1111111111111111111111111111", RAPID = "fake_rapid_" + "r".repeat(20), KEY = "ab".repeat(32);
const mk = { up: true, keys: {}, taken: [], asked: [], key: KEY };
let seal, door, up, a, c;
before(async () => {
  seal = await import("../server/mykeys/seal.mjs");
  const secret = seal.secretFor(KEY, "streamscout");
  door = http.createServer((req, res) => {
    let body = ""; req.on("data", (d) => { body += d; }); req.on("end", () => {
      if (!mk.up) { res.writeHead(503); return res.end(); }
      assert.ok(!body.includes(FAKE_KEY));
      const q = JSON.parse(body);
      mk.asked.push(seal.unseal(secret, "streamscout", "question", q.nonce, q.box));
      res.end(JSON.stringify({ box: seal.seal(seal.secretFor(mk.key, "streamscout"), "streamscout", "answer", q.nonce, { v: 1, keys: mk.keys, taken: mk.taken, port: 3981, home: "1".repeat(32) }) }));
    });
  });
  await new Promise((r) => door.listen(0, "127.0.0.1", r));
  up = await startUpstream();
  mk.up = false;
  a = await startApp({ upstreamPort: up.port, env: { MYKEYS_URL: `http://127.0.0.1:${door.address().port}`, MYKEYS_TOKEN: `streamscout.${secret.toString("hex")}` } });
  c = client(a.base);
  await setupAccount(c);
});
after(async () => { await a.app.stop(); up.server.close(); door.close(); });
const apis = async () => (await c.get("/api/settings/apis")).json;
const rows = () => JSON.stringify(a.app.state.db.prepare("SELECT value FROM settings").all());

test("a saved key moves over only when MyKeys has it, and the copy outlives MyKeys", async () => {
  assert.equal((await apis()).myKeys.managed, false);
  mk.up = true; mk.asked = [];
  await apis(); // opening the page asks
  assert.deepEqual(mk.asked[0].offers, [{ service: "tmdb", key: FAKE_KEY }]);
  mk.keys = { tmdb: SHARED, rapidapi: RAPID }; mk.taken = ["tmdb"];
  const r = await apis();
  assert.deepEqual(r.myKeys, { managed: true, port: 3981 });
  assert.deepEqual(r.apis.tmdb, { keySet: true, keyHint: "…1111", shared: true });
  assert.equal(r.apis.rapidapi.shared, true);
  assert.ok(!(JSON.stringify(r) + rows()).includes(SHARED));
  assert.equal(a.app.services.settings.ownKeys().tmdb.read(), "");
  assert.equal(a.app.services.settings.get().tmdbKey, SHARED);
  mk.up = false;
  await apis();
  const v = (await c.get("/api/settings")).json;
  assert.equal(v.hasTmdbKey, true); assert.equal(v.hasSaKey, true); assert.equal(v.hasOmdbKey, false);
  assert.ok(!JSON.stringify(v).includes(SHARED));
});

test("checks the RapidAPI key with one request, for admins only", async () => {
  mk.up = true;
  assert.equal((await c.post("/api/settings/apis/rapidapi/check")).status, 200);
  assert.equal(up.calls.at(-1).headers["x-rapidapi-key"], RAPID);
  const out = client(a.base, { ip: "10.0.0.2" });
  assert.equal((await out.post("/api/settings/apis/rapidapi/check")).status, 401);
  assert.equal((await out.get("/api/settings/apis")).status, 401);
  const admin = (await c.get("/api/auth/status")).json;
  assert.ok(!JSON.stringify(admin).includes(RAPID));
});

test("while MyKeys has the keys they can't be changed here, and a false answer changes nothing", async () => {
  assert.equal((await c.post("/api/settings", { tmdbKey: FAKE_KEY })).status, 409);
  assert.equal((await c.post("/api/settings", { clear: ["saKey"] })).status, 409);
  assert.equal((await c.post("/api/settings", { homeCountry: "PT" })).status, 200); // the rest still can
  mk.key = "cd".repeat(32); mk.keys = {};
  assert.equal((await apis()).apis.tmdb.keySet, true);
  mk.key = KEY;
  const r = await apis(); // removed in MyKeys: gone here too
  assert.equal(r.apis.tmdb.keySet, false);
  assert.equal((await c.post("/api/settings/apis/rapidapi/check")).status, 409);
});
