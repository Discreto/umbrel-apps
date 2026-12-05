import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { tx, type DB } from "../db.js";
import { newId, randomToken, sha256 } from "./crypto.js";
import { HttpError, ctx } from "./http.js";
import { logSecurityEvent } from "./log.js";
import { burnPasswordCheck, checkPasswordPolicy, hashPassword, PASSWORD_PROBLEM_TEXT, verifyPassword } from "./passwords.js";
import { rateLimit } from "./ratelimit.js";
import { ensureSsoSchema, readSsoConfig, SSO_SESSION_MS, ssoAdminRouter, ssoAuthRouter, ssoReady } from "./sso.js";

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
  { method: "POST", path: "/api/auth/signup" },
  { method: "POST", path: "/api/auth/owner-reset/start" },
  { method: "POST", path: "/api/auth/owner-reset/finish" },
  // Sign in with Pocket ID (security/sso.ts): each checks its own state cookie or ticket
  { method: "POST", path: "/api/auth/oidc/begin" },
  { method: "GET", path: "/api/auth/oidc/callback" },
  { method: "GET", path: "/api/auth/oidc/pending" },
  { method: "POST", path: "/api/auth/oidc/request" },
];

/** Shared by every app of the store (scripts/sync-ui-kit.mjs copies this file from cvmatcher).
 *  Roles: "admin" manages people and app-wide settings; "user" sees only their own data.
 *  Status: "pending" (asked for an account, waits for an admin), "active", "disabled". */
export type Role = "admin" | "user";
export type UserStatus = "pending" | "active" | "disabled";
export interface AuthOptions {
  /** The app's data folder. Turns on the owner reset (create a folder there to prove you own the server). */
  dataDir?: string;
  /** Runs inside the transaction that deletes a person (rows not covered by ON DELETE CASCADE). May return
   *  a clean-up that runs once the delete is committed (files on disk). */
  onDeleteUser?: (db: DB, userId: string) => (() => void) | void;
  /** The key that encrypts saved settings: turns on Sign in with Pocket ID (its client secret is stored with it). */
  settingsKey?: Buffer;
}
export const OWNER_RESET_MS = 30 * 60 * 1000;
const MAX_USERS = 50;
const MAX_PENDING = 20;
const OWNER_FOLDER = /^reset-[a-z0-9]{8}$/;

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
  role: Role;
  status: UserStatus;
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
function createSession(db: DB, req: Request, res: Response, userId: string, viaSso = false): void {
  ensureSsoSchema(db);
  const token = randomToken(32);
  const now = Date.now();
  db.prepare("INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, reauth_at, ip, user_agent, via_sso) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(
    sha256(token),
    userId,
    now,
    now,
    now,
    (req.ip ?? "unknown").slice(0, 64),
    (req.get("user-agent") ?? "").slice(0, 200),
    viaSso ? 1 : 0,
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
    ensureSsoSchema(db);
    const hash = sha256(token);
    const row = db
      .prepare("SELECT s.token_hash, s.user_id, s.created_at, s.last_seen_at, s.reauth_at, s.via_sso, u.role, u.status FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?")
      .get(hash) as (SessionRow & { via_sso: number; role: Role; status: UserStatus }) | undefined;
    if (!row) return next();
    const now = Date.now();
    // a disabled (or not yet approved) account loses its sessions at once [A07-3];
    // a Pocket ID session goes back through Pocket ID after 24 hours (someone removed there can't stay in)
    const absolute = row.via_sso ? SSO_SESSION_MS : ABSOLUTE_MS;
    if (row.status !== "active" || now - row.last_seen_at > IDLE_MS || now - row.created_at > absolute) {
      db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hash);
      clearSessionCookie(req, res);
      return next();
    }
    if (now - row.last_seen_at > 60_000) db.prepare("UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?").run(now, hash);
    res.locals.userId = row.user_id;
    res.locals.sessionHash = hash;
    res.locals.reauthAt = row.reauth_at;
    res.locals.role = row.role;
    next();
  };
}

