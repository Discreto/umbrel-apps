/**
 * Sign in with Pocket ID (or any OpenID Connect server): the app hands sign-in to the owner's identity server
 * and gets back a signed statement of who the person is. Each app still decides what the person may do:
 * accounts, roles, approval and data stay here (docs: "Shared sign-in for the Umbrel apps").
 *
 * Shared by the Express apps of the store: scripts/sync-ui-kit.mjs copies it from cvmatcher.
 *
 * Threat note (C-02):
 * - Entry points: POST /api/auth/oidc/begin, GET /api/auth/oidc/callback, GET /api/auth/oidc/pending,
 *   POST /api/auth/oidc/request (public); POST /api/auth/oidc/claim, DELETE /api/auth/oidc/link (signed in);
 *   GET/PUT /api/admin/sso, DELETE /api/admin/users/:id/sso (admin).
 * - Trust boundary: the identity server. Its ID token is only believed after openid-client checked the
 *   signature (keys from its JWKS), iss, aud, exp, nonce, state and PKCE [A08-3].
 * - Login CSRF: random state in an HttpOnly cookie bound to this browser, compared on callback; one use.
 * - Code theft/replay: PKCE verifier kept server-side; each flow is deleted when used or after 10 minutes.
 * - Account takeover: people are linked by issuer + sub only, never by username or email. A first link needs
 *   the password of the account (just entered) or an admin's approval of a new account request.
 * - Open redirect: the redirect address is the Public address (or this request's own origin); returnTo is
 *   only ever a same-app path (with its #screen).
 * - Identity server down: password sign-in keeps working; errors come back as a notice on the sign-in page.
 * - Someone removed in Pocket ID: Pocket ID sessions in the app end after 24 hours at most; turning a person
 *   off in the app ends their sessions at once (security/auth.ts).
 * - SSRF [A01-4]: only an admin (password confirmed in the last 5 minutes) sets the server's addresses; only
 *   http(s), no credentials, no cloud-metadata or link-local hosts; the discovery document is fetched without
 *   following redirects, with a timeout and a size cap. The internal address is by design on the Docker
 *   network (Umbrel's app network), so private ranges are allowed there and nowhere else.
 * - Secrets: the client secret is stored AES-256-GCM encrypted and never sent back to the browser; no token,
 *   code or claim value is logged [A09-2].
 */
import { Router, type Request, type Response } from "express";
import * as oidc from "openid-client";
import { z } from "zod";
import { tx, type DB } from "../db.js";
import { decrypt, encrypt, newId, randomToken, sha256 } from "./crypto.js";
import { HttpError, ctx } from "./http.js";
import { logError, logSecurityEvent } from "./log.js";
import { rateLimit } from "./ratelimit.js";

/** Sessions opened through the identity server go back through it after this long. */
export const SSO_SESSION_MS = 24 * 60 * 60 * 1000;
const FLOW_MS = 10 * 60 * 1000;
const REAUTH_MS = 5 * 60 * 1000;
const MAX_FLOWS = 200;
const DISCOVERY_CACHE_MS = 10 * 60 * 1000;
const DISCOVERY_MAX_BYTES = 100_000;
/** Additional authenticated data for the encrypted client secret: a label, not a secret. */
const CLIENT_AUTH_AAD = "setting:sso_client_secret";

export type SsoPurpose = "login" | "link" | "reauth";

// ---------------------------------------------------------------------------------------------- schema

