import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fetchableUrl, privateAddress } from "../server/src/vouchers/fetch.js";
import { checkOffers, matches, parseOffers, priceOf } from "../server/src/vouchers/offers.js";
import { checkDueOffers, sendReminders } from "../server/src/vouchers/reminders.js";
import { daysLeft, type VoucherRow } from "../server/src/vouchers/store.js";
import { addPerson, Client, fakeNotify, fakeOffers, notes, offerCalls, offerPages, resetFakes, setUp, startApp, type TestApp } from "./helpers.js";

let app: TestApp;
let client: Client;
beforeEach(async () => {
  resetFakes();
  app = await startApp();
  ({ client } = await setUp(app));
});
afterEach(async () => {
  await app.close();
});

const IKEA = { organisation: "IKEA", title: "Cadeaukaart", website: "https://www.ikea.com/nl/nl/", amount: 5000, expiresOn: "2030-03-01", code: "6280 0012 3456 7890", pin: "1234" };
const iso = (d: Date) => d.toISOString().slice(0, 10);
const inDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const row = (id: string) => app.db.prepare("SELECT * FROM vouchers WHERE id = ?").get(id) as unknown as VoucherRow;
const ntfy = () => client.put("/api/settings/vouchers", { offersCheck: true, ntfyServer: "https://127.0.0.1", ntfyTopic: "vouchers-test-topic", remindDays: [30, 7, 1], notifyOffers: true, lang: "en" });

describe("vouchers", () => {
  it("adds, lists, shows, edits and deletes a voucher", async () => {
    const add = await client.post("/api/vouchers", IKEA);
    expect(add.status).toBe(201);
    const v = add.data.voucher;
    expect(v).toMatchObject({ organisation: "IKEA", amount: 5000, balance: 5000, currency: "EUR", expiresOn: "2030-03-01", hasCode: true, hasPin: true, codeHint: "7890", status: "active" });
    expect(JSON.stringify(add.data)).not.toContain("3456");
    expect(JSON.stringify(add.data)).not.toContain("1234");
    expect((await client.get("/api/vouchers")).data.vouchers).toHaveLength(1);
    expect((await client.get(`/api/vouchers/${v.id}`)).data.voucher.organisation).toBe("IKEA");
    const edit = await client.put(`/api/vouchers/${v.id}`, { ...IKEA, code: undefined, pin: "", balance: 1250, note: "Birthday" });
    expect(edit.status).toBe(200);
    expect(edit.data.voucher).toMatchObject({ balance: 1250, hasCode: true, hasPin: false, note: "Birthday" });
    expect((await client.post(`/api/vouchers/${v.id}/reveal`)).data).toEqual({ code: IKEA.code, pin: "" });
    expect((await client.del(`/api/vouchers/${v.id}`)).status).toBe(200);
    expect((await client.get(`/api/vouchers/${v.id}`)).status).toBe(404);
  });

  it("keeps the code and PIN encrypted at rest and shows them only on request", async () => {
    const v = (await client.post("/api/vouchers", IKEA)).data.voucher;
    const r = row(v.id);
    expect(r.code_enc).not.toContain("3456");
    expect(r.pin_enc).not.toBe("1234");
    expect(r.code_hint).toBe("7890");
    const reveal = await client.post(`/api/vouchers/${v.id}/reveal`);
    expect(reveal.data).toEqual({ code: IKEA.code, pin: "1234" });
    expect(reveal.headers.get("cache-control")).toBe("no-store");
    // a ciphertext moved to another voucher doesn't open there (the voucher id is bound to it)
    const other = (await client.post("/api/vouchers", { organisation: "Bongo" })).data.voucher;
    app.db.prepare("UPDATE vouchers SET code_enc = ? WHERE id = ?").run(r.code_enc, other.id);
    expect((await client.post(`/api/vouchers/${other.id}/reveal`)).data.code).toBe("");
  });

  it("a short code isn't shown as its own hint", async () => {
    const v = (await client.post("/api/vouchers", { organisation: "Podium", code: "AB12" })).data.voucher;
    expect(v.codeHint).toBe("");
  });

  it("marks used, puts it back, and sorts used and expired vouchers into the archive", async () => {
    const a = (await client.post("/api/vouchers", IKEA)).data.voucher;
    await client.post("/api/vouchers", { organisation: "KLM", expiresOn: "2020-01-01" });
    await client.post("/api/vouchers", { organisation: "Ticketmaster" });
    expect((await client.get("/api/vouchers")).data.vouchers.map((v: { organisation: string }) => v.organisation)).toEqual(["IKEA", "Ticketmaster"]);
    expect((await client.req("PATCH", `/api/vouchers/${a.id}`, { json: { status: "used", balance: 0 } })).data.voucher).toMatchObject({ status: "used", balance: 0 });
    expect((await client.get("/api/vouchers?scope=archive")).data.vouchers.map((v: { organisation: string }) => v.organisation).sort()).toEqual(["IKEA", "KLM"]);
    const back = await client.req("PATCH", `/api/vouchers/${a.id}`, { json: { status: "active", balance: 2000 } });
    expect(back.data.voucher).toMatchObject({ status: "active", usedAt: null, balance: 2000 });
  });

  it("refuses a balance above the amount", async () => {
    expect((await client.post("/api/vouchers", { organisation: "IKEA", amount: 1000, balance: 2000 })).status).toBe(400);
    const v = (await client.post("/api/vouchers", { organisation: "IKEA", amount: 1000 })).data.voucher;
    expect((await client.req("PATCH", `/api/vouchers/${v.id}`, { json: { balance: 1001 } })).status).toBe(400);
  });

  it("refuses offers addresses on the local network or the Umbrel itself", async () => {
    for (const u of ["http://127.0.0.1/", "http://10.21.0.4:8080/", "http://192.168.1.1/", "http://169.254.169.254/latest", "http://umbrel.local/", "http://localhost/", "file:///etc/passwd", "https://user:pw@example.com/", "https://example.com:8443/"])
      expect((await client.post("/api/vouchers", { organisation: "X", offersUrl: u })).status, u).toBe(400);
    expect((await client.post("/api/vouchers", { organisation: "X", offersUrl: "https://www.example.com/offers" })).status).toBe(201);
  });
});

