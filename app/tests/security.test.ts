/**
 * Security behaviour (CLAUDE.md C-09): negative tests for authentication, sessions, CSRF,
 * re-authentication, uploads, headers, logging, rate limits and SSRF.
 */
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { sql } from "drizzle-orm";
import { readFileSync, readdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanPublicAddress, redirectTarget } from "../server/src/security/public-address";
import { createApp } from "../server/src/app";
import { orderedMigrations, runMigrations } from "../server/src/db/migrate";
import * as schema from "../server/src/db/schema";
import { seed } from "../server/src/db/seed";
import { isPublicAddress, isPublicHostname, makeLogoFetcher, safeGet } from "../server/src/logos";
import { setLogSink } from "../server/src/security/log";
import { passwordProblem } from "../server/src/security/passwords";

const MIG = join(__dirname, "../server/drizzle");
const migrations = orderedMigrations(JSON.parse(readFileSync(join(MIG, "meta/_journal.json"), "utf8")),
  Object.fromEntries(readdirSync(MIG).filter((f) => f.endsWith(".sql")).map((f) => [f.replace(/\.sql$/, ""), readFileSync(join(MIG, f), "utf8")])));

const PASSWORD = "correct horse battery staple";
let app: ReturnType<typeof createApp>;
let db: ReturnType<typeof drizzle<typeof schema>>;
let clock = 0;
let logs: string[] = [];

beforeEach(() => {
  const sqlite = new Database(":memory:");
  db = drizzle(sqlite, { schema });
  runMigrations(db, migrations);
  seed(db);
  clock = Date.parse("2026-11-15T12:00:00Z");
  app = createApp({ db, today: () => "2026-11-15", now: () => clock });
  logs = [];
  setLogSink((l) => logs.push(l));
});
afterEach(() => setLogSink((l) => console.log(l)));

const SAME = { "sec-fetch-site": "same-origin" };
const USER = "household";
const call = (path: string, init: RequestInit & { cookie?: string; headers?: Record<string, string> } = {}) =>
  app.request(`/api${path}`, { ...init, headers: { ...SAME, ...(init.cookie ? { cookie: init.cookie } : {}), ...(init.headers || {}) } });
const post = (path: string, body: unknown, cookie?: string, headers: Record<string, string> = {}) =>
  call(path, { method: "POST", cookie, headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
const cookieOf = (res: Response) => (res.headers.get("set-cookie") || "").split(";")[0];
async function setup(password = PASSWORD) {
  const res = await post("/auth/setup", { username: USER, password });
  return { res, cookie: cookieOf(res), body: await res.json() as { recoveryCodes: string[] } };
}

describe("authentication: deny by default (A01-1, U-06)", () => {
  it("every data route answers 401 without a session; health is public and says nothing else", async () => {
    await setup();
    for (const path of ["/insights/tax", "/transactions", "/summary", "/settings", "/settings/public-address", "/export/all.json", "/export/transactions.csv", "/tax/state", "/auth/events", "/mortgage", "/logo/ah.nl"])
      expect((await call(path)).status, path).toBe(401);
    expect((await post("/rules/apply", {})).status).toBe(401);
    const health = await call("/health");
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true });
  });
  it("a forged or random cookie gets 401", async () => {
    await setup();
    expect((await call("/transactions", { cookie: "mf_session=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" })).status).toBe(401);
  });
});

