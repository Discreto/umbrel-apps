"use strict";
// Public address: page opens through the local link go to the published (tunnel) address; nothing else does.

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { startUpstream, startApp, client, setupAccount } = require("./helpers");
const { cleanPublicAddress } = require("../server/security/public-address");

let up, env, c;
before(async () => {
  up = await startUpstream();
  env = await startApp({ upstreamPort: up.port });
  c = client(env.base);
  await setupAccount(c);
});
after(async () => { if (env) await env.app.stop(); up.server.closeAllConnections(); up.server.close(); });

// A browser opening a page: plain node:http, so the headers are exactly these.
function open(p, headers = {}, method = "GET") {
  const u = new URL(env.base);
  return new Promise((ok, fail) => {
    const req = http.request({ host: u.hostname, port: u.port, path: p, method, headers: { host: "192.168.178.56:3417", "sec-fetch-mode": "navigate", accept: "text/html", ...headers } }, (res) => { res.resume(); ok({ status: res.statusCode, location: res.headers.location || "" }); });
    req.on("error", fail);
    req.end();
  });
}
const put = (body) => c.raw("PUT", "/api/settings/public-address", body);

test("accepts only a plain https address", () => {
  assert.equal(cleanPublicAddress("https://App.Example.com/"), "https://app.example.com");
  assert.equal(cleanPublicAddress("app.example.com"), "https://app.example.com");
  assert.equal(cleanPublicAddress(""), "");
  for (const bad of ["http://app.example.com", "https://app.example.com/path", "https://user:pw@app.example.com", "https://app.example.com:8443", "https://localhost", "javascript:alert(1)"])
    assert.equal(cleanPublicAddress(bad), null, bad);
});

test("sends page opens to the public address, and nothing else", async () => {
  assert.notEqual((await open("/")).status, 302);
  const r = await put({ url: "https://app.example.com", redirect: true });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { url: "https://app.example.com", redirect: true });
  const go = await open("/search?q=x");
  assert.equal(go.status, 302);
  assert.equal(go.location, "https://app.example.com/search?q=x");
  assert.ok(!(await open("//evil.example/")).location.includes("evil"));
  assert.notEqual((await open("/?local")).status, 302);
  assert.notEqual((await open("/", { "cf-ray": "8abc-AMS" })).status, 302);
  assert.notEqual((await open("/", { host: "app.example.com" })).status, 302);
  assert.notEqual((await open("/api/settings", { accept: "application/json", "sec-fetch-mode": "cors" })).status, 302);
  assert.notEqual((await open("/", { "sec-fetch-mode": "cors" })).status, 302);
  assert.notEqual((await open("/health")).status, 302);
  await put({ url: "https://app.example.com", redirect: false });
  assert.notEqual((await open("/")).status, 302);
  assert.deepEqual((await put({ url: "", redirect: true })).json, { url: "", redirect: false });
});

test("refuses bad addresses, and needs a recent password", async () => {
  assert.equal((await put({ url: "http://app.example.com", redirect: true })).status, 400);
  assert.equal((await put({ url: "https://app.example.com/x", redirect: true })).status, 400);
  assert.equal((await put({ url: "https://app.example.com", redirect: "yes" })).status, 400);
  assert.equal((await put({ url: "https://app.example.com", redirect: true, extra: 1 })).status, 400);
  env.app.services.db.prepare("UPDATE sessions SET reauth_at = 0").run();
  const r = await put({ url: "https://app.example.com", redirect: true });
  assert.equal(r.status, 401);
  assert.equal(r.json.code ?? r.json.error, "reauth");
  const anon = client(env.base);
  assert.equal((await anon.get("/api/settings/public-address")).status, 401);
});
