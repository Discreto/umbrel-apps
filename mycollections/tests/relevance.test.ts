import { describe, expect, it } from "vitest";
import { quantityOf, readDetails, readObservation, relevance, reportOf, rateVisual, seriesPage, type Source } from "../server/src/ai/research/pipeline.js";
import { britishWords, canonicalUrl, fitWords, isShopPage, centuriesIn, cleanGuess, cleanQueries, plainQuery, finishText, packPrice, priceLines, primaryWord, readSynthesis, snippetValue, specsOfPhoto, identified, inferCountry, queriesFor, queryKind, secondQueries, siteOf } from "../server/src/ai/research/pipeline.js";
import { sourceTier } from "../server/src/ai/research/sources.js";
import { decodeEntities, repairText } from "../server/src/ai/research/entities.js";
import { sentencesOf, unsupported } from "../server/src/ai/research/verify.js";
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

describe("two-round search and the issuer's own pages (1.18.0): the Vrijheidspin", () => {
  const base = () => readObservation({ category: "enamel pin", language: "Dutch", country: "", summary: "A torch whose flame forms a dove.",
    text: [{ text: "VRIJHEID DRAAG JE UIT", clear: true }], colours: ["red", "white", "blue"], visual_words: ["fakkel", "duif"] });
  const hits = [
    { title: "Vrijheidspin 2024 - Nationaal Comité 4 en 5 mei", snippet: "Draag de vrijheidspin met de vrijheidsfakkel. Vrijheid draag je uit." },
    { title: "Webshop 4 en 5 mei: vrijheid-pin (5 stuks)", snippet: "5 vrijheidspins voor € 7,50." },
    { title: "Blue Fairy - Cast Award", snippet: "Disney pin, Pinocchio." },
  ];
  const fb = src("S1", "https://www.facebook.com/nationaalcomite4en5mei/posts/123", 9, "Nationaal Comité 4 en 5 mei. Draag ook dit jaar de Vrijheidspin! De vrijheidsfakkel staat voor vrijheid. Sinds 2018 dragen duizenden mensen de pin, elk jaar in heel Nederland.", "Nationaal Comité 4 en 5 mei | Facebook");
  const shop = src("S2", "https://webshop.4en5mei.nl/vrijheidspin-5-stuks", 9, "Vrijheidspin, 5 stuks. Prijs € 7,50. De vrijheid-pin wordt elk jaar landelijk verkocht in pakketten van 5.", "Vrijheidspin (5 stuks) - Webshop 4 en 5 mei");
  const markt = src("S3", "https://www.marktplaats.nl/v/verzamelen/speldjes/m1-vrijheidspin", 9, "Vrijheidspin vrijheidsfakkel, nieuw. € 2,50.", "Vrijheidspin vrijheidsfakkel");
  const disney = src("S4", "https://pinpics.com/pin/51986", 8, "Blue Fairy Cast Award pin. Pinocchio. $15.", "Blue Fairy - Cast Award");
  const pdf = src("S5", "https://www.gave.nl/media/jaarverslag.pdf", 9, "Jaarverslag. Het Nationaal Comité 4 en 5 mei organiseert de herdenking en viering.", "Jaarverslag");

  it("starts with the slogan, the object and what it shows, in Dutch", () => {
    expect(queriesFor(base())[0]!.q).toBe("VRIJHEID DRAAG JE UIT pin fakkel");
  });

  it("keeps only the names and issuer the first results hold, never a foreign franchise", () => {
    const p = identified({ names: ["Vrijheidspin", "vrijheid-pin", "Freedom Torch Pin"], issuer: "Nationaal Comité 4 en 5 mei" }, hits, base());
    expect(p).toEqual({ names: ["Vrijheidspin", "vrijheid-pin"], issuer: "Nationaal Comité 4 en 5 mei" });
    expect(identified({ names: ["Mickey"], issuer: "Disney" }, hits, base())).toEqual({ names: [], issuer: "" });
  });

  it("searches again with the product and issuer names, anywhere and on Dutch marketplaces", () => {
    const o = { ...base(), product: { names: ["Vrijheidspin", "vrijheid-pin"], issuer: "Nationaal Comité 4 en 5 mei" } };
    const q = secondQueries(o);
    expect(q.map((x) => x.q)).toEqual(["Vrijheidspin Nationaal Comité 4 en 5 mei", "Vrijheidspin vrijheid-pin", "Vrijheidspin prijs"]);
    expect(q[0]!.domains).toBeUndefined();
    expect(q[2]!.domains).toContain("marktplaats.nl");
    // 1.18.1: the issuer's own websites (its webshop) for the price too
    const withShop = secondQueries(o, [], ["4en5mei.nl"]);
    expect(withShop.find((x) => x.domains?.[0] === "4en5mei.nl")?.q).toBe("Vrijheidspin prijs");
    expect(siteOf("webshop.4en5mei.nl")).toBe("4en5mei.nl");
    expect(siteOf("shop.example.co.uk")).toBe("example.co.uk");
    expect(secondQueries(base())).toEqual([]);
  });

  it("reads the issuer's Facebook post, its webshop and Dutch listings, never the Disney pin", () => {
    const o = { ...base(), product: { names: ["Vrijheidspin", "vrijheid-pin"], issuer: "Nationaal Comité 4 en 5 mei" } };
    expect(relevance(fb, o).keep).toBe(true);
    expect(relevance(shop, o).keep).toBe(true);
    expect(relevance(markt, o).keep).toBe(true);
    // 1.18.6: the issuer alone is not enough; with a word on the item, it is
    expect(relevance(pdf, o)).toEqual({ keep: false, why: "names the issuer, but not this item" });
    expect(relevance({ ...pdf, full: `${pdf.full} De vrijheid staat centraal.`, excerpt: `${pdf.excerpt} De vrijheid staat centraal.` }, o)).toEqual({ keep: true, why: "background: names the issuer and the item" });
    expect(relevance(disney, o).keep).toBe(false);
    // the issuer's own account and webshop rank as official
    const subjects = [{ name: "Nationaal Comité 4 en 5 mei", type: "organisation" as const }];
    expect(sourceTier(fb.url, subjects).tier).toBe(1);
    expect(sourceTier(shop.url, subjects).tier).toBe(1);
    expect(sourceTier("https://www.facebook.com/groups/123", subjects).tier).toBe(9);
    // Dutch text and the issuer's .nl webshop: the Netherlands
    expect(inferCountry(o, [disney, shop])).toEqual({ country: "Netherlands", source: "S2" });
    expect(inferCountry({ ...o, language: "English" }, [shop])).toBeNull();
  });

  it("fills Series, the period, Rarity and a per-item value from the pages", () => {
    const o = { ...base(), product: { names: ["Vrijheidspin", "vrijheid-pin"], issuer: "Nationaal Comité 4 en 5 mei" } };
    const j = (context: Record<string, unknown>, item: Record<string, unknown> = {}) => ({ same_item: true, claims: [], item: { year: "", maker: "", series: "", catalogue: "", price: "", sold: false, rarity: "", ...item },
      context: { issuer: "", quantity: "", price: "", pack: "", series: "", period: "", distribution: "", ...context } });
    const r = readDetails([
      { src: fb, j: j({ issuer: "Nationaal Comité 4 en 5 mei", series: "Vrijheidspin", period: "sinds 2018", distribution: "elk jaar in heel Nederland" }) },
      { src: shop, j: j({ series: "Vrijheidspin", pack: "5", distribution: "elk jaar landelijk verkocht" }, { price: "€ 7,50" }) },
      { src: markt, j: j({}, { price: "€ 2,50" }) },
    ], o, null);
    expect(r.details.maker).toMatchObject({ value: "Nationaal Comité 4 en 5 mei", basis: "campaign" });
    expect(r.details.series).toMatchObject({ value: "Vrijheidspin", basis: "product" });
    expect(r.details.year).toMatchObject({ value: `c. 2018–${new Date().getUTCFullYear()}`, basis: "period" });
    expect(r.details.rarity).toMatchObject({ value: "common", basis: "distribution" });
    expect(r.details.value).toMatchObject({ lowCents: 150, highCents: 250, perUnit: true });
    const report = reportOf(o, { searched: true, queries: [], sources: [fb, shop, markt], claims: [], disagreements: [], visual: rateVisual(o), historical: rateVisual(o), provenance: rateVisual(o), details: r.details, prices: r.prices, similar: [] }, "");
    expect(report).toContain("(per item, packs divided)");
    expect(report).toContain("(the product or series as the pages name it)");
    expect(report).toContain("(years the series has been sold)");
  });

  it("never takes a pack, period or series the page doesn't hold", () => {
    const o = { ...base(), product: { names: ["Vrijheidspin"], issuer: "" } };
    const j = { same_item: true, claims: [], item: { year: "", maker: "", series: "", catalogue: "", price: "€ 7,50", sold: false, rarity: "" }, context: { issuer: "", quantity: "", price: "", pack: "10", series: "Freedom Collection", period: "1995", distribution: "sold all over the world" } };
    const r = readDetails([{ src: shop, j }], o, null);
    expect(r.details.series).toBeUndefined();
    expect(r.details.year).toBeUndefined();
    expect(r.details.rarity).toBeUndefined();
    expect(r.details.value).toMatchObject({ lowCents: 750, highCents: 750 });
    expect(r.details.value?.perUnit).toBeUndefined();
  });
});