describe("first-run setup (A07-1, A07-2)", () => {
  it("reports no account, creates it once, then locks permanently", async () => {
    expect(await (await call("/auth/status")).json()).toMatchObject({ hasAccount: false, signedIn: false, needsUsername: false, user: null, signupOpen: false });
    const { res, body } = await setup();
    expect(res.status).toBe(200);
    expect(body.recoveryCodes).toHaveLength(10);
    expect(new Set(body.recoveryCodes).size).toBe(10);
    expect((await post("/auth/setup", { username: USER, password: "another long password" })).status).toBe(409);
    const stored = db.select().from(schema.authUser).get()!;
    expect(stored.passwordHash.startsWith("$argon2id$")).toBe(true);
    expect(stored.passwordHash).not.toContain(PASSWORD);
  });
  it("refuses short, overlong and common passwords, accepts any characters", async () => {
    expect(passwordProblem("short")).toMatch(/at least 8/);
    expect(passwordProblem("x".repeat(129))).toMatch(/at most/);
    expect(passwordProblem("password")).toMatch(/common/);
    expect(passwordProblem("12345678")).toMatch(/common/);
    expect(passwordProblem("aaaaaaaaaa")).toBeTruthy();
    expect(passwordProblem("ünïcödé ✓ pässwörd")).toBeNull();
    expect((await post("/auth/setup", { username: USER, password: "password1" })).status).toBe(400);
    expect((await post("/auth/setup", {})).status).toBe(400);
  });
});

describe("sessions (A07-3)", () => {
  it("cookie is HttpOnly and SameSite=Strict; Secure only over HTTPS", async () => {
    const { res } = await setup();
    const sc = res.headers.get("set-cookie")!;
    expect(sc).toMatch(/HttpOnly/); expect(sc).toMatch(/SameSite=Strict/); expect(sc).not.toMatch(/Secure/);
    const https = await post("/auth/login", { username: USER, password: PASSWORD }, undefined, { "x-forwarded-proto": "https" });
    expect(https.headers.get("set-cookie")).toMatch(/Secure/);
  });
  it("a new session on every sign-in; only the token's hash is stored", async () => {
    const a = await setup();
    const b = cookieOf(await post("/auth/login", { username: USER, password: PASSWORD }));
    expect(b).not.toBe(a.cookie);
    const token = b.split("=")[1];
    expect(db.select().from(schema.authSessions).all().some((s) => s.tokenHash === token)).toBe(false);
  });
  it("logout invalidates the session on the server", async () => {
    const { cookie } = await setup();
    expect((await post("/auth/logout", {}, cookie)).status).toBe(200);
    expect((await call("/transactions", { cookie })).status).toBe(401);
  });
  it("idle timeout after 12 hours, absolute timeout after 30 days", async () => {
    const { cookie } = await setup();
    clock += 11 * 3600_000;
    expect((await call("/settings", { cookie })).status).toBe(200);
    clock += 13 * 3600_000;
    expect((await call("/settings", { cookie })).status).toBe(401);
    const c2 = cookieOf(await post("/auth/login", { username: USER, password: PASSWORD }));
    for (let i = 0; i < 70; i++) { clock += 11 * 3600_000; if ((await call("/settings", { cookie: c2 })).status === 401) { expect(i).toBeGreaterThanOrEqual(65); return; } }
    throw new Error("session outlived the absolute timeout");
  });
});

describe("brute force (A07-4) and generic errors", () => {
  it("locks out after 5 wrong passwords, even for the right one, and unlocks later", async () => {
    await setup();
    for (let i = 0; i < 4; i++) {
      const r = await post("/auth/login", { username: USER, password: `wrong ${i} password` });
      expect(r.status).toBe(401);
      expect((await r.json() as any).detail).toBe("Wrong username or password.");
    }
    expect((await post("/auth/login", { username: USER, password: "wrong again password" })).status).toBe(401);
    const locked = await post("/auth/login", { username: USER, password: PASSWORD });
    expect(locked.status).toBe(429);
    expect(Number(locked.headers.get("retry-after"))).toBeGreaterThan(0);
    clock += 61_000;
    expect((await post("/auth/login", { username: USER, password: PASSWORD })).status).toBe(200);
    const events = db.select().from(schema.securityEvents).all().map((e) => e.event);
    expect(events).toContain("login_failed");
    expect(events).toContain("lockout");
  });
});

