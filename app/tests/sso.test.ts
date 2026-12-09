/**
 * Sign in with Pocket ID (server/src/security/sso.ts) against a small fake OpenID Connect server:
 * settings, sign-in, account requests, linking, confirming, and the refusals (C-09).
 */
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { sql } from "drizzle-orm";
import crypto from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../server/src/app";
import { orderedMigrations, runMigrations } from "../server/src/db/migrate";
import * as schema from "../server/src/db/schema";
import { seed } from "../server/src/db/seed";
import { peopleData } from "../server/src/people-data";
import { COOKIE } from "../server/src/security/auth";
import { setLogSink } from "../server/src/security/log";
import { cleanServerUrl, safeReturnTo } from "../server/src/security/sso";

const MIG = join(__dirname, "../server/drizzle");
const migrations = orderedMigrations(JSON.parse(readFileSync(join(MIG, "meta/_journal.json"), "utf8")),
  Object.fromEntries(readdirSync(MIG).filter((f) => f.endsWith(".sql")).map((f) => [f.replace(/\.sql$/, ""), readFileSync(join(MIG, f), "utf8")])));

const PASSWORD = "correct horse battery staple";
const CLIENT_ID = "test-client";
const CLIENT_SECRET = "test-client-secret-value";
const BASE = "http://localhost";

/** A fake identity server: discovery, authorize (no screen: it signs in `who`), token, JWKS. */
class FakeIdp {
  server!: http.Server;
  issuer = "";
  key = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  otherKey = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  who = { sub: "sub-owner", preferred_username: "owner", name: "The Owner" };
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
  private json(res: http.ServerResponse, status: number, body: unknown) { res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body)); }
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
      this.codes.delete(form.get("code") ?? "");
      const challenge = crypto.createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url");
      if (!entry || entry.challenge !== challenge || entry.redirectUri !== form.get("redirect_uri")) return this.json(res, 400, { error: "invalid_grant" });
      return this.json(res, 200, { access_token: "at", token_type: "Bearer", expires_in: 300, id_token: this.idToken(entry.nonce) });
    }
    this.json(res, 404, { error: "not_found" });
  }
}

let app: ReturnType<typeof createApp>;
let db: ReturnType<typeof drizzle<typeof schema>>;
let idp: FakeIdp;

/** A browser that keeps every cookie and follows nothing by itself. strictSession: the SameSite=Strict
 *  session cookie isn't sent on the callback (the redirect back from the identity server is cross-site). */
class Browser {
  jar = new Map<string, string>();
  strictSession = false;
  get session() { return this.jar.get(COOKIE) ?? ""; }
  async req(method: string, url: string, json?: unknown) {
    const sameApp = url.startsWith("/") || url.startsWith(BASE);
    if (!sameApp) {
      const res = await fetch(url, { redirect: "manual" });
      return { status: res.status, data: await res.text() as any, location: res.headers.get("location") ?? "" };
    }
    const path = url.startsWith(BASE) ? url.slice(BASE.length) : url;
    const headers: Record<string, string> = { "sec-fetch-site": "same-origin" };
    const callback = path.startsWith("/api/auth/oidc/callback");
    const cookie = [...this.jar].filter(([k, v]) => v && !(callback && this.strictSession && k === COOKIE)).map(([k, v]) => `${k}=${v}`).join("; ");
    if (cookie) headers.cookie = cookie;
    if (json !== undefined) headers["content-type"] = "application/json";
    const res = await app.request(path, { method, headers, body: json === undefined ? undefined : JSON.stringify(json) });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";");
      const i = pair!.indexOf("=");
      this.jar.set(pair!.slice(0, i), /max-age=0/i.test(c) ? "" : pair!.slice(i + 1));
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
    if (begin.status !== 200) return { begin, final: "", callbackUrl: "" };
    const atIdp = await this.get(begin.data.url);
    const callback = await this.get(atIdp.location);
    return { begin, callbackUrl: atIdp.location, final: callback.location };
  }
}