describe("each person's vouchers are their own", () => {
  it("someone else's voucher is 404 for every action", async () => {
    const v = (await client.post("/api/vouchers", IKEA)).data.voucher;
    const { client: bruno } = await addPerson(app, client);
    expect((await bruno.get("/api/vouchers")).data.vouchers).toHaveLength(0);
    expect((await bruno.get(`/api/vouchers/${v.id}`)).status).toBe(404);
    expect((await bruno.post(`/api/vouchers/${v.id}/reveal`)).status).toBe(404);
    expect((await bruno.put(`/api/vouchers/${v.id}`, { organisation: "Mine now" })).status).toBe(404);
    expect((await bruno.req("PATCH", `/api/vouchers/${v.id}`, { json: { status: "used" } })).status).toBe(404);
    expect((await bruno.post(`/api/vouchers/${v.id}/offers/check`)).status).toBe(404);
    expect((await bruno.del(`/api/vouchers/${v.id}`)).status).toBe(404);
    expect(row(v.id).organisation).toBe("IKEA");
    const exported = await bruno.get("/api/export/all");
    expect(exported.text).not.toContain("IKEA");
  });

  it("only an admin switches the daily offers check", async () => {
    const { client: bruno } = await addPerson(app, client);
    const body = { offersCheck: false, ntfyServer: "https://127.0.0.1", ntfyTopic: "", remindDays: [7], notifyOffers: true, lang: "en" };
    expect((await bruno.put("/api/settings/vouchers", body)).status).toBe(403);
    expect((await bruno.put("/api/settings/vouchers", { ...body, offersCheck: true })).status).toBe(200);
    expect((await client.put("/api/settings/vouchers", body)).status).toBe(200);
    expect((await client.get("/api/settings/vouchers")).data.offersCheck).toBe(false);
  });
});