describe("password change and recovery (A07-7)", () => {
  it("change needs the current password and signs out other devices", async () => {
    const { cookie } = await setup();
    const other = cookieOf(await post("/auth/login", { username: USER, password: PASSWORD }));
    expect((await post("/auth/password", { password: "not it at all", newPassword: "a brand new passphrase" }, cookie)).status).toBe(401);
    const ok = await post("/auth/password", { password: PASSWORD, newPassword: "a brand new passphrase" }, cookie);
    expect(ok.status).toBe(200);
    expect((await call("/settings", { cookie: other })).status).toBe(401);
    expect((await call("/settings", { cookie: cookieOf(ok) })).status).toBe(200);
  });
  it("a recovery code resets the password once and can't be reused", async () => {
    const { body, cookie } = await setup();
    const code = body.recoveryCodes[0];
    expect((await post("/auth/recover", { username: USER, code: "0000-0000-0000-0000-0000-0000-0000-0000", newPassword: "recovered passphrase" })).status).toBe(401);
    const r = await post("/auth/recover", { username: USER, code: code.toUpperCase().replace(/-/g, " "), newPassword: "recovered passphrase" });
    expect(r.status).toBe(200);
    expect((await r.json() as any).codesLeft).toBe(9);
    expect((await call("/settings", { cookie })).status).toBe(401);
    expect((await post("/auth/recover", { username: USER, code, newPassword: "another passphrase" })).status).toBe(401);
    expect((await post("/auth/login", { username: USER, password: "recovered passphrase" })).status).toBe(200);
  });
});

describe("owner reset: lost password and recovery codes (A07-7)", () => {
  const folders = new Set<string>(), removed: string[] = [];
  const ownerApp = () => {
    folders.clear(); removed.length = 0;
    app = createApp({ db, today: () => "2026-11-15", now: () => clock, ownerFolder: { exists: (n) => folders.has(n), remove: (n) => { removed.push(n); folders.delete(n); } } });
  };
  type Start = { folder: string; ticket: string; expiresInMinutes: number };

  it("is off without a data folder (e.g. the preview): 404", async () => {
    await setup();
    expect((await post("/auth/owner-reset/start", {})).status).toBe(404);
  });
  it("needs the folder: new password, every device signed out, new codes, username shown", async () => {
    ownerApp();
    const { cookie, body: first } = await setup();
    const s = await (await post("/auth/owner-reset/start", {})).json() as Start;
    expect(s.folder).toMatch(/^reset-[a-z0-9]{8}$/);
    expect(s.ticket.length).toBeGreaterThanOrEqual(43);
    // folder not created yet → 409, nothing changed
    expect((await post("/auth/owner-reset/finish", { ticket: s.ticket, newPassword: "owner new passphrase" })).status).toBe(409);
    expect((await call("/settings", { cookie })).status).toBe(200);
    folders.add(s.folder);
    expect((await post("/auth/owner-reset/finish", { ticket: s.ticket, newPassword: "short" })).status).toBe(400);
    const r = await post("/auth/owner-reset/finish", { ticket: s.ticket, newPassword: "owner new passphrase" });
    expect(r.status).toBe(200);
    const out = await r.json() as { username: string; recoveryCodes: string[] };
    expect(out.username).toBe(USER);
    expect(out.recoveryCodes).toHaveLength(10);
    expect(removed).toEqual([s.folder]);
    expect((await call("/settings", { cookie })).status).toBe(401);            // old session gone
    expect((await call("/settings", { cookie: cookieOf(r) })).status).toBe(200); // this browser signed in
    expect((await post("/auth/login", { username: USER, password: PASSWORD })).status).toBe(401);
    expect((await post("/auth/login", { username: USER, password: "owner new passphrase" })).status).toBe(200);
    expect((await post("/auth/recover", { username: USER, code: first.recoveryCodes[1], newPassword: "yet another phrase" })).status).toBe(401); // old codes void
    expect(logs.some((l) => l.includes("password_reset_by_owner"))).toBe(true);
    expect(logs.join("\n")).not.toContain(s.ticket);
  });
  it("a ticket works once, expires after 30 minutes, and a wrong ticket is refused even with a folder", async () => {
    ownerApp();
    await setup();
    const a = await (await post("/auth/owner-reset/start", {})).json() as Start;
    folders.add(a.folder);
    expect((await post("/auth/owner-reset/finish", { ticket: "x".repeat(43), newPassword: "owner new passphrase" })).status).toBe(401);
    expect((await post("/auth/owner-reset/finish", { ticket: a.ticket, newPassword: "owner new passphrase" })).status).toBe(200);
    expect((await post("/auth/owner-reset/finish", { ticket: a.ticket, newPassword: "owner other phrase" })).status).toBe(401);
    const b = await (await post("/auth/owner-reset/start", {})).json() as Start;
    folders.add(b.folder);
    clock += 31 * 60_000;
    expect((await post("/auth/owner-reset/finish", { ticket: b.ticket, newPassword: "owner other phrase" })).status).toBe(401);
  });
  it("there's nothing to reset before the account exists; start is rate-limited", async () => {
    ownerApp();
    expect((await post("/auth/owner-reset/start", {})).status).toBe(409);
    await setup();
    let last = 200;
    for (let i = 0; i < 25; i++) last = (await post("/auth/owner-reset/start", {})).status;
    expect(last).toBe(429);
  });
});

