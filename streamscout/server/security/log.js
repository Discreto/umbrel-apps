"use strict";
// Structured JSON logs to stdout, a security_events table, and redaction [A09-1, A09-2, A09-3].

const escapeControl = require("../text").escapeControl;

const EVENTS = new Set([
  "setup", "login_ok", "login_failed", "lockout", "logout", "password_change",
  "recovery_code_used", "recovery_failed", "recovery_codes_regenerated",
  "reauth_ok", "reauth_failed", "sessions_revoked", "session_revoked",
  "settings_change", "delete_all", "csrf_refused", "auth_refused", "rate_limited",
  "startup", "shutdown", "degraded",
  // several people (2.12)
  "signup_requested", "user_created", "user_approved", "user_rejected", "user_changed", "user_deleted",
  "password_reset_by_admin", "permission_denied", "owner_reset_started", "password_reset_by_owner",
  // streaming alerts (2.13)
  "notification_sent", "notification_failed",
  // Sign in with Pocket ID (2.14)
  "sso_login_ok", "sso_failed", "sso_linked", "sso_unlinked",
]);

const SECRET_KEY_RE = /pass(word)?|secret|token|cookie|session|key|code|authorization|hash/i;
const MAX_STR = 300;

// Escape CR/LF and control characters so a value can't forge extra log lines.
function clean(value) {
  if (typeof value !== "string") return value;
  const s = value.length > MAX_STR ? value.slice(0, MAX_STR) + "…" : value;
  return escapeControl(s);
}

function redact(obj, depth = 0) {
  if (obj === null || typeof obj !== "object") return clean(obj);
  if (depth > 4) return "[deep]";
  if (Array.isArray(obj)) return obj.slice(0, 20).map((v) => redact(v, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(obj)) out[k] = SECRET_KEY_RE.test(k) ? "[redacted]" : redact(v, depth + 1);
  return out;
}

function makeLogger({ db = null, stream = process.stdout, silent = false } = {}) {
  const write = (level, msg, fields = {}) => {
    if (silent) return;
    stream.write(JSON.stringify({ ts: new Date().toISOString(), level, msg: clean(String(msg)), ...redact(fields) }) + "\n");
  };
  let insert = null;
  return {
    info: (msg, f) => write("info", msg, f),
    warn: (msg, f) => write("warn", msg, f),
    error: (msg, f) => write("error", msg, f),
    attachDb(d) { db = d; insert = null; },
    // Security event: fixed name, time, IP, request ID, user, and a redacted detail object.
    security(event, { ip = "", requestId = "", userId = null, detail = {} } = {}) {
      if (!EVENTS.has(event)) throw new Error(`Unknown security event: ${event}`);
      const safeDetail = redact(detail);
      write("security", event, { event, ip: clean(ip), requestId, userId, detail: safeDetail });
      if (!db) return;
      try {
        insert ||= db.prepare("INSERT INTO security_events (ts, event, ip, request_id, user_id, detail) VALUES (?, ?, ?, ?, ?, ?)");
        insert.run(Date.now(), event, clean(ip).slice(0, 64), String(requestId).slice(0, 64), userId, JSON.stringify(safeDetail).slice(0, 1000));
      } catch (e) {
        write("error", "could not store security event", { error: e.message });
      }
    },
  };
}

module.exports = { makeLogger, redact, clean, EVENTS };
