"use strict";
// Sign in with Pocket ID (security/sso.js) against a small fake OpenID Connect server (CLAUDE.md C-09).
// The same cases as the Express apps' tests/sso.test.ts.

const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const http = require("node:http");
const { startUpstream, startApp, setupAccount, PASSWORD } = require("./helpers");
const { clearSsoCache } = require("../server/security/sso");

const CLIENT_ID = "test-client";
const CLIENT_SECRET = "test-client-value-for-tests"; // fictional [C-05]

/** A fake identity server: discovery, authorize (signs in `who` without a screen), token, JWKS. */
function fakeIdp() {
  const key = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const otherKey = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const idp = { who: { sub: "sub-owner", preferred_username: "owner", name: "Owner" }, authTime: () => Math.floor(Date.now() / 1000), tamper: {}, lastPrompt: null, issuer: "", server: null };
  const codes = new Map();
  const json = (res, s, b) => res.writeHead(s, { "content-type": "application/json" }).end(JSON.stringify(b));
  idp.server = http.createServer(async (req, res) => {
    const url = new URL(req.url, idp.issuer);
    if (url.pathname === "/.well-known/openid-configuration") return json(res, 200, {
      issuer: idp.issuer, authorization_endpoint: `${idp.issuer}/authorize`, token_endpoint: `${idp.issuer}/token`, jwks_uri: `${idp.issuer}/jwks`,
      response_types_supported: ["code"], subject_types_supported: ["public"], id_token_signing_alg_values_supported: ["RS256"],
      token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post"], code_challenge_methods_supported: ["S256"], authorization_response_iss_parameter_supported: true,
    });
    if (url.pathname === "/jwks") return json(res, 200, { keys: [{ ...key.publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" }] });
    if (url.pathname === "/authorize") {
      const q = url.searchParams;
      if (q.get("client_id") !== CLIENT_ID || q.get("code_challenge_method") !== "S256") return json(res, 400, { error: "invalid_request" });
      idp.lastPrompt = q.get("prompt");
      const code = crypto.randomBytes(16).toString("hex");
      codes.set(code, { nonce: q.get("nonce"), challenge: q.get("code_challenge"), redirectUri: q.get("redirect_uri") });
      const back = new URL(q.get("redirect_uri"));
      back.searchParams.set("code", code); back.searchParams.set("state", q.get("state")); back.searchParams.set("iss", idp.issuer);
      return res.writeHead(302, { location: back.href }).end();
    }
    if (url.pathname === "/token" && req.method === "POST") {
      let raw = ""; for await (const c of req) raw += c;
      const form = new URLSearchParams(raw);
      const basic = (req.headers.authorization || "").startsWith("Basic ") ? Buffer.from(req.headers.authorization.slice(6), "base64").toString().split(":").map(decodeURIComponent) : null;
      const [id, secret] = basic || [form.get("client_id"), form.get("client_secret")];
      if (id !== CLIENT_ID || secret !== CLIENT_SECRET) return json(res, 401, { error: "invalid_client" });
      const entry = codes.get(form.get("code") || ""); codes.delete(form.get("code") || "");
      const challenge = crypto.createHash("sha256").update(form.get("code_verifier") || "").digest("base64url");
      if (!entry || entry.challenge !== challenge || entry.redirectUri !== form.get("redirect_uri")) return json(res, 400, { error: "invalid_grant" });
      const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
      const now = Math.floor(Date.now() / 1000), t = idp.tamper;
      const head = b64({ alg: "RS256", typ: "JWT", kid: "k1" });
      const body = b64({ iss: t.iss || idp.issuer, aud: t.aud || CLIENT_ID, sub: idp.who.sub, iat: now, exp: now + 300, nonce: t.nonce || entry.nonce, auth_time: idp.authTime(), preferred_username: idp.who.preferred_username, name: idp.who.name });
      const sig = crypto.sign("sha256", Buffer.from(`${head}.${body}`), (t.wrongKey ? otherKey : key).privateKey).toString("base64url");
      return json(res, 200, { access_token: "at", token_type: "Bearer", expires_in: 300, id_token: `${head}.${body}.${sig}` });
    }
    json(res, 404, {});
  });
  return idp;
}

/** A browser that keeps every cookie of the app and follows nothing by itself. */
function browser(base, ip = "10.0.1.1") {
  const jar = new Map();
  async function call(method, url, body) {
    const full = url.startsWith("http") ? url : base + url;
    const sameApp = full.startsWith(base);
    const headers = {};
    if (sameApp) {
      headers["sec-fetch-site"] = "same-origin"; headers["x-forwarded-for"] = ip;
      const c = [...jar].filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join("; ");
      if (c) headers.cookie = c;
    }
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(full, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
    if (sameApp) for (const c of res.headers.getSetCookie()) { const [pair] = c.split(";"); const i = pair.indexOf("="); jar.set(pair.slice(0, i), pair.slice(i + 1)); }
    const text = await res.text();
    let data = text; try { data = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, data, json: data, text, location: res.headers.get("location") || "" };
  }
  const b = {
    jar,
    get session() { return jar.get("ss_session") || ""; },
    get: (u) => call("GET", u), post: (u, body = {}) => call("POST", u, body), put: (u, body) => call("PUT", u, body), del: (u) => call("DELETE", u), patch: (u, body) => call("PATCH", u, body),
    async through(purpose, returnTo) {
      const begin = await b.post("/api/auth/oidc/begin", returnTo === undefined ? { purpose } : { purpose, returnTo });
      if (begin.status !== 200) return { begin, final: "" };
      const atIdp = await call("GET", begin.data.url);
      const cb = await b.get(atIdp.location.replace(/^https?:\/\/[^/]+/, ""));
      return { begin, callbackUrl: atIdp.location.replace(/^https?:\/\/[^/]+/, ""), final: cb.location };
    },
  };
  return b;
}

let up, env, idp, admin, ipN = 10;
const fresh = () => browser(env.base, `10.0.2.${ipN++}`);
before(async () => {
  up = await startUpstream();
  env = await startApp({ upstreamPort: up.port });
  idp = fakeIdp();
  await new Promise((r) => idp.server.listen(0, "127.0.0.1", r));
  idp.issuer = `http://127.0.0.1:${idp.server.address().port}`;
  admin = browser(env.base);
  await setupAccount(admin);
  assert.equal((await admin.put("/api/admin/sso", { enabled: true, issuer: idp.issuer, internalUrl: "", clientId: CLIENT_ID, clientSecret: CLIENT_SECRET })).status, 200);
});
after(async () => { if (env) await env.app.stop(); up.server.closeAllConnections(); up.server.close(); idp.server.closeAllConnections(); idp.server.close(); });
beforeEach(() => { idp.tamper = {}; idp.authTime = () => Math.floor(Date.now() / 1000); idp.who = { sub: "sub-owner", preferred_username: "owner", name: "Owner" }; });

const db = () => env.app.services.db;
const reauth = (c) => c.post("/api/auth/reauth", { password: PASSWORD });

test("settings: admin only, the secret is never sent back and is stored encrypted; bad addresses refused", async () => {
  const v = await admin.get("/api/admin/sso");
  assert.equal(v.data.hasSecret, true);
  assert.equal(v.data.redirectUri, `${env.base}/api/auth/oidc/callback`);
  assert.ok(!JSON.stringify(v.data).includes(CLIENT_SECRET));
  const row = db().prepare("SELECT value, encrypted FROM settings WHERE key = 'sso_client_secret'").get();
  assert.equal(row.encrypted, 1);
  assert.ok(!row.value.includes(CLIENT_SECRET));
  assert.equal((await fresh().get("/api/admin/sso")).status, 401);
  await reauth(admin);
  for (const issuer of ["ftp://id.example.com", "http://169.254.169.254", "https://user:pw@id.example.com"])
    assert.equal((await admin.put("/api/admin/sso", { enabled: true, issuer, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET })).status, 400, issuer);
  const wrongIssuer = await admin.put("/api/admin/sso", { enabled: true, issuer: "https://id.example.com", internalUrl: idp.issuer, clientId: CLIENT_ID });
  assert.equal(wrongIssuer.status, 400);
  assert.equal(wrongIssuer.data.code, "sso_unreachable");
});

test("link the admin, then sign in with Pocket ID only: a fresh session, marked as Pocket ID", async () => {
  await reauth(admin);
  assert.equal((await admin.through("link", "/#/settings")).final, "/?sso=linked#/settings");
  const phone = fresh();
  assert.equal((await phone.get("/api/auth/status")).data.sso, true);
  assert.equal((await phone.through("login", "/#/lists")).final, "/#/lists");
  const s = (await phone.get("/api/auth/status")).data;
  assert.equal(s.signedIn, true);
  assert.equal(s.user.username, "owner");
  assert.equal(s.user.ssoLinked, true);
  assert.equal(s.user.hasPassword, true);
  assert.ok(db().prepare("SELECT COUNT(*) AS n FROM sessions WHERE via_sso = 1").get().n >= 1);
});

test("an unknown Pocket ID person gets no session, can ask for an account, and gets in once approved", async () => {
  idp.who = { sub: "sub-marta", preferred_username: "Marta", name: "Marta" };
  const m = fresh();
  assert.equal((await m.through("login")).final, "/?sso=unknown");
  assert.equal(m.session, "");
  assert.deepEqual((await m.get("/api/auth/oidc/pending")).data, { pending: true, displayName: "Marta", username: "marta" });
  assert.equal((await m.post("/api/auth/oidc/request")).status, 202);
  assert.equal((await m.post("/api/auth/oidc/request")).status, 401, "the ticket works once");
  const row = db().prepare("SELECT id, role, status, password_hash FROM users WHERE username = 'marta'").get();
  assert.equal(row.status, "pending"); assert.equal(row.role, "user"); assert.equal(row.password_hash, "");
  assert.equal((await m.through("login")).final, "/?sso=pending");
  assert.equal((await m.post("/api/auth/login", { username: "marta", password: "anything at all here" })).status, 401);
  assert.equal((await admin.patch(`/api/admin/users/${row.id}`, { status: "active" })).status, 200);
  assert.equal((await m.through("login")).final, "/");
  const s = (await m.get("/api/auth/status")).data;
  assert.equal(s.user.hasPassword, false);
  assert.equal(s.user.role, "user");
  assert.equal((await admin.get("/api/admin/users")).data.users.find((u) => u.username === "marta").sso, true);
  // someone with only Pocket ID can't unlink it; confirming it's them needs a fresh passkey at Pocket ID
  db().prepare("UPDATE sessions SET reauth_at = 0 WHERE user_id = ?").run(row.id);
  assert.equal((await m.del("/api/auth/oidc/link")).status, 401);
  idp.authTime = () => Math.floor(Date.now() / 1000) - 3600;
  assert.equal((await m.through("reauth", "/#/settings")).final, "/?sso=failed#/settings");
  assert.equal(idp.lastPrompt, "login");
  idp.authTime = () => Math.floor(Date.now() / 1000);
  idp.who = { sub: "sub-owner", preferred_username: "owner", name: "Owner" }; // someone else's passkey
  assert.equal((await m.through("reauth")).final, "/?sso=failed");
  idp.who = { sub: "sub-marta", preferred_username: "Marta", name: "Marta" };
  assert.equal((await m.through("reauth")).final, "/?sso=confirmed");
  assert.equal((await m.del("/api/auth/oidc/link")).status, 400, "no password to fall back on");
  // an admin can unlink it, which ends the Pocket ID sessions
  await reauth(admin);
  assert.equal((await admin.del(`/api/admin/users/${row.id}/sso`)).status, 200);
  assert.equal((await m.get("/api/auth/status")).data.signedIn, false);
  assert.equal((await m.through("login")).final, "/?sso=unknown");
});

test("an existing account links by entering its password after the Pocket ID sign-in, never by matching names", async () => {
  idp.who = { sub: "sub-other-owner", preferred_username: "owner", name: "Owner" };
  const b = fresh();
  assert.equal((await b.through("login")).final, "/?sso=unknown");
  assert.equal(b.session, "");
  assert.equal((await b.post("/api/auth/oidc/claim")).status, 401);
  assert.equal((await b.post("/api/auth/login", { username: "owner", password: PASSWORD })).status, 200);
  assert.equal((await b.post("/api/auth/oidc/claim")).status, 200);
  const c = fresh();
  assert.equal((await c.through("login")).final, "/");
  assert.equal((await c.get("/api/auth/status")).data.user.username, "owner");
  // one Pocket ID account per person here: linking again replaces it (back to the first one for the next tests)
  idp.who = { sub: "sub-owner", preferred_username: "owner", name: "Owner" };
  await reauth(admin);
  assert.equal((await admin.through("link", "/")).final, "/?sso=linked");
});

test("refused: no state cookie or another state (login CSRF), replay, forged tokens, open redirects", async () => {
  const attacker = fresh();
  const begin = await attacker.post("/api/auth/oidc/begin", { purpose: "login" });
  const atIdp = await fetch(begin.data.url, { redirect: "manual" });
  const cb = atIdp.headers.get("location").replace(/^https?:\/\/[^/]+/, "");
  const victim = fresh();
  assert.equal((await victim.get(cb)).location, "/?sso=expired");
  assert.equal(victim.session, "");
  assert.equal((await attacker.get(cb.replace(/state=[^&]+/, "state=forged"))).location, "/?sso=expired");
  assert.equal(attacker.session, "");

  const ok = fresh();
  const r = await ok.through("login");
  assert.equal(r.final, "/");
  const replay = fresh();
  for (const [k, v] of ok.jar) if (k !== "ss_session") replay.jar.set(k, v);
  assert.equal((await replay.get(r.callbackUrl)).location, "/?sso=expired");

  for (const tamper of [{ wrongKey: true }, { aud: "other-client" }, { nonce: "other-nonce" }, { iss: "https://evil.example" }]) {
    idp.tamper = tamper;
    const b = fresh();
    assert.equal((await b.through("login")).final, "/?sso=failed", JSON.stringify(tamper));
    assert.equal(b.session, "");
  }
  idp.tamper = {};
  for (const evil of ["https://evil.example", "//evil.example/x", "/\\evil.example", "javascript:alert(1)"])
    assert.equal((await fresh().through("login", evil)).final, "/", evil);
});

test("a Pocket ID session ends after 24 hours; a password session doesn't", async () => {
  const b = fresh();
  assert.equal((await b.through("login")).final, "/");
  db().prepare("UPDATE sessions SET created_at = ? WHERE via_sso = 1").run(Date.now() - 25 * 3600_000);
  assert.equal((await b.get("/api/me")).status, 401);
  assert.equal((await admin.get("/api/me")).status, 200);
});

test("linking needs the password confirmed; a Pocket ID account linked elsewhere can't be linked again", async () => {
  db().prepare("UPDATE sessions SET reauth_at = 0").run();
  assert.equal((await admin.post("/api/auth/oidc/begin", { purpose: "link" })).status, 401);
  assert.equal((await fresh().post("/api/auth/oidc/begin", { purpose: "link" })).status, 401);
  idp.who = { sub: "sub-ana", preferred_username: "ana", name: "Ana" };
  const a = fresh();
  await a.through("login");
  assert.equal((await a.post("/api/auth/oidc/request")).status, 202);
  await reauth(admin);
  assert.equal((await admin.through("link", "/")).final, "/?sso=taken");
});

test("switched off: nothing starts, a flow already started doesn't finish; Pocket ID down: the password still works", async () => {
  const b = fresh();
  const begin = await b.post("/api/auth/oidc/begin", { purpose: "login" });
  const atIdp = await fetch(begin.data.url, { redirect: "manual" });
  await reauth(admin);
  assert.equal((await admin.put("/api/admin/sso", { enabled: false, issuer: idp.issuer, clientId: CLIENT_ID })).status, 200);
  assert.equal((await b.get(atIdp.headers.get("location").replace(/^https?:\/\/[^/]+/, ""))).location, "/?sso=off");
  assert.equal(b.session, "");
  assert.equal((await b.post("/api/auth/oidc/begin", { purpose: "login" })).status, 404);
  assert.equal((await b.get("/api/auth/status")).data.sso, false);
  // back on, then the server goes away
  assert.equal((await admin.put("/api/admin/sso", { enabled: true, issuer: idp.issuer, clientId: CLIENT_ID })).status, 200);
  const savedIssuer = idp.issuer;
  db().prepare("UPDATE settings SET value = ? WHERE key = 'sso_issuer'").run("http://127.0.0.1:9");
  clearSsoCache();
  const c = fresh();
  assert.equal((await c.post("/api/auth/oidc/begin", { purpose: "login" })).status, 503);
  assert.equal((await c.post("/api/auth/login", { username: "owner", password: PASSWORD })).status, 200);
  db().prepare("UPDATE settings SET value = ? WHERE key = 'sso_issuer'").run(savedIssuer);
});