const migrated = new WeakSet<object>();
/** The link table and the sessions' "opened through Pocket ID" flag. Idempotent; runs once per database. */
export function ensureSsoSchema(db: DB): void {
  if (migrated.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS oidc_links (
      issuer TEXT NOT NULL,
      sub TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      linked_at INTEGER NOT NULL,
      PRIMARY KEY (issuer, sub)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS oidc_links_user ON oidc_links (user_id, issuer);
  `);
  const cols = db.prepare("PRAGMA table_info(sessions)").all() as { name: string }[];
  if (!cols.some((c) => c.name === "via_sso")) db.exec("ALTER TABLE sessions ADD COLUMN via_sso INTEGER NOT NULL DEFAULT 0");
  migrated.add(db);
}

// ---------------------------------------------------------------------------------------------- settings

export interface SsoConfig { enabled: boolean; issuer: string; internalUrl: string; clientId: string; clientSecret: string }

const KEYS = ["sso_enabled", "sso_issuer", "sso_internal_url", "sso_client_id", "sso_client_secret"] as const;
const raw = (db: DB, key: string) => (db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined)?.value ?? "";
const put = (db: DB, key: string, value: string, encrypted = false) =>
  db.prepare("INSERT INTO settings (key, value, encrypted) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, encrypted = excluded.encrypted").run(key, value, encrypted ? 1 : 0);

export function readSsoConfig(db: DB, key: Buffer | undefined): SsoConfig {
  let clientSecret = "";
  const blob = raw(db, "sso_client_secret");
  if (blob && key) {
    try { clientSecret = decrypt(key, blob, CLIENT_AUTH_AAD); } catch (err) { logError("sso_secret_unreadable", err); }
  }
  return { enabled: raw(db, "sso_enabled") === "1", issuer: raw(db, "sso_issuer"), internalUrl: raw(db, "sso_internal_url"), clientId: raw(db, "sso_client_id"), clientSecret };
}

/** Usable only when switched on and complete. */
export const ssoReady = (c: SsoConfig) => c.enabled && !!c.issuer && !!c.clientId && !!c.clientSecret;

const BLOCKED_HOSTS = /^(169\.254\.|\[?fe80:|metadata\.google\.internal$|metadata$|100\.100\.100\.200$|\[?fd00:ec2::254)/i;

/** "scheme://host[:port]" from what the admin typed, "" to clear, null when it isn't a plain http(s) address. */
export function cleanServerUrl(input: string): string | null {
  const s = input.trim().replace(/\/+$/, "");
  if (!s) return "";
  if (s.length > 300) return null;
  let u: URL;
  try { u = new URL(s); } catch { return null; }
  if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password || u.search || u.hash) return null;
  if (BLOCKED_HOSTS.test(u.hostname)) return null;
  // Pocket ID's issuer has no path; other servers (Keycloak realms) do, so a path is kept as typed
  return u.origin + (u.pathname === "/" ? "" : u.pathname);
}

// ---------------------------------------------------------------------------------------------- discovery

const discoveryCache = new Map<string, { at: number; config: oidc.Configuration }>();

/** Reads the server's discovery document (from the internal address when set) and checks it is the issuer's. */
export async function serverConfig(cfg: SsoConfig): Promise<oidc.Configuration> {
  const cacheKey = sha256(JSON.stringify([cfg.issuer, cfg.internalUrl, cfg.clientId, cfg.clientSecret]));
  const hit = discoveryCache.get(cacheKey);
  if (hit && Date.now() - hit.at < DISCOVERY_CACHE_MS) return hit.config;
  const base = cfg.internalUrl || cfg.issuer;
  const res = await fetch(`${base}/.well-known/openid-configuration`, { redirect: "error", signal: AbortSignal.timeout(8000), headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`discovery answered ${res.status}`);
  const text = await res.text();
  if (text.length > DISCOVERY_MAX_BYTES) throw new Error("discovery document too large");
  const meta = JSON.parse(text) as oidc.ServerMetadata & Record<string, unknown>;
  if (meta.issuer !== cfg.issuer) throw new Error("the server's issuer is not the address entered");
  const allowed = new Set([new URL(cfg.issuer).origin, new URL(base).origin]);
  for (const k of ["authorization_endpoint", "token_endpoint", "jwks_uri"] as const) {
    const v = meta[k];
    if (typeof v !== "string") throw new Error(`discovery has no ${k}`);
    if (!allowed.has(new URL(v).origin)) throw new Error(`${k} is on another server`);
  }
  if (new URL(meta.authorization_endpoint!).origin !== new URL(cfg.issuer).origin) throw new Error("authorization_endpoint is not on the issuer");
  const config = new oidc.Configuration(meta, cfg.clientId, cfg.clientSecret);
  config.timeout = 10;
  // The token endpoint is reached over Umbrel's Docker network, often plain http, so the ID token's signature
  // is always checked against the server's keys (openid-client skips it by default for TLS token responses).
  oidc.enableNonRepudiationChecks(config);
  if ([cfg.issuer, base, meta.token_endpoint, meta.jwks_uri].some((u) => String(u).startsWith("http:"))) oidc.allowInsecureRequests(config);
  if (discoveryCache.size > 20) discoveryCache.clear();
  discoveryCache.set(cacheKey, { at: Date.now(), config });
  return config;
}

// ---------------------------------------------------------------------------------------------- helpers

function readCookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}
function setCookie(req: Request, res: Response, name: string, value: string, maxAgeMs: number, cookiePath: string): void {
  // Lax: the cookie must come back on the top-level redirect from the identity server
  const attrs = [`${name}=${value}`, `Path=${cookiePath}`, "HttpOnly", "SameSite=Lax", `Max-Age=${Math.floor(maxAgeMs / 1000)}`];
  if (req.secure) attrs.push("Secure");
  res.append("Set-Cookie", attrs.join("; "));
}

/** A same-app path only: "/x?y". Anything else (another host, "//", "\") becomes "/". */
export function safeReturnTo(v: unknown): string {
  if (typeof v !== "string" || v.length > 300 || !v.startsWith("/") || v.startsWith("//") || v.includes("\\") || /[\u0000-\u001f]/.test(v)) return "/";
  try { const u = new URL(v, "http://x"); return u.host === "x" ? u.pathname + u.search + u.hash : "/"; } catch { return "/"; }
}
/** "/x?a#/view" + notice → "/x?a&sso=notice#/view" (the apps keep their screen in the #). */
const withNotice = (path: string, notice: string) => {
  const i = path.indexOf("#");
  const [base, hash] = i < 0 ? [path, ""] : [path.slice(0, i), path.slice(i)];
  return base + (base.includes("?") ? "&" : "?") + "sso=" + notice + hash;
};

function publicAddress(db: DB): string {
  const v = raw(db, "public_address");
  return /^https:\/\/[a-z0-9.-]+$/i.test(v) ? v : "";
}
/** Where the identity server sends the browser back: the Public address, or the address in use. */
function ownOrigin(req: Request, db: DB): string {
  return publicAddress(db) || `${req.protocol}://${req.get("host") ?? "localhost"}`;
}

interface Flow { state: string; verifier: string; nonce: string; purpose: SsoPurpose; returnTo: string; redirectUri: string; issuer: string; userId?: string; sessionHash?: string; startedAt: number }
interface Identity { issuer: string; sub: string; username: string; displayName: string; expires: number }

export interface SsoOptions {
  /** The session cookie's name (security/auth.ts), so the flow cookies are named after it. */
  cookie: string;
  settingsKey?: Buffer;
  createSession: (db: DB, req: Request, res: Response, userId: string, viaSso: boolean) => void;
  signupOpen: (db: DB) => boolean;
  limits: { maxUsers: number; maxPending: number };
}

const usernameFrom = (claims: Record<string, unknown>): string => {
  const pick = [claims.preferred_username, typeof claims.email === "string" ? claims.email.split("@")[0] : undefined, claims.name].find((v) => typeof v === "string" && v.trim()) as string | undefined;
  const clean = (pick ?? "").normalize("NFKD").replace(/[^A-Za-z0-9._@-]+/g, "").slice(0, 40);
  return clean.length >= 3 ? clean : "person";
};
const displayFrom = (claims: Record<string, unknown>, fallback: string) =>
  (typeof claims.name === "string" && claims.name.trim() ? claims.name : typeof claims.display_name === "string" ? claims.display_name : fallback).replace(/[\u0000-\u001f]/g, "").trim().slice(0, 100) || fallback;

// ---------------------------------------------------------------------------------------------- routes

/** Mounted inside the auth router at /api/auth/oidc. */
export function ssoAuthRouter(getDb: () => DB, opts: SsoOptions): Router {
  const r = Router();
  const flows = new Map<string, Flow>(); // sha256(state) -> flow
  const identities = new Map<string, Identity>(); // sha256(ticket) -> verified identity without an account here
  const FLOW_COOKIE = `${opts.cookie}_oidc`;
  const ID_COOKIE = `${opts.cookie}_ssoid`;
  const prune = () => {
    const t = Date.now();
    for (const [k, f] of flows) if (t - f.startedAt > FLOW_MS) flows.delete(k);
    for (const [k, i] of identities) if (i.expires < t) identities.delete(k);
    while (flows.size >= MAX_FLOWS) flows.delete(flows.keys().next().value!);
    while (identities.size >= MAX_FLOWS) identities.delete(identities.keys().next().value!);
  };
  const config = (db: DB) => readSsoConfig(db, opts.settingsKey);
  const identityFor = (req: Request) => {
    const ticket = readCookie(req, ID_COOKIE);
    if (!ticket || ticket.length > 100) return undefined;
    const id = identities.get(sha256(ticket));
    return id && id.expires > Date.now() ? { key: sha256(ticket), id } : undefined;
  };

  /** Starts a sign-in at the identity server; answers the address to open. */
  r.post("/begin", rateLimit("sso-begin", 30, 60_000), async (req, res) => {
    const db = getDb();
    ensureSsoSchema(db);
    const body = z.object({ purpose: z.enum(["login", "link", "reauth"]), returnTo: z.string().max(300).optional() }).strict().safeParse(req.body);
    if (!body.success) throw new HttpError(400, "bad_request", "The request was not valid.");
    const cfg = config(db);
    if (!ssoReady(cfg)) throw new HttpError(404, "sso_off", "Sign-in with Pocket ID isn't set up in this app.");
    const { purpose } = body.data;
    const returnTo = safeReturnTo(body.data.returnTo);
    const userId = res.locals.userId as string | undefined;
    if (purpose !== "login" && !userId) throw new HttpError(401, "unauthenticated", "Please sign in.");
    if (purpose === "link") {
      const at = res.locals.reauthAt as number | undefined;
      if (!at || Date.now() - at > REAUTH_MS) throw new HttpError(401, "reauth", "Please confirm your password to continue.");
    }
    // The flow cookie lives on the address the identity server sends the browser back to.
    const origin = ownOrigin(req, db);
    const here = `${req.protocol}://${req.get("host") ?? ""}`;
    if (origin !== here) {
      if (purpose === "login") return res.json({ url: `${origin}/?sso=start` });
      throw new HttpError(409, "wrong_address", `Open the app at ${origin} to use Pocket ID.`);
    }
    let server: oidc.Configuration;
    try { server = await serverConfig(cfg); }
    catch (err) {
      logError("sso_unreachable", err);
      throw new HttpError(503, "sso_unreachable", "Pocket ID can't be reached right now. Sign in with your password, or try again later.");
    }
    prune();
    const state = oidc.randomState(), nonce = oidc.randomNonce(), verifier = oidc.randomPKCECodeVerifier();
    const redirectUri = `${origin}/api/auth/oidc/callback`;
    flows.set(sha256(state), { state, verifier, nonce, purpose, returnTo, redirectUri, issuer: cfg.issuer, userId, sessionHash: res.locals.sessionHash, startedAt: Date.now() });
    const params: Record<string, string> = {
      redirect_uri: redirectUri,
      scope: "openid profile email",
      state,
      nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: "S256",
    };
    // confirming who you are needs a fresh passkey, not Pocket ID's own open session
    if (purpose === "reauth") params.prompt = "login";
    setCookie(req, res, FLOW_COOKIE, state, FLOW_MS, "/api/auth/oidc");
    res.json({ url: oidc.buildAuthorizationUrl(server, params).href });
  });

  r.get("/callback", rateLimit("sso-callback", 30, 60_000), async (req, res) => {
    const db = getDb();
    ensureSsoSchema(db);
    res.setHeader("Cache-Control", "no-store");
    const go = (path: string) => res.redirect(302, path);
    const cookieState = readCookie(req, FLOW_COOKIE);
    setCookie(req, res, FLOW_COOKIE, "", 0, "/api/auth/oidc");
    const flow = cookieState && cookieState.length <= 100 ? flows.get(sha256(cookieState)) : undefined;
    if (flow) flows.delete(sha256(cookieState!));
    if (!flow || Date.now() - flow.startedAt > FLOW_MS || req.query.state !== flow.state) {
      logSecurityEvent(db, "sso_failed", ctx(req, res), { reason: flow ? "state_mismatch" : "no_flow" });
      return go("/?sso=expired");
    }
    if (typeof req.query.error === "string") {
      logSecurityEvent(db, "sso_failed", ctx(req, res), { reason: "refused_by_server" });
      return go(withNotice(flow.returnTo, "cancelled"));
    }
    const cfg = config(db);
    if (!ssoReady(cfg) || cfg.issuer !== flow.issuer) return go("/?sso=off");
    let claims: Record<string, unknown>;
    try {
      const server = await serverConfig(cfg);
      const current = new URL(flow.redirectUri);
      current.search = new URL(req.originalUrl, "http://x").search;
      const tokens = await oidc.authorizationCodeGrant(server, current, { pkceCodeVerifier: flow.verifier, expectedState: flow.state, expectedNonce: flow.nonce, idTokenExpected: true });
      claims = (tokens.claims() ?? {}) as Record<string, unknown>;
    } catch (err) {
      logError("sso_callback_failed", err);
      logSecurityEvent(db, "sso_failed", ctx(req, res), { reason: "token_rejected" });
      return go(withNotice(flow.returnTo, "failed"));
    }
    const sub = typeof claims.sub === "string" ? claims.sub : "";
    if (!sub || sub.length > 255) return go(withNotice(flow.returnTo, "failed"));
    const link = db.prepare("SELECT user_id FROM oidc_links WHERE issuer = ? AND sub = ?").get(cfg.issuer, sub) as { user_id: string } | undefined;

    if (flow.purpose === "login") {
      if (!link) {
        // A Pocket ID person this app doesn't know: they link it to their account (password) or ask for one.
        prune();
        const ticket = randomToken(32);
        const username = usernameFrom(claims);
        identities.set(sha256(ticket), { issuer: cfg.issuer, sub, username, displayName: displayFrom(claims, username), expires: Date.now() + FLOW_MS });
        setCookie(req, res, ID_COOKIE, ticket, FLOW_MS, "/api/auth/oidc");
        logSecurityEvent(db, "sso_failed", ctx(req, res), { reason: "not_linked" });
        return go("/?sso=unknown");
      }
      const user = db.prepare("SELECT status FROM users WHERE id = ?").get(link.user_id) as { status: string } | undefined;
      if (!user || user.status !== "active") {
        logSecurityEvent(db, "sso_failed", { ...ctx(req, res), userId: link.user_id }, { reason: user?.status ?? "no_user" });
        return go(`/?sso=${user?.status === "pending" ? "pending" : "disabled"}`);
      }
      // Rotate: a fresh session at every sign-in [A07-3].
      const old = res.locals.sessionHash as string | undefined;
      if (old) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(old);
      opts.createSession(db, req, res, link.user_id, true);
      logSecurityEvent(db, "sso_login_ok", { ...ctx(req, res), userId: link.user_id });
      return go(flow.returnTo);
    }

    // link and reauth: the same browser session that started the flow must still be signed in
    if (!res.locals.userId || res.locals.userId !== flow.userId || res.locals.sessionHash !== flow.sessionHash) {
      logSecurityEvent(db, "sso_failed", ctx(req, res), { reason: "session_changed" });
      return go("/?sso=expired");
    }
    const userId = flow.userId as string;
    const sessionHash = flow.sessionHash as string;
    if (flow.purpose === "link") {
      if (link && link.user_id !== userId) {
        logSecurityEvent(db, "sso_failed", { ...ctx(req, res), userId }, { reason: "linked_elsewhere" });
        return go(withNotice(flow.returnTo, "taken"));
      }
      tx(db, () => {
        db.prepare("DELETE FROM oidc_links WHERE user_id = ? AND issuer = ?").run(userId, cfg.issuer);
        db.prepare("INSERT INTO oidc_links (issuer, sub, user_id, linked_at) VALUES (?, ?, ?, ?)").run(cfg.issuer, sub, userId, Date.now());
      });
      logSecurityEvent(db, "sso_linked", { ...ctx(req, res), userId });
      return go(withNotice(flow.returnTo, "linked"));
    }
    // reauth: the person linked to this account, who used their passkey after the flow started
    const authTime = typeof claims.auth_time === "number" ? claims.auth_time * 1000 : 0;
    if (link?.user_id !== userId || authTime < flow.startedAt - 30_000) {
      logSecurityEvent(db, "reauth_failed", { ...ctx(req, res), userId }, { reason: link?.user_id !== userId ? "other_person" : "not_fresh" });
      return go(withNotice(flow.returnTo, "failed"));
    }
    db.prepare("UPDATE sessions SET reauth_at = ? WHERE token_hash = ?").run(Date.now(), sessionHash);
    logSecurityEvent(db, "reauth_ok", { ...ctx(req, res), userId }, { reason: "sso" });
    return go(withNotice(flow.returnTo, "confirmed"));
  });

  /** The Pocket ID person waiting to be linked or to ask for an account (name only, for the page). */
  r.get("/pending", (req, res) => {
    const found = identityFor(req);
    res.json(found ? { pending: true, displayName: found.id.displayName, username: found.id.username } : { pending: false });
  });

  /** Ask for an account with the Pocket ID sign-in just made. An admin approves it, like any request. */
  r.post("/request", rateLimit("signup", 5, 15 * 60_000), (req, res) => {
    const db = getDb();
    ensureSsoSchema(db);
    const found = identityFor(req);
    if (!found) throw new HttpError(401, "sso_expired", "This Pocket ID sign-in has expired. Sign in with Pocket ID again.");
    if (!opts.signupOpen(db)) throw new HttpError(403, "signup_closed", "This app isn't taking account requests. Ask an admin to make you an account.");
    const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
    if (count("SELECT COUNT(*) AS n FROM users WHERE status = 'pending'") >= opts.limits.maxPending || count("SELECT COUNT(*) AS n FROM users") >= opts.limits.maxUsers)
      throw new HttpError(429, "too_many", "There are too many account requests waiting. Try again later.");
    const { id: who } = found;
    const userId = newId();
    const created = tx(db, () => {
      if (db.prepare("SELECT 1 FROM oidc_links WHERE issuer = ? AND sub = ?").get(who.issuer, who.sub)) return false;
      let username = who.username;
      for (let i = 2; db.prepare("SELECT 1 FROM users WHERE username = ?").get(username); i++) username = `${who.username.slice(0, 36)}-${i}`;
      const now = Date.now();
      // no password: this person signs in with Pocket ID only ("" never verifies)
      db.prepare(
        "INSERT INTO users (id, username, display_name, password_hash, failed_in_row, locked, created_at, password_changed_at, role, status) VALUES (?, ?, ?, '', 0, 0, ?, ?, 'user', 'pending')",
      ).run(userId, username, who.displayName, now, now);
      db.prepare("INSERT INTO oidc_links (issuer, sub, user_id, linked_at) VALUES (?, ?, ?, ?)").run(who.issuer, who.sub, userId, now);
      return true;
    });
    identities.delete(found.key);
    setCookie(req, res, ID_COOKIE, "", 0, "/api/auth/oidc");
    logSecurityEvent(db, "signup_requested", { ...ctx(req, res), userId: created ? userId : null }, { reason: "sso", duplicate: !created });
    res.status(202).json({ ok: true });
  });

  /** Link the Pocket ID sign-in just made to the account whose password was just entered. */
  r.post("/claim", (req, res) => {
    const db = getDb();
    ensureSsoSchema(db);
    const at = res.locals.reauthAt as number | undefined;
    if (!res.locals.userId) throw new HttpError(401, "unauthenticated", "Please sign in.");
    if (!at || Date.now() - at > REAUTH_MS) throw new HttpError(401, "reauth", "Please confirm your password to continue.");
    const found = identityFor(req);
    if (!found) throw new HttpError(401, "sso_expired", "This Pocket ID sign-in has expired. Link it from Settings instead.");
    const userId = res.locals.userId as string;
    const { id: who } = found;
    const taken = db.prepare("SELECT user_id FROM oidc_links WHERE issuer = ? AND sub = ?").get(who.issuer, who.sub) as { user_id: string } | undefined;
    if (taken && taken.user_id !== userId) throw new HttpError(409, "taken", "This Pocket ID account is already linked to another account here.");
    tx(db, () => {
      db.prepare("DELETE FROM oidc_links WHERE user_id = ? AND issuer = ?").run(userId, who.issuer);
      db.prepare("INSERT INTO oidc_links (issuer, sub, user_id, linked_at) VALUES (?, ?, ?, ?)").run(who.issuer, who.sub, userId, Date.now());
    });
    identities.delete(found.key);
    setCookie(req, res, ID_COOKIE, "", 0, "/api/auth/oidc");
    logSecurityEvent(db, "sso_linked", ctx(req, res));
    res.json({ ok: true });
  });

  /** Unlink your own Pocket ID. Only with a password to fall back on, and the password confirmed. */
  r.delete("/link", (req, res) => {
    const db = getDb();
    ensureSsoSchema(db);
    const at = res.locals.reauthAt as number | undefined;
    if (!at || Date.now() - at > REAUTH_MS) throw new HttpError(401, "reauth", "Please confirm your password to continue.");
    const user = db.prepare("SELECT password_hash FROM users WHERE id = ?").get(res.locals.userId) as { password_hash: string } | undefined;
    if (!user?.password_hash) throw new HttpError(400, "no_password", "You sign in only with Pocket ID, so it can't be unlinked. Ask an admin to set a password for you first.");
    const n = db.prepare("DELETE FROM oidc_links WHERE user_id = ?").run(res.locals.userId).changes;
    db.prepare("UPDATE sessions SET via_sso = 0 WHERE user_id = ?").run(res.locals.userId);
    if (n) logSecurityEvent(db, "sso_unlinked", ctx(req, res));
    res.json({ ok: true });
  });

  return r;
}

const settingsSchema = z
  .object({ enabled: z.boolean(), issuer: z.string().max(300), internalUrl: z.string().max(300).default(""), clientId: z.string().trim().max(200), clientSecret: z.string().max(500).optional() })
  .strict();

/** Mounted inside the admin router (/api/admin, admins only). */
export function ssoAdminRouter(getDb: () => DB, opts: { settingsKey?: Buffer; requireRecentAuth: (req: Request, res: Response, next: () => void) => void }): Router {
  const r = Router();
  const view = (db: DB, req: Request) => {
    ensureSsoSchema(db);
    const c = readSsoConfig(db, opts.settingsKey);
    const linked = (db.prepare("SELECT COUNT(*) AS n FROM oidc_links").get() as { n: number }).n;
    return { enabled: c.enabled, issuer: c.issuer, internalUrl: c.internalUrl, clientId: c.clientId, hasSecret: !!c.clientSecret, redirectUri: `${ownOrigin(req, db)}/api/auth/oidc/callback`, linked };
  };

  r.get("/sso", (req, res) => { res.json(view(getDb(), req)); });

  r.put("/sso", opts.requireRecentAuth, async (req, res) => {
    const db = getDb();
    if (!opts.settingsKey) throw new HttpError(500, "no_key", "This app can't store secrets.");
    const b = settingsSchema.safeParse(req.body);
    if (!b.success) throw new HttpError(400, "bad_request", "Please check the form.");
    const issuer = cleanServerUrl(b.data.issuer), internalUrl = cleanServerUrl(b.data.internalUrl);
    if (issuer === null || internalUrl === null) throw new HttpError(400, "bad_request", "Enter addresses like https://id.example.com (http or https, no user name or password).");
    const old = readSsoConfig(db, opts.settingsKey);
    const next: SsoConfig = { enabled: b.data.enabled, issuer, internalUrl, clientId: b.data.clientId, clientSecret: b.data.clientSecret?.trim() || old.clientSecret };
    if (next.enabled) {
      if (!next.issuer || !next.clientId || !next.clientSecret) throw new HttpError(400, "bad_request", "Fill in the address, the client ID and the client secret to switch this on.");
      try { await serverConfig(next); }
      catch (err) {
        logError("sso_check_failed", err);
        throw new HttpError(400, "sso_unreachable", `Couldn't read Pocket ID's settings at ${next.internalUrl || next.issuer}: ${(err as Error).message.slice(0, 120)}.`);
      }
    }
    tx(db, () => {
      put(db, "sso_enabled", next.enabled ? "1" : "0");
      put(db, "sso_issuer", next.issuer);
      put(db, "sso_internal_url", next.internalUrl);
      put(db, "sso_client_id", next.clientId);
      put(db, "sso_client_secret", next.clientSecret ? encrypt(opts.settingsKey!, next.clientSecret, CLIENT_AUTH_AAD) : "", true);
    });
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: [...KEYS], enabled: next.enabled, secretChanged: !!b.data.clientSecret?.trim() });
    res.json(view(db, req));
  });

  /** Unlink someone's Pocket ID (for example after they lost access to it). Their sessions end. */
  r.delete("/users/:id/sso", opts.requireRecentAuth, (req, res) => {
    const db = getDb();
    ensureSsoSchema(db);
    const id = String(req.params.id);
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new HttpError(404, "not_found", "Not found.");
    const n = tx(db, () => {
      const changes = Number(db.prepare("DELETE FROM oidc_links WHERE user_id = ?").run(id).changes);
      if (changes) db.prepare("DELETE FROM sessions WHERE user_id = ? AND via_sso = 1").run(id);
      return changes;
    });
    if (!n) throw new HttpError(404, "not_found", "Not found.");
    logSecurityEvent(db, "sso_unlinked", ctx(req, res), { targetUserId: id });
    res.json({ ok: true });
  });

  return r;
}

/** For tests: forget cached discovery documents. */
export function clearSsoCache(): void { discoveryCache.clear(); }
