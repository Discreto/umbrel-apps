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
let app: ReturnType<typeof createApp>, cookie: string, ids: Record<string, number>;

const req = (path: string, init: RequestInit = {}, as = cookie) => app.request(path, { ...init, headers: { "sec-fetch-site": "same-origin", ...(as ? { cookie: as } : {}), ...(init.headers as Record<string, string> || {}) } });
const call = async (method: string, path: string, body?: unknown, as = cookie) => {
  const r = await req(`/api${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }) }, as);
  return { status: r.status, body: await r.json() as any };
};
const save = (budgets: Record<string, unknown>, as = cookie) => call("PUT", "/budgets", { budgets }, as);
const month = async (m: string, as = cookie) => (await call("GET", `/month?month=${m}`, undefined, as)).body;
const item = (r: any, name: string) => r.budgets.items.find((i: any) => i.name === name);
const PAYMENTS: [string, string, string][] = [
  ["2026-08-05", "Albert Heijn 1", "90,00"], ["2026-09-05", "Albert Heijn 1", "100,00"], ["2026-10-05", "Albert Heijn 1", "110,01"], ["2026-11-05", "Albert Heijn 1", "80,50"],
  ["2026-11-06", "Vattenfall", "120,00"], ["2026-11-07", "Waternet", "30,00"], ["2026-11-08", "Zzyzx Nowhere", "12,34"]];
beforeEach(async () => {
  const db = newDb();
  app = createApp({ db, today: () => "2026-11-15", now: () => Date.parse("2026-11-15T12:00:00Z"), secretKey: new Uint8Array(32).fill(7), people: peopleData({ open: () => newDb(), remove: () => {} }) });
  const r = await req("/api/auth/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "household", password: PASSWORD }) }, "");
  cookie = (r.headers.get("set-cookie") || "").split(";")[0];
  const csv = ['"Date";"Name / Description";"Account";"Counterparty";"Code";"Debit/credit";"Amount (EUR)";"Transaction type";"Notifications"',
    ...PAYMENTS.map(([d, n, a]) => `"${d.replace(/-/g, "")}";"${n}";"NL11INGB0001234567";"";"IC";"Debit";"${a}";"SEPA direct debit";"x"`)].join("\n");
  const form = new FormData(); form.append("file", new File([csv], "ing.csv"));
  expect((await req("/api/import", { method: "POST", body: form })).status).toBe(200);
  ids = Object.fromEntries((await call("GET", "/categories")).body.map((c: any) => [c.name, c.id]));
});

describe("budgets per category", () => {
  it("shows what was spent of each, sub-categories included, and what you usually spend", async () => {
    expect((await save({ [ids.Groceries]: 10000, [ids.Utilities]: 14000 })).status).toBe(200);
    const r = await month("2026-11");
    expect(item(r, "Groceries")).toMatchObject({ budgetCents: 10000, spentCents: 8050, usualCents: 10000 }); // (90 + 100 + 110.01) / 3
    expect(item(r, "Utilities")).toMatchObject({ budgetCents: 14000, spentCents: 15000 }); // Energy + Water
    expect(r.budgets).toMatchObject({ budgetCents: 24000, spentCents: 23050, otherCents: 1234 });
    expect(r.budgets.items.slice(0, 2).map((i: any) => i.name)).toEqual(["Utilities", "Groceries"]); // most used up first
    expect(r.budgets.items.map((i: any) => i.name)).not.toContain("Energy");
    expect(r.budgets.items.map((i: any) => i.name)).not.toContain("Salary & income");
    expect(r.through).toBe("2026-11-08");
  });
  it("a month without earlier data has no usual amount, and an earlier month isn't marked as unfinished", async () => {
    const r = await month("2026-08");
    expect(item(r, "Groceries")).toMatchObject({ budgetCents: null, spentCents: 9000, usualCents: null });
    expect(r.through).toBeNull();
  });
  it("takes 0, removes with null, and keeps the others", async () => {
    await save({ [ids.Groceries]: 10000, [ids.Shopping]: 0 });
    await save({ [ids.Groceries]: null });
    const r = await month("2026-11");
    expect(item(r, "Groceries").budgetCents).toBeNull();
    expect(item(r, "Shopping").budgetCents).toBe(0);
  });
  it("refuses bad values and saves nothing of them", async () => {
    for (const v of [-1, 1.5, "50", 100_000_001, {}, true]) expect((await save({ [ids.Shopping]: 5000, [ids.Groceries]: v })).status).toBe(400);
    for (const id of [ids.Energy, ids["Salary & income"], ids["Transfers & savings"], 99999, "x", "__proto__x"]) expect((await save({ [ids.Shopping]: 5000, [id]: 5000 })).status).toBe(400);
    for (const b of [null, [], "x", 5]) expect((await call("PUT", "/budgets", { budgets: b })).status).toBe(400);
    expect(item(await month("2026-11"), "Shopping").budgetCents).toBeNull();
  });
  it("editing a category keeps its budget; one that stops being a main spending category loses it", async () => {
    await save({ [ids.Shopping]: 5000 });
    const edit = (b: object) => call("PUT", `/categories/${ids.Shopping}`, { name: "Shopping", color: "#c2255c", kind: "expense", icon: "tag", parentId: null, ...b });
    await edit({ color: "#000000" });
    expect(item(await month("2026-11"), "Shopping").budgetCents).toBe(5000);
    await edit({ parentId: ids.Entertainment }); await edit({});
    expect(item(await month("2026-11"), "Shopping").budgetCents).toBeNull();
  });
  it("needs a sign-in and the same site", async () => {
    expect((await save({ [ids.Shopping]: 5000 }, "")).status).toBe(401);
    expect((await req("/api/budgets", { method: "PUT", headers: { "sec-fetch-site": "cross-site", "Content-Type": "application/json" }, body: JSON.stringify({ budgets: { [ids.Shopping]: 5000 } }) })).status).toBe(403);
    expect(item(await month("2026-11"), "Shopping").budgetCents).toBeNull();
  });
  it("are in the exports", async () => {
    await save({ [ids.Shopping]: 5000 });
    expect(await (await req("/api/export/categories.csv")).text()).toMatch(/Shopping.*5000/);
  });
});
