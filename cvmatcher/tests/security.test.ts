import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PUBLIC_API_ROUTES } from "../server/src/security/auth.js";
import { checkPasswordPolicy } from "../server/src/security/passwords.js";
import { safePath } from "../server/src/security/uploads.js";
import { redact } from "../server/src/security/log.js";
import { csvCell } from "../server/src/csv.js";
import { Client, fixture, PASSWORD, setUp, startApp, type TestApp } from "./helpers.js";

const ID = "00000000-0000-4000-8000-000000000000";

// Every private route. Adding a route? Add it here so the 401 test covers it.
const PRIVATE_ROUTES: [string, string][] = [
  ["POST", "/api/auth/logout"],
  ["POST", "/api/auth/reauth"],
  ["POST", "/api/auth/password"],
  ["GET", "/api/auth/sessions"],
  ["POST", "/api/auth/logout-others"],
  ["POST", "/api/auth/recovery-codes"],
  ["GET", "/api/auth/recovery-codes/status"],
  ["GET", "/api/jobs"],
  ["POST", "/api/jobs"],
  ["GET", `/api/jobs/${ID}`],
  ["PUT", `/api/jobs/${ID}`],
  ["DELETE", `/api/jobs/${ID}`],
  ["POST", `/api/jobs/${ID}/suggest-criteria`],
  ["GET", `/api/jobs/${ID}/candidates`],
  ["POST", `/api/jobs/${ID}/candidates`],
  ["POST", `/api/jobs/${ID}/requirements-file`],
  ["GET", `/api/jobs/${ID}/other-cvs`],
  ["POST", `/api/jobs/${ID}/candidates/from`],
  ["GET", `/api/jobs/${ID}/export.csv`],
  ["GET", `/api/candidates/${ID}`],
  ["GET", `/api/candidates/${ID}/file`],
  ["DELETE", `/api/candidates/${ID}`],
  ["POST", `/api/candidates/${ID}/assess`],
  ["GET", `/api/assessments/${ID}`],
  ["POST", `/api/assessments/${ID}/sign-off`],
  ["PUT", `/api/assessments/${ID}/ratings`],
  ["GET", "/api/settings"],
  ["PUT", "/api/settings/ai"],
  ["DELETE", "/api/settings/ai-key"],
  ["POST", "/api/settings/ai/test"],
  ["PUT", "/api/settings/retention"],
  ["POST", "/api/settings/ollama/models"],
  ["POST", "/api/settings/ollama/pull"],
  ["GET", "/api/settings/ollama/pull"],
  ["PUT", "/api/settings/ai/ollama"],
  ["GET", `/api/candidates/${ID}/assess-status`],
  ["GET", "/api/security/events"],
  ["GET", "/api/export/all"],
  ["POST", "/api/data/delete-all"],
  ["GET", "/api/does-not-exist"],
];

let app: TestApp;
beforeEach(async () => {
  app = await startApp();
});
afterEach(async () => {
  await app.close();
});

describe("deny by default", () => {
  it("every private route returns 401 without a session", async () => {
    await setUp(app); // an account exists, but this client has no cookie
    const anon = new Client(app.base);
    for (const [method, url] of PRIVATE_ROUTES) {
      const r = await anon.req(method, url, method === "GET" || method === "DELETE" ? {} : { json: {} });
      expect(r.status, `${method} ${url}`).toBe(401);
    }
  });

  it("the public route list is exactly the expected set", () => {
    expect(PUBLIC_API_ROUTES.map((r) => `${r.method} ${r.path}`).sort()).toEqual(
      ["GET /api/auth/status", "POST /api/auth/login", "POST /api/auth/recover", "POST /api/auth/setup"].sort(),
    );
  });

  it("health says only ok", async () => {
    const r = await new Client(app.base).get("/health");
    expect(r.status).toBe(200);
    expect(r.data).toEqual({ ok: true });
  });
});

