/**
 * Several people (CLAUDE.md C-09): account requests approved by an admin, roles, each person's own finances
 * in their own database, admin-only routes, and the owner reset for a named account.
 */
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../server/src/app";
import { orderedMigrations, runMigrations } from "../server/src/db/migrate";
import * as schema from "../server/src/db/schema";
import { seed } from "../server/src/db/seed";
import type { DB } from "../server/src/db/types";
import { peopleData } from "../server/src/people-data";
import { setLogSink } from "../server/src/security/log";

const MIG = join(__dirname, "../server/drizzle");
const migrations = orderedMigrations(JSON.parse(readFileSync(join(MIG, "meta/_journal.json"), "utf8")),
  Object.fromEntries(readdirSync(MIG).filter((f) => f.endsWith(".sql")).map((f) => [f.replace(/\.sql$/, ""), readFileSync(join(MIG, f), "utf8")])));
const fresh = () => { const d = drizzle(new Database(":memory:"), { schema }); runMigrations(d, migrations); seed(d); return d; };

const SAME = { "sec-fetch-site": "same-origin" };
const PASSWORD = "correct horse battery staple";
const OTHER = "copper lantern meadow sixteen";
let app: ReturnType<typeof createApp>;
let main: ReturnType<typeof fresh>;
let files: Map<string, DB>;
let removed: string[];
let folders: Set<string>;
let clock: number;

beforeEach(() => {
  setLogSink(() => {});
  main = fresh();
  files = new Map(); removed = []; folders = new Set();
  clock = Date.parse("2026-11-15T12:00:00Z");
  const people = peopleData({ open: (k) => { const d = fresh(); files.set(k, d); return d; }, remove: (k) => { removed.push(k); files.delete(k); } });
  app = createApp({ db: main, people, today: () => "2026-11-15", now: () => clock,
    ownerFolder: { exists: (n) => folders.has(n), remove: (n) => { folders.delete(n); } } });
});

