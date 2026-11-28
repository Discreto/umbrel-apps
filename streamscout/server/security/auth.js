"use strict";
// The app's own login: setup, sessions, lockout, recovery codes, re-authentication [U-06, A07-*, A04-3].

const crypto = require("node:crypto");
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
const REAUTH_MS = 5 * 60_000;
const TOUCH_MS = 60_000;
const ACCOUNT_FREE_TRIES = 5, ACCOUNT_LOCK_AT = 10, BASE_DELAY = 60_000, MAX_DELAY = 15 * 60_000;
const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const GENERIC_LOGIN = "Wrong username or password.";
const GENERIC_WAIT = "Too many attempts. Wait a few minutes and try again, or use a recovery code.";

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

function makeAuth({ db, logger }) {
  const ipFailures = makeFailureTracker({ freeTries: ACCOUNT_FREE_TRIES, baseMs: BASE_DELAY, maxMs: MAX_DELAY });
  // Failures for usernames that don't exist, so they behave exactly like real accounts (no enumeration).
  const ghostFailures = makeFailureTracker({ freeTries: ACCOUNT_FREE_TRIES, baseMs: BASE_DELAY, maxMs: MAX_DELAY });

  const q = {
    userCount: db.prepare("SELECT COUNT(*) AS n FROM users"),
    userByName: db.prepare("SELECT * FROM users WHERE username = ?"),
    userById: db.prepare("SELECT * FROM users WHERE id = ?"),
    insertUser: db.prepare("INSERT INTO users (username, password_hash, created_at, password_changed_at) VALUES (?, ?, ?, ?)"),
    setFailures: db.prepare("UPDATE users SET failed_count = ?, delay_until = ?, locked = ? WHERE id = ?"),
    setPassword: db.prepare("UPDATE users SET password_hash = ?, password_changed_at = ?, failed_count = 0, delay_until = 0, locked = 0 WHERE id = ?"),
    insertSession: db.prepare("INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, reauth_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)"),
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

  function issueSession(userId, req) {
    const token = randomToken(32);
    const now = Date.now();
    q.insertSession.run(sha256(token), userId, now, now, now, req.ip, String(req.headers["user-agent"] || "").slice(0, 200));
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

  function waitError(seconds) {
    const e = new HttpError(429, GENERIC_WAIT, "wait");
    e.retryAfter = Math.max(1, seconds);
    return e;
  }

  return {
    COOKIE,
    clearCookie,

    status(session) {
      return { setupDone: q.userCount.get().n > 0, signedIn: Boolean(session) };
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
        const id = Number(q.insertUser.run(username, hash, now, now).lastInsertRowid);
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
      const cookie = issueSession(user.id, req); // always a fresh session at login (rotation)
      logger.security("login_ok", ctx(req, user.id));
      return { cookie };
    },

    // Returns the session for the request's cookie, or null. Expired sessions are deleted.
    loadSession(req) {
      const token = parseCookies(req.headers.cookie).get(COOKIE);
      if (!token || token.length > 100) return null;
      const s = q.sessionByHash.get(sha256(token));
      if (!s) return null;
      const now = Date.now();
      if (now - s.last_seen_at > IDLE_MS || now - s.created_at > ABSOLUTE_MS) { q.deleteSession.run(s.id); return null; }
      if (now - s.last_seen_at > TOUCH_MS) q.touchSession.run(now, s.id);
      const user = q.userById.get(s.user_id);
      if (!user) return null;
      return { id: s.id, userId: s.user_id, username: user.username, reauthAt: s.reauth_at, createdAt: s.created_at };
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
  };
}

module.exports = { makeAuth, newRecoveryCode, normalizeCode, parseCookies, COOKIE, IDLE_MS, ABSOLUTE_MS, REAUTH_MS };
