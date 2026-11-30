/**
 * The app's own login (CLAUDE.md U-06, A07). One household account, created in the browser on
 * first run (A07-1). Umbrel's login stays on in front of it as defence in depth.
 *
 * - Passwords: Argon2id (passwords.ts). Recovery codes: 10 × 128-bit, stored as SHA-256, single use.
 * - Sessions: random 256-bit token in an HttpOnly, SameSite=Strict cookie (Secure over HTTPS);
 *   only its SHA-256 is stored. New session on every sign-in, idle timeout 12 h, absolute 30 days,
 *   all sessions dropped on password change or recovery.
 * - Brute force: per-IP rate limit plus progressive lockout per IP and for the account, generic errors.
 * - Re-authentication: destructive actions need the password again within 5 minutes (A06-4).
 * - Owner reset (A07-7, no email): when the password AND the recovery codes are lost, the app names a
 *   random folder ("reset-xxxxxxxx") that must be created in its data folder (Umbrel: Files → Apps). Only
 *   someone who controls the server can do that. The browser that asked holds a 256-bit ticket for it;
 *   the reset then sets a new password, signs every device out and issues new recovery codes.
 */
import { and, desc, eq, isNull, lt, ne } from "drizzle-orm";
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

export const COOKIE = "mf_session";
export const IDLE_MS = 12 * 60 * 60 * 1000;
export const ABSOLUTE_MS = 30 * 24 * 60 * 60 * 1000;
export const REAUTH_MS = 5 * 60 * 1000;
const RECOVERY_CODES = 10;

/** Routes reachable without a session. Everything else under /api needs one (deny by default, A01-1). */
const PUBLIC = new Set(["GET /api/health", "GET /api/auth/status", "POST /api/auth/setup", "POST /api/auth/login", "POST /api/auth/recover", "POST /api/auth/owner-reset/start", "POST /api/auth/owner-reset/finish"]);
export const OWNER_RESET_MS = 30 * 60 * 1000;

export type Session = typeof S.authSessions.$inferSelect;
export type AuthVars = { session?: Session; requestId: string };

/** onCookie: optional hook told the session cookie (used only by the browser preview, which has no cookie jar). */
/** Checks for (and removes) a folder in the app's data folder; given by the Node entry point. */
export interface OwnerFolder { exists(name: string): boolean; remove(name: string): void }

