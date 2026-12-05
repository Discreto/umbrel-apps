// Sign in with Pocket ID (security/sso.ts) against a small fake OpenID Connect server.
// The same file runs in every Express app of the store (scripts/sync-ui-kit.mjs copies it from cvmatcher).
import crypto from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { COOKIE } from "../server/src/security/auth.js";
import { clearSsoCache } from "../server/src/security/sso.js";
import { PASSWORD, setUp, startApp, type TestApp } from "./helpers.js";

const CLIENT_ID = "test-client";
const CLIENT_SECRET = "test-client-secret-value";

/** A fake identity server: discovery, authorize (no screen: it signs in `who`), token, JWKS. */
class FakeIdp {
  server!: http.Server;
  issuer = "";
  key = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  otherKey = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  who = { sub: "sub-rita", preferred_username: "rita", name: "Rita Reviewer" };
  authTime = () => Math.floor(Date.now() / 1000);
  tamper: { aud?: string; nonce?: string; wrongKey?: boolean; iss?: string } = {};
  lastPrompt: string | null = null;
  codes = new Map<string, { nonce: string; challenge: string; redirectUri: string }>();

  async start() {
    this.server = http.createServer((req, res) => void this.handle(req, res));
    await new Promise<void>((r) => this.server.listen(0, "127.0.0.1", () => r()));
    this.issuer = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }
  close() { return new Promise<void>((r) => this.server.close(() => r())); }

