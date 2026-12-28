import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { accountPace } from "@finances/shared";
import { createApp } from "../server/src/app";
import { orderedMigrations, runMigrations } from "../server/src/db/migrate";
import * as schema from "../server/src/db/schema";
import { seed } from "../server/src/db/seed";
import { peopleData } from "../server/src/people-data";

const MIG = join(__dirname, "../server/drizzle");
const migrations = orderedMigrations(JSON.parse(readFileSync(join(MIG, "meta/_journal.json"), "utf8")),
  Object.fromEntries(readdirSync(MIG).filter((f) => f.endsWith(".sql")).map((f) => [f.replace(/\.sql$/, ""), readFileSync(join(MIG, f), "utf8")])));
const newDb = () => { const s = new Database(":memory:"); s.pragma("foreign_keys = ON"); const db = drizzle(s, { schema }); runMigrations(db, migrations); seed(db); return db; };
const PASSWORD = "correct horse battery staple";
let app: ReturnType<typeof createApp>, cookie: string;

const req = (path: string, init: RequestInit = {}, as = cookie) => app.request(path, { ...init, headers: { "sec-fetch-site": "same-origin", ...(as ? { cookie: as } : {}), ...(init.headers as Record<string, string> || {}) } });
const call = async (method: string, path: string, body?: unknown, as = cookie) => {
  const r = await req(`/api${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }) }, as);
  return { status: r.status, body: await r.json() as any };
};
const IBAN = "NL11INGB0001234567";
const list = async (as = cookie) => (await call("GET", "/goals", undefined, as)).body.goals as any[];
const add = (b: Record<string, unknown>, as = cookie) => call("POST", "/goals", { name: "Kitchen", targetCents: 100000, ...b }, as);
beforeEach(async () => {
  const db = newDb();
  app = createApp({ db, today: () => "2026-11-15", now: () => Date.parse("2026-11-15T12:00:00Z"), secretKey: new Uint8Array(32).fill(7), people: peopleData({ open: () => newDb(), remove: () => {} }) });
  const r = await req("/api/auth/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "household", password: PASSWORD }) }, "");
  cookie = (r.headers.get("set-cookie") || "").split(";")[0];
  await call("PUT", "/accounts", { account: "Savings", name: "Savings", kind: "savings", manualBalanceCents: 40000 });
});

describe("savings goals", () => {
  it("an amount you enter: what is left and what it takes per month", async () => {
    await add({ savedCents: 40000, targetDate: "2027-05-01" });
    expect((await list())[0]).toMatchObject({ currentCents: 40000, leftCents: 60000, perMonthCents: 10000, done: false, late: false, paceCents: null });
  });
  it("follows an account's balance, which counts for one goal only", async () => {
    const { id } = (await add({ account: "Savings", savedCents: 999 })).body;
    expect((await list())[0]).toMatchObject({ currentCents: 40000, savedCents: 0, accountName: "Savings", perMonthCents: null });
    await call("PUT", "/accounts", { account: "Savings", manualBalanceCents: 120000 });
    expect((await list())[0]).toMatchObject({ currentCents: 120000, leftCents: 0, done: true });
    expect((await add({ name: "Car", account: "Savings" })).status).toBe(400);
    expect((await call("PUT", `/goals/${id}`, { name: "Kitchen", targetCents: 200000, account: "Savings" })).status).toBe(200); // itself
  });
  it("a date that has passed, and one this month", async () => {
    await add({ name: "Late", targetDate: "2026-11-14" }); await add({ name: "Now", targetDate: "2026-11-30" });
    const goals = await list();
    expect(goals.find((g) => g.name === "Late")).toMatchObject({ late: true, perMonthCents: null });
    expect(goals.find((g) => g.name === "Now")).toMatchObject({ late: false, perMonthCents: 100000 });
  });
  it("the pace is the average of the last three full months, when they are there", () => {
    const tx = (date: string, amountCents: number, account = IBAN) => ({ date, amountCents, account });
    const months = [tx("2026-08-01", 30000), tx("2026-09-01", 30000), tx("2026-10-01", 30000), tx("2026-10-20", -9000), tx("2026-10-20", 99999, "other"), tx("2026-11-02", 50000)];
    expect(accountPace(months, IBAN, "2026-11-15")).toBe(27000);
    expect(accountPace(months.slice(1), IBAN, "2026-11-15")).toBeNull(); // too short
    expect(accountPace(months, IBAN, "2027-06-15")).toBeNull(); // too old
    expect(accountPace(months, "nope", "2026-11-15")).toBeNull();
  });
  it("refuses bad values", async () => {
    for (const b of [{ name: " " }, { name: "x".repeat(61) }, { targetCents: 0 }, { targetCents: -5 }, { targetCents: 1.5 }, { targetCents: "100" }, { targetCents: null }, { targetDate: "2026-02-30" }, { targetDate: "2026-13-40" }, { targetDate: "soon" }, { targetDate: 5 }, { account: "Not mine" }, { savedCents: -1 }, { savedCents: "5" }])
      expect((await add(b)).status, JSON.stringify(b)).toBe(400);
    expect(await list()).toEqual([]);
  });
  it("edits and deletes; an unknown goal is a 404", async () => {
    const { id } = (await add({})).body;
    await call("PUT", `/goals/${id}`, { name: "New kitchen", targetCents: 5000 });
    expect((await list())[0]).toMatchObject({ name: "New kitchen", targetCents: 5000 });
    expect((await call("PUT", "/goals/999", { name: "x", targetCents: 5 })).status).toBe(404);
    expect((await call("DELETE", "/goals/999")).status).toBe(404);
    expect((await call("DELETE", "/goals/abc")).status).toBe(400);
    expect((await call("DELETE", `/goals/${id}`)).status).toBe(200);
    expect(await list()).toEqual([]);
  });
  it("needs a sign-in and the same site", async () => {
    expect((await call("GET", "/goals", undefined, "")).status).toBe(401);
    expect((await add({}, "")).status).toBe(401);
    expect((await req("/api/goals", { method: "POST", headers: { "sec-fetch-site": "cross-site", "Content-Type": "application/json" }, body: JSON.stringify({ name: "x", targetCents: 5 }) })).status).toBe(403);
    expect(await list()).toEqual([]);
  });
  it("are private to each person", async () => {
    const { id } = (await add({})).body;
    await call("POST", "/auth/confirm", { password: PASSWORD });
    expect((await call("POST", "/admin/users", { username: "sam", password: PASSWORD, role: "user" })).status).toBeLessThan(300);
    const login = await req("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "sam", password: PASSWORD }) }, "");
    const sam = (login.headers.get("set-cookie") || "").split(";")[0];
    expect(await list(sam)).toEqual([]);
    expect((await call("DELETE", `/goals/${id}`, undefined, sam)).status).toBe(404);
    expect(await list()).toHaveLength(1);
  });
  it("are in the exports", async () => {
    await add({});
    expect(await (await req("/api/export/goals.csv")).text()).toContain("Kitchen");
  });
});