describe("Vrijheidspin polish (1.18.1)", () => {
  const o = { ...readObservation({ category: "enamel pin", language: "Dutch", country: "Netherlands", summary: "A torch whose flame forms a dove.", text: [{ text: "VRIJHEID DRAAG JE UIT", clear: true }] }),
    product: { names: ["vrijheid-pin"], issuer: "Nationaal Comité 4 en 5 mei" } };
  const statue = src("S5", "https://www.journee-mondiale.com/nl/vrijheidsbeeld-na-138-jaar", 9, "Het Vrijheidsbeeld in New York staat voor vrijheid en democratie.", "Vrijheidsbeeld na 138 jaar");
  const official = src("S1", "https://www.4en5mei.nl/voor-organisatoren/communicatiemateriaal", 1, "Communicatiemateriaal: de vrijheid-pin, posters en vlaggen voor 5 mei.", "Communicatiemateriaal - 4 en 5 mei");

  it("drops a page that only shares one word with the item", () => {
    expect(relevance(statue, o)).toEqual({ keep: false, why: "names neither the product nor its issuer" });
    const before = { ...o, product: undefined };
    expect(relevance(statue, before)).toEqual({ keep: false, why: "names only one word that is on the item" });
    expect(relevance(official, o).keep).toBe(true);
  });

  it("calls official campaign material Common", () => {
    const j = { same_item: true, claims: [], item: { year: "", maker: "", series: "", catalogue: "", price: "", sold: false, rarity: "" }, context: { issuer: "", quantity: "", price: "", pack: "", series: "", period: "", distribution: "" } };
    expect(readDetails([{ src: official, j }], o, null).details.rarity).toMatchObject({ value: "common", basis: "distribution" });
    const shopNoWords = src("S2", "https://www.4en5mei.nl/over-ons", 1, "Over de vrijheid-pin.", "Over ons");
    expect(readDetails([{ src: shopNoWords, j }], o, null).details.rarity).toBeUndefined();
  });

  it("keeps inscriptions exact, single full stops and countries with their article", () => {
    expect(finishText('A pin reading "VRIJHEID DRAAG JE IT".. It comes from Netherlands.', ["VRIJHEID DRAAG JE UIT"], "en")).toBe('A pin reading "VRIJHEID DRAAG JE UIT". It comes from the Netherlands.');
    expect(finishText("É um pin de Países Baixos, vendido em Países Baixos e em Portugal. Tem reticências...", ["VRIJHEID DRAAG JE UIT"], "pt")).toBe("É um pin dos Países Baixos, vendido nos Países Baixos e em Portugal. Tem reticências...");
    expect(finishText("De Brasil, Em Reino Unido.", [], "pt")).toBe("Do Brasil, No Reino Unido.");
    // ordinary words that only look like the inscription are left alone
    expect(finishText("You wear freedom: draag je uit.", ["VRIJHEID DRAAG JE UIT"], "en")).toBe("You wear freedom: draag je uit.");
  });
});

