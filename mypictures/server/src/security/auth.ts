import crypto from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { tx, type DB } from "../db.js";
import { newId, randomToken, sha256 } from "./crypto.js";
import { HttpError, ctx } from "./http.js";
import { logSecurityEvent } from "./log.js";
import { burnPasswordCheck, checkPasswordPolicy, hashPassword, PASSWORD_PROBLEM_TEXT, verifyPassword } from "./passwords.js";
import { rateLimit } from "./ratelimit.js";

export const COOKIE = "cvm_session";
const IDLE_MS = 12 * 60 * 60 * 1000;
const ABSOLUTE_MS = 30 * 24 * 60 * 60 * 1000;
export const REAUTH_WINDOW_MS = 5 * 60 * 1000;
const THROTTLE_FREE_FAILURES = 5;
const THROTTLE_BASE_MS = 60 * 1000;
const THROTTLE_MAX_MS = 15 * 60 * 1000;
const LOCK_AFTER = 10;
const RECOVERY_CODE_COUNT = 10;

/** Routes reachable without a session. Everything else under /api needs one [A01-1]. */
export const PUBLIC_API_ROUTES: ReadonlyArray<{ method: string; path: string }> = [
  { method: "GET", path: "/api/auth/status" },
  { method: "POST", path: "/api/auth/setup" },
  { method: "POST", path: "/api/auth/login" },
  { method: "POST", path: "/api/auth/recover" },
];

const GENERIC_LOGIN_ERROR =
  "Sign-in failed. Check your username and password. After repeated failures the account locks; a recovery code unlocks it.";

interface SessionRow {
  token_hash: string;
  user_id: string;
  created_at: number;
  last_seen_at: number;
  reauth_at: number;
}

interface UserRow {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  failed_in_row: number;
  locked: number;
}

function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return undefined;
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const attrs = [`${COOKIE}=${token}`, "Path=/", "HttpOnly", "SameSite=Strict", `Max-Age=${Math.floor(ABSOLUTE_MS / 1000)}`];
  if (req.secure) attrs.push("Secure");
  res.append("Set-Cookie", attrs.join("; "));
}

function clearSessionCookie(req: Request, res: Response): void {
  const attrs = [`${COOKIE}=`, "Path=/", "HttpOnly", "SameSite=Strict", "Max-Age=0"];
  if (req.secure) attrs.push("Secure");
  res.append("Set-Cookie", attrs.join("; "));
}

/** New random session; only its sha256 is stored [A04-3]. */
function createSession(db: DB, req: Request, res: Response, userId: string): void {
  const token = randomToken(32);
  const now = Date.now();
  db.prepare("INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, reauth_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
    sha256(token),
    userId,
    now,
    now,
    now,
    (req.ip ?? "unknown").slice(0, 64),
    (req.get("user-agent") ?? "").slice(0, 200),
  );
  setSessionCookie(req, res, token);
}

export function generateRecoveryCodes(db: DB, userId: string): string[] {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const codes: string[] = [];
  db.prepare("DELETE FROM recovery_codes WHERE user_id = ?").run(userId);
  for (let i = 0; i < RECOVERY_CODE_COUNT; i++) {
    let raw = "";
    for (let j = 0; j < 16; j++) raw += alphabet[crypto.randomInt(alphabet.length)];
    const code = raw.match(/.{4}/g)!.join("-");
    codes.push(code);
    db.prepare("INSERT INTO recovery_codes (id, user_id, code_hash, used_at) VALUES (?, ?, ?, NULL)").run(newId(), userId, sha256(normalizeCode(code)));
  }
  return codes;
}

function normalizeCode(code: string): string {
  return code.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Loads the session if the cookie is valid; enforces idle + absolute timeouts. */
export function loadSession(getDb: () => DB) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const token = readCookie(req, COOKIE);
    if (!token || token.length > 100) return next();
    const db = getDb();
    const hash = sha256(token);
    const row = db.prepare("SELECT token_hash, user_id, created_at, last_seen_at, reauth_at FROM sessions WHERE token_hash = ?").get(hash) as
      | SessionRow
      | undefined;
    if (!row) return next();
    const now = Date.now();
    if (now - row.last_seen_at > IDLE_MS || now - row.created_at > ABSOLUTE_MS) {
      db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hash);
      clearSessionCookie(req, res);
      return next();
    }
    if (now - row.last_seen_at > 60_000) db.prepare("UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?").run(now, hash);
    res.locals.userId = row.user_id;
    res.locals.sessionHash = hash;
    res.locals.reauthAt = row.reauth_at;
    next();
  };
}

