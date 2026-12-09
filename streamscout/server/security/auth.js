"use strict";
// The app's own login: setup, sessions, lockout, recovery codes, re-authentication [U-06, A07-*, A04-3].
// Several people (2.12): account requests an admin approves, admin and regular users, managing people, and
// the owner reset (a folder made in the data folder proves you own the server) [A01, A07-7].

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const HttpError = require("./http").HttpError;
const _passwords = require("./passwords");
const hashPassword = _passwords.hashPassword;
const verifyPassword = _passwords.verifyPassword;
const dummyVerify = _passwords.dummyVerify;
const checkPolicy = _passwords.checkPolicy;
const _crypto = require("./crypto");
const randomToken = _crypto.randomToken;
const sha256 = _crypto.sha256;
const makeFailureTracker = require("./ratelimit").makeFailureTracker;
const transaction = require("../db").transaction;

const COOKIE = "ss_session";
const IDLE_MS = 12 * 3600_000;
const ABSOLUTE_MS = 30 * 24 * 3600_000;
const SSO_ABSOLUTE_MS = 24 * 3600_000; // a Pocket ID session goes back through Pocket ID after a day (security/sso.js)
const REAUTH_MS = 5 * 60_000;
const TOUCH_MS = 60_000;
const ACCOUNT_FREE_TRIES = 5, ACCOUNT_LOCK_AT = 10, BASE_DELAY = 60_000, MAX_DELAY = 15 * 60_000;
const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const GENERIC_LOGIN = "Wrong username or password.";
const GENERIC_WAIT = "Too many attempts. Wait a few minutes and try again, or use a recovery code.";
const MAX_USERS = 50, MAX_PENDING = 20;
const OWNER_RESET_MS = 30 * 60_000;
const OWNER_FOLDER = /^reset-[a-z2-9]{8}$/;
const STATUS_MESSAGE = {
  pending: "Your account request is waiting for an admin to approve it. Try again later.",
  disabled: "This account is turned off. Ask an admin to turn it back on.",
};
const NAME_RULE_TEXT = "Username: 3–32 characters, using a–z, 0–9, dot, dash or underscore.";

/** The folder name the server made, checked in the data folder. Never a path from a request [A01-6]. */
function ownerFolderExists(dataDir, name) {
  if (!dataDir || !OWNER_FOLDER.test(name)) return false;
  try { return fs.statSync(path.join(dataDir, name)).isDirectory(); } catch { return false; }
}
function removeOwnerFolder(dataDir, name) {
  if (!dataDir || !OWNER_FOLDER.test(name)) return;
  try { fs.rmdirSync(path.join(dataDir, name)); } catch { /* not empty: harmless, can be deleted in Files */ }
}

