import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PUBLIC_API_ROUTES } from "../server/src/security/auth.js";
import { checkPasswordPolicy } from "../server/src/security/passwords.js";
import { redact } from "../server/src/security/log.js";
import { Client, PASSWORD, setUp, startApp, type TestApp } from "./helpers.js";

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
  ["GET", "/api/me"],
  ["PUT", "/api/me"],
  ["GET", "/api/progress"],
  ["GET", `/api/jobs/${ID}`],
  ["GET", "/api/chats"],
  ["POST", "/api/chats"],
  ["GET", `/api/chats/${ID}`],
  ["DELETE", `/api/chats/${ID}`],
  ["POST", `/api/chats/${ID}/messages`],
  ["POST", `/api/chats/${ID}/messages/${ID}/translate`],
  ["POST", `/api/chats/${ID}/retry`],
  ["POST", `/api/chats/${ID}/help`],
  ["POST", `/api/chats/${ID}/word`],
  ["POST", `/api/chats/${ID}/listen`],
  ["POST", `/api/chats/${ID}/finish`],
  ["GET", "/api/scenarios"],
  ["POST", "/api/scenarios"],
  ["PUT", `/api/scenarios/${ID}`],
  ["DELETE", `/api/scenarios/${ID}`],
  ["GET", "/api/words"],
  ["POST", "/api/words"],
  ["PUT", `/api/words/${ID}`],
  ["POST", `/api/words/${ID}/review`],
  ["DELETE", `/api/words/${ID}`],
  ["GET", "/api/settings/ai"],
  ["PUT", "/api/settings/ai"],
  ["GET", "/api/settings/ai/models"],
  ["POST", "/api/settings/ai/pull"],
  ["POST", "/api/settings/ai/test"],
  ["PUT", "/api/settings/apis/gemini"],
  ["DELETE", "/api/settings/apis/gemini"],
  ["GET", "/api/settings/public-address"],
  ["PUT", "/api/settings/public-address"],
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
      ["GET /api/auth/status", "POST /api/auth/login", "POST /api/auth/recover", "POST /api/auth/setup", "POST /api/auth/signup", "POST /api/auth/owner-reset/start", "POST /api/auth/owner-reset/finish",
        // Sign in with Pocket ID: each checks its own state cookie or ticket (tests/sso.test.ts)
        "POST /api/auth/oidc/begin", "GET /api/auth/oidc/callback", "GET /api/auth/oidc/pending", "POST /api/auth/oidc/request"].sort(),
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
    expect((await client.post("/api/words", { word: "de fiets", meaning: "bicycle" })).status).toBe(403);
  });

  it("refuses a state-changing request without Origin or Sec-Fetch-Site", async () => {
    const { client } = await setUp(app);
    client.origin = null;
    expect((await client.post("/api/words", { word: "de fiets", meaning: "bicycle" })).status).toBe(403);
  });

  it("refuses cross-site fetch metadata even with a matching Origin", async () => {
    const { client } = await setUp(app);
    const r = await client.req("POST", "/api/words", { json: { word: "de fiets", meaning: "bicycle" }, headers: { "sec-fetch-site": "cross-site" } });
    expect(r.status).toBe(403);
  });

  it("accepts same-origin fetch metadata", async () => {
    const { client } = await setUp(app);
    client.origin = null;
    const r = await client.req("POST", "/api/words", { json: { word: "de fiets", meaning: "bicycle" }, headers: { "sec-fetch-site": "same-origin" } });
    expect(r.status).toBe(201);
  });
});

