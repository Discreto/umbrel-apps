import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, type DB } from "../server/src/db.js";
import { capReached, countGemini, pacificDate, readUsage, saveCaps } from "../server/src/ai/usage.js";
import { foundingOnly, genericSeries, readObservation, readSynthesis, tidyDomains, titleFor } from "../server/src/ai/research/pipeline.js";
import { decodeBody, titleOf } from "../server/src/ai/research/page.js";
import { reportLinePt } from "../web/src/lib/report-pt.js";
import { aiCalls, Client, fakeGemini, GEMINI_TEST_KEY, setUp, startApp, type TestApp } from "./helpers.js";
import { geminiRetry } from "../server/src/ai/gemini.js";
import { resetGroundPause } from "../server/src/ai/chat.js";

describe("Gemini requests counted here (1.20.6)", () => {
  let dir: string, db: DB;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "mc-usage-")); db = openDatabase(dir); });
  afterEach(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

  it("counts per Pacific day and month, and starts again at midnight Pacific Time and on the 1st", () => {
    // 07:30 UTC on 1 Dec is still 30 Nov in California
    expect(pacificDate(new Date("2026-12-01T07:30:00Z"))).toBe("2026-11-30");
    const t1 = new Date("2026-12-19T10:00:00Z");
    countGemini(db, true, t1); countGemini(db, false, t1); countGemini(db, true, t1);
    let u = readUsage(db, t1);
    expect(u).toMatchObject({ all: { day: 3, month: 3 }, grounded: { day: 2, month: 2 }, caps: { groundedDay: 1500, groundedMonth: 5000 }, left: { day: 1498, month: 4998 } });
    expect(u.resets.day).toBe("2026-12-20T08:00:00.000Z");                // midnight in California (PST, UTC−8)
    expect(u.resets.month).toBe("2027-01-01T08:00:00.000Z");
    // the next Pacific day: the day count starts again, the month's goes on
    u = readUsage(db, new Date("2026-12-20T08:00:01Z"));
    expect(u).toMatchObject({ grounded: { day: 0, month: 2 }, all: { day: 0, month: 3 } });
    // the next month: both start again
    expect(readUsage(db, new Date("2027-01-01T09:00:00Z"))).toMatchObject({ grounded: { day: 0, month: 0 } });
    // summer time: midnight is 07:00 UTC
    expect(readUsage(db, new Date("2026-07-10T12:00:00Z")).resets.day).toBe("2026-07-11T07:00:00.000Z");
  });

  it("stops Google Search once a cap the owner set is reached", () => {
    const now = new Date("2026-12-19T10:00:00Z");
    saveCaps(db, { groundedDay: 2, groundedMonth: 100 });
    expect(capReached(db, now)).toBe("");
    countGemini(db, true, now); countGemini(db, true, now);
    expect(capReached(db, now)).toMatch(/daily limit you set \(2\) is reached/);
    saveCaps(db, { groundedDay: 100, groundedMonth: 2 });
    expect(capReached(db, now)).toMatch(/monthly limit you set \(2\) is reached/);
  });
});

describe("Gemini usage through the app (1.20.6)", () => {
  let app: TestApp, client: Client;
  beforeEach(async () => { geminiRetry.baseMs = 0; fakeGemini.grounded = false; resetGroundPause(); app = await startApp(); ({ client } = await setUp(app)); });
  afterEach(async () => { geminiRetry.baseMs = 2000; await app.close(); });

  it("shows the counts in Settings → AI, takes caps from an admin only, and skips Google at the cap", async () => {
    expect((await client.put("/api/settings/apis/gemini", { key: GEMINI_TEST_KEY })).status).toBe(200);
    expect((await client.put("/api/settings/ai", { provider: "gemini", ollamaUrl: "http://127.0.0.1:11434", ollamaModel: "qwen2.5vl:3b", claudeModel: "claude-haiku-5-5", geminiModel: "gemini-3.5-flash-lite" })).status).toBe(200);
    const c = (await client.post("/api/collections", { name: "Pins" })).data.id;
    const item = (await client.post(`/api/collections/${c}/items`, { name: "Pin" })).data.item;
    const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4c40000000049454e44ae426082", "hex");
    const ph = (await client.req("POST", `/api/items/${item.id}/photos`, { body: png, headers: { "content-type": "image/png" } })).data.id;
    const describe = async () => { const s = await client.post(`/api/photos/${ph}/describe`, {}); let r: any; for (let i = 0; i < 200; i++) { r = (await client.get(`/api/describe-jobs/${s.data.job}`)).data; if (r.status !== "running") break; await new Promise((ok) => setTimeout(ok, 20)); } return r; };
    const r = await describe();
    expect(r.status).toBe("done");
    // Gemini answered without searching, so it was asked once more (1.21.0): two Google searches counted
    expect(r.suggestion.research.geminiLeft).toMatchObject({ day: 1498, month: 4998, capDay: 1500, capMonth: 5000 });
    const usage = (await client.get("/api/settings/ai")).data.geminiUsage;
    expect(usage).toMatchObject({ grounded: { day: 2, month: 2 }, all: { day: 3, month: 3 } });   // look + Google Search twice
    expect((await client.put("/api/settings/ai/gemini-caps", { groundedDay: -1, groundedMonth: 5 })).status).toBe(400);
    expect((await client.put("/api/settings/ai/gemini-caps", { groundedDay: "1", groundedMonth: 5 })).status).toBe(400);
    expect((await client.put("/api/settings/ai/gemini-caps", { groundedDay: 1, groundedMonth: 5000 })).data.geminiUsage.left.day).toBe(0);
    aiCalls.length = 0;
    const capped = await describe();
    expect(capped.status).toBe("done");
    expect(aiCalls.some((x) => (x.body as any)?.tools)).toBe(false);                          // Google not asked at the cap
    expect(capped.suggestion.report).toContain("Google Search through Gemini wasn't asked: the daily limit you set (1) is reached; it resets at midnight Pacific Time");
    expect(capped.suggestion.report.split("\n").map((l: string) => reportLinePt(l)).join("\n")).toContain("o limite diário que definiu (1) foi atingido");
  });
});