describe("pack prices on the issuer's shop and UK spelling in the report (1.18.2)", () => {
  const o = { ...readObservation({ category: "enamel pin", language: "Dutch", country: "Netherlands", summary: "A stylized torch.", text: [{ text: "VRIJHEID DRAAG JE UIT", clear: true }] }),
    product: { names: ["vrijheid-pin"], issuer: "Nationaal Comité 4 en 5 mei" } };
  const none = { same_item: true, claims: [], item: { year: "", maker: "", series: "", catalogue: "", price: "", sold: false, rarity: "" }, context: { issuer: "", quantity: "", price: "", pack: "", series: "", period: "", distribution: "" } };

  it("reads pack prices, and never a date as a pack", () => {
    expect(packPrice("Bestel 5 vrijheid-pins €7,50")).toMatchObject({ n: 5, cents: 750 });
    expect(packPrice("Set van 5 voor € 7,50")).toMatchObject({ n: 5, cents: 750 });
    expect(packPrice("€ 7,50 per 5 stuks")).toMatchObject({ n: 5, cents: 750 });
    expect(packPrice("4 en 5 mei € 7,50")).toBeNull();
    expect(packPrice("Prijs € 2,50")).toBeNull();
  });

  it("fills Estimated value per item from the issuer's shop even when the reader gave no price", () => {
    const shop = src("S1", "https://webshop.4en5mei.nl/", 1, "Webshop 4 en 5 mei. De vrijheid-pin.\n5 vrijheid-pins €7,50", "Webshop - 4 en 5 mei");
    const r = readDetails([{ src: shop, j: none }], o, null);
    expect(r.details.value).toMatchObject({ lowCents: 150, highCents: 150, perUnit: true, sources: ["S1"] });
    // not on a page of another website, nor on one not about the item
    const other = src("S2", "https://blog.example.nl/x", 9, "5 vrijheid-pins €7,50", "Blog");
    expect(readDetails([{ src: other, j: none }], o, null).details.value).toBeUndefined();
  });

  it("writes UK spelling in the report", () => {
    expect(britishWords("A stylized dove by the organization; size and prize stay.")).toBe("A stylised dove by the organisation; size and prize stay.");
    const report = reportOf(o, { searched: true, queries: [], sources: [], claims: [{ claim: "The organization recognized the pin.", about: "subject", sources: ["S1"], quote: "", status: "verified", why: "" }], disagreements: [], visual: rateVisual(o), historical: rateVisual(o), provenance: rateVisual(o), details: {}, prices: [], similar: [] }, "");
    expect(report).toContain("A stylised torch.");
    expect(report).toContain("The organisation recognised the pin.");
  });
});

describe("the inscription always leads the searches (1.18.3)", () => {
  it("keeps the brand and the place, and a hint only adds words", () => {
    const o = readObservation({ category: "lanyard", language: "Portuguese", country: "Portugal", text: [{ text: "sitee", clear: true }, { text: "ÉVORA", clear: true }], logos: ["sitee logo"] });
    expect(queriesFor(o)[0]!.q).toMatch(/^sitee ÉVORA /);
    o.hint = "Évora, transportes";
    const q = queriesFor(o).map((x) => x.q);
    expect(q[0]).toBe("sitee ÉVORA fita transportes");
    expect(q.every((x) => x.includes("sitee"))).toBe(true);
  });
});

describe("Rio 2016 lanyard (1.18.4): clean price search, no owner notes or listing numbers, any currency", () => {
  const o = readObservation({ category: "lanyard", language: "English", country: "Brazil", text: [{ text: "Atos", clear: true }, { text: "Rio 2016", clear: true }], logos: ["Atos", "Rio 2016"] });
  const none = { year: "", maker: "", series: "", catalogue: "", price: "", sold: false, rarity: "" };

  it("searches prices with a short name, without brackets or OR", () => {
    const q = secondQueries({ ...o, product: { names: ["Rio 2016 summer Olympics Lanyard (green)", "Official Rio 2016 Olympics Staff Lanyard"], issuer: "Atos" } });
    const price = q.find((x) => x.item)!.q;
    expect(price).toBe("Rio 2016 summer Olympics Lanyard preço");
    expect(q.every((x) => !x.q.includes("(") && !x.q.includes(" OR "))).toBe(true);
  });

  it("never takes a museum owner's note as Series, nor a WorthPoint number as Catalogue reference", () => {
    const museum = src("S1", "https://nmaahc.si.edu/object/nmaahc_2018.99.7", 6, "Lanyard from the Rio 2016 Olympic Games used by Simone Manuel. Atos.", "Lanyard used by Simone Manuel at Rio 2016");
    const wp = src("S2", "https://www.worthpoint.com/worthopedia/2016-rio-summer-olympics-official-1826346606", 8, "2016 Rio Summer Olympics official Atos lanyard. #1826346606. Sold for $16.77.", "2016 Rio Summer Olympics Official Atos lanyard");
    const r = readDetails([
      { src: museum, j: { same_item: true, claims: [], item: { ...none, series: "used by Simone Manuel" } } },
      { src: wp, j: { same_item: true, claims: [], item: { ...none, catalogue: "#1826346606", price: "$16.77", sold: true } } },
    ], o, { date: "approximate", perEuro: { USD: 1.1, BRL: 6 } });
    expect(r.details.series).toBeUndefined();
    expect(r.details.catalogue).toBeUndefined();
    expect(r.details.value).toMatchObject({ lowCents: 1525, converted: ["USD"], rateDate: "approximate" });
    const report = reportOf(o, { searched: true, queries: [], sources: [museum, wp], claims: [], disagreements: [], visual: rateVisual(o), historical: rateVisual(o), provenance: rateVisual(o), details: r.details, prices: r.prices, similar: [] }, "");
    expect(report).toContain("(converted from USD at approximate rates)");
  });
});

