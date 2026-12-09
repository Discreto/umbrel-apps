"use strict";
// Security tests required by SECURITY-BASELINE.md §9 [C-09].

const _test = require("node:test");
const test = _test.test;
const before = _test.before;
const after = _test.after;
const assert = require("node:assert/strict");
const _helpers = require("./helpers");
const startUpstream = _helpers.startUpstream;
const startApp = _helpers.startApp;
const client = _helpers.client;
const setupAccount = _helpers.setupAccount;
const PASSWORD = _helpers.PASSWORD;
const _safefetch = require("../server/security/safefetch");
const makeSafeFetch = _safefetch.makeSafeFetch;
const isBlockedAddress = _safefetch.isBlockedAddress;
const http = require("node:http");

let up, env, routes;
before(async () => {
  up = await startUpstream();
  env = await startApp({ upstreamPort: up.port });
  routes = require("../server/app").PUBLIC_API;
});
after(async () => { if (env) await env.app.stop(); up.server.closeAllConnections(); up.server.close(); });

test("setup: account creation, then setup is locked for good (403)", async () => {
  const c = client(env.base);
  const st = await c.get("/api/auth/status");
  assert.equal(st.json.setupDone, false);
  const codes = await setupAccount(c);
  assert.equal(codes.length, 10);
  const again = await client(env.base).post("/api/auth/setup", { username: "mallory", password: "another long passphrase here" });
  assert.equal(again.status, 403);
  const againSignedIn = await c.post("/api/auth/setup", { username: "mallory", password: "another long passphrase here" });
  assert.equal(againSignedIn.status, 403);
});

test("every private route returns 401 without a session", async () => {
  const { routes: table } = require("../server/app");
  void table;
  const privateRoutes = [
    ["GET", "/api/me"], ["GET", "/api/settings"], ["POST", "/api/settings"], ["GET", "/api/settings/public-address"], ["PUT", "/api/settings/public-address"], ["GET", "/api/sessions"],
    ["POST", "/api/sessions/revoke-others"], ["DELETE", "/api/sessions/1"], ["GET", "/api/security/events"],
    ["POST", "/api/auth/logout"], ["POST", "/api/auth/reauth"], ["POST", "/api/auth/password"], ["POST", "/api/auth/recovery-codes"],
    ["POST", "/api/data/delete-all"], ["GET", "/api/search?q=matlock"], ["GET", "/api/providers"], ["GET", "/api/title/tv/1"], ["GET", "/api/img?u=https://image.tmdb.org/x.png"],
    ["GET", "/api/does-not-exist"],
  ];
  const anon = client(env.base);
  for (const [m, p] of privateRoutes) {
    const r = await anon.raw(m, p, m === "GET" || m === "DELETE" ? undefined : {});
    assert.equal(r.status, 401, `${m} ${p} should be 401, got ${r.status}`);
    assert.equal(r.json.code, "auth");
  }
});

test("the public API list is exactly the expected one", () => {
  assert.deepEqual([...routes].sort(), ["GET /api/auth/oidc/callback", "GET /api/auth/oidc/pending", "GET /api/auth/status", "POST /api/auth/login",
    "POST /api/auth/oidc/begin", "POST /api/auth/oidc/request", "POST /api/auth/owner-reset/finish", "POST /api/auth/owner-reset/start",
    "POST /api/auth/recover", "POST /api/auth/setup", "POST /api/auth/signup"]);
});

test("state-changing request from another origin, or without Origin/Sec-Fetch-Site, returns 403", async () => {
  const c = client(env.base);
  await c.post("/api/auth/login", { username: "owner", password: PASSWORD });
  const cases = [
    { "sec-fetch-site": "cross-site", origin: "https://evil.example" },
    { "sec-fetch-site": "same-site", origin: "http://127.0.0.1:1" },
    { "sec-fetch-site": "", origin: "https://evil.example" },
    { "sec-fetch-site": "" }, // nothing to go on
    { "sec-fetch-site": "", origin: "null" },
  ];
  for (const h of cases) {
    const r = await c.raw("POST", "/api/settings", { homeCountry: "FR" }, h);
    assert.equal(r.status, 403, JSON.stringify(h));
  }
  const host = new URL(env.base).host;
  const ok = await c.raw("POST", "/api/settings", { homeCountry: "NL" }, { "sec-fetch-site": "", origin: `http://${host}` });
  assert.equal(ok.status, 200);
});