describe("photo, year, series and sources (1.20.6)", () => {
  it("never takes a campaign's founding year as the edition's", () => {
    expect(foundingOnly("A campanha Pirilampo Mágico existe desde 1987 e apoia a Fenacerci.", "1987")).toBe(true);
    expect(foundingOnly("A primeira edição foi em 1987.", "1987")).toBe(true);
    expect(foundingOnly("Pirilampo Mágico, founded in 1987. The 2008 pin is green.", "2008")).toBe(false);
    expect(foundingOnly("The 1987 pin is yellow. The campaign began in 1987.", "1987")).toBe(false);
    const o = readObservation({ category: "epoxy dome pin", language: "Portuguese", country: "Portugal", text: [], logos: [], features: ["green mascot"] });
    const results = [{ id: "R1", url: "https://www.fenacerci.pt/pirilampo", title: "Pirilampo Mágico", text: "O Pirilampo Mágico existe desde 1987. Pins de campanha." }];
    const r = readSynthesis({ relevant: ["R1"], ignored: [], identity: "", facts: [], prices: [], fields: { year: { value: "1987", sources: ["R1"] } } }, results, o, null);
    expect(r.details.year).toBeUndefined();
    expect(r.log.find((l) => l.field === "year")).toMatchObject({ kept: false, why: "the year the campaign or series began, not this edition's" });
  });

  it("refuses a generic description as a series", () => {
    const o = readObservation({ category: "sublimated lanyard", language: "Portuguese", country: "Portugal", text: [{ text: "GISBAND", clear: true }] });
    expect(genericSeries("Brinde / merchandising promocional", o)).toBe(true);
    expect(genericSeries("Fitas promocionais", o)).toBe(true);
    expect(genericSeries("WK 2010 shirts", o)).toBe(false);
    expect(genericSeries("Pirilampo Mágico 2008", o)).toBe(false);
  });

  it("names a source by its page title, not only its website", () => {
    expect(titleFor("barmeister24.com", "https://barmeister24.com/products/1x-havana-rum-lanyard-black")).toBe("1x havana rum lanyard black");
    expect(titleFor("ebay.co.uk", "https://www.ebay.co.uk/itm/128110259987")).toBe("ebay.co.uk");   // nothing better
    expect(titleFor("Rio lanyard for sale", "https://shop.example.com/x")).toBe("Rio lanyard for sale");
    expect(titleOf('<html><head><meta property="og:title" content="Havana Rum Lanyard Black &amp; more"><title>x</title></head></html>')).toBe("Havana Rum Lanyard Black & more");
    expect(titleOf("<title>\n  Pins | LastDodo </title>")).toBe("Pins | LastDodo");
    expect(reportLinePt("- S1: [Havana Rum Lanyard Black](https://barmeister24.com/p) – barmeister24.com (Other website)")).toBe("- S1: [Havana Rum Lanyard Black](https://barmeister24.com/p) – barmeister24.com (Outro site)");
  });

  it("drops stray punctuation after a website, keeping links and sentences whole", () => {
    expect(tidyDomains("Seen on fandom.com) and erdinger.de")).toBe("Seen on fandom.com and erdinger.de");
    expect(tidyDomains("- [Erdinger](https://erdinger.fandom.com) – fandom.com")).toBe("- [Erdinger](https://erdinger.fandom.com) – fandom.com");
    expect(tidyDomains("Listed on ebay.com, olx.pt.")).toBe("Listed on ebay.com, olx.pt.");
    expect(tidyDomains("(from fandom.com)")).toBe("(from fandom.com)");
  });

  it("reads a Latin-1 page with its accents", () => {
    const latin = Buffer.from("<p>Identificação e Soluções - Póvoa de Varzim</p>", "latin1");
    expect(decodeBody(latin, "text/html; charset=ISO-8859-1")).toContain("Identificação e Soluções - Póvoa");
    expect(decodeBody(latin, "text/html")).toContain("Identificação e Soluções");               // no charset, not UTF-8
    expect(decodeBody(Buffer.from('<meta charset="windows-1252"><p>P\xf3voa</p>', "latin1"), "text/html")).toContain("Póvoa");
    expect(decodeBody(Buffer.from("<p>Póvoa</p>", "utf8"), "text/html; charset=utf-8")).toContain("Póvoa");
    const cut = Buffer.from("Póvoa ç", "utf8"); expect(decodeBody(cut.subarray(0, cut.length - 1), "text/html")).toBe("Póvoa ");   // cut inside a character
  });

  it("asks the photo step for printed letters only and no look-alike franchises", async () => {
    const src = fs.readFileSync(path.join(__dirname, "../server/src/ai/research/pipeline.ts"), "utf8");
    expect(src).toContain('a pin showing a mascot with no lettering has "text": []');
    expect(src).toMatch(/never a brand, franchise or character \(e\.g\. Sonic, Pokémon, Disney\)/);
  });
});