describe("notification settings", () => {
  it("refuses ntfy servers that point at metadata or files, bad topics and too many reminder days", async () => {
    const ok = { offersCheck: true, ntfyServer: "https://127.0.0.1", ntfyTopic: "my-vouchers_42", remindDays: [30, 7, 1], notifyOffers: true, lang: "en" };
    expect((await client.put("/api/settings/vouchers", ok)).status).toBe(200);
    expect((await client.put("/api/settings/vouchers", { ...ok, ntfyServer: "http://169.254.169.254" })).status).toBe(400);
    expect((await client.put("/api/settings/vouchers", { ...ok, ntfyServer: "file:///etc/passwd" })).status).toBe(400);
    expect((await client.put("/api/settings/vouchers", { ...ok, ntfyServer: "https://user:pw@ntfy.sh" })).status).toBe(400);
    expect((await client.put("/api/settings/vouchers", { ...ok, ntfyTopic: "../admin" })).status).toBe(400);
    expect((await client.put("/api/settings/vouchers", { ...ok, remindDays: [1, 2, 3, 4, 5, 6] })).status).toBe(400);
    expect((await client.put("/api/settings/vouchers", { ...ok, remindDays: [400] })).status).toBe(400);
    expect((await client.put("/api/settings/vouchers", { ...ok, extra: 1 })).status).toBe(400);
    const s = (await client.get("/api/settings/vouchers")).data;
    expect(s).toMatchObject({ ntfyTopic: "my-vouchers_42", remindDays: [30, 7, 1] });
  });
});

describe("export", () => {
  it("needs the password again and includes codes and PINs", async () => {
    await client.post("/api/vouchers", IKEA);
    const r = await client.get("/api/export/all");
    expect(r.status).toBe(200);
    expect(r.data.vouchers[0]).toMatchObject({ organisation: "IKEA", amount: 50, code: IKEA.code, pin: "1234" });
    app.db.prepare("UPDATE sessions SET reauth_at = ?").run(Date.now() - 6 * 60 * 1000);
    expect((await client.get("/api/export/all")).status).toBe(401);
  });
});

describe("expiry reminders", () => {
  it("sends the nearest reminder once, never with the code, and again after the date changes", async () => {
    expect((await ntfy()).status).toBe(200);
    const v = (await client.post("/api/vouchers", { ...IKEA, expiresOn: inDays(5) })).data.voucher;
    const deps = { settingsKey: app.settingsKey, notifyFetch: fakeNotify };
    expect(await sendReminders(app.db, deps)).toBe(1);
    expect(notes).toHaveLength(1);
    expect(notes[0]!.body).toContain("expires in 5 days");
    expect(notes[0]!.body).not.toContain("3456");
    expect(notes[0]!.headers.Click).toBe(IKEA.website);
    expect(await sendReminders(app.db, deps)).toBe(0);
    // tomorrow-ish: the 1-day threshold is still to come
    const later = new Date(); later.setDate(later.getDate() + 4);
    expect(await sendReminders(app.db, deps, later)).toBe(1);
    expect(notes[1]!.body).toContain("expires tomorrow");
    // a new expiry date arms the reminders again
    await client.put(`/api/vouchers/${v.id}`, { ...IKEA, code: undefined, pin: undefined, expiresOn: inDays(20) });
    expect(await sendReminders(app.db, deps)).toBe(1);
  });

  it("sends nothing for used vouchers, reminders off, expired dates or without a topic", async () => {
    const deps = { settingsKey: app.settingsKey, notifyFetch: fakeNotify };
    await client.post("/api/vouchers", { ...IKEA, expiresOn: inDays(3) });
    expect(await sendReminders(app.db, deps)).toBe(0); // no topic yet
    await ntfy();
    const used = (await client.post("/api/vouchers", { ...IKEA, expiresOn: inDays(3) })).data.voucher;
    await client.req("PATCH", `/api/vouchers/${used.id}`, { json: { status: "used" } });
    await client.post("/api/vouchers", { ...IKEA, expiresOn: inDays(3), remind: false });
    await client.post("/api/vouchers", { ...IKEA, expiresOn: inDays(-1) });
    expect(await sendReminders(app.db, deps)).toBe(1); // only the first one
  });

  it("writes reminders in Portuguese when the app is in Portuguese", async () => {
    await client.put("/api/settings/vouchers", { offersCheck: true, ntfyServer: "https://127.0.0.1", ntfyTopic: "vouchers-test-topic", remindDays: [30], notifyOffers: true, lang: "pt" });
    await client.post("/api/vouchers", { ...IKEA, expiresOn: inDays(10) });
    await sendReminders(app.db, { settingsKey: app.settingsKey, notifyFetch: fakeNotify });
    expect(notes[0]!.body).toContain("expira daqui a 10 dias");
  });

  it("counts days by calendar date", () => {
    const now = new Date(2027, 0, 31, 23, 30);
    expect(daysLeft("2027-02-01", now)).toBe(1);
    expect(daysLeft("2027-01-31", now)).toBe(0);
    expect(daysLeft("2027-01-30", now)).toBe(-1);
    expect(daysLeft(null, now)).toBeNull();
    expect(iso(new Date(Date.UTC(2027, 0, 1)))).toBe("2027-01-01");
  });
});

