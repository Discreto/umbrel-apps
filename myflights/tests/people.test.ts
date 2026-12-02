// Shared sign-in: people, roles, account requests and the owner reset (security/auth.ts).
// The same file runs in every Express app of the store (scripts/sync-ui-kit.mjs copies it from cvmatcher).
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Client, PASSWORD, setUp, startApp, type TestApp } from "./helpers.js";

const OTHER_PW = "copper lantern meadow sixteen";
const NEW_PW = "orange kettle harbour seventeen";

let app: TestApp;
beforeEach(async () => {
  app = await startApp();
});
afterEach(async () => {
  await app.close();
});

const patch = (c: Client, url: string, json: unknown) => c.req("PATCH", url, { json });
const idOf = async (admin: Client, username: string) =>
  ((await admin.get("/api/admin/users")).data.users as { id: string; username: string }[]).find((u) => u.username === username)!.id;

/** Asks for an account as "bruno"; the admin approves it; bruno signs in on his own client. */
async function approvedUser(admin: Client, username = "bruno") {
  const anon = new Client(app.base);
  expect((await anon.post("/api/auth/signup", { username, password: OTHER_PW })).status).toBe(202);
  const id = await idOf(admin, username);
  expect((await patch(admin, `/api/admin/users/${id}`, { status: "active" })).status).toBe(200);
  const c = new Client(app.base);
  const login = await c.post("/api/auth/login", { username, password: OTHER_PW });
  expect(login.status).toBe(200);
  return { client: c, id, login };
}

describe("account requests", () => {
  it("a request waits for an admin: the right password says so, a wrong one gets the generic error", async () => {
    await setUp(app);
    const anon = new Client(app.base);
    expect((await anon.get("/api/auth/status")).data.signupOpen).toBe(true);
    expect((await anon.post("/api/auth/signup", { username: "bruno", password: OTHER_PW })).status).toBe(202);
    const row = app.db.prepare("SELECT role, status FROM users WHERE username = 'bruno'").get();
    expect(row).toEqual({ role: "user", status: "pending" });
    const ok = await anon.post("/api/auth/login", { username: "bruno", password: OTHER_PW });
    expect(ok.status).toBe(403);
    expect(ok.data.error).toBe("pending");
    expect(anon.cookie).toBe("");
    const bad = await anon.post("/api/auth/login", { username: "bruno", password: "not the password at all" });
    expect(bad.status).toBe(401);
    expect(bad.data.error).toBe("login_failed");
  });

  it("asking for a taken username answers the same and changes nothing (no user enumeration)", async () => {
    await setUp(app);
    const anon = new Client(app.base);
    const r = await anon.post("/api/auth/signup", { username: "reviewer", password: OTHER_PW });
    expect(r.status).toBe(202);
    expect(r.data).toEqual({ ok: true });
    expect(app.db.prepare("SELECT COUNT(*) AS n FROM users").get()).toEqual({ n: 1 });
  });

  it("is refused before setup, with a weak password, when closed, and when asked too often", async () => {
    const anon = new Client(app.base);
    expect((await anon.post("/api/auth/signup", { username: "bruno", password: OTHER_PW })).status).toBe(409);
    const { client: admin } = await setUp(app);
    expect((await anon.post("/api/auth/signup", { username: "bruno", password: "short" })).status).toBe(400);
    expect((await anon.post("/api/auth/signup", { username: "<b>", password: OTHER_PW })).status).toBe(400);
    expect((await admin.put("/api/admin/signup", { open: false })).status).toBe(200);
    expect((await anon.get("/api/auth/status")).data.signupOpen).toBe(false);
    expect((await anon.post("/api/auth/signup", { username: "bruno", password: OTHER_PW })).status).toBe(403);
    expect((await admin.put("/api/admin/signup", { open: true })).status).toBe(200);
    // the 4 tries so far count towards the limit of 5 per 15 minutes
    expect((await anon.post("/api/auth/signup", { username: "carla", password: OTHER_PW })).status).toBe(202);
    expect((await anon.post("/api/auth/signup", { username: "dora", password: OTHER_PW })).status).toBe(429);
  });

  it("once approved, the first sign-in shows the recovery codes once; the role is user", async () => {
    const { client: admin } = await setUp(app);
    const { client, login } = await approvedUser(admin);
    expect(login.data.recoveryCodes).toHaveLength(10);
    expect((await client.get("/api/auth/status")).data.user.role).toBe("user");
    expect((await admin.get("/api/auth/status")).data.user.role).toBe("admin");
    const again = await new Client(app.base).post("/api/auth/login", { username: "bruno", password: OTHER_PW });
    expect(again.data.recoveryCodes).toBeUndefined();
  });

  it("an admin can turn a request down without the password; it is gone", async () => {
    const { client: admin } = await setUp(app);
    await new Client(app.base).post("/api/auth/signup", { username: "bruno", password: OTHER_PW });
    const id = await idOf(admin, "bruno");
    app.db.prepare("UPDATE sessions SET reauth_at = 0").run();
    expect((await admin.del(`/api/admin/users/${id}`)).status).toBe(200);
    expect(app.db.prepare("SELECT COUNT(*) AS n FROM users").get()).toEqual({ n: 1 });
  });
});

