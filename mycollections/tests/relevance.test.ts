import { describe, expect, it } from "vitest";
import { quantityOf, readDetails, readObservation, relevance, reportOf, rateVisual, seriesPage, type Source } from "../server/src/ai/research/pipeline.js";
import { britishWords, queriesFor, queryKind } from "../server/src/ai/research/pipeline.js";
import { decodeEntities } from "../server/src/ai/research/entities.js";
import { htmlToText } from "../server/src/ai/research/page.js";
import { cleanDescription } from "../server/src/ai.js";

// 1.15.0: a Portuguese charity pin must not take a Disney pin's facts from PinPics
const o = readObservation({ category: "epoxy dome pin", name: "Pirilampo Mágico 2008 pin", summary: "A green mascot with a football.", language: "Portuguese", country: "Portugal",
  text: [{ text: "Pirilampo Mágico 2008", clear: true }], logos: [], subjects: [], colours: ["green"], materials: [], features: ["football"], dates: ["2008"], marks: [], numbers: [], condition: "good", queries: [], local_query: "" });
const src = (id: string, url: string, tier: number, text: string, title = id): Source => ({ id, url, title, tier, kind: "", excerpt: text, full: text });

describe("which pages are read (1.15.0)", () => {
  const blueFairy = src("S1", "https://pinpics.com/pin/51986", 8, "Blue Fairy Cast Award pin 2008. Pinocchio. Limited edition of 500.", "Blue Fairy - Cast Award");
  const wiki = src("S2", "https://en.wikipedia.org/wiki/Pirilampo_M%C3%A1gico", 7, "Pirilampo Mágico is a Portuguese solidarity campaign run by FENACERCI since 1987.", "Pirilampo Mágico");
  const listing = src("S3", "https://www.olx.pt/d/anuncio/pirilampo-magico-pins", 9, "Pins Pirilampo Mágico 2008, epoxy dome pin, 3 €.", "Pirilampo Mágico pins");
  const unrelated = src("S4", "https://en.wikipedia.org/wiki/Fireflies", 7, "Fireflies are winged beetles that produce light.", "Firefly");

  it("never reads a catalogue, shop or listing page about another item", () => {
    expect(relevance(blueFairy, o)).toEqual({ keep: false, why: "a catalogue, shop or listing page about another item" });
  });
  it("reads pages about the item, and background pages only when they name what is on it", () => {
    expect(relevance(listing, o).keep).toBe(true);
    expect(relevance(wiki, o)).toEqual({ keep: true, why: "background: names what the item shows" });
    expect(relevance(unrelated, o)).toEqual({ keep: false, why: "names nothing that is on the item" });
  });
  it("never takes background from a page that names only another country", () => {
    const br = src("S5", "https://example.br/pirilampo", 7, "Pirilampo Mágico, campanha do Brasil.");
    expect(relevance(br, o).keep).toBe(false);
  });
  it("logs why each candidate detail was kept or rejected, and never fills one from a page about another item", () => {
    const item = (x: Record<string, unknown>) => ({ same_item: true, item: { year: "", maker: "", series: "", catalogue: "", price: "", sold: false, rarity: "", ...x } });
    const r = readDetails([{ src: blueFairy, j: item({ year: "2008", series: "Cast Award" }) }, { src: listing, j: item({ year: "2009" }) }], o, null);
    expect(r.details.series).toBeUndefined();
    expect(r.log).toContainEqual({ field: "year", value: "2008", source: "S1", kept: false, why: "the page isn't about this item" });
    expect(r.log).toContainEqual({ field: "year", value: "2009", source: "S3", kept: false, why: "the page doesn't hold that year" });
  });
});

describe("British spelling (1.15.0)", () => {
  it("writes organisation, recognised and aluminium", () => {
    expect(britishWords("The organization recognized the aluminum pin's color.")).toBe("The organisation recognised the aluminium pin's colour.");
  });
});

describe("searches for local and campaign items (1.16.0)", () => {
  it("searches a Portuguese item in Portuguese, without quotes, on the whole web, and for prices without the year (1.17.0)", () => {
    const split = readObservation({ category: "button / tin pin", language: "Portuguese", country: "Portugal", text: [{ text: "Pirilampo", clear: true }, { text: "Mágico", clear: true }, { text: "2008", clear: true }], local_query: "pin pirilampo" });
    expect(queriesFor(split).map((x) => [x.q, x.domains?.[0] ?? ""])).toEqual([
      ["Pirilampo Mágico 2008 pin", ""], ["Pirilampo Mágico pin colecionismo", ""], ["Pirilampo Mágico 2008 pin", "pinpics.com"], ["Pirilampo Mágico pin preço", "olx.pt"],
    ]);
  });
  it("names the object plainly", () => {
    expect(queryKind("button / tin pin")).toBe("pin");
    expect(queryKind("epoxy dome pin")).toBe("pin");
    expect(queryKind("commemorative stamp")).toBe("stamp");
    expect(queryKind("woven jacquard lanyard")).toBe("lanyard");
    expect(queryKind("snow globe")).toBe("snow globe");
  });
});

describe("HTML entities (1.16.0)", () => {
  it("decodes named, numeric and double-encoded entities, upper and lower case", () => {
    expect(decodeEntities("Pirilampo M&aacute;gico &amp; M&amp;aacute;gico &#233;&#x00E7; &Aacute;gua &ccedil;&atilde;o")).toBe("Pirilampo Mágico & Mágico éç Água ção");
    expect(decodeEntities("&unknown; &#0;")).toBe("&unknown;  ");
  });
  it("never turns an encoded tag into markup in descriptions or page text", () => {
    expect(cleanDescription("A &lt;script&gt;alert(1)&lt;/script&gt; pin, M&aacute;gico")).toBe("A alert(1) pin, Mágico");
    expect(htmlToText("<p>M&aacute;gico &amp;lt;b&amp;gt;</p>")).toBe("Mágico <b>");
  });
});