/** Deny by default: every /api route needs a session unless on the public list [A01-1, A01-3]. */
export function requireSession(getDb: () => DB | undefined, alsoPublic?: (req: Request) => boolean) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.path.startsWith("/api/")) return next();
    if (PUBLIC_API_ROUTES.some((r) => r.method === req.method && r.path === req.path)) return next();
    // app-specific public routes (e.g. MyGallery's share links), which check their own token
    if (alsoPublic?.(req)) return next();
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

export const isAdmin = (res: Response) => res.locals.role === "admin";

/** Admin-only routes and settings that affect everyone [A01-1, A01-3]. */
export function requireAdmin(getDb: () => DB) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (isAdmin(res)) return next();
    logSecurityEvent(getDb(), "permission_denied", ctx(req, res), { method: req.method, route: req.path.slice(0, 100) });
    res.status(403).json({ error: "forbidden", message: "Only an admin can do this.", requestId: res.locals.requestId });
  };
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

const recoveryCodesLeft = (db: DB, userId: string) =>
  (db.prepare("SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ? AND used_at IS NULL").get(userId) as { n: number }).n;
const hasEverHadCodes = (db: DB, userId: string) => !!db.prepare("SELECT 1 FROM recovery_codes WHERE user_id = ? LIMIT 1").get(userId);

/** Account requests are open unless an admin closed them. */
export const signupOpen = (db: DB) => (db.prepare("SELECT value FROM settings WHERE key = 'signup_open'").get() as { value: string } | undefined)?.value !== "0";

const STATUS_MESSAGE: Record<Exclude<UserStatus, "active">, string> = {
  pending: "Your account request is waiting for an admin to approve it. Try again later.",
  disabled: "This account is turned off. Ask an admin to turn it back on.",
};
function notActive(status: UserStatus): HttpError {
  return new HttpError(403, status === "pending" ? "pending" : "disabled", STATUS_MESSAGE[status as Exclude<UserStatus, "active">]);
}

/** The folder name the server made, checked in the data folder. Never a path from a request [A01-6]. */
function ownerFolderExists(dataDir: string, name: string): boolean {
  if (!OWNER_FOLDER.test(name)) return false;
  try { return fs.statSync(path.join(dataDir, name)).isDirectory(); } catch { return false; }
}
function removeOwnerFolder(dataDir: string, name: string): void {
  if (!OWNER_FOLDER.test(name)) return;
  try { fs.rmdirSync(path.join(dataDir, name)); } catch { /* not empty: harmless, can be deleted in Files */ }
}