describe("prices in search results (1.18.5)", () => {
  const o = { ...readObservation({ category: "enamel pin", language: "Dutch", country: "Netherlands", text: [{ text: "VRIJHEID DRAAG JE UIT", clear: true }] }), product: { names: ["vrijheid-pin"], issuer: "Nationaal Comité 4 en 5 mei" } };
  const rates = { date: "2026-12-11", perEuro: { USD: 1.05 } };
  it("takes the prices of results that name the item, per item for packs, in euros", () => {
    const v = snippetValue([
      { url: "https://webshop.4en5mei.nl/", title: "Webshop 4 en 5 mei", snippet: "Bestel 5 vrijheid-pins €7,50" },
      { url: "https://www.marktplaats.nl/v/1", title: "Vrijheid-pin fakkel", snippet: "Nieuw. € 2,50" },
      { url: "https://www.ebay.com/itm/2", title: "Dutch vrijheid pin", snippet: "US $3.15" },
      { url: "https://www.marktplaats.nl/v/3", title: "Oranje speldje", snippet: "€ 40,00" },
      { url: "https://www.ebay.com/itm/4", title: "Vrijheid-pin USA flag", snippet: "$5.00 United States" },
    ], o, rates);
    expect(v?.value).toMatchObject({ lowCents: 150, highCents: 300, asking: true });
    expect(v?.from.map((x) => x.url)).toEqual(["https://webshop.4en5mei.nl/", "https://www.marktplaats.nl/v/1", "https://www.ebay.com/itm/2"]);
  });
  it("finds nothing when no result names the item", () => {
    expect(snippetValue([{ url: "https://x.nl/1", title: "Oranje speldje", snippet: "€ 4,00" }], o, rates)).toBeNull();
  });
});

describe("bad runs of 17 December (1.18.6)", () => {
  it("never reads a supermarket's price pages for its pin, and keeps pages that name the country on the item", () => {
    const o = { ...readObservation({ category: "enamel pin", language: "Dutch", country: "Netherlands", text: [{ text: "FRANKRIJK", clear: true }, { text: "Vomar", clear: true }] }), product: { names: [], issuer: "Vomar Voordeelmarkt" } };
    const prices = src("S1", "https://www.vomar.nl/de-laagste-prijs", 1, "Vomar Voordeelmarkt heeft de laagste prijs van Nederland.", "De laagste prijs - Vomar");
    expect(relevance(prices, o)).toEqual({ keep: false, why: "names the issuer, but not this item" });
    const dodo = src("S2", "https://www.lastdodo.nl/nl/areas/1134457-vomar-wk-2010-shirts", 9, "Vomar WK 2010 shirts speldjes: Frankrijk, Brazilië, Nederland.", "Vomar WK 2010 shirts");
    expect(relevance(dodo, o).keep).toBe(true);
  });
  it("never takes a generic name or a Brazilian shop for a lanyard from Évora, Portugal", () => {
    const o = readObservation({ category: "lanyard", language: "Portuguese", country: "Portugal", text: [{ text: "sitee ÉVORA", clear: true }], logos: ["sitee"] });
    const hits = [{ title: "Fita do evento Ifsevora sitee", snippet: "Fita do evento, sitee ÉVORA." }];
    expect(identified({ names: ["Fita do evento"], issuer: "" }, hits, o).names).toEqual([]);
    const br = src("S1", "https://www.shopevora.com.br/porta-objetos-impermeavel-evora-", 9, "Porta objetos impermeável Évora sitee. R$ 239,90", "Porta objetos Évora");
    expect(relevance(br, o)).toEqual({ keep: false, why: "a website of another country" });
    expect(snippetValue([{ url: br.url, title: br.title, snippet: br.full }], o, { date: "x", perEuro: { BRL: 6 } })).toBeNull();
    // the item's own marketplaces and collector catalogues of other countries are fine
    expect(relevance(src("S2", "https://www.ebay.es/itm/1", 9, "Fita sitee ÉVORA lanyard", "sitee ÉVORA lanyard"), o).keep).toBe(true);
  });
});