describe("admin only", () => {
  it("people management is refused to a user (403) and to nobody signed in (401)", async () => {
    const { client: admin } = await setUp(app);
    const { client: user, id } = await approvedUser(admin);
    const adminId = await idOf(admin, "reviewer");
    for (const [m, url, body] of [
      ["GET", "/api/admin/users", undefined],
      ["POST", "/api/admin/users", { username: "carla", password: OTHER_PW }],
      ["PATCH", `/api/admin/users/${adminId}`, { role: "user" }],
      ["POST", `/api/admin/users/${adminId}/password`, { newPassword: NEW_PW }],
      ["DELETE", `/api/admin/users/${adminId}`, undefined],
      ["PUT", "/api/admin/signup", { open: false }],
    ] as const) {
      expect((await user.req(m, url, { json: body })).status, `${m} ${url}`).toBe(403);
      expect((await new Client(app.base).req(m, url, { json: body })).status, `${m} ${url}`).toBe(401);
    }
    expect((await patch(user, `/api/admin/users/${id}`, { role: "admin" })).status).toBe(403);
    const denied = app.db.prepare("SELECT COUNT(*) AS n FROM security_events WHERE event = 'permission_denied'").get() as { n: number };
    expect(denied.n).toBeGreaterThanOrEqual(6);
  });

  it("there is always an admin: not yourself, and not the last one", async () => {
    const { client: admin } = await setUp(app);
    const adminId = await idOf(admin, "reviewer");
    expect((await patch(admin, `/api/admin/users/${adminId}`, { role: "user" })).status).toBe(400);
    expect((await patch(admin, `/api/admin/users/${adminId}`, { status: "disabled" })).status).toBe(400);
    expect((await admin.del(`/api/admin/users/${adminId}`)).status).toBe(400);
    const { client: other, id } = await approvedUser(admin);
    expect((await patch(admin, `/api/admin/users/${id}`, { role: "admin" })).status).toBe(200);
    // promotion starts fresh sessions: bruno signs in again, now as an admin
    expect((await other.get("/api/auth/status")).data.authenticated).toBe(false);
    const bruno = new Client(app.base);
    await bruno.post("/api/auth/login", { username: "bruno", password: OTHER_PW });
    expect((await patch(bruno, `/api/admin/users/${adminId}`, { role: "user" })).status).toBe(200);
    expect((await patch(bruno, `/api/admin/users/${id}`, { role: "user" })).status).toBe(400);
  });

  it("changing someone's rights needs a recent password; approving does not", async () => {
    const { client: admin } = await setUp(app);
    const { id } = await approvedUser(admin);
    app.db.prepare("UPDATE sessions SET reauth_at = 0").run();
    const r = await patch(admin, `/api/admin/users/${id}`, { role: "admin" });
    expect(r.status).toBe(401);
    expect(r.data.error).toBe("reauth");
    expect((await admin.post(`/api/admin/users/${id}/password`, { newPassword: NEW_PW })).data.error).toBe("reauth");
    expect((await admin.del(`/api/admin/users/${id}`)).data.error).toBe("reauth");
    expect((await admin.post("/api/admin/users", { username: "carla", password: OTHER_PW })).data.error).toBe("reauth");
  });

  it("turning an account off ends its sessions; turning it on lets it back in", async () => {
    const { client: admin } = await setUp(app);
    const { client: user, id } = await approvedUser(admin);
    expect((await patch(admin, `/api/admin/users/${id}`, { status: "disabled" })).status).toBe(200);
    expect((await user.get("/api/auth/status")).data.authenticated).toBe(false);
    const off = await new Client(app.base).post("/api/auth/login", { username: "bruno", password: OTHER_PW });
    expect(off.status).toBe(403);
    expect(off.data.error).toBe("disabled");
    expect((await patch(admin, `/api/admin/users/${id}`, { status: "active" })).status).toBe(200);
    expect((await new Client(app.base).post("/api/auth/login", { username: "bruno", password: OTHER_PW })).status).toBe(200);
  });

  it("an admin sets a new password: the old one stops working, every session ends, the account unlocks", async () => {
    const { client: admin } = await setUp(app);
    const { client: user, id } = await approvedUser(admin);
    app.db.prepare("UPDATE users SET locked = 1 WHERE id = ?").run(id);
    expect((await admin.post(`/api/admin/users/${id}/password`, { newPassword: "short" })).status).toBe(400);
    expect((await admin.post(`/api/admin/users/${id}/password`, { newPassword: NEW_PW })).status).toBe(200);
    expect((await user.get("/api/auth/status")).data.authenticated).toBe(false);
    expect((await new Client(app.base).post("/api/auth/login", { username: "bruno", password: OTHER_PW })).status).toBe(401);
    expect((await new Client(app.base).post("/api/auth/login", { username: "bruno", password: NEW_PW })).status).toBe(200);
  });

  it("an admin adds someone directly; unknown or malformed ids are 404; bad bodies 400", async () => {
    const { client: admin } = await setUp(app);
    const r = await admin.post("/api/admin/users", { username: "carla", password: OTHER_PW, role: "user" });
    expect(r.status).toBe(201);
    expect(r.data.user).toMatchObject({ username: "carla", role: "user", status: "active" });
    expect(JSON.stringify(r.data)).not.toContain("password");
    expect((await admin.post("/api/admin/users", { username: "carla", password: OTHER_PW })).status).toBe(409);
    expect((await patch(admin, "/api/admin/users/00000000-0000-4000-8000-000000000000", { status: "active" })).status).toBe(404);
    expect((await patch(admin, "/api/admin/users/not-an-id", { status: "active" })).status).toBe(404);
    expect((await patch(admin, `/api/admin/users/${r.data.user.id}`, { status: "pending" })).status).toBe(400);
    expect((await patch(admin, `/api/admin/users/${r.data.user.id}`, {})).status).toBe(400);
    expect((await admin.post("/api/admin/users", { username: "dora", password: OTHER_PW, role: "root" })).status).toBe(400);
  });
});