/** ownerFolder: for the owner reset; without it that reset is off (e.g. the browser preview). */
export function createAuth(db: DB, now: () => number = Date.now, onCookie?: (cookie: string) => void, ownerFolder?: OwnerFolder) {
  const ownerResets = new Map<string, { folder: string; expires: number }>(); // sha256(ticket) -> challenge
  const authLimiter = new RateLimiter(20, 15 * 60_000);   // sign-in, setup, recovery attempts per IP
  const ipLockout = new Lockout();
  const accountLockout = new Lockout(10);                  // the single account, from any IP

  const hasAccount = () => !!db.select({ id: S.authUser.id }).from(S.authUser).get();

  function event(c: Context, name: string, detail: Record<string, unknown> = {}, level: "info" | "warn" = "info") {
    const ip = clientIp(c), requestId = (c.get("requestId" as never) as string) || "";
    log(level, name, { ip, requestId, ...detail });
    db.insert(S.securityEvents).values({ at: new Date(now()).toISOString(), event: name, ip, requestId, detail: Object.keys(detail).length ? JSON.stringify(detail).slice(0, 500) : "" }).run();
    const old = db.select({ id: S.securityEvents.id }).from(S.securityEvents).orderBy(desc(S.securityEvents.id)).limit(1).offset(1000).get();
    if (old) db.delete(S.securityEvents).where(lt(S.securityEvents.id, old.id + 1)).run();
  }

  async function startSession(c: Context) {
    const token = randomToken();
    db.insert(S.authSessions).values({ tokenHash: await sha256Hex(token), createdAt: now(), lastSeenAt: now(), reauthAt: now(),
      ip: clientIp(c), userAgent: (c.req.header("user-agent") || "").slice(0, 200) }).run();
    setCookie(c, COOKIE, token, { httpOnly: true, sameSite: "Strict", secure: isHttps(c), path: "/", maxAge: ABSOLUTE_MS / 1000 });
    onCookie?.(`${COOKIE}=${token}`);
  }
  const dropAllSessions = () => db.delete(S.authSessions).run();

  async function newRecoveryCodes(): Promise<string[]> {
    db.delete(S.authRecoveryCodes).run();
    const codes: string[] = [];
    for (let i = 0; i < RECOVERY_CODES; i++) {
      const raw = Array.from(randomBytes(16), (b) => b.toString(16).padStart(2, "0")).join("");
      codes.push(raw.match(/.{4}/g)!.join("-")); // shown as 8 groups of 4 hex characters = 128 bits
      db.insert(S.authRecoveryCodes).values({ codeHash: await sha256Hex(raw), createdAt: new Date(now()).toISOString() }).run();
    }
    return codes;
  }

  /** Looks up the session from the cookie and enforces the idle and absolute timeouts. */
  async function currentSession(c: Context): Promise<Session | null> {
    const token = getCookie(c, COOKIE);
    if (!token || token.length > 100) return null;
    const s = db.select().from(S.authSessions).where(eq(S.authSessions.tokenHash, await sha256Hex(token))).get();
    if (!s) return null;
    const t = now();
    if (t - s.lastSeenAt > IDLE_MS || t - s.createdAt > ABSOLUTE_MS) { db.delete(S.authSessions).where(eq(S.authSessions.id, s.id)).run(); return null; }
    if (t - s.lastSeenAt > 60_000) db.update(S.authSessions).set({ lastSeenAt: t }).where(eq(S.authSessions.id, s.id)).run();
    return s;
  }

  /** Throttle + lockout for anything that checks a secret. Returns a response when the caller must stop. */
  function throttled(c: Context) {
    const ip = clientIp(c);
    const wait = Math.max(authLimiter.hit(ip, now()), ipLockout.lockedFor(ip, now()), accountLockout.lockedFor("account", now()));
    if (wait) { c.header("Retry-After", String(wait)); return c.json({ detail: `Too many attempts. Try again in ${Math.ceil(wait / 60)} minute${wait > 60 ? "s" : ""}.` }, 429); }
    return null;
  }
  function failed(c: Context, what: string) {
    const ip = clientIp(c);
    const locked = Math.max(ipLockout.fail(ip, now()), accountLockout.fail("account", now()));
    event(c, `${what}_failed`, locked ? { lockedForSeconds: locked } : {}, "warn");
    if (locked) event(c, "lockout", { seconds: locked }, "warn");
  }
  function succeeded(c: Context) { ipLockout.reset(clientIp(c)); accountLockout.reset("account"); }

  /** 3-32 characters: a-z, 0-9, dot, dash, underscore (stored in lower case); null when not valid. */
  const validUsername = (v: unknown): string | null => {
    if (typeof v !== "string") return null;
    const u = v.trim().toLowerCase();
    return u.length >= 3 && u.length <= 32 && [...u].every((ch) => (ch >= "a" && ch <= "z") || (ch >= "0" && ch <= "9") || ch === "." || ch === "-" || ch === "_") ? u : null;
  };
  const BAD_LOGIN = "Wrong username or password.";

  async function passwordFrom(c: Context): Promise<{ username?: unknown; password?: unknown; newPassword?: unknown; code?: unknown }> {
    try { const b = await c.req.json(); return b && typeof b === "object" ? b : {}; } catch { return {}; }
  }

  /** Middleware: deny by default (A01-1), central check for every route (A01-3), fail closed (A10-1). */
  const requireSession: MiddlewareHandler = async (c, next) => {
    if (PUBLIC.has(`${c.req.method} ${c.req.path}`)) return next();
    let s: Session | null = null;
    try { s = await currentSession(c); } catch (e) { log("error", "session_check_failed", { error: String(e) }); }
    if (!s) {
      log("warn", "permission_denied", { ip: clientIp(c), path: c.req.path, method: c.req.method, requestId: c.get("requestId" as never) });
      return c.json({ detail: hasAccount() ? "Please sign in." : "Create your account first.", signIn: true }, 401);
    }
    c.set("session" as never, s as never);
    return next();
  };

  /** For destructive actions: the password must have been entered in the last 5 minutes (A06-4). */
  const requireRecentAuth: MiddlewareHandler = async (c, next) => {
    const s = c.get("session" as never) as Session | undefined;
    if (!s || !s.reauthAt || now() - s.reauthAt > REAUTH_MS) return c.json({ detail: "Enter your password again to do this.", reauth: true }, 403);
    return next();
  };

  const routes = new Hono();
  routes.get("/status", async (c) => {
    const s = await currentSession(c);
    const user = db.select().from(S.authUser).get();
    // accounts made before usernames existed choose one at their next sign-in
    return c.json({ hasAccount: !!user, signedIn: !!s, needsUsername: !!user && !user.username });
  });

  routes.post("/setup", async (c) => {
    const stop = throttled(c); if (stop) return stop;
    if (hasAccount()) { event(c, "setup_refused", {}, "warn"); return c.json({ detail: "The account already exists. Sign in instead." }, 409); }
    const { username: rawName, password } = await passwordFrom(c);
    const username = validUsername(rawName);
    if (!username) return c.json({ detail: "Username: 3-32 characters, using a-z, 0-9, dot, dash or underscore." }, 400);
    const problem = passwordProblem(password);
    if (problem) return c.json({ detail: problem }, 400);
    const hash = await hashPassword(password as string);
    const at = new Date(now()).toISOString();
    // insert-or-fail on the fixed id makes two simultaneous setups impossible
    try { db.insert(S.authUser).values({ id: 1, username, passwordHash: hash, createdAt: at, passwordChangedAt: at }).run(); }
    catch { return c.json({ detail: "The account already exists. Sign in instead." }, 409); }
    const codes = await newRecoveryCodes();
    await startSession(c);
    event(c, "account_created");
    return c.json({ ok: true, recoveryCodes: codes });
  });

  routes.post("/login", async (c) => {
    const stop = throttled(c); if (stop) return stop;
    const user = db.select().from(S.authUser).get();
    const { username: rawName, password } = await passwordFrom(c);
    const username = validUsername(rawName);
    // the password is always checked, also for a wrong username, so both take the same time (no enumeration)
    const passwordOk = !!user && typeof password === "string" && password.length <= 1024 && await verifyPassword(password, user.passwordHash);
    const nameOk = !!user && !!username && (user.username ? user.username === username : true);
    if (!passwordOk || !nameOk) { failed(c, "login"); return c.json({ detail: user && !user.username ? "Wrong password, or the username isn't valid (3-32 characters: a-z, 0-9, dot, dash, underscore)." : BAD_LOGIN }, 401); }
    if (!user!.username) { db.update(S.authUser).set({ username }).where(eq(S.authUser.id, 1)).run(); event(c, "username_set"); }
    succeeded(c);
    await startSession(c); // a fresh session on every sign-in (no session fixation)
    event(c, "login");
    return c.json({ ok: true });
  });

  routes.post("/recover", async (c) => {
    const stop = throttled(c); if (stop) return stop;
    const { username: rawName, code, newPassword } = await passwordFrom(c);
    const current = db.select().from(S.authUser).get();
    if (current?.username && validUsername(rawName) !== current.username) { failed(c, "recovery"); return c.json({ detail: "That username or recovery code isn't valid." }, 401); }
    const problem = passwordProblem(newPassword);
    const canonical = typeof code === "string" && code.length <= 100 ? code.toLowerCase().replace(/[^0-9a-f]/g, "") : "";
    if (canonical.length !== 32) { failed(c, "recovery"); return c.json({ detail: "That recovery code isn't valid." }, 401); }
    const row = db.select().from(S.authRecoveryCodes)
      .where(and(eq(S.authRecoveryCodes.codeHash, await sha256Hex(canonical)), isNull(S.authRecoveryCodes.usedAt))).get();
    if (!row || !hasAccount()) { failed(c, "recovery"); return c.json({ detail: "That recovery code isn't valid." }, 401); }
    if (problem) return c.json({ detail: problem }, 400);
    const at = new Date(now()).toISOString();
    db.update(S.authRecoveryCodes).set({ usedAt: at }).where(eq(S.authRecoveryCodes.id, row.id)).run();
    db.update(S.authUser).set({ passwordHash: await hashPassword(newPassword as string), passwordChangedAt: at }).where(eq(S.authUser.id, 1)).run();
    dropAllSessions();
    succeeded(c);
    await startSession(c);
    const left = db.select({ id: S.authRecoveryCodes.id }).from(S.authRecoveryCodes).where(isNull(S.authRecoveryCodes.usedAt)).all().length;
    event(c, "password_reset_with_recovery_code", { codesLeft: left });
    return c.json({ ok: true, codesLeft: left });
  });

  /** Owner reset, step 1: a random folder name to create in the data folder, and a ticket for this browser. */
  routes.post("/owner-reset/start", async (c) => {
    const stop = throttled(c); if (stop) return stop;
    if (!ownerFolder) return c.json({ detail: "This reset isn't available here." }, 404);
    if (!hasAccount()) return c.json({ detail: "There's no account yet. Create one instead." }, 409);
    const t = now();
    for (const [k, v] of ownerResets) if (v.expires < t) ownerResets.delete(k);
    while (ownerResets.size >= 10) ownerResets.delete(ownerResets.keys().next().value!);
    const letters = "abcdefghjkmnpqrstuvwxyz23456789"; // no look-alikes (0/o, 1/l/i)
    const folder = "reset-" + Array.from(randomBytes(8), (b) => letters[b % letters.length]).join("");
    const ticket = randomToken();
    ownerResets.set(await sha256Hex(ticket), { folder, expires: t + OWNER_RESET_MS });
    event(c, "owner_reset_started");
    return c.json({ folder, ticket, expiresInMinutes: OWNER_RESET_MS / 60_000 });
  });

  /** Owner reset, step 2: the folder exists → new password, every device signed out, new recovery codes. */
  routes.post("/owner-reset/finish", async (c) => {
    const stop = throttled(c); if (stop) return stop;
    const body = await passwordFrom(c) as { ticket?: unknown; newPassword?: unknown };
    const key = typeof body.ticket === "string" && body.ticket.length <= 100 ? await sha256Hex(body.ticket) : "";
    const pending = key ? ownerResets.get(key) : undefined;
    if (!ownerFolder || !pending || pending.expires < now() || !hasAccount()) {
      failed(c, "owner_reset");
      return c.json({ detail: "This reset has expired or isn't valid. Start again." }, 401);
    }
    // the name comes from the server, never from the request: no path input
    if (!ownerFolder.exists(pending.folder)) return c.json({ detail: `The folder "${pending.folder}" isn't in MyFinances' data folder yet. Create it, then try again.` }, 409);
    const problem = passwordProblem(body.newPassword);
    if (problem) return c.json({ detail: problem }, 400);
    ownerResets.delete(key);
    const user = db.select().from(S.authUser).get()!;
    db.update(S.authUser).set({ passwordHash: await hashPassword(body.newPassword as string), passwordChangedAt: new Date(now()).toISOString() }).where(eq(S.authUser.id, 1)).run();
    dropAllSessions();
    const codes = await newRecoveryCodes();
    succeeded(c);
    await startSession(c);
    ownerFolder.remove(pending.folder);
    event(c, "password_reset_by_owner", {}, "warn");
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
    const stop = throttled(c); if (stop) return stop;
    const s = c.get("session" as never) as Session;
    const user = db.select().from(S.authUser).get();
    const { password } = await passwordFrom(c);
    if (!user || typeof password !== "string" || !(await verifyPassword(password, user.passwordHash))) { failed(c, "reauth"); return c.json({ detail: "That password isn't right." }, 401); }
    succeeded(c);
    db.update(S.authSessions).set({ reauthAt: now() }).where(eq(S.authSessions.id, s.id)).run();
    event(c, "reauthenticated");
    return c.json({ ok: true });
  });

  routes.post("/password", async (c) => {
    const stop = throttled(c); if (stop) return stop;
    const user = db.select().from(S.authUser).get();
    const { password, newPassword } = await passwordFrom(c);
    if (!user || typeof password !== "string" || !(await verifyPassword(password, user.passwordHash))) { failed(c, "password_change"); return c.json({ detail: "Your current password isn't right." }, 401); }
    const problem = passwordProblem(newPassword);
    if (problem) return c.json({ detail: problem }, 400);
    succeeded(c);
    db.update(S.authUser).set({ passwordHash: await hashPassword(newPassword as string), passwordChangedAt: new Date(now()).toISOString() }).where(eq(S.authUser.id, 1)).run();
    dropAllSessions();          // every other device is signed out…
    await startSession(c);      // …and this one gets a new session (rotation on privilege change)
    event(c, "password_changed");
    return c.json({ ok: true });
  });

  routes.post("/recovery-codes", async (c) => {
    const stop = throttled(c); if (stop) return stop;
    const user = db.select().from(S.authUser).get();
    const { password } = await passwordFrom(c);
    if (!user || typeof password !== "string" || !(await verifyPassword(password, user.passwordHash))) { failed(c, "recovery_codes"); return c.json({ detail: "That password isn't right." }, 401); }
    succeeded(c);
    const codes = await newRecoveryCodes();
    event(c, "recovery_codes_regenerated");
    return c.json({ recoveryCodes: codes });
  });

  routes.get("/sessions", (c) => {
    const me = c.get("session" as never) as Session;
    const rows = db.select().from(S.authSessions).orderBy(desc(S.authSessions.lastSeenAt)).all();
    const codesLeft = db.select({ id: S.authRecoveryCodes.id }).from(S.authRecoveryCodes).where(isNull(S.authRecoveryCodes.usedAt)).all().length;
    const user = db.select().from(S.authUser).get();
    return c.json({
      sessions: rows.map((s) => ({ id: s.id, current: s.id === me.id, createdAt: new Date(s.createdAt).toISOString(), lastSeenAt: new Date(s.lastSeenAt).toISOString(), ip: s.ip, userAgent: s.userAgent })),
      recoveryCodesLeft: codesLeft, passwordChangedAt: user?.passwordChangedAt ?? null,
    });
  });
  routes.delete("/sessions", (c) => {
    const me = c.get("session" as never) as Session;
    db.delete(S.authSessions).where(ne(S.authSessions.id, me.id)).run();
    event(c, "other_sessions_signed_out");
    return c.json({ ok: true });
  });

  routes.get("/events", (c) => {
    const rows = db.select().from(S.securityEvents).orderBy(desc(S.securityEvents.id)).limit(200).all();
    return c.json({ events: rows });
  });

  return { routes, requireSession, requireRecentAuth, event, hasAccount };
}
