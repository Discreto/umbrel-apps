"use strict";
// Several people (CLAUDE.md C-09): account requests approved by an admin, roles, each person's own lists and
// preferences, admin-only API keys and people, "seen" on new seasons, and the owner reset.

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { startUpstream, startApp, client, setupAccount, PASSWORD, FAKE_KEY } = require("./helpers");

const OTHER = "copper lantern meadow sixteen";
let up, env, admin;
before(async () => {
  up = await startUpstream();
  env = await startApp({ upstreamPort: up.port });
  admin = client(env.base);
  await setupAccount(admin);
});
after(async () => { if (env) await env.app.stop(); up.server.closeAllConnections(); up.server.close(); });

const reauth = (c, password = PASSWORD) => c.post("/api/auth/reauth", { password });
async function addPerson(username, role = "user") {
  await reauth(admin);
  const r = await admin.post("/api/admin/users", { username, password: OTHER, role });
  assert.equal(r.status, 201, r.text);
  const c = client(env.base, { ip: "10.0.0.9" });
  const l = await c.post("/api/auth/login", { username, password: OTHER });
  assert.equal(l.status, 200, l.text);
  assert.equal(l.json.recoveryCodes.length, 10, "their own recovery codes at the first sign-in");
  return { id: r.json.user.id, c };
}

test("account requests wait for an admin, without telling whether a name is taken", async () => {
  const anon = client(env.base, { ip: "10.0.0.2" });
  assert.equal((await anon.get("/api/auth/status")).json.signupOpen, true);
  assert.equal((await anon.post("/api/auth/signup", { username: "bruno", password: OTHER })).status, 202);
  assert.equal((await anon.post("/api/auth/signup", { username: "owner", password: OTHER })).status, 202, "taken: same answer");
  assert.equal((await anon.post("/api/auth/signup", { username: "x", password: OTHER })).status, 400);
  assert.equal((await anon.post("/api/auth/signup", { username: "short", password: "short" })).status, 400);
  // waiting: only the right password learns that
  assert.equal((await anon.post("/api/auth/login", { username: "bruno", password: "wrong password here" })).status, 401);
  const waiting = await anon.post("/api/auth/login", { username: "bruno", password: OTHER });
  assert.equal(waiting.status, 403);
  assert.match(waiting.json.error, /waiting/);
  const list = (await admin.get("/api/admin/users")).json.users;
  const bruno = list.find((u) => u.username === "bruno");
  assert.equal(bruno.status, "pending");
  admin.raw; // approving needs no password again
  env.app.services.db.prepare("UPDATE sessions SET reauth_at = 0").run();
  assert.equal((await admin.raw("PATCH", `/api/admin/users/${bruno.id}`, { status: "active" })).status, 200);
  const ok = await anon.post("/api/auth/login", { username: "bruno", password: OTHER });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.recoveryCodes.length, 10);
  assert.equal((await anon.post("/api/auth/login", { username: "bruno", password: OTHER })).json.recoveryCodes, undefined);
  // closed: refused
  assert.equal((await admin.raw("PUT", "/api/admin/signup", { open: false })).status, 200);
  assert.equal((await anon.post("/api/auth/signup", { username: "carla", password: OTHER })).status, 403);
  await admin.raw("PUT", "/api/admin/signup", { open: true });
});

test("signups are limited per IP", async () => {
  const anon = client(env.base, { ip: "10.0.0.3" });
  const codes = [];
  for (let i = 0; i < 6; i++) codes.push((await anon.post("/api/auth/signup", { username: `p${i}xx`, password: OTHER })).status);
  assert.deepEqual(codes.slice(0, 5), [202, 202, 202, 202, 202]);
  assert.equal(codes[5], 429);
});

test("each person has their own lists and preferences", async () => {
  const { c } = await addPerson("dora");
  await admin.post("/api/watchlist", { type: "movie", id: 2, name: "Sample Movie" });
  await admin.post("/api/feedback", { type: "tv", id: 1, kind: "watched", name: "Matlock" });
  await admin.post("/api/settings", { homeCountry: "PT", myServices: ["Netflix"] });
  const theirs = (await c.get("/api/library")).json;
  assert.deepEqual(theirs, { watched: [], watchlist: [] });
  const s = (await c.get("/api/settings")).json;
  assert.notEqual(s.homeCountry, "PT");
  assert.equal(s.hasTmdbKey, true, "the app-wide key works for everyone");
  // their changes stay theirs
  await c.post("/api/settings", { homeCountry: "ES" });
  assert.equal((await admin.get("/api/settings")).json.homeCountry, "PT");
  // deleting their data leaves the admin's
  await reauth(c, OTHER);
  assert.equal((await c.post("/api/data/delete-all", {})).status, 200);
  assert.equal((await admin.get("/api/library")).json.watchlist.length, 1);
});