describe("CSRF", () => {
  it("refuses a state-changing request from another origin", async () => {
    const { client } = await setUp(app);
    client.origin = "http://evil.example";
    expect((await client.post("/api/jobs", { title: "x" })).status).toBe(403);
  });

  it("refuses a state-changing request without Origin or Sec-Fetch-Site", async () => {
    const { client } = await setUp(app);
    client.origin = null;
    expect((await client.post("/api/jobs", { title: "x" })).status).toBe(403);
  });

  it("refuses cross-site fetch metadata even with a matching Origin", async () => {
    const { client } = await setUp(app);
    const r = await client.req("POST", "/api/jobs", { json: { title: "x" }, headers: { "sec-fetch-site": "cross-site" } });
    expect(r.status).toBe(403);
  });

  it("accepts same-origin fetch metadata", async () => {
    const { client } = await setUp(app);
    client.origin = null;
    const r = await client.req("POST", "/api/jobs", { json: { title: "x" }, headers: { "sec-fetch-site": "same-origin" } });
    expect(r.status).toBe(201);
  });
});

describe("input limits and validation", () => {
  it("an oversized JSON body returns 413", async () => {
    const { client } = await setUp(app);
    const r = await client.post("/api/jobs", { title: "x", postingText: "a".repeat(1_100_000) });
    expect(r.status).toBe(413);
  });

  it("an oversized upload returns 413", async () => {
    const { client } = await setUp(app);
    const job = await client.post("/api/jobs", { title: "Dev" });
    const r = await client.upload(job.data.id, Buffer.alloc(17 * 1024 * 1024, 65), "big.txt");
    expect(r.status).toBe(413);
  });

  it("a wrong file type returns 415", async () => {
    const { client } = await setUp(app);
    const job = await client.post("/api/jobs", { title: "Dev" });
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(500, 1)]);
    expect((await client.upload(job.data.id, png, "cv.pdf")).status).toBe(415);
    const exe = Buffer.concat([Buffer.from("MZ"), Buffer.alloc(500, 0)]);
    expect((await client.upload(job.data.id, exe, "cv.txt")).status).toBe(415);
  });

  it("a zip bomb disguised as .docx is refused before decompression", async () => {
    const { client } = await setUp(app);
    const job = await client.post("/api/jobs", { title: "Dev" });
    const r = await client.upload(job.data.id, fixture("bomb.docx"), "cv.docx");
    expect([400, 415]).toContain(r.status);
  });

  it("bad input returns 400", async () => {
    const { client } = await setUp(app);
    expect((await client.post("/api/jobs", { title: 123 })).status).toBe(400);
    expect((await client.post("/api/jobs", { title: "x".repeat(201) })).status).toBe(400);
    const job = await client.post("/api/jobs", { title: "Dev" });
    expect((await client.put(`/api/jobs/${job.data.id}`, { title: "Dev", criteria: [{ text: "TypeScript", weight: 9, mustHave: false }] })).status).toBe(400);
    expect((await client.get("/api/jobs?limit=5000")).status).toBe(400);
    expect((await client.req("POST", "/api/jobs", { body: "{not json", headers: { "content-type": "application/json" } })).status).toBe(400);
  });

  it("an unknown or malformed id returns 404", async () => {
    const { client } = await setUp(app);
    expect((await client.get(`/api/jobs/${ID}`)).status).toBe(404);
    expect((await client.get(`/api/candidates/${ID}`)).status).toBe(404);
    expect((await client.get(`/api/assessments/${ID}`)).status).toBe(404);
    expect((await client.get("/api/jobs/../../etc/passwd")).status).toBe(404);
    expect((await client.get("/api/jobs/not-an-id")).status).toBe(404);
  });

  it("file paths cannot escape the data folder", () => {
    expect(() => safePath("/data", "../etc/passwd")).toThrow();
    expect(() => safePath("/data", "/etc/passwd")).toThrow();
    expect(safePath("/data", "uploads/abc.bin")).toBe("/data/uploads/abc.bin");
  });
});

