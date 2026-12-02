import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createApp } from "../server/src/app";
import { orderedMigrations, runMigrations } from "../server/src/db/migrate";
import * as schema from "../server/src/db/schema";
import { seed } from "../server/src/db/seed";

const MIG = join(__dirname, "../server/drizzle");
const migrations = orderedMigrations(JSON.parse(readFileSync(join(MIG, "meta/_journal.json"), "utf8")),
  Object.fromEntries(readdirSync(MIG).filter((f) => f.endsWith(".sql")).map((f) => [f.replace(/\.sql$/, ""), readFileSync(join(MIG, f), "utf8")])));

let app: ReturnType<typeof createApp>;
let db: ReturnType<typeof drizzle<typeof schema>>;
let clock = Date.parse("2026-11-15T12:00:00Z");
let cookie = "";
const PASSWORD = "correct horse battery staple";
/** Like a browser on the app's own page: session cookie plus Sec-Fetch-Site. */
const req = (path: string, init: RequestInit = {}) =>
  app.request(path, { ...init, headers: { "sec-fetch-site": "same-origin", ...(cookie ? { cookie } : {}), ...(init.headers as Record<string, string> || {}) } });
const cookieFrom = (res: Response) => (res.headers.get("set-cookie") || "").split(";")[0];
beforeEach(async () => {
  const sqlite = new Database(":memory:");
  sqlite.pragma("foreign_keys = ON");
  db = drizzle(sqlite, { schema });
  runMigrations(db, migrations);
  seed(db);
  clock = Date.parse("2026-11-15T12:00:00Z");
  app = createApp({ db, today: () => "2026-11-15", now: () => clock });
  cookie = "";
  const res = await req("/api/auth/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "household", password: PASSWORD }) });
  cookie = cookieFrom(res);
});

const json = async (path: string, init?: RequestInit) => {
  const res = await req(`/api${path}`, init);
  return { status: res.status, body: await res.json() as any };
};
const send = (method: string, path: string, body: unknown) => json(path, { method, body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
const upload = async (name: string, extra: Record<string, string> = {}, content?: string | Uint8Array) => {
  const form = new FormData();
  form.append("file", new File([content ?? readFileSync(join(__dirname, "samples", name))], name));
  for (const [k, v] of Object.entries(extra)) form.append(k, v);
  return json("/import", { method: "POST", body: form });
};
const txByName = async () => Object.fromEntries((await json("/transactions?limit=500")).body.items.map((t: any) => [t.counterparty, t]));

describe("migrations", () => {
  it("are idempotent and record what ran", () => {
    expect(runMigrations(db, migrations)).toEqual([]);
    const tags = db.all<{ tag: string }>(sql`SELECT tag FROM __migrations`).map((r) => r.tag);
    expect(tags).toEqual(JSON.parse(readFileSync(join(MIG, "meta/_journal.json"), "utf8")).entries.map((e: { tag: string }) => e.tag));
    expect(tags[0]).toBe("0000_init");
    expect(tags).toContain("0007_trip_excluded");
    expect(tags).toContain("0008_trip_extras");
  });
  it("store every amount as INTEGER", () => {
    const cols = (t: string) => db.all<{ name: string; type: string }>(sql.raw(`PRAGMA table_info(${t})`));
    for (const t of ["transactions", "accounts", "mortgage_parts", "mortgage_events", "subscriptions"])
      for (const c of cols(t)) if (/cents|_bp$/.test(c.name)) expect([t, c.name, c.type.toLowerCase()]).toEqual([t, c.name, "integer"]);
    expect(cols("transactions").some((c) => c.type.toLowerCase() === "real")).toBe(false);
  });
});

describe("import", () => {
  it("categorises, detects countries and never imports a file twice", async () => {
    const r = await upload("ing.csv");
    expect(r.body).toMatchObject({ bank: "ING", added: 10, skipped: 0 });
    expect((await upload("ing.csv")).body).toMatchObject({ added: 0, skipped: 10 });
    const t = await txByName();
    expect(t["Albert Heijn 1234"]).toMatchObject({ category: "Groceries", amountCents: -4567 });
    expect(t["ING Hypotheken"].category).toBe("Mortgage");
    expect(t["Werkgever BV"].category).toBe("Salary & income");
    expect(t["Oranje Spaarrekening"].category).toBe("Transfers & savings");
    expect(t["Hotel Avenida LISBOA PRT"].effCountry).toBe("PT");
    expect(t["Pizzeria Italia"].effCountry).toBe("NL");
  });
  it("CAMT.053 from three banks, and the same statement again adds nothing", async () => {
    for (const f of ["ing-camt053.xml", "rabo-camt053.xml", "abn-camt053-v8.xml"]) expect((await upload(f)).status).toBe(200);
    expect((await upload("rabo-camt053.xml")).body).toMatchObject({ added: 0, skipped: 4 });
    const t = await txByName();
    expect(t["Vattenfall Klantenservice N.V."]).toMatchObject({ category: "Energy", amountCents: -8999 });
    expect(t["Waternet"].category).toBe("Water");
    expect(t["Bar Pinotxo"].effCountry).toBe("ES");
    const ing = (await json("/accounts")).body.find((a: any) => a.account === "NL11INGB0001234567");
    expect(ing).toMatchObject({ balanceCents: 453208, balanceSource: "bank file" });
  });
  it("keeps two identical coffees on one day", async () => {
    const head = '"Datum";"Naam / Omschrijving";"Rekening";"Tegenrekening";"Code";"Af Bij";"Bedrag (EUR)";"Mutatiesoort";"Mededelingen";"Saldo na mutatie";"Tag"\n';
    const row = '"20251110";"Coffee Company";"NL11INGB0001234567";"";"BA";"Af";"3,50";"Betaalautomaat";"";"";""\n';
    expect((await upload("c.csv", {}, head + row + row)).body.added).toBe(2);
    expect((await upload("c.csv", {}, head + row + row)).body).toMatchObject({ added: 0, skipped: 2 });
  });
  it("column mapping for unknown CSVs", async () => {
    const r = await upload("weird.csv");
    expect(r.body).toMatchObject({ needsMapping: true, columns: ["Quando", "Quanto", "O que"] });
    const ok = await upload("weird.csv", { mapping: JSON.stringify({ header_row: r.body.headerRow, date: "Quando", amount: "Quanto", description: "O que" }) });
    expect(ok.body.added).toBe(1);
  });
  it("rejects Excel with a clear message", async () => {
    const r = await upload("x.xlsx", {}, "PK..");
    expect(r.status).toBe(400);
    expect(r.body.detail).toMatch(/CSV or CAMT/);
  });
});

describe("rules", () => {
  it("apply on import, can be added, and re-run without touching hand-picked categories", async () => {
    await upload("ing.csv");
    const cats = Object.fromEntries((await json("/categories")).body.map((c: any) => [c.name, c.id]));
    const r = await send("POST", "/rules", { pattern: "Pizzeria Italia", categoryId: cats["Entertainment"] });
    expect(r.body.changed).toBe(1);
    const t = await txByName();
    expect(t["Pizzeria Italia"].category).toBe("Entertainment");
    await send("PATCH", `/transactions/${t["Albert Heijn 1234"].id}`, { categoryId: cats["Shopping"], country: "BE" });
    await json("/rules/apply", { method: "POST" });
    expect((await txByName())["Albert Heijn 1234"]).toMatchObject({ category: "Shopping", effCountry: "BE" });
  });
  it("a card payment at the VodafoneZiggo canteen isn't a phone bill", async () => {
    const head = '"Datum";"Naam / Omschrijving";"Rekening";"Tegenrekening";"Code";"Af Bij";"Bedrag (EUR)";"Mutatiesoort";"Mededelingen";"Saldo na mutatie";"Tag"\n';
    await upload("v.csv", {}, head + '"20251110";"VodafoneZiggo HQ CCE UTRECHT NLD";"NL11INGB0001234567";"";"BA";"Af";"6,40";"Betaalautomaat";"Pasvolgnr: 002";"";""\n'
      + '"20251101";"Vodafone Libertel B.V.";"NL11INGB0001234567";"NL55INGB0000000003";"IC";"Af";"21,00";"Incasso";"Abonnement";"";""\n');
    const t = await txByName();
    expect(t["VodafoneZiggo HQ CCE UTRECHT NLD"].category).toBe("Restaurants & cafés");
    expect(t["Vodafone Libertel B.V."].category).toBe("Mobile phone");
  });
});

describe("money in cents end to end", () => {
  it("transfers between own accounts are not income or spending", async () => {
    const ing = '"Datum";"Naam / Omschrijving";"Rekening";"Tegenrekening";"Code";"Af Bij";"Bedrag (EUR)";"Mutatiesoort";"Mededelingen";"Saldo na mutatie";"Tag"\n'
      + '"20251101";"Werkgever BV";"NL11INGB0001234567";"NL22ABNA0123456789";"OV";"Bij";"1000,00";"Overschrijving";"Salaris";"";""\n'
      + '"20251102";"A Ferreira";"NL11INGB0001234567";"LT123250000000000001";"OV";"Af";"1000,00";"Overschrijving";"Naar mijn rekening";"";""\n';
    const rev = "Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance\n"
      + "TOPUP,Current,2025-11-03 09:00:00,2025-11-03 10:00:00,Payment from A Ferreira,1000.00,0.00,EUR,COMPLETED,1000\n"
      + "CARD_PAYMENT,Current,2025-11-04 09:00:00,2025-11-04 10:00:00,Albert Heijn,-40.00,0.00,EUR,COMPLETED,960\n";
    await upload("ing.csv", {}, ing);
    await upload("revolut.csv", {}, rev);
    const s = (await json("/summary?start=2025-01-01&end=2025-12-31")).body;
    expect(s).toMatchObject({ incomeCents: 100000, spendCents: 4000, transfersCents: 100000 });
  });
  it("rejects non-integer amounts in the API", async () => {
    const r = await send("POST", "/mortgage/parts", { name: "A", principalCents: 30000000.5, rateBp: 400, type: "annuity", startDate: "2024-01-01", termMonths: 360 });
    expect(r.status).toBe(400);
    expect((await send("PUT", "/accounts", { account: "Savings", manualBalanceCents: 10.5 })).status).toBe(400);
  });
  it("shows each loan part on its own (?part=) and rejects bad or unknown parts", async () => {
    const a = (await send("POST", "/mortgage/parts", { name: "A", principalCents: 20000000, rateBp: 400, type: "annuity", startDate: "2024-01-01", termMonths: 360 })).body.id;
    const b = (await send("POST", "/mortgage/parts", { name: "B", principalCents: 10000000, rateBp: 300, type: "linear", startDate: "2024-01-01", termMonths: 120 })).body.id;
    await send("POST", "/mortgage/events", { partId: b, type: "extra", date: "2025-03-01", valueCents: 500000, note: "" });
    const all = (await json("/mortgage")).body, one = (await json(`/mortgage?part=${b}`)).body;
    expect(all.parts).toHaveLength(2);
    expect(one.parts.map((p: any) => p.name)).toEqual(["B"]);
    expect(one.totals.originalCents).toBe(10000000);
    expect(one.totals.extrasTotalCents).toBe(500000);
    expect(one.bank).toBeNull();
    // the parts add up to the whole
    const allA = all.parts.find((p: any) => p.id === a), allB = all.parts.find((p: any) => p.id === b);
    expect(allA.balanceCents + allB.balanceCents).toBe(all.totals.balanceCents);
    expect(Object.keys(allB.balanceByYear)[0]).toBe("2024");
    expect((await json("/mortgage?part=abc")).status).toBe(400);
    expect((await json("/mortgage?part=0")).status).toBe(400);
    expect((await json("/mortgage?part=99999")).status).toBe(404);
  });
  it("net worth = balances + home − mortgage", async () => {
    await upload("ing.csv");
    await send("PUT", "/accounts", { account: "Savings", name: "Oranje Spaarrekening", kind: "savings", manualBalanceCents: 1000000 });
    await send("PUT", "/settings", { property_value_cents: 45000000 });
    await send("POST", "/mortgage/parts", { name: "A", principalCents: 30000000, rateBp: 400, type: "annuity", startDate: "2099-01-01", termMonths: 360 });
    const nw = (await json("/networth")).body;
    expect(nw.accounts.find((a: any) => a.account === "NL11INGB0001234567")).toMatchObject({ balanceCents: 151483, balanceDate: "2025-07-20" });
    expect(nw).toMatchObject({ cashCents: 1151483, netWorthCents: 1151483 + 45000000 - 30000000 });
    expect(nw.loans).toEqual([{ id: expect.any(Number), name: "A", balanceCents: 30000000 }]); // each loan on its own line
    expect((await send("DELETE", `/mortgage/parts/${nw.loans[0].id}`, {})).status).toBe(200);           // and it can be removed
    expect((await json("/networth")).body).toMatchObject({ loans: [], mortgageBalanceCents: 0 });
  });
});

describe("holidays, subscriptions, mortgage", () => {
  it("trips and suggestions", async () => {
    await upload("ing.csv");
    const sugg = (await json("/trips/suggestions")).body;
    expect(sugg[0]).toMatchObject({ country: "PT", startDate: "2025-07-15" });
    await send("POST", "/trips", { name: "Portugal", country: "PT", startDate: "2025-07-14", endDate: "2025-07-21" });
    expect((await json("/trips")).body[0].totalCents).toBe(58950);
    const countries = Object.fromEntries((await json("/summary")).body.byCountry.map((c: any) => [c.code, c.amountCents]));
    expect(countries).toMatchObject({ PT: 52550, FR: 6400 });
  });
  it("a payment can be left out of a holiday and put back", async () => {
    await upload("ing.csv");
    const trip = (await send("POST", "/trips", { name: "Portugal", country: "PT", startDate: "2025-07-14", endDate: "2025-07-21" })).body.id;
    const list = (await json(`/trips/${trip}/transactions`)).body;
    expect(list.removed).toEqual([]);
    const one = list.counted[0];
    const before = (await json("/trips")).body[0];
    expect((await send("POST", `/trips/${trip}/transactions/${one.id}/remove`, {})).status).toBe(200);
    const after = (await json("/trips")).body[0];
    expect(after.totalCents).toBe(before.totalCents + one.amountCents); // amountCents is negative
    expect(after.count).toBe(before.count - 1);
    const again = (await json(`/trips/${trip}/transactions`)).body;
    expect(again.removed.map((t: any) => t.id)).toEqual([one.id]);
    expect(again.counted.some((t: any) => t.id === one.id)).toBe(false);
    // still in the holiday's country and in the transactions list, just not counted
    expect((await json(`/transactions?trip=${trip}&limit=500`)).body.items.some((t: any) => t.id === one.id)).toBe(false);
    expect((await send("POST", `/trips/${trip}/transactions/${one.id}/restore`, {})).status).toBe(200);
    expect((await json("/trips")).body[0].totalCents).toBe(before.totalCents);
    // linking it to the holiday by hand also brings it back
    await send("POST", `/trips/${trip}/transactions/${one.id}/remove`, {});
    await send("PATCH", `/transactions/${one.id}`, { tripId: trip });
    expect((await json("/trips")).body[0].totalCents).toBe(before.totalCents);
    // negative: unknown holiday, transaction or action
    expect((await send("POST", `/trips/99999/transactions/${one.id}/remove`, {})).status).toBe(404);
    expect((await send("POST", `/trips/${trip}/transactions/99999/remove`, {})).status).toBe(404);
    expect((await send("POST", `/trips/${trip}/transactions/${one.id}/delete`, {})).status).toBe(400);
    expect((await json("/trips/99999/transactions")).status).toBe(404);
  });
  it("holidays: countries, cash expenses, dismissed suggestions and ignored countries", async () => {
    await upload("ing.csv");
    const sugg = (await json("/trips/suggestions")).body;
    expect(sugg[0].key).toMatch(/^PT:\d{4}-\d{2}-\d{2}:\d{4}-\d{2}-\d{2}$/);
    // dismiss: gone for good
    expect((await send("POST", "/trips/suggestions/dismiss", { key: sugg[0].key })).status).toBe(200);
    expect((await json("/trips/suggestions")).body.some((x: any) => x.key === sugg[0].key)).toBe(false);
    expect((await send("POST", "/trips/suggestions/dismiss", { key: "../../etc" })).status).toBe(400);
    // ignoring a country hides it from suggestions; showing it again brings them back (except dismissed ones)
    expect((await send("PUT", "/countries/ignored", { code: "fr", ignored: true })).body.ignored).toEqual(["FR"]);
    expect((await json("/settings")).body.ignored_countries).toBe('["FR"]');
    expect((await send("PUT", "/countries/ignored", { code: "FR", ignored: false })).body.ignored).toEqual([]);
    expect((await send("PUT", "/countries/ignored", { code: "FRA", ignored: true })).status).toBe(400);
    // a holiday lists its countries; cash expenses count towards it
    const trip = (await send("POST", "/trips", { name: "Portugal", country: "PT", startDate: "2025-07-14", endDate: "2025-07-21" })).body.id;
    const before = (await json("/trips")).body[0];
    expect(before.countries[0]).toBe("PT");
    const x = await send("POST", `/trips/${trip}/extras`, { description: "Dinner (cash)", date: "2025-07-16", amountCents: 4500, categoryId: null });
    expect(x.status).toBe(200);
    const after = (await json("/trips")).body[0];
    expect(after.totalCents).toBe(before.totalCents + 4500);
    expect(after.extrasCents).toBe(4500);
    expect(after.count).toBe(before.count + 1);
    expect((await json(`/trips/${trip}/transactions`)).body.extras[0]).toMatchObject({ description: "Dinner (cash)", amountCents: 4500 });
    // negative: bad input, wrong holiday
    expect((await send("POST", `/trips/${trip}/extras`, { description: "", date: "2025-07-16", amountCents: 100 })).status).toBe(400);
    expect((await send("POST", `/trips/${trip}/extras`, { description: "x", date: "2025-07-16", amountCents: -100 })).status).toBe(400);
    expect((await send("POST", `/trips/${trip}/extras`, { description: "x", date: "nope", amountCents: 100 })).status).toBe(400);
    expect((await send("POST", "/trips/99999/extras", { description: "x", date: "2025-07-16", amountCents: 100 })).status).toBe(404);
    const other = (await send("POST", "/trips", { name: "Other", startDate: "2024-01-01", endDate: "2024-01-02" })).body.id;
    expect((await req(`/api/trips/${other}/extras/${x.body.id}`, { method: "DELETE" })).status).toBe(404); // not that holiday's
    expect((await req(`/api/trips/${trip}/extras/${x.body.id}`, { method: "DELETE" })).status).toBe(200);
    expect((await json("/trips")).body.find((t: any) => t.id === trip).totalCents).toBe(before.totalCents);
    // deleting a holiday deletes its cash expenses
    await send("POST", `/trips/${trip}/extras`, { description: "Taxi", date: "2025-07-17", amountCents: 2000 });
    expect((await req(`/api/trips/${trip}`, { method: "DELETE" })).status).toBe(200);
  });
  it("own names: many accounts allowed, very long ones refused", async () => {
    const names = Array.from({ length: 150 }, (_, i) => `Account holder ${i}`);
    expect((await send("PUT", "/settings", { own_names: names })).status).toBe(200);
    expect((await send("PUT", "/settings", { own_names: Array.from({ length: 201 }, (_, i) => `N${i}`) })).status).toBe(400);
    expect((await send("PUT", "/settings", { own_names: ["x".repeat(121)] })).status).toBe(400);
  });
  it("the first month's interest can be set and cleared on a loan part", async () => {
    const part = { name: "A", principalCents: 30000000, rateBp: 400, type: "annuity", startDate: "2024-01-01", termMonths: 360 };
    const id = (await send("POST", "/mortgage/parts", part)).body.id;
    const first = async () => (await json("/mortgage")).body.months.find((m: any) => m.month === "2024-01").interestCents;
    expect(await first()).toBe(100000); // 300.000 × 4% / 12
    expect((await send("PUT", `/mortgage/parts/${id}`, { ...part, firstInterestCents: 41235 })).status).toBe(200);
    expect(await first()).toBe(41235);
    expect((await json("/mortgage")).body.parts[0].firstInterestCents).toBe(41235);
    expect((await send("PUT", `/mortgage/parts/${id}`, { ...part, firstInterestCents: null })).status).toBe(200);
    expect(await first()).toBe(100000);
    expect((await send("PUT", `/mortgage/parts/${id}`, { ...part, firstInterestCents: 12.5 })).status).toBe(400);
  });
  it("money to your own account that you don't upload counts as a transfer once you mark it as yours", async () => {
    const lines = ['"Datum";"Naam / Omschrijving";"Rekening";"Tegenrekening";"Code";"Af Bij";"Bedrag (EUR)";"Mutatiesoort";"Mededelingen";"Saldo na mutatie";"Tag"',
      '"20261102";"J Ferreira";"NL11INGB0001234567";"NL22RABO0123456789";"GT";"Af";"500,00";"Online bankieren";"Maandelijks";"";""',
      '"20261103";"Albert Heijn 1234";"NL11INGB0001234567";"";"BA";"Af";"42,10";"Betaalautomaat";"";"";""'];
    await upload("own.csv", {}, lines.join("\n"));
    const before = (await json("/summary?start=2026-11-01&end=2026-11-30")).body;
    expect(before.spendCents).toBe(54210);
    const r = await send("PUT", "/accounts", { account: "nl22 rabo 0123 4567 89", name: "Joint account", kind: "savings" });
    expect(r.status).toBe(200);
    expect(r.body.changed).toBe(1);
    const after = (await json("/summary?start=2026-11-01&end=2026-11-30")).body;
    expect(after.spendCents).toBe(4210);
    expect(after.transfersCents).toBeGreaterThanOrEqual(0);
    // removing the account makes it count as spending again
    expect((await req("/api/accounts/NL22RABO0123456789", { method: "DELETE" })).status).toBe(200);
    expect((await json("/summary?start=2026-11-01&end=2026-11-30")).body.spendCents).toBe(54210);
    // negative: overlong account identifiers are refused
    expect((await send("PUT", "/accounts", { account: "x".repeat(65) })).status).toBe(400);
  });
  it("your own subscription: asked whether matching bank payments are the same, linked, unlinked and not asked again", async () => {
    const mine = (await send("PUT", "/subscriptions", { name: "HBO Max", amountCents: 999, period: "monthly", shared: true, remindDays: 3 })).body.id;
    await send("PUT", `/subscriptions/${mine}/payers`, { year: 2026, payer: "Jo & Kim" });
    const other = (await send("PUT", "/subscriptions", { name: "Gym", amountCents: 3000, period: "monthly" })).body.id;
    const lines = ['"Datum";"Naam / Omschrijving";"Rekening";"Tegenrekening";"Code";"Af Bij";"Bedrag (EUR)";"Mutatiesoort";"Mededelingen";"Saldo na mutatie";"Tag"'];
    for (let m = 6; m <= 10; m++) lines.push(`"2026${String(m).padStart(2, "0")}04";"HBO Max NL";"NL11INGB0001234567";"";"ID";"Af";"10,99";"Online bankieren";"";"";""`);
    await upload("hbo.csv", {}, lines.join("\n"));
    let data = (await json("/subscriptions")).body;
    const sugg = data.linkSuggestions.find((l: any) => l.subscriptionId === mine);
    expect(sugg).toMatchObject({ name: "HBO Max", bankName: "HBO Max NL", bankAmountCents: 1099, count: 5, amountClose: true });
    expect(data.linkSuggestions.some((l: any) => l.subscriptionId === other)).toBe(false);
    // negative: only your own subscriptions, only payments that exist
    expect((await send("POST", `/subscriptions/${mine}/link`, { key: "no such payments" })).status).toBe(400);
    expect((await send("POST", "/subscriptions/99999/link", { key: sugg.bankKey })).status).toBe(404);
    expect((await send("POST", `/subscriptions/${mine}/link`, { key: sugg.bankKey })).status).toBe(200);
    data = (await json("/subscriptions")).body;
    const linked = data.items.find((i: any) => i.id === mine);
    expect(linked).toMatchObject({ source: "bank", origin: "manual", name: "HBO Max", amountCents: 1099, count: 5, shared: true, remindDays: 3, payerThisYear: "Jo & Kim" });
    expect(data.items.filter((i: any) => i.key === sugg.bankKey)).toHaveLength(1);
    expect(data.linkSuggestions).toHaveLength(0);
    // the second time the same payments can't be linked to another subscription
    expect((await send("POST", `/subscriptions/${other}/link`, { key: sugg.bankKey })).status).toBe(400);
    // unlink: your subscription stands alone again, and these payments aren't suggested for it again
    expect((await send("POST", `/subscriptions/${mine}/unlink`, {})).status).toBe(200);
    data = (await json("/subscriptions")).body;
    expect(data.items.find((i: any) => i.id === mine)).toMatchObject({ source: "manual", origin: "manual", amountCents: 1099 });
    expect(data.linkSuggestions.some((l: any) => l.subscriptionId === mine)).toBe(false);
    // "No": dismissing removes the question
    const gym = lines.slice(0, 1).concat([6, 7, 8].map((m) => `"2026${String(m).padStart(2, "0")}15";"Basic-Fit Gym";"NL11INGB0001234567";"";"ID";"Af";"29,99";"Online bankieren";"";"";""`));
    await upload("gym.csv", {}, gym.join("\n"));
    const g = (await json("/subscriptions")).body.linkSuggestions.find((l: any) => l.subscriptionId === other);
    expect(g).toBeTruthy();
    expect((await send("POST", `/subscriptions/${other}/dismiss-link`, { key: g.bankKey })).status).toBe(200);
    expect((await json("/subscriptions")).body.linkSuggestions.some((l: any) => l.subscriptionId === other)).toBe(false);
  });
  it("3000 in on account A, 1000 to account B: income 3000, spending 0 (both files, a few days apart, or B only known by name)", async () => {
    const H = '"Datum";"Naam / Omschrijving";"Rekening";"Tegenrekening";"Code";"Af Bij";"Bedrag (EUR)";"Mutatiesoort";"Mededelingen";"Saldo na mutatie";"Tag"';
    // both accounts uploaded; the money arrives on B four days later (weekend + bank processing)
    await upload("a.csv", {}, [H, '"20261025";"Werkgever BV";"NL11INGB0001234567";"NL99ABNA0123456789";"OV";"Bij";"3000,00";"Overschrijving";"Salaris";"";""',
      '"20261027";"Spaarrekening";"NL11INGB0001234567";"NL22INGB0007654321";"OV";"Af";"1000,00";"Online bankieren";"";"";""'].join("\n"));
    await upload("b.csv", {}, [H, '"20261031";"A M Ferreira";"NL22INGB0007654321";"NL11INGB0001234567";"OV";"Bij";"1000,00";"Overschrijving";"";"";""'].join("\n"));
    let m = (await json("/summary?start=2026-10-01&end=2026-10-31")).body;
    expect(m).toMatchObject({ incomeCents: 300000, spendCents: 0 });

    // November: only account A uploaded; the transfer goes to "A M Ferreira" without an IBAN in the file
    await upload("a2.csv", {}, [H, '"20261125";"Werkgever BV";"NL11INGB0001234567";"NL99ABNA0123456789";"OV";"Bij";"3000,00";"Overschrijving";"Salaris";"";""',
      '"20261126";"A.M. Ferreira";"NL11INGB0001234567";"";"OV";"Af";"1000,00";"Online bankieren";"";"";""',
      '"20261127";"Albert Heijn 1234";"NL11INGB0001234567";"";"BA";"Af";"42,10";"Betaalautomaat";"";"";""'].join("\n"));
    m = (await json("/summary?start=2026-11-01&end=2026-11-30")).body;
    expect(m.spendCents).toBe(104210); // not known yet as yours
    expect((await send("PUT", "/settings", { own_names: ["A M Ferreira"] })).status).toBe(200);
    m = (await json("/summary?start=2026-11-01&end=2026-11-30")).body;
    expect(m).toMatchObject({ incomeCents: 300000, spendCents: 4210 });
    // negative: too many or overlong names
    expect((await send("PUT", "/settings", { own_names: Array.from({ length: 201 }, (_, i) => `Name ${i}`) })).status).toBe(400);
    expect((await send("PUT", "/settings", { own_names: ["x".repeat(121)] })).status).toBe(400);
  });
  it("one month at a glance: spending, change since the month before, biggest costs and payments", async () => {
    const H = '"Datum";"Naam / Omschrijving";"Rekening";"Tegenrekening";"Code";"Af Bij";"Bedrag (EUR)";"Mutatiesoort";"Mededelingen";"Saldo na mutatie";"Tag"';
    await upload("m.csv", {}, [H,
      '"20260915";"Albert Heijn 1234";"NL11INGB0001234567";"";"BA";"Af";"100,00";"Betaalautomaat";"";"";""',
      '"20261003";"Albert Heijn 1234";"NL11INGB0001234567";"";"BA";"Af";"150,00";"Betaalautomaat";"";"";""',
      '"20261010";"IKEA Delft";"NL11INGB0001234567";"";"BA";"Af";"400,00";"Betaalautomaat";"";"";""',
      '"20261025";"Werkgever BV";"NL11INGB0001234567";"NL99ABNA0123456789";"OV";"Bij";"3000,00";"Overschrijving";"Salaris";"";""'].join("\n"));
    const r = (await json("/month?month=2026-10")).body;
    expect(r).toMatchObject({ month: "2026-10", previous: "2026-09", spendCents: 55000, prevSpendCents: 10000, incomeCents: 300000 });
    expect(r.categories[0]).toMatchObject({ name: "Home & furniture", amountCents: 40000, prevCents: 0 });
    expect(r.categories.find((c: any) => c.name === "Groceries")).toMatchObject({ amountCents: 15000, prevCents: 10000 });
    expect(r.payments[0]).toMatchObject({ amountCents: 40000 });
    expect(r.months).toEqual(["2026-10", "2026-09"]);
    expect((await json("/month")).body.month).toBe("2026-10"); // default: the last full month (today is 15 Nov)
    expect((await json("/month?month=2026-13")).body.month).toBe("2026-10"); // nonsense falls back
  });
  it("subscriptions with price change, yearly ones and shared rotation", async () => {
    const lines = ['"Datum";"Naam / Omschrijving";"Rekening";"Tegenrekening";"Code";"Af Bij";"Bedrag (EUR)";"Mutatiesoort";"Mededelingen";"Saldo na mutatie";"Tag"'];
    for (let m = 1; m <= 10; m++) lines.push(`"2026${String(m).padStart(2, "0")}06";"Netflix.com";"NL11INGB0001234567";"";"ID";"Af";"${m < 7 ? "13,99" : "15,99"}";"Online bankieren";"";"";""`);
    for (const y of [2024, 2025, 2026]) lines.push(`"${y}0926";"Disney Plus";"NL11INGB0001234567";"";"ID";"Af";"71,88";"Online bankieren";"";"";""`);
    await upload("s.csv", {}, lines.join("\n"));
    let data = (await json("/subscriptions")).body;
    let by = Object.fromEntries(data.items.map((i: any) => [i.name, i]));
    expect(by["Netflix.com"]).toMatchObject({ period: "monthly", priceChangeCents: 200, monthlyCents: 1599 });
    expect(by["Disney Plus"]).toMatchObject({ period: "yearly", monthlyCents: 599 });
    const sid = (await send("PUT", "/subscriptions", { key: by["Disney Plus"].key, name: "Disney+", period: "yearly", shared: true })).body.id;
    await send("PUT", `/subscriptions/${sid}/payers`, { year: 2026, payer: "Jo & Kim" });
    // negative: payers only for a subscription that exists, a sensible year and a short name
    expect((await send("PUT", "/subscriptions/99999/payers", { year: 2026, payer: "X" })).status).toBe(404);
    expect((await send("PUT", `/subscriptions/${sid}/payers`, { year: 12026, payer: "X" })).status).toBe(400);
    expect((await send("PUT", `/subscriptions/${sid}/payers`, { year: 2026, payer: "x".repeat(61) })).status).toBe(400);
    await send("PUT", "/subscriptions", { name: "Gmail storage", amountCents: 3000, period: "yearly" });
    data = (await json("/subscriptions")).body;
    by = Object.fromEntries(data.items.map((i: any) => [i.name, i]));
    expect(by["Disney+"]).toMatchObject({ shared: true, youPay: false });
    expect(data.totals.sharedByOthers).toContain("Disney+");
    expect(by["Gmail storage"]).toMatchObject({ source: "manual", monthlyCents: 250 });
  });
  it("subscriptions from the catalogue, with billing cycles, first payment dates and reminders", async () => {
    const today = "2026-11-15"; // the test app's fixed date
    const inDays = (n: number) => new Date(Date.parse(today) + n * 86400e3).toISOString().slice(0, 10);
    const yearAgoPlus2 = new Date(Date.parse(inDays(2)) - 0).toISOString().slice(0, 10).replace(/^(\d{4})/, (y) => String(+y - 1));
    expect((await send("PUT", "/subscriptions", { name: "Spotify", catalogId: "spotify", amountCents: 1199, period: "monthly", intervalCount: 1, startDate: inDays(2), remindDays: 3 })).status).toBe(200);
    expect((await send("PUT", "/subscriptions", { name: "Gym", amountCents: 6000, period: "monthly", intervalCount: 2, startDate: yearAgoPlus2, remindDays: 0 })).status).toBe(200);
    expect((await send("PUT", "/subscriptions", { name: "Domain", amountCents: 1200, period: "yearly", startDate: inDays(40), remindDays: 7 })).status).toBe(200);
    const data = (await json("/subscriptions")).body;
    const by = Object.fromEntries(data.items.map((i: any) => [i.name, i]));
    expect(by["Spotify"]).toMatchObject({ catalogId: "spotify", logoDomain: "spotify.com", nextDate: inDays(2), daysUntil: 2, remindNow: true, monthlyCents: 1199 });
    expect(by["Gym"]).toMatchObject({ intervalCount: 2, monthlyCents: 3000, nextDate: inDays(2), remindNow: false });
    expect(by["Domain"]).toMatchObject({ remindNow: false, daysUntil: 40 });
    expect(data.totals.reminders.map((r: any) => r.name)).toEqual(["Spotify"]);
    expect(data.totals.upcoming.map((r: any) => r.name)).toEqual(expect.arrayContaining(["Spotify", "Gym"]));
    expect(data.totals.upcoming.map((r: any) => r.name)).not.toContain("Domain");
    expect((await json("/subscriptions/reminders")).body.reminders).toMatchObject([{ name: "Spotify", daysUntil: 2, amountCents: 1199 }]);
    for (const bad of [{ intervalCount: 0 }, { intervalCount: 37 }, { intervalCount: 1.5 }, { startDate: "tomorrow" }, { startDate: "2026-13-40" }, { remindDays: 31 }, { remindDays: -1 }, { catalogId: "not-a-service" }])
      expect((await send("PUT", "/subscriptions", { name: "X", amountCents: 100, period: "monthly", ...bad })).status, JSON.stringify(bad)).toBe(400);
  });
  it("mortgage parts, events and validation", async () => {
    const pid = (await send("POST", "/mortgage/parts", { name: "Linear", principalCents: 12000000, rateBp: 300, type: "linear", startDate: "2024-01-01",
      termMonths: 120, extraMode: "term", taxReliefBp: 4000 })).body.id;
    for (const [date, type, valueCents, rateBp] of [["2025-01-01", "extra", 1000000, 0], ["2026-01-01", "rate", 0, 250]] as const)
      expect((await send("POST", "/mortgage/events", { partId: pid, date, type, valueCents, rateBp })).status).toBe(200);
    const m = (await json("/mortgage")).body;
    expect(m.months.find((r: any) => r.month === "2024-12").repaidCents).toBe(1200000);
    expect(m.months.find((r: any) => r.month === "2024-01").interestCents).toBe(30000);
    expect(m.totals.endMonth < "2033-12").toBe(true);
    expect((await send("POST", "/mortgage/events", { partId: pid, date: "2026-01-01", type: "extra", valueCents: 99.5 })).status).toBe(400);
  });
  it("renegotiated rate: stored with its new fixed period, counted from that month, and validated", async () => {
    const pid = (await send("POST", "/mortgage/parts", { name: "Linear", principalCents: 12000000, rateBp: 300, type: "linear", startDate: "2024-01-01",
      termMonths: 120, extraMode: "term", fixedUntil: "2026-01-01" })).body.id;
    expect((await send("POST", "/mortgage/events", { partId: pid, date: "2026-03-10", type: "rate", rateBp: 200, fixedUntil: "2036-03-01", note: "Renegotiated" })).status).toBe(200);
    const m = (await json("/mortgage")).body;
    expect(m.months.find((r: any) => r.month === "2026-02").rateBp).toBe(300);
    expect(m.months.find((r: any) => r.month === "2026-03").rateBp).toBe(200);
    expect(m.parts[0].currentFixedUntil).toBe("2036-03-01");
    expect(m.parts[0].events[0].savedCents).toBeGreaterThan(0);
    // negative: unknown loan part, fixed period ending before the new rate starts, impossible rate, € 0 extra
    expect((await send("POST", "/mortgage/events", { partId: 999, date: "2026-03-10", type: "rate", rateBp: 200 })).status).toBe(400);
    expect((await send("POST", "/mortgage/events", { partId: pid, date: "2026-03-10", type: "rate", rateBp: 200, fixedUntil: "2026-01-01" })).status).toBe(400);
    expect((await send("POST", "/mortgage/events", { partId: pid, date: "2026-03-10", type: "rate", rateBp: 9000 })).status).toBe(400);
    expect((await send("POST", "/mortgage/events", { partId: pid, date: "2026-03-10", type: "extra", valueCents: 0 })).status).toBe(400);
    expect((await send("POST", "/mortgage/events", { partId: pid, date: "2026-03-10", type: "extra", valueCents: 100, fixedUntil: "2030-01-01" })).status).toBe(400);
  });
  it("yearly extra repayment limit: 10% by default, settable 0–100%, checked per calendar year", async () => {
    expect((await json("/settings")).body.mortgage_extra_limit_bp).toBe("1000");
    const pid = (await send("POST", "/mortgage/parts", { name: "A", principalCents: 10000000, rateBp: 300, type: "annuity", startDate: "2024-01-01", termMonths: 360 })).body.id;
    await send("POST", "/mortgage/events", { partId: pid, date: "2026-05-01", type: "extra", valueCents: 1500000 });
    let m = (await json("/mortgage")).body;
    expect(m.totals.extraLimitCents).toBe(1000000);
    expect(m.extraYears.find((y: any) => y.year === "2026")).toMatchObject({ extraCents: 1500000, overCents: 500000, leftCents: 0 });
    expect((await send("PUT", "/settings", { mortgage_extra_limit_bp: 2000 })).status).toBe(200);
    m = (await json("/mortgage")).body;
    expect(m.extraYears.find((y: any) => y.year === "2026")).toMatchObject({ overCents: 0, leftCents: 500000 });
    for (const v of [-1, 10001, 12.5, "x"]) expect((await send("PUT", "/settings", { mortgage_extra_limit_bp: v })).status).toBe(400);
    expect((await send("PUT", "/settings", { mortgage_extra_limit_bp: 0 })).status).toBe(200);
    expect((await json("/mortgage")).body.totals.extraLimitCents).toBe(0);
  });
});

describe("export", () => {
  it("CSV per table and a JSON dump of everything, amounts in cents", async () => {
    await upload("ing.csv");
    const csv = await (await req("/api/export/transactions.csv")).text();
    expect(csv.split("\n")[0]).toContain("amount,amount_cents");
    expect(csv).toContain("-45.67,-4567");
    for (const t of ["categories", "rules", "accounts", "trips", "mortgage_parts", "mortgage_events", "subscriptions"])
      expect((await req(`/api/export/${t}.csv`)).status).toBe(200);
    expect((await req("/api/export/nope.csv")).status).toBe(404);
    const dump = await (await req("/api/export/all.json")).json() as any;
    expect(dump).toMatchObject({ format: "my-finances-export", moneyUnit: "cents" });
    expect(dump.transactions).toHaveLength(10);
    expect(dump.transactions.every((t: any) => Number.isInteger(t.amountCents))).toBe(true);
    expect(dump.categories.length).toBeGreaterThan(10);
  });
});

describe("example data", () => {
  it("loads only into an empty app and is removed completely, with defaults restored", async () => {
    expect((await send("DELETE", "/example", {})).status).toBe(409);           // nothing to remove
    expect((await send("POST", "/example/start", {})).status).toBe(200);
    expect((await json("/settings")).body.example_data).toBe("1");
    await upload("ing.csv");
    await send("PUT", "/settings", { property_value_cents: 45000000, household_name: "The Jansens" });
    const cats = (await json("/categories")).body.length;
    await send("POST", "/categories", { name: "Made up", color: "#123456" });
    expect((await send("DELETE", "/example", {})).status).toBe(200);
    const s = (await json("/settings")).body;
    expect(s).toMatchObject({ transaction_count: 0, property_value_cents: "", household_name: "The Jansens" });
    expect(s.example_data).toBeUndefined();
    expect((await json("/categories")).body.length).toBe(cats);
    expect((await json("/imports")).body).toHaveLength(0);
  });
  it("won't load the example on top of real data", async () => {
    await upload("ing.csv");
    expect((await send("POST", "/example/start", {})).status).toBe(409);
  });
});

describe("Dutch Tax Helper module", () => {
  it("is mounted at /api/tax and keeps its data in SQLite", async () => {
    const st = (await (await req("/api/tax/state")).json()).state;
    expect(st.years).toBeTypeOf("object");
    const put = await req("/api/tax/state", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...st, name: "Test" }) });
    expect(put.status).toBe(200);
    expect(JSON.parse(db.get<{ value: string }>(sql`SELECT value FROM tax_kv WHERE key = 'state'`)!.value).name).toBe("Test");
    const up = await (await req("/api/tax/files", { method: "POST", headers: { "content-type": "text/plain", "x-file-name": "jaaropgaaf.txt" }, body: "loon 50000" })).json();
    expect(await (await req(`/api/tax/files/${up.id}`)).text()).toBe("loon 50000");
    await req(`/api/tax/files/${up.id}`, { method: "DELETE" });
    expect(db.all(sql`SELECT id FROM tax_blobs`)).toEqual([]);
  });
  it("Remove example data leaves your tax figures alone", async () => {
    db.run(sql`INSERT INTO tax_kv (key, value) VALUES ('state', '{"name":"Kept"}')`);
    await send("POST", "/example/start", {});
    await upload("ing.csv");
    expect((await send("DELETE", "/example", {})).status).toBe(200);
    expect(db.get<{ value: string }>(sql`SELECT value FROM tax_kv WHERE key = 'state'`)!.value).toBe('{"name":"Kept"}');
  });
});

