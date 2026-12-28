/**
 * The app's own login (CLAUDE.md U-06, A07), for several people. The first account is created in the
 * browser on first run (A07-1) and is an admin; others ask for an account on the sign-in page and an admin
 * approves it, or an admin adds them. Umbrel's login stays on in front of it as defence in depth.
 *
 * - Passwords: Argon2id (passwords.ts). Recovery codes: 10 × 128-bit per person, stored as SHA-256, single use.
 * - Sessions: random 256-bit token in an HttpOnly, SameSite=Strict cookie (Secure over HTTPS);
 *   only its SHA-256 is stored. New session on every sign-in, idle timeout 12 h, absolute 30 days,
 *   all of a person's sessions dropped on password change, recovery, a role change or being turned off.
 * - Roles: admin (people, account requests, app-wide settings) and user. The last active admin can't be
 *   demoted, turned off or removed, and nobody changes their own role (A01).
 * - Brute force: per-IP rate limit plus progressive lockout per IP and per account, generic errors, and
 *   no way to tell from an answer whether a username exists (A07-4).
 * - Re-authentication: destructive actions need the password again within 5 minutes (A06-4).
 * - Owner reset (A07-7, no email): when the password AND the recovery codes are lost, the app names a
 *   random folder ("reset-xxxxxxxx") that must be created in its data folder (Umbrel: Files → Apps). Only
 *   someone who controls the server can do that. The browser that asked holds a 256-bit ticket for it;
 *   the reset then sets a new password, signs that person out everywhere and issues new recovery codes.
 */
import { and, count, desc, eq, isNull, lt, ne, sql } from "drizzle-orm";
import type { Context, MiddlewareHandler } from "hono";
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import * as S from "../db/schema";
import type { DB } from "../db/types";
import { randomBytes, randomToken, sha256Hex } from "./crypto";
import { clientIp, isHttps } from "./http";
import { log } from "./log";
import { hashPassword, passwordProblem, verifyPassword } from "./passwords";
import { Lockout, RateLimiter } from "./ratelimit";
import { SSO_SESSION_MS, type Sso } from "./sso";

export const COOKIE = "mf_session";
export const IDLE_MS = 12 * 60 * 60 * 1000;
export const ABSOLUTE_MS = 30 * 24 * 60 * 60 * 1000;
export const REAUTH_MS = 5 * 60 * 1000;
const RECOVERY_CODES = 10;
export const MAX_USERS = 50;
export const MAX_PENDING = 20;

/** Routes reachable without a session. Everything else under /api needs one (deny by default, A01-1). */
const PUBLIC = new Set(["POST /api/auth/oidc/begin", "GET /api/auth/oidc/callback", "GET /api/auth/oidc/pending", "POST /api/auth/oidc/request", "GET /api/health", "GET /api/calendar.ics", "GET /api/auth/status", "POST /api/auth/setup", "POST /api/auth/login", "POST /api/auth/signup", "POST /api/auth/recover", "POST /api/auth/owner-reset/start", "POST /api/auth/owner-reset/finish"]);
export const PUBLIC_API_ROUTES = [...PUBLIC];
export const OWNER_RESET_MS = 30 * 60 * 1000;

export type Session = typeof S.authSessions.$inferSelect;
export type User = typeof S.authUser.$inferSelect;
export type Role = User["role"];
/** The signed-in person, set on the context by requireSession. */
export interface Me { id: number; role: Role; dataKey: string | null }
export type AuthVars = { session?: Session; me?: Me; requestId: string };

/** Checks for (and removes) a folder in the app's data folder; given by the Node entry point. */
export interface OwnerFolder { exists(name: string): boolean; remove(name: string): void }
export interface AuthHooks {
  /** A person was removed: their finances go too (dataKey null: the ones in the main database). */
  onDeleteUser?: (user: { id: number; dataKey: string | null }) => void;
}

export const meOf = (c: Context): Me => c.get("me" as never) as Me;
export const isAdmin = (c: Context) => meOf(c)?.role === "admin";

/** onCookie: optional hook told the session cookie (used only by the browser preview, which has no cookie jar).
 *  ownerFolder: for the owner reset; without it that reset is off (e.g. the browser preview). */