function parseCookies(header) {
  const out = new Map();
  for (const part of String(header || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out.set(part.slice(0, i).trim(), part.slice(i + 1).trim());
  }
  return out;
}

function sessionCookie(token, https) {
  return `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${ABSOLUTE_MS / 1000}${https ? "; Secure" : ""}`;
}
function clearCookie(https) {
  return `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${https ? "; Secure" : ""}`;
}

function newRecoveryCode() {
  const bytes = crypto.randomBytes(17); // 136 bits, 26 symbols used (130 bits)
  let bits = 0, value = 0, out = "";
  for (const b of bytes) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5 && out.length < 26) { out += CROCKFORD[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  return out.match(/.{1,5}/g).join("-");
}
const normalizeCode = (c) => String(c || "").toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");

function validUsername(u) {
  if (typeof u !== "string") return null;
  const n = u.trim().toLowerCase();
  return USERNAME_RE.test(n) ? n : null;
}

function makeAuth({ db, logger, dataDir = null }) {
  const ownerResets = new Map(); // sha256(ticket) -> { folder, username, expires }
  const ipFailures = makeFailureTracker({ freeTries: ACCOUNT_FREE_TRIES, baseMs: BASE_DELAY, maxMs: MAX_DELAY });
  // Failures for usernames that don't exist, so they behave exactly like real accounts (no enumeration).
  const ghostFailures = makeFailureTracker({ freeTries: ACCOUNT_FREE_TRIES, baseMs: BASE_DELAY, maxMs: MAX_DELAY });

  const q = {
    userCount: db.prepare("SELECT COUNT(*) AS n FROM users"),
    userByName: db.prepare("SELECT * FROM users WHERE username = ?"),
    userById: db.prepare("SELECT * FROM users WHERE id = ?"),
    insertUser: db.prepare("INSERT INTO users (username, password_hash, created_at, password_changed_at, role, status) VALUES (?, ?, ?, ?, ?, ?)"),
    pendingCount: db.prepare("SELECT COUNT(*) AS n FROM users WHERE status = 'pending'"),
    activeAdmins: db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND status = 'active' AND id != ?"),
    setRoleStatus: db.prepare("UPDATE users SET role = ?, status = ? WHERE id = ?"),
    deleteUser: db.prepare("DELETE FROM users WHERE id = ?"),
    listUsers: db.prepare("SELECT u.id, u.username, u.role, u.status, u.locked, u.delay_until, u.created_at, (SELECT MAX(last_seen_at) FROM sessions s WHERE s.user_id = u.id) AS last_seen, EXISTS (SELECT 1 FROM oidc_links l WHERE l.user_id = u.id) AS sso FROM users u ORDER BY u.id"),
    linked: db.prepare("SELECT 1 FROM oidc_links WHERE user_id = ? LIMIT 1"),
    codesEver: db.prepare("SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ?"),
    getSetting: db.prepare("SELECT value FROM settings WHERE key = ?"),
    putSetting: db.prepare("INSERT INTO settings (key, value, encrypted) VALUES (?, ?, 0) ON CONFLICT(key) DO UPDATE SET value = excluded.value, encrypted = 0"),
    setFailures: db.prepare("UPDATE users SET failed_count = ?, delay_until = ?, locked = ? WHERE id = ?"),
    setPassword: db.prepare("UPDATE users SET password_hash = ?, password_changed_at = ?, failed_count = 0, delay_until = 0, locked = 0 WHERE id = ?"),
    insertSession: db.prepare("INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, reauth_at, ip, user_agent, via_sso) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"),
    sessionByHash: db.prepare("SELECT * FROM sessions WHERE token_hash = ?"),
    touchSession: db.prepare("UPDATE sessions SET last_seen_at = ? WHERE id = ?"),
    setReauth: db.prepare("UPDATE sessions SET reauth_at = ? WHERE id = ?"),
    deleteSession: db.prepare("DELETE FROM sessions WHERE id = ?"),
    deleteUserSessions: db.prepare("DELETE FROM sessions WHERE user_id = ?"),
    deleteOtherSessions: db.prepare("DELETE FROM sessions WHERE user_id = ? AND id != ?"),
    listSessions: db.prepare("SELECT id, created_at, last_seen_at, ip, user_agent FROM sessions WHERE user_id = ? ORDER BY last_seen_at DESC LIMIT 100"),
    sessionOfUser: db.prepare("SELECT id FROM sessions WHERE id = ? AND user_id = ?"),
    deleteCodes: db.prepare("DELETE FROM recovery_codes WHERE user_id = ?"),
    insertCode: db.prepare("INSERT INTO recovery_codes (user_id, code_hash) VALUES (?, ?)"),
    codeByHash: db.prepare("SELECT * FROM recovery_codes WHERE user_id = ? AND code_hash = ? AND used_at IS NULL"),
    useCode: db.prepare("UPDATE recovery_codes SET used_at = ? WHERE id = ? AND used_at IS NULL"),
    codesLeft: db.prepare("SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ? AND used_at IS NULL"),
  };

  const ctx = (req, userId = null, detail = {}) => ({ ip: req.ip, requestId: req.id, userId, detail });

  function issueSession(userId, req, viaSso = false) {
    const token = randomToken(32);
    const now = Date.now();
    q.insertSession.run(sha256(token), userId, now, now, now, req.ip, String(req.headers["user-agent"] || "").slice(0, 200), viaSso ? 1 : 0);
    return sessionCookie(token, req.isHttps);
  }

  function writeCodes(userId) {
    q.deleteCodes.run(userId);
    const codes = Array.from({ length: 10 }, newRecoveryCode);
    for (const c of codes) q.insertCode.run(userId, sha256(normalizeCode(c)));
    return codes;
  }

  // Records a failed password for an account; returns true if this failure locked it.
  function recordAccountFailure(user) {
    const n = user.failed_count + 1;
    const locked = n >= ACCOUNT_LOCK_AT ? 1 : 0;
    const delay = n >= ACCOUNT_FREE_TRIES ? Math.min(MAX_DELAY, BASE_DELAY * 2 ** (n - ACCOUNT_FREE_TRIES)) : 0;
    q.setFailures.run(n, delay ? Date.now() + delay : 0, locked, user.id);
    return locked && !user.locked;
  }

  const signupOpen = () => (q.getSetting.get("signup_open")?.value ?? "1") !== "0"; // open unless an admin closed it
  const userPublic = (u) => ({ id: u.id, username: u.username, role: u.role });

  function requireAdmin(req, session) {
    if (session && session.role === "admin") return;
    logger.security("permission_denied", ctx(req, session ? session.userId : null, { path: req.pathname }));
    throw new HttpError(403, "Only an admin can do this.", "forbidden");
  }
  const idOf = (raw) => { const n = Number(raw); if (!Number.isInteger(n) || n < 1) throw new HttpError(400, "Invalid person."); return n; };
  const personOrNotFound = (id) => { const u = q.userById.get(id); if (!u) throw new HttpError(404, "Not found."); return u; };

  function waitError(seconds) {
    const e = new HttpError(429, GENERIC_WAIT, "wait");
    e.retryAfter = Math.max(1, seconds);
    return e;
  }

  return {
    COOKIE,
    clearCookie,
    // for security/sso.js
    issueSession,
    signupOpen,

    status(session, sso = false) {
      const setupDone = q.userCount.get().n > 0;
      const user = session ? q.userById.get(session.userId) : null;
      const pub = user ? { ...userPublic(user), hasPassword: Boolean(user.password_hash), ssoLinked: Boolean(q.linked.get(user.id)) } : null;
      return { setupDone, signedIn: Boolean(session), user: pub, signupOpen: setupDone && signupOpen(), ownerReset: Boolean(dataDir), sso: setupDone && sso };
    },

    async setup(req, body) {
      const username = validUsername(body.username);
      if (!username) throw new HttpError(400, "Username: 3–32 characters, using a–z, 0–9, dot, dash or underscore.");
      const problem = checkPolicy(body.password, username);
      if (problem) throw new HttpError(400, problem);
      if (q.userCount.get().n > 0) throw new HttpError(403, "Setup is already done.");
      const hash = await hashPassword(body.password);
      // Re-check inside the transaction so two parallel setups can't both succeed.
      const { userId, codes, cookie } = transaction(db, () => {
        if (q.userCount.get().n > 0) throw new HttpError(403, "Setup is already done.");
        const now = Date.now();
        const id = Number(q.insertUser.run(username, hash, now, now, "admin", "active").lastInsertRowid);
        return { userId: id, codes: writeCodes(id), cookie: issueSession(id, req) };
      });
      logger.security("setup", ctx(req, userId));
      return { cookie, recoveryCodes: codes };
    },

    async login(req, body) {
      const ipWait = ipFailures.waitSeconds(req.ip);
      if (ipWait) { logger.security("rate_limited", ctx(req, null, { what: "login" })); throw waitError(ipWait); }
      const username = validUsername(body.username);
      const password = typeof body.password === "string" ? body.password.slice(0, 1024) : "";
      const user = username ? q.userByName.get(username) : null;

      if (!user) {
        const key = `ghost:${username || "?"}`;
        const w = ghostFailures.waitSeconds(key);
        if (w) throw waitError(w);
        await dummyVerify(password);
        ghostFailures.fail(key); ipFailures.fail(req.ip);
        logger.security("login_failed", ctx(req, null, { reason: "credentials" }));
        throw new HttpError(401, GENERIC_LOGIN);
      }
      if (user.locked) { await dummyVerify(password); throw waitError(MAX_DELAY / 1000); }
      if (user.delay_until > Date.now()) throw waitError(Math.ceil((user.delay_until - Date.now()) / 1000));

      if (!(await verifyPassword(password, user.password_hash))) {
        ipFailures.fail(req.ip);
        const lockedNow = recordAccountFailure(user);
        logger.security("login_failed", ctx(req, user.id, { reason: "credentials" }));
        if (lockedNow) logger.security("lockout", ctx(req, user.id));
        throw new HttpError(401, GENERIC_LOGIN);
      }
      ipFailures.succeed(req.ip);
      q.setFailures.run(0, 0, 0, user.id);
      // waiting for approval or turned off: only someone with the right password learns that [A07-4]
      if (user.status !== "active") {
        logger.security("login_failed", ctx(req, user.id, { reason: user.status }));
        throw new HttpError(403, STATUS_MESSAGE[user.status] || STATUS_MESSAGE.disabled, user.status === "pending" ? "pending" : "disabled");
      }
      const { cookie, codes } = transaction(db, () => ({
        cookie: issueSession(user.id, req), // always a fresh session at login (rotation)
        // the first sign-in of someone an admin added or approved: their own recovery codes
        codes: q.codesEver.get(user.id).n === 0 ? writeCodes(user.id) : null,
      }));
      logger.security("login_ok", ctx(req, user.id));
      return { cookie, recoveryCodes: codes };
    },

    // Returns the session for the request's cookie, or null. Expired sessions are deleted.
    loadSession(req) {
      const token = parseCookies(req.headers.cookie).get(COOKIE);
      if (!token || token.length > 100) return null;
      const s = q.sessionByHash.get(sha256(token));
      if (!s) return null;
      const now = Date.now();
      if (now - s.last_seen_at > IDLE_MS || now - s.created_at > (s.via_sso ? SSO_ABSOLUTE_MS : ABSOLUTE_MS)) { q.deleteSession.run(s.id); return null; }
      if (now - s.last_seen_at > TOUCH_MS) q.touchSession.run(now, s.id);
      const user = q.userById.get(s.user_id);
      if (!user) return null;
      // turned off (or back to waiting) since: every session of theirs ends [A07-3]
      if (user.status !== "active") { q.deleteUserSessions.run(user.id); return null; }
      return { id: s.id, userId: s.user_id, username: user.username, role: user.role, reauthAt: s.reauth_at, createdAt: s.created_at };
    },

    logout(req, session) {
      if (session) {
        q.deleteSession.run(session.id);
        logger.security("logout", ctx(req, session.userId));
      }
    },

    async recover(req, body) {
      const ipWait = ipFailures.waitSeconds(`recover:${req.ip}`);
      if (ipWait) { logger.security("rate_limited", ctx(req, null, { what: "recover" })); throw waitError(ipWait); }
      const username = validUsername(body.username);
      const user = username ? q.userByName.get(username) : null;
      const codeHash = sha256(normalizeCode(body.code));
      const row = user ? q.codeByHash.get(user.id, codeHash) : null;
      if (!row) {
        ipFailures.fail(`recover:${req.ip}`);
        logger.security("recovery_failed", ctx(req, user ? user.id : null));
        throw new HttpError(401, "That username and recovery code don't match an unused code.");
      }
      const problem = checkPolicy(body.newPassword, user.username);
      if (problem) throw new HttpError(400, problem);
      const hash = await hashPassword(body.newPassword);
      const cookie = transaction(db, () => {
        if (q.useCode.run(Date.now(), row.id).changes !== 1) throw new HttpError(401, "That recovery code was just used.");
        q.setPassword.run(hash, Date.now(), user.id);
        q.deleteUserSessions.run(user.id);
        return issueSession(user.id, req);
      });
      ipFailures.succeed(`recover:${req.ip}`);
      logger.security("recovery_code_used", ctx(req, user.id, { remaining: q.codesLeft.get(user.id).n }));
      return { cookie, codesLeft: q.codesLeft.get(user.id).n };
    },

    async reauth(req, session, body) {
      const user = q.userById.get(session.userId);
      if (user.delay_until > Date.now()) throw waitError(Math.ceil((user.delay_until - Date.now()) / 1000));
      const password = typeof body.password === "string" ? body.password.slice(0, 1024) : "";
      if (!(await verifyPassword(password, user.password_hash))) {
        const lockedNow = recordAccountFailure(user);
        logger.security("reauth_failed", ctx(req, user.id));
        if (lockedNow) { logger.security("lockout", ctx(req, user.id)); q.deleteUserSessions.run(user.id); }
        throw new HttpError(401, "Wrong password.");
      }
      q.setFailures.run(0, 0, 0, user.id);
      q.setReauth.run(Date.now(), session.id);
      logger.security("reauth_ok", ctx(req, user.id));
      return { ok: true, validForSeconds: REAUTH_MS / 1000 };
    },

    requireRecentReauth(session) {
      if (!session || Date.now() - session.reauthAt > REAUTH_MS) throw new HttpError(401, "Confirm your password to continue.", "reauth");
    },

    async changePassword(req, session, body) {
      this.requireRecentReauth(session);
      const problem = checkPolicy(body.newPassword, session.username);
      if (problem) throw new HttpError(400, problem);
      const hash = await hashPassword(body.newPassword);
      const cookie = transaction(db, () => {
        q.setPassword.run(hash, Date.now(), session.userId);
        q.deleteUserSessions.run(session.userId); // every session, including this one, is replaced
        return issueSession(session.userId, req);
      });
      logger.security("password_change", ctx(req, session.userId));
      return { cookie };
    },

    regenerateCodes(req, session) {
      this.requireRecentReauth(session);
      const codes = transaction(db, () => writeCodes(session.userId));
      logger.security("recovery_codes_regenerated", ctx(req, session.userId));
      return { recoveryCodes: codes };
    },

    codesLeft(session) { return q.codesLeft.get(session.userId).n; },

    listSessions(session) {
      return q.listSessions.all(session.userId).map((s) => ({
        id: s.id, createdAt: s.created_at, lastSeenAt: s.last_seen_at, ip: s.ip,
        device: s.user_agent.slice(0, 120), current: s.id === session.id,
      }));
    },

    revokeSession(req, session, id) {
      if (!Number.isInteger(id) || id < 1) throw new HttpError(400, "Invalid session ID.");
      if (!q.sessionOfUser.get(id, session.userId)) throw new HttpError(404, "Session not found.");
      q.deleteSession.run(id);
      logger.security("session_revoked", ctx(req, session.userId, { sessionId: id }));
    },

    revokeOthers(req, session) {
      const n = q.deleteOtherSessions.run(session.userId, session.id).changes;
      logger.security("sessions_revoked", ctx(req, session.userId, { count: n }));
      return { signedOut: n };
    },

    // ---- account requests and the owner reset (public, rate limited in app.js)

    /** Ask for an account; it can't sign in until an admin approves it. Same answer whether or not the name
     *  is taken, so the form can't be used to find out who has an account [A07-4]. */
    async signup(req, body) {
      const username = validUsername(body.username);
      if (!username) throw new HttpError(400, NAME_RULE_TEXT);
      if (q.userCount.get().n === 0) throw new HttpError(409, "This app isn't set up yet. Create the first account instead.");
      if (!signupOpen()) throw new HttpError(403, "This app isn't taking account requests. Ask an admin to make you an account.", "signup_closed");
      const problem = checkPolicy(body.password, username);
      if (problem) throw new HttpError(400, problem);
      if (q.pendingCount.get().n >= MAX_PENDING || q.userCount.get().n >= MAX_USERS) throw new HttpError(429, "There are too many account requests waiting. Try again later.");
      const hash = await hashPassword(body.password);
      const now = Date.now();
      const id = transaction(db, () => (q.userByName.get(username) ? null : Number(q.insertUser.run(username, hash, now, now, "user", "pending").lastInsertRowid)));
      logger.security("signup_requested", ctx(req, id, { duplicate: id === null }));
      return { ok: true };
    },

    /** Owner reset, step 1: the server makes a folder name; whoever can create that folder in the app's data
     *  folder (Umbrel's Files app) controls the server [A07-7]. */
    ownerResetStart(req, body) {
      if (!dataDir) throw new HttpError(404, "Not found.");
      const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
      if (!username || username.length > 64) throw new HttpError(400, "Enter the username of the account to reset.");
      const t = Date.now();
      for (const [k, v] of ownerResets) if (v.expires < t) ownerResets.delete(k);
      while (ownerResets.size >= 10) ownerResets.delete(ownerResets.keys().next().value);
      const letters = "abcdefghjkmnpqrstuvwxyz23456789"; // no look-alikes (0/o, 1/l/i)
      let folder = "reset-";
      for (let i = 0; i < 8; i++) folder += letters[crypto.randomInt(letters.length)];
      const ticket = randomToken(32);
      ownerResets.set(sha256(ticket), { folder, username, expires: t + OWNER_RESET_MS });
      logger.security("owner_reset_started", ctx(req));
      return { folder, ticket, expiresInMinutes: OWNER_RESET_MS / 60_000 };
    },

    /** Owner reset, step 2: the folder exists → new password, unlocked and turned on, every device signed out,
     *  new recovery codes. Whether the username exists is only told once the folder proves server ownership. */
    async ownerResetFinish(req, body) {
      const ticket = typeof body.ticket === "string" && body.ticket.length <= 100 ? body.ticket : "";
      const key = ticket ? sha256(ticket) : "";
      const pending = key ? ownerResets.get(key) : undefined;
      if (!dataDir || !pending || pending.expires < Date.now()) {
        logger.security("recovery_failed", ctx(req, null, { reason: "owner_reset" }));
        throw new HttpError(401, "This reset has expired or isn't valid. Start again.", "reset_expired");
      }
      if (!ownerFolderExists(dataDir, pending.folder)) throw new HttpError(409, `The folder "${pending.folder}" isn't in the app's data folder yet. Create it, then try again.`);
      const user = q.userByName.get(pending.username);
      if (!user) {
        ownerResets.delete(key);
        removeOwnerFolder(dataDir, pending.folder);
        throw new HttpError(404, `There's no account called "${pending.username}". Start again with the right username.`);
      }
      const problem = checkPolicy(body.newPassword, user.username);
      if (problem) throw new HttpError(400, problem);
      ownerResets.delete(key);
      const hash = await hashPassword(body.newPassword);
      const { cookie, codes } = transaction(db, () => {
        q.setPassword.run(hash, Date.now(), user.id);
        q.setRoleStatus.run(user.role, "active", user.id);
        q.deleteUserSessions.run(user.id);
        return { codes: writeCodes(user.id), cookie: issueSession(user.id, req) };
      });
      removeOwnerFolder(dataDir, pending.folder);
      logger.security("password_reset_by_owner", ctx(req, user.id));
      return { cookie, username: user.username, recoveryCodes: codes };
    },

    // ---- people (admins only; app.js routes /api/admin/*)

    requireAdmin,

    listUsers(req, session) {
      requireAdmin(req, session);
      const now = Date.now();
      const users = q.listUsers.all().map((u) => ({ id: u.id, username: u.username, role: u.role, status: u.status, locked: Boolean(u.locked) || u.delay_until > now,
        createdAt: u.created_at, lastSeenAt: u.last_seen ?? null, sso: Boolean(u.sso) }));
      return { users, signupOpen: signupOpen(), me: session.userId };
    },

    async addUser(req, session, body) {
      requireAdmin(req, session);
      this.requireRecentReauth(session);
      const username = validUsername(body.username);
      if (!username) throw new HttpError(400, NAME_RULE_TEXT);
      const role = body.role === undefined || body.role === "user" ? "user" : body.role === "admin" ? "admin" : null;
      if (!role) throw new HttpError(400, "Role: admin or user.");
      const problem = checkPolicy(body.password, username);
      if (problem) throw new HttpError(400, problem);
      if (q.userCount.get().n >= MAX_USERS) throw new HttpError(409, `This app holds up to ${MAX_USERS} people.`);
      if (q.userByName.get(username)) throw new HttpError(409, "That username is taken.");
      const hash = await hashPassword(body.password);
      const now = Date.now();
      const id = Number(q.insertUser.run(username, hash, now, now, role, "active").lastInsertRowid);
      logger.security("user_created", ctx(req, session.userId, { personId: id, role }));
      return { user: { id, username, role, status: "active" } };
    },

    changeUser(req, session, rawId, body) {
      requireAdmin(req, session);
      const user = personOrNotFound(idOf(rawId));
      const keys = Object.keys(body || {});
      const role = body.role === undefined ? undefined : body.role === "admin" || body.role === "user" ? body.role : null;
      const status = body.status === undefined ? undefined : body.status === "active" || body.status === "disabled" ? body.status : null;
      if (role === null || status === null || keys.some((k) => k !== "role" && k !== "status")) throw new HttpError(400, "Send role (admin or user) and/or status (active or disabled).");
      if (role === undefined && status === undefined) throw new HttpError(400, "Nothing to change.");
      if (user.id === session.userId) throw new HttpError(409, "You can't change your own role or turn off your own account.");
      const approving = user.status === "pending" && status === "active" && (role === undefined || role === user.role);
      // approving a request is routine; anything else that changes someone's access needs your password again
      if (!approving) this.requireRecentReauth(session);
      const next = { role: role ?? user.role, status: status ?? user.status };
      const losesAdmin = user.role === "admin" && user.status === "active" && (next.role !== "admin" || next.status !== "active");
      if (losesAdmin && q.activeAdmins.get(user.id).n === 0) throw new HttpError(409, "There must always be at least one admin.");
      transaction(db, () => {
        q.setRoleStatus.run(next.role, next.status, user.id);
        if (next.role !== user.role || next.status !== "active") q.deleteUserSessions.run(user.id); // new rights take effect at once
      });
      if (approving) logger.security("user_approved", ctx(req, session.userId, { personId: user.id }));
      else logger.security("user_changed", ctx(req, session.userId, { personId: user.id, role: next.role, status: next.status }));
      return { ok: true };
    },

    async setUserPassword(req, session, rawId, body) {
      requireAdmin(req, session);
      this.requireRecentReauth(session);
      const user = personOrNotFound(idOf(rawId));
      const problem = checkPolicy(body.newPassword, user.username);
      if (problem) throw new HttpError(400, problem);
      const hash = await hashPassword(body.newPassword);
      transaction(db, () => { q.setPassword.run(hash, Date.now(), user.id); q.deleteUserSessions.run(user.id); });
      logger.security("password_reset_by_admin", ctx(req, session.userId, { personId: user.id }));
      return { ok: true };
    },

    deleteUser(req, session, rawId) {
      requireAdmin(req, session);
      const user = personOrNotFound(idOf(rawId));
      if (user.id === session.userId) throw new HttpError(409, "You can't remove yourself.");
      // turning down a request is routine; removing someone (and their lists) needs your password again
      if (user.status !== "pending") this.requireRecentReauth(session);
      if (user.role === "admin" && user.status === "active" && q.activeAdmins.get(user.id).n === 0) throw new HttpError(409, "There must always be at least one admin.");
      q.deleteUser.run(user.id); // sessions, recovery codes, preferences and lists go with it (ON DELETE CASCADE)
      logger.security(user.status === "pending" ? "user_rejected" : "user_deleted", ctx(req, session.userId, { personId: user.id }));
      return { ok: true };
    },

    setSignupOpen(req, session, body) {
      requireAdmin(req, session);
      if (typeof body.open !== "boolean" || Object.keys(body).some((k) => k !== "open")) throw new HttpError(400, "Send open: true or false.");
      q.putSetting.run("signup_open", body.open ? "1" : "0");
      logger.security("settings_change", ctx(req, session.userId, { settingKeys: ["signup_open"], open: body.open }));
      return { signupOpen: body.open };
    },
  };
}

module.exports = { makeAuth, MAX_USERS, MAX_PENDING, OWNER_FOLDER, newRecoveryCode, normalizeCode, parseCookies, COOKIE, IDLE_MS, ABSOLUTE_MS, REAUTH_MS };