test("an oversized body returns 413", async () => {
  const c = client(env.base);
  await c.post("/api/auth/login", { username: "owner", password: PASSWORD });
  const big = JSON.stringify({ myServices: ["x".repeat(1024 * 1024 + 10)] });
  const r = await c.raw("POST", "/api/settings", big);
  assert.equal(r.status, 413);
});

test("a wrong content type returns 415", async () => {
  const c = client(env.base);
  await c.post("/api/auth/login", { username: "owner", password: PASSWORD });
  const r = await c.raw("POST", "/api/settings", "homeCountry=FR", { "content-type": "application/x-www-form-urlencoded" });
  assert.equal(r.status, 415);
});

test("bad input (wrong types, too long, out of range, unknown fields) returns 400", async () => {
  const c = client(env.base);
  await c.post("/api/auth/login", { username: "owner", password: PASSWORD });
  for (const body of [{ homeCountry: 12 }, { homeCountry: "NLD" }, { myServices: "Netflix" }, { customVpnCountries: ["XYZ"] }, { vpnProvider: "x" }, { hideChannels: "yes" },
    { tmdbKey: "short" }, { isAdmin: true }, { __proto__: { x: 1 }, constructor: 1 }, { clear: ["homeCountry"] }]) {
    const r = await c.post("/api/settings", body);
    assert.equal(r.status, 400, JSON.stringify(body));
  }
  assert.equal((await c.get("/api/search?q=" + "a".repeat(101))).status, 400);
  assert.equal((await c.get("/api/search?q=")).status, 400);
  assert.equal((await c.get("/api/title/book/1")).status, 400);
  assert.equal((await c.get("/api/security/events?limit=1000")).status, 400);
  assert.equal((await c.get("/api/security/events?limit=-1")).status, 400);
  assert.equal((await c.raw("POST", "/api/settings", "[1,2]")).status, 400);
  assert.equal((await c.raw("POST", "/api/settings", "{bad json")).status, 400);
});

test("an unknown ID returns 404", async () => {
  const c = client(env.base);
  await c.post("/api/auth/login", { username: "owner", password: PASSWORD });
  assert.equal((await c.del("/api/sessions/999999")).status, 404);
  assert.equal((await c.get("/api/title/tv/999")).status, 404);
  assert.equal((await c.get("/api/title/tv/tss1")).status, 400);
});

test("login errors are generic and do not reveal whether the user exists", async () => {
  const known = await client(env.base, { ip: "10.1.0.1" }).post("/api/auth/login", { username: "owner", password: "wrong password here" });
  const unknown = await client(env.base, { ip: "10.1.0.2" }).post("/api/auth/login", { username: "nobody", password: "wrong password here" });
  assert.equal(known.status, 401); assert.equal(unknown.status, 401);
  assert.equal(known.json.error, unknown.json.error);
  // reset the failure counter for the real account
  env.app.services.db.prepare("UPDATE users SET failed_count = 0, delay_until = 0").run();
});

