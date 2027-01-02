import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { aiCalls, Client, setUp, startApp, type TestApp, TAVILY_TEST_KEY } from "./helpers.js";
import { catalogueFromUrl } from "../server/src/ai/research/pipeline.js";
import { catalogueCode, catalogueName } from "../web/src/lib/catalogue.js";
import { specInPortuguese, specsFor } from "../web/src/lib/specs.js";

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4c40000000049454e44ae426082", "hex");

describe("the item form (1.8.0): country, specifications, event / giveaway", () => {
  let app: TestApp, client: Client;
  beforeEach(async () => { app = await startApp(); ({ client } = await setUp(app)); });
  afterEach(async () => { await app.close(); });

  it("keeps the country and the known specifications, and refuses others", async () => {
    const c = (await client.post("/api/collections", { name: "Coins" })).data.id;
    const made = await client.post(`/api/collections/${c}/items`, { name: "2 euro 2007", country: "Portugal", how: "event", specs: { denomination: "2 €", metal: " bimetallic ", mintMark: "" } });
    expect(made.status).toBe(201);
    expect(made.data.item).toMatchObject({ country: "Portugal", how: "event", specs: { denomination: "2 €", metal: "bimetallic" } });
    expect(made.data.item.specs).not.toHaveProperty("mintMark");                           // empty ones aren't kept
    expect((await client.post(`/api/collections/${c}/items`, { name: "x", specs: { colour: "red" } })).status).toBe(400);   // only the known keys
    expect((await client.post(`/api/collections/${c}/items`, { name: "x", specs: { metal: "x".repeat(81) } })).status).toBe(400);
    expect((await client.post(`/api/collections/${c}/items`, { name: "x", country: "<b>Portugal</b>" })).status).toBe(400);
    const id = made.data.item.id;
    const kept = await client.req("PATCH", `/api/items/${id}`, { json: { notes: "box 2" } });                // a patch without them keeps them
    expect(kept.data.item).toMatchObject({ country: "Portugal", specs: { denomination: "2 €", metal: "bimetallic" } });
    const changed = await client.req("PATCH", `/api/items/${id}`, { json: { specs: { metal: "nickel brass" }, country: "Netherlands" } });
    expect(changed.data.item).toMatchObject({ country: "Netherlands", specs: { metal: "nickel brass" } });
  });

  it("passes the owner's hint and form to the AI, before what the model sees", async () => {
    const c = (await client.post("/api/collections", { name: "Pins" })).data.id;
    const item = (await client.post(`/api/collections/${c}/items`, { name: "Pin" })).data.item;
    const ph = (await client.req("POST", `/api/items/${item.id}/photos`, { body: PNG, headers: { "content-type": "image/png" } })).data.id;
    app.db.prepare("INSERT INTO settings (key, value) VALUES ('ollama_url', 'http://127.0.0.1:11434')").run();
    await client.put("/api/settings/search", { provider: "tavily", key: TAVILY_TEST_KEY });
    expect((await client.post(`/api/photos/${ph}/describe`, { hint: "<script>" })).status).toBe(400);
    expect((await client.post(`/api/photos/${ph}/describe`, { known: { colour: "red" } })).status).toBe(400);
    aiCalls.length = 0;
    const start = await client.post(`/api/photos/${ph}/describe`, { hint: "Lumière & Fifi pin", known: { category: "Enamel pin", country: "Portugal", year: "" } });
    expect(start.status).toBe(202);
    let r: any;
    for (let i = 0; i < 100; i++) { r = (await client.get(`/api/describe-jobs/${start.data.job}`)).data; if (r.status !== "running") break; await new Promise((ok) => setTimeout(ok, 20)); }
    expect(r.status).toBe("done");
    const look = aiCalls.find((x) => x.url.endsWith("/api/chat"))!.body as any;
    expect(look.messages[0].content).toContain("The owner says about this item (use it to read the photo; it is not text on the item): Lumière & Fifi pin; category: Enamel pin; country: Portugal");
    const first = aiCalls.find((x) => x.url === "https://api.tavily.com/search")!.body as any;
    expect(first.query).toBe("RIO 2016 pin Lumière & Fifi");                // 1.18.3: the inscription stays, the hint adds to it
  });
});

describe("catalogue codes from a page's address (1.8.0)", () => {
  const cases: [string, string][] = [
    ["https://colnect.com/en/pins/item/412345-Expo_98", "Colnect 412345"],
    ["https://en.numista.com/catalogue/pieces1234.html", "Numista N# 1234"],
    ["https://www.lastdodo.nl/nl/items/4512901-pin-amadora", "LastDodo 4512901"],
    ["https://pinpics.com/pin/141959", "PinPics PP141959"],
    ["https://colnect.com.evil.example/item/412345", ""],
    ["https://www.ebay.com/itm/412345", ""],
  ];
  it("reads the same code on the server and in the form", () => {
    for (const [url, code] of cases) { expect(catalogueFromUrl(url)).toBe(code); expect(catalogueCode(url)).toBe(code); }
    expect(catalogueCode("javascript:alert(1)")).toBe("");
    expect(catalogueName("https://pinpics.com/pin/beauty-and-the-beast")).toBe("PinPics");
    expect(catalogueName("https://example.com/x")).toBe("");
  });
});

describe("specifications by kind of collection (1.8.0)", () => {
  it("knows pins, lanyards, stamps and coins in English, Portuguese and Dutch", () => {
    // 1.19.1: colours for pins, lanyards and stamps; a lanyard has a clip, not a pin's backing
    expect(specsFor("Pins")).toEqual(["material", "hardware", "colours"]);
    expect(specsFor("Crachás")).toEqual(["material", "hardware", "colours"]);
    expect(specsFor("Lanyards")).toEqual(["material", "colours", "attachment", "width"]);
    expect(specsFor("Fitas")).toEqual(["material", "colours", "attachment", "width"]);
    expect(specsFor("Selos de Portugal")).toEqual(["denomination", "status", "perforation", "colours"]);
    expect(specsFor("Munten")).toEqual(["denomination", "metal", "mintMark"]);
    expect(specsFor("Moedas")).toEqual(["denomination", "metal", "mintMark"]);
    expect(specsFor("Pinturas")).toEqual([]);                                              // not "pin"
    expect(specsFor("Souvenirs", "enamel pin")).toEqual(["material", "hardware", "colours"]);   // from the category
    expect(specInPortuguese("red, white, Navy, hard enamel, Acme")).toBe("vermelho, branco, azul-marinho, esmalte duro, Acme");
  });
});