describe("agentic research (1.19.0)", () => {
  const vomar = readObservation({ category: "enamel pin", language: "Dutch", country: "Netherlands", text: [{ text: "FRANKRIJK", clear: true }, { text: "Vomar", clear: true }], logos: ["Vomar"] });
  const sitee = readObservation({ category: "lanyard", language: "Portuguese", country: "Portugal", text: [{ text: "sitee ÉVORA", clear: true }], logos: ["sitee"] });

  it("keeps the main inscription in every search, short and without operators", () => {
    expect(primaryWord(vomar)).toBe("Vomar");
    expect(primaryWord(sitee)).toBe("sitee");
    expect(cleanQueries(["Vomar Frankrijk pin speldje", "WK 2010 shirts", "Vomar speldje (lastdodo)", "pins OR speldjes vomar", "site:marktplaats.nl vomar", "WK pins vomar marktplaats"], vomar))
      .toEqual(["Vomar Frankrijk pin speldje", "Vomar WK 2010 shirts", "WK pins vomar marktplaats"]);
    expect(cleanQueries(["Évora transportes fita"], sitee)[0]).toBe("sitee Évora transportes fita");
  });

  it("reads all results together: other franchises and countries out, fields checked against what they cite, packs per item", () => {
    const results = [
      { id: "R1", url: "https://www.lastdodo.nl/nl/items/1134457-vomar-wk-2010-frankrijk", title: "Vomar WK 2010 shirts - Frankrijk", text: "Speldje | Vomar | 2010 | WK 2010 shirts | Frankrijk" },
      { id: "R2", url: "https://www.marktplaats.nl/v/1", title: "Vomar WK speldjes 2010 Frankrijk", text: "Set van 5 voor € 7,50" },   // 1.26.0: a listing that names FRANKRIJK; without it, it is a similar item
      { id: "R3", url: "https://www.letour.fr/fr/2010", title: "Tour de France 2010", text: "Frankrijk wielrennen 2010" },
      { id: "R4", url: "https://pinpics.com/pin/1", title: "Disney France pin", text: "Disneyland Paris pin" },
    ];
    const j = { relevant: ["R1", "R2", "R3"], ignored: [{ id: "R4", why: "Disney" }], identity: "Vomar WK 2010 shirts Frankrijk",
      fields: { year: { value: "2010", sources: ["R1"] }, maker: { value: "Vomar", sources: ["R1"] }, series: { value: "WK 2010 shirts", sources: ["R1", "R2"] }, country: { value: "Nederland", sources: ["R1"] },
        rarity: { value: "common", sources: ["R2"] }, catalogue: { value: "#1134457", sources: ["R2"] } },
      prices: [{ text: "€ 7,50", source: "R2", pack: "5", sold: false, exact: true }, { text: "€ 9,99", source: "R1", pack: "", sold: false, exact: true }],
      facts: [{ claim: "Vomar handed out pins of the 2010 World Cup shirts.", about: "object", sources: ["R1", "R2"], quote: "" }] };
    const r = readSynthesis(j, results, vomar, null);
    expect(r.sources.map((x) => x.url)).toEqual([results[0]!.url, results[1]!.url, results[2]!.url]);   // the Tour de France page names France, written on the pin
    expect(r.pages.find((p) => p.url === results[3]!.url)).toMatchObject({ used: false, why: "Disney" });
    expect(r.details).toMatchObject({ year: { value: "2010" }, maker: { value: "Vomar" }, series: { value: "WK 2010 shirts" } });
    expect(r.details.rarity).toBeUndefined();                                                      // one website only (1.21.0): in the report, not the field
    expect(r.log).toContainEqual(expect.objectContaining({ field: "rarity", kept: false, why: "one website only: in the report, not in the Rarity field" }));
    expect(r.details.catalogue).toBeUndefined();                                                   // a listing's number, not a catalogue's
    expect(r.details.value).toMatchObject({ lowCents: 150, highCents: 150, perUnit: true });        // € 9,99 isn't in R1's text
    expect(r.log).toContainEqual(expect.objectContaining({ field: "price", value: "€ 9,99", kept: false }));
    expect(r.country).toBe("Nederland");
  });
});