const fresh = () => { const d = drizzle(new Database(":memory:"), { schema }); runMigrations(d, migrations); seed(d); return d; };
beforeEach(async () => {
  db = fresh();
  const people = peopleData({ open: () => fresh(), remove: () => {} });
  app = createApp({ db, people, sso: true });
  setLogSink(() => {});
  idp = new FakeIdp();
  await idp.start();
});
afterEach(async () => { setLogSink((l) => console.log(l)); await idp.close(); });

/** The first account ("owner", admin) switches Sign in with Pocket ID on. */
async function admin(): Promise<Browser> {
  const b = new Browser();
  expect((await b.post("/api/auth/setup", { username: "owner", password: PASSWORD })).status).toBe(200);
  const r = await b.req("PUT", "/api/admin/sso", { enabled: true, issuer: idp.issuer, internalUrl: "", clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  expect(r.status).toBe(200);
  expect((await b.req("PUT", "/api/admin/signup", { open: true })).status).toBe(200);
  return b;
}
const idOf = (username: string) => db.get<{ id: number }>(sql`SELECT id FROM auth_user WHERE username = ${username}`).id;
/** Marta asks for an account with Pocket ID and the admin approves it. */
async function marta(a: Browser): Promise<Browser> {
  idp.who = { sub: "sub-marta", preferred_username: "marta", name: "Marta" };
  const m = new Browser();
  expect((await m.signInThroughIdp("login")).final).toBe("/?sso=unknown");
  expect((await m.post("/api/auth/oidc/request")).status).toBe(202);
  expect((await a.req("PATCH", `/api/admin/users/${idOf("marta")}`, { status: "active" })).status).toBe(200);
  expect((await m.signInThroughIdp("login")).final).toBe("/");
  return m;
}

describe("settings", () => {
  it("admin only, password confirmed recently, the secret is never sent back and is stored encrypted", async () => {
    const a = await admin();
    const view = await a.get("/api/admin/sso");
    expect(view.data).toMatchObject({ enabled: true, issuer: idp.issuer, clientId: CLIENT_ID, hasSecret: true, redirectUri: `${BASE}/api/auth/oidc/callback` });
    expect(JSON.stringify(view.data)).not.toContain(CLIENT_SECRET);
    const stored = db.get<{ value: string }>(sql`SELECT value FROM settings WHERE key = 'sso_client_secret'`).value;
    expect(stored.startsWith("enc:v1:")).toBe(true);
    expect(stored).not.toContain(CLIENT_SECRET);
    // never part of the finances' settings
    expect(JSON.stringify((await a.get("/api/settings")).data)).not.toContain("sso_");
    expect((await new Browser().get("/api/admin/sso")).status).toBe(401);
    db.run(sql`UPDATE auth_sessions SET reauth_at = 0`);
    expect((await a.req("PUT", "/api/admin/sso", { enabled: false, issuer: "", clientId: "" })).status).toBe(403);
  });

  it("refuses addresses that aren't plain http(s) or point at cloud metadata, and a server that isn't the issuer", async () => {
    const a = new Browser();
    await a.post("/api/auth/setup", { username: "owner", password: PASSWORD });
    for (const issuer of ["ftp://id.example.com", "http://169.254.169.254", "https://user:pw@id.example.com", "javascript:alert(1)"])
      expect((await a.req("PUT", "/api/admin/sso", { enabled: true, issuer, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET })).status).toBe(400);
    expect((await a.req("PUT", "/api/admin/sso", { enabled: true, issuer: "https://id.example.com", internalUrl: idp.issuer, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET })).status).toBe(400);
    expect((await a.req("PUT", "/api/admin/sso", { enabled: true, issuer: idp.issuer, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, extra: 1 })).status).toBe(400);
    expect(cleanServerUrl("http://metadata.google.internal")).toBeNull();
    expect(cleanServerUrl("https://id.example.com/")).toBe("https://id.example.com");
  });

  it("someone who isn't an admin can't read or change it", async () => {
    const m = await marta(await admin());
    expect((await m.get("/api/admin/sso")).status).toBe(403);
    expect((await m.req("PUT", "/api/admin/sso", { enabled: false, issuer: "", clientId: "" })).status).toBe(403);
  });

  it("is off without the setting, and not mounted at all where the app is made without it (browser preview)", async () => {
    const b = new Browser();
    await b.post("/api/auth/setup", { username: "owner", password: PASSWORD });
    expect((await b.post("/api/auth/oidc/begin", { purpose: "login" })).status).toBe(404);
    expect((await b.get("/api/auth/status")).data.sso).toBe(false);
    app = createApp({ db });
    expect((await b.get("/api/admin/sso")).status).toBe(404);
  });
});

describe("signing in", () => {
  it("links the admin's account, then signs in with Pocket ID only: a fresh session, marked as Pocket ID", async () => {
    const a = await admin();
    a.strictSession = true; // linking works without the session cookie on the way back
    expect((await a.signInThroughIdp("link", "/#/settings")).final).toBe("/?sso=linked#/settings");
    const phone = new Browser();
    expect((await phone.get("/api/auth/status")).data).toMatchObject({ signedIn: false, sso: true });
    expect((await phone.signInThroughIdp("login", "/#/accounts")).final).toBe("/#/accounts");
    expect((await phone.get("/api/auth/status")).data).toMatchObject({ signedIn: true, user: { username: "owner", role: "admin", hasPassword: true, ssoLinked: true } });
    expect(db.all<{ v: number }>(sql`SELECT via_sso AS v FROM auth_sessions`).map((r) => r.v).sort()).toEqual([0, 1]);
  });

  it("a person the app doesn't know gets no session; they ask for an account, which an admin approves", async () => {
    const a = await admin();
    idp.who = { sub: "sub-marta", preferred_username: "Marta!", name: "Marta" };
    const m = new Browser();
    expect((await m.signInThroughIdp("login")).final).toBe("/?sso=unknown");
    expect(m.session).toBe("");
    expect((await m.get("/api/auth/oidc/pending")).data).toEqual({ pending: true, displayName: "Marta", username: "marta" });
    expect((await m.post("/api/auth/oidc/request")).status).toBe(202);
    expect(db.get(sql`SELECT role, status, password_hash AS h FROM auth_user WHERE username = 'marta'`)).toEqual({ role: "user", status: "pending", h: "" });
    expect((await m.post("/api/auth/oidc/request")).status).toBe(401); // the ticket is used up
    expect((await m.signInThroughIdp("login")).final).toBe("/?sso=pending");
    expect((await m.post("/api/auth/login", { username: "marta", password: "anything at all here" })).status).toBe(401);
    expect((await a.req("PATCH", `/api/admin/users/${idOf("marta")}`, { status: "active" })).status).toBe(200);
    expect((await m.signInThroughIdp("login")).final).toBe("/");
    expect((await m.get("/api/auth/status")).data.user).toMatchObject({ username: "marta", role: "user", hasPassword: false, ssoLinked: true });
    const people = (await a.get("/api/admin/users")).data.users as { username: string; sso: boolean }[];
    expect(people.find((p) => p.username === "marta")!.sso).toBe(true);
    // marta's finances are her own database, as for anyone else
    expect(db.get<{ k: string | null }>(sql`SELECT data_key AS k FROM auth_user WHERE username = 'marta'`).k).toMatch(/^[0-9a-f]{32}$/);
  });

  it("an existing account links by entering its password after the Pocket ID sign-in (never by matching names)", async () => {
    await admin();
    idp.who = { sub: "sub-other", preferred_username: "owner", name: "Owner lookalike" }; // same username: not enough
    const b = new Browser();
    expect((await b.signInThroughIdp("login")).final).toBe("/?sso=unknown");
    expect(b.session).toBe("");
    expect((await b.post("/api/auth/oidc/claim")).status).toBe(401);
    expect((await b.post("/api/auth/login", { username: "owner", password: PASSWORD })).status).toBe(200);
    expect((await b.post("/api/auth/oidc/claim")).status).toBe(200);
    const fresh = new Browser();
    expect((await fresh.signInThroughIdp("login")).final).toBe("/");
    expect((await fresh.get("/api/auth/status")).data.user.username).toBe("owner");
  });

  it("only a same-app path is returned to after sign-in", async () => {
    const a = await admin();
    await a.signInThroughIdp("link");
    for (const evil of ["https://evil.example", "//evil.example/x", "/\\evil.example", "javascript:alert(1)", "/x\nSet-Cookie: a=b"])
      expect((await new Browser().signInThroughIdp("login", evil)).final).toBe("/");
    expect(safeReturnTo("/#/settings")).toBe("/#/settings");
  });

  it("opened at another address than the Public address: the sign-in is sent there", async () => {
    const a = await admin();
    db.run(sql`INSERT INTO settings (key, value) VALUES ('public_address', 'https://finances.example.com')`);
    expect((await a.post("/api/auth/oidc/begin", { purpose: "login" })).data).toEqual({ url: "https://finances.example.com/?sso=start" });
    expect((await a.post("/api/auth/oidc/begin", { purpose: "reauth" })).status).toBe(409);
  });
});

describe("refused", () => {
  it("a callback without this browser's state cookie, or with another state, makes no session (login CSRF)", async () => {
    const a = await admin();
    await a.signInThroughIdp("link");
    const attacker = new Browser();
    const begin = await attacker.post("/api/auth/oidc/begin", { purpose: "login" });
    const atIdp = await attacker.get(begin.data.url);
    const victim = new Browser();
    expect((await victim.get(atIdp.location)).location).toBe("/?sso=expired");
    expect(victim.session).toBe("");
    expect((await attacker.get(atIdp.location.replace(/state=[^&]+/, "state=forged"))).location).toBe("/?sso=expired");
    expect(attacker.session).toBe("");
  });

  it("a callback can't be replayed", async () => {
    const a = await admin();
    await a.signInThroughIdp("link");
    const b = new Browser();
    const r = await b.signInThroughIdp("login");
    expect(r.final).toBe("/");
    const replay = new Browser();
    replay.jar = new Map(b.jar);
    replay.jar.delete(COOKIE);
    expect((await replay.get(r.callbackUrl)).location).toBe("/?sso=expired");
    expect(replay.session).toBe("");
  });

  it("an ID token signed with another key, for another client, with another nonce or issuer is rejected", async () => {
    const a = await admin();
    await a.signInThroughIdp("link");
    for (const tamper of [{ wrongKey: true }, { aud: "other-client" }, { nonce: "other-nonce" }, { iss: "https://evil.example" }]) {
      idp.tamper = tamper;
      const b = new Browser();
      expect((await b.signInThroughIdp("login")).final).toBe("/?sso=failed");
      expect(b.session).toBe("");
    }
  });

  it("switched off: no sign-in starts, and a flow already started doesn't finish", async () => {
    const a = await admin();
    await a.signInThroughIdp("link");
    const b = new Browser();
    const begin = await b.post("/api/auth/oidc/begin", { purpose: "login" });
    const atIdp = await b.get(begin.data.url);
    expect((await a.req("PUT", "/api/admin/sso", { enabled: false, issuer: idp.issuer, clientId: CLIENT_ID })).status).toBe(200);
    expect((await b.get(atIdp.location)).location).toBe("/?sso=off");
    expect(b.session).toBe("");
    expect((await b.post("/api/auth/oidc/begin", { purpose: "login" })).status).toBe(404);
  });

  it("a Pocket ID session ends after 24 hours; a password session doesn't", async () => {
    const a = await admin();
    await a.signInThroughIdp("link");
    const b = new Browser();
    await b.signInThroughIdp("login");
    db.run(sql`UPDATE auth_sessions SET created_at = ${Date.now() - 25 * 3600_000}, last_seen_at = ${Date.now()}`);
    expect((await b.get("/api/auth/sessions")).status).toBe(401);
    expect((await a.get("/api/auth/sessions")).status).toBe(200);
  });

  it("linking needs the password confirmed; a Pocket ID account linked to someone else can't be linked again", async () => {
    const a = await admin();
    const m = await marta(a);
    db.run(sql`UPDATE auth_sessions SET reauth_at = 0 WHERE user_id = ${idOf("owner")}`);
    expect((await a.post("/api/auth/oidc/begin", { purpose: "link" })).status).toBe(403);
    expect((await new Browser().post("/api/auth/oidc/begin", { purpose: "link" })).status).toBe(401);
    await a.post("/api/auth/confirm", { password: PASSWORD });
    expect((await a.signInThroughIdp("link", "/#/settings")).final).toBe("/?sso=taken#/settings");
    expect(m.session).not.toBe("");
  });

  it("a link or confirm flow finishes only for the session that started it", async () => {
    const a = await admin();
    const begin = await a.post("/api/auth/oidc/begin", { purpose: "link" });
    const atIdp = await a.get(begin.data.url);
    await a.post("/api/auth/logout");
    a.jar.set(COOKIE, ""); // signed out in between
    expect((await a.get(atIdp.location)).location).toBe("/?sso=expired");
    expect(db.get<{ n: number }>(sql`SELECT COUNT(*) AS n FROM oidc_links`).n).toBe(0);
  });
});

describe("confirming it's you with Pocket ID", () => {
  it("asks for a fresh passkey and opens the 5-minute window; an old sign-in or another person doesn't", async () => {
    const m = await marta(await admin());
    m.strictSession = true;
    db.run(sql`UPDATE auth_sessions SET reauth_at = 0`);
    expect((await m.req("DELETE", "/api/example")).status).toBe(403);
    idp.authTime = () => Math.floor(Date.now() / 1000) - 3600;
    expect((await m.signInThroughIdp("reauth", "/#/settings")).final).toBe("/?sso=failed#/settings");
    expect(idp.lastPrompt).toBe("login");
    idp.authTime = () => Math.floor(Date.now() / 1000);
    idp.who = { sub: "sub-owner", preferred_username: "owner", name: "Owner" };
    expect((await m.signInThroughIdp("reauth", "/#/settings")).final).toBe("/?sso=failed#/settings");
    idp.who = { sub: "sub-marta", preferred_username: "marta", name: "Marta" };
    expect((await m.signInThroughIdp("reauth", "/#/settings")).final).toBe("/?sso=confirmed#/settings");
    expect((await m.req("DELETE", "/api/example")).status).not.toBe(403);
  });

  it("someone with only Pocket ID can't unlink it; an admin can, which ends their Pocket ID sessions", async () => {
    const a = await admin();
    const m = await marta(a);
    expect((await m.req("DELETE", "/api/auth/oidc/link")).status).toBe(400);
    expect((await a.req("DELETE", `/api/admin/users/${idOf("marta")}/sso`)).status).toBe(200);
    expect((await m.get("/api/auth/status")).data.signedIn).toBe(false);
    expect((await m.signInThroughIdp("login")).final).toBe("/?sso=unknown");
  });

  it("removing a person removes their link too", async () => {
    const a = await admin();
    await marta(a);
    expect((await a.req("DELETE", `/api/admin/users/${idOf("marta")}`)).status).toBe(200);
    expect(db.get<{ n: number }>(sql`SELECT COUNT(*) AS n FROM oidc_links`).n).toBe(0);
  });
});