describe("British words for what the photo shows (1.16.0)", () => {
  it("says football, never soccer ball, and keeps the inscriptions as written", () => {
    expect(britishWords("A green mascot kicking a soccer ball; gray soccer cleats.")).toBe("A green mascot kicking a football; grey football cleats.");
    const r = readObservation({ category: "pin", summary: "A mascot with a soccer ball.", features: ["soccer ball", "gray border"], text: [{ text: "SOCCER CLUB color", clear: true }] });
    expect(r.summary).toBe("A mascot with a football.");
    expect(r.features).toEqual(["football", "grey border"]);
    expect(r.text[0]!.text).toBe("SOCCER CLUB color");
  });
});

describe("issuer, rarity and value from the series or campaign (1.17.0)", () => {
  const pin = readObservation({ category: "epoxy dome pin", language: "Portuguese", country: "Portugal", summary: "A green firefly mascot with a football.",
    text: [{ text: "Pirilampo Mágico 2008", clear: true }], colours: ["green", "yellow"] });
  const wiki = src("S1", "https://pt.wikipedia.org/wiki/Pirilampo_M%C3%A1gico", 7, "O Pirilampo Mágico é uma campanha de solidariedade organizada pela FENACERCI desde 1987. Todos os anos são vendidos milhões de pirilampos em Portugal.", "Pirilampo Mágico – Wikipédia");
  const olx1 = src("S2", "https://www.olx.pt/d/anuncio/pin-pirilampo-magico-2011", 9, "Pin Pirilampo Mágico 2011, como novo. 2 €. Lisboa.", "Pin Pirilampo Mágico 2011");
  const olx2 = src("S3", "https://www.olx.pt/d/anuncio/pins-pirilampo-magico-varios", 9, "Pins do Pirilampo Mágico de 2009 e 2010, 1 € cada.", "Pins Pirilampo Mágico 2009 e 2010");
  const disney = src("S4", "https://pinpics.com/pin/51986", 8, "Blue Fairy Cast Award pin. Pinocchio. 2008. $15.", "Blue Fairy - Cast Award");
  const j = (context: Record<string, unknown>, item: Record<string, unknown> = {}) => ({ same_item: false, claims: [], item: { year: "", maker: "", series: "", catalogue: "", price: "", sold: false, rarity: "", ...item }, context: { issuer: "", quantity: "", price: "", ...context } });

  it("reads listings of the same campaign (another year) and never the Disney pin", () => {
    expect(seriesPage(olx1, pin)).toBe(true);
    expect(relevance(olx1, pin)).toEqual({ keep: true, why: "same series or campaign (another year or design)" });
    expect(seriesPage(disney, pin)).toBe(false);
    expect(relevance(disney, pin).keep).toBe(false);
  });

  it("fills Maker or issuer, Rarity and Estimated value from the pages, each marked and cited", () => {
    const r = readDetails([
      { src: wiki, j: j({ issuer: "FENACERCI", quantity: "milhões de pirilampos" }) },
      { src: olx1, j: j({ price: "2 €" }, { year: "2011" }) },
      { src: olx2, j: j({ price: "1 €" }) },
    ], pin, null);
    expect(r.details.maker).toEqual({ value: "FENACERCI", sources: ["S1"], basis: "campaign" });
    expect(r.details.rarity).toEqual({ value: "common", sources: ["S1"], basis: "quantity" });
    expect(r.details.value).toMatchObject({ lowCents: 100, highCents: 200, series: true, sources: ["S2", "S3"] });
    expect(r.details.year).toBeUndefined();                                                   // another year's listing never dates this pin
    expect(r.log).toContainEqual(expect.objectContaining({ field: "year", value: "2011", kept: false }));
    const report = reportOf(pin, { searched: true, queries: [], sources: [wiki, olx1, olx2], claims: [], disagreements: [], visual: rateVisual(pin), historical: rateVisual(pin), provenance: rateVisual(pin), details: r.details, prices: r.prices, similar: [] }, "");
    expect(report).toContain("- **Maker or issuer:** FENACERCI [S1] (organiser of the campaign or series)");
    expect(report).toContain("- **Rarity:** common [S1] (made or distributed in large numbers)");
    expect(report).toContain("(listings of the same series or campaign)");
  });

  it("never takes an issuer, quantity or price the page doesn't hold", () => {
    const r = readDetails([{ src: wiki, j: j({ issuer: "Disney", quantity: "5 milhões", price: "9 €" }) }, { src: olx1, j: j({ price: "7 €" }) }], pin, null);
    expect(r.details.maker).toBeUndefined();
    expect(r.details.rarity).toBeUndefined();
    expect(r.details.value).toBeUndefined();
  });

  it("reads quantities in Portuguese, Spanish and English", () => {
    expect(quantityOf("2 milhões")).toBe(2_000_000);
    expect(quantityOf("1,5 millones")).toBe(1_500_000);
    expect(quantityOf("500 mil pins")).toBe(500_000);
    expect(quantityOf("120 000 pins")).toBe(120_000);
    expect(quantityOf("milhões de pirilampos")).toBe(1_000_000);
    expect(quantityOf("muitos")).toBe(0);
  });
});