describe("CSRF (A01-5)", () => {
  it("refuses state changes from other sites or without origin information", async () => {
    const { cookie } = await setup();
    const body = JSON.stringify({ household_name: "Hacked" });
    const put = (headers: Record<string, string>) => app.request("/api/settings", { method: "PUT", body, headers: { "Content-Type": "application/json", cookie, ...headers } });
    expect((await put({})).status).toBe(403);
    expect((await put({ "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await put({ "sec-fetch-site": "same-site" })).status).toBe(403);
    expect((await put({ origin: "https://evil.example", host: "umbrel.local:8742" })).status).toBe(403);
    expect((await put({ origin: "http://umbrel.local:8742", host: "umbrel.local:8742" })).status).toBe(200);
    expect((await put({ "sec-fetch-site": "same-origin" })).status).toBe(200);
    expect(logs.some((l) => l.includes("csrf_blocked"))).toBe(true);
  });
});

describe("re-authentication for destructive actions (A06-4)", () => {
  it("removing example data needs the password again after 5 minutes", async () => {
    const { cookie } = await setup();
    await post("/example/start", {}, cookie);
    clock += 6 * 60_000;
    const r = await call("/example", { method: "DELETE", cookie });
    expect(r.status).toBe(403);
    expect((await r.json() as any).reauth).toBe(true);
    expect((await post("/auth/confirm", { password: "nope nope nope" }, cookie)).status).toBe(401);
    expect((await post("/auth/confirm", { password: PASSWORD }, cookie)).status).toBe(200);
    expect((await call("/example", { method: "DELETE", cookie })).status).toBe(200);
  });
});

describe("input and uploads (A05-4, A05-6)", () => {
  const upload = async (cookie: string, bytes: Uint8Array | string, name = "bank.csv") => {
    const form = new FormData();
    form.append("file", new File([bytes], name));
    return call("/import", { method: "POST", cookie, body: form });
  };
  it("refuses oversized, binary and Excel files, and malformed input", async () => {
    const { cookie } = await setup();
    expect((await upload(cookie, new Uint8Array(11 * 1024 * 1024).fill(65))).status).toBe(413);
    expect((await upload(cookie, new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]), "statement.csv")).status).toBe(400);
    expect((await upload(cookie, new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]), "export.csv")).status).toBe(400);
    expect((await upload(cookie, new Uint8Array([0x4d, 0x5a, 0x90, 0, 3]), "run.csv")).status).toBe(400);
    const bad = await call("/settings", { method: "PUT", cookie, headers: { "Content-Type": "application/json" }, body: "{not json" });
    expect(bad.status).toBe(400);
    expect((await call("/settings", { method: "PUT", cookie, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ home_country: "XX" }) })).status).toBe(400);
    expect((await call("/settings", { method: "PUT", cookie, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ household_name: "x".repeat(61) }) })).status).toBe(400);
    const form = new FormData();
    form.append("file", new File(["a;b\n1;2\n"], "x.csv")); form.append("mapping", "{broken");
    expect((await call("/import", { method: "POST", cookie, body: form })).status).toBe(400);
    expect((await call("/transactions/abc", { method: "PATCH", cookie, headers: { "Content-Type": "application/json" }, body: "{}" })).status).toBe(400);
  });
  it("body over 16 MB is refused before parsing", async () => {
    const { cookie } = await setup();
    const big = new Uint8Array(17 * 1024 * 1024);
    expect((await call("/tax/files", { method: "POST", cookie, headers: { "content-type": "application/octet-stream", "content-length": String(big.length), "x-file-name": "a.pdf" }, body: big })).status).toBe(413);
  });
  it("tax documents: PDF, images or text only, by content", async () => {
    const { cookie } = await setup();
    const put = (bytes: Uint8Array | string) => call("/tax/files", { method: "POST", cookie, headers: { "content-type": "application/octet-stream", "x-file-name": "doc.pdf" }, body: bytes });
    expect((await put(new Uint8Array([0x4d, 0x5a, 0x90, 0x00]))).status).toBe(400);
    expect((await put(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).status).toBe(400);
    expect((await put(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]))).status).toBe(200);
  });
  it("CSV export neutralises spreadsheet formulas", async () => {
    const { cookie } = await setup();
    await upload(cookie, '"Datum","Naam / Omschrijving","Rekening","Tegenrekening","Code","Af Bij","Bedrag (EUR)","Mutatiesoort","Mededelingen"\n"20260105","=HYPERLINK(""http://evil"")","NL01INGB0001","","BA","Af","10,00","Betaalautomaat","x"\n', "ing.csv");
    const csv = await (await call("/export/transactions.csv", { cookie })).text();
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).not.toMatch(/(^|,)"?=HYPERLINK/m);
  });
});