describe("bank files used across screens", () => {
  it("an upload lists the accounts in the file so they can be named, and naming keeps other settings", async () => {
    const r = await upload("ing.csv");
    expect(r.body.accounts.length).toBeGreaterThan(0);
    const acc = r.body.accounts[0].account;
    expect(r.body.accounts[0].name).toBe("");
    await send("PUT", "/accounts", { account: acc, name: "Joint", kind: "bank", manualBalanceCents: 12345 });
    await send("PUT", "/accounts", { account: acc, name: "Joint account" });
    const a = (await json("/accounts")).body.find((x: any) => x.account === acc);
    expect(a).toMatchObject({ name: "Joint account", manualBalanceCents: 12345 });
    expect((await upload("ing.csv")).body.accounts[0].name).toBe("Joint account");
    expect((await send("PUT", "/accounts", { account: acc, name: "x".repeat(61) })).status).toBe(400);
  });
  it("tax insights: 1 January balances, mortgage interest, income per payer; figures go into the return only on request", async () => {
    const mk = (date: string, name: string, amount: string, saldo: string, afbij = "Af") => `"${date}";"${name}";"NL11INGB0001234567";"";"OV";"${afbij}";"${amount}";"Overschrijving";"";"${saldo}";""`;
    const head = '"Datum";"Naam / Omschrijving";"Rekening";"Tegenrekening";"Code";"Af Bij";"Bedrag (EUR)";"Mutatiesoort";"Mededelingen";"Saldo na mutatie";"Tag"';
    const rows = [head, mk("20241230", "Albert Heijn", "10,00", "1.000,00")];
    for (let m = 1; m <= 12; m++) {
      const mm = String(m).padStart(2, "0");
      rows.push(mk(`2025${mm}01`, "Werkgever BV", "3000,00", "4.000,00", "Bij"), mk(`2025${mm}02`, "ING Hypotheken", "1000,00", "3.000,00"));
    }
    const form = new FormData(); form.append("file", new File([rows.join("\n") + "\n"], "ing.csv"));
    expect((await json("/import", { method: "POST", body: form })).status).toBe(200);
    await send("POST", "/mortgage/parts", { name: "Loan", principalCents: 12000000, rateBp: 300, type: "linear", startDate: "2024-01-01", termMonths: 120, extraMode: "term", taxReliefBp: 0 });
    const m = (await json("/mortgage")).body;
    expect(m.bank, JSON.stringify(Object.keys(m))).toMatchObject({ count: 12, typicalCents: 100000 });
    const i = (await json("/insights/tax?year=2025")).body;
    expect(i.box3.totalCents).toBe(100000);                         // balance after 30 Dec 2024
    expect(i.box3.accounts[0]).toMatchObject({ how: "before", from: "2024-12-30", check: false });
    expect(i.mortgage.interestCents).toBe(250 * (108 + 107 + 106 + 105 + 104 + 103 + 102 + 101 + 100 + 99 + 98 + 97)); // months 13–24 of the hand-checked loan
    expect(i.mortgage.bankMonths).toBe(12);
    expect(i.income[0]).toMatchObject({ payer: expect.stringMatching(/Werkgever/), totalCents: 3600000, months: 12, regular: true });
    expect(i.box3.inReturn).toBe("");
    // nothing was written to the tax return yet; now on request
    expect((await send("POST", "/insights/tax/apply", { year: 2025, field: "box3_bank", cents: 100000 })).status).toBe(200);
    expect((await send("POST", "/insights/tax/apply", { year: 2025, field: "mortgage_interest", cents: i.mortgage.interestCents })).status).toBe(200);
    const st = (await json("/tax/state")).body.state;
    expect(st.years["2025"].bank).toBe("1000.00");
    expect(Number(st.income["2025"].me.interest) * 100).toBe(i.mortgage.interestCents);
    expect((await json("/insights/tax?year=2025")).body.box3.inReturn).toBe("1000.00");
  });
  it("refuses bad input to the tax bridge", async () => {
    expect((await send("POST", "/insights/tax/apply", { year: 2019, field: "box3_bank", cents: 1 })).status).toBe(400);
    expect((await send("POST", "/insights/tax/apply", { year: 2025, field: "wage", cents: 1 })).status).toBe(400);
    expect((await send("POST", "/insights/tax/apply", { year: 2025, field: "box3_bank", cents: 1.5 })).status).toBe(400);
    expect((await send("POST", "/insights/tax/apply", { year: 2025, field: "box3_bank", cents: -1 })).status).toBe(400);
    expect((await json("/insights/tax?year=1999")).status).toBe(400);
  });
});
