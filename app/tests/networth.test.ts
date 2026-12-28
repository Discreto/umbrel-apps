import Database from "better-sqlite3";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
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
let app: ReturnType<typeof createApp>, cookie: string, today: string;

const req = (path: string, init: RequestInit = {}, as = cookie) => app.request(path, { ...init, headers: { "sec-fetch-site": "same-origin", ...(as ? { cookie: as } : {}), ...(init.headers as Record<string, string> || {}) } });
const call = async (method: string, path: string, body?: unknown, as = cookie) => {
  const r = await req(`/api${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }) }, as);
  return { status: r.status, body: await r.json() as any };
};
const IBAN = "NL11INGB0001234567";
const LABEL = "Broker";
const history = async (as = cookie) => (await call("GET", "/networth/history", undefined, as)).body;
const at = (h: any, month: string) => h.months.find((m: any) => m.month === month);
const value = (b: Record<string, unknown>, as = cookie) => call("POST", "/valuations", { subject: "account", account: LABEL, date: "2026-08-10", valueCents: 50000, ...b }, as);
let db: ReturnType<typeof newDb>;
beforeEach(async () => {
  today = "2026-11-15"; db = newDb();
  app = createApp({ db, today: () => today, now: () => Date.parse("2026-11-15T12:00:00Z"), secretKey: new Uint8Array(32).fill(7), people: peopleData({ open: () => newDb(), remove: () => {} }) });
  const r = await req("/api/auth/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "household", password: PASSWORD }) }, "");
  cookie = (r.headers.get("set-cookie") || "").split(";")[0];
});
const broker = (manualBalanceCents: number | null) => call("PUT", "/accounts", { account: LABEL, name: LABEL, kind: "investment", manualBalanceCents });
/** ING file without balances: 100 out in September, 40 out in October, 10 in in November. */
const upload = async () => {
  const csv = ['"Date";"Name / Description";"Account";"Counterparty";"Code";"Debit/credit";"Amount (EUR)";"Transaction type";"Notifications"',
    '"20260905";"Shop";"' + IBAN + '";"";"IC";"Debit";"100,00";"x";"x"', '"20261005";"Shop";"' + IBAN + '";"";"IC";"Debit";"40,00";"x";"x"', '"20261105";"Friend";"' + IBAN + '";"";"IC";"Credit";"10,00";"x";"x"'].join("\n");
  const form = new FormData(); form.append("file", new File([csv], "ing.csv"));
  expect((await req("/api/import", { method: "POST", body: form })).status).toBe(200);
};

describe("net worth over time", () => {
  it("ends at the net worth shown everywhere else", async () => {
    await upload(); await broker(70000); await call("PUT", "/accounts", { account: IBAN, manualBalanceCents: 20000 });
    const h = await history();
    expect(h.months.at(-1)).toMatchObject({ month: "2026-11", netWorthCents: (await call("GET", "/networth")).body.netWorthCents });
    expect(h.months.map((m: any) => m.month)).toEqual(["2026-09", "2026-10", "2026-11"]);
  });
  it("works back from a balance through the payments", async () => {
    await upload(); await call("PUT", "/accounts", { account: IBAN, manualBalanceCents: 20000 });
    const h = await history();
    expect(at(h, "2026-10").cashCents).toBe(19000); // before the 10 that came in
    expect(at(h, "2026-09").cashCents).toBe(23000); // and before the 40 that went out
  });
  it("keeps every balance you enter with its date, and takes earlier ones", async () => {
    today = "2026-10-10"; await broker(60000);
    today = "2026-11-15"; await broker(70000); await value({});
    const h = await history();
    expect(h.months.map((m: any) => m.investmentsCents)).toEqual([50000, 50000, 60000, 70000]);
    expect(h.valuations.map((v: any) => v.date)).toEqual(["2026-10-10", "2026-08-10"]);
    expect(h.assumed).toEqual([]);
  });
  it("says which values stand in for the months before them", async () => {
    await upload(); await broker(70000);
    const h = await history();
    expect(at(h, "2026-09").investmentsCents).toBe(70000);
    expect(h.assumed).toEqual([{ account: LABEL, name: LABEL, since: "2026-11-15" }]);
  });
  it("the home and the mortgage count from when the mortgage started; an old home value is kept when it changes", async () => {
    await value({}).catch(() => {}); await broker(1000); await value({ date: "2026-06-10", valueCents: 1000 });
    await call("PUT", "/settings", { property_value_cents: 30000000 });
    db.delete(schema.valuations).where(eq(schema.valuations.subject, "home")).run(); // entered before 1.7.0: no date
    expect((await call("POST", "/mortgage/parts", { name: "Loan", principalCents: 20000000, rateBp: 200, type: "annuity", startDate: "2026-08-01", termMonths: 360, extraMode: "term", taxReliefBp: 0 })).status).toBe(200);
    await call("PUT", "/settings", { property_value_cents: 32000000 });
    const h = await history();
    expect(at(h, "2026-07")).toMatchObject({ homeCents: 0, mortgageCents: 0, netWorthCents: 1000 });
    expect(at(h, "2026-08").homeCents).toBe(30000000);
    expect(at(h, "2026-08").mortgageCents).toBeGreaterThan(19000000);
    expect(at(h, "2026-10").homeCents).toBe(30000000);
    expect(at(h, "2026-11").homeCents).toBe(32000000);
    expect(at(h, "2026-10").mortgageCents).toBeLessThan(at(h, "2026-08").mortgageCents);
  });
  it("leaves out hidden accounts, and forgets a removed account's values", async () => {
    await broker(70000); await value({});
    await call("PUT", "/accounts", { account: LABEL, hidden: true });
    expect((await history()).months.at(-1).investmentsCents).toBe(0);
    await call("DELETE", `/accounts/${LABEL}`);
    expect((await history()).valuations).toEqual([]);
  });
  it("refuses bad values", async () => {
    await broker(70000);
    for (const b of [{ subject: "car" }, { account: "Not mine" }, { subject: "home" }, { date: "2026-02-30" }, { date: "soon" }, { date: "2026-11-15" }, { date: "2027-01-01" }, { date: "1989-12-31" }, { date: 5 }, { valueCents: 1.5 }, { valueCents: "5" }, { valueCents: null }, { valueCents: 10_000_000_001 }])
      expect((await value(b)).status, JSON.stringify(b)).toBe(400);
    expect((await history()).valuations).toEqual([]);
  });
  it("needs a sign-in and the same site, and is private to each person", async () => {
    await broker(70000); await value({});
    const [{ id }] = (await history()).valuations;
    expect((await call("GET", "/networth/history", undefined, "")).status).toBe(401);
    expect((await value({}, "")).status).toBe(401);
    expect((await req(`/api/valuations/${id}`, { method: "DELETE", headers: { "sec-fetch-site": "cross-site" } })).status).toBe(403);
    await call("POST", "/auth/confirm", { password: PASSWORD });
    expect((await call("POST", "/admin/users", { username: "sam", password: PASSWORD, role: "user" })).status).toBeLessThan(300);
    const login = await req("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "sam", password: PASSWORD }) }, "");
    const sam = (login.headers.get("set-cookie") || "").split(";")[0];
    expect((await history(sam)).valuations).toEqual([]);
    expect((await call("DELETE", `/valuations/${id}`, undefined, sam)).status).toBe(404);
    expect((await call("DELETE", `/valuations/${id}`)).status).toBe(200);
    expect((await call("DELETE", `/valuations/${id}`)).status).toBe(404);
  });
  it("updating the app keeps the balances you had entered", () => {
    const s = new Database(":memory:"), d = drizzle(s, { schema }); runMigrations(d, migrations.slice(0, 14));
    s.exec("INSERT INTO accounts (account, manual_balance_cents, manual_date) VALUES ('Broker', 5000, '2026-05-01'), ('Bank', NULL, NULL)");
    runMigrations(d, migrations);
    expect(d.select().from(schema.valuations).all()).toMatchObject([{ subject: "account", account: "Broker", date: "2026-05-01", valueCents: 5000 }]);
  });
});