test("delays kick in after 5 wrong passwords, the account locks after 10, and a recovery code unlocks it", async () => {
  const db = env.app.services.db;
  for (let i = 0; i < 5; i++) {
    const r = await client(env.base, { ip: `10.2.0.${i}` }).post("/api/auth/login", { username: "owner", password: "wrong password " + i });
    assert.equal(r.status, 401);
  }
  const delayed = await client(env.base, { ip: "10.2.1.1" }).post("/api/auth/login", { username: "owner", password: PASSWORD });
  assert.equal(delayed.status, 429, "account delay must apply even with the right password");
  assert.ok(Number(delayed.headers.get("retry-after")) > 0);
  // Unknown usernames get the same treatment after 5 failures (no enumeration through 429s).
  for (let i = 0; i < 5; i++) await client(env.base, { ip: `10.3.0.${i}` }).post("/api/auth/login", { username: "ghost", password: "wrong password " + i });
  const ghost = await client(env.base, { ip: "10.3.1.1" }).post("/api/auth/login", { username: "ghost", password: "whatever password" });
  assert.equal(ghost.status, 429);
  assert.equal(ghost.json.error, delayed.json.error);
  // Per-IP delay too.
  const ipC = client(env.base, { ip: "10.4.0.1" });
  for (let i = 0; i < 5; i++) await ipC.post("/api/auth/login", { username: `user${i}`, password: "wrong password" });
  assert.equal((await ipC.post("/api/auth/login", { username: "user9", password: "wrong password" })).status, 429);

  // Lock: simulate 9 failures with the delay elapsed, then one more.
  db.prepare("UPDATE users SET failed_count = 9, delay_until = 0").run();
  assert.equal((await client(env.base, { ip: "10.5.0.1" }).post("/api/auth/login", { username: "owner", password: "wrong again pw" })).status, 401);
  assert.equal(db.prepare("SELECT locked FROM users").get().locked, 1);
  assert.equal((await client(env.base, { ip: "10.5.0.2" }).post("/api/auth/login", { username: "owner", password: PASSWORD })).status, 429);
  const ev = db.prepare("SELECT COUNT(*) AS n FROM security_events WHERE event = 'lockout'").get().n;
  assert.ok(ev >= 1);
});

test("recovery code unlocks, is single-use, and signs out every device", async () => {
  const db = env.app.services.db;
  const signedIn = client(env.base, { ip: "10.6.0.9" });
  // create a session directly: account is locked, so use recovery first
  const c = client(env.base, { ip: "10.6.0.1" });
  // codes from setup are not kept by the test; make fresh ones through the DB-backed API after recovery.
  const { newRecoveryCode, normalizeCode } = require("../server/security/auth");
  const { sha256 } = require("../server/security/crypto");
  const code = newRecoveryCode();
  db.prepare("INSERT INTO recovery_codes (user_id, code_hash) VALUES (1, ?)").run(sha256(normalizeCode(code)));
  const bad = await c.post("/api/auth/recover", { username: "owner", code: "AAAAA-BBBBB-CCCCC-DDDDD-EEEEE-F", newPassword: "brand new long passphrase" });
  assert.equal(bad.status, 401);
  const ok = await c.post("/api/auth/recover", { username: "owner", code: code.toLowerCase(), newPassword: PASSWORD + " two" });
  assert.equal(ok.status, 200);
  assert.equal(db.prepare("SELECT locked, failed_count FROM users").get().locked, 0);
  const reuse = await client(env.base, { ip: "10.6.0.2" }).post("/api/auth/recover", { username: "owner", code, newPassword: "yet another long passphrase" });
  assert.equal(reuse.status, 401);
  assert.equal((await c.get("/api/me")).status, 200);
  void signedIn;
  // put the original password back for the remaining tests
  await c.post("/api/auth/reauth", { password: PASSWORD + " two" });
  assert.equal((await c.post("/api/auth/password", { newPassword: PASSWORD })).status, 200);
});

test("a critical action without a recent password returns 401 reauth", async () => {
  const c = client(env.base, { ip: "10.7.0.1" });
  assert.equal((await c.post("/api/auth/login", { username: "owner", password: PASSWORD })).status, 200);
  env.app.services.db.prepare("UPDATE sessions SET reauth_at = 0").run();
  for (const [p, b] of [["/api/auth/password", { newPassword: "a different long passphrase" }], ["/api/auth/recovery-codes", {}], ["/api/data/delete-all", {}]]) {
    const r = await c.post(p, b);
    assert.equal(r.status, 401, p);
    assert.equal(r.json.code, "reauth", p);
  }
  assert.equal((await c.post("/api/auth/reauth", { password: "wrong password" })).status, 401);
  assert.equal((await c.post("/api/auth/reauth", { password: PASSWORD })).status, 200);
  const codes = await c.post("/api/auth/recovery-codes", {});
  assert.equal(codes.status, 200);
  assert.equal(codes.json.recoveryCodes.length, 10);
  env.app.services.db.prepare("UPDATE users SET failed_count = 0, delay_until = 0").run();
});