describe("secrets at rest (L-03, A04-4)", () => {
  it("the tax module's API key is stored encrypted and never returned", async () => {
    const { cookie } = await setup();
    const key = "sk-ant-test-1234567890abcdef";
    const r = await call("/tax/settings", { method: "PUT", cookie, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ apiKey: key }) });
    expect(r.status).toBe(200);
    const raw = db.get<{ value: string }>(sql`SELECT value FROM tax_kv WHERE key = 'settings'`)!.value;
    expect(raw.startsWith("enc:v1:")).toBe(true);
    expect(raw).not.toContain("sk-ant");
    const state = await (await call("/tax/state", { cookie })).text();
    expect(state).not.toContain(key);
    expect(await (await call("/tax/export", { cookie })).text()).not.toContain(key);
  });
});

describe("headers, errors and logging (A02-2, A09, A10-2)", () => {
  it("sends security headers; HSTS only over HTTPS", async () => {
    const r = await call("/auth/status");
    expect(r.headers.get("content-security-policy")).toMatch(/script-src 'self'(;|$)/);
    expect(r.headers.get("content-security-policy")).toMatch(/frame-ancestors 'self'/);
    expect(r.headers.get("content-security-policy")).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("referrer-policy")).toBe("same-origin");
    expect(r.headers.get("permissions-policy")).toBeTruthy();
    expect(r.headers.get("strict-transport-security")).toBeNull();
    expect((await call("/auth/status", { headers: { "x-forwarded-proto": "https" } })).headers.get("strict-transport-security")).toMatch(/max-age/);
  });
  it("unknown routes give a plain 404, and logs never contain the password", async () => {
    const { cookie } = await setup();
    expect((await call("/nope", { cookie })).status).toBe(404);
    await post("/auth/login", { username: USER, password: "my secret attempt 123" });
    await post("/auth/login", { username: USER, password: PASSWORD });
    expect(logs.join("\n")).not.toContain(PASSWORD);
    expect(logs.join("\n")).not.toContain("my secret attempt");
    expect(logs.join("\n")).not.toContain(cookie.split("=")[1]);
    for (const l of logs) expect(() => JSON.parse(l)).not.toThrow();
  });
  it("security events are kept and readable only when signed in", async () => {
    const { cookie } = await setup();
    await post("/auth/login", { username: USER, password: "wrong one here" });
    const events = (await (await call("/auth/events", { cookie })).json() as any).events.map((e: any) => e.event);
    expect(events).toEqual(expect.arrayContaining(["account_created", "login_failed"]));
  });
  it("rate-limits expensive operations", async () => {
    const { cookie } = await setup();
    let last = 200;
    for (let i = 0; i < 31; i++) last = (await call("/export/categories.csv", { cookie })).status;
    expect(last).toBe(429);
  });
});