describe("input limits and validation", () => {
  it("an oversized JSON body returns 413", async () => {
    const { client } = await setUp(app);
    expect((await client.post("/api/words", { word: "x".repeat(70_000), meaning: "x" })).status).toBe(413);
  });

  it("bad input returns 400", async () => {
    const { client } = await setUp(app);
    for (const bad of [{}, { word: 5, meaning: "x" }, { word: "", meaning: "x" }, { word: "a\nb", meaning: "x" }, { word: "a", meaning: "x", extra: 1 }, { word: "a", meaning: "x".repeat(201) }, { word: "a", meaning: "b", target: "xx" }])
      expect((await client.post("/api/words", bad)).status, JSON.stringify(bad).slice(0, 60)).toBe(400);
    const me = { target: "nl", level: "A2", explain: "en-GB", dailyGoal: 10, about: "", tz: "Europe/Amsterdam" };
    for (const bad of [{ ...me, target: "tlh" }, { ...me, level: "Z9" }, { ...me, dailyGoal: 0 }, { ...me, about: "x".repeat(501) }, { ...me, tz: "Mars/Base" }, { ...me, role: "admin" }])
      expect((await client.put("/api/me", bad)).status, JSON.stringify(bad)).toBe(400);
    for (const bad of [{ title: "", situation: "x", aiRole: "y", goals: [] }, { title: "a", situation: "x", aiRole: "y", goals: Array(6).fill("g") }, { title: "a", situation: "x\u0000", aiRole: "y", goals: [] }])
      expect((await client.post("/api/scenarios", bad)).status, JSON.stringify(bad)).toBe(400);
    expect((await client.req("POST", "/api/words", { body: "{not json", headers: { "content-type": "application/json" } })).status).toBe(400);
  });

  it("an unknown or malformed id returns 404", async () => {
    const { client } = await setUp(app);
    expect((await client.put(`/api/words/${ID}`, { word: "a", meaning: "b" })).status).toBe(404);
    expect((await client.del("/api/words/not-an-id")).status).toBe(404);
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
    expect((await c.get("/api/words")).status).toBe(200);
  });

  it("logout makes the old cookie useless", async () => {
    const { client } = await setUp(app);
    const old = client.cookie;
    expect((await client.post("/api/auth/logout")).status).toBe(200);
    const replay = new Client(app.base);
    replay.cookie = old;
    expect((await replay.get("/api/words")).status).toBe(401);
  });

  it("rotates the session at login", async () => {
    const { client } = await setUp(app);
    const before = client.cookie;
    await client.post("/api/auth/login", { username: "reviewer", password: PASSWORD });
    expect(client.cookie).not.toBe(before);
    const replay = new Client(app.base);
    replay.cookie = before;
    expect((await replay.get("/api/words")).status).toBe(401);
  });

  it("expires idle sessions", async () => {
    const { client } = await setUp(app);
    app.db.prepare("UPDATE sessions SET last_seen_at = ?").run(Date.now() - 13 * 60 * 60 * 1000);
    expect((await client.get("/api/words")).status).toBe(401);
  });

  it("signs out other devices", async () => {
    const { client } = await setUp(app);
    const other = new Client(app.base);
    await other.post("/api/auth/login", { username: "reviewer", password: PASSWORD });
    expect((await client.post("/api/auth/logout-others")).data.signedOut).toBe(1);
    expect((await other.get("/api/words")).status).toBe(401);
    expect((await client.get("/api/words")).status).toBe(200);
  });

  it("a critical action without a recent password returns 401 reauth", async () => {
    const { client } = await setUp(app);
    app.db.prepare("UPDATE sessions SET reauth_at = ?").run(Date.now() - 6 * 60 * 1000);
    for (const [m, u, body] of [
      ["GET", "/api/export/all", undefined],
      ["POST", "/api/data/delete-all", { confirm: "DELETE" }],
      ["POST", "/api/auth/recovery-codes", {}],
      ["PUT", "/api/settings/public-address", { url: "https://x.example.com", redirect: true }],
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
    expect((await other.get("/api/words")).status).toBe(401);
    expect((await client.get("/api/words")).status).toBe(200);
  });
});

describe("headers", () => {
  it("sends a CSP without unsafe-inline scripts, and the other security headers", async () => {
    const r = await new Client(app.base).get("/api/auth/status");
    const csp = r.headers.get("content-security-policy")!;
    const scriptSrc = csp.split(";").find((d) => d.trim().startsWith("script-src"))!;
    expect(scriptSrc).not.toContain("unsafe-inline");
    expect(scriptSrc.trim()).toBe("script-src 'self'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("frame-ancestors 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("referrer-policy")).toBe("same-origin");
    expect(r.headers.get("permissions-policy")).toContain("camera=()");
    expect(r.headers.get("permissions-policy")).toContain("microphone=(self)");
    expect(r.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(r.headers.get("strict-transport-security")).toBeNull();
    expect(r.headers.get("access-control-allow-origin")).toBeNull();
    expect(r.headers.get("x-powered-by")).toBeNull();
  });

  it("errors carry a generic message and a request id", async () => {
    const r = await new Client(app.base).get("/api/words");
    expect(r.data.requestId).toMatch(/^[0-9a-f]{16}$/);
    expect(JSON.stringify(r.data)).not.toMatch(/stack|at .*\.ts/);
  });
});

describe("exports and logging", () => {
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

});
