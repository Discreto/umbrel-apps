/**
 * Sign in with Pocket ID (or any OpenID Connect server): the app hands sign-in to the owner's identity server
 * and gets back a signed statement of who the person is. MyFinances still decides what the person may do:
 * accounts, roles, approval and finances stay here. The same flow as the store's Express apps
 * (cvmatcher/server/src/security/sso.ts), written for Hono and Drizzle.
 *
 * Threat note (C-02):
 * - Entry points: POST /api/auth/oidc/begin, GET /api/auth/oidc/callback, GET /api/auth/oidc/pending,
 *   POST /api/auth/oidc/request (public); POST /api/auth/oidc/claim, DELETE /api/auth/oidc/link (signed in);
 *   GET/PUT /api/admin/sso, DELETE /api/admin/users/:id/sso (admins).
 * - Trust boundary: the identity server. Its ID token is only believed after openid-client checked the
 *   signature (keys from its JWKS, always, also over plain http), iss, aud, exp, nonce, state and PKCE [A08-3].
 * - Login CSRF: random state in an HttpOnly cookie bound to this browser, compared on callback; one use.
 * - Code theft/replay: the PKCE verifier stays on the server; a flow is deleted when used or after 10 minutes.
 * - Account takeover: people are linked by issuer + sub only, never by username or email. A first link needs
 *   the account's password (just entered) or an admin's approval of a new account request.
 * - Link and confirm flows are bound to the session that started them (kept on the server with the flow,
 *   reached only through this browser's flow cookie), because MyFinances' SameSite=Strict session cookie
 *   doesn't come along on the redirect back from the identity server.
 * - Open redirect: the redirect address is the Public address (or this request's own origin); returnTo is
 *   only ever a same-app path (with its #screen).
 * - Identity server down: password sign-in keeps working; errors come back as a notice on the sign-in page.
 * - Someone removed in Pocket ID: Pocket ID sessions end after 24 hours at most; turning a person off here
 *   ends their sessions at once (security/auth.ts).
 * - SSRF [A01-4]: only an admin (password confirmed in the last 5 minutes) sets the server's addresses; only
 *   http(s), no credentials, no cloud-metadata or link-local hosts; discovery is fetched without following
 *   redirects, with a timeout and a size cap. The internal address is on Umbrel's Docker network by design.
 * - Secrets: the client secret is stored AES-256-GCM encrypted and never sent back to the browser; no token,
 *   code or claim value is logged [A09-2].
 */
import { and, count, eq } from "drizzle-orm";
import type { Context, MiddlewareHandler } from "hono";
import { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import type * as OidcLib from "openid-client";
import * as S from "../db/schema";
import type { DB } from "../db/types";
import { makeCipher, randomToken, sha256Hex } from "./crypto";
import { isHttps } from "./http";
import { log } from "./log";

/** Sessions opened through the identity server go back through it after this long. */
export const SSO_SESSION_MS = 24 * 60 * 60 * 1000;
const FLOW_MS = 10 * 60 * 1000;
const REAUTH_MS = 5 * 60 * 1000;
const MAX_FLOWS = 200;
const DISCOVERY_CACHE_MS = 10 * 60 * 1000;
const DISCOVERY_MAX_BYTES = 100_000;
const FLOW_PATH = "/api/auth/oidc";
/** Settings that belong to the app (kept when the first account's finances are emptied, never shown as finances). */
export const SSO_SETTINGS = ["sso_enabled", "sso_issuer", "sso_internal_url", "sso_client_id", "sso_client_secret"] as const;

// openid-client is only loaded when Pocket ID is used (it stays out of the browser preview's first download)
let lib: typeof OidcLib | null = null;
const oidcLib = async () => (lib ??= await import("openid-client"));

export type SsoPurpose = "login" | "link" | "reauth";
export interface SsoConfig { enabled: boolean; issuer: string; internalUrl: string; clientId: string; clientSecret: string }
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
  return u.origin + (u.pathname === "/" ? "" : u.pathname);
}

const hasControl = (s: string) => [...s].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127);
const stripControl = (s: string) => [...s].filter((ch) => ch.charCodeAt(0) >= 32 && ch.charCodeAt(0) !== 127).join("");