  private json(res: http.ServerResponse, status: number, body: unknown) {
    res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  }
  private idToken(nonce: string) {
    const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const now = Math.floor(Date.now() / 1000);
    const head = b64({ alg: "RS256", typ: "JWT", kid: "k1" });
    const body = b64({ iss: this.tamper.iss ?? this.issuer, aud: this.tamper.aud ?? CLIENT_ID, sub: this.who.sub, iat: now, exp: now + 300, nonce: this.tamper.nonce ?? nonce, auth_time: this.authTime(), preferred_username: this.who.preferred_username, name: this.who.name });
    const sig = crypto.sign("sha256", Buffer.from(`${head}.${body}`), (this.tamper.wrongKey ? this.otherKey : this.key).privateKey).toString("base64url");
    return `${head}.${body}.${sig}`;
  }
  private async handle(req: http.IncomingMessage, res: http.ServerResponse) {
    const url = new URL(req.url ?? "/", this.issuer);
    if (url.pathname === "/.well-known/openid-configuration")
      return this.json(res, 200, {
        issuer: this.issuer, authorization_endpoint: `${this.issuer}/authorize`, token_endpoint: `${this.issuer}/token`, jwks_uri: `${this.issuer}/jwks`,
        response_types_supported: ["code"], subject_types_supported: ["public"], id_token_signing_alg_values_supported: ["RS256"],
        token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post"], code_challenge_methods_supported: ["S256"],
        authorization_response_iss_parameter_supported: true,
      });
    if (url.pathname === "/jwks") return this.json(res, 200, { keys: [{ ...this.key.publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" }] });
    if (url.pathname === "/authorize") {
      const q = url.searchParams;
      if (q.get("client_id") !== CLIENT_ID || q.get("code_challenge_method") !== "S256") return this.json(res, 400, { error: "invalid_request" });
      this.lastPrompt = q.get("prompt");
      const code = crypto.randomBytes(16).toString("hex");
      this.codes.set(code, { nonce: q.get("nonce")!, challenge: q.get("code_challenge")!, redirectUri: q.get("redirect_uri")! });
      const back = new URL(q.get("redirect_uri")!);
      back.searchParams.set("code", code);
      back.searchParams.set("state", q.get("state")!);
      back.searchParams.set("iss", this.issuer);
      res.writeHead(302, { location: back.href }).end();
      return;
    }
    if (url.pathname === "/token" && req.method === "POST") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const form = new URLSearchParams(raw);
      const basic = req.headers.authorization?.startsWith("Basic ") ? Buffer.from(req.headers.authorization.slice(6), "base64").toString().split(":").map(decodeURIComponent) : null;
      const [id, secret] = basic ?? [form.get("client_id"), form.get("client_secret")];
      if (id !== CLIENT_ID || secret !== CLIENT_SECRET) return this.json(res, 401, { error: "invalid_client" });
      const entry = this.codes.get(form.get("code") ?? "");
      this.codes.delete(form.get("code") ?? ""); // a code works once
      const challenge = crypto.createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url");
      if (!entry || entry.challenge !== challenge || entry.redirectUri !== form.get("redirect_uri")) return this.json(res, 400, { error: "invalid_grant" });
      return this.json(res, 200, { access_token: "at", token_type: "Bearer", expires_in: 300, id_token: this.idToken(entry.nonce) });
    }
    this.json(res, 404, { error: "not_found" });
  }
}

/** A browser that keeps every cookie (the session and the sign-in flow's) and follows nothing by itself. */
class Browser {
  jar = new Map<string, string>();
  constructor(private base: string) {}
  get session() { return this.jar.get(COOKIE) ?? ""; }
  async req(method: string, url: string, json?: unknown) {
    const full = url.startsWith("http") ? url : this.base + url;
    const sameApp = full.startsWith(this.base);
    const headers: Record<string, string> = {};
    if (sameApp) {
      headers.origin = this.base;
      const cookie = [...this.jar].filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join("; ");
      if (cookie) headers.cookie = cookie;
    }
    if (json !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(full, { method, headers, body: json === undefined ? undefined : JSON.stringify(json), redirect: "manual" });
    if (sameApp) for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";");
      const i = pair!.indexOf("=");
      this.jar.set(pair!.slice(0, i), pair!.slice(i + 1));
    }
    const text = await res.text();
    let data: any = text;
    try { data = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, data, location: res.headers.get("location") ?? "" };
  }
  get(url: string) { return this.req("GET", url); }
  post(url: string, json: unknown = {}) { return this.req("POST", url, json); }
  /** Begin → identity server → callback; answers where the app sends the browser in the end. */
  async signInThroughIdp(purpose: "login" | "link" | "reauth", returnTo?: string) {
    const begin = await this.post("/api/auth/oidc/begin", { purpose, returnTo });
    if (begin.status !== 200) return { begin, final: "" };
    const atIdp = await this.get(begin.data.url);
    const callback = await this.get(atIdp.location);
    return { begin, callbackUrl: atIdp.location, final: callback.location };
  }
}

let app: TestApp;
let idp: FakeIdp;
beforeEach(async () => {
  clearSsoCache();
  app = await startApp();
  idp = new FakeIdp();
  await idp.start();
});
afterEach(async () => {
  await app.close();
  await idp.close();
});

/** The admin (password account "reviewer") switches Sign in with Pocket ID on. */
async function admin(): Promise<Browser> {
  await setUp(app);
  const b = new Browser(app.base);
  expect((await b.post("/api/auth/login", { username: "reviewer", password: PASSWORD })).status).toBe(200);
  const r = await b.req("PUT", "/api/admin/sso", { enabled: true, issuer: idp.issuer, internalUrl: "", clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  expect(r.status).toBe(200);
  return b;
}
const sessionsOf = (username: string) =>
  app.db.prepare("SELECT s.via_sso, s.created_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.username = ?").all(username) as { via_sso: number; created_at: number }[];

describe("settings", () => {
  it("admin only, password confirmed recently, the secret is never sent back and is stored encrypted", async () => {
    const a = await admin();
    const view = await a.get("/api/admin/sso");
    expect(view.data).toMatchObject({ enabled: true, issuer: idp.issuer, clientId: CLIENT_ID, hasSecret: true, redirectUri: `${app.base}/api/auth/oidc/callback` });
    expect(JSON.stringify(view.data)).not.toContain(CLIENT_SECRET);
    const stored = app.db.prepare("SELECT value, encrypted FROM settings WHERE key = 'sso_client_secret'").get() as { value: string; encrypted: number };
    expect(stored.encrypted).toBe(1);
    expect(stored.value).not.toContain(CLIENT_SECRET);
    expect((await new Browser(app.base).get("/api/admin/sso")).status).toBe(401);
    app.db.prepare("UPDATE sessions SET reauth_at = 0").run();
    expect((await a.req("PUT", "/api/admin/sso", { enabled: false, issuer: "", clientId: "" })).status).toBe(401);
  });

  it("refuses addresses that aren't plain http(s) or point at cloud metadata, and a server that isn't the issuer", async () => {
    await setUp(app);
    const a = new Browser(app.base);
    await a.post("/api/auth/login", { username: "reviewer", password: PASSWORD });
    for (const issuer of ["ftp://id.example.com", "http://169.254.169.254", "https://user:pw@id.example.com", "javascript:alert(1)"])
      expect((await a.req("PUT", "/api/admin/sso", { enabled: true, issuer, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET })).status).toBe(400);
    // the discovery document must name the address entered as its issuer
    const r = await a.req("PUT", "/api/admin/sso", { enabled: true, issuer: "https://id.example.com", internalUrl: idp.issuer, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
    expect(r.status).toBe(400);
    expect(r.data.error).toBe("sso_unreachable");
  });

  it("a person (not admin) can't read or change it", async () => {
    const a = await admin();
    const anon = new Browser(app.base);
    await anon.post("/api/auth/signup", { username: "bruno", password: "copper lantern meadow sixteen" });
    const id = (app.db.prepare("SELECT id FROM users WHERE username = 'bruno'").get() as { id: string }).id;
    await a.req("PATCH", `/api/admin/users/${id}`, { status: "active" });
    const bruno = new Browser(app.base);
    await bruno.post("/api/auth/login", { username: "bruno", password: "copper lantern meadow sixteen" });
    expect((await bruno.get("/api/admin/sso")).status).toBe(403);
    expect((await bruno.req("PUT", "/api/admin/sso", { enabled: false, issuer: "", clientId: "" })).status).toBe(403);
  });
});

describe("signing in", () => {
  it("links the admin's account, then signs in with Pocket ID only: a fresh session, marked as Pocket ID", async () => {
    const a = await admin();
    const link = await a.signInThroughIdp("link", "/#/settings");
    expect(link.final).toBe("/?sso=linked#/settings");
    expect(app.db.prepare("SELECT COUNT(*) AS n FROM oidc_links").get()).toEqual({ n: 1 });

    const phone = new Browser(app.base);
    expect((await phone.get("/api/auth/status")).data).toMatchObject({ authenticated: false, sso: true });
    const r = await phone.signInThroughIdp("login", "/jobs");
    expect(r.final).toBe("/jobs");
    const status = (await phone.get("/api/auth/status")).data;
    expect(status).toMatchObject({ authenticated: true, user: { username: "reviewer", role: "admin", hasPassword: true, ssoLinked: true } });
    expect(sessionsOf("reviewer").some((s) => s.via_sso === 1)).toBe(true);
  });

  it("a Pocket ID person the app doesn't know gets no session; they can ask for an account, which an admin approves", async () => {
    const a = await admin();
    idp.who = { sub: "sub-marta", preferred_username: "marta", name: "Marta" };
    const m = new Browser(app.base);
    const r = await m.signInThroughIdp("login");
    expect(r.final).toBe("/?sso=unknown");
    expect(m.session).toBe("");
    expect((await m.get("/api/auth/oidc/pending")).data).toEqual({ pending: true, displayName: "Marta", username: "marta" });
    expect((await m.post("/api/auth/oidc/request")).status).toBe(202);
    const row = app.db.prepare("SELECT id, role, status, password_hash FROM users WHERE username = 'marta'").get() as { id: string; role: string; status: string; password_hash: string };
    expect(row).toMatchObject({ role: "user", status: "pending", password_hash: "" });
    // the ticket is used up
    expect((await m.post("/api/auth/oidc/request")).status).toBe(401);
    // pending: still no way in, with Pocket ID or with an empty password
    expect((await m.signInThroughIdp("login")).final).toBe("/?sso=pending");
    expect((await m.post("/api/auth/login", { username: "marta", password: "" })).status).toBe(400);
    expect((await m.post("/api/auth/login", { username: "marta", password: "anything at all here" })).status).toBe(401);
    // approved: in, as a user, without a password
    expect((await a.req("PATCH", `/api/admin/users/${row.id}`, { status: "active" })).status).toBe(200);
    expect((await m.signInThroughIdp("login")).final).toBe("/");
    expect((await m.get("/api/auth/status")).data.user).toMatchObject({ username: "marta", role: "user", hasPassword: false, ssoLinked: true });
    const people = (await a.get("/api/admin/users")).data.users as { username: string; sso: boolean }[];
    expect(people.find((p) => p.username === "marta")!.sso).toBe(true);
  });

  it("an existing account links by entering its password after the Pocket ID sign-in (never by matching names)", async () => {
    await admin();
    idp.who = { sub: "sub-rita-2", preferred_username: "reviewer", name: "Rita Reviewer" }; // same username: not enough
    const b = new Browser(app.base);
    expect((await b.signInThroughIdp("login")).final).toBe("/?sso=unknown");
    expect(b.session).toBe("");
    expect((await b.post("/api/auth/oidc/claim")).status).toBe(401); // not signed in
    expect((await b.post("/api/auth/login", { username: "reviewer", password: PASSWORD })).status).toBe(200);
    expect((await b.post("/api/auth/oidc/claim")).status).toBe(200);
    const fresh = new Browser(app.base);
    expect((await fresh.signInThroughIdp("login")).final).toBe("/");
    expect((await fresh.get("/api/auth/status")).data.user.username).toBe("reviewer");
  });

  it("only a same-app path is returned to after sign-in", async () => {
    const a = await admin();
    await a.signInThroughIdp("link");
    for (const evil of ["https://evil.example", "//evil.example/x", "/\\evil.example", "javascript:alert(1)"]) {
      const r = await new Browser(app.base).signInThroughIdp("login", evil);
      expect(r.final).toBe("/");
    }
  });
});

describe("refused", () => {
  it("a callback without this browser's state cookie, or with another state, makes no session (login CSRF)", async () => {
    const a = await admin();
    await a.signInThroughIdp("link");
    const attacker = new Browser(app.base);
    const begin = await attacker.post("/api/auth/oidc/begin", { purpose: "login" });
    const atIdp = await attacker.get(begin.data.url);
    const victim = new Browser(app.base);
    expect((await victim.get(atIdp.location)).location).toBe("/?sso=expired");
    expect(victim.session).toBe("");
    const wrongState = atIdp.location.replace(/state=[^&]+/, "state=forged");
    expect((await attacker.get(wrongState)).location).toBe("/?sso=expired");
    expect(attacker.session).toBe("");
  });

  it("a callback can't be replayed: the flow and the code work once", async () => {
    const a = await admin();
    await a.signInThroughIdp("link");
    const b = new Browser(app.base);
    const r = await b.signInThroughIdp("login");
    expect(r.final).toBe("/");
    const replay = new Browser(app.base);
    replay.jar = new Map(b.jar);
    replay.jar.delete(COOKIE);
    expect((await replay.get(r.callbackUrl!)).location).toBe("/?sso=expired");
    expect(replay.session).toBe("");
  });

  it("an ID token signed with another key, for another client, with another nonce or issuer is rejected", async () => {
    const a = await admin();
    await a.signInThroughIdp("link");
    for (const tamper of [{ wrongKey: true }, { aud: "other-client" }, { nonce: "other-nonce" }, { iss: "https://evil.example" }]) {
      idp.tamper = tamper;
      const b = new Browser(app.base);
      expect((await b.signInThroughIdp("login")).final).toBe("/?sso=failed");
      expect(b.session).toBe("");
    }
  });

  it("switched off: no sign-in starts, and a flow already started doesn't finish", async () => {
    const a = await admin();
    await a.signInThroughIdp("link");
    const b = new Browser(app.base);
    const begin = await b.post("/api/auth/oidc/begin", { purpose: "login" });
    const atIdp = await b.get(begin.data.url);
    expect((await a.req("PUT", "/api/admin/sso", { enabled: false, issuer: idp.issuer, clientId: CLIENT_ID })).status).toBe(200);
    expect((await b.get(atIdp.location)).location).toBe("/?sso=off");
    expect(b.session).toBe("");
    expect((await b.post("/api/auth/oidc/begin", { purpose: "login" })).status).toBe(404);
    expect((await b.get("/api/auth/status")).data.sso).toBe(false);
  });

  it("Pocket ID down: a clear error, and the password still works", async () => {
    await admin();
    await idp.close();
    clearSsoCache();
    const b = new Browser(app.base);
    const r = await b.post("/api/auth/oidc/begin", { purpose: "login" });
    expect(r.status).toBe(503);
    expect((await b.post("/api/auth/login", { username: "reviewer", password: PASSWORD })).status).toBe(200);
    idp.server = http.createServer(); // afterEach closes it
    await new Promise<void>((res) => idp.server.listen(0, "127.0.0.1", () => res()));
  });

  it("a Pocket ID session ends after 24 hours; a password session doesn't", async () => {
    const a = await admin();
    await a.signInThroughIdp("link");
    const b = new Browser(app.base);
    await b.signInThroughIdp("login");
    const dayAgo = Date.now() - 25 * 60 * 60 * 1000;
    app.db.prepare("UPDATE sessions SET created_at = ?").run(dayAgo);
    expect((await b.get("/api/auth/sessions")).status).toBe(401);
    expect((await a.get("/api/auth/sessions")).status).toBe(200);
  });

  it("linking needs the password confirmed; a Pocket ID account linked to someone else can't be linked again", async () => {
    const a = await admin();
    app.db.prepare("UPDATE sessions SET reauth_at = 0").run();
    expect((await a.post("/api/auth/oidc/begin", { purpose: "link" })).status).toBe(401);
    expect((await new Browser(app.base).post("/api/auth/oidc/begin", { purpose: "link" })).status).toBe(401);
    // marta asks with Pocket ID and is approved; then the admin tries to link marta's Pocket ID to theirs
    idp.who = { sub: "sub-marta", preferred_username: "marta", name: "Marta" };
    const m = new Browser(app.base);
    await m.signInThroughIdp("login");
    await m.post("/api/auth/oidc/request");
    await a.post("/api/auth/reauth", { password: PASSWORD });
    expect((await a.signInThroughIdp("link", "/settings")).final).toBe("/settings?sso=taken");
  });
});

describe("confirming it's you with Pocket ID", () => {
  it("asks Pocket ID for a fresh passkey and opens the 5-minute window; an old sign-in or another person doesn't", async () => {
    const a = await admin();
    idp.who = { sub: "sub-marta", preferred_username: "marta", name: "Marta" };
    const m = new Browser(app.base);
    await m.signInThroughIdp("login");
    await m.post("/api/auth/oidc/request");
    const id = (app.db.prepare("SELECT id FROM users WHERE username = 'marta'").get() as { id: string }).id;
    await a.req("PATCH", `/api/admin/users/${id}`, { status: "active" });
    await m.signInThroughIdp("login");
    app.db.prepare("UPDATE sessions SET reauth_at = 0 WHERE user_id = ?").run(id);
    expect((await m.post("/api/auth/recovery-codes")).status).toBe(401);

    idp.authTime = () => Math.floor(Date.now() / 1000) - 3600; // Pocket ID's own sign-in an hour ago
    expect((await m.signInThroughIdp("reauth", "/settings")).final).toBe("/settings?sso=failed");
    expect(idp.lastPrompt).toBe("login");
    idp.authTime = () => Math.floor(Date.now() / 1000);
    idp.who = { sub: "sub-rita", preferred_username: "rita", name: "Rita" }; // someone else's passkey
    expect((await m.signInThroughIdp("reauth", "/settings")).final).toBe("/settings?sso=failed");
    idp.who = { sub: "sub-marta", preferred_username: "marta", name: "Marta" };
    expect((await m.signInThroughIdp("reauth", "/settings")).final).toBe("/settings?sso=confirmed");
    expect((await m.post("/api/auth/recovery-codes")).status).toBe(200);
  });

  it("someone with only Pocket ID can't unlink it; an admin can, which ends their Pocket ID sessions", async () => {
    const a = await admin();
    idp.who = { sub: "sub-marta", preferred_username: "marta", name: "Marta" };
    const m = new Browser(app.base);
    await m.signInThroughIdp("login");
    await m.post("/api/auth/oidc/request");
    const id = (app.db.prepare("SELECT id FROM users WHERE username = 'marta'").get() as { id: string }).id;
    await a.req("PATCH", `/api/admin/users/${id}`, { status: "active" });
    await m.signInThroughIdp("login");
    expect((await m.req("DELETE", "/api/auth/oidc/link")).status).toBe(400);
    expect((await a.req("DELETE", `/api/admin/users/${id}/sso`)).status).toBe(200);
    expect((await m.get("/api/auth/status")).data.authenticated).toBe(false);
    expect((await m.signInThroughIdp("login")).final).toBe("/?sso=unknown");
  });
});