const FEED = (items: [string, string][]) => `<?xml version="1.0"?><rss version="2.0"><channel><title>Shop</title>${items.map(([t, l]) => `<item><title><![CDATA[${t}]]></title><link>${l}</link></item>`).join("")}</channel></rss>`;

describe("offers", () => {
  it("reads RSS and Atom feeds and a page's own links", () => {
    expect(parseOffers(FEED([["Sofa KIVIK nu € 399,-", "https://shop.example.com/kivik"]]), "https://shop.example.com/feed")).toEqual([{ title: "Sofa KIVIK nu € 399,-", url: "https://shop.example.com/kivik", price: 39900 }]);
    const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Concert tickets &amp; more</title><link rel="alternate" href="/e/1"/><summary>From €45.50</summary></entry></feed>`;
    expect(parseOffers(atom, "https://tm.example.com/feed")).toEqual([{ title: "Concert tickets & more", url: "https://tm.example.com/e/1", price: 4550 }]);
    const html = `<nav><a href="/x">Menu link here</a></nav><a href="/deal/1">Weekend in Paris for 2 nights</a><a href="https://facebook.com/shop">Follow us on Facebook</a>
      <a href="javascript:alert(1)">Click this now please</a><a href="/home">Home</a><a href="/deal/2"><span>Lamp</span> HEKTAR €&nbsp;29,99</a><script>var a='<a href="/s">Script link text</a>'</script>`;
    expect(parseOffers(html, "https://www.shop.example.com/offers")).toEqual([
      { title: "Weekend in Paris for 2 nights", url: "https://www.shop.example.com/deal/1", price: null },
      { title: "Lamp HEKTAR € 29,99", url: "https://www.shop.example.com/deal/2", price: 2999 },
    ]);
  });

  it("finds prices and keywords", () => {
    expect(priceOf("Now €1.299,00")).toBe(129900);
    expect(priceOf("49,99 €")).toBe(4999);
    expect(priceOf("EUR 10")).toBe(1000);
    expect(priceOf("No price")).toBeNull();
    expect(matches("Sofa KIVIK", "sofa, chair")).toBe(true);
    expect(matches("Lamp", "sofa, chair")).toBe(false);
    expect(matches("Lamp", " ")).toBe(true);
  });

  it("remembers the page on the first check, then reports and notifies only what's new and matches", async () => {
    await ntfy();
    const url = "https://shop.example.com/feed";
    offerPages.set(url, FEED([["Old sofa deal € 500", "https://shop.example.com/1"]]));
    const v = (await client.post("/api/vouchers", { ...IKEA, offersUrl: url, offersKeywords: "sofa, lamp" })).data.voucher;
    const first = await client.post(`/api/vouchers/${v.id}/offers/check`);
    expect(first.data).toMatchObject({ found: 0, error: "" });
    expect(first.data.voucher.offers).toMatchObject({ items: [], watching: 1 });
    offerPages.set(url, FEED([["Old sofa deal € 500", "https://shop.example.com/1"], ["Lamp HEKTAR € 29,99", "https://shop.example.com/2"], ["Kitchen sale", "https://shop.example.com/3"]]));
    const second = await client.post(`/api/vouchers/${v.id}/offers/check`);
    expect(second.data.found).toBe(1);
    expect(second.data.voucher.offers.items.map((i: { title: string }) => i.title).sort()).toEqual(["Kitchen sale", "Lamp HEKTAR € 29,99"]);
    expect(notes).toHaveLength(1);
    expect(notes[0]!.body).toContain("Lamp HEKTAR € 29,99 (€29.99, fits your voucher)");
    expect(notes[0]!.body).not.toContain("Kitchen");
    expect(notes[0]!.body).not.toContain("3456");
    expect((await client.post(`/api/vouchers/${v.id}/offers/check`)).data.found).toBe(0);
  });

  it("shows why a page can't be read, and a new address starts over", async () => {
    const v = (await client.post("/api/vouchers", { ...IKEA, offersUrl: "https://gone.example.com/" })).data.voucher;
    const r = await client.post(`/api/vouchers/${v.id}/offers/check`);
    expect(r.data.error).toBe("The page couldn't be reached.");
    expect(r.data.voucher.offersError).toBe("The page couldn't be reached.");
    const e = await client.put(`/api/vouchers/${v.id}`, { ...IKEA, code: undefined, pin: undefined, offersUrl: "https://new.example.com/" });
    expect(e.data.voucher).toMatchObject({ offersError: "", offersCheckedAt: null });
    expect((await client.post("/api/vouchers", { organisation: "X" })).status).toBe(201);
  });

  it("checks due pages once a day, only for active vouchers, and not when an admin switched it off", async () => {
    const url = "https://shop.example.com/feed";
    offerPages.set(url, FEED([["Thing one here", "https://shop.example.com/1"]]));
    await client.post("/api/vouchers", { ...IKEA, offersUrl: url });
    const used = (await client.post("/api/vouchers", { ...IKEA, offersUrl: url })).data.voucher;
    await client.req("PATCH", `/api/vouchers/${used.id}`, { json: { status: "used" } });
    await client.post("/api/vouchers", { ...IKEA, offersUrl: url, expiresOn: "2020-01-01" });
    const deps = { settingsKey: app.settingsKey, offerFetch: fakeOffers, notifyFetch: fakeNotify };
    expect(await checkDueOffers(app.db, deps)).toMatchObject({ checked: 1 });
    expect(await checkDueOffers(app.db, deps)).toMatchObject({ checked: 0 });
    expect(await checkDueOffers(app.db, deps, Date.now() + 21 * 3600e3)).toMatchObject({ checked: 1 });
    expect(offerCalls).toHaveLength(2);
    await client.put("/api/settings/vouchers", { offersCheck: false, ntfyServer: "https://127.0.0.1", ntfyTopic: "", remindDays: [7], notifyOffers: true, lang: "en" });
    expect(await checkDueOffers(app.db, deps, Date.now() + 48 * 3600e3)).toMatchObject({ checked: 0 });
  });

  it("checkOffers stores nothing for a voucher without an address", async () => {
    const v = (await client.post("/api/vouchers", IKEA)).data.voucher;
    expect(await checkOffers(app.db, { settingsKey: app.settingsKey, offerFetch: fakeOffers }, row(v.id))).toEqual({ found: [], error: "" });
    expect(offerCalls).toHaveLength(0);
  });
});

describe("the offers fetcher refuses private addresses (SSRF)", () => {
  it("before DNS", () => {
    for (const u of ["http://127.0.0.1/", "http://[::1]/", "http://10.0.0.1/", "http://172.17.0.1/", "http://192.168.0.10/", "http://169.254.169.254/", "http://100.64.0.1/", "http://0.0.0.0/", "ftp://example.com/", "http://intranet/", "http://nas.lan/"])
      expect(fetchableUrl(u), u).toBeNull();
    expect(fetchableUrl("https://www.example.com/offers")).not.toBeNull();
  });
  it("after DNS", () => {
    for (const ip of ["127.0.0.1", "10.21.21.9", "172.16.5.4", "192.168.1.2", "169.254.169.254", "100.100.1.1", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "224.0.0.1"]) expect(privateAddress(ip), ip).toBe(true);
    for (const ip of ["93.184.216.34", "2606:2800:220:1::1"]) expect(privateAddress(ip), ip).toBe(false);
  });
});

describe("organisations", () => {
  it("lists the person's own organisations first, with their website and offers page, then the known ones", async () => {
    await client.post("/api/vouchers", { ...IKEA, organisation: "Pathé", website: "https://www.pathe.nl/", offersUrl: "https://www.pathe.nl/acties" });
    await client.post("/api/vouchers", { ...IKEA, organisation: "klm", website: "", offersUrl: "" });
    const list = (await client.get("/api/organisations")).data.organisations;
    expect(list[0]).toMatchObject({ mine: true });
    expect(list.find((o: { name: string }) => o.name === "Pathé")).toMatchObject({ mine: true, website: "https://www.pathe.nl/", offersUrl: "https://www.pathe.nl/acties", logo: "www.pathe.nl" });
    // one entry per name, the known website and offers page filling in what the person left empty
    expect(list.filter((o: { name: string }) => o.name.toLowerCase() === "klm")).toHaveLength(1);
    expect(list.find((o: { name: string }) => o.name === "klm")).toMatchObject({ mine: true, website: "https://www.klm.nl", offersUrl: "https://www.klm.nl/information/deals" });
    expect(list.find((o: { name: string }) => o.name === "Bongo")).toMatchObject({ mine: false, logo: "www.bongo.nl" });
  });

  it("someone else's organisations aren't listed", async () => {
    await client.post("/api/vouchers", { ...IKEA, organisation: "Secret Spa", website: "https://www.secret-spa.nl" });
    const { client: other } = await addPerson(app, client, "otto");
    const list = (await other.get("/api/organisations")).data.organisations;
    expect(list.some((o: { name: string }) => o.name === "Secret Spa")).toBe(false);
    expect((await other.get("/api/logos/www.secret-spa.nl")).status).toBe(404);
  });

  it("finds a feed on the website, or else a link to its offers page", async () => {
    offerPages.set("https://www.shop.nl/", `<html><head><link rel="alternate" type="application/rss+xml" href="/feed.xml"></head></html>`);
    expect((await client.post("/api/organisations/discover", { website: "https://www.shop.nl/nl/cadeaukaart" })).data).toEqual({ offersUrl: "https://www.shop.nl/feed.xml", kind: "feed" });
    offerPages.set("https://www.winkel.nl/", `<a href="https://elsewhere.com/deals">Deals</a><a href="/over-ons">Over ons</a><a href="/aanbiedingen?x=1#top">Alle <b>aanbiedingen</b></a>`);
    expect((await client.post("/api/organisations/discover", { website: "https://www.winkel.nl" })).data).toEqual({ offersUrl: "https://www.winkel.nl/aanbiedingen?x=1", kind: "page" });
    offerPages.set("https://www.plain.nl/", `<a href="/contact">Contact</a>`);
    expect((await client.post("/api/organisations/discover", { website: "https://www.plain.nl" })).data).toEqual({ offersUrl: "", kind: null });
  });

  it("won't look on local addresses, and needs a website", async () => {
    expect((await client.post("/api/organisations/discover", { website: "http://192.168.1.10/" })).status).toBe(400);
    expect((await client.post("/api/organisations/discover", { website: "http://localhost:8080/" })).status).toBe(400);
    expect((await client.post("/api/organisations/discover", { website: "" })).status).toBe(400);
    expect((await client.post("/api/organisations/discover", { website: "https://www.shop.nl", extra: 1 })).status).toBe(400);
    expect(offerCalls).toHaveLength(0);
  });

  it("needs a session", async () => {
    const anon = new (client.constructor as typeof import("./helpers.js").Client)(app.base);
    expect((await anon.get("/api/organisations")).status).toBe(401);
    expect((await anon.get("/api/logos/www.bongo.nl")).status).toBe(401);
    expect((await anon.post("/api/organisations/discover", { website: "https://www.shop.nl" })).status).toBe(401);
  });
});

describe("logos", () => {
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 1)]);
  const SVG = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script>${" ".repeat(100)}</svg>`);

  it("downloads the website's icon once, keeps it, and serves it sandboxed", async () => {
    const { makeLogos } = await import("../server/src/vouchers/organisations.js");
    const asked: string[] = [];
    const images = new Map([["https://www.bongo.nl/icons/apple.png", PNG]]);
    offerPages.set("https://www.bongo.nl/", `<link rel="icon" href="/icons/logo.svg"><link rel="apple-touch-icon" href="/icons/apple.png">`);
    const logos = makeLogos(app.dataDir, fakeOffers, async (u) => { asked.push(u); const b = images.get(u); return b ? { url: u, bytes: b } : null; });
    await app.close();
    app = await startApp({ logos });
    ({ client } = await setUp(app));
    const r = await client.get("/api/logos/www.bongo.nl");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/png");
    expect(r.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(asked).toEqual(["https://www.bongo.nl/icons/apple.png"]); // the SVG is never fetched
    expect((await client.get("/api/logos/www.bongo.nl")).status).toBe(200);
    expect(asked).toHaveLength(1);
  });

  it("refuses SVG and HTML pretending to be an icon, and only fetches hosts it knows for this person", async () => {
    const { makeLogos } = await import("../server/src/vouchers/organisations.js");
    const asked: string[] = [];
    const logos = makeLogos(app.dataDir, fakeOffers, async (u) => { asked.push(u); return { url: u, bytes: u.endsWith(".ico") ? Buffer.from("<html>" + " ".repeat(200)) : SVG }; });
    await app.close();
    app = await startApp({ logos });
    ({ client } = await setUp(app));
    expect((await client.get("/api/logos/www.ticketmaster.nl")).status).toBe(404);
    expect(asked.length).toBeGreaterThan(0);
    asked.length = 0;
    expect((await client.get("/api/logos/www.ticketmaster.nl")).status).toBe(404); // remembered for a week
    expect(asked).toHaveLength(0);
    expect((await client.get("/api/logos/evil.example.com")).status).toBe(404); // not one of this person's websites
    expect((await client.get("/api/logos/..%2F..%2Fetc")).status).toBe(404);
    expect(asked).toHaveLength(0);
  });
});

describe("photos and PDFs of a voucher", () => {
  const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(500, 7)]);
  const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(300, 32)]);
  const upload = (c: Client, id: string, body: Buffer | string, name = "card.jpg") => c.req("POST", `/api/vouchers/${id}/files?name=${encodeURIComponent(name)}`, { body, headers: { "content-type": "application/octet-stream" } });

  it("keeps them encrypted, lists them on the voucher, shows photos inline and PDFs as a download, and removes them", async () => {
    const v = (await client.post("/api/vouchers", IKEA)).data.voucher;
    const up = await upload(client, v.id, JPEG, "../../IKEA card <1>.jpg");
    expect(up.status).toBe(201);
    expect(up.data.file).toMatchObject({ type: "image/jpeg", name: "IKEA card 1.jpg", size: JPEG.length });
    const fileId = up.data.file.id;
    const disk = fs.readFileSync(path.join(app.dataDir, "files", `${fileId}.bin`));
    expect(disk.includes(JPEG.subarray(4, 100))).toBe(false); // encrypted at rest
    const shown = await client.get(`/api/vouchers/${v.id}/files/${fileId}`);
    expect(shown.status).toBe(200);
    expect(shown.headers.get("content-type")).toBe("image/jpeg");
    expect(shown.headers.get("content-disposition")).toMatch(/^inline/);
    expect(shown.headers.get("content-security-policy")).toContain("sandbox");
    expect(shown.headers.get("x-content-type-options")).toBe("nosniff");
    const pdf = await upload(client, v.id, PDF, "voucher.pdf");
    expect(pdf.data.file.type).toBe("application/pdf");
    expect((await client.get(`/api/vouchers/${v.id}/files/${pdf.data.file.id}`)).headers.get("content-disposition")).toMatch(/^attachment/);
    expect((await client.get(`/api/vouchers/${v.id}`)).data.voucher.files.map((f: { id: string }) => f.id)).toEqual([fileId, pdf.data.file.id]);
    expect((await client.del(`/api/vouchers/${v.id}/files/${fileId}`)).status).toBe(200);
    expect(fs.existsSync(path.join(app.dataDir, "files", `${fileId}.bin`))).toBe(false);
    expect((await client.get(`/api/vouchers/${v.id}/files/${fileId}`)).status).toBe(404);
    // deleting the voucher removes its files
    expect((await client.del(`/api/vouchers/${v.id}`)).status).toBe(200);
    expect(fs.readdirSync(path.join(app.dataDir, "files"))).toEqual([]);
  });

  it("refuses SVG, HTML, empty and oversized uploads, and more than 10 per voucher", async () => {
    const v = (await client.post("/api/vouchers", IKEA)).data.voucher;
    expect((await upload(client, v.id, `<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`, "x.svg")).status).toBe(415);
    expect((await upload(client, v.id, "<html><script>alert(1)</script></html>", "x.jpg")).status).toBe(415);
    expect((await upload(client, v.id, Buffer.alloc(0))).status).toBe(400);
    expect((await upload(client, v.id, Buffer.concat([JPEG, Buffer.alloc(10 * 1024 * 1024)]))).status).toBe(413);
    for (let i = 0; i < 10; i++) expect((await upload(client, v.id, JPEG)).status).toBe(201);
    expect((await upload(client, v.id, JPEG)).status).toBe(409);
  });

  it("someone else's voucher files are 404, without a session 401, and a cross-site upload is refused", async () => {
    const v = (await client.post("/api/vouchers", IKEA)).data.voucher;
    const fileId = (await upload(client, v.id, JPEG)).data.file.id;
    const { client: other } = await addPerson(app, client, "otto");
    expect((await other.get(`/api/vouchers/${v.id}/files/${fileId}`)).status).toBe(404);
    expect((await upload(other, v.id, JPEG)).status).toBe(404);
    expect((await other.del(`/api/vouchers/${v.id}/files/${fileId}`)).status).toBe(404);
    const anon = new Client(app.base);
    expect((await anon.get(`/api/vouchers/${v.id}/files/${fileId}`)).status).toBe(401);
    const evil = new Client(app.base, "https://evil.example");
    evil.cookie = client.cookie;
    expect((await upload(evil, v.id, JPEG)).status).toBe(403);
    expect((await client.get(`/api/vouchers/${v.id}/files/not-an-id`)).status).toBe(404);
  });

  it("only the upload route takes more than 64 KB", async () => {
    const big = { ...IKEA, note: "x".repeat(70_000) };
    expect((await client.post("/api/vouchers", big)).status).toBe(413);
  });

  it("sweeps files left without a voucher, and delete-all removes them", async () => {
    const { makeFileStore } = await import("../server/src/vouchers/files.js");
    const store = makeFileStore(app.dataDir, app.settingsKey);
    const v = (await client.post("/api/vouchers", IKEA)).data.voucher;
    const keep = (await upload(client, v.id, JPEG)).data.file.id;
    store.write(v.id, "00000000-0000-4000-8000-000000000000", JPEG); // a crash before its row was written
    expect(store.sweep(app.db)).toBe(1);
    expect(fs.readdirSync(path.join(app.dataDir, "files"))).toEqual([`${keep}.bin`]);
    expect(store.read(v.id, keep).equals(JPEG)).toBe(true);
    expect(() => store.read("another-voucher", keep)).toThrow(); // bound to its voucher
  });
});

describe("the scanned code's barcode type", () => {
  it("is kept with the code, dropped with it, and only known types are accepted", async () => {
    const v = (await client.post("/api/vouchers", { ...IKEA, codeFormat: "QRCode" })).data.voucher;
    expect(v.codeFormat).toBe("QRCode");
    expect((await client.post("/api/vouchers", { ...IKEA, codeFormat: "<svg>" })).status).toBe(400);
    const kept = await client.put(`/api/vouchers/${v.id}`, { ...IKEA, code: undefined, codeFormat: undefined });
    expect(kept.data.voucher.codeFormat).toBe("QRCode");
    const typed = await client.put(`/api/vouchers/${v.id}`, { ...IKEA, code: "NEW-CODE-1234", codeFormat: "" });
    expect(typed.data.voucher.codeFormat).toBe("");
    const none = await client.post("/api/vouchers", { ...IKEA, code: "", codeFormat: "EAN13" });
    expect(none.data.voucher.codeFormat).toBe("");
  });
});