/** A same-app path only: "/x?y#z". Anything else (another host, "//", "\") becomes "/". */
export function safeReturnTo(v: unknown): string {
  if (typeof v !== "string" || v.length > 300 || !v.startsWith("/") || v.startsWith("//") || v.includes("\\") || hasControl(v)) return "/";
  try { const u = new URL(v, "http://x"); return u.host === "x" ? u.pathname + u.search + u.hash : "/"; } catch { return "/"; }
}
/** "/x?a#/view" + notice → "/x?a&sso=notice#/view" (the screen is kept in the #). */
export const withNotice = (path: string, notice: string) => {
  const i = path.indexOf("#");
  const [base, hash] = i < 0 ? [path, ""] : [path.slice(0, i), path.slice(i)];
  return base + (base.includes("?") ? "&" : "?") + "sso=" + notice + hash;
};

/** Sign-in names here: 3-32 characters of a-z, 0-9, dot, dash, underscore (as in security/auth.ts). */
const usernameFrom = (claims: Record<string, unknown>): string => {
  const pick = [claims.preferred_username, typeof claims.email === "string" ? claims.email.split("@")[0] : undefined, claims.name].find((v) => typeof v === "string" && v.trim()) as string | undefined;
  const clean = [...(pick ?? "").normalize("NFKD").toLowerCase()].filter((ch) => (ch >= "a" && ch <= "z") || (ch >= "0" && ch <= "9") || ch === "." || ch === "-" || ch === "_").join("").slice(0, 28);
  return clean.length >= 3 ? clean : "person";
};
const displayFrom = (claims: Record<string, unknown>, fallback: string) =>
  stripControl(typeof claims.name === "string" && claims.name.trim() ? claims.name : fallback).trim().slice(0, 100) || fallback;

interface Flow { state: string; verifier: string; nonce: string; purpose: SsoPurpose; returnTo: string; redirectUri: string; issuer: string; userId?: number; sessionId?: number; startedAt: number }
interface Identity { issuer: string; sub: string; username: string; displayName: string; expires: number }

type User = typeof S.authUser.$inferSelect;
type Session = typeof S.authSessions.$inferSelect;
export interface SsoDeps {
  /** The main database (people, sessions, app settings). */
  db: DB;
  secretKey: Uint8Array;
  now: () => number;
  currentSession: (c: Context) => Promise<{ s: Session; user: User } | null>;
  startSession: (c: Context, userId: number, viaSso: boolean) => Promise<void>;
  event: (c: Context, name: string, detail?: Record<string, unknown>, level?: "info" | "warn", userId?: number | null) => void;
  signupOpen: () => boolean;
  requireRecentAuth: MiddlewareHandler;
  limits: { maxUsers: number; maxPending: number };
  /** Creates a new person's own database key (security/auth.ts newDataKey). */
  newDataKey: () => string;
}

