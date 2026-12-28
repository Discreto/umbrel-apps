import Database from "better-sqlite3";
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
let app: ReturnType<typeof createApp>, cookie: string;

const req = (path: string, init: RequestInit = {}, as = cookie) => app.request(path, { ...init, headers: { "sec-fetch-site": "same-origin", ...(as ? { cookie: as } : {}), ...(init.headers as Record<string, string> || {}) } });
const call = async (method: string, path: string, body?: unknown, as = cookie) => {
  const r = await req(`/api${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }) }, as);
  return { status: r.status, body: await r.json() as any };
};
const flow = (start: string, end: string, as = cookie) => call("GET", `/cashflow?start=${start}&end=${end}`, undefined, as);
const upload = async (rows: [string, string, "Credit" | "Debit", string][], as = cookie) => {
  const csv = ['"Date";"Name / Description";"Account";"Counterparty";"Code";"Debit/credit";"Amount (EUR)";"Transaction type";"Notifications"',
    ...rows.map(([d, n, dir, a]) => `"${d.replace(/-/g, "")}";"${n}";"NL11INGB0001234567";"";"IC";"${dir}";"${a}";"SEPA direct debit";"x"`)].join("\n");
  const form = new FormData(); form.append("file", new File([csv], "ing.csv"));
  expect((await req("/api/import", { method: "POST", body: form }, as)).status).toBe(200);
};
const sum = (nodes: any[]) => nodes.reduce((a, n) => a + n.amountCents, 0);
beforeEach(async () => {
  app = createApp({ db: newDb(), today: () => "2026-11-15", now: () => Date.parse("2026-11-15T12:00:00Z"), secretKey: new Uint8Array(32).fill(7), people: peopleData({ open: () => newDb(), remove: () => {} }) });
  const r = await req("/api/auth/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "household", password: PASSWORD }) }, "");
  cookie = (r.headers.get("set-cookie") || "").split(";")[0];
});

describe("cash flow", () => {
  it("shows who paid, where it went and what was left, and both sides add up", async () => {
    await upload([["2026-10-01", "Employer salary", "Credit", "2000,00"], ["2026-10-20", "Employer salary", "Credit", "100,00"], ["2026-10-05", "Albert Heijn 1", "Debit", "300,00"], ["2026-10-06", "Vattenfall", "Debit", "120,00"], ["2026-10-07", "Waternet", "Debit", "30,00"], ["2026-11-01", "Lidl", "Debit", "5,00"]]);
    const { body } = await flow("2026-10-01", "2026-10-31");
    expect(body).toMatchObject({ incomeCents: 210000, spendCents: 45000, totalCents: 210000 });
    expect(body.from.map((n: any) => [n.kind, n.name, n.amountCents])).toEqual([["payer", "Employer salary", 210000]]);
    expect(body.to.map((n: any) => [n.kind, n.name, n.amountCents])).toEqual([["savings", "", 165000], ["category", "Groceries", 30000], ["category", "Utilities", 15000]]);
    expect([sum(body.from), sum(body.to)]).toEqual([210000, 210000]);
  });
  it("more spent than came in: the difference comes from savings", async () => {
    await upload([["2026-10-01", "Employer salary", "Credit", "100,00"], ["2026-10-05", "Lidl", "Debit", "150,00"]]);
    const { body } = await flow("2026-10-01", "2026-10-31");
    expect(body.from.at(-1)).toMatchObject({ kind: "savings", amountCents: 5000 });
    expect([sum(body.from), sum(body.to), body.totalCents]).toEqual([15000, 15000, 15000]);
  });
  it("adds small ones together, and a period without payments is empty", async () => {
    await upload(["Anna", "Bram", "Carla", "Daan", "Eva", "Finn", "Gijs"].map((n, i) => ["2026-10-02", `${n} Payer`, "Credit", `${100 - i},00`] as [string, string, "Credit", string]));
    const { body } = await flow("2026-10-01", "2026-10-31");
    expect(body.from.map((n: any) => n.kind)).toEqual(["payer", "payer", "payer", "payer", "other"]);
    expect(sum(body.from)).toBe(body.incomeCents);
    expect((await flow("2020-01-01", "2020-01-31")).body).toMatchObject({ totalCents: 0, from: [], to: [] });
  });
  it("refuses bad dates", async () => {
    for (const [a, b] of [["", ""], ["2026-10-01", ""], ["2026-02-30", "2026-03-31"], ["2026-10-31", "2026-10-01"], ["x", "y"]]) expect((await flow(a, b)).status).toBe(400);
  });
  it("needs a sign-in and is private to each person", async () => {
    await upload([["2026-10-05", "Lidl", "Debit", "150,00"]]);
    expect((await flow("2026-10-01", "2026-10-31", "")).status).toBe(401);
    await call("POST", "/auth/confirm", { password: PASSWORD });
    expect((await call("POST", "/admin/users", { username: "sam", password: PASSWORD, role: "user" })).status).toBeLessThan(300);
    const login = await req("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "sam", password: PASSWORD }) }, "");
    const sam = (login.headers.get("set-cookie") || "").split(";")[0];
    expect((await flow("2026-10-01", "2026-10-31", sam)).body.totalCents).toBe(0);
  });
});