/** Deny by default: every /api route needs a session unless on the public list [A01-1, A01-3]. */
export function requireSession(getDb: () => DB | undefined) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.path.startsWith("/api/")) return next();
    if (PUBLIC_API_ROUTES.some((r) => r.method === req.method && r.path === req.path)) return next();
    // share links: opened by anyone with the link (routes/public.ts checks the token, expiry and password)
    if ((req.method === "GET" || req.method === "POST") && req.path.startsWith("/api/public/links/")) return next();
    if (res.locals.userId) return next();
    logSecurityEvent(getDb(), "auth_refused", ctx(req, res), { method: req.method, route: req.path.slice(0, 100) });
    res.status(401).json({ error: "unauthenticated", message: "Please sign in.", requestId: res.locals.requestId });
  };
}

/** Critical actions need the password within the last 5 minutes [A06-4]. */
export function requireRecentAuth(req: Request, res: Response, next: NextFunction): void {
  const at = res.locals.reauthAt as number | undefined;
  if (!at || Date.now() - at > REAUTH_WINDOW_MS) {
    res.status(401).json({ error: "reauth", message: "Please confirm your password to continue.", requestId: res.locals.requestId });
    return;
  }
  next();
}

export const usernameSchema = z
  .string()
  .trim()
  .min(3)
  .max(64)
  .regex(/^[A-Za-z0-9._@-]+$/, "Use letters, digits, dot, dash, underscore or @.");
const passwordSchema = z.string().min(1).max(512);

function throttleKeys(req: Request, username: string): string[] {
  return [`ip:${req.ip ?? "unknown"}`, `user:${username.toLowerCase()}`];
}

function throttleWait(db: DB, keys: string[], now: number): number {
  let until = 0;
  for (const k of keys) {
    const row = db.prepare("SELECT blocked_until FROM login_throttle WHERE key = ?").get(k) as { blocked_until: number } | undefined;
    if (row && row.blocked_until > until) until = row.blocked_until;
  }
  return until > now ? until - now : 0;
}

function recordFailure(db: DB, keys: string[], now: number): void {
  for (const k of keys) {
    const row = db.prepare("SELECT failures FROM login_throttle WHERE key = ?").get(k) as { failures: number } | undefined;
    const failures = (row?.failures ?? 0) + 1;
    const over = failures - THROTTLE_FREE_FAILURES;
    const blockedUntil = over >= 0 ? now + Math.min(THROTTLE_BASE_MS * 2 ** over, THROTTLE_MAX_MS) : 0;
    db.prepare(
      "INSERT INTO login_throttle (key, failures, blocked_until) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET failures = excluded.failures, blocked_until = excluded.blocked_until",
    ).run(k, failures, blockedUntil);
  }
}

function clearThrottle(db: DB, keys: string[]): void {
  for (const k of keys) db.prepare("DELETE FROM login_throttle WHERE key = ?").run(k);
}

function throttled(res: Response, waitMs: number): void {
  const seconds = Math.ceil(waitMs / 1000);
  res.setHeader("Retry-After", String(seconds));
  res.status(429).json({
    error: "throttled",
    message: `Too many failed attempts. Try again in ${Math.ceil(seconds / 60)} minute(s).`,
    requestId: res.locals.requestId,
  });
}

export function policyError(password: string, username?: string): HttpError | null {
  const problem = checkPasswordPolicy(password, username);
  return problem ? new HttpError(400, "weak_password", PASSWORD_PROBLEM_TEXT[problem]) : null;
}