export function createSso(deps: SsoDeps) {
  const { db, now } = deps;
  const cipher = makeCipher(deps.secretKey);
  const discovery = new Map<string, { at: number; config: OidcLib.Configuration }>();
  const flows = new Map<string, Flow>();          // sha256(state) -> flow
  const identities = new Map<string, Identity>(); // sha256(ticket) -> verified identity without an account here
  const FLOW_COOKIE = "mf_oidc", ID_COOKIE = "mf_ssoid";

  const raw = (key: string) => db.select().from(S.settings).where(eq(S.settings.key, key)).get()?.value ?? "";
  const put = (key: string, value: string) => db.insert(S.settings).values({ key, value }).onConflictDoUpdate({ target: S.settings.key, set: { value } }).run();

  async function readConfig(): Promise<SsoConfig> {
    let clientSecret = "";
    const blob = raw("sso_client_secret");
    if (blob) { try { clientSecret = await cipher.decrypt(blob); } catch (e) { log("error", "sso_secret_unreadable", { error: String(e) }); } }
    return { enabled: raw("sso_enabled") === "1", issuer: raw("sso_issuer"), internalUrl: raw("sso_internal_url"), clientId: raw("sso_client_id"), clientSecret };
  }
  /** Cheap check for the sign-in page: switched on and complete (the secret is only decrypted when used). */
  const enabled = () => raw("sso_enabled") === "1" && !!raw("sso_issuer") && !!raw("sso_client_id") && !!raw("sso_client_secret");
  const linked = (userId: number) => !!db.select({ u: S.oidcLinks.userId }).from(S.oidcLinks).where(eq(S.oidcLinks.userId, userId)).get();
  const linkedIds = () => new Set(db.select({ u: S.oidcLinks.userId }).from(S.oidcLinks).all().map((r) => r.u));

  /** Reads the server's discovery document (from the internal address when set) and checks it's the issuer's. */
  async function serverConfig(cfg: SsoConfig): Promise<OidcLib.Configuration> {
    const oidc = await oidcLib();
    const cacheKey = await sha256Hex(JSON.stringify([cfg.issuer, cfg.internalUrl, cfg.clientId, cfg.clientSecret]));
    const hit = discovery.get(cacheKey);
    if (hit && now() - hit.at < DISCOVERY_CACHE_MS) return hit.config;
    const base = cfg.internalUrl || cfg.issuer;
    const res = await fetch(`${base}/.well-known/openid-configuration`, { redirect: "error", signal: AbortSignal.timeout(8000), headers: { accept: "application/json" } });
    if (!res.ok) throw new Error(`discovery answered ${res.status}`);
    const text = await res.text();
    if (text.length > DISCOVERY_MAX_BYTES) throw new Error("discovery document too large");
    const meta = JSON.parse(text) as OidcLib.ServerMetadata & Record<string, unknown>;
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
    // the token endpoint is reached over Umbrel's Docker network, often plain http: always check the ID token's signature
    oidc.enableNonRepudiationChecks(config);
    if ([cfg.issuer, base, meta.token_endpoint, meta.jwks_uri].some((u) => String(u).startsWith("http:"))) oidc.allowInsecureRequests(config);
    if (discovery.size > 20) discovery.clear();
    discovery.set(cacheKey, { at: now(), config });
    return config;
  }

  const hostOf = (c: Context) => c.req.header("x-forwarded-host") || c.req.header("host") || "localhost";
  const here = (c: Context) => `${isHttps(c) ? "https" : "http"}://${hostOf(c)}`;
  const publicAddress = () => { const v = raw("public_address"); return /^https:\/\/[a-z0-9.-]+$/i.test(v) ? v : ""; };
  /** Where the identity server sends the browser back: the Public address, or the address in use. */
  const ownOrigin = (c: Context) => publicAddress() || here(c);

  const cookie = (c: Context, name: string, value: string, maxAgeMs: number) =>
    // Lax: the cookie must come back on the top-level redirect from the identity server
    setCookie(c, name, value, { httpOnly: true, sameSite: "Lax", secure: isHttps(c), path: FLOW_PATH, maxAge: Math.floor(maxAgeMs / 1000) });
  const prune = () => {
    const t = now();
    for (const [k, f] of flows) if (t - f.startedAt > FLOW_MS) flows.delete(k);
    for (const [k, i] of identities) if (i.expires < t) identities.delete(k);
    while (flows.size >= MAX_FLOWS) flows.delete(flows.keys().next().value!);
    while (identities.size >= MAX_FLOWS) identities.delete(identities.keys().next().value!);
  };
  async function identityFor(c: Context) {
    const ticket = getCookie(c, ID_COOKIE);
    if (!ticket || ticket.length > 100) return undefined;
    const key = await sha256Hex(ticket);
    const id = identities.get(key);
    return id && id.expires > now() ? { key, id } : undefined;
  }
  async function bodyOf(c: Context): Promise<Record<string, unknown>> {
    try { const b = await c.req.json(); return b && typeof b === "object" && !Array.isArray(b) ? b : {}; } catch { return {}; }
  }
  const session = (c: Context) => c.get("session" as never) as Session | undefined;
  const recent = (s?: Session) => !!s?.reauthAt && now() - s.reauthAt <= REAUTH_MS;
  const relink = (userId: number, issuer: string, sub: string) => db.transaction((tx) => {
    tx.delete(S.oidcLinks).where(and(eq(S.oidcLinks.userId, userId), eq(S.oidcLinks.issuer, issuer))).run();
    tx.insert(S.oidcLinks).values({ issuer, sub, userId, linkedAt: now() }).run();
  });

  // ------------------------------------------------------------------------------ /api/auth/oidc
  const routes = new Hono();

  /** Starts a sign-in at the identity server; answers the address to open. */
  routes.post("/begin", async (c) => {
    const b = await bodyOf(c);
    const purpose = b.purpose === "login" || b.purpose === "link" || b.purpose === "reauth" ? b.purpose : null;
    if (!purpose || (b.returnTo !== undefined && typeof b.returnTo !== "string")) return c.json({ detail: "The request was not valid." }, 400);
    const cfg = await readConfig();
    if (!ssoReady(cfg)) return c.json({ detail: "Sign-in with Pocket ID isn't set up in this app." }, 404);
    const s = session(c);
    if (purpose !== "login" && !s) return c.json({ detail: "Please sign in.", signIn: true }, 401);
    if (purpose === "link" && !recent(s)) return c.json({ detail: "Enter your password again to do this.", reauth: true }, 403);
    const origin = ownOrigin(c);
    if (origin !== here(c)) {
      // the flow cookie lives on the address the identity server sends the browser back to
      if (purpose === "login") return c.json({ url: `${origin}/?sso=start` });
      return c.json({ detail: `Open the app at ${origin} to use Pocket ID.` }, 409);
    }
    let server: OidcLib.Configuration;
    try { server = await serverConfig(cfg); }
    catch (e) { log("error", "sso_unreachable", { error: String(e).slice(0, 200) }); return c.json({ detail: "Pocket ID can't be reached right now. Sign in with your password, or try again later." }, 503); }
    const oidc = await oidcLib();
    prune();
    const state = oidc.randomState(), nonce = oidc.randomNonce(), verifier = oidc.randomPKCECodeVerifier();
    const redirectUri = `${origin}${FLOW_PATH}/callback`;
    flows.set(await sha256Hex(state), { state, verifier, nonce, purpose, returnTo: safeReturnTo(b.returnTo), redirectUri, issuer: cfg.issuer, userId: s?.userId, sessionId: s?.id, startedAt: now() });
    const params: Record<string, string> = { redirect_uri: redirectUri, scope: "openid profile email", state, nonce, code_challenge: await oidc.calculatePKCECodeChallenge(verifier), code_challenge_method: "S256" };
    // confirming who you are needs a fresh passkey, not Pocket ID's own open session
    if (purpose === "reauth") params.prompt = "login";
    cookie(c, FLOW_COOKIE, state, FLOW_MS);
    return c.json({ url: oidc.buildAuthorizationUrl(server, params).href });
  });

  routes.get("/callback", async (c) => {
    c.header("Cache-Control", "no-store");
    const go = (path: string) => c.redirect(path, 302);
    const cookieState = getCookie(c, FLOW_COOKIE);
    cookie(c, FLOW_COOKIE, "", 0);
    const key = cookieState && cookieState.length <= 100 ? await sha256Hex(cookieState) : "";
    const flow = key ? flows.get(key) : undefined;
    if (flow) flows.delete(key);
    if (!flow || now() - flow.startedAt > FLOW_MS || c.req.query("state") !== flow.state) {
      deps.event(c, "sso_failed", { reason: flow ? "state_mismatch" : "no_flow" }, "warn", null);
      return go("/?sso=expired");
    }
    if (c.req.query("error") !== undefined) { deps.event(c, "sso_failed", { reason: "refused_by_server" }, "info", null); return go(withNotice(flow.returnTo, "cancelled")); }
    const cfg = await readConfig();
    if (!ssoReady(cfg) || cfg.issuer !== flow.issuer) return go("/?sso=off");
    let claims: Record<string, unknown>;
    try {
      const oidc = await oidcLib();
      const server = await serverConfig(cfg);
      const current = new URL(flow.redirectUri);
      current.search = new URL(c.req.url).search;
      const tokens = await oidc.authorizationCodeGrant(server, current, { pkceCodeVerifier: flow.verifier, expectedState: flow.state, expectedNonce: flow.nonce, idTokenExpected: true });
      claims = (tokens.claims() ?? {}) as Record<string, unknown>;
    } catch (e) {
      log("error", "sso_callback_failed", { error: String(e).slice(0, 200) });
      deps.event(c, "sso_failed", { reason: "token_rejected" }, "warn", null);
      return go(withNotice(flow.returnTo, "failed"));
    }
    const sub = typeof claims.sub === "string" ? claims.sub : "";
    if (!sub || sub.length > 255) return go(withNotice(flow.returnTo, "failed"));
    const link = db.select().from(S.oidcLinks).where(and(eq(S.oidcLinks.issuer, cfg.issuer), eq(S.oidcLinks.sub, sub))).get();

    if (flow.purpose === "login") {
      if (!link) {
        // a Pocket ID person this app doesn't know: they link it to their account (password) or ask for one
        prune();
        const ticket = randomToken();
        const username = usernameFrom(claims);
        identities.set(await sha256Hex(ticket), { issuer: cfg.issuer, sub, username, displayName: displayFrom(claims, username), expires: now() + FLOW_MS });
        cookie(c, ID_COOKIE, ticket, FLOW_MS);
        deps.event(c, "sso_failed", { reason: "not_linked" }, "info", null);
        return go("/?sso=unknown");
      }
      const user = db.select().from(S.authUser).where(eq(S.authUser.id, link.userId)).get();
      if (!user || user.status !== "active") {
        deps.event(c, "sso_failed", { reason: user?.status ?? "no_user" }, "warn", link.userId);
        return go(`/?sso=${user?.status === "pending" ? "pending" : "disabled"}`);
      }
      // a fresh session at every sign-in; one this browser still had is ended [A07-3]
      const old = await deps.currentSession(c);
      if (old) db.delete(S.authSessions).where(eq(S.authSessions.id, old.s.id)).run();
      await deps.startSession(c, user.id, true);
      deps.event(c, "sso_login_ok", {}, "info", user.id);
      return go(flow.returnTo);
    }

    // link and reauth: the session that started the flow must still be there (and be this browser's, when it's sent)
    const started = flow.sessionId ? db.select().from(S.authSessions).where(eq(S.authSessions.id, flow.sessionId)).get() : undefined;
    const sent = await deps.currentSession(c);
    if (!started || started.userId !== flow.userId || (sent && sent.s.id !== started.id)) {
      deps.event(c, "sso_failed", { reason: "session_changed" }, "warn", flow.userId ?? null);
      return go("/?sso=expired");
    }
    const userId = started.userId;
    if (flow.purpose === "link") {
      if (link && link.userId !== userId) { deps.event(c, "sso_failed", { reason: "linked_elsewhere" }, "warn", userId); return go(withNotice(flow.returnTo, "taken")); }
      relink(userId, cfg.issuer, sub);
      deps.event(c, "sso_linked", {}, "info", userId);
      return go(withNotice(flow.returnTo, "linked"));
    }
    // reauth: the person linked to this account, who used their passkey after the flow started
    const authTime = typeof claims.auth_time === "number" ? claims.auth_time * 1000 : 0;
    if (link?.userId !== userId || authTime < flow.startedAt - 30_000) {
      deps.event(c, "reauth_failed", { reason: link?.userId !== userId ? "other_person" : "not_fresh" }, "warn", userId);
      return go(withNotice(flow.returnTo, "failed"));
    }
    db.update(S.authSessions).set({ reauthAt: now() }).where(eq(S.authSessions.id, started.id)).run();
    deps.event(c, "reauthenticated", { via: "sso" }, "info", userId);
    return go(withNotice(flow.returnTo, "confirmed"));
  });

  /** The Pocket ID person waiting to be linked or to ask for an account (name only, for the page). */
  routes.get("/pending", async (c) => {
    const found = await identityFor(c);
    return c.json(found ? { pending: true, displayName: found.id.displayName, username: found.id.username } : { pending: false });
  });

  /** Ask for an account with the Pocket ID sign-in just made. An admin approves it, like any request. */
  const requestLimit = new Map<string, number[]>();
  routes.post("/request", async (c) => {
    const ip = c.req.header("x-forwarded-for")?.split(",").pop()?.trim() || "local";
    const hits = (requestLimit.get(ip) ?? []).filter((t) => now() - t < 15 * 60_000);
    if (hits.length >= 5) return c.json({ detail: "Too many attempts. Try again in 15 minutes." }, 429);
    hits.push(now()); requestLimit.set(ip, hits);
    if (requestLimit.size > 1000) requestLimit.clear();
    const found = await identityFor(c);
    if (!found) return c.json({ detail: "This Pocket ID sign-in has expired. Sign in with Pocket ID again." }, 401);
    if (!deps.signupOpen()) return c.json({ detail: "This app isn't taking account requests. Ask an admin to make you an account." }, 403);
    const pending = db.select({ n: count() }).from(S.authUser).where(eq(S.authUser.status, "pending")).get()!.n;
    const all = db.select({ n: count() }).from(S.authUser).get()!.n;
    if (pending >= deps.limits.maxPending || all >= deps.limits.maxUsers) return c.json({ detail: "There are too many account requests waiting. Try again later." }, 429);
    const { id: who } = found;
    const at = new Date(now()).toISOString();
    const created = db.transaction((tx) => {
      if (tx.select().from(S.oidcLinks).where(and(eq(S.oidcLinks.issuer, who.issuer), eq(S.oidcLinks.sub, who.sub))).get()) return null;
      let username = who.username;
      for (let i = 2; tx.select({ id: S.authUser.id }).from(S.authUser).where(eq(S.authUser.username, username)).get(); i++) username = `${who.username}-${i}`;
      // no password: this person signs in with Pocket ID only ("" never verifies)
      const row = tx.insert(S.authUser).values({ username, passwordHash: "", createdAt: at, passwordChangedAt: at, role: "user", status: "pending", dataKey: deps.newDataKey() }).returning({ id: S.authUser.id }).get();
      tx.insert(S.oidcLinks).values({ issuer: who.issuer, sub: who.sub, userId: row.id, linkedAt: now() }).run();
      return row.id;
    });
    identities.delete(found.key);
    cookie(c, ID_COOKIE, "", 0);
    deps.event(c, "signup_requested", { via: "sso", duplicate: created === null }, "info", created);
    return c.json({ ok: true }, 202);
  });

  /** Link the Pocket ID sign-in just made to the account whose password was just entered. */
  routes.post("/claim", async (c) => {
    const s = session(c);
    if (!s) return c.json({ detail: "Please sign in.", signIn: true }, 401);
    if (!recent(s)) return c.json({ detail: "Enter your password again to do this.", reauth: true }, 403);
    const found = await identityFor(c);
    if (!found) return c.json({ detail: "This Pocket ID sign-in has expired. Link it from Settings instead." }, 401);
    const { id: who } = found;
    const taken = db.select().from(S.oidcLinks).where(and(eq(S.oidcLinks.issuer, who.issuer), eq(S.oidcLinks.sub, who.sub))).get();
    if (taken && taken.userId !== s.userId) return c.json({ detail: "This Pocket ID account is already linked to another account here." }, 409);
    relink(s.userId, who.issuer, who.sub);
    identities.delete(found.key);
    cookie(c, ID_COOKIE, "", 0);
    deps.event(c, "sso_linked", {}, "info", s.userId);
    return c.json({ ok: true });
  });

  /** Unlink your own Pocket ID. Only with a password to fall back on, and the password confirmed. */
  routes.delete("/link", deps.requireRecentAuth, (c) => {
    const s = session(c)!;
    const user = db.select().from(S.authUser).where(eq(S.authUser.id, s.userId)).get();
    if (!user?.passwordHash) return c.json({ detail: "You sign in only with Pocket ID, so it can't be unlinked. Ask an admin to set a password for you first." }, 400);
    const n = db.delete(S.oidcLinks).where(eq(S.oidcLinks.userId, s.userId)).run().changes;
    db.update(S.authSessions).set({ viaSso: false }).where(eq(S.authSessions.userId, s.userId)).run();
    if (n) deps.event(c, "sso_unlinked", {}, "info", s.userId);
    return c.json({ ok: true });
  });

  // ------------------------------------------------------------------------------ /api/admin (admins only)
  const admin = new Hono();
  const view = async (c: Context) => {
    const cfg = await readConfig();
    const n = db.select({ n: count() }).from(S.oidcLinks).get()!.n;
    return { enabled: cfg.enabled, issuer: cfg.issuer, internalUrl: cfg.internalUrl, clientId: cfg.clientId, hasSecret: !!cfg.clientSecret, redirectUri: `${ownOrigin(c)}${FLOW_PATH}/callback`, linked: n };
  };
  admin.get("/sso", async (c) => c.json(await view(c)));

  admin.put("/sso", deps.requireRecentAuth, async (c) => {
    const b = await bodyOf(c);
    const okKeys = Object.keys(b).every((k) => ["enabled", "issuer", "internalUrl", "clientId", "clientSecret"].includes(k));
    const strOk = (v: unknown, max: number) => v === undefined || (typeof v === "string" && v.length <= max);
    if (!okKeys || typeof b.enabled !== "boolean" || typeof b.issuer !== "string" || !strOk(b.issuer, 300) || !strOk(b.internalUrl, 300) || typeof b.clientId !== "string" || !strOk(b.clientId, 200) || !strOk(b.clientSecret, 500))
      return c.json({ detail: "Please check the form." }, 400);
    const issuer = cleanServerUrl(b.issuer), internalUrl = cleanServerUrl((b.internalUrl as string | undefined) ?? "");
    if (issuer === null || internalUrl === null) return c.json({ detail: "Enter addresses like https://id.example.com (http or https, no user name or password)." }, 400);
    const old = await readConfig();
    const secret = typeof b.clientSecret === "string" ? b.clientSecret.trim() : "";
    const next: SsoConfig = { enabled: b.enabled, issuer, internalUrl, clientId: b.clientId.trim(), clientSecret: secret || old.clientSecret };
    if (next.enabled) {
      if (!next.issuer || !next.clientId || !next.clientSecret) return c.json({ detail: "Fill in the address, the client ID and the client secret to switch this on." }, 400);
      try { await serverConfig(next); }
      catch (e) {
        log("error", "sso_check_failed", { error: String(e).slice(0, 200) });
        return c.json({ detail: `Couldn't read Pocket ID's settings at ${next.internalUrl || next.issuer}: ${(e as Error).message.slice(0, 120)}.` }, 400);
      }
    }
    const encrypted = next.clientSecret ? await cipher.encrypt(next.clientSecret) : "";
    db.transaction(() => {
      put("sso_enabled", next.enabled ? "1" : "0");
      put("sso_issuer", next.issuer);
      put("sso_internal_url", next.internalUrl);
      put("sso_client_id", next.clientId);
      put("sso_client_secret", encrypted);
    });
    deps.event(c, "settings_changed", { settingKeys: [...SSO_SETTINGS], enabled: next.enabled, secretChanged: !!secret });
    return c.json(await view(c));
  });

  /** Unlink someone's Pocket ID (for example after they lost access to it). Their Pocket ID sessions end. */
  admin.delete("/users/:id/sso", deps.requireRecentAuth, (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isSafeInteger(id) || id <= 0) return c.json({ detail: "Not found" }, 404);
    const n = db.transaction((tx) => {
      const changes = tx.delete(S.oidcLinks).where(eq(S.oidcLinks.userId, id)).run().changes;
      if (changes) tx.delete(S.authSessions).where(and(eq(S.authSessions.userId, id), eq(S.authSessions.viaSso, true))).run();
      return changes;
    });
    if (!n) return c.json({ detail: "Not found" }, 404);
    deps.event(c, "sso_unlinked", { userId: id }, "warn");
    return c.json({ ok: true });
  });

  return { routes, admin, enabled, linked, linkedIds, clearCache: () => discovery.clear() };
}
export type Sso = ReturnType<typeof createSso>;
