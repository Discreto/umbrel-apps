import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { PRICE_MAX, QUANTITY_MAX, holdingValue, parseScaled, scaledText } from "@finances/shared";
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
beforeEach(async () => {
  app = createApp({ db: newDb(), today: () => "2026-11-15", now: () => Date.parse("2026-11-15T12:00:00Z"), secretKey: new Uint8Array(32).fill(7), people: peopleData({ open: () => newDb(), remove: () => {} }) });
  const r = await req("/api/auth/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "household", password: PASSWORD }) }, "");
  cookie = (r.headers.get("set-cookie") || "").split(";")[0];
});

const E8 = 1e8, E4 = 1e4;
const fund = { name: "World fund", ticker: "wrld", kind: "fund", account: "Broker", quantityE8: 12.5 * E8, priceE4: 104.2 * E4, costCents: 100000 };
const add = (b: Record<string, unknown> = {}, as = cookie) => call("POST", "/holdings", { ...fund, ...b }, as);
const get = async (as = cookie) => (await call("GET", "/holdings", undefined, as)).body;
const broker = async () => (await call("GET", "/accounts")).body.find((a: any) => a.account === "Broker");
const account = (b: Record<string, unknown> = {}) => call("PUT", "/accounts", { account: "Broker", name: "My broker", kind: "investment", manualBalanceCents: 500000, ...b });

describe("holding maths", () => {
  it("multiplies exactly, also where floating point can't", () => {
    expect(holdingValue(12.5 * E8, 104.2 * E4)).toBe(130250);
    expect(holdingValue(1, 1e11)).toBe(10);
    expect(holdingValue(3, 1e10 / 2)).toBe(2); // 1.5 cents, half up
    expect(holdingValue(QUANTITY_MAX, 9_999)).toBe(999_900_000);
    expect(holdingValue(999_999_999_999_999, 9_999)).toBe(999_900_000); // the product is over 2^53
  });
  it("reads and writes quantities and prices", () => {
    expect(["12,5", "12.5", " 0,00000001 ", "1.234,56", "1,234.56", ",5", "7", "€ 3"].map((s) => parseScaled(s, 8))).toEqual([125e7, 125e7, 1, 123456e6, 123456e6, 5e7, 7e8, 3e8]);
    for (const s of ["", "abc", "1,2,3", "-5", "1e5", ".", "0,000000001", "1.23,4", "99999999999999"]) expect(parseScaled(s, 8)).toBeNull();
    expect([scaledText(125e7, 8), scaledText(1, 8), scaledText(1042000, 4, 2), scaledText(70000, 4, 2)]).toEqual(["12,5", "0,00000001", "104,20", "7,00"]);
  });
});

describe("holdings", () => {
  it("show value and gain, and set the account's balance and net worth", async () => {
    await account();
    expect((await add()).status).toBe(200);
    await add({ name: "Coin", ticker: "", kind: "crypto", quantityE8: 0.5 * E8, priceE4: 1000 * E4, costCents: null });
    await add({ name: "Cash", kind: "cash", quantityE8: 20 * E8, priceE4: 5, costCents: 7 });
    const d = await get();
    expect(d.items.map((i: any) => [i.name, i.ticker, i.accountName, i.valueCents, i.gainCents])).toEqual([["World fund", "WRLD", "My broker", 130250, 30250], ["Coin", "", "My broker", 50000, null], ["Cash", "WRLD", "My broker", 2000, null]]);
    expect(d).toMatchObject({ valueCents: 182250, costCents: 100000, gainCents: 30250, partial: true });
    expect(d.byKind.map((k: any) => k.kind)).toEqual(["fund", "crypto", "cash"]);
    expect(await broker()).toMatchObject({ balanceCents: 182250, balanceSource: "your holdings", balanceDate: "2026-11-15" });
    expect((await call("GET", "/networth")).body.netWorthCents).toBe(182250);
    expect((await call("GET", "/networth/history")).body.months.at(-1).investmentsCents).toBe(182250);
  });
  it("new prices for all at once, or none when one is wrong", async () => {
    await account(); const a = (await add()).body.id, b = (await add({ name: "B" })).body.id, cash = (await add({ kind: "cash" })).body.id;
    const prices = (p: unknown) => call("PUT", "/holdings/prices", { prices: p });
    for (const p of [undefined, [], { [a]: 5, [b]: -1 }, { [a]: 5, [b]: 1.5 }, { [a]: 5, [b]: "7" }, { [a]: 5, [cash]: 5 }, { [a]: PRICE_MAX + 1 }]) expect((await prices(p)).status).toBe(400);
    expect((await prices({ [a]: 5, 999: 5 })).status).toBe(404);
    expect((await get()).items.filter((i: any) => i.id === a)[0].priceE4).toBe(fund.priceE4);
    expect((await prices({ [a]: 100 * E4, [b]: 10 * E4 })).status).toBe(200);
    expect((await broker()).balanceCents).toBe(125000 + 12500 + 1250);
  });
  it("the balance can't be typed over, but the rest of the account can change", async () => {
    await account(); await add();
    expect((await account({ manualBalanceCents: 1 })).status).toBe(400);
    expect((await account({ kind: "savings", manualBalanceCents: 130250 })).status).toBe(400);
    expect((await account({ name: "Renamed", hidden: true, manualBalanceCents: 130250 })).status).toBe(200);
    expect(await broker()).toMatchObject({ name: "Renamed", hidden: true, balanceCents: 130250 });
    expect((await call("DELETE", "/accounts/Broker")).status).toBe(400);
  });
  it("moving and deleting: both accounts follow, and the last one leaves the balance", async () => {
    await account(); await account({ account: "Second" });
    const a = (await add()).body.id, b = (await add({ name: "B", quantityE8: E8, priceE4: 10 * E4 })).body.id;
    expect((await call("PUT", `/holdings/${a}`, { ...fund, account: "Second" })).status).toBe(200);
    expect((await broker()).balanceCents).toBe(1000);
    expect((await call("GET", "/accounts")).body.find((x: any) => x.account === "Second").balanceCents).toBe(130250);
    expect((await call("DELETE", `/holdings/${b}`)).body.last).toBe(true);
    expect(await broker()).toMatchObject({ balanceCents: 1000, balanceSource: "entered by you" });
    expect((await call("DELETE", "/accounts/Broker")).status).toBe(200);
  });
  it("refuses bad input", async () => {
    await account(); await account({ account: "Bank", kind: "bank" });
    for (const b of [{ name: " " }, { name: "x".repeat(81) }, { ticker: "<b>" }, { kind: "house" }, { kind: undefined }, { account: "Nope" }, { account: "Bank" }, { quantityE8: 0 }, { quantityE8: -1 }, { quantityE8: 1.5 }, { quantityE8: "5" }, { quantityE8: QUANTITY_MAX + 1 },
      { priceE4: null }, { priceE4: -1 }, { priceE4: PRICE_MAX + 1 }, { quantityE8: QUANTITY_MAX, priceE4: PRICE_MAX }, { costCents: -1 }, { costCents: 1.5 }]) expect([b, (await add(b)).status]).toEqual([b, 400]);
    expect((await call("PUT", "/holdings/999", fund)).status).toBe(404);
    expect((await call("DELETE", "/holdings/999")).status).toBe(404);
    expect((await get()).items).toEqual([]);
    expect((await broker()).balanceCents).toBe(500000);
  });
  it("is in the exports, safe to open in a spreadsheet, and goes with the example data", async () => {
    await call("POST", "/example/start"); await account(); await add({ name: "=1+1" });
    const text = async (p: string) => (await req(`/api/export/${p}`)).text();
    expect(await text("holdings.csv")).toContain("Broker,'=1+1,WRLD,fund,12.50000000,104.2000,2026-11-15,130250,100000");
    expect(JSON.parse(await text("all.json")).holdings.length).toBe(1);
    await call("POST", "/auth/confirm", { password: PASSWORD });
    expect((await call("DELETE", "/example")).status).toBe(200);
    expect((await get()).items).toEqual([]);
  });
  it("needs a sign-in, refuses other sites, and is private to each person", async () => {
    await account(); const id = (await add()).body.id;
    for (const [m, p] of [["GET", "/holdings"], ["POST", "/holdings"], ["PUT", "/holdings/prices"], ["PUT", `/holdings/${id}`], ["DELETE", `/holdings/${id}`]] as const) expect((await call(m, p, m === "GET" || m === "DELETE" ? undefined : fund, "")).status).toBe(401);
    expect((await req("/api/holdings", { method: "POST", body: "{}", headers: { "sec-fetch-site": "cross-site", "Content-Type": "application/json" } })).status).toBe(403);
    await call("POST", "/auth/confirm", { password: PASSWORD });
    await call("POST", "/admin/users", { username: "sam", password: PASSWORD, role: "user" });
    const login = await req("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "sam", password: PASSWORD }) }, "");
    const sam = (login.headers.get("set-cookie") || "").split(";")[0];
    expect((await get(sam)).items).toEqual([]);
    expect((await call("DELETE", `/holdings/${id}`, undefined, sam)).status).toBe(404);
    expect((await call("PUT", "/holdings/prices", { prices: { [id]: 1 } }, sam)).status).toBe(404);
    expect((await add({}, sam)).status).toBe(400);
  });
});