export function createAuth(db: DB, now: () => number = Date.now, onCookie?: (cookie: string) => void, ownerFolder?: OwnerFolder, hooks: AuthHooks = {}) {
  const ownerResets = new Map<string, { folder: string; username: string; expires: number }>(); // sha256(ticket) -> challenge
  const authLimiter = new RateLimiter(20, 15 * 60_000);   // sign-in, setup, recovery attempts per IP
  const signupLimiter = new RateLimiter(5, 15 * 60_000);  // account requests per IP
  const ipLockout = new Lockout();
  const accountLockout = new Lockout(10);                  // per account, from any IP
  let dummyHash: Promise<string> | null = null;            // compared against when a username doesn't exist

  const hasAccount = () => !!db.select({ id: S.authUser.id }).from(S.authUser).get();
  const userById = (id: number) => db.select().from(S.authUser).where(eq(S.authUser.id, id)).get();
  const userByName = (username: string) => db.select().from(S.authUser).where(eq(S.authUser.username, username)).get();
  const getSetting = (key: string) => db.select().from(S.settings).where(eq(S.settings.key, key)).get()?.value;
  const signupOpen = () => getSetting("signup_open") === "1";
  const activeAdmins = (except?: number) => db.select({ n: count() }).from(S.authUser)
    .where(and(eq(S.authUser.role, "admin"), eq(S.authUser.status, "active"), except === undefined ? sql`1 = 1` : ne(S.authUser.id, except))).get()!.n;

  function event(c: Context, name: string, detail: Record<string, unknown> = {}, level: "info" | "warn" = "info", userId?: number | null) {
    const ip = clientIp(c), requestId = (c.get("requestId" as never) as string) || "";
    const who = userId !== undefined ? userId : (c.get("me" as never) as Me | undefined)?.id ?? null;
    log(level, name, { ip, requestId, userId: who, ...detail });
    db.insert(S.securityEvents).values({ at: new Date(now()).toISOString(), event: name, ip, requestId, userId: who, detail: Object.keys(detail).length ? JSON.stringify(detail).slice(0, 500) : "" }).run();
    const old = db.select({ id: S.securityEvents.id }).from(S.securityEvents).orderBy(desc(S.securityEvents.id)).limit(1).offset(5000).get();
    if (old) db.delete(S.securityEvents).where(lt(S.securityEvents.id, old.id + 1)).run();
  }

  /** Pocket ID (security/sso.ts), set by the app once it's made; off when not set (the browser preview). */
  let sso: Sso | null = null;
  async function startSession(c: Context, userId: number, viaSso = false) {
    const token = randomToken();
    db.insert(S.authSessions).values({ userId, tokenHash: await sha256Hex(token), createdAt: now(), lastSeenAt: now(), reauthAt: now(), viaSso,
      ip: clientIp(c), userAgent: (c.req.header("user-agent") || "").slice(0, 200) }).run();
    setCookie(c, COOKIE, token, { httpOnly: true, sameSite: "Strict", secure: isHttps(c), path: "/", maxAge: ABSOLUTE_MS / 1000 });
    onCookie?.(`${COOKIE}=${token}`);
  }
  const dropSessions = (userId: number) => db.delete(S.authSessions).where(eq(S.authSessions.userId, userId)).run();

  async function newRecoveryCodes(userId: number): Promise<string[]> {
    db.delete(S.authRecoveryCodes).where(eq(S.authRecoveryCodes.userId, userId)).run();
    const codes: string[] = [];
    for (let i = 0; i < RECOVERY_CODES; i++) {
      const raw = Array.from(randomBytes(16), (b) => b.toString(16).padStart(2, "0")).join("");
      codes.push(raw.match(/.{4}/g)!.join("-")); // shown as 8 groups of 4 hex characters = 128 bits
      db.insert(S.authRecoveryCodes).values({ userId, codeHash: await sha256Hex(raw), createdAt: new Date(now()).toISOString() }).run();
    }
    return codes;
  }
  const codesLeft = (userId: number) => db.select({ n: count() }).from(S.authRecoveryCodes).where(and(eq(S.authRecoveryCodes.userId, userId), isNull(S.authRecoveryCodes.usedAt))).get()!.n;
  const everHadCodes = (userId: number) => !!db.select({ id: S.authRecoveryCodes.id }).from(S.authRecoveryCodes).where(eq(S.authRecoveryCodes.userId, userId)).get();

  /** Looks up the session from the cookie and enforces the idle and absolute timeouts. */
  async function currentSession(c: Context): Promise<{ s: Session; user: User } | null> {
    const token = getCookie(c, COOKIE);
    if (!token || token.length > 100) return null;
    const s = db.select().from(S.authSessions).where(eq(S.authSessions.tokenHash, await sha256Hex(token))).get();
    if (!s) return null;
    const t = now();
    if (t - s.lastSeenAt > IDLE_MS || t - s.createdAt > (s.viaSso ? SSO_SESSION_MS : ABSOLUTE_MS)) { db.delete(S.authSessions).where(eq(S.authSessions.id, s.id)).run(); return null; }
    const user = userById(s.userId);
    // a person who was turned off or removed is signed out at once (A01, fail closed)
    if (!user || user.status !== "active") { dropSessions(s.userId); return null; }
    if (t - s.lastSeenAt > 60_000) db.update(S.authSessions).set({ lastSeenAt: t }).where(eq(S.authSessions.id, s.id)).run();
    return { s, user };
  }

  /** Throttle + lockout for anything that checks a secret. Returns a response when the caller must stop. */
  function throttled(c: Context, account?: string) {
    const ip = clientIp(c);
    const wait = Math.max(authLimiter.hit(ip, now()), ipLockout.lockedFor(ip, now()), account ? accountLockout.lockedFor(account, now()) : 0);
    if (wait) { c.header("Retry-After", String(wait)); return c.json({ detail: `Too many attempts. Try again in ${Math.ceil(wait / 60)} minute${wait > 60 ? "s" : ""}.` }, 429); }
    return null;
  }
  function failed(c: Context, what: string, account?: string, userId?: number | null) {
    const ip = clientIp(c);
    const locked = Math.max(ipLockout.fail(ip, now()), account ? accountLockout.fail(account, now()) : 0);
    event(c, `${what}_failed`, locked ? { lockedForSeconds: locked } : {}, "warn", userId ?? null);
    if (locked) event(c, "lockout", { seconds: locked }, "warn", userId ?? null);
  }
  function succeeded(c: Context, account: string) { ipLockout.reset(clientIp(c)); accountLockout.reset(account); }
  const accountKey = (u: { id: number }) => `user:${u.id}`;

  /** 3-32 characters: a-z, 0-9, dot, dash, underscore (stored in lower case); null when not valid. */
  const validUsername = (v: unknown): string | null => {
    if (typeof v !== "string") return null;
    const u = v.trim().toLowerCase();
    return u.length >= 3 && u.length <= 32 && [...u].every((ch) => (ch >= "a" && ch <= "z") || (ch >= "0" && ch <= "9") || ch === "." || ch === "-" || ch === "_") ? u : null;
  };
  const USERNAME_RULE = "Username: 3-32 characters, using a-z, 0-9, dot, dash or underscore.";
  const BAD_LOGIN = "Wrong username or password.";

  async function bodyOf(c: Context): Promise<Record<string, unknown>> {
    try { const b = await c.req.json(); return b && typeof b === "object" && !Array.isArray(b) ? b : {}; } catch { return {}; }
  }
  /** The account a username signs in to: by name, or the one account made before usernames existed. */
  function accountFor(username: string | null): User | undefined {
    if (username) { const u = userByName(username); if (u) return u; }
    return db.select().from(S.authUser).where(isNull(S.authUser.username)).get();
  }
  async function checkPassword(user: User | undefined, password: unknown) {
    const ok = typeof password === "string" && password.length <= 1024;
    // the password is always hashed, also for an unknown username, so both take the same time (no enumeration)
    if (!user) { dummyHash ??= hashPassword(Array.from(randomBytes(12), (b) => b.toString(16)).join("")); await verifyPassword(ok ? password as string : "x", await dummyHash); return false; }
    return ok && await verifyPassword(password as string, user.passwordHash);
  }

  /** Middleware: deny by default (A01-1), central check for every route (A01-3), fail closed (A10-1). */
  const requireSession: MiddlewareHandler = async (c, next) => {
    if (PUBLIC.has(`${c.req.method} ${c.req.path}`)) {
      // Pocket ID flows also work signed in (link, confirm): the session is attached when there is one
      if (c.req.path.startsWith("/api/auth/oidc/")) {
        try { const found = await currentSession(c); if (found) { c.set("session" as never, found.s as never); c.set("me" as never, { id: found.user.id, role: found.user.role, dataKey: found.user.dataKey } as never); } }
        catch (e) { log("error", "session_check_failed", { error: String(e) }); }
      }
      return next();
    }
    let found: { s: Session; user: User } | null = null;
    try { found = await currentSession(c); } catch (e) { log("error", "session_check_failed", { error: String(e) }); }
    if (!found) {
      log("warn", "permission_denied", { ip: clientIp(c), path: c.req.path, method: c.req.method, requestId: c.get("requestId" as never) });
      return c.json({ detail: hasAccount() ? "Please sign in." : "Create your account first.", signIn: true }, 401);
    }
    c.set("session" as never, found.s as never);
    c.set("me" as never, { id: found.user.id, role: found.user.role, dataKey: found.user.dataKey } as never);
    return next();
  };

  /** For destructive actions: the password must have been entered in the last 5 minutes (A06-4). */
  const requireRecentAuth: MiddlewareHandler = async (c, next) => {
    const s = c.get("session" as never) as Session | undefined;
    if (!s || !s.reauthAt || now() - s.reauthAt > REAUTH_MS) return c.json({ detail: "Enter your password again to do this.", reauth: true }, 403);
    return next();
  };
  const recentAuth = (c: Context) => { const s = c.get("session" as never) as Session | undefined; return !!s?.reauthAt && now() - s.reauthAt <= REAUTH_MS; };

  /** Only admins: people, account requests and the settings that are the same for everyone (A01-2). */
  const requireAdmin: MiddlewareHandler = async (c, next) => {
    if (!isAdmin(c)) { event(c, "permission_denied", { path: c.req.path, method: c.req.method }, "warn"); return c.json({ detail: "Only an admin can do this." }, 403); }
    return next();
  };

  const routes = new Hono();
  routes.get("/status", async (c) => {
    const found = await currentSession(c);
    const legacy = db.select({ id: S.authUser.id }).from(S.authUser).where(isNull(S.authUser.username)).get();
    const any = hasAccount();
    return c.json({
      hasAccount: any, signedIn: !!found,
      // the account made before usernames existed chooses one at its next sign-in
      needsUsername: !!legacy && db.select({ n: count() }).from(S.authUser).get()!.n === 1,
      user: found ? { id: found.user.id, username: found.user.username ?? "", role: found.user.role, hasPassword: !!found.user.passwordHash, ssoLinked: !!sso?.linked(found.user.id) } : null,
      signupOpen: any && signupOpen(), ownerReset: !!ownerFolder, sso: !!sso?.enabled(),
    });
  });

  routes.post("/setup", async (c) => {
    const stop = throttled(c); if (stop) return stop;
    if (hasAccount()) { event(c, "setup_refused", {}, "warn", null); return c.json({ detail: "The account already exists. Sign in instead." }, 409); }
    const { username: rawName, password } = await bodyOf(c);
    const username = validUsername(rawName);
    if (!username) return c.json({ detail: USERNAME_RULE }, 400);
    const problem = passwordProblem(password);
    if (problem) return c.json({ detail: problem }, 400);
    const hash = await hashPassword(password as string);
    const at = new Date(now()).toISOString();
    // insert-or-fail on the fixed id makes two simultaneous setups impossible
    try { db.insert(S.authUser).values({ id: 1, username, passwordHash: hash, createdAt: at, passwordChangedAt: at, role: "admin", status: "active" }).run(); }
    catch { return c.json({ detail: "The account already exists. Sign in instead." }, 409); }
    const codes = await newRecoveryCodes(1);
    await startSession(c, 1);
    event(c, "account_created", {}, "info", 1);
    return c.json({ ok: true, recoveryCodes: codes });
  });

  /** Ask for an account: it waits, turned off, until an admin approves it. The answer never says whether a name is taken. */
  routes.post("/signup", async (c) => {
    const ip = clientIp(c);
    const wait = signupLimiter.hit(ip, now());
    if (wait) { c.header("Retry-After", String(wait)); return c.json({ detail: `Too many attempts. Try again in ${Math.ceil(wait / 60)} minute${wait > 60 ? "s" : ""}.` }, 429); }
    if (!hasAccount()) return c.json({ detail: "This app isn't set up yet. Create the first account instead." }, 409);
    if (!signupOpen()) return c.json({ detail: "This app isn't taking account requests. Ask an admin to make you an account." }, 403);
    const { username: rawName, password } = await bodyOf(c);
    const username = validUsername(rawName);
    if (!username) return c.json({ detail: USERNAME_RULE }, 400);
    const problem = passwordProblem(password);
    if (problem) return c.json({ detail: problem }, 400);
    if (db.select({ n: count() }).from(S.authUser).where(eq(S.authUser.status, "pending")).get()!.n >= MAX_PENDING) return c.json({ detail: "There are too many account requests waiting. Try again later." }, 429);
    if (db.select({ n: count() }).from(S.authUser).get()!.n >= MAX_USERS) return c.json({ detail: `This app holds up to ${MAX_USERS} people.` }, 429);
    const hash = await hashPassword(password as string);
    if (userByName(username)) { event(c, "signup_requested", { duplicate: true }, "warn", null); return c.json({ ok: true }, 202); }
    const at = new Date(now()).toISOString();
    const row = db.insert(S.authUser).values({ username, passwordHash: hash, createdAt: at, passwordChangedAt: at, role: "user", status: "pending", dataKey: newDataKey() }).returning({ id: S.authUser.id }).get();
    event(c, "signup_requested", { duplicate: false }, "info", row.id);
    return c.json({ ok: true }, 202);
  });

  routes.post("/login", async (c) => {
    const b = await bodyOf(c);
    const username = validUsername(b.username);
    const user = accountFor(username);
    const stop = throttled(c, user ? accountKey(user) : undefined); if (stop) return stop;
    const passwordOk = await checkPassword(user, b.password);
    const nameOk = !!user && !!username && (user.username ? user.username === username : true);
    if (!passwordOk || !nameOk) {
      failed(c, "login", user ? accountKey(user) : undefined, user?.id);
      return c.json({ detail: user && !user.username ? "Wrong password, or the username isn't valid (3-32 characters: a-z, 0-9, dot, dash, underscore)." : BAD_LOGIN }, 401);
    }
    // only someone who knows the password learns that the account waits or is turned off
    if (user!.status === "pending") { event(c, "login_failed", { reason: "pending" }, "info", user!.id); return c.json({ detail: "Your account request is waiting for an admin to approve it. Try again later.", pending: true }, 403); }
    if (user!.status === "disabled") { event(c, "login_failed", { reason: "disabled" }, "warn", user!.id); return c.json({ detail: "This account is turned off. Ask an admin to turn it back on.", disabled: true }, 403); }
    if (!user!.username) { db.update(S.authUser).set({ username }).where(eq(S.authUser.id, user!.id)).run(); event(c, "username_set", {}, "info", user!.id); }
    succeeded(c, accountKey(user!));
    await startSession(c, user!.id); // a fresh session on every sign-in (no session fixation)
    event(c, "login", {}, "info", user!.id);
    // people added by an admin or approved get their own recovery codes at their first sign-in
    const recoveryCodes = everHadCodes(user!.id) ? undefined : await newRecoveryCodes(user!.id);
    return c.json({ ok: true, ...(recoveryCodes ? { recoveryCodes } : {}) });
  });

  routes.post("/recover", async (c) => {
    const { username: rawName, code, newPassword } = await bodyOf(c);
    const user = accountFor(validUsername(rawName));
    const stop = throttled(c, user ? accountKey(user) : undefined); if (stop) return stop;
    const nameOk = !!user && (!user.username || validUsername(rawName) === user.username);
    const canonical = typeof code === "string" && code.length <= 100 ? code.toLowerCase().replace(/[^0-9a-f]/g, "") : "";
    const row = nameOk && canonical.length === 32 ? db.select().from(S.authRecoveryCodes)
      .where(and(eq(S.authRecoveryCodes.userId, user!.id), eq(S.authRecoveryCodes.codeHash, await sha256Hex(canonical)), isNull(S.authRecoveryCodes.usedAt))).get() : undefined;
    if (!row || user!.status !== "active") { failed(c, "recovery", user ? accountKey(user) : undefined, user?.id); return c.json({ detail: "That username or recovery code isn't valid." }, 401); }
    const problem = passwordProblem(newPassword);
    if (problem) return c.json({ detail: problem }, 400);
    const at = new Date(now()).toISOString();
    db.update(S.authRecoveryCodes).set({ usedAt: at }).where(eq(S.authRecoveryCodes.id, row.id)).run();
    db.update(S.authUser).set({ passwordHash: await hashPassword(newPassword as string), passwordChangedAt: at }).where(eq(S.authUser.id, user!.id)).run();
    dropSessions(user!.id);
    succeeded(c, accountKey(user!));
    await startSession(c, user!.id);
    const left = codesLeft(user!.id);
    event(c, "password_reset_with_recovery_code", { codesLeft: left }, "info", user!.id);
    return c.json({ ok: true, codesLeft: left });
  });

  /** Owner reset, step 1: a random folder name to create in the data folder, and a ticket for this browser. */
  routes.post("/owner-reset/start", async (c) => {
    const stop = throttled(c); if (stop) return stop;
    if (!ownerFolder) return c.json({ detail: "This reset isn't available here." }, 404);
    if (!hasAccount()) return c.json({ detail: "There's no account yet. Create one instead." }, 409);
    const b = await bodyOf(c);
    // one account and no username given (as before several people): that account
    const only = db.select({ n: count() }).from(S.authUser).get()!.n === 1 ? db.select().from(S.authUser).get() : undefined;
    const username = b.username === undefined && only ? (only.username ?? "") : validUsername(b.username);
    if (username === null) return c.json({ detail: "Enter the username of the account to reset." }, 400);
    const t = now();
    for (const [k, v] of ownerResets) if (v.expires < t) ownerResets.delete(k);
    while (ownerResets.size >= 10) ownerResets.delete(ownerResets.keys().next().value!);
    const letters = "abcdefghjkmnpqrstuvwxyz23456789"; // no look-alikes (0/o, 1/l/i)
    const folder = "reset-" + Array.from(randomBytes(8), (b) => letters[b % letters.length]).join("");
    const ticket = randomToken();
    ownerResets.set(await sha256Hex(ticket), { folder, username, expires: t + OWNER_RESET_MS });
    event(c, "owner_reset_started", {}, "warn", null);
    return c.json({ folder, ticket, expiresInMinutes: OWNER_RESET_MS / 60_000 });
  });

  /** Owner reset, step 2: the folder exists → new password, that person signed out everywhere, new recovery codes. */
  routes.post("/owner-reset/finish", async (c) => {
    const stop = throttled(c); if (stop) return stop;
    const body = await bodyOf(c);
    const key = typeof body.ticket === "string" && body.ticket.length <= 100 ? await sha256Hex(body.ticket) : "";
    const pending = key ? ownerResets.get(key) : undefined;
    if (!ownerFolder || !pending || pending.expires < now() || !hasAccount()) {
      failed(c, "owner_reset");
      return c.json({ detail: "This reset has expired or isn't valid. Start again." }, 401);
    }
    // the name comes from the server, never from the request: no path input
    if (!ownerFolder.exists(pending.folder)) return c.json({ detail: `The folder "${pending.folder}" isn't in the app's data folder yet. Create it, then try again.` }, 409);
    // whether the username exists is only told to someone who controls the server
    const user = pending.username ? userByName(pending.username) : db.select().from(S.authUser).where(isNull(S.authUser.username)).get();
    if (!user) return c.json({ detail: `There's no account called "${pending.username}". Start again with the right username.` }, 404);
    const problem = passwordProblem(body.newPassword);
    if (problem) return c.json({ detail: problem }, 400);
    ownerResets.delete(key);
    db.update(S.authUser).set({ passwordHash: await hashPassword(body.newPassword as string), passwordChangedAt: new Date(now()).toISOString(), status: "active" }).where(eq(S.authUser.id, user.id)).run();
    dropSessions(user.id);
    const codes = await newRecoveryCodes(user.id);
    succeeded(c, accountKey(user));
    await startSession(c, user.id);
    ownerFolder.remove(pending.folder);
    event(c, "password_reset_by_owner", {}, "warn", user.id);
    return c.json({ ok: true, username: user.username ?? "", recoveryCodes: codes });
  });

  // everything below needs a session (the middleware runs first)
  routes.post("/logout", async (c) => {
    const s = c.get("session" as never) as Session;
    db.delete(S.authSessions).where(eq(S.authSessions.id, s.id)).run();
    deleteCookie(c, COOKIE, { path: "/" });
    onCookie?.("");
    event(c, "logout");
    return c.json({ ok: true });
  });

  routes.post("/confirm", async (c) => {
    const me = meOf(c);
    const stop = throttled(c, accountKey(me)); if (stop) return stop;
    const s = c.get("session" as never) as Session;
    const { password } = await bodyOf(c);
    if (!(await checkPassword(userById(me.id), password))) { failed(c, "reauth", accountKey(me)); return c.json({ detail: "That password isn't right." }, 401); }
    succeeded(c, accountKey(me));
    db.update(S.authSessions).set({ reauthAt: now() }).where(eq(S.authSessions.id, s.id)).run();
    event(c, "reauthenticated");
    return c.json({ ok: true });
  });

  routes.post("/password", async (c) => {
    const me = meOf(c);
    const stop = throttled(c, accountKey(me)); if (stop) return stop;
    const { password, newPassword } = await bodyOf(c);
    if (!(await checkPassword(userById(me.id), password))) { failed(c, "password_change", accountKey(me)); return c.json({ detail: "Your current password isn't right." }, 401); }
    const problem = passwordProblem(newPassword);
    if (problem) return c.json({ detail: problem }, 400);
    succeeded(c, accountKey(me));
    db.update(S.authUser).set({ passwordHash: await hashPassword(newPassword as string), passwordChangedAt: new Date(now()).toISOString() }).where(eq(S.authUser.id, me.id)).run();
    dropSessions(me.id);          // every other device is signed out…
    await startSession(c, me.id); // …and this one gets a new session (rotation on privilege change)
    event(c, "password_changed");
    return c.json({ ok: true });
  });

  routes.post("/recovery-codes", async (c) => {
    const me = meOf(c);
    const stop = throttled(c, accountKey(me)); if (stop) return stop;
    const { password } = await bodyOf(c);
    if (!(await checkPassword(userById(me.id), password))) { failed(c, "recovery_codes", accountKey(me)); return c.json({ detail: "That password isn't right." }, 401); }
    succeeded(c, accountKey(me));
    const codes = await newRecoveryCodes(me.id);
    event(c, "recovery_codes_regenerated");
    return c.json({ recoveryCodes: codes });
  });

  routes.get("/sessions", (c) => {
    const me = meOf(c), current = c.get("session" as never) as Session;
    const rows = db.select().from(S.authSessions).where(eq(S.authSessions.userId, me.id)).orderBy(desc(S.authSessions.lastSeenAt)).limit(100).all();
    const user = userById(me.id);
    return c.json({
      sessions: rows.map((s) => ({ id: s.id, current: s.id === current.id, createdAt: new Date(s.createdAt).toISOString(), lastSeenAt: new Date(s.lastSeenAt).toISOString(), ip: s.ip, userAgent: s.userAgent })),
      recoveryCodesLeft: codesLeft(me.id), passwordChangedAt: user?.passwordChangedAt ?? null,
    });
  });
  routes.delete("/sessions", (c) => {
    const me = meOf(c), current = c.get("session" as never) as Session;
    db.delete(S.authSessions).where(and(eq(S.authSessions.userId, me.id), ne(S.authSessions.id, current.id))).run();
    event(c, "other_sessions_signed_out");
    return c.json({ ok: true });
  });

  /** Admins see everyone's sign-in activity; everyone else sees their own (A01-2). */
  routes.get("/events", (c) => {
    const me = meOf(c);
    const q = db.select().from(S.securityEvents);
    const rows = (isAdmin(c) ? q : q.where(eq(S.securityEvents.userId, me.id))).orderBy(desc(S.securityEvents.id)).limit(200).all();
    const names = new Map(db.select({ id: S.authUser.id, username: S.authUser.username }).from(S.authUser).all().map((u) => [u.id, u.username ?? ""]));
    return c.json({ events: rows.map((e) => ({ ...e, username: e.userId === null ? "" : names.get(e.userId) ?? "" })) });
  });

  // ---------------------------------------------------------------- people (admins only, mounted at /api/admin)
  const admin = new Hono();
  admin.use("*", requireAdmin);
  const lastSeen = () => new Map(db.select({ userId: S.authSessions.userId, at: sql<number>`max(${S.authSessions.lastSeenAt})` }).from(S.authSessions).groupBy(S.authSessions.userId).all().map((r) => [r.userId, r.at]));
  const personOut = (u: User, seen: Map<number, number>, linked = sso?.linkedIds() ?? new Set<number>()) => ({
    id: u.id, sso: linked.has(u.id), hasPassword: !!u.passwordHash, username: u.username ?? "", role: u.role, status: u.status, locked: accountLockout.lockedFor(accountKey(u), now()) > 0,
    createdAt: u.createdAt, lastSeenAt: seen.get(u.id) ? new Date(seen.get(u.id)!).toISOString() : null,
  });
  const idParam = (c: Context) => { const n = Number(c.req.param("id")); return Number.isSafeInteger(n) && n > 0 ? n : 0; };
  const notFound = (c: Context) => c.json({ detail: "Not found" }, 404);

  admin.get("/users", (c) => {
    const seen = lastSeen();
    const users = db.select().from(S.authUser).orderBy(S.authUser.id).all();
    return c.json({ users: users.map((u) => personOut(u, seen)), signupOpen: signupOpen(), me: meOf(c).id });
  });

  admin.post("/users", requireRecentAuth, async (c) => {
    const b = await bodyOf(c);
    const username = validUsername(b.username);
    if (!username) return c.json({ detail: USERNAME_RULE }, 400);
    const problem = passwordProblem(b.password);
    if (problem) return c.json({ detail: problem }, 400);
    const role = b.role === "admin" ? "admin" : b.role === undefined || b.role === "user" ? "user" : null;
    if (!role) return c.json({ detail: "Role: admin or user." }, 400);
    if (db.select({ n: count() }).from(S.authUser).get()!.n >= MAX_USERS) return c.json({ detail: `This app holds up to ${MAX_USERS} people.` }, 409);
    if (userByName(username)) return c.json({ detail: "That username is taken." }, 409);
    const at = new Date(now()).toISOString();
    const row = db.insert(S.authUser).values({ username, passwordHash: await hashPassword(b.password as string), createdAt: at, passwordChangedAt: at, role, status: "active", dataKey: newDataKey() }).returning().get();
    event(c, "user_created", { userId: row.id, role });
    return c.json({ user: personOut(row, new Map()) }, 201);
  });

  admin.patch("/users/:id", async (c) => {
    const me = meOf(c);
    const user = userById(idParam(c));
    if (!user) return notFound(c);
    const b = await bodyOf(c);
    const role = b.role === undefined ? undefined : b.role === "admin" || b.role === "user" ? b.role : null;
    const status = b.status === undefined ? undefined : b.status === "active" || b.status === "disabled" ? b.status : null;
    if (role === null || status === null || Object.keys(b).some((k) => k !== "role" && k !== "status")) return c.json({ detail: "Send role (admin or user) and/or status (active or disabled)." }, 400);
    if (role === undefined && status === undefined) return c.json({ detail: "Nothing to change." }, 400);
    if (user.id === me.id) return c.json({ detail: "You can't change your own role or turn off your own account." }, 409);
    const approving = user.status === "pending" && status === "active" && (role === undefined || role === user.role);
    // approving a request is routine; anything else that changes someone's access needs your password again
    if (!approving && !recentAuth(c)) return c.json({ detail: "Enter your password again to do this.", reauth: true }, 403);
    const next = { role: role ?? user.role, status: status ?? user.status };
    const losesAdmin = user.role === "admin" && user.status === "active" && (next.role !== "admin" || next.status !== "active");
    if (losesAdmin && activeAdmins(user.id) === 0) return c.json({ detail: "There must always be at least one admin." }, 409);
    db.update(S.authUser).set(next).where(eq(S.authUser.id, user.id)).run();
    if (next.role !== user.role || next.status !== "active") dropSessions(user.id); // new rights take effect at once
    if (approving) event(c, "user_approved", { userId: user.id });
    else event(c, "user_changed", { userId: user.id, role: next.role, status: next.status }, "warn");
    return c.json({ ok: true });
  });

  admin.post("/users/:id/password", requireRecentAuth, async (c) => {
    const user = userById(idParam(c));
    if (!user) return notFound(c);
    const { newPassword } = await bodyOf(c);
    const problem = passwordProblem(newPassword);
    if (problem) return c.json({ detail: problem }, 400);
    db.update(S.authUser).set({ passwordHash: await hashPassword(newPassword as string), passwordChangedAt: new Date(now()).toISOString() }).where(eq(S.authUser.id, user.id)).run();
    dropSessions(user.id);
    accountLockout.reset(accountKey(user));
    event(c, "password_reset_by_admin", { userId: user.id }, "warn");
    return c.json({ ok: true });
  });

  admin.delete("/users/:id", async (c) => {
    const me = meOf(c);
    const user = userById(idParam(c));
    if (!user) return notFound(c);
    if (user.id === me.id) return c.json({ detail: "You can't remove yourself." }, 409);
    // turning down a request is routine; removing someone (and their finances) needs your password again
    if (user.status !== "pending" && !recentAuth(c)) return c.json({ detail: "Enter your password again to do this.", reauth: true }, 403);
    if (user.role === "admin" && user.status === "active" && activeAdmins(user.id) === 0) return c.json({ detail: "There must always be at least one admin." }, 409);
    db.transaction((tx) => {
      tx.delete(S.authSessions).where(eq(S.authSessions.userId, user.id)).run();
      tx.delete(S.authRecoveryCodes).where(eq(S.authRecoveryCodes.userId, user.id)).run();
      tx.delete(S.oidcLinks).where(eq(S.oidcLinks.userId, user.id)).run();
      tx.delete(S.authUser).where(eq(S.authUser.id, user.id)).run();
    });
    hooks.onDeleteUser?.({ id: user.id, dataKey: user.dataKey });
    event(c, user.status === "pending" ? "user_rejected" : "user_deleted", { userId: user.id }, "warn");
    return c.json({ ok: true });
  });

  admin.put("/signup", async (c) => {
    const { open } = await bodyOf(c);
    if (typeof open !== "boolean") return c.json({ detail: "Send open: true or false." }, 400);
    db.insert(S.settings).values({ key: "signup_open", value: open ? "1" : "0" }).onConflictDoUpdate({ target: S.settings.key, set: { value: open ? "1" : "0" } }).run();
    event(c, "settings_changed", { settingKeys: ["signup_open"], open });
    return c.json({ ok: true, signupOpen: open });
  });

  return { routes, admin, requireSession, requireRecentAuth, requireAdmin, event, hasAccount, currentSession, startSession, signupOpen,
    setSso: (s: Sso) => { sso = s; } };
}

/** A random name for a person's own database file (128 bits, hex). */
export const newDataKey = () => Array.from(randomBytes(16), (b) => b.toString(16).padStart(2, "0")).join("");
