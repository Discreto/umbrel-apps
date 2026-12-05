import type { DB } from "../db.js";

export type SecurityEventName =
  // shared sign-in (security/auth.ts)
  | "signup_requested"
  // Sign in with Pocket ID (security/sso.ts)
  | "sso_login_ok"
  | "sso_failed"
  | "sso_linked"
  | "sso_unlinked"
  | "user_approved"
  | "user_rejected"
  | "user_changed"
  | "user_created"
  | "user_deleted"
  | "password_reset_by_admin"
  | "owner_reset_started"
  | "password_reset_by_owner"
  | "permission_denied"
  | "setup"
  | "login_ok"
  | "login_failed"
  | "login_throttled"
  | "lockout"
  | "logout"
  | "logout_others"
  | "password_change"
  | "recovery_used"
  | "recovery_failed"
  | "recovery_codes_regenerated"
  | "reauth_ok"
  | "assessment_adjusted"
  | "cv_copied"
  | "cv_help"
  | "job_selected"
  | "reauth_failed"
  | "settings_change"
  | "delete"
  | "delete_all"
  | "export"
  | "upload_rejected"
  | "csrf_refused"
  | "auth_refused"
  | "ai_assessment"
  | "ai_injection_suspected"
  | "review_signed_off"
  | "retention_purge"
  | "job_feed_run"
  | "notification_sent"
  | "notification_failed"
  | "job_feed_stopped"
  | "ai_work_stopped"
  | "job_feed_settings";

const SENSITIVE_KEY = /pass|token|cookie|secret|key|auth|session|code|cv|text|label|name|email|phone|iban|amount|body/i;

/** Remove anything that could be a credential or personal data; escape CR/LF [A09-2, A09-3]. */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 3) return "[depth]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return escapeLine(value).slice(0, 200);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => redact(v, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[escapeLine(k)] = SENSITIVE_KEY.test(k) && !ALLOWED_KEYS.has(k) ? "[redacted]" : redact(v, depth + 1);
    }
    return out;
  }
  return "[unloggable]";
}

// Keys that match the sensitive pattern but only ever carry ids or enums.
const ALLOWED_KEYS = new Set(["candidateId", "jobId", "assessmentId", "settingKeys", "reason", "fileType", "route", "method"]);

export function escapeLine(s: string): string {
  return s.replace(/\r/g, "\\r").replace(/\n/g, "\\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "?");
}

export interface EventContext {
  ip: string;
  requestId: string;
  userId?: string | null;
}

export function logSecurityEvent(db: DB | undefined, event: SecurityEventName, ctx: EventContext, detail: Record<string, unknown> = {}): void {
  const ts = Date.now();
  const safeDetail = redact(detail) as Record<string, unknown>;
  const line = {
    ts: new Date(ts).toISOString(),
    level: "info",
    type: "security",
    event,
    ip: escapeLine(ctx.ip),
    requestId: escapeLine(ctx.requestId),
    userId: ctx.userId ?? null,
    detail: safeDetail,
  };
  process.stdout.write(JSON.stringify(line) + "\n");
  if (!db) return;
  try {
    db.prepare("INSERT INTO security_events (ts, event, ip, request_id, user_id, detail) VALUES (?, ?, ?, ?, ?, ?)").run(
      ts,
      event,
      line.ip,
      line.requestId,
      ctx.userId ?? null,
      JSON.stringify(safeDetail),
    );
  } catch (err) {
    logError("security_event_write_failed", err);
  }
}

export function logInfo(msg: string, extra: Record<string, unknown> = {}): void {
  process.stdout.write(JSON.stringify({ ts: new Date().toISOString(), level: "info", msg, ...(redact(extra) as object) }) + "\n");
}

export function logError(msg: string, err: unknown, extra: Record<string, unknown> = {}): void {
  const e = err instanceof Error ? { name: err.name, message: escapeLine(err.message).slice(0, 500), stack: escapeLine(err.stack ?? "").slice(0, 2000) } : { message: String(err).slice(0, 200) };
  process.stdout.write(JSON.stringify({ ts: new Date().toISOString(), level: "error", msg, error: e, ...(redact(extra) as object) }) + "\n");
}
