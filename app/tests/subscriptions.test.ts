import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { paymentsBetween, toEuroCents } from "@finances/shared";
import { createApp, type AppOptions } from "../server/src/app";
import { orderedMigrations, runMigrations } from "../server/src/db/migrate";
import * as schema from "../server/src/db/schema";
import { seed } from "../server/src/db/seed";
import type { DB } from "../server/src/db/types";
import { blockedAddress, checkNtfyServer, makeNtfy, type NtfyFetch } from "../server/src/ntfy";
import { peopleData } from "../server/src/people-data";
import { parseEcb } from "../server/src/rates";
import { makeCipher } from "../server/src/security/crypto";
import { fold, icsText, refreshRates, sendDueNotes, storedRates } from "../server/src/subscriptions";

const MIG = join(__dirname, "../server/drizzle");
const migrations = orderedMigrations(JSON.parse(readFileSync(join(MIG, "meta/_journal.json"), "utf8")),
  Object.fromEntries(readdirSync(MIG).filter((f) => f.endsWith(".sql")).map((f) => [f.replace(/\.sql$/, ""), readFileSync(join(MIG, f), "utf8")])));
const newDb = () => { const s = new Database(":memory:"); s.pragma("foreign_keys = ON"); const db = drizzle(s, { schema }); runMigrations(db, migrations); seed(db); return db; };
const PASSWORD = "correct horse battery staple", KEY = new Uint8Array(32).fill(7), RATES = { date: "2026-11-13", rates: { USD: 1.25, JPY: 160 } };
let app: ReturnType<typeof createApp>, db: ReturnType<typeof newDb>, clock: number, cookie: string, today: string, noteStatus: number, ratesUp: boolean;
let sent: { url: string; headers: Record<string, string>; body: string }[];
const ntfyFetch: NtfyFetch = async (url, init) => { sent.push({ url, headers: init.headers, body: init.body }); return { status: noteStatus }; };
const ntfy = makeNtfy(ntfyFetch);