describe("SSRF protection for logos (A01-4)", () => {
  it("only public addresses and host names", () => {
    for (const ip of ["127.0.0.1", "10.21.0.5", "172.17.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fc00::1", "fe80::1", "::ffff:127.0.0.1", "224.0.0.1"])
      expect(isPublicAddress(ip), ip).toBe(false);
    for (const ip of ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"]) expect(isPublicAddress(ip), ip).toBe(true);
    for (const h of ["127.0.0.1", "localhost", "umbrel.local", "intranet", "[::1]", "metadata.google.internal", "a..b", "x.onion"]) expect(isPublicHostname(h), h).toBe(false);
    expect(isPublicHostname("ah.nl")).toBe(true);
  });
  it("refuses internal URLs, odd ports and credentials without connecting", async () => {
    for (const u of ["http://127.0.0.1/", "http://[::1]/", "http://localhost/", "file:///etc/passwd", "https://ah.nl:8080/", "https://user:pw@ah.nl/", "gopher://ah.nl/"])
      expect(await safeGet(u), u).toBeNull();
  });
  it("logo fetcher ignores path tricks", async () => {
    const dir = mkdtempSync(join(tmpdir(), "logos-"));
    let asked = 0;
    const fetcher = makeLogoFetcher(dir, async () => { asked++; return null; });
    expect(await fetcher("../../etc")).toBeNull();
    expect(await fetcher("127.0.0.1")).toBeNull();
    expect(asked).toBe(0);
  });
});

describe("found by semgrep", () => {
  it("export doesn't reach Object prototype keys, and rules are always literal text", async () => {
    const { cookie } = await setup();
    for (const t of ["constructor", "__proto__", "hasOwnProperty", "toString"]) expect((await call(`/export/${t}.csv`, { cookie })).status, t).toBe(404);
    const cat = (await (await call("/categories", { cookie })).json() as any[])[0].id;
    await post("/rules", { pattern: "(a+)+$", categoryId: cat, asText: false }, cookie);
    const rules = await (await call("/rules", { cookie })).json() as any[];
    expect(rules.find((r) => !r.builtin).pattern).toBe("\\(a\\+\\)\\+\\$");
  });
});

describe("public address (tunnel): local page opens go there, nothing else does", () => {
  const req = (path: string, headers: Record<string, string> = {}, method = "GET") => {
    const h: Record<string, string> = { host: "192.168.178.56:8742", "sec-fetch-mode": "navigate", accept: "text/html", ...headers };
    return { method, path, header: (n: string) => h[n.toLowerCase()] ?? "" };
  };
  const pa = { url: "https://myfinances.example.com", redirect: true };
  it("accepts only a plain https address", () => {
    expect(cleanPublicAddress("https://App.Example.com/")).toBe("https://app.example.com");
    expect(cleanPublicAddress("")).toBe("");
    for (const bad of ["http://app.example.com", "https://app.example.com/x", "https://u:p@app.example.com", "https://app.example.com:8443", "https://localhost", "javascript:alert(1)"]) expect(cleanPublicAddress(bad), bad).toBeNull();
  });
  it("redirects only page opens that didn't come through Cloudflare", () => {
    expect(redirectTarget(req("/transactions?m=2026-11"), pa)).toBe("https://myfinances.example.com/transactions?m=2026-11");
    expect(redirectTarget(req("//evil.example/"), pa)).toBe("https://myfinances.example.com/");
    expect(redirectTarget(req("/?local"), pa)).toBeNull();
    expect(redirectTarget(req("/", { "cf-ray": "8abc-AMS" }), pa)).toBeNull();
    expect(redirectTarget(req("/", { host: "myfinances.example.com" }), pa)).toBeNull();
    expect(redirectTarget(req("/api/summary", { "sec-fetch-mode": "cors" }), pa)).toBeNull();
    expect(redirectTarget(req("/", { "sec-fetch-mode": "cors" }), pa)).toBeNull();
    expect(redirectTarget(req("/health"), pa)).toBeNull();
    expect(redirectTarget(req("/", {}, "POST"), pa)).toBeNull();
    expect(redirectTarget(req("/"), { ...pa, redirect: false })).toBeNull();
  });
  it("saves the address with a recent password; refuses bad ones", async () => {
    const { cookie } = await setup();
    const put = (body: unknown) => call("/settings/public-address", { method: "PUT", cookie, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const ok = await put({ url: "https://myfinances.example.com", redirect: true });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ url: "https://myfinances.example.com", redirect: true });
    expect((await put({ url: "http://myfinances.example.com", redirect: true })).status).toBe(400);
    expect((await put({ url: "https://myfinances.example.com", redirect: "yes" })).status).toBe(400);
    clock += 60 * 60_000; // the password check is old now
    const r = await put({ url: "https://myfinances.example.com", redirect: true });
    expect(r.status).toBe(403);
    expect((await r.json()).reauth).toBe(true);
  });
});

describe("username and password (the same sign-in as the other apps)", () => {
  it("needs a valid username at setup, and both at sign-in, with one generic message", async () => {
    expect((await post("/auth/setup", { password: PASSWORD })).status).toBe(400);
    expect((await post("/auth/setup", { username: "a", password: PASSWORD })).status).toBe(400);
    expect((await post("/auth/setup", { username: "bad name!", password: PASSWORD })).status).toBe(400);
    expect((await setup()).res.status).toBe(200);
    expect((await (await call("/auth/status")).json()).needsUsername).toBe(false);
    const wrongName = await post("/auth/login", { username: "someone", password: PASSWORD });
    const wrongPw = await post("/auth/login", { username: USER, password: "not the password at all" });
    expect(wrongName.status).toBe(401);
    expect(wrongPw.status).toBe(401);
    expect((await wrongName.json()).detail).toBe((await wrongPw.json()).detail); // no hint which one was wrong
    expect((await post("/auth/login", { username: "HOUSEHOLD", password: PASSWORD })).status).toBe(200); // case doesn't matter
    expect((await post("/auth/recover", { username: "someone", code: "0000-0000-0000-0000-0000-0000-0000-0000", newPassword: "recovered passphrase" })).status).toBe(401);
  });

  it("an account from before usernames chooses one at its next sign-in, once", async () => {
    await setup();
    db.update(schema.authUser).set({ username: null }).run(); // as made by 0.12 and earlier
    expect((await (await call("/auth/status")).json()).needsUsername).toBe(true);
    expect((await post("/auth/login", { username: "no!", password: PASSWORD })).status).toBe(401); // invalid name: nothing saved
    expect((await post("/auth/login", { username: "alex", password: "wrong password here" })).status).toBe(401); // wrong password: nothing saved
    expect(db.select().from(schema.authUser).get()!.username).toBeNull();
    expect((await post("/auth/login", { username: "Alex", password: PASSWORD })).status).toBe(200);
    expect(db.select().from(schema.authUser).get()!.username).toBe("alex");
    expect((await post("/auth/login", { username: "other", password: PASSWORD })).status).toBe(401); // fixed from now on
    expect((await post("/auth/login", { username: "alex", password: PASSWORD })).status).toBe(200);
  });
});