describe("account and sessions", () => {
  it("setup a second time returns 409", async () => {
    await setUp(app);
    const r = await new Client(app.base).post("/api/auth/setup", { username: "other", displayName: "O", password: PASSWORD });
    expect(r.status).toBe(409);
  });

  it("gives 10 recovery codes once and stores only hashes", async () => {
    const { recoveryCodes } = await setUp(app);
    expect(recoveryCodes).toHaveLength(10);
    const rows = app.db.prepare("SELECT code_hash FROM recovery_codes").all() as { code_hash: string }[];
    expect(rows).toHaveLength(10);
    for (const r of rows) expect(recoveryCodes).not.toContain(r.code_hash);
  });

  it("enforces the password policy", async () => {
    expect(checkPasswordPolicy("short")).toBe("too_short");
    expect(checkPasswordPolicy("password1234")).toBe("too_common");
    expect(checkPasswordPolicy("aaaaaaaaaaaaaaaa")).toBe("too_common");
    expect(checkPasswordPolicy("x".repeat(129))).toBe("too_long");
    expect(checkPasswordPolicy("simple lowercase words ok")).toBeNull();
    const r = await new Client(app.base).post("/api/auth/setup", { username: "reviewer", displayName: "R", password: "password1234" });
    expect(r.status).toBe(400);
  });

  it("stores Argon2id hashes and only the session hash", async () => {
    const { client } = await setUp(app);
    const u = app.db.prepare("SELECT password_hash FROM users").get() as { password_hash: string };
    expect(u.password_hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    const token = client.cookie.split("=")[1]!;
    const s = app.db.prepare("SELECT token_hash FROM sessions").get() as { token_hash: string };
    expect(s.token_hash).not.toBe(token);
    expect(Buffer.from(token, "base64url")).toHaveLength(32);
  });

  it("sets HttpOnly, SameSite=Strict, Path=/ on the session cookie", async () => {
    const r = await new Client(app.base).post("/api/auth/setup", { username: "reviewer", displayName: "R", password: PASSWORD });
    const c = r.headers.getSetCookie()[0]!;
    expect(c).toContain("HttpOnly");
    expect(c).toContain("SameSite=Strict");
    expect(c).toContain("Path=/");
    expect(c).not.toContain("Secure"); // plain http here; Secure is added over https
  });

  it("throttles after 5 failures and does not reveal whether the user exists", async () => {
    await setUp(app);
    const c = new Client(app.base);
    const wrong = await c.post("/api/auth/login", { username: "reviewer", password: "wrong password here" });
    const unknown = await c.post("/api/auth/login", { username: "nobody", password: "wrong password here" });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.data.message).toBe(unknown.data.message);
    for (let i = 0; i < 3; i++) await c.post("/api/auth/login", { username: "reviewer", password: "wrong password here" });
    // 5 failures from this IP so far: now even the right password must wait.
    const blocked = await c.post("/api/auth/login", { username: "reviewer", password: PASSWORD });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("locks the account after 10 failures in a row; a recovery code unlocks it", async () => {
    const { recoveryCodes } = await setUp(app);
    app.db.prepare("UPDATE users SET failed_in_row = 9").run();
    const c = new Client(app.base);
    await c.post("/api/auth/login", { username: "reviewer", password: "wrong password here" });
    expect((app.db.prepare("SELECT locked FROM users").get() as { locked: number }).locked).toBe(1);
    app.db.prepare("DELETE FROM login_throttle").run();
    const locked = await c.post("/api/auth/login", { username: "reviewer", password: PASSWORD });
    expect(locked.status).toBe(401);
    const rec = await c.post("/api/auth/recover", { username: "reviewer", code: recoveryCodes[0], newPassword: "a brand new long passphrase" });
    expect(rec.status).toBe(200);
    expect(rec.data.recoveryCodesLeft).toBe(9);
    // The code is single-use.
    const again = await new Client(app.base).post("/api/auth/recover", { username: "reviewer", code: recoveryCodes[0], newPassword: "another new passphrase" });
    expect(again.status).toBe(401);
    expect((await c.get("/api/jobs")).status).toBe(200);
  });

  it("logout makes the old cookie useless", async () => {
    const { client } = await setUp(app);
    const old = client.cookie;
    expect((await client.post("/api/auth/logout")).status).toBe(200);
    const replay = new Client(app.base);
    replay.cookie = old;
    expect((await replay.get("/api/jobs")).status).toBe(401);
  });

  it("rotates the session at login", async () => {
    const { client } = await setUp(app);
    const before = client.cookie;
    await client.post("/api/auth/login", { username: "reviewer", password: PASSWORD });
    expect(client.cookie).not.toBe(before);
    const replay = new Client(app.base);
    replay.cookie = before;
    expect((await replay.get("/api/jobs")).status).toBe(401);
  });

  it("expires idle sessions", async () => {
    const { client } = await setUp(app);
    app.db.prepare("UPDATE sessions SET last_seen_at = ?").run(Date.now() - 13 * 60 * 60 * 1000);
    expect((await client.get("/api/jobs")).status).toBe(401);
  });

  it("signs out other devices", async () => {
    const { client } = await setUp(app);
    const other = new Client(app.base);
    await other.post("/api/auth/login", { username: "reviewer", password: PASSWORD });
    expect((await client.post("/api/auth/logout-others")).data.signedOut).toBe(1);
    expect((await other.get("/api/jobs")).status).toBe(401);
    expect((await client.get("/api/jobs")).status).toBe(200);
  });

  it("a critical action without a recent password returns 401 reauth", async () => {
    const { client } = await setUp(app);
    app.db.prepare("UPDATE sessions SET reauth_at = ?").run(Date.now() - 6 * 60 * 1000);
    for (const [m, u, body] of [
      ["GET", "/api/export/all", undefined],
      ["POST", "/api/data/delete-all", { confirm: "DELETE" }],
      ["POST", "/api/auth/recovery-codes", {}],
      ["PUT", "/api/settings/ai", { model: "claude-sonnet-5-5" }],
    ] as const) {
      const r = await client.req(m, u, body ? { json: body } : {});
      expect(r.status, u).toBe(401);
      expect(r.data.error).toBe("reauth");
    }
    expect((await client.post("/api/auth/reauth", { password: "wrong password here" })).status).toBe(401);
    expect((await client.post("/api/auth/reauth", { password: PASSWORD })).status).toBe(200);
    expect((await client.get("/api/export/all")).status).toBe(200);
  });

  it("password change needs the current password and rotates sessions", async () => {
    const { client } = await setUp(app);
    const other = new Client(app.base);
    await other.post("/api/auth/login", { username: "reviewer", password: PASSWORD });
    expect((await client.post("/api/auth/password", { currentPassword: "wrong password here", newPassword: "new long passphrase ok" })).status).toBe(401);
    expect((await client.post("/api/auth/password", { currentPassword: PASSWORD, newPassword: "new long passphrase ok" })).status).toBe(200);
    expect((await other.get("/api/jobs")).status).toBe(401);
    expect((await client.get("/api/jobs")).status).toBe(200);
  });
});

describe("headers", () => {
  it("sends a CSP without unsafe-inline scripts, and the other security headers", async () => {
    const r = await new Client(app.base).get("/api/auth/status");
    const csp = r.headers.get("content-security-policy")!;
    const scriptSrc = csp.split(";").find((d) => d.trim().startsWith("script-src"))!;
    expect(scriptSrc).not.toContain("unsafe-inline");
    expect(csp).toContain("frame-ancestors 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("referrer-policy")).toBe("same-origin");
    expect(r.headers.get("permissions-policy")).toContain("camera=()");
    expect(r.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(r.headers.get("strict-transport-security")).toBeNull();
    expect(r.headers.get("access-control-allow-origin")).toBeNull();
    expect(r.headers.get("x-powered-by")).toBeNull();
  });

  it("errors carry a generic message and a request id", async () => {
    const r = await new Client(app.base).get("/api/jobs");
    expect(r.data.requestId).toMatch(/^[0-9a-f]{16}$/);
    expect(JSON.stringify(r.data)).not.toMatch(/stack|at .*\.ts/);
  });
});

describe("exports and logging", () => {
  it("a CSV export cell starting with = comes out escaped", async () => {
    expect(csvCell("=HYPERLINK(\"http://x\")")).toBe("\"'=HYPERLINK(\"\"http://x\"\")\"");
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell("\tx")).toBe("'\tx");
    const { client } = await setUp(app);
    const job = await client.post("/api/jobs", { title: "Dev" });
    await client.upload(job.data.id, fixture("cv-example.txt"), "cv.txt", "=cmd|' /C calc'!A0");
    const csv = await client.get(`/api/jobs/${job.data.id}/export.csv`);
    expect(csv.status).toBe(200);
    expect(csv.text).toContain("\n'=cmd|' /C calc'!A0,");
    expect(csv.text).not.toMatch(/(^|,)=cmd/m);
  });

  it("redacts secrets and personal data from logs and escapes CR/LF", () => {
    const out = redact({ password: "hunter2", apiKey: "sk-x", label: "Jane", cvText: "...", note: "a\nb", candidateId: "id-1" }) as Record<string, unknown>;
    expect(out.password).toBe("[redacted]");
    expect(out.apiKey).toBe("[redacted]");
    expect(out.label).toBe("[redacted]");
    expect(out.cvText).toBe("[redacted]");
    expect(out.note).toBe("a\\nb");
    expect(out.candidateId).toBe("id-1");
  });

  it("records security events with time, ip, request id and name", async () => {
    await setUp(app);
    await new Client(app.base).post("/api/auth/login", { username: "reviewer", password: "wrong password here" });
    const rows = app.db.prepare("SELECT event, ip, request_id, ts FROM security_events ORDER BY id").all() as { event: string; ip: string; request_id: string; ts: number }[];
    expect(rows.map((r) => r.event)).toEqual(expect.arrayContaining(["setup", "login_failed"]));
    for (const r of rows) {
      expect(r.ip).toBeTruthy();
      expect(r.request_id).toMatch(/^[0-9a-f]{16}$/);
      expect(r.ts).toBeGreaterThan(0);
    }
  });
});

describe("data at rest", () => {
  it("creates secret.key with mode 0600", () => {
    const st = fs.statSync(path.join(app.dataDir, "secret.key"));
    expect(st.mode & 0o777).toBe(0o600);
  });

  it("stores the AI API key encrypted, never in plain text", async () => {
    const { client } = await setUp(app);
    const key = "sk-ant-api03-" + "x".repeat(40);
    expect((await client.put("/api/settings/ai", { apiKey: key, model: "claude-sonnet-5-5" })).status).toBe(200);
    const row = app.db.prepare("SELECT value, encrypted FROM settings WHERE key = 'ai_api_key'").get() as { value: string; encrypted: number };
    expect(row.encrypted).toBe(1);
    expect(row.value).not.toContain("sk-ant");
    const s = await client.get("/api/settings");
    expect(JSON.stringify(s.data)).not.toContain("x".repeat(10));
    expect(s.data.aiKeySet).toBe(true);
  });

  it("serves stored CVs only as downloads", async () => {
    const { client } = await setUp(app);
    const job = await client.post("/api/jobs", { title: "Dev" });
    const up = await client.upload(job.data.id, fixture("cv-example.pdf"), "cv.pdf");
    const r = await client.get(`/api/candidates/${up.data.id}/file`);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toMatch(/^attachment/);
    expect(r.headers.get("content-type")).toBe("application/octet-stream");
    const files = fs.readdirSync(path.join(app.dataDir, "uploads"));
    expect(files[0]).toMatch(/^[0-9a-f]{32}\.bin$/);
  });
});