export function authRouter(getDb: () => DB, opts: AuthOptions = {}): Router {
  const r = Router();
  const ownerResets = new Map<string, { folder: string; username: string; expires: number }>(); // sha256(ticket) -> challenge
  const loginLimit = rateLimit("login", 20, 60_000);
  const recoverLimit = rateLimit("recover", 5, 15 * 60_000);
  const ownerLimit = rateLimit("owner-reset", 12, 15 * 60_000);
  r.use("/oidc", ssoAuthRouter(getDb, { cookie: COOKIE, settingsKey: opts.settingsKey, createSession, signupOpen, limits: { maxUsers: MAX_USERS, maxPending: MAX_PENDING } }));

  r.get("/status", (req, res) => {
    const db = getDb();
    const setupNeeded = userCount(db) === 0;
    ensureSsoSchema(db);
    let user: { username: string; displayName: string; role: Role; hasPassword: boolean; ssoLinked: boolean } | null = null;
    if (res.locals.userId) {
      const u = db
        .prepare("SELECT username, display_name, role, password_hash <> '' AS has_password, EXISTS (SELECT 1 FROM oidc_links l WHERE l.user_id = users.id) AS linked FROM users WHERE id = ?")
        .get(res.locals.userId) as { username: string; display_name: string; role: Role; has_password: number; linked: number } | undefined;
      if (u) user = { username: u.username, displayName: u.display_name, role: u.role, hasPassword: !!u.has_password, ssoLinked: !!u.linked };
    }
    const sso = !setupNeeded && !!opts.settingsKey && ssoReady(readSsoConfig(db, opts.settingsKey));
    res.json({ setupNeeded, authenticated: !!user, user, signupOpen: !setupNeeded && signupOpen(db), ownerReset: !!opts.dataDir, sso });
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
        "INSERT INTO users (id, username, display_name, password_hash, failed_in_row, locked, created_at, password_changed_at, role, status) VALUES (?, ?, ?, ?, 0, 0, ?, ?, 'admin', 'active')",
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
    db.prepare("UPDATE users SET failed_in_row = 0 WHERE id = ?").run(user.id);
    clearThrottle(db, keys);
    // Only someone who knows the password learns that the account waits for approval or is off.
    if (user.status !== "active") {
      logSecurityEvent(db, "login_failed", { ...ctx(req, res), userId: user.id }, { reason: user.status });
      throw notActive(user.status);
    }
    // Rotate: a fresh session at every login [A07-3].
    const old = res.locals.sessionHash as string | undefined;
    if (old) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(old);
    createSession(db, req, res, user.id);
    // First sign-in of an account an admin made or approved: its recovery codes, shown once [A07-7].
    const recoveryCodes = hasEverHadCodes(db, user.id) ? undefined : tx(db, () => generateRecoveryCodes(db, user.id));
    logSecurityEvent(db, "login_ok", { ...ctx(req, res), userId: user.id });
    res.json({ ok: true, recoveryCodes });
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
    if (user.status !== "active") throw notActive(user.status);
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
    const left = recoveryCodesLeft(db, user.id);
    logSecurityEvent(db, "recovery_used", { ...ctx(req, res), userId: user.id }, { remaining: left });
    res.json({ ok: true, recoveryCodesLeft: left });
  });

  /** Ask for an account. It can't sign in until an admin approves it. The answer is the same whether or not
   *  the username is taken, so the form can't be used to find out who has an account [A07-4]. */
  r.post("/signup", rateLimit("signup", 5, 15 * 60_000), async (req, res) => {
    const db = getDb();
    const body = z
      .object({ username: usernameSchema, displayName: z.string().trim().max(100).optional(), password: passwordSchema })
      .safeParse(req.body);
    if (!body.success) throw new HttpError(400, "bad_request", "Please check the form: " + body.error.issues.map((i) => i.message).join(" "));
    if (userCount(db) === 0) throw new HttpError(409, "setup_needed", "This app isn't set up yet. Create the first account instead.");
    if (!signupOpen(db)) throw new HttpError(403, "signup_closed", "This app isn't taking account requests. Ask an admin to make you an account.");
    const weak = policyError(body.data.password, body.data.username);
    if (weak) throw weak;
    const pending = (db.prepare("SELECT COUNT(*) AS n FROM users WHERE status = 'pending'").get() as { n: number }).n;
    if (pending >= MAX_PENDING || userCount(db) >= MAX_USERS) throw new HttpError(429, "too_many", "There are too many account requests waiting. Try again later.");
    const hash = await hashPassword(body.data.password);
    const now = Date.now();
    const id = newId();
    const created = tx(db, () => {
      if (db.prepare("SELECT 1 FROM users WHERE username = ?").get(body.data.username)) return false;
      db.prepare(
        "INSERT INTO users (id, username, display_name, password_hash, failed_in_row, locked, created_at, password_changed_at, role, status) VALUES (?, ?, ?, ?, 0, 0, ?, ?, 'user', 'pending')",
      ).run(id, body.data.username, body.data.displayName || body.data.username, hash, now, now);
      return true;
    });
    logSecurityEvent(db, "signup_requested", { ...ctx(req, res), userId: created ? id : null }, { duplicate: !created });
    res.status(202).json({ ok: true });
  });

  /** Owner reset, step 1: lost the password and the recovery codes. The server makes a folder name; whoever
   *  can create that folder in the app's data folder (Umbrel's Files app) controls the server [A07-7]. */
  r.post("/owner-reset/start", ownerLimit, (req, res) => {
    const db = getDb();
    if (!opts.dataDir) throw new HttpError(404, "not_found", "This reset isn't available here.");
    const body = z.object({ username: z.string().trim().min(1).max(64) }).safeParse(req.body);
    if (!body.success) throw new HttpError(400, "bad_request", "Enter the username of the account to reset.");
    const t = Date.now();
    for (const [k, v] of ownerResets) if (v.expires < t) ownerResets.delete(k);
    while (ownerResets.size >= 10) ownerResets.delete(ownerResets.keys().next().value!);
    const letters = "abcdefghjkmnpqrstuvwxyz23456789"; // no look-alikes (0/o, 1/l/i)
    let folder = "reset-";
    for (let i = 0; i < 8; i++) folder += letters[crypto.randomInt(letters.length)];
    const ticket = randomToken(32);
    ownerResets.set(sha256(ticket), { folder, username: body.data.username, expires: t + OWNER_RESET_MS });
    logSecurityEvent(db, "owner_reset_started", ctx(req, res));
    res.json({ folder, ticket, expiresInMinutes: OWNER_RESET_MS / 60_000 });
  });

  /** Owner reset, step 2: the folder exists → new password, unlocked and turned on, every device signed out,
   *  new recovery codes. Whether the username exists is only told once the folder proves server ownership. */
  r.post("/owner-reset/finish", ownerLimit, async (req, res) => {
    const db = getDb();
    const body = z.object({ ticket: z.string().min(1).max(100), newPassword: passwordSchema }).safeParse(req.body);
    const key = body.success ? sha256(body.data.ticket) : "";
    const pending = key ? ownerResets.get(key) : undefined;
    if (!opts.dataDir || !body.success || !pending || pending.expires < Date.now()) {
      logSecurityEvent(db, "recovery_failed", ctx(req, res), { reason: "owner_reset" });
      throw new HttpError(401, "reset_expired", "This reset has expired or isn't valid. Start again.");
    }
    if (!ownerFolderExists(opts.dataDir, pending.folder))
      throw new HttpError(409, "folder_missing", `The folder "${pending.folder}" isn't in the app's data folder yet. Create it, then try again.`);
    const user = db.prepare("SELECT * FROM users WHERE username = ?").get(pending.username) as UserRow | undefined;
    if (!user) {
      ownerResets.delete(key);
      removeOwnerFolder(opts.dataDir, pending.folder);
      throw new HttpError(404, "no_such_user", `There's no account called "${pending.username}". Start again with the right username.`);
    }
    const weak = policyError(body.data.newPassword, user.username);
    if (weak) throw weak;
    ownerResets.delete(key);
    const hash = await hashPassword(body.data.newPassword);
    const now = Date.now();
    const codes = tx(db, () => {
      db.prepare("UPDATE users SET password_hash = ?, password_changed_at = ?, failed_in_row = 0, locked = 0, status = 'active' WHERE id = ?").run(hash, now, user.id);
      db.prepare("DELETE FROM sessions WHERE user_id = ?").run(user.id);
      return generateRecoveryCodes(db, user.id);
    });
    clearThrottle(db, throttleKeys(req, user.username));
    createSession(db, req, res, user.id);
    removeOwnerFolder(opts.dataDir, pending.folder);
    logSecurityEvent(db, "password_reset_by_owner", { ...ctx(req, res), userId: user.id });
    res.json({ ok: true, username: user.username, recoveryCodes: codes });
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
    res.json({ remaining: recoveryCodesLeft(db, res.locals.userId) });
  });

  return r;
}