describe("prices line by line and specifications from the photo (1.19.1)", () => {
  const vomar = readObservation({ category: "enamel pin", language: "Dutch", country: "Netherlands", text: [{ text: "FRANKRIJK", clear: true }, { text: "Vomar", clear: true }],
    colours: ["blue", "white", "red"], materials: ["metal"], features: ["soft enamel", "butterfly clutch"] });
  it("takes only the lines that name the item from a marketplace's search page", () => {
    const page = { url: "https://www.marktplaats.nl/q/vomar+wk+2010", title: "Vomar WK 2010 - Marktplaats", snippet: "Speldjes",
      content: "Vomar WK 2010 speldje Frankrijk € 2,50\nVomar WK 2010 speldjes complete set van 5 voor € 7,50\nOranje voetbal sjaal € 15,00\nAH koksmuts € 40,00" };
    const v = priceLines([page], vomar, ["WK 2010 shirts"], null);
    expect(v?.value).toMatchObject({ lowCents: 250, highCents: 250, asking: true });   // the set of 5 doesn't name this pin's country (1.20.2)
    expect(priceLines([{ ...page, url: "https://www.mercadolivre.com.br/x" }], vomar, ["WK 2010"], null)).toBeNull();     // another country's website
    expect(priceLines([{ ...page, content: "Oranje voetbal sjaal € 15,00" }], vomar, ["WK 2010"], null)).toBeNull();
  });
  it("keeps the model's guess at the campaign for the price searches only when it is plain words (1.19.2)", () => {
    expect(cleanGuess("WK 2010 speldjes", vomar)).toBe("WK 2010 speldjes");
    expect(cleanGuess("\"WK 2010\" OR EK 2012", vomar)).toBe("");
    expect(cleanGuess("site:marktplaats.nl wk", vomar)).toBe("");
    expect(cleanGuess(42, vomar)).toBe("");
    expect(cleanGuess("Vomar WK 2010 voetbalshirt speldjes collectie set", vomar)).toBe("Vomar WK 2010 voetbalshirt speldjes");
  });
  it("keeps one plain search without a guessed year, and campaign words in the others (1.19.3)", () => {
    expect(plainQuery(vomar)).toBe("Vomar FRANKRIJK speldje");
    const qs = cleanQueries(["vomar wk 2010 speldjes", "vomar wk 2010 speldje frankrijk", "vomar ek 2012 pins", "vomar 2010 pin"], vomar);
    expect(qs[0]).toBe("Vomar FRANKRIJK speldje");                                     // added first, the last one dropped
    expect(qs).toHaveLength(4);
    const kept = cleanQueries(["vomar frankrijk speldje", "vomar wk 2010 speldjes"], vomar);
    expect(kept).toEqual(["vomar frankrijk speldje", "vomar wk 2010 speldjes"]);          // the model's own plain search is enough
  });
  it("reads a listing's price from its own field line, never from another item's line or after the title (1.19.3)", () => {
    const page = { url: "https://www.marktplaats.nl/q/vomar", title: "Vomar - Marktplaats", snippet: "",
      content: "Vomar speldje Frankrijk\nPrijs: € 2,50\nVomar speldje Duitsland\nOranje sjaal € 15,00" };
    expect(priceLines([page], vomar, [""], null)?.value).toMatchObject({ lowCents: 250, highCents: 250 });
    expect(priceLines([{ ...page, content: "Vomar speldje Frankrijk\nOranje sjaal € 15,00" }], vomar, [""], null)).toBeNull();
  });
  it("accepts fields and prices from a catalogue's key: value snippet, and keeps a set price without a count apart (1.19.3)", () => {
    const results = [{ id: "R1", url: "https://www.lastdodo.nl/nl/items/1234-vomar-wk-2010-frankrijk", title: "Vomar WK 2010 speldje Frankrijk - LastDodo",
      text: "Serie: Vomar WK 2010 | Jaar: 2010 | Uitgever: Vomar | Waarde: € 2,50 | Complete serie: € 12,00" }];
    const j = { relevant: ["R1"], ignored: [], identity: "Vomar WK 2010 speldje Frankrijk",
      fields: { year: { value: "2010", sources: ["R1"] }, maker: { value: "Vomar", sources: ["R1"] }, series: { value: "Vomar WK 2010", sources: ["R1"] } },
      prices: [{ text: "€ 2,50", source: "R1", pack: "", sold: false, exact: true }, { text: "€ 12,00", source: "R1", pack: "set", sold: false, exact: true }, { text: "$5", source: "R1", pack: "", sold: false, exact: true }], facts: [] };
    const syn = readSynthesis(j, results, vomar, null);
    expect(syn.details).toMatchObject({ year: { value: "2010" }, maker: { value: "Vomar" }, series: { value: "Vomar WK 2010" } });
    expect(syn.details.value).toMatchObject({ lowCents: 250, highCents: 250 });               // the set price isn't one pin's price
    expect(syn.prices.map((p) => p.text)).toContain("€ 12,00 (a set or lot)");
    expect(syn.log.some((l) => l.field === "price" && l.value === "$5" && !l.kept)).toBe(true);  // not in the result
  });
  it("fills material, colours and backing from what the photo shows", () => {
    expect(specsOfPhoto(vomar)).toEqual({ material: "metal, soft enamel", colours: "blue, white, red", hardware: "butterfly clutch", attachment: "" });
    const lanyard = readObservation({ category: "lanyard", colours: ["teal", "gold"], materials: ["fabric", "metal"], features: ["gold wave pattern", "metal lobster clip"] });
    expect(specsOfPhoto(lanyard)).toMatchObject({ material: "fabric, metal", hardware: "", attachment: "metal lobster clip" });
  });
  it("never searches in another script", () => {
    expect(cleanQueries(["VOMAR vomار frankrijk lastdodo", "Vomar Frankrijk speldje"], vomar)).not.toContain("VOMAR vomار frankrijk lastdodo");
  });
});