test("API keys, people, the public address and everyone's activity are for admins", async () => {
  const { id, c } = await addPerson("eva");
  await reauth(c, OTHER);
  for (const [m, p, body] of [["GET", "/api/admin/users"], ["POST", "/api/admin/users", { username: "fred", password: OTHER }], ["PATCH", "/api/admin/users/1", { role: "user" }],
    ["DELETE", "/api/admin/users/1"], ["PUT", "/api/admin/signup", { open: false }], ["PUT", "/api/settings/public-address", { url: "", redirect: false }],
    ["POST", "/api/settings", { tmdbKey: FAKE_KEY }], ["POST", "/api/settings", { clear: ["omdbKey"] }]])
    assert.equal((await c.raw(m, p, body)).status, 403, `${m} ${p}`);
  assert.equal((await client(env.base).get("/api/admin/users")).status, 401);
  const own = (await c.get("/api/security/events?limit=100")).json.events;
  assert.ok(own.every((e) => e.userId === id), "a regular user sees only their own activity");
  const all = (await admin.get("/api/security/events?limit=100")).json.events;
  assert.ok(all.some((e) => e.event === "permission_denied" && e.username === "eva"));
});

test("the last admin is protected; changes need the password again and sign the person out", async () => {
  const { id, c } = await addPerson("gil");
  assert.equal((await admin.raw("PATCH", "/api/admin/users/1", { role: "user" })).status, 409, "not yourself");
  env.app.services.db.prepare("UPDATE sessions SET reauth_at = 0").run();
  assert.equal((await admin.raw("PATCH", `/api/admin/users/${id}`, { role: "admin" })).status, 401, "password again");
  await reauth(admin);
  assert.equal((await admin.raw("PATCH", `/api/admin/users/${id}`, { role: "admin" })).status, 200);
  assert.equal((await c.get("/api/library")).status, 401, "signed out by the change");
  assert.equal((await admin.raw("PATCH", `/api/admin/users/${id}`, { status: "nope" })).status, 400);
  assert.equal((await admin.raw("PATCH", "/api/admin/users/9999", { status: "active" })).status, 404);
  // a new password from an admin signs them out and works
  assert.equal((await admin.post(`/api/admin/users/${id}/password`, { newPassword: "a brand new passphrase" })).status, 200);
  assert.equal((await c.post("/api/auth/login", { username: "gil", password: "a brand new passphrase" })).status, 200);
  // removing someone removes their lists too
  await c.post("/api/watchlist", { type: "movie", id: 2, name: "Sample Movie" });
  assert.equal((await admin.del(`/api/admin/users/${id}`)).status, 200);
  assert.equal(env.app.services.db.prepare("SELECT COUNT(*) AS n FROM watchlist WHERE user_id = ?").get(id).n, 0);
  assert.equal((await c.get("/api/library")).status, 401);
});

test("a new season marked as seen stays away until a later episode", async () => {
  const { c } = await addPerson("hana");
  await c.post("/api/feedback", { type: "tv", id: 1, kind: "watched", name: "Matlock" });
  const first = (await c.get("/api/returning")).json.items.find((x) => x.type === "tv" && x.id === "1");
  assert.ok(first, "the series shows its coming season");
  assert.equal((await c.post("/api/returning/seen", { id: 1, date: "nope" })).status, 400);
  assert.equal((await c.post("/api/returning/seen", { id: -1, date: first.date })).status, 400);
  assert.equal((await c.post("/api/returning/seen", { id: 1, date: first.date })).status, 200);
  assert.equal((await c.get("/api/returning")).json.items.some((x) => x.type === "tv" && x.id === "1"), false);
  // an older mark doesn't hide a later episode
  await c.post("/api/returning/seen", { id: 1, date: "2000-01-01" });
  assert.equal((await c.get("/api/returning")).json.items.some((x) => x.type === "tv" && x.id === "1"), true);
});

test("owner reset: a folder in the data folder proves you own the server; unknown names only after that", async () => {
  const anon = client(env.base, { ip: "10.0.0.5" });
  assert.equal((await anon.post("/api/auth/owner-reset/start", {})).status, 400);
  const s = (await anon.post("/api/auth/owner-reset/start", { username: "owner" })).json;
  assert.match(s.folder, /^reset-[a-z2-9]{8}$/);
  assert.equal((await anon.post("/api/auth/owner-reset/finish", { ticket: s.ticket, newPassword: "violet harbour tractor nine" })).status, 409);
  assert.equal((await anon.post("/api/auth/owner-reset/finish", { ticket: "made-up", newPassword: "violet harbour tractor nine" })).status, 401);
  fs.mkdirSync(path.join(env.dataDir, s.folder));
  const r = await anon.post("/api/auth/owner-reset/finish", { ticket: s.ticket, newPassword: "violet harbour tractor nine" });
  assert.equal(r.status, 200);
  assert.equal(r.json.recoveryCodes.length, 10);
  assert.equal(fs.existsSync(path.join(env.dataDir, s.folder)), false, "the folder is cleaned up");
  assert.equal((await admin.get("/api/library")).status, 401, "every device signed out");
  const u = (await anon.post("/api/auth/owner-reset/start", { username: "nobody" })).json;
  fs.mkdirSync(path.join(env.dataDir, u.folder));
  assert.equal((await anon.post("/api/auth/owner-reset/finish", { ticket: u.ticket, newPassword: "violet harbour tractor nine" })).status, 404);
});
