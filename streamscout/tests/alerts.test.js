"use strict";
// "Tell me when it streams": alerts per person, checked against TMDB, a phone note the first time it streams.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");

let up, env, c;
const sent = [];
before(async () => {
  up = await h.startUpstream();
  env = await h.startApp({ upstreamPort: up.port });
  c = h.client(env.base);
  await h.setupAccount(c);
  env.app.services.notify.useFetch(async (url, init) => { sent.push({ url, headers: init.headers, body: init.body }); return { status: 200 }; });
});
after(async () => { if (env) await env.app.stop(); up.server.closeAllConnections(); up.server.close(); });

test("alerts: add, refuse bad ones, list your own only, and need a session", async () => {
  for (const bad of [{ type: "game", id: 1 }, { type: "tv", id: 1 }, { type: "tv", id: 1, season: 500 }, { type: "movie", id: 2, season: 1 }, { type: "movie", id: "1 OR 1=1" }, { type: "movie", id: 2, extra: true }]) {
    assert.equal((await c.post("/api/alerts", bad)).status, 400, JSON.stringify(bad));
  }
  assert.equal((await c.post("/api/alerts", { type: "tv", id: 1, season: 3, name: "Matlock <b>" })).status, 200);
  assert.equal((await c.post("/api/alerts", { type: "tv", id: 1, season: 1, name: "Matlock" })).status, 200);
  const r = await c.post("/api/alerts", { type: "movie", id: 2, name: "Movie B" });
  assert.equal(r.json.alerts.length, 3);
  assert.equal(r.json.alerts.find((a) => a.season === 3).name, "Matlock b", "no markup in names");
  const anon = h.client(env.base, { ip: "10.7.7.7" });
  assert.equal((await anon.get("/api/alerts")).status, 401);
  assert.equal((await anon.post("/api/alerts", { type: "movie", id: 2 })).status, 401);
  assert.equal((await anon.post("/api/notifications/test")).status, 401);
});

test("notification settings: checked addresses, password needed recently, then a test note", async () => {
  const put = (b) => c.raw("PUT", "/api/notifications", b);
  assert.equal((await put({ ntfyServer: "http://169.254.169.254", ntfyTopic: "tv", lang: "en" })).status, 400, "cloud metadata address");
  assert.equal((await put({ ntfyServer: "https://ntfy.sh/topic", ntfyTopic: "tv", lang: "en" })).status, 400, "server only");
  assert.equal((await put({ ntfyServer: "http://127.0.0.1:8090", ntfyTopic: "bad topic!", lang: "en" })).status, 400);
  assert.equal((await put({ ntfyServer: "http://127.0.0.1:8090", ntfyTopic: "ss-fake-topic", lang: "en", haWebhook: "http://127.0.0.1:8123/api/webhook/abcdefgh12" })).status, 400, "ntfy only: no Home Assistant webhook");
  const ok = await put({ ntfyServer: "http://127.0.0.1:8090", ntfyTopic: "ss-fake-topic", lang: "en" });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.ntfyTopic, "ss-fake-topic");
  assert.deepEqual(Object.keys(ok.json).sort(), ["lang", "ntfyServer", "ntfyTokenSet", "ntfyTopic"]);
  assert.equal((await c.post("/api/notifications/test")).json.sent, 1);
  assert.equal(sent.pop().url, "http://127.0.0.1:8090/ss-fake-topic");
});

test("the check notifies once for what streams anywhere now, and keeps waiting for the rest", async () => {
  const found = await env.app.services.alerts.check();
  assert.equal(found, 2, "season 1 and the movie stream; season 3 doesn't yet");
  assert.equal(sent.length, 2);
  assert.ok(sent.some((n) => n.headers.Title === "Now streaming: Matlock, season 1"));
  assert.ok(sent.some((n) => n.headers.Title === "Now streaming: Movie B"));
  assert.ok(sent.every((n) => /Open StreamScout/.test(n.body)));
  const list = (await c.get("/api/alerts")).json.alerts;
  assert.ok(list.find((a) => a.season === 1).notifiedAt);
  assert.equal(list.find((a) => a.season === 3).notifiedAt, null);
  // checked again: nothing new is sent
  assert.equal(await env.app.services.alerts.check(), 0);
  assert.equal(sent.length, 2);
  assert.equal((await c.del("/api/alerts/tv/1/3")).status, 200);
  assert.equal((await c.get("/api/alerts")).json.alerts.some((a) => a.season === 3), false);
});