const req = (method: string, path: string, body?: unknown, cookie?: string) =>
  app.request(`/api${path}`, { method, headers: { ...SAME, ...(cookie ? { cookie } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
const cookieOf = (res: Response) => (res.headers.get("set-cookie") || "").split(";")[0];
async function admin() {
  const res = await req("POST", "/auth/setup", { username: "alex", password: PASSWORD });
  expect(res.status).toBe(200);
  return cookieOf(res);
}
async function login(username: string, password = OTHER) {
  const res = await req("POST", "/auth/login", { username, password });
  return { res, cookie: cookieOf(res), body: await res.json() as { recoveryCodes?: string[]; detail?: string } };
}
async function addPerson(adminCookie: string, username = "bruno", role = "user") {
  const res = await req("POST", "/admin/users", { username, password: OTHER, role }, adminCookie);
  expect(res.status).toBe(201);
  const { user } = await res.json() as { user: { id: number } };
  const l = await login(username);
  expect(l.res.status).toBe(200);
  return { id: user.id, cookie: l.cookie, codes: l.body.recoveryCodes };
}

describe("account requests", () => {
  it("are off by default, then wait for an admin, without telling whether a name is taken", async () => {
    const a = await admin();
    expect((await req("POST", "/auth/signup", { username: "bruno", password: OTHER })).status).toBe(403);
    expect((await req("PUT", "/admin/signup", { open: true }, a)).status).toBe(200);
    expect(await (await req("GET", "/auth/status")).json()).toMatchObject({ signupOpen: true });
    expect((await req("POST", "/auth/signup", { username: "bruno", password: OTHER })).status).toBe(202);
    expect((await req("POST", "/auth/signup", { username: "alex", password: OTHER })).status).toBe(202); // taken: same answer
    expect((await req("POST", "/auth/signup", { username: "x", password: OTHER })).status).toBe(400);
    // waiting: only the right password learns that
    expect((await login("bruno", "wrong password here")).res.status).toBe(401);
    const waiting = await login("bruno");
    expect(waiting.res.status).toBe(403);
    expect(waiting.body.detail).toMatch(/waiting/);
    const list = await (await req("GET", "/admin/users", undefined, a)).json() as { users: { id: number; username: string; status: string }[] };
    const bruno = list.users.find((u) => u.username === "bruno")!;
    expect(bruno.status).toBe("pending");
    expect((await req("PATCH", `/admin/users/${bruno.id}`, { status: "active" }, a)).status).toBe(200); // approving needs no password again
    const ok = await login("bruno");
    expect(ok.res.status).toBe(200);
    expect(ok.body.recoveryCodes).toHaveLength(10); // their own codes at the first sign-in
    expect((await login("bruno")).body.recoveryCodes).toBeUndefined();
  });

  it("are limited per IP and refused before setup", async () => {
    expect((await req("POST", "/auth/signup", { username: "early", password: OTHER })).status).toBe(409);
    const a = await admin();
    await req("PUT", "/admin/signup", { open: true }, a);
    const codes = [];
    for (let i = 0; i < 6; i++) codes.push((await req("POST", "/auth/signup", { username: `p${i}xx`, password: OTHER })).status);
    expect(codes.slice(0, 4)).toEqual([202, 202, 202, 202]);
    expect(codes[5]).toBe(429);
  });
});

describe("each person's own finances", () => {
  it("keeps them in separate databases: nothing of one person reaches another", async () => {
    const a = await admin();
    const b = await addPerson(a);
    expect((await req("POST", "/trips", { name: "Lisbon", country: "PT", startDate: "2026-05-01", endDate: "2026-05-08" }, a)).status).toBe(200);
    expect((await req("PUT", "/settings", { household_name: "Alex and Sam" }, a)).status).toBe(200);
    const theirTrips = await (await req("GET", "/trips", undefined, b.cookie)).json() as unknown[];
    expect(theirTrips).toEqual([]);
    expect((await (await req("GET", "/settings", undefined, b.cookie)).json() as { household_name: string }).household_name).toBe("Us");
    const mine = await (await req("GET", "/trips", undefined, a)).json() as { id: number }[];
    expect(mine).toHaveLength(1);
    // the id of my trip means nothing in their database
    expect((await req("DELETE", `/trips/${mine[0].id}`, undefined, b.cookie)).status).not.toBe(500);
    expect(await (await req("GET", "/trips", undefined, a)).json()).toHaveLength(1);
    expect(files.size).toBe(1); // bruno's database; alex's finances stay in the main one
    // the main database's app-wide settings aren't part of anyone's finances
    await req("PUT", "/admin/signup", { open: true }, a);
    expect(await (await req("GET", "/settings", undefined, a)).json()).not.toHaveProperty("signup_open");
  });

  it("removing a person deletes their database; the app refuses data access without one", async () => {
    const a = await admin();
    const b = await addPerson(a);
    expect((await req("GET", "/trips", undefined, b.cookie)).status).toBe(200); // opens their database
    const key = [...files.keys()][0];
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    expect((await req("DELETE", `/admin/users/${b.id}`, undefined, a)).status).toBe(200);
    expect(removed).toEqual([key]);
    expect((await req("GET", "/trips", undefined, b.cookie)).status).toBe(401);
    // without per-person databases (the browser preview), someone else's finances can't be reached at all: fail closed
    const c = await addPerson(a, "carla");
    const preview = createApp({ db: main, now: () => clock });
    const get = (cookie: string) => preview.request("/api/trips", { headers: { ...SAME, cookie } });
    expect((await get(c.cookie)).status).toBe(503);
    expect((await get(a)).status).toBe(200);
  });
});

describe("roles (A01)", () => {
  it("keeps people and app-wide settings for admins, and logs refusals", async () => {
    const a = await admin();
    const b = await addPerson(a);
    for (const [m, p, body] of [["GET", "/admin/users"], ["POST", "/admin/users", { username: "carla", password: OTHER }], ["PATCH", "/admin/users/1", { role: "user" }],
      ["DELETE", "/admin/users/1"], ["PUT", "/admin/signup", { open: true }], ["PUT", "/settings/public-address", { url: "", redirect: false }]] as const)
      expect((await req(m, p, body, b.cookie)).status, `${m} ${p}`).toBe(403);
    expect((await req("GET", "/admin/users")).status).toBe(401);
    const events = await (await req("GET", "/auth/events", undefined, a)).json() as { events: { event: string }[] };
    expect(events.events.some((e) => e.event === "permission_denied")).toBe(true);
    // a regular user sees only their own activity
    const own = await (await req("GET", "/auth/events", undefined, b.cookie)).json() as { events: { userId: number | null }[] };
    expect(own.events.every((e) => e.userId === b.id)).toBe(true);
  });

  it("protects the last admin, needs the password again for changes, and signs out whoever's rights change", async () => {
    const a = await admin();
    const b = await addPerson(a);
    expect((await req("PATCH", "/admin/users/1", { role: "user" }, a)).status).toBe(409); // not yourself
    clock += 10 * 60_000; // the password was entered more than 5 minutes ago
    expect((await req("PATCH", `/admin/users/${b.id}`, { role: "admin" }, a)).status).toBe(403);
    await req("POST", "/auth/confirm", { password: PASSWORD }, a);
    expect((await req("PATCH", `/admin/users/${b.id}`, { role: "admin" }, a)).status).toBe(200);
    expect((await req("GET", "/trips", undefined, b.cookie)).status).toBe(401); // signed out by the change
    const b2 = (await login("bruno")).cookie;
    await req("POST", "/auth/confirm", { password: OTHER }, b2);
    expect((await req("PATCH", "/admin/users/1", { status: "disabled" }, b2)).status).toBe(200); // another admin remains
    expect((await req("GET", "/trips", undefined, a)).status).toBe(401);
    expect((await login("alex", PASSWORD)).res.status).toBe(403);
    expect((await req("PATCH", `/admin/users/${b.id}`, { role: "user" }, b2)).status).toBe(409); // yourself
    expect((await req("PATCH", "/admin/users/999", { status: "active" }, b2)).status).toBe(404);
    expect((await req("PATCH", "/admin/users/1", { status: "nope" }, b2)).status).toBe(400);
  });

  it("lets an admin set a new password, which signs that person out", async () => {
    const a = await admin();
    const b = await addPerson(a);
    expect((await req("POST", `/admin/users/${b.id}/password`, { newPassword: "a brand new passphrase" }, a)).status).toBe(200);
    expect((await req("GET", "/trips", undefined, b.cookie)).status).toBe(401);
    expect((await login("bruno", "a brand new passphrase")).res.status).toBe(200);
  });
});

describe("owner reset for a named account (A07-7)", () => {
  it("resets the named person once the folder exists, and only then says a name is unknown", async () => {
    const a = await admin();
    await addPerson(a);
    expect((await req("POST", "/auth/owner-reset/start", {})).status).toBe(400); // several people: say whose
    const s = await (await req("POST", "/auth/owner-reset/start", { username: "bruno" })).json() as { folder: string; ticket: string };
    expect((await req("POST", "/auth/owner-reset/finish", { ticket: s.ticket, newPassword: "owner set this one" })).status).toBe(409);
    folders.add(s.folder);
    const r = await req("POST", "/auth/owner-reset/finish", { ticket: s.ticket, newPassword: "owner set this one" });
    expect(r.status).toBe(200);
    expect(((await r.json()) as { username: string }).username).toBe("bruno");
    expect((await login("bruno", "owner set this one")).res.status).toBe(200);
    expect((await login("alex", PASSWORD)).res.status).toBe(200); // the others are untouched
    const u = await (await req("POST", "/auth/owner-reset/start", { username: "nobody" })).json() as { folder: string; ticket: string };
    folders.add(u.folder);
    expect((await req("POST", "/auth/owner-reset/finish", { ticket: u.ticket, newPassword: "owner set this one" })).status).toBe(404);
  });
});