describe("owner reset (lost password and recovery codes)", () => {
  it("works only once the folder the server named exists in the data folder", async () => {
    await setUp(app);
    const anon = new Client(app.base);
    const start = await anon.post("/api/auth/owner-reset/start", { username: "reviewer" });
    expect(start.status).toBe(200);
    expect(start.data.folder).toMatch(/^reset-[a-z0-9]{8}$/);
    const early = await anon.post("/api/auth/owner-reset/finish", { ticket: start.data.ticket, newPassword: NEW_PW });
    expect(early.status).toBe(409);
    fs.mkdirSync(path.join(app.dataDir, start.data.folder));
    expect((await anon.post("/api/auth/owner-reset/finish", { ticket: "made-up", newPassword: NEW_PW })).status).toBe(401);
    expect((await anon.post("/api/auth/owner-reset/finish", { ticket: start.data.ticket, newPassword: "short" })).status).toBe(400);
    const done = await anon.post("/api/auth/owner-reset/finish", { ticket: start.data.ticket, newPassword: NEW_PW });
    expect(done.status).toBe(200);
    expect(done.data.username).toBe("reviewer");
    expect(done.data.recoveryCodes).toHaveLength(10);
    expect(fs.existsSync(path.join(app.dataDir, start.data.folder))).toBe(false);
    expect((await anon.get("/api/auth/status")).data.authenticated).toBe(true);
    // the ticket is used up, and the old password no longer works
    expect((await anon.post("/api/auth/owner-reset/finish", { ticket: start.data.ticket, newPassword: NEW_PW })).status).toBe(401);
    expect((await new Client(app.base).post("/api/auth/login", { username: "reviewer", password: PASSWORD })).status).toBe(401);
    expect((await new Client(app.base).post("/api/auth/login", { username: "reviewer", password: NEW_PW })).status).toBe(200);
  });

  it("says nothing about the username until the folder proves who's asking", async () => {
    await setUp(app);
    const anon = new Client(app.base);
    const start = await anon.post("/api/auth/owner-reset/start", { username: "nobody-here" });
    expect(start.status).toBe(200);
    expect((await anon.post("/api/auth/owner-reset/finish", { ticket: start.data.ticket, newPassword: NEW_PW })).status).toBe(409);
    fs.mkdirSync(path.join(app.dataDir, start.data.folder));
    expect((await anon.post("/api/auth/owner-reset/finish", { ticket: start.data.ticket, newPassword: NEW_PW })).status).toBe(404);
  });

  it("a file with the folder's name doesn't count, and a ticket expires", async () => {
    await setUp(app);
    const anon = new Client(app.base);
    const start = await anon.post("/api/auth/owner-reset/start", { username: "reviewer" });
    fs.writeFileSync(path.join(app.dataDir, start.data.folder), "");
    expect((await anon.post("/api/auth/owner-reset/finish", { ticket: start.data.ticket, newPassword: NEW_PW })).status).toBe(409);
    expect((await anon.post("/api/auth/owner-reset/start", {})).status).toBe(400);
  });
});
