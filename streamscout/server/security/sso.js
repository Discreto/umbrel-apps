"use strict";
// Sign in with Pocket ID (or any OpenID Connect server): the same design as the Express apps' shared
// security/sso.ts, ported to StreamScout's plain node:http server. The app hands sign-in to the owner's identity
// server and gets back a signed statement of who the person is; accounts, roles, approval and data stay here.
//
// Threat note (C-02):
// - Entry points: POST /api/auth/oidc/begin, GET /api/auth/oidc/callback, GET /api/auth/oidc/pending,
//   POST /api/auth/oidc/request (public, rate limited in app.js); POST /api/auth/oidc/claim,
//   DELETE /api/auth/oidc/link (signed in); GET/PUT /api/admin/sso, DELETE /api/admin/users/:id/sso (admin).
// - Trust boundary: the identity server. ID tokens are believed only after openid-client checked the signature
//   (JWKS, also for token-endpoint answers: that call often runs over plain http on Umbrel's Docker network),
//   iss, aud, exp, nonce, state and PKCE S256 [A08-3].
// - Login CSRF: random state in an HttpOnly cookie bound to this browser, compared on callback; one use.
// - Account takeover: people are linked by issuer + sub only, never by username or email. A first link needs
//   the account's password entered just before, or an admin's approval of a new account request.
// - Open redirect: the redirect address is the Public address (or this request's own origin); returnTo is only
//   a same-app path.
// - Someone removed in Pocket ID: Pocket ID sessions end after 24 hours (auth.js); turning a person off here
//   ends their sessions at once.
// - SSRF [A01-4]: only an admin with a recent password sets the addresses; http(s) only, no credentials, no
//   link-local or cloud-metadata hosts; discovery is fetched without redirects, with a timeout and a size cap.
//   The internal address is on Umbrel's Docker network by design.
// - Secrets: the client secret is stored AES-256-GCM encrypted (settings cipher) and never sent to the
//   browser; no token, code or claim value is logged [A09-2].

const { HttpError } = require("./http");
const { randomToken, sha256 } = require("./crypto");
const { transaction } = require("../db");
const { stripControl } = require("../text");

const hasControl = (s) => { for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) < 32 || s.charCodeAt(i) === 127) return true; return false; };