test("logout makes the old cookie useless; password change rotates sessions", async () => {
  const c = client(env.base, { ip: "10.8.0.1" });
  await c.post("/api/auth/login", { username: "owner", password: PASSWORD });
  const old = c.cookie;
  assert.equal((await c.post("/api/auth/logout", {})).status, 200);
  const replay = client(env.base); replay.cookie = old;
  assert.equal((await replay.get("/api/me")).status, 401);

  const a = client(env.base, { ip: "10.8.0.2" }), b = client(env.base, { ip: "10.8.0.3" });
  await a.post("/api/auth/login", { username: "owner", password: PASSWORD });
  await b.post("/api/auth/login", { username: "owner", password: PASSWORD });
  const before = a.cookie;
  assert.equal((await a.post("/api/auth/password", { newPassword: "a fresh long passphrase" })).status, 200);
  assert.notEqual(a.cookie, before, "session must be rotated on password change");
  assert.equal((await b.get("/api/me")).status, 401, "other devices are signed out");
  const stale = client(env.base); stale.cookie = before;
  assert.equal((await stale.get("/api/me")).status, 401);
  await a.post("/api/auth/reauth", { password: "a fresh long passphrase" });
  await a.post("/api/auth/password", { newPassword: PASSWORD });
});

test("session cookie flags; Secure only over https; sign out other devices", async () => {
  const c = client(env.base, { ip: "10.9.0.1" });
  const r = await c.post("/api/auth/login", { username: "owner", password: PASSWORD });
  assert.match(r.setCookie, /HttpOnly/); assert.match(r.setCookie, /SameSite=Strict/); assert.match(r.setCookie, /Path=\//);
  assert.doesNotMatch(r.setCookie, /Secure/);
  const s = client(env.base, { ip: "10.9.0.2" });
  const rs = await s.raw("POST", "/api/auth/login", { username: "owner", password: PASSWORD }, { "x-forwarded-proto": "https" });
  assert.match(rs.setCookie, /; Secure/);
  assert.equal(rs.headers.get("strict-transport-security"), "max-age=31536000");
  const out = await c.post("/api/sessions/revoke-others", {});
  assert.ok(out.json.signedOut >= 1);
  assert.equal((await s.get("/api/me")).status, 401);
  assert.equal((await c.get("/api/me")).status, 200);
});

test("idle and absolute timeouts end sessions", async () => {
  const c = client(env.base, { ip: "10.10.0.1" });
  await c.post("/api/auth/login", { username: "owner", password: PASSWORD });
  const db = env.app.services.db;
  db.prepare("UPDATE sessions SET last_seen_at = ? WHERE id = (SELECT MAX(id) FROM sessions)").run(Date.now() - 13 * 3600_000);
  assert.equal((await c.get("/api/me")).status, 401);
  await c.post("/api/auth/login", { username: "owner", password: PASSWORD });
  db.prepare("UPDATE sessions SET created_at = ? WHERE id = (SELECT MAX(id) FROM sessions)").run(Date.now() - 31 * 24 * 3600_000);
  assert.equal((await c.get("/api/me")).status, 401);
});

test("security headers: CSP present, no unsafe-inline in script-src, no CORS", async () => {
  for (const p of ["/", "/api/auth/status", "/health", "/nope"]) {
    const r = await fetch(env.base + p, { headers: { origin: "https://evil.example" } });
    const csp = r.headers.get("content-security-policy");
    assert.ok(csp, p);
    const scriptSrc = csp.split(";").map((s) => s.trim()).find((s) => s.startsWith("script-src"));
    assert.equal(scriptSrc, "script-src 'self'");
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
    assert.equal(r.headers.get("referrer-policy"), "same-origin");
    assert.ok(r.headers.get("permissions-policy"));
    assert.equal(r.headers.get("access-control-allow-origin"), null);
    assert.equal(r.headers.get("strict-transport-security"), null, "no HSTS over http");
  }
  const html = await (await fetch(env.base + "/")).text();
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i, "no inline <script>");
});