describe("targeted fixes: names, languages, prices, sources and write-up (1.19.4)", () => {
  const lastShip = readObservation({ category: "lanyard", language: "English", text: [{ text: "THE LAST SHIP THE MUSICAL BY STING", clear: true }] });
  const amadora = readObservation({ category: "lanyard", language: "Portuguese", country: "Portugal", text: [{ text: "AMADORA", clear: true }, { text: "35° Festival Internacional de Banda Desenhada", clear: true }] });
  const pirilampo = readObservation({ category: "lapel pin", language: "Portuguese", country: "Portugal", text: [{ text: "Pirilampo Mágico 2008", clear: true }] });
  const correos = readObservation({ category: "metal lapel pin", language: "Spanish", country: "Spain", text: [{ text: "CORREOS", clear: true }], logos: [] });

  it("takes the item's own name, never a generic word such as MUSICAL or Internacional", () => {
    expect(primaryWord(lastShip)).toBe("LAST SHIP");
    expect(primaryWord(amadora)).toBe("AMADORA");
    expect(primaryWord(pirilampo)).toBe("Pirilampo Mágico");
    expect(primaryWord(correos)).toBe("CORREOS");
    expect(primaryWord(readObservation({ category: "lanyard", language: "Portuguese", text: [{ text: "AMADORA BD", clear: true }, { text: "34º FESTIVAL INTERNACIONAL DE BANDA DESENHADA", clear: true }] }))).toBe("AMADORA BD");
  });
  it("keeps printed years and edition numbers in the plain search, in the item's language", () => {
    expect(plainQuery(pirilampo)).toBe("Pirilampo Mágico 2008 pins");
    expect(plainQuery(amadora)).toBe("AMADORA 35º Banda Desenhada fita");
    expect(plainQuery(lastShip)).toBe("LAST SHIP STING lanyard");
  });
  it("never uses another language's word for the item", () => {
    const qs = cleanQueries(["Pirilampo Portugal speldjes", "Pirilampo Mágico 2008 pins", "pirilampo mágico keycord"], pirilampo);
    expect(qs).toContain("Pirilampo Mágico Portugal pins");
    expect(qs.join(" ")).not.toMatch(/speldjes|keycord/i);
    expect(cleanQueries(["AMADORA festival fita", "AMADORA BD fita olx"], amadora)[0]).toBe("AMADORA 35º Banda Desenhada fita");   // the edition number kept
  });
  it("takes a listing's price only when it names this item, and not another year's edition", () => {
    const page = (title: string, content = "") => ({ url: `https://www.ebay.co.uk/itm/${title.length}`, title, snippet: "", content });
    expect(priceLines([page("Music Note Lanyard £8.00"), page("Outsiders Inspired Lanyard £6.00")], lastShip, [""], null)).toBeNull();
    expect(priceLines([page("The Last Ship lanyard Sting € 12,00")], lastShip, [""], null)?.value).toMatchObject({ lowCents: 1200 });
    const olx = (title: string) => ({ url: `https://www.olx.pt/d/anuncio/${title.length}`, title, snippet: "", content: "" });
    expect(priceLines([olx("Pin Pirilampo Mágico 1988 3,00 €")], pirilampo, [""], null)).toBeNull();
    expect(priceLines([olx("Pin Pirilampo Mágico 2008 2,50 €")], pirilampo, [""], null)?.value).toMatchObject({ lowCents: 250 });
  });
  it("keeps similar items and other years apart, and never counts a listing that doesn't name the item", () => {
    const results = [
      { id: "R1", url: "https://www.todocoleccion.net/pin-servicio-filatelico-correos~x1", title: "PIN SERVICIO FILATELICO CORREOS-ESPAÑA", text: "Pin Correos 5,00 €. Siglo XX" },
      { id: "R2", url: "https://it.todocoleccion.net/pin-redondo-metal-correos~x2", title: "PIN REDONDO METAL CORREOS TELEGRAFOS", text: "3,00 €. 20th century" },
      { id: "R3", url: "https://www.etsy.com/listing/3", title: "Mail pin", text: "Post horn pin 9,00 €" },
    ];
    const j = { relevant: ["R1", "R2", "R3"], ignored: [], identity: "",
      fields: { year: { value: "Siglo XX", sources: ["R2"] }, series: { value: "Servicio Filatélico", sources: ["R1"] } },
      prices: [{ text: "5,00 €", source: "R1", pack: "", sold: false, exact: true }, { text: "3,00 €", source: "R2", pack: "", sold: false, exact: false }, { text: "9,00 €", source: "R3", pack: "", sold: false, exact: true }], facts: [] };
    const syn = readSynthesis(j, results, correos, null);
    expect(syn.details.value).toMatchObject({ lowCents: 500, highCents: 500 });
    expect(syn.prices.map((p) => p.text)).toContain("3,00 € (a similar item)");          // not counted: a price for this item exists
    expect(syn.log.find((l) => l.value === "9,00 €")?.why).toBe("the listing doesn't name this item");
    expect(syn.details.year?.value).toBe("Siglo XX");                                    // "20th century" in the result
    expect(syn.details.series).toBeUndefined();                                          // only a seller's title
    expect(syn.log.find((l) => l.field === "series")?.why).toMatch(/only sellers' listing titles/);
    const pir = readSynthesis({ relevant: ["R1"], ignored: [], identity: "", fields: {}, facts: [],
      prices: [{ text: "6,50 €", source: "R1", pack: "", sold: false, exact: true }] },
      [{ id: "R1", url: "https://www.olx.pt/d/anuncio/x", title: "Pirilampo Mágico 1988 pin", text: "6,50 €" }], pirilampo, null);
    expect(pir.details.value).toBeUndefined();
    expect(pir.prices[0]?.text).toBe("6,50 € (another year: 1988)");
  });
  it("counts only prices of this exact item: similar items are shown apart, never averaged in, even with no other price (1.20.2)", () => {
    const results = [{ id: "R1", url: "https://www.olx.pt/d/anuncio/pin-pirilampo-magico-2013-ID1.html", title: "Pin Pirilampo Mágico 2013 monstro", text: "2,50 €" }];
    const pir13 = readObservation({ category: "button / tin pin", language: "Portuguese", country: "Portugal", text: [{ text: "Pirilampo mágico", clear: true }, { text: "2013", clear: true }] });
    const syn = readSynthesis({ relevant: ["R1"], ignored: [], identity: "", fields: {}, facts: [], prices: [{ text: "2,50 €", source: "R1", pack: "", sold: false, exact: false }] }, results, pir13, null);
    expect(syn.details.value).toBeUndefined();
    expect(syn.prices.map((p) => p.text)).toEqual(["2,50 € (a similar item)"]);
    const noFlag = readSynthesis({ relevant: ["R1"], ignored: [], identity: "", fields: {}, facts: [], prices: [{ text: "2,50 €", source: "R1", pack: "", sold: false }] }, results, pir13, null);
    expect(noFlag.details.value).toBeUndefined();                                        // not marked exact: not counted
  });
  it("never takes a mixed set's line as the item's price (1.20.2)", () => {
    const beauty = readObservation({ category: "enamel pin", language: "English", text: [{ text: "Beauty and the Beast", clear: true }, { text: "Disney", clear: true }], logos: ["Disney"] });
    const page = { url: "https://www.mercari.com/search/?keyword=disney+beauty+beast+pin", title: "Disney pins | Mercari", snippet: "",
      content: "Disney Beauty and the Beast Pin Set 4/4 $85.00\nDisney Beauty and the Beast display frame pin $40.00\nDisney Beauty and the Beast Belle pin € 12,00\nDisney Mickey pin € 5,00" };
    expect(priceLines([page], beauty, [""], null)?.value).toMatchObject({ lowCents: 1200, highCents: 1200 });
  });
  it("reads price lines only on pages that sell or list items, and only when they name the kind of item (1.19.5)", () => {
    const amadora34 = readObservation({ category: "lanyard", language: "Portuguese", country: "Portugal", text: [{ text: "AMADORA BD", clear: true }, { text: "34º FESTIVAL INTERNACIONAL DE BANDA DESENHADA", clear: true }] });
    const news = { url: "https://www.cm-amadora.pt/pt/8754-vencedores.html", title: "Vencedores dos Prémios de Banda Desenhada da Amadora", snippet: "",
      content: "Em 2023, o Amadora BD reafirma o seu compromisso, com um prémio de 5000 €" };
    expect(priceLines([news], amadora34, ["34º Amadora BD"], null)).toBeNull();
    const books = { url: "https://www.olx.pt/d/anuncio/livros-ID2.html", title: "32 Livros de Banda Desenhada Amadora BD", snippet: "", content: "32 Livros de Banda Desenhada Amadora BD 35€" };
    expect(priceLines([books], amadora34, ["34º Amadora BD"], null)).toBeNull();
    const fita = { url: "https://www.olx.pt/d/anuncio/fita-amadora-bd-ID3.html", title: "Fita Amadora BD 34º festival", snippet: "", content: "Fita porta-crachás Amadora BD 34º 4,00 €" };
    expect(priceLines([fita], amadora34, ["34º Amadora BD"], null)?.value).toMatchObject({ lowCents: 400 });
    expect(isShopPage("https://bilheteira.fnac.pt/Evento-534063/34-AMADORA-BD")).toBe(false);
    expect(isShopPage("https://comprasolidaria.pt/produto/pin-pirilampo-magico-2026_6067.html")).toBe(true);
  });
  it("reads centuries in any language or numerals", () => {
    expect(centuriesIn("Siglo XX")).toEqual([20]);
    expect(centuriesIn("from the 20th century and século XIX, XVIIIe siècle")).toEqual([20, 19, 18]);
  });
  it("gives one address per page and repairs text read in the wrong encoding", () => {
    expect(canonicalUrl("https://en.m.wikipedia.org/wiki/Pirilampo_M%C3%A1gico/")).toBe(canonicalUrl("https://en.wikipedia.org/wiki/Pirilampo_Mágico"));
    expect(canonicalUrl("https://en.wikipedia.org/?curid=79499648")).not.toBe(canonicalUrl("https://en.wikipedia.org/?curid=1"));
    expect(repairText("Pirilampo MÃ¡gico â€“ pins")).toBe("Pirilampo Mágico – pins");
    expect(repairText("Pirilampo Mágico € 2,50")).toBe("Pirilampo Mágico € 2,50");          // good text stays as it is
    expect(repairText("Mgico \ufffd")).toBe("Mgico ");
  });
  it("never writes a space inside a web address, and never quotes text the item doesn't clearly show", () => {
    expect(sentencesOf("Sold on ebay.com and olx.pt. It costs €3.50 today! Also todocoleccion.net.")).toEqual(["Sold on ebay.com and olx.pt.", "It costs €3.50 today!", "Also todocoleccion.net."]);
    const ev = { seen: "AMADORA FIMFA pt", objectFacts: [], subjectFacts: [], backSeen: false, country: "portugal", quotable: "AMADORA | 35° Festival Internacional de Banda Desenhada" };
    expect(unsupported("A red lanyard with the text 'FIMFA pt' in black.", ev, "en")).toMatch(/FIMFA pt/);
    expect(unsupported("A red lanyard with the word 'AMADORA' in black.", ev, "en")).toBe("");
    expect(unsupported("The owner's lanyard is red.", ev, "en")).toBe("");
  });
  it("never takes the main name inside a longer word (Disney is not Disneyland, 1.20.1)", () => {
    const disney = readObservation({ category: "enamel pin", language: "English", text: [{ text: "Disney", clear: true }, { text: "Collection", clear: true }], logos: ["Disney"] });
    const page = { url: "https://www.ebay.co.uk/shop/disney-castle-pin", title: "Disney castle pin | eBay", snippet: "", content: "Disneyland 70th Anniversary Vault Collection Pin Set € 30,00" };
    expect(priceLines([page], disney, [""], null)).toBeNull();
    expect(priceLines([{ ...page, content: "Disney Collection pin Belle € 12,00" }], disney, [""], null)?.value).toMatchObject({ lowCents: 1200 });
  });
  it("keeps searches to 7 words, dropping joining words only when too long, and writes web addresses whole (1.20.2)", () => {
    expect(fitWords("Disney Beauty and the Beast pin")).toBe("Disney Beauty and the Beast pin");
    expect(fitWords("Disney Beauty and the Beast enamel pin 2021 ebay")).toBe("Disney Beauty Beast enamel pin 2021 ebay");
    expect(fitWords("AMADORA BD 35ª edição fita de festival preço")).toBe("AMADORA BD 35ª edição fita festival preço");
    expect(finishText("Listed on mercari. com, disneystore. com and olx. pt. It is blue.", [], "en")).toBe("Listed on mercari.com, disneystore.com and olx.pt. It is blue.");
  });
});