const SSO_SESSION_MS = 24 * 3600_000;
const FLOW_MS = 10 * 60_000;
const REAUTH_MS = 5 * 60_000;
const MAX_FLOWS = 200;
const DISCOVERY_CACHE_MS = 10 * 60_000;
const DISCOVERY_MAX_BYTES = 100_000;
const KEYS = ["sso_enabled", "sso_issuer", "sso_internal_url", "sso_client_id", "sso_client_secret"];
const BLOCKED_HOSTS = /^(169\.254\.|\[?fe80:|metadata\.google\.internal$|metadata$|100\.100\.100\.200$|\[?fd00:ec2::254)/i;
const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;

let oidcModule = null;
/** openid-client is ESM-only; loaded once, on first use. */
const oidc = async () => (oidcModule ||= await import("openid-client"));

/** "scheme://host[:port][/path]" from what the admin typed, "" to clear, null when it isn't plain http(s). */
function cleanServerUrl(input) {
  const s = String(input ?? "").trim().replace(/\/+$/, "");
  if (!s) return "";
  if (s.length > 300) return null;
  let u;
  try { u = new URL(s); } catch { return null; }
  if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password || u.search || u.hash) return null;
  if (BLOCKED_HOSTS.test(u.hostname)) return null;
  return u.origin + (u.pathname === "/" ? "" : u.pathname);
}

/** A same-app path only (with its #screen). Anything else becomes "/". */
function safeReturnTo(v) {
  if (typeof v !== "string" || v.length > 300 || !v.startsWith("/") || v.startsWith("//") || v.includes("\\") || hasControl(v)) return "/";
  try { const u = new URL(v, "http://x"); return u.host === "x" ? u.pathname + u.search + u.hash : "/"; } catch { return "/"; }
}
/** "/x?a#/view" + notice → "/x?a&sso=notice#/view". */
function withNotice(p, notice) {
  const i = p.indexOf("#");
  const [base, hash] = i < 0 ? [p, ""] : [p.slice(0, i), p.slice(i)];
  return base + (base.includes("?") ? "&" : "?") + "sso=" + notice + hash;
}

function cookie(name, value, maxAgeMs, https) {
  // Lax: the cookie must come back on the top-level redirect from the identity server
  return `${name}=${value}; HttpOnly; SameSite=Lax; Path=/api/auth/oidc; Max-Age=${Math.floor(maxAgeMs / 1000)}${https ? "; Secure" : ""}`;
}
function readCookie(req, name) {
  for (const part of String(req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

const usernameFrom = (claims) => {
  const email = typeof claims.email === "string" ? claims.email.split("@")[0] : undefined;
  const pick = [claims.preferred_username, email, claims.name].find((v) => typeof v === "string" && v.trim()) || "";
  const clean = pick.normalize("NFKD").toLowerCase().replace(/[^a-z0-9._-]+/g, "").slice(0, 28);
  return clean.length >= 3 ? clean : "person";
};

const discoveryCache = new Map();
/** Reads the server's discovery document (from the internal address when set) and checks it is the issuer's. */
async function serverConfig(cfg) {
  const client = await oidc();
  const cacheKey = sha256(JSON.stringify([cfg.issuer, cfg.internalUrl, cfg.clientId, cfg.clientSecret]));
  const hit = discoveryCache.get(cacheKey);
  if (hit && Date.now() - hit.at < DISCOVERY_CACHE_MS) return hit.config;
  const base = cfg.internalUrl || cfg.issuer;
  const res = await fetch(`${base}/.well-known/openid-configuration`, { redirect: "error", signal: AbortSignal.timeout(8000), headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`discovery answered ${res.status}`);
  const text = await res.text();
  if (text.length > DISCOVERY_MAX_BYTES) throw new Error("discovery document too large");
  const meta = JSON.parse(text);
  if (meta.issuer !== cfg.issuer) throw new Error("the server's issuer is not the address entered");
  const allowed = new Set([new URL(cfg.issuer).origin, new URL(base).origin]);
  for (const k of ["authorization_endpoint", "token_endpoint", "jwks_uri"]) {
    if (typeof meta[k] !== "string") throw new Error(`discovery has no ${k}`);
    if (!allowed.has(new URL(meta[k]).origin)) throw new Error(`${k} is on another server`);
  }
  if (new URL(meta.authorization_endpoint).origin !== new URL(cfg.issuer).origin) throw new Error("authorization_endpoint is not on the issuer");
  const config = new client.Configuration(meta, cfg.clientId, cfg.clientSecret);
  config.timeout = 10;
  client.enableNonRepudiationChecks(config);
  if ([cfg.issuer, base, meta.token_endpoint, meta.jwks_uri].some((u) => String(u).startsWith("http:"))) client.allowInsecureRequests(config);
  if (discoveryCache.size > 20) discoveryCache.clear();
  discoveryCache.set(cacheKey, { at: Date.now(), config });
  return config;
}

function makeSso({ db, cipher, logger, auth, limits }) {
  const flows = new Map(); // sha256(state) -> flow
  const identities = new Map(); // sha256(ticket) -> verified identity without an account here
  const FLOW_COOKIE = `${auth.COOKIE}_oidc`;
  const ID_COOKIE = `${auth.COOKIE}_ssoid`;
  const q = {
    get: db.prepare("SELECT value FROM settings WHERE key = ?"),
    put: db.prepare("INSERT INTO settings (key, value, encrypted) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, encrypted = excluded.encrypted"),
    link: db.prepare("SELECT user_id FROM oidc_links WHERE issuer = ? AND sub = ?"),
    unlinkUserIssuer: db.prepare("DELETE FROM oidc_links WHERE user_id = ? AND issuer = ?"),
    unlinkUser: db.prepare("DELETE FROM oidc_links WHERE user_id = ?"),
    insertLink: db.prepare("INSERT INTO oidc_links (issuer, sub, user_id, linked_at) VALUES (?, ?, ?, ?)"),
    linkedCount: db.prepare("SELECT COUNT(*) AS n FROM oidc_links"),
    user: db.prepare("SELECT id, status, password_hash FROM users WHERE id = ?"),
    userByName: db.prepare("SELECT 1 FROM users WHERE username = ?"),
    count: db.prepare("SELECT COUNT(*) AS n FROM users"),
    pending: db.prepare("SELECT COUNT(*) AS n FROM users WHERE status = 'pending'"),
    insertUser: db.prepare("INSERT INTO users (username, password_hash, created_at, password_changed_at, role, status) VALUES (?, '', ?, ?, 'user', 'pending')"),
    deleteSession: db.prepare("DELETE FROM sessions WHERE id = ?"),
    setReauth: db.prepare("UPDATE sessions SET reauth_at = ? WHERE id = ?"),
    ssoOff: db.prepare("UPDATE sessions SET via_sso = 0 WHERE user_id = ?"),
    endSsoSessions: db.prepare("DELETE FROM sessions WHERE user_id = ? AND via_sso = 1"),
  };
  const raw = (k) => q.get.get(k)?.value ?? "";
  const ctx = (req, userId = null, detail = {}) => ({ ip: req.ip, requestId: req.id, userId, detail });

  function readConfig() {
    let clientSecret = "";
    const blob = raw("sso_client_secret");
    if (blob) { try { clientSecret = cipher.decrypt(blob); } catch (e) { logger.error("sso secret unreadable", { error: e.message }); } }
    return { enabled: raw("sso_enabled") === "1", issuer: raw("sso_issuer"), internalUrl: raw("sso_internal_url"), clientId: raw("sso_client_id"), clientSecret };
  }
  const ready = (c) => c.enabled && !!c.issuer && !!c.clientId && !!c.clientSecret;

  const publicAddress = () => { const v = raw("public_address"); return /^https:\/\/[a-z0-9.-]+$/i.test(v) ? v : ""; };
  const here = (req) => `${req.isHttps ? "https" : "http"}://${String(req.headers.host || "localhost")}`;
  const ownOrigin = (req) => publicAddress() || here(req);

  function prune() {
    const t = Date.now();
    for (const [k, f] of flows) if (t - f.startedAt > FLOW_MS) flows.delete(k);
    for (const [k, i] of identities) if (i.expires < t) identities.delete(k);
    while (flows.size >= MAX_FLOWS) flows.delete(flows.keys().next().value);
    while (identities.size >= MAX_FLOWS) identities.delete(identities.keys().next().value);
  }
  function identityFor(req) {
    const ticket = readCookie(req, ID_COOKIE);
    if (!ticket || ticket.length > 100) return null;
    const id = identities.get(sha256(ticket));
    return id && id.expires > Date.now() ? { key: sha256(ticket), id } : null;
  }
  const recent = (session) => session && Date.now() - session.reauthAt <= REAUTH_MS;

  return {
    SSO_SESSION_MS,
    enabled: () => ready(readConfig()),

    /** Starts a sign-in at the identity server: { url, cookie }. */
    async begin(req, session, body) {
      const purpose = body && ["login", "link", "reauth"].includes(body.purpose) ? body.purpose : null;
      if (!purpose || Object.keys(body).some((k) => k !== "purpose" && k !== "returnTo")) throw new HttpError(400, "The request was not valid.");
      const cfg = readConfig();
      if (!ready(cfg)) throw new HttpError(404, "Sign-in with Pocket ID isn't set up in this app.", "sso_off");
      const returnTo = safeReturnTo(body.returnTo);
      if (purpose !== "login" && !session) throw new HttpError(401, "Sign in first.", "auth");
      if (purpose === "link" && !recent(session)) throw new HttpError(401, "Confirm your password to continue.", "reauth");
      const origin = ownOrigin(req);
      if (origin !== here(req)) {
        if (purpose === "login") return { url: `${origin}/?sso=start` };
        throw new HttpError(409, `Open the app at ${origin} to use Pocket ID.`, "wrong_address");
      }
      let server;
      try { server = await serverConfig(cfg); }
      catch (e) {
        logger.error("sso unreachable", { error: e.message });
        const err = new HttpError(503, "Pocket ID can't be reached right now. Sign in with your password, or try again later.", "sso_unreachable");
        err.userMessage = true;
        throw err;
      }
      const client = await oidc();
      prune();
      const state = client.randomState(), nonce = client.randomNonce(), verifier = client.randomPKCECodeVerifier();
      const redirectUri = `${origin}/api/auth/oidc/callback`;
      flows.set(sha256(state), { state, verifier, nonce, purpose, returnTo, redirectUri, issuer: cfg.issuer, userId: session?.userId, sessionId: session?.id, startedAt: Date.now() });
      const params = { redirect_uri: redirectUri, scope: "openid profile email", state, nonce, code_challenge: await client.calculatePKCECodeChallenge(verifier), code_challenge_method: "S256" };
      // confirming who you are needs a fresh passkey, not Pocket ID's own open session
      if (purpose === "reauth") params.prompt = "login";
      return { url: client.buildAuthorizationUrl(server, params).href, cookie: cookie(FLOW_COOKIE, state, FLOW_MS, req.isHttps) };
    },

    /** Back from the identity server: { location, cookies }. Never throws for the person; errors become ?sso=… */
    async callback(req, session) {
      const cookies = [cookie(FLOW_COOKIE, "", 0, req.isHttps)];
      const out = (location) => ({ location, cookies });
      const cookieState = readCookie(req, FLOW_COOKIE);
      const flow = cookieState && cookieState.length <= 100 ? flows.get(sha256(cookieState)) : undefined;
      if (flow) flows.delete(sha256(cookieState));
      if (!flow || Date.now() - flow.startedAt > FLOW_MS || req.query.get("state") !== flow.state) {
        logger.security("sso_failed", ctx(req, null, { reason: flow ? "state_mismatch" : "no_flow" }));
        return out("/?sso=expired");
      }
      if (req.query.get("error")) { logger.security("sso_failed", ctx(req, null, { reason: "refused_by_server" })); return out(withNotice(flow.returnTo, "cancelled")); }
      const cfg = readConfig();
      if (!ready(cfg) || cfg.issuer !== flow.issuer) return out("/?sso=off");
      let claims;
      try {
        const client = await oidc();
        const server = await serverConfig(cfg);
        const current = new URL(flow.redirectUri);
        current.search = new URL(req.url, "http://x").search;
        const tokens = await client.authorizationCodeGrant(server, current, { pkceCodeVerifier: flow.verifier, expectedState: flow.state, expectedNonce: flow.nonce, idTokenExpected: true });
        claims = tokens.claims() || {};
      } catch (e) {
        logger.error("sso callback failed", { error: e.message });
        logger.security("sso_failed", ctx(req, null, { reason: "token_rejected" }));
        return out(withNotice(flow.returnTo, "failed"));
      }
      const sub = typeof claims.sub === "string" ? claims.sub : "";
      if (!sub || sub.length > 255) return out(withNotice(flow.returnTo, "failed"));
      const link = q.link.get(cfg.issuer, sub);

      if (flow.purpose === "login") {
        if (!link) {
          prune();
          const ticket = randomToken(32);
          const username = usernameFrom(claims);
          const named = typeof claims.name === "string" && claims.name.trim() ? claims.name : username;
          const displayName = stripControl(named).trim().slice(0, 100) || username;
          identities.set(sha256(ticket), { issuer: cfg.issuer, sub, username, displayName, expires: Date.now() + FLOW_MS });
          cookies.push(cookie(ID_COOKIE, ticket, FLOW_MS, req.isHttps));
          logger.security("sso_failed", ctx(req, null, { reason: "not_linked" }));
          return out("/?sso=unknown");
        }
        const user = q.user.get(link.user_id);
        if (!user || user.status !== "active") {
          logger.security("sso_failed", ctx(req, link.user_id, { reason: user ? user.status : "no_user" }));
          return out(`/?sso=${user && user.status === "pending" ? "pending" : "disabled"}`);
        }
        if (session) q.deleteSession.run(session.id); // rotation: a fresh session at every sign-in [A07-3]
        cookies.push(auth.issueSession(link.user_id, req, true));
        logger.security("sso_login_ok", ctx(req, link.user_id));
        return out(flow.returnTo);
      }

      // link and reauth: the same browser session that started the flow must still be signed in
      if (!session || session.userId !== flow.userId || session.id !== flow.sessionId) {
        logger.security("sso_failed", ctx(req, null, { reason: "session_changed" }));
        return out("/?sso=expired");
      }
      const userId = flow.userId;
      if (flow.purpose === "link") {
        if (link && link.user_id !== userId) {
          logger.security("sso_failed", ctx(req, userId, { reason: "linked_elsewhere" }));
          return out(withNotice(flow.returnTo, "taken"));
        }
        transaction(db, () => { q.unlinkUserIssuer.run(userId, cfg.issuer); q.insertLink.run(cfg.issuer, sub, userId, Date.now()); });
        logger.security("sso_linked", ctx(req, userId));
        return out(withNotice(flow.returnTo, "linked"));
      }
      const authTime = typeof claims.auth_time === "number" ? claims.auth_time * 1000 : 0;
      if (!link || link.user_id !== userId || authTime < flow.startedAt - 30_000) {
        logger.security("reauth_failed", ctx(req, userId, { reason: !link || link.user_id !== userId ? "other_person" : "not_fresh" }));
        return out(withNotice(flow.returnTo, "failed"));
      }
      q.setReauth.run(Date.now(), flow.sessionId);
      logger.security("reauth_ok", ctx(req, userId, { reason: "sso" }));
      return out(withNotice(flow.returnTo, "confirmed"));
    },

    pending(req) {
      const found = identityFor(req);
      return found ? { pending: true, displayName: found.id.displayName, username: found.id.username } : { pending: false };
    },

    /** Ask for an account with the Pocket ID sign-in just made; an admin approves it like any request. */
    request(req) {
      const found = identityFor(req);
      if (!found) throw new HttpError(401, "This Pocket ID sign-in has expired. Sign in with Pocket ID again.", "sso_expired");
      if (!auth.signupOpen()) throw new HttpError(403, "This app isn't taking account requests. Ask an admin to make you an account.", "signup_closed");
      if (q.pending.get().n >= limits.maxPending || q.count.get().n >= limits.maxUsers) throw new HttpError(429, "There are too many account requests waiting. Try again later.");
      const who = found.id;
      const id = transaction(db, () => {
        if (q.link.get(who.issuer, who.sub)) return null;
        let username = who.username;
        for (let i = 2; q.userByName.get(username); i++) username = `${who.username.slice(0, 28)}-${i}`;
        if (!USERNAME_RE.test(username)) username = `person-${Date.now() % 100000}`;
        const now = Date.now();
        // no password: this person signs in with Pocket ID only ("" never verifies)
        const newId = Number(q.insertUser.run(username, now, now).lastInsertRowid);
        q.insertLink.run(who.issuer, who.sub, newId, now);
        return newId;
      });
      identities.delete(found.key);
      logger.security("signup_requested", ctx(req, id, { reason: "sso", duplicate: id === null }));
      return { body: { ok: true }, cookie: cookie(ID_COOKIE, "", 0, req.isHttps) };
    },

    /** Link the Pocket ID sign-in just made to the account whose password was just entered. */
    claim(req, session) {
      if (!recent(session)) throw new HttpError(401, "Confirm your password to continue.", "reauth");
      const found = identityFor(req);
      if (!found) throw new HttpError(401, "This Pocket ID sign-in has expired. Link it from Settings instead.", "sso_expired");
      const who = found.id;
      const taken = q.link.get(who.issuer, who.sub);
      if (taken && taken.user_id !== session.userId) throw new HttpError(409, "This Pocket ID account is already linked to another account here.");
      transaction(db, () => { q.unlinkUserIssuer.run(session.userId, who.issuer); q.insertLink.run(who.issuer, who.sub, session.userId, Date.now()); });
      identities.delete(found.key);
      logger.security("sso_linked", ctx(req, session.userId));
      return { body: { ok: true }, cookie: cookie(ID_COOKIE, "", 0, req.isHttps) };
    },

    /** Unlink your own Pocket ID: only with a password to fall back on, and the password confirmed. */
    unlinkSelf(req, session) {
      if (!recent(session)) throw new HttpError(401, "Confirm your password to continue.", "reauth");
      const user = q.user.get(session.userId);
      if (!user || !user.password_hash) throw new HttpError(400, "You sign in only with Pocket ID, so it can't be unlinked. Ask an admin to set a password for you first.");
      const n = q.unlinkUser.run(session.userId).changes;
      q.ssoOff.run(session.userId);
      if (n) logger.security("sso_unlinked", ctx(req, session.userId));
      return { ok: true };
    },

    // ---- admins (app.js checks the role with auth.requireAdmin first)
    adminView(req) {
      const c = readConfig();
      return { enabled: c.enabled, issuer: c.issuer, internalUrl: c.internalUrl, clientId: c.clientId, hasSecret: !!c.clientSecret,
        redirectUri: `${ownOrigin(req)}/api/auth/oidc/callback`, linked: q.linkedCount.get().n };
    },

    async adminSave(req, session, body) {
      const b = body || {};
      const okKeys = ["enabled", "issuer", "internalUrl", "clientId", "clientSecret"];
      if (typeof b.enabled !== "boolean" || typeof b.issuer !== "string" || typeof b.clientId !== "string" || (b.internalUrl !== undefined && typeof b.internalUrl !== "string")
        || (b.clientSecret !== undefined && typeof b.clientSecret !== "string") || Object.keys(b).some((k) => !okKeys.includes(k))
        || b.clientId.length > 200 || (b.clientSecret || "").length > 500) throw new HttpError(400, "Please check the form.");
      const issuer = cleanServerUrl(b.issuer), internalUrl = cleanServerUrl(b.internalUrl ?? "");
      if (issuer === null || internalUrl === null) throw new HttpError(400, "Enter addresses like https://id.example.com (http or https, no user name or password).");
      const old = readConfig();
      const secretChanged = !!(b.clientSecret || "").trim();
      const next = { enabled: b.enabled, issuer, internalUrl, clientId: b.clientId.trim(), clientSecret: secretChanged ? b.clientSecret.trim() : old.clientSecret };
      if (next.enabled) {
        if (!next.issuer || !next.clientId || !next.clientSecret) throw new HttpError(400, "Fill in the address, the client ID and the client secret to switch this on.");
        try { await serverConfig(next); }
        catch (e) {
          logger.error("sso check failed", { error: e.message });
          throw new HttpError(400, `Couldn't read Pocket ID's settings at ${next.internalUrl || next.issuer}: ${String(e.message).slice(0, 120)}.`, "sso_unreachable");
        }
      }
      transaction(db, () => {
        q.put.run("sso_enabled", next.enabled ? "1" : "0", 0);
        q.put.run("sso_issuer", next.issuer, 0);
        q.put.run("sso_internal_url", next.internalUrl, 0);
        q.put.run("sso_client_id", next.clientId, 0);
        q.put.run("sso_client_secret", next.clientSecret ? cipher.encrypt(next.clientSecret) : "", 1);
      });
      logger.security("settings_change", ctx(req, session.userId, { settingKeys: KEYS, enabled: next.enabled, replaced: secretChanged }));
      return this.adminView(req);
    },

    /** Unlink someone's Pocket ID (for example after they lost access to it); their Pocket ID sessions end. */
    adminUnlink(req, session, rawId) {
      const id = Number(rawId);
      if (!Number.isInteger(id) || id < 1) throw new HttpError(400, "Invalid person.");
      const n = transaction(db, () => { const c = q.unlinkUser.run(id).changes; if (c) q.endSsoSessions.run(id); return c; });
      if (!n) throw new HttpError(404, "Not found.");
      logger.security("sso_unlinked", ctx(req, session.userId, { personId: id }));
      return { ok: true };
    },
  };
}

/** For tests: forget cached discovery documents. */
const clearSsoCache = () => discoveryCache.clear();

module.exports = { makeSso, cleanServerUrl, safeReturnTo, clearSsoCache, SSO_SESSION_MS };