const req = (path: string, init: RequestInit = {}, as = cookie) => app.request(path, { ...init, headers: { "sec-fetch-site": "same-origin", ...(as ? { cookie: as } : {}), ...(init.headers as Record<string, string> || {}) } });
const call = async (method: string, path: string, body?: unknown, as = cookie) => {
  const r = await req(`/api${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }) }, as);
  return { status: r.status, body: await r.json() as any };
};
const start = async (opts: Partial<AppOptions> = {}) => {
  db = newDb();
  app = createApp({ db, today: () => today, now: () => clock, secretKey: KEY, ntfy, calendarFeed: true, fetchRates: async () => (ratesUp ? RATES : null), ...opts });
  const r = await req("/api/auth/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "household", password: PASSWORD }) }, "");
  cookie = (r.headers.get("set-cookie") || "").split(";")[0];
};
const confirm = () => call("POST", "/auth/confirm", { password: PASSWORD });
const add = async (b: Record<string, unknown>) => (await call("PUT", "/subscriptions", { period: "monthly", amountCents: 1000, ...b }));
const screen = async () => (await call("GET", "/subscriptions")).body;
/** ING export with one payment a month to the same shop. */
const importMonthly = async (name: string, amounts: [string, string][]) => {
  const csv = ['"Date";"Name / Description";"Account";"Counterparty";"Code";"Debit/credit";"Amount (EUR)";"Transaction type";"Notifications"',
    ...amounts.map(([d, a]) => `"${d.replace(/-/g, "")}";"${name}";"NL11INGB0001234567";"";"IC";"Debit";"${a}";"SEPA direct debit";"x"`)].join("\n");
  const form = new FormData(); form.append("file", new File([csv], "ing.csv"));
  const r = await req("/api/import", { method: "POST", body: form }); expect(r.status).toBe(200); expect((await r.json() as any).added).toBe(amounts.length);
};
beforeEach(async () => { clock = Date.parse("2026-11-15T12:00:00Z"); today = "2026-11-15"; sent = []; noteStatus = 200; ratesUp = true; await start(); });

describe("subscriptions: budget, currencies, categories, cancelling", () => {
  it("keeps a budget and refuses a bad one", async () => {
    expect((await screen()).budgetCents).toBeNull();
    expect((await call("PUT", "/settings", { subscriptions_budget_cents: 5000 })).status).toBe(200);
    expect((await screen()).budgetCents).toBe(5000);
    for (const v of [-1, 1.5, "50"]) expect((await call("PUT", "/settings", { subscriptions_budget_cents: v })).status).toBe(400);
    await call("PUT", "/settings", { subscriptions_budget_cents: null });
    expect((await screen()).budgetCents).toBeNull();
  });
  it("counts another currency in euros, whole cents, and refuses what it has no rate for", async () => {
    expect((await add({ name: "ChatGPT", amountCents: 2000, currency: "USD" })).status).toBe(200);
    const d = await screen();
    expect(d.items[0]).toMatchObject({ currency: "USD", priceCents: 2000, amountCents: 1600, monthlyCents: 1600, noRate: false });
    expect(d.ratesDate).toBe("2026-11-13");
    expect((await add({ name: "X", currency: "XXX" })).status).toBe(400);
    expect((await add({ name: "X", currency: "GBP" })).status).toBe(503); // not in the list that was read
    expect(toEuroCents(100, "constructor", RATES)).toBeNull();
    expect(JSON.stringify((await call("GET", "/settings")).body)).not.toContain("fx_rates");
  });
  it("without rates another currency isn't accepted, and old rates stay when new ones can't be read", async () => {
    ratesUp = false;
    expect((await add({ name: "X", currency: "USD" })).status).toBe(503);
    ratesUp = true; await refreshRates(db, async () => RATES, clock);
    expect(await refreshRates(db, async () => { throw new Error("down"); }, clock + 48 * 3600e3)).toMatchObject({ date: "2026-11-13" });
    expect(storedRates(db)?.rates.USD).toBe(1.25);
  });
  it("saves category, payment method and website, and refuses unsafe or bad values", async () => {
    const id = (await add({ name: "Netflix", catalogId: "netflix", paymentMethod: "Visa", url: "netflix.com/account" })).body.id;
    let i = (await screen()).items[0];
    expect(i).toMatchObject({ group: "Video streaming", paymentMethod: "Visa", url: "https://netflix.com/account", logoDomain: "netflix.com", autoRenew: true });
    await add({ id, name: "Netflix", catalogId: "netflix" }); // fields that aren't sent stay
    i = (await screen()).items[0]; expect(i).toMatchObject({ paymentMethod: "Visa", url: "https://netflix.com/account" });
    for (const bad of [{ url: "javascript:alert(1)" }, { url: "https://a:b@x.com" }, { url: "ftp://x.com" }, { url: 'data:text/html,x' }, { category: "x".repeat(61) }, { paymentMethod: 5 }, { cancelBy: "soon" }, { cancelBy: "2026-13-40" }, { amountCents: -1 },
      { period: "hourly" }, { period: "daily", intervalCount: 366 }, { period: "monthly", intervalCount: 37 }, { ended: true, replacedBy: 999 }])
      expect((await add({ name: "X", ...bad })).status, JSON.stringify(bad)).toBe(400);
    expect((await add({ id: 999, name: "X" })).status).toBe(404);
  });
  it("cancelling notes the day and counts what is saved, less the replacement", async () => {
    const a = (await add({ name: "Old", amountCents: 1500 })).body.id, b = (await add({ name: "New", amountCents: 500 })).body.id;
    await add({ id: a, name: "Old", amountCents: 1500, ended: true, replacedBy: b });
    let d = await screen();
    expect(d.items.find((i: any) => i.id === a)).toMatchObject({ endedOn: "2026-11-15", replacedBy: b, counts: false });
    expect(d.stats).toMatchObject({ savedMonthlyCents: 1000, cancelledCount: 1 });
    await call("DELETE", `/subscriptions/${b}`);
    expect((await screen()).items.find((i: any) => i.id === a).replacedBy).toBeNull();
    await add({ id: a, name: "Old", amountCents: 1500, ended: false });
    d = await screen(); expect(d.items[0]).toMatchObject({ endedOn: "", counts: true });
  });
  it("recognises services by name for their category, and doesn't guess on short names", async () => {
    for (const name of ["Netflix.com", "Spotify Family", "Nosh box", "Something else"]) await add({ name });
    expect(Object.fromEntries((await screen()).items.map((i: any) => [i.name, i.group]))).toEqual({ "Netflix.com": "Video streaming", "Spotify Family": "Music & audio", "Nosh box": "", "Something else": "" });
  });
  it("30-day plans and daily prices", async () => {
    await add({ name: "SIM", period: "daily", intervalCount: 30, amountCents: 1000, startDate: "2026-11-01" });
    expect((await screen()).items[0]).toMatchObject({ nextDate: "2026-12-01", monthlyCents: 1014 });
  });
});

describe("subscriptions: calendar, statistics and tips", () => {
  it("shows what was paid and what is still to come, leaving out years someone else pays", async () => {
    await importMonthly("Spotify", [["2026-08-06", "9,99"], ["2026-09-06", "9,99"], ["2026-10-06", "11,99"], ["2026-11-06", "11,99"]]);
    const id = (await add({ name: "TV", period: "monthly", amountCents: 2500, startDate: "2026-01-31", shared: true })).body.id;
    await call("PUT", `/subscriptions/${id}/payers`, { year: 2027, payer: "Sam" });
    const d = await screen(), dates = (name: string, from: string, to: string) => paymentsBetween(d.items, from, to, today, d.household).filter((x) => x.item.name === name).map((x) => [x.date, x.amountCents, x.paid]);
    expect(dates("Spotify", "2026-10-01", "2026-12-31")).toEqual([["2026-10-06", 1199, true], ["2026-11-06", 1199, true], ["2026-12-06", 1199, false]]);
    expect(dates("TV", "2026-11-01", "2027-03-31")).toEqual([["2026-11-30", 2500, false], ["2026-12-31", 2500, false]]);
    const nov = d.stats.months.find((m: any) => m.month === "2026-11");
    expect(nov).toEqual({ month: "2026-11", paidCents: 1199, expectedCents: 2500 });
    expect(d.stats.dueThisMonthCents).toBe(2500);
    expect(d.stats.months).toHaveLength(19);
    expect(d.items.find((i: any) => i.name === "Spotify").paymentMethod).toBe("INGB ··4567");
    expect(d.tips).toContainEqual(expect.objectContaining({ kind: "price_up", name: "Spotify", fromCents: 999, toCents: 1199, yearlyCents: 2400 }));
  });
  it("a bank price you didn't change keeps following the bank; overlaps and charges after cancelling are pointed out", async () => {
    await importMonthly("Spotify", [["2026-08-06", "9,99"], ["2026-09-06", "9,99"], ["2026-10-06", "9,99"]]);
    let i = (await screen()).items[0];
    expect(i.ownPrice).toBe(false);
    today = "2026-10-20"; await add({ key: i.key, name: "Spotify", catalogId: "spotify", amountCents: null, ended: true });
    today = "2026-11-15"; await importMonthly("Spotify", [["2026-11-06", "11,99"]]);
    await add({ name: "Deezer", catalogId: "deezer" }); await add({ name: "Tidal", catalogId: "tidal" });
    const d = await screen(); i = d.items.find((x: any) => x.name === "Spotify");
    expect(i).toMatchObject({ amountCents: 1199, ended: true });
    expect(d.tips).toContainEqual(expect.objectContaining({ kind: "still_charged", name: "Spotify", date: "2026-11-06" }));
    expect(d.tips).toContainEqual(expect.objectContaining({ kind: "same_kind", group: "Music & audio", names: ["Deezer", "Tidal"], monthlyCents: 2000 }));
  });
});

describe("phone notifications", () => {
  const cipher = makeCipher(KEY), run = () => sendDueNotes(db, cipher, ntfy, today, null);
  const setUp = async (b: Record<string, unknown> = {}) => { await confirm(); return call("PUT", "/subscriptions/phone", { server: "http://192.168.1.5:8080", topic: "topic-1", token: "tk_abcdefghijkl", lang: "en", ...b }); };
  it("need a sign-in and the password again; the token is encrypted and never shown or exported", async () => {
    expect((await call("GET", "/subscriptions/phone", undefined, "")).status).toBe(401);
    clock += 60 * 60_000;
    expect((await call("PUT", "/subscriptions/phone", { server: "https://ntfy.sh", topic: "a" })).status).toBe(403);
    expect((await setUp()).body).toEqual({ available: true, server: "http://192.168.1.5:8080", topic: "topic-1", tokenSet: true, lang: "en" });
    expect(JSON.stringify(db.select().from(schema.settings).all())).not.toContain("tk_abcdefghijkl");
    for (const path of ["/settings", "/export/all.json"]) { const x = JSON.stringify((await call("GET", path)).body); expect(x).not.toContain("ntfy_"); expect(x).not.toContain("topic-1"); }
  });
  it("refuse addresses that could reach something else (SSRF)", async () => {
    for (const server of ["http://127.0.0.1", "http://169.254.169.254", "http://0.0.0.0", "http://[::1]", "http://[::ffff:127.0.0.1]", "http://[fe80::1]", "file:///etc/passwd", "http://u:p@192.168.1.5", "http://192.168.1.5/topic", "nonsense"])
      expect((await setUp({ server })).status, server).toBe(400);
    for (const bad of [{ topic: "a/b" }, { topic: "x".repeat(65) }, { token: "secret" }]) expect((await setUp(bad)).status).toBe(400);
    expect(blockedAddress("192.168.1.5")).toBe(false);
    await expect(checkNtfyServer("http://224.0.0.1")).rejects.toThrow();
  });
  it("go out once per payment and once to cancel, and again after a failure", async () => {
    await setUp();
    await add({ name: "Música", amountCents: 1199, startDate: "2026-11-17", remindDays: 3 });
    await add({ name: "Trial", startDate: "2026-11-20", cancelBy: "2026-11-15", url: "https://example.com/cancel" });
    await add({ name: "Later", startDate: "2026-12-14", remindDays: 3 });
    noteStatus = 500; expect(await run()).toBe(0);
    noteStatus = 200; sent = []; expect(await run()).toBe(2);
    expect(await run()).toBe(0);
    expect(sent.map((x) => x.url)).toEqual(["http://192.168.1.5:8080/topic-1", "http://192.168.1.5:8080/topic-1"]);
    const due = sent.find((x) => x.body.includes("11.99"))!, cancel = sent.find((x) => x.headers.Title.startsWith("Cancel"))!;
    expect(due.headers).toMatchObject({ Title: "=?UTF-8?B?TcO6c2ljYQ==?=", Authorization: "Bearer tk_abcdefghijkl" });
    expect(due.body).toContain("in 2 days, on 17 November");
    expect(cancel.headers.Click).toBe("https://example.com/cancel");
    expect((await call("GET", "/subscriptions/reminders")).body.toCancel).toMatchObject([{ name: "Trial" }]);
    today = "2026-12-15"; expect(await run()).toBe(1); // next month's payment; the reminder to cancel is over
  });
  it("a test needs a topic, and says when ntfy refuses", async () => {
    expect((await call("POST", "/subscriptions/phone/test")).status).toBe(409);
    await setUp(); expect((await call("POST", "/subscriptions/phone/test")).status).toBe(200);
    noteStatus = 403; expect((await call("POST", "/subscriptions/phone/test")).status).toBe(502);
  });
});

describe("calendar address", () => {
  it("is private: made with the password, readable without a session, replaced and turned off at once", async () => {
    await add({ name: "Netflix; a,b\r\nEND:VCALENDAR", startDate: "2026-11-20", notes: "secret note" });
    expect((await call("POST", "/subscriptions/calendar", {}, "")).status).toBe(401);
    clock += 60 * 60_000;
    expect((await call("POST", "/subscriptions/calendar", {})).status).toBe(403);
    await confirm(); expect((await call("POST", "/subscriptions/calendar", { lang: "en" })).status).toBe(200);
    const { path } = (await call("GET", "/subscriptions/calendar")).body;
    const r = await req(path, {}, ""), text = await r.text();
    expect(r.status).toBe(200); expect(r.headers.get("content-type")).toContain("text/calendar");
    expect(text).toContain("DTSTART;VALUE=DATE:20261120"); expect(text).toContain("SUMMARY:Netflix\\; a\\,b"); expect(text).not.toContain("secret note");
    expect(text.match(/^END:VCALENDAR/gm)).toHaveLength(1);
    expect(JSON.stringify(db.select().from(schema.calendarFeeds).all())).not.toContain(path.split("k=")[1]);
    for (const p of ["/api/calendar.ics", "/api/calendar.ics?k=x", `/api/calendar.ics?k=${"A".repeat(43)}`]) expect((await req(p, {}, "")).status).toBe(404);
    expect((await req(path, { method: "POST" }, "")).status).toBe(401);
    await call("POST", "/subscriptions/calendar", {}); expect((await req(path, {}, "")).status).toBe(404);
    const now = (await call("GET", "/subscriptions/calendar")).body.path; await call("DELETE", "/subscriptions/calendar");
    expect((await req(now, {}, "")).status).toBe(404);
  });
  it("shows only its owner's subscriptions, and stops when the account is turned off or removed", async () => {
    const dbs = new Map<string, DB>();
    await start({ people: peopleData({ open: (k) => { if (!dbs.has(k)) dbs.set(k, newDb()); return dbs.get(k)!; }, remove: (k) => { dbs.delete(k); } }) });
    await add({ name: "Mine", startDate: "2026-11-20" });
    await confirm();
    expect((await call("POST", "/admin/users", { username: "sam", password: PASSWORD, role: "user" })).status).toBeLessThan(300);
    const login = await req("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "sam", password: PASSWORD }) }, "");
    const sam = (login.headers.get("set-cookie") || "").split(";")[0];
    await call("PUT", "/subscriptions", { name: "Sams", period: "monthly", amountCents: 100, startDate: "2026-11-20" }, sam);
    await call("POST", "/auth/confirm", { password: PASSWORD }, sam);
    expect((await call("POST", "/subscriptions/calendar", {}, sam)).status).toBe(200);
    const { path } = (await call("GET", "/subscriptions/calendar", undefined, sam)).body;
    const text = await (await req(path, {}, "")).text();
    expect(text).toContain("Sams"); expect(text).not.toContain("Mine");
    expect((await call("GET", "/subscriptions/calendar")).body.on).toBe(false);
    const id = db.select().from(schema.authUser).all().find((u) => u.username === "sam")!.id;
    db.update(schema.authUser).set({ status: "disabled" }).run(); expect((await req(path, {}, "")).status).toBe(404);
    db.update(schema.authUser).set({ status: "active" }).run(); expect((await req(path, {}, "")).status).toBe(200);
    expect((await call("DELETE", `/admin/users/${id}`)).status).toBe(200);
    expect(db.select().from(schema.calendarFeeds).all()).toEqual([]);
  });
  it("is limited per address", async () => {
    let last = 0; for (let n = 0; n < 62; n++) last = (await req("/api/calendar.ics?k=x", {}, "")).status;
    expect(last).toBe(429);
  });
  it("writes lines a calendar can read", () => {
    expect(icsText("a\\b;c,d\ne\rf")).toBe("a\\\\b\\;c\\,d\\ne f");
    for (const l of fold(`SUMMARY:${"é".repeat(100)}`).split("\r\n")) expect(Buffer.byteLength(l)).toBeLessThanOrEqual(75);
  });
});

it("reads the European Central Bank's list, and nothing else", () => {
  expect(parseEcb("<gesmes:Envelope><Cube><Cube time='2026-11-13'><Cube currency='USD' rate='1.1621'/><Cube currency='JPY' rate='179.58'/><Cube currency='BAD' rate='x'/></Cube></Cube></gesmes:Envelope>"))
    .toEqual({ date: "2026-11-13", rates: { USD: 1.1621, JPY: 179.58 } });
  expect(parseEcb("<html>Sorry</html>")).toBeNull();
});