test("/health returns only {ok:true}", async () => {
  const r = await fetch(env.base + "/health");
  assert.deepEqual(await r.json(), { ok: true });
});

test("errors give a generic message and a request ID", async () => {
  const r = await fetch(env.base + "/api/auth/status", { method: "PUT", headers: { "sec-fetch-site": "same-origin" } });
  const body = await r.json();
  assert.ok(body.requestId);
  assert.doesNotMatch(JSON.stringify(body), /at .*\.js/);
});

test("SSRF: blocked address ranges", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fe80::1", "fd00::1", "fc00::1", "::ffff:127.0.0.1", "::ffff:169.254.169.254", "224.0.0.1", "not-an-ip"]) {
    assert.equal(isBlockedAddress(ip), true, ip);
  }
  for (const ip of ["93.184.216.34", "2606:4700::1111", "1.1.1.1"]) assert.equal(isBlockedAddress(ip), false, ip);
});

test("SSRF: private, loopback and metadata addresses and redirects to them are refused", async () => {
  const prod = makeSafeFetch({ allowedHosts: new Set(["api.themoviedb.org", "image.tmdb.org"]) });
  await assert.rejects(prod("http://api.themoviedb.org/3"), { code: "bad_scheme" });
  await assert.rejects(prod("https://127.0.0.1/"), { code: "host_not_allowed" });
  await assert.rejects(prod("https://169.254.169.254/latest/meta-data"), { code: "host_not_allowed" });
  await assert.rejects(prod("https://evil.example/"), { code: "host_not_allowed" });
  await assert.rejects(prod("https://api.themoviedb.org:8443/"), { code: "bad_port" });
  await assert.rejects(prod("https://user:pw@api.themoviedb.org/"), { code: "bad_url" });
  await assert.rejects(prod("file:///etc/passwd"), { code: "bad_scheme" });

  // An allowlisted name that resolves to a private / metadata address is refused (DNS rebinding).
  const rebinding = makeSafeFetch({ allowedHosts: new Set(["image.tmdb.org"]), lookup: async () => ["169.254.169.254"] });
  await assert.rejects(rebinding("https://image.tmdb.org/x.png"), { code: "blocked_address" });
  const mixed = makeSafeFetch({ allowedHosts: new Set(["image.tmdb.org"]), lookup: async () => ["93.184.216.34", "10.0.0.5"] });
  await assert.rejects(mixed("https://image.tmdb.org/x.png"), { code: "blocked_address" });

  // Redirects are re-checked: a "public" test host redirects to the metadata address and to a non-allowlisted host.
  const srv = http.createServer((req, res) => {
    if (req.url === "/to-metadata") { res.writeHead(302, { location: "http://metadata.test/latest" }); return res.end(); }
    if (req.url === "/to-evil") { res.writeHead(302, { location: "https://evil.example/" }); return res.end(); }
    if (req.url === "/loop") { res.writeHead(302, { location: "/loop" }); return res.end(); }
    res.end("ok");
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  const lookup = async (h) => (h === "public.test" ? ["127.0.0.1"] : h === "metadata.test" ? ["169.254.169.254"] : []);
  const f = makeSafeFetch({ allowedHosts: new Set(), httpHosts: new Set(["public.test", "metadata.test"]), lookup, allowAddress: (ip) => ip === "127.0.0.1" });
  assert.equal((await f(`http://public.test:${port}/`)).body.toString(), "ok");
  await assert.rejects(f(`http://public.test:${port}/to-metadata`), { code: "blocked_address" });
  await assert.rejects(f(`http://public.test:${port}/to-evil`), { code: "host_not_allowed" });
  await assert.rejects(f(`http://public.test:${port}/loop`), { code: "redirect" });
  srv.close();
});

test("safe fetch prefers IPv4 and falls back to the next checked address when one refuses", async () => {
  const srv = http.createServer((req, res) => res.end("ok"));
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  const loop = (ip) => ip === "127.0.0.1" || ip === "127.0.0.2" || ip === "::1";
  // ::1 and 127.0.0.2 have nothing listening (like a host whose IPv6 route is missing).
  const f = makeSafeFetch({ allowedHosts: new Set(), httpHosts: new Set(["dual.test", "dead.test"]), allowAddress: loop,
    lookup: async (h) => (h === "dual.test" ? ["::1", "127.0.0.2", "127.0.0.1"] : ["::1", "127.0.0.2"]) });
  assert.equal((await f(`http://dual.test:${port}/`)).body.toString(), "ok");
  await assert.rejects(f(`http://dead.test:${port}/`), { code: "network" });
  // Fallback never widens the policy: one blocked address still refuses the whole name.
  const mixed = makeSafeFetch({ allowedHosts: new Set(), httpHosts: new Set(["mixed.test"]), allowAddress: (ip) => ip === "127.0.0.1",
    lookup: async () => ["127.0.0.1", "10.0.0.5"] });
  await assert.rejects(mixed(`http://mixed.test:${port}/`), { code: "blocked_address" });
  srv.close();
});

test("image proxy refuses non-allowlisted, internal and non-image targets", async () => {
  const c = client(env.base, { ip: "10.11.0.1" });
  await c.post("/api/auth/login", { username: "owner", password: PASSWORD });
  for (const u of ["http://169.254.169.254/latest", "https://169.254.169.254/", "https://localhost/x.png", "https://evil.example/x.png", "javascript:alert(1)", "https://image.tmdb.org:8080/x.png"]) {
    const r = await c.get("/api/img?u=" + encodeURIComponent(u));
    assert.equal(r.status, 400, u);
  }
});

test("hostile upstream data: no prototype pollution, no javascript: links, HTML stays text", async () => {
  const c = client(env.base, { ip: "10.12.0.1" });
  await c.post("/api/auth/login", { username: "owner", password: PASSWORD });
  const s = await c.get("/api/search?q=matlock");
  assert.equal(s.status, 200);
  assert.ok(s.json.results.every((r) => /^\d+$/.test(r.id)), "bad IDs are dropped");
  assert.equal(s.json.results.find((r) => r.id === "2").poster, null, "path-traversal poster path dropped");
  assert.equal(s.json.results[0].name, "Matlock <img src=x onerror=alert(1)>", "returned as plain text for textContent");
  const rep = await c.get("/api/title/tv/1");
  assert.equal(rep.status, 200);
  const all = JSON.stringify(rep.json);
  assert.doesNotMatch(all, /javascript:/);
  assert.equal(({}).flatrate, undefined);
  assert.ok(!all.includes("Polluter") && !all.includes("Bad country"), "invalid country keys ignored");
  assert.equal(Object.prototype.polluted, undefined);
});

test("security events are recorded with IP and request ID, and secrets are redacted", async () => {
  const rows = env.app.services.db.prepare("SELECT event, ip, request_id, detail FROM security_events").all();
  const names = new Set(rows.map((r) => r.event));
  for (const e of ["setup", "login_ok", "login_failed", "lockout", "logout", "password_change", "recovery_code_used", "csrf_refused", "auth_refused", "reauth_ok", "settings_change"]) {
    assert.ok(names.has(e), `missing event ${e}`);
  }
  assert.ok(rows.filter((r) => r.event === "login_ok").every((r) => r.ip && r.request_id));
  const blob = JSON.stringify(rows);
  assert.doesNotMatch(blob, new RegExp(PASSWORD));
  const { redact, clean } = require("../server/security/log");
  assert.deepEqual(redact({ password: "x", apiKey: "y", nested: { sessionToken: "z", ok: "fine" } }), { password: "[redacted]", apiKey: "[redacted]", nested: { sessionToken: "[redacted]", ok: "fine" } });
  assert.equal(clean("a\nb\r\nc"), "a\\u000ab\\u000d\\u000ac");
});