function userCount(db: DB): number {
  return (db.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n;
}

export function authRouter(getDb: () => DB): Router {
  const r = Router();
  const loginLimit = rateLimit("login", 20, 60_000);
  const recoverLimit = rateLimit("recover", 5, 15 * 60_000);

  r.get("/status", (req, res) => {
    const db = getDb();
    const setupNeeded = userCount(db) === 0;
    let user: { username: string; displayName: string } | null = null;
    if (res.locals.userId) {
      const u = db.prepare("SELECT username, display_name FROM users WHERE id = ?").get(res.locals.userId) as
        | { username: string; display_name: string }
        | undefined;
      if (u) user = { username: u.username, displayName: u.display_name };
    }
    res.json({ setupNeeded, authenticated: !!user, user });
  });

  // First run only. Locks for good once an account exists [U-02, A07-1].
  r.post("/setup", rateLimit("setup", 10, 60_000), async (req, res) => {
    const db = getDb();
    const body = z
      .object({ username: usernameSchema, displayName: z.string().trim().max(100).optional(), password: passwordSchema })
      .safeParse(req.body);
    if (userCount(db) > 0) throw new HttpError(409, "already_set_up", "This app is already set up. Please sign in.");
    if (!body.success) throw new HttpError(400, "bad_request", "Please check the form: " + body.error.issues.map((i) => i.message).join(" "));
    const weak = policyError(body.data.password, body.data.username);
    if (weak) throw weak;
    const hash = await hashPassword(body.data.password);
    const now = Date.now();
    const userId = newId();
    const codes = tx(db, () => {
      // Re-check inside the transaction so two concurrent setups can't both win.
      if (userCount(db) > 0) throw new HttpError(409, "already_set_up", "This app is already set up. Please sign in.");
      db.prepare(
        "INSERT INTO users (id, username, display_name, password_hash, failed_in_row, locked, created_at, password_changed_at) VALUES (?, ?, ?, ?, 0, 0, ?, ?)",
      ).run(userId, body.data.username, body.data.displayName || body.data.username, hash, now, now);
      return generateRecoveryCodes(db, userId);
    });
    createSession(db, req, res, userId);
    logSecurityEvent(db, "setup", { ...ctx(req, res), userId });
    res.status(201).json({ recoveryCodes: codes });
  });

  r.post("/login", loginLimit, async (req, res) => {
    const db = getDb();
    const body = z.object({ username: z.string().trim().min(1).max(64), password: passwordSchema }).safeParse(req.body);
    if (!body.success) throw new HttpError(400, "bad_request", GENERIC_LOGIN_ERROR);
    const { username, password } = body.data;
    const keys = throttleKeys(req, username);
    const now = Date.now();
    const wait = throttleWait(db, keys, now);
    if (wait > 0) {
      logSecurityEvent(db, "login_throttled", ctx(req, res));
      return throttled(res, wait);
    }
    const user = db.prepare("SELECT * FROM users WHERE username = ?").get(username) as UserRow | undefined;
    const ok = user ? await verifyPassword(password, user.password_hash) : (await burnPasswordCheck(password), false);
    if (!user || !ok || user.locked) {
      recordFailure(db, keys, now);
      if (user && !ok) {
        const failed = user.failed_in_row + 1;
        db.prepare("UPDATE users SET failed_in_row = ?, locked = CASE WHEN ? >= ? THEN 1 ELSE locked END WHERE id = ?").run(failed, failed, LOCK_AFTER, user.id);
        if (failed === LOCK_AFTER) logSecurityEvent(db, "lockout", { ...ctx(req, res), userId: user.id });
      }
      logSecurityEvent(db, "login_failed", { ...ctx(req, res), userId: user?.id ?? null }, { reason: !user ? "unknown_user" : user.locked ? "locked" : "bad_password" });
      throw new HttpError(401, "login_failed", GENERIC_LOGIN_ERROR);
    }
    // Rotate: a fresh session at every login [A07-3].
    const old = res.locals.sessionHash as string | undefined;
    if (old) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(old);
    db.prepare("UPDATE users SET failed_in_row = 0 WHERE id = ?").run(user.id);
    clearThrottle(db, keys);
    createSession(db, req, res, user.id);
    logSecurityEvent(db, "login_ok", { ...ctx(req, res), userId: user.id });
    res.json({ ok: true });
  });

  r.post("/recover", recoverLimit, async (req, res) => {
    const db = getDb();
    const body = z.object({ username: z.string().trim().min(1).max(64), code: z.string().min(1).max(64), newPassword: passwordSchema }).safeParse(req.body);
    const generic = new HttpError(401, "recover_failed", "Recovery failed. Check the username and recovery code.");
    if (!body.success) throw new HttpError(400, "bad_request", "Please fill in all fields.");
    const keys = throttleKeys(req, body.data.username).map((k) => "recover:" + k);
    const now = Date.now();
    const wait = throttleWait(db, keys, now);
    if (wait > 0) return throttled(res, wait);
    const user = db.prepare("SELECT * FROM users WHERE username = ?").get(body.data.username) as UserRow | undefined;
    const codeRow = user
      ? (db.prepare("SELECT id FROM recovery_codes WHERE user_id = ? AND code_hash = ? AND used_at IS NULL").get(user.id, sha256(normalizeCode(body.data.code))) as
          | { id: string }
          | undefined)
      : undefined;
    if (!user || !codeRow) {
      recordFailure(db, keys, now);
      logSecurityEvent(db, "recovery_failed", { ...ctx(req, res), userId: user?.id ?? null });
      throw generic;
    }
    const weak = policyError(body.data.newPassword, user.username);
    if (weak) throw weak;
    const hash = await hashPassword(body.data.newPassword);
    tx(db, () => {
      db.prepare("UPDATE recovery_codes SET used_at = ? WHERE id = ?").run(now, codeRow.id);
      db.prepare("UPDATE users SET password_hash = ?, password_changed_at = ?, failed_in_row = 0, locked = 0 WHERE id = ?").run(hash, now, user.id);
      db.prepare("DELETE FROM sessions WHERE user_id = ?").run(user.id);
    });
    clearThrottle(db, keys);
    clearThrottle(db, throttleKeys(req, user.username));
    createSession(db, req, res, user.id);
    const left = (db.prepare("SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ? AND used_at IS NULL").get(user.id) as { n: number }).n;
    logSecurityEvent(db, "recovery_used", { ...ctx(req, res), userId: user.id }, { remaining: left });
    res.json({ ok: true, recoveryCodesLeft: left });
  });

  r.post("/logout", (req, res) => {
    const db = getDb();
    const hash = res.locals.sessionHash as string | undefined;
    if (hash) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hash);
    clearSessionCookie(req, res);
    logSecurityEvent(db, "logout", ctx(req, res));
    res.json({ ok: true });
  });

  r.post("/reauth", loginLimit, async (req, res) => {
    const db = getDb();
    const body = z.object({ password: passwordSchema }).safeParse(req.body);
    if (!body.success) throw new HttpError(400, "bad_request", "Please enter your password.");
    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(res.locals.userId) as unknown as UserRow;
    const keys = throttleKeys(req, user.username);
    const now = Date.now();
    const wait = throttleWait(db, keys, now);
    if (wait > 0) return throttled(res, wait);
    if (!(await verifyPassword(body.data.password, user.password_hash))) {
      recordFailure(db, keys, now);
      logSecurityEvent(db, "reauth_failed", ctx(req, res));
      throw new HttpError(401, "reauth_failed", "That password is not correct.");
    }
    clearThrottle(db, keys);
    db.prepare("UPDATE sessions SET reauth_at = ? WHERE token_hash = ?").run(now, res.locals.sessionHash);
    logSecurityEvent(db, "reauth_ok", ctx(req, res));
    res.json({ ok: true, validForSeconds: REAUTH_WINDOW_MS / 1000 });
  });

  r.post("/password", loginLimit, async (req, res) => {
    const db = getDb();
    const body = z.object({ currentPassword: passwordSchema, newPassword: passwordSchema }).safeParse(req.body);
    if (!body.success) throw new HttpError(400, "bad_request", "Please fill in both passwords.");
    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(res.locals.userId) as unknown as UserRow;
    const keys = throttleKeys(req, user.username);
    const now = Date.now();
    const wait = throttleWait(db, keys, now);
    if (wait > 0) return throttled(res, wait);
    if (!(await verifyPassword(body.data.currentPassword, user.password_hash))) {
      recordFailure(db, keys, now);
      logSecurityEvent(db, "reauth_failed", ctx(req, res), { reason: "password_change" });
      throw new HttpError(401, "reauth_failed", "Your current password is not correct.");
    }
    const weak = policyError(body.data.newPassword, user.username);
    if (weak) throw weak;
    const hash = await hashPassword(body.data.newPassword);
    tx(db, () => {
      db.prepare("UPDATE users SET password_hash = ?, password_changed_at = ? WHERE id = ?").run(hash, now, user.id);
      db.prepare("DELETE FROM sessions WHERE user_id = ?").run(user.id);
    });
    createSession(db, req, res, user.id);
    logSecurityEvent(db, "password_change", ctx(req, res));
    res.json({ ok: true });
  });

  r.get("/sessions", (req, res) => {
    const db = getDb();
    const rows = db
      .prepare("SELECT token_hash, created_at, last_seen_at, ip, user_agent FROM sessions WHERE user_id = ? ORDER BY last_seen_at DESC LIMIT 100")
      .all(res.locals.userId) as { token_hash: string; created_at: number; last_seen_at: number; ip: string; user_agent: string }[];
    res.json({
      sessions: rows.map((s) => ({
        current: s.token_hash === res.locals.sessionHash,
        createdAt: s.created_at,
        lastSeenAt: s.last_seen_at,
        ip: s.ip,
        userAgent: s.user_agent,
      })),
    });
  });

  r.post("/logout-others", (req, res) => {
    const db = getDb();
    const result = db.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?").run(res.locals.userId, res.locals.sessionHash);
    logSecurityEvent(db, "logout_others", ctx(req, res), { count: Number(result.changes) });
    res.json({ ok: true, signedOut: Number(result.changes) });
  });

  // Codes are stored hashed, so "show" means: make a new set and show it once.
  r.post("/recovery-codes", requireRecentAuth, (req, res) => {
    const db = getDb();
    const codes = tx(db, () => generateRecoveryCodes(db, res.locals.userId));
    logSecurityEvent(db, "recovery_codes_regenerated", ctx(req, res));
    res.json({ recoveryCodes: codes });
  });

  r.get("/recovery-codes/status", (req, res) => {
    const db = getDb();
    const left = (db.prepare("SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ? AND used_at IS NULL").get(res.locals.userId) as { n: number }).n;
    res.json({ remaining: left });
  });

  return r;
}
