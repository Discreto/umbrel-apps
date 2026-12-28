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
const upload = async (rows: [string, string, "Credit" | "Debit", string][], as = cookie) => {
  const csv = ['"Date";"Name / Description";"Account";"Counterparty";"Code";"Debit/credit";"Amount (EUR)";"Transaction type";"Notifications"',
    ...rows.map(([d, n, dir, a]) => `"${d.replace(/-/g, "")}";"${n}";"NL11INGB0001234567";"";"IC";"${dir}";"${a}";"SEPA direct debit";"x"`)].join("\n");
  const form = new FormData(); form.append("file", new File([csv], "ing.csv"));
  expect((await req("/api/import", { method: "POST", body: form }, as)).status).toBe(200);
};
beforeEach(async () => {
  app = createApp({ db: newDb(), today: () => "2026-11-15", now: () => Date.parse("2026-11-15T12:00:00Z"), secretKey: new Uint8Array(32).fill(7), people: peopleData({ open: () => newDb(), remove: () => {} }) });
  const r = await req("/api/auth/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "household", password: PASSWORD }) }, "");
  cookie = (r.headers.get("set-cookie") || "").split(";")[0];
});

const list = async (q = "", as = cookie) => (await call("GET", `/transactions${q}`, undefined, as)).body.items as any[];
const tag = async (name: string, color?: string) => (await call("POST", "/tags", { name, color })).body.id as number;
const totals = async (q = "", as = cookie) => (await call("GET", `/tags${q}`, undefined, as)).body.tags as any[];
const bank = () => upload([["2026-09-28", "Lidl", "Debit", "10,00"], ["2026-10-05", "Hotel Roma", "Debit", "300,00"], ["2026-10-06", "Lidl", "Debit", "25,50"], ["2026-10-09", "Hotel Roma", "Credit", "50,00"]]);

describe("tags", () => {
  it("a transaction has several tags, and each tag adds up with refunds taken off", async () => {
    await bank();
    const trip = await tag("Rome"), food = await tag("Food");
    for (const t of await list("?q=hotel")) expect((await call("PUT", `/transactions/${t.id}/tags`, { tagIds: [trip] })).status).toBe(200);
    const lidl = (await list("?q=lidl&month=2026-10"))[0];
    await call("PUT", `/transactions/${lidl.id}/tags`, { tagIds: [trip, food, food] });
    expect((await list(`?tag=${food}`)).map((t) => [t.id, t.tagIds])).toEqual([[lidl.id, [trip, food]]]);
    expect((await totals()).map((t) => [t.name, t.count, t.spentCents, t.first, t.last])).toEqual([["Rome", 3, 27550, "2026-10-05", "2026-10-09"], ["Food", 1, 2550, "2026-10-06", "2026-10-06"]]);
    expect((await totals("?start=2026-10-06&end=2026-10-06")).map((t) => t.spentCents)).toEqual([2550, 2550]);
    await call("PUT", `/transactions/${lidl.id}/tags`, { tagIds: [] });
    expect((await totals()).find((t) => t.name === "Food").count).toBe(0);
  });
  it("money between your own accounts isn't counted as spent", async () => {
    await upload([["2026-10-05", "Oranje Spaarrekening", "Debit", "500,00"]]);
    const cat = (await call("GET", "/categories")).body.find((c: any) => c.kind === "transfer"), t = (await list())[0], id = await tag("Move");
    await call("PATCH", `/transactions/${t.id}`, { categoryId: cat.id });
    await call("PUT", `/transactions/${t.id}/tags`, { tagIds: [id] });
    expect((await totals())[0]).toMatchObject({ count: 1, spentCents: 0 });
  });
  it("tags everything a search finds, and takes it off again", async () => {
    await bank();
    const id = await tag("Groceries run"), all = (add: boolean, filter: unknown, tagId: unknown = id) => call("POST", "/transactions/tag", { tagId, add, filter });
    expect((await all(true, { q: "lidl", month: "2026-10" })).body).toEqual({ changed: 1 });
    expect((await all(true, { q: "lidl" })).body).toEqual({ changed: 1 });
    expect((await list(`?tag=${id}`)).length).toBe(2);
    expect((await all(false, { tag: String(id) })).body).toEqual({ changed: 2 });
    for (const f of [undefined, null, [], {}, { q: "" }, { nope: "x" }, { q: 5 }, { q: "x".repeat(201) }]) expect((await all(true, f)).status).toBe(400);
    expect((await call("POST", "/transactions/tag", { tagId: id, filter: { q: "lidl" } })).status).toBe(400);
    expect((await all(true, { q: "lidl" }, 999)).status).toBe(404);
    expect((await list(`?tag=${id}`)).length).toBe(0);
  });
  it("renames and deletes; the transactions stay", async () => {
    await bank();
    const id = await tag("  Rome   trip ", "#ff0000"), t = (await list())[0];
    await call("PUT", `/transactions/${t.id}/tags`, { tagIds: [id] });
    expect((await totals())[0]).toMatchObject({ name: "Rome trip", color: "#ff0000" });
    expect((await call("PUT", `/tags/${id}`, { name: "ROME trip" })).status).toBe(200);
    expect((await totals())[0]).toMatchObject({ name: "ROME trip", color: "#ff0000", count: 1 });
    expect((await call("DELETE", `/tags/${id}`)).status).toBe(200);
    expect((await list()).map((x) => x.tagIds)).toEqual([[], [], [], []]);
  });
  it("deleting an upload or the example data takes the labels with it", async () => {
    await call("POST", "/example/start");
    await bank();
    const id = await tag("Rome");
    await call("POST", "/transactions/tag", { tagId: id, add: true, filter: { q: "hotel" } });
    await call("DELETE", `/imports/${(await call("GET", "/imports")).body[0].id}`);
    expect((await totals())[0]).toMatchObject({ name: "Rome", count: 0 });
    await call("POST", "/auth/confirm", { password: PASSWORD });
    expect((await call("DELETE", "/example")).status).toBe(200);
    expect(await totals()).toEqual([]);
  });
  it("is in the exports, safe to open in a spreadsheet", async () => {
    await bank();
    const id = await tag("=1+1");
    await call("POST", "/transactions/tag", { tagId: id, add: true, filter: { q: "hotel" } });
    const text = async (p: string) => (await req(`/api/export/${p}`)).text();
    expect(await text("tags.csv")).toContain(`${id},'=1+1,`);
    expect((await text("transactions.csv")).split("\n").filter((l) => l.endsWith(",'=1+1")).length).toBe(2);
    const all = JSON.parse(await text("all.json"));
    expect([all.tags.length, all.transactionTags.length]).toEqual([1, 2]);
  });
  it("refuses bad input", async () => {
    await bank();
    const id = await tag("Rome"), t = (await list())[0];
    for (const b of [{}, { name: " " }, { name: "x".repeat(41) }, { name: "rome" }, { name: "A", color: "red" }, { name: "A", color: "#fff;background:url(x)" }, { name: "A", color: 5 }]) expect((await call("POST", "/tags", b)).status).toBe(400);
    for (const tagIds of [undefined, "1", [999], [String(id)], [null]]) expect((await call("PUT", `/transactions/${t.id}/tags`, { tagIds })).status).toBe(400);
    expect((await call("PUT", "/transactions/999/tags", { tagIds: [id] })).status).toBe(404);
    expect((await call("PUT", "/tags/999", { name: "A" })).status).toBe(404);
    expect((await call("DELETE", "/tags/999")).status).toBe(404);
    for (const q of ["?start=2026-02-30", "?end=x", "?start=2026-10-02&end=2026-10-01"]) expect((await call("GET", `/tags${q}`)).status).toBe(400);
    for (let i = 0; i < 199; i++) await tag(`t${i}`);
    expect((await call("POST", "/tags", { name: "one more" })).status).toBe(400);
  });
  it("needs a sign-in, refuses other sites, and is private to each person", async () => {
    await bank();
    const id = await tag("Rome"), t = (await list())[0];
    for (const [m, p, b] of [["GET", "/tags"], ["POST", "/tags", { name: "x" }], ["PUT", `/tags/${id}`, { name: "x" }], ["DELETE", `/tags/${id}`], ["PUT", `/transactions/${t.id}/tags`, { tagIds: [] }], ["POST", "/transactions/tag", { tagId: id, add: true, filter: { q: "l" } }]] as const) expect((await call(m, p, b, "")).status).toBe(401);
    expect((await req("/api/tags", { method: "POST", body: "{}", headers: { "sec-fetch-site": "cross-site", "Content-Type": "application/json" } })).status).toBe(403);
    await call("POST", "/auth/confirm", { password: PASSWORD });
    await call("POST", "/admin/users", { username: "sam", password: PASSWORD, role: "user" });
    const login = await req("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "sam", password: PASSWORD }) }, "");
    const sam = (login.headers.get("set-cookie") || "").split(";")[0];
    expect(await totals("", sam)).toEqual([]);
    expect((await call("PUT", `/tags/${id}`, { name: "x" }, sam)).status).toBe(404);
    expect((await call("DELETE", `/tags/${id}`, undefined, sam)).status).toBe(404);
    expect((await call("PUT", `/transactions/${t.id}/tags`, { tagIds: [] }, sam)).status).toBe(404);
  });
});