interface PersonRow { id: string; username: string; display_name: string; role: Role; status: UserStatus; locked: number; created_at: number; last_seen: number | null; sso?: number }
const personView = (p: PersonRow) => ({
  id: p.id, username: p.username, displayName: p.display_name, role: p.role, status: p.status, locked: !!p.locked, createdAt: p.created_at, lastSeenAt: p.last_seen, sso: !!p.sso,
});
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** People on this app, for admins: approve or turn down account requests, add people, change roles, turn
 *  accounts off and on, set a new password, remove. Mounted at /api/admin. Critical changes need the password
 *  confirmed in the last 5 minutes [A06-4]; nobody can lock out the last admin. */
export function usersRouter(getDb: () => DB, opts: AuthOptions = {}): Router {
  const r = Router();
  r.use(requireAdmin(getDb));
  r.use(ssoAdminRouter(getDb, { settingsKey: opts.settingsKey, requireRecentAuth }));
  const recent = (res: Response) => { const at = res.locals.reauthAt as number | undefined; return !!at && Date.now() - at <= REAUTH_WINDOW_MS; };
  const needRecent = (res: Response) => { if (!recent(res)) throw new HttpError(401, "reauth", "Please confirm your password to continue."); };
  const person = (db: DB, id: string) => {
    if (!ID.test(id)) throw new HttpError(404, "not_found", "Not found.");
    const p = db.prepare("SELECT id, username, display_name, role, status, locked, created_at, NULL AS last_seen FROM users WHERE id = ?").get(id) as PersonRow | undefined;
    if (!p) throw new HttpError(404, "not_found", "Not found.");
    return p;
  };
  const otherActiveAdmins = (db: DB, id: string) =>
    (db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND status = 'active' AND id <> ?").get(id) as { n: number }).n;

  r.get("/users", (_req, res) => {
    ensureSsoSchema(getDb());
    const rows = getDb()
      .prepare(
        `SELECT u.id, u.username, u.display_name, u.role, u.status, u.locked, u.created_at, (SELECT MAX(last_seen_at) FROM sessions s WHERE s.user_id = u.id) AS last_seen,
           EXISTS (SELECT 1 FROM oidc_links l WHERE l.user_id = u.id) AS sso
         FROM users u ORDER BY CASE u.status WHEN 'pending' THEN 0 ELSE 1 END, u.created_at LIMIT ${MAX_USERS + MAX_PENDING}`,
      )
      .all() as unknown as PersonRow[];
    res.json({ users: rows.map(personView), signupOpen: signupOpen(getDb()), me: res.locals.userId });
  });

  r.post("/users", requireRecentAuth, async (req, res) => {
    const db = getDb();
    const b = z
      .object({ username: usernameSchema, displayName: z.string().trim().max(100).optional(), password: passwordSchema, role: z.enum(["admin", "user"]).default("user") })
      .strict()
      .safeParse(req.body);
    if (!b.success) throw new HttpError(400, "bad_request", "Please check the form: " + b.error.issues.map((i) => i.message).join(" "));
    if (userCount(db) >= MAX_USERS) throw new HttpError(400, "bad_request", `This app holds up to ${MAX_USERS} people.`);
    const weak = policyError(b.data.password, b.data.username);
    if (weak) throw weak;
    const hash = await hashPassword(b.data.password);
    const id = newId();
    const now = Date.now();
    tx(db, () => {
      if (db.prepare("SELECT 1 FROM users WHERE username = ?").get(b.data.username)) throw new HttpError(409, "taken", "That username is taken.");
      db.prepare(
        "INSERT INTO users (id, username, display_name, password_hash, failed_in_row, locked, created_at, password_changed_at, role, status) VALUES (?, ?, ?, ?, 0, 0, ?, ?, ?, 'active')",
      ).run(id, b.data.username, b.data.displayName || b.data.username, hash, now, now, b.data.role);
    });
    logSecurityEvent(db, "user_created", ctx(req, res), { targetUserId: id, role: b.data.role });
    res.status(201).json({ user: personView({ ...person(db, id), last_seen: null }) });
  });

  /** Approve (status "active"), turn off ("disabled") or on, or change the role. */
  r.patch("/users/:id", (req, res) => {
    const db = getDb();
    const p = person(db, String(req.params.id));
    const b = z.object({ role: z.enum(["admin", "user"]).optional(), status: z.enum(["active", "disabled"]).optional() }).strict().safeParse(req.body);
    if (!b.success || (b.data.role === undefined && b.data.status === undefined)) throw new HttpError(400, "bad_request", "Nothing to change.");
    const approving = p.status === "pending" && b.data.status === "active" && (b.data.role === undefined || b.data.role === "user");
    if (!approving) needRecent(res); // approving a request is routine; anything else changes someone's access
    if (p.id === res.locals.userId) throw new HttpError(400, "bad_request", "You can't change your own role or turn off your own account.");
    const losesAdmin = p.role === "admin" && p.status === "active" && (b.data.role === "user" || b.data.status === "disabled");
    if (losesAdmin && otherActiveAdmins(db, p.id) === 0) throw new HttpError(400, "bad_request", "There must always be at least one admin.");
    tx(db, () => {
      db.prepare("UPDATE users SET role = ?, status = ? WHERE id = ?").run(b.data.role ?? p.role, b.data.status ?? p.status, p.id);
      // a change of rights starts fresh sessions [A07-3]
      if (b.data.role !== undefined && b.data.role !== p.role) db.prepare("DELETE FROM sessions WHERE user_id = ?").run(p.id);
      if (b.data.status === "disabled") db.prepare("DELETE FROM sessions WHERE user_id = ?").run(p.id);
    });
    logSecurityEvent(db, approving ? "user_approved" : "user_changed", ctx(req, res), { targetUserId: p.id, role: b.data.role ?? p.role, status: b.data.status ?? p.status });
    res.json({ user: personView({ ...person(db, p.id), last_seen: null }) });
  });

  /** A new password for someone who lost theirs (and their codes): unlocks the account, signs it out everywhere. */
  r.post("/users/:id/password", requireRecentAuth, async (req, res) => {
    const db = getDb();
    const p = person(db, String(req.params.id));
    const b = z.object({ newPassword: passwordSchema }).strict().safeParse(req.body);
    if (!b.success) throw new HttpError(400, "bad_request", "Enter the new password.");
    const weak = policyError(b.data.newPassword, p.username);
    if (weak) throw weak;
    const hash = await hashPassword(b.data.newPassword);
    tx(db, () => {
      db.prepare("UPDATE users SET password_hash = ?, password_changed_at = ?, failed_in_row = 0, locked = 0 WHERE id = ?").run(hash, Date.now(), p.id);
      db.prepare("DELETE FROM sessions WHERE user_id = ?").run(p.id);
    });
    logSecurityEvent(db, "password_reset_by_admin", ctx(req, res), { targetUserId: p.id });
    res.json({ ok: true });
  });

  /** Removes the person and everything that is theirs. Turning down a request needs no password; removing an account does. */
  r.delete("/users/:id", (req, res) => {
    const db = getDb();
    const p = person(db, String(req.params.id));
    if (p.status !== "pending") needRecent(res);
    if (p.id === res.locals.userId) throw new HttpError(400, "bad_request", "You can't remove yourself.");
    if (p.role === "admin" && p.status === "active" && otherActiveAdmins(db, p.id) === 0) throw new HttpError(400, "bad_request", "There must always be at least one admin.");
    const cleanUp = tx(db, () => {
      const after = opts.onDeleteUser?.(db, p.id);
      db.prepare("DELETE FROM users WHERE id = ?").run(p.id);
      return after;
    });
    cleanUp?.();
    logSecurityEvent(db, p.status === "pending" ? "user_rejected" : "user_deleted", ctx(req, res), { targetUserId: p.id });
    res.json({ ok: true });
  });

  r.put("/signup", (req, res) => {
    const db = getDb();
    const b = z.object({ open: z.boolean() }).strict().safeParse(req.body);
    if (!b.success) throw new HttpError(400, "bad_request", "Send open: true or false.");
    db.prepare("INSERT INTO settings (key, value, encrypted) VALUES ('signup_open', ?, 0) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(b.data.open ? "1" : "0");
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["signup_open"], open: b.data.open });
    res.json({ signupOpen: b.data.open });
  });

  return r;
}

