import http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { fetchableUrl, fetchPage, htmlToText, privateAddress } from "../server/src/ai/research/page.js";
import { isListingHost, localMarkets } from "../server/src/ai/research/markets.js";
import { parseRates, readPrice, toEuroCents, euroRates, resetRates, ECB_RATES } from "../server/src/ai/research/money.js";
import { cataloguesFor, portugalWords, aboutThisItem, foreignScript, itemCountry, identifiable, pickSources, catalogueFromUrl, checkClaims, reportOf, descriptionOf, euroCents, queriesFor, rateHistory, readDetails, sourceId, rateProvenance, rateVisual, readObservation, tidyDescription, type Source } from "../server/src/ai/research/pipeline.js";
import { excerpt, keywords, sourceTier } from "../server/src/ai/research/sources.js";
import { ECB_XML } from "./helpers.js";
import { countriesIn, otherCountry } from "../server/src/ai/research/countries.js";

describe("reading source pages safely [A01-4]", () => {
  it("refuses private, loopback, link-local, CGNAT, metadata and odd addresses", () => {
    for (const ip of ["127.0.0.1", "10.21.0.5", "172.17.0.1", "192.168.1.10", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1"])
      expect(privateAddress(ip), ip).toBe(true);
    for (const ip of ["93.184.216.34", "8.8.8.8", "2606:4700::1111"]) expect(privateAddress(ip), ip).toBe(false);
    for (const u of ["file:///etc/passwd", "ftp://example.com/", "http://user:pw@example.com/", "http://example.com:8080/", "http://localhost/", "http://ollama_ollama_1:11434/",
      "http://umbrel.local/", "http://169.254.169.254/latest/meta-data/", "http://[::1]/", "http://10.0.0.1/", "javascript:alert(1)", "not a url"])
      expect(fetchableUrl(u), u).toBeNull();
    expect(fetchableUrl("https://www.olympics.com/en/rio-2016")?.hostname).toBe("www.olympics.com");
  });

  it("never connects to a name that resolves to this machine, even through a redirect", async () => {
    // a local server: reachable by address, but every URL to it must be refused before connecting
    let hits = 0;
    const server = http.createServer((_req, res) => { hits++; res.writeHead(200, { "content-type": "text/html" }); res.end("<p>secret</p>"); });
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
    const { port } = server.address() as AddressInfo;
    try {
      expect(await fetchPage(`http://127.0.0.1:${port}/`)).toBeNull();
      expect(await fetchPage("http://localtest.me/")).toBeNull();          // a public name that resolves to 127.0.0.1 (or doesn't resolve here at all)
      expect(hits).toBe(0);
    } finally { server.close(); }
  });

  it("turns HTML into plain text without scripts, styles or tags", () => {
    const t = htmlToText("<html><head><style>p{}</style><script>alert('x')</script></head><body><nav>Menu</nav><h1>Rio&nbsp;2016</h1><p>Teal &amp; gold <b>lanyard</b>&#33;</p><footer>©</footer></body></html>");
    expect(t).toBe("Rio 2016\nTeal & gold lanyard !");
    expect(t).not.toMatch(/alert|Menu|<|>/);
  });
});

describe("ranking sources and choosing what the model reads", () => {
  const subjects = [{ name: "Rio 2016 Olympic Games", type: "event" as const }, { name: "Coca-Cola", type: "brand" as const }, { name: "Câmara Municipal de Lisboa", type: "organisation" as const }];
  it("follows the owner's priority from the address alone", () => {
    const tier = (u: string) => sourceTier(u, subjects).tier;
    expect(tier("https://www.gov.uk/x")).toBe(1);
    expect(tier("https://www.portugal.gov.pt/x")).toBe(1);
    expect(tier("https://www.britishmuseum.org/collection/x")).toBe(2);
    expect(tier("https://www.nationalarchives.gov.uk/x")).toBe(1);   // a government archive counts as official
    expect(tier("https://archive.org/details/x")).toBe(3);
    expect(tier("https://www.coca-cola.com/pt/x")).toBe(4);
    expect(tier("https://www.olympics.com/en/x")).toBe(5);
    expect(tier("https://whc.unesco.org/x")).toBe(6);
    expect(tier("https://pt.wikipedia.org/wiki/x")).toBe(7);
    expect(tier("https://colnect.com/pt/x")).toBe(8);
    expect(tier("https://www.ebay.com/itm/1")).toBe(9);
    expect(tier("https://someblog.example.net/x")).toBe(9);
  });
  it("finds \"Rio 2016\" in pages for the \"Rio2016\" printed on the item", () => {
    expect(keywords(["Rio2016", "Atos"])).toEqual(["rio2016", "rio", "2016", "atos"]);
    expect(excerpt("Atos was the IT partner of the Rio 2016 Games, running results for every venue.", keywords(["Rio2016"]), 200)).not.toBe("");
  });
  it("reads source ids however the model writes them", () => {
    expect(["S1", "s2", "[S3]", "Source 4", 5, "6", " S 7 ", "source #8"].map(sourceId)).toEqual(["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8"]);
    expect(["", "S", "https://s1.example", "S1 and S2", null, {}, 123].map(sourceId)).toEqual(["", "", "", "", "", "", ""]);
  });
  it("keeps the paragraphs that speak about the item, within the limit, in page order", () => {
    const page = ["Cookie banner: we use cookies to improve this website for you.", "The Rio 2016 lanyard came in teal with gold waves for volunteers.", "Unrelated paragraph about shipping costs and returns policy here.", "Teal lanyards were also handed to media at Rio 2016 venues."].join("\n");
    const e = excerpt(page, ["rio", "2016", "lanyard", "teal"], 200);
    expect(e).toBe("The Rio 2016 lanyard came in teal with gold waves for volunteers.\nTeal lanyards were also handed to media at Rio 2016 venues.");
    expect(excerpt(page, ["rio", "2016", "lanyard", "teal"], 70)).toBe("The Rio 2016 lanyard came in teal with gold waves for volunteers.");
  });
});

describe("checking claims and rating confidence (deterministic)", () => {
  const o = readObservation({ category: "lanyard", text: [{ text: "RIO 2016", clear: true }], logos: ["Rio 2016"], subjects: [{ name: "Rio 2016", type: "event", basis: "observed" }] });
  const src = (id: string, url: string, tier: number, text: string): Source => ({ id, url, title: id, tier, kind: "", excerpt: text, full: text });
  const sources = [src("S1", "https://museum.example.org/a", 2, "This Rio 2016 lanyard was issued to volunteers in 2016."), src("S2", "https://olympics.com/b", 5, "The Games were held in Rio de Janeiro in August 2016.")];

  it("needs a sentence of a source that says the claim, its numbers, and an object source for object facts", () => {
    const r = checkClaims({ claims: [
      { claim: "The lanyard was issued to volunteers.", about: "object", sources: ["S1"], quote: "This lanyard was issued to volunteers" },
      { claim: "The lanyard was issued to volunteers in 2015.", about: "object", sources: ["S1"], quote: "This lanyard was issued to volunteers" },
      { claim: "The Games were held in August 2016 in Rio de Janeiro.", about: "subject", sources: ["s2"], quote: "The Games were held in Rio de Janeiro in August 2016" },
      { claim: "The lanyard was made for the Games held in Rio de Janeiro.", about: "object", sources: ["S2"], quote: "The Games were held in Rio de Janeiro" },
      { claim: "Volunteers kept them.", about: "subject", sources: ["S1"], quote: "issued" },
      { claim: "<b>x</b>", about: "subject", sources: ["S1", "S1", "S7"], quote: "This lanyard was issued to volunteers in 2016" },
      { claim: "The Games were held in Rio de Janeiro in August 2016.", about: "object", sources: ["S2"], quote: "" },
      "not an object",
    ] }, sources, o);
    expect(r.claims.map((c) => [c.status, c.why])).toEqual([
      ["verified", ""],
      ["unverified", "The source doesn't give 2015."],
      ["verified", ""],                                                   // source ids in any case
      ["unverified", "The source speaks about the subject, not about this object."],   // no sentence about the Games names a lanyard
      ["unverified", "No sentence of the sources says this."],
      ["unverified", "The claim is too vague to check."],
      ["unverified", "The source isn't about this item."],                // the Games' page doesn't name this lanyard (1.10.2)
    ]);
    expect(r.claims[5]!.claim).toBe("x");
    expect(r.claims[0]!.quote).toBe("This Rio 2016 lanyard was issued to volunteers in 2016.");   // the source's words are kept
    expect(checkClaims(null, sources, o)).toEqual({ identity: "", claims: [], disagreements: [] });
  });

  it("takes facts about the object only from pages about this item, in a passage that names it (1.10.2)", () => {
    // the owner's Correos pin got "sold through Shop Disney to cast members" from shop pages listing other pins
    const pin = readObservation({ category: "enamel pin", text: [{ text: "CORREOS", clear: true }], logos: ["Correos"] });
    pin.hint = "Spain Correos";
    const shopA = src("S1", "https://shop-a.example/pins", 9, "Correos enamel pin, Spain. Also in stock: a Disney pin. This pin was sold through Shop Disney to cast members due to COVID-19.");
    const shopB = src("S2", "https://shop-b.example/disney", 9, "This pin was sold through Shop Disney to cast members due to COVID-19. Correos pin with crown.");
    const claim = { claim: "This pin was sold through Shop Disney to cast members due to COVID-19.", about: "object", sources: ["S1", "S2"] };
    expect(checkClaims({ claims: [claim] }, [shopA, shopB], pin).claims[0]).toMatchObject({ status: "unverified", why: "The source isn't about this item." });
    // the same kind of fact, said where the item is named, still counts
    const good = [src("S1", "https://shop-a.example/p", 9, "This Correos pin was issued for postal staff in Spain."), src("S2", "https://www.ebay.es/itm/1", 9, "Correos enamel pin: this Correos pin was issued for postal staff in Spain.")];
    expect(checkClaims({ claims: [{ claim: "This Correos pin was issued for postal staff in Spain.", about: "object", sources: ["S1"] }] }, good, pin).claims[0]).toMatchObject({ status: "verified" });
  });

  it("keeps pages, names and facts about another country's item away from this one (1.10.3)", () => {
    // the owner's Spanish Correos pin was named after a Russian postal pin from a shop page that also says "Correo"
    const pin = readObservation({ category: "enamel pin", country: "Spain", text: [{ text: "CORREOS", clear: true }], logos: ["Correos"] });
    pin.hint = "Spain Correos";
    expect(itemCountry(pin)).toBe("spain");
    const russian = src("S1", "https://www.todocoleccion.net/pins/1", 9, "PIN \"ИСТОРИЯ ПОЧТЫ РОССИИ\" (HISTORIA DEL CORREO DE RUSIA). Correos pin esmaltado de Rusia.");
    const spanish = src("S2", "https://www.todocoleccion.net/pins/2", 9, "Pin esmaltado de Correos, España, con corona. Correos pin.");
    expect(aboutThisItem(russian, pin)).toBe(false);
    expect(aboutThisItem(spanish, pin)).toBe(true);
    // a page that names both countries can still be about this item; "made in China" is where it was made
    expect(aboutThisItem(src("S3", "https://x.example/p", 9, "Correos pin from Spain, made in China, sold to collectors in Russia."), pin)).toBe(true);
    // no facts about the object from the Russian page, even where its passage names "Correos"
    const claim = { claim: "This Correos pin marks the history of the Russian post.", about: "object", sources: ["S1"] };
    expect(checkClaims({ claims: [claim] }, [russian, spanish], pin).claims[0]!.status).toBe("unverified");
    // no similar items or details from it either
    expect(readDetails([{ src: russian, j: { same_item: true, maker: "Почта России", year: "2013" } }], pin, null).details.year).toBeUndefined();
    // a name in Cyrillic isn't the name of an item written in Latin letters
    expect(foreignScript("ИСТОРИЯ ПОЧТЫ РОССИИ", pin)).toBe(true);
    expect(foreignScript("Pin de Correos", pin)).toBe(false);
    // the country names, in several languages, whole words only
    expect([...countriesIn("Historia del Correo de Rusia")]).toEqual(["russia"]);
    expect([...countriesIn("ИСТОРИЯ ПОЧТЫ РОССИИ")]).toEqual(["russia"]);
    expect([...countriesIn("Correos de España")]).toEqual(["spain"]);
    expect(countriesIn("Prussian blue enamel").size).toBe(0);
    expect(otherCountry("anything from Russia", "")).toBe(false);   // the item's country unknown: nothing is excluded
  });

  // What a 3B model really answers: paraphrased quotes, no quote, ids as numbers or "[S1]", the wrong source cited,
  // renamed fields. The facts the sources hold must still verify; what they don't hold must not.
  it("verifies paraphrased claims a source holds, and nothing it doesn't (Rio 2016 / Atos lanyard)", () => {
    const atos = src("S1", "https://olympics.com/ioc/news/atos", 5, "Atos, the Worldwide IT Partner of the International Olympic Committee, is at the centre of the technology effort behind the Olympic Games Rio 2016. The company has provided IT solutions to the Olympic Games since 1992 and has been a member of The Olympic Partner programme since 2001.\nRio 2016 was the first Summer Games to run key applications in the cloud, including accreditation for over 300,000 people.");
    const games = src("S2", "https://en.wikipedia.org/wiki/2016_Summer_Olympics", 7, "The 2016 Summer Olympics, commonly known as Rio 2016, were held from 5 to 21 August 2016 in Rio de Janeiro, Brazil.");
    const shop = src("S3", "https://shop.example.com/rio-lanyard", 9, "Official Rio 2016 lanyard made by Atos, teal with gold waves. Buy now.");
    const ob = readObservation({ category: "lanyard", text: [{ text: "Rio2016", clear: true }, { text: "Atos", clear: true }], logos: ["Olympic rings"] });
    const r = checkClaims({ identity: "Rio 2016 Atos lanyard", facts: [
      { text: "Atos was the Worldwide IT Partner of the Olympic Games Rio 2016.", about: "subject", source: "S1", quote: "Atos is the Worldwide IT Partner of the International Olympic Committee" },
      { claim: "Atos has provided IT solutions to the Olympic Games since 1992.", about: "subject", sources: [1], quote: "" },
      { claim: "Rio 2016 was held in Rio de Janeiro, Brazil, from 5 to 21 August 2016.", about: "subject", sources: ["Source 1"], quote: "" },
      { claim: "Rio 2016 ran accreditation for over 300,000 people in the cloud.", about: "subject", sources: ["[S1]"], quote: "first Summer Games to run key applications in the cloud" },
      { claim: "Atos has provided IT solutions to the Olympic Games since 1988.", about: "subject", sources: ["S1"], quote: "" },
      { claim: "Atos designed this lanyard for Rio 2016 staff.", about: "subject", sources: ["S1"], quote: "Atos, the Worldwide IT Partner" },
      { claim: "This is an official Rio 2016 lanyard made by Atos.", about: "object", sources: ["S3"], quote: "Official Rio 2016 lanyard made by Atos" },
      { claim: "Atos sponsored the Rio 2016 opening ceremony fireworks.", about: "subject", sources: ["S1"], quote: "" },
    ] }, [atos, games, shop], ob);
    expect(r.claims.map((c) => [c.status, c.why, c.sources.join()])).toEqual([
      ["verified", "", "S1"],
      ["verified", "", "S1"],                                             // cited as a number
      ["verified", "", "S2"],                                             // cited the wrong source: the one that says it counts
      ["verified", "", "S1"],
      ["unverified", "The source doesn't give 1988.", "S1"],
      ["unverified", "No sentence of the sources says this.", "S1"],
      ["unverified", "Only shops, forums or unranked websites say this.", "S3"],
      ["unverified", "No sentence of the sources says this.", "S1"],
    ]);
    expect(r.identity).toBe("Rio 2016 Atos lanyard");
    expect(rateHistory(r.claims, [atos, games, shop], 0, true).level).toBe("high");
    expect(rateHistory([], [atos, games], 0, true).why).toBe("The model found no facts in the 2 sources it read.");
  });

  it("rates from counts, never above what the evidence allows", () => {
    expect(rateVisual(o).level).toBe("high");
    expect(rateVisual(readObservation({ category: "keychain" })).level).toBe("low");
    expect(rateVisual(readObservation({})).level).toBe("unverified");
    const v = (about: "object" | "subject", s: string) => ({ claim: "c", about, sources: [s], quote: "", status: "verified" as const, why: "" });
    const three = [v("subject", "S1"), v("subject", "S2"), v("subject", "S2")];
    expect(rateHistory(three, sources, 0, true).level).toBe("high");
    expect(rateHistory(three, sources, 1, true).level).toBe("medium");     // sources disagree: at most medium
    expect(rateHistory([], sources, 0, true).level).toBe("unverified");
    expect(rateHistory(three, sources, 0, false).level).toBe("unverified");
    expect(rateProvenance([v("object", "S1"), v("object", "S2")], sources, true).level).toBe("high");
    expect(rateProvenance([v("object", "S1")], sources, true).level).toBe("medium");
    expect(rateProvenance([v("object", "S1")], [{ ...sources[0]!, tier: 8 }], true).level).toBe("low");
    expect(rateProvenance([], sources, true).why).toContain("branding alone doesn't prove");
  });

  it("keeps descriptions to the facts: no addresses, no numbers from elsewhere, at most 200 words", () => {
    expect(tidyDescription("Made in 1999 by hand. A teal lanyard from Rio 2016. Visit https://x.example/a.b for more.", "Rio 2016 teal lanyard")).toBe("A teal lanyard from Rio 2016.");
    const long = Array.from({ length: 40 }, (_, i) => `Sentence ${["one", "two"][i % 2]} has six words.`).join(" ");
    expect(tidyDescription(long, "").split(/\s+/).length).toBeLessThanOrEqual(200);
  });
});

describe("more to go on (1.5.0): searches, looser background facts, the item's details", () => {
  const src = (id: string, url: string, tier: number, text: string, title = id): Source => ({ id, url, title, tier, kind: "", excerpt: text, full: text });
  const o = readObservation({ category: "pin", text: [{ text: "EXPO 98", clear: true }, { text: "LISBOA", clear: true }], logos: ["Gil"], language: "Portuguese",
    subjects: [{ name: "Expo 98", type: "event", basis: "observed" }, { name: "Lisbon", type: "place", basis: "observed" }], queries: ["expo 98 pin"], local_query: "pin expo 98 lisboa",
    dates: ["1998"], marks: ["© EXPO 98"], numbers: ["N.º 0457"], country: "Portugal" });

  it("reads the new observations, capped and without placeholders", () => {
    expect(o).toMatchObject({ dates: ["1998"], marks: ["© EXPO 98"], numbers: ["N.º 0457"], language: "Portuguese", country: "Portugal", localQuery: "pin expo 98 lisboa" });
    expect(readObservation({ country: "unknown", language: "n/a", marks: ["none", "x".repeat(500)] })).toMatchObject({ country: "", language: "", marks: ["x".repeat(160)] });
  });

  it("builds at most four searches about the collectible (1.9.0): title, catalogues for its kind, its language, marketplaces; never Wikipedia", () => {
    const q = queriesFor(o);
    expect(q.map((x) => [x.q, x.domains?.[0] ?? ""])).toEqual([
      ["EXPO 98 LISBOA pin", ""], ["EXPO 98 LISBOA pin colecionismo", ""], ["EXPO 98 LISBOA pin", "pinpics.com"], ["EXPO 98 LISBOA pin preço", "olx.pt"],
    ]);
    expect(q[3]!.domains).toEqual(["olx.pt", "custojusto.pt", "ebay.es", "todocoleccion.net", "ebay.com", "delcampe.net"]);
    expect(q.some((x) => x.domains?.includes("wikipedia.org"))).toBe(false);
    // English text: what it shows instead of a local query
    const en = readObservation({ category: "lanyard", text: [{ text: "RIO 2016", clear: true }], language: "English", logos: ["Rio 2016"], subjects: [{ name: "Rio 2016 Olympic Games", type: "event", basis: "observed" }] });
    expect(queriesFor(en).map((x) => [x.q, x.domains?.[0] ?? ""])).toEqual([['"RIO 2016" lanyard', ""], ["RIO 2016 lanyard", "colnect.com"], ["Rio 2016 Olympic Games lanyard", ""], ["RIO 2016 lanyard", "ebay.com"]]);
    // nothing legible or shown: only what the model suggested, and nothing in catalogues or marketplaces
    expect(queriesFor(readObservation({ category: "keychain", language: "English", local_query: "x y z", queries: ["blue keychain"] })).map((q) => q.q)).toEqual(["blue keychain"]);
  });

  it("picks the collector catalogues by the kind of item (1.9.0)", () => {
    expect(cataloguesFor("Enamel pin")).toEqual(["pinpics.com", "pintradingdb.com", "colnect.com", "lastdodo.nl"]);
    expect(cataloguesFor("commemorative coin")).toEqual(["numista.com", "colnect.com", "lastdodo.nl"]);
    expect(cataloguesFor("Definitive stamp")).toEqual(["colnect.com", "lastdodo.nl", "delcampe.net"]);
    expect(cataloguesFor("sugar packet")).toEqual(["colnect.com", "lastdodo.nl", "worthpoint.com"]);
  });

  it("verifies a background fact in looser words, never a number it doesn't give, and stays strict for the object", () => {
    const expo = src("S1", "https://en.wikipedia.org/wiki/Expo_98", 7, "The 1998 Lisbon World Exposition (Expo 98) ran from 22 May to 30 September 1998 and was visited by about 11 million people.");
    const r = checkClaims({ claims: [
      { claim: "Expo 98 in Lisbon welcomed about 11 million visitors in 1998.", about: "subject", sources: ["S1"] },           // paraphrase: 4 of 6 words
      { claim: "Expo 98 in Lisbon welcomed about 12 million visitors in 1998.", about: "subject", sources: ["S1"] },
      { claim: "This pin was sold at Expo 98 in Lisbon to 11 million visitors.", about: "object", sources: ["S1"] },
    ] }, [expo], o);
    expect(r.claims.map((c) => c.status)).toEqual(["verified", "unverified", "unverified"]);
    expect(r.claims[1]!.why).toBe("The source doesn't give 12.");
  });

  it("lets shops and listings count only when two different websites say the same, and says so", () => {
    const a = src("S1", "https://shop-a.example/p", 9, "Official Expo 98 Lisboa pin made by Acme in Portugal.");
    const b = src("S2", "https://www.ebay.com/itm/1", 9, "Vintage official Expo 98 Lisboa pin made by Acme in Portugal, enamel.");
    const c = src("S3", "https://shop-a.example/q", 9, "Official Expo 98 Lisboa pin made by Acme in Portugal.");
    const claim = { claim: "The official Expo 98 pin was made by Acme in Portugal.", about: "object", sources: ["S1"] };
    const two = checkClaims({ claims: [claim] }, [a, b], o).claims[0]!;
    expect(two).toMatchObject({ status: "verified", listings: true, sources: ["S1", "S2"] });
    expect(checkClaims({ claims: [claim] }, [a, c], o).claims[0]).toMatchObject({ status: "unverified", why: "Only shops, forums or unranked websites say this." });   // one website twice
  });

  it("reads prices in euros only, and catalogue numbers from the catalogue's address", () => {
    expect([euroCents("€ 4,50"), euroCents("4.50 EUR"), euroCents("1.200,00 €"), euroCents("€1,200.50"), euroCents("12 euros"), euroCents("$ 4.50"), euroCents("£3"), euroCents("€ 0"), euroCents("4,50")])
      .toEqual([450, 450, 120000, 120050, 1200, null, null, null, null]);
    expect(catalogueFromUrl("https://colnect.com/en/pins/item/412345-Expo_98")).toBe("Colnect 412345");
    expect(catalogueFromUrl("https://en.numista.com/catalogue/pieces1234.html")).toBe("Numista N# 1234");
    expect(catalogueFromUrl("https://colnect.com.evil.example/item/412345")).toBe("");
    expect(catalogueFromUrl("https://www.ebay.com/itm/412345")).toBe("");
  });

  it("takes a detail only from a page about this item that holds its words; value from a price guide or a sold listing", () => {
    const item = (x: object) => ({ same_item: true, item: { year: "", maker: "", series: "", catalogue: "", price: "", sold: false, rarity: "", ...x } });
    const colnect = src("S1", "https://colnect.com/en/pins/item/412345-Expo_98_Lisboa", 8, "Expo 98 Lisboa pin. Issued 1998 by Vista Alegre. Series: Expo 98 official. Value € 3,00. Rare.");
    const wiki = src("S2", "https://en.wikipedia.org/wiki/Expo_98", 7, "Expo 98 was held in Lisboa in 1998, designed by Acme.");                      // not about a pin
    const ebay = src("S3", "https://www.ebay.com/itm/9", 9, "Expo 98 Lisboa pin, sold for € 5,50. Made in 1997 by Vista Alegre.");
    const shop = src("S4", "https://shop.example/pin", 9, "Expo 98 Lisboa pin for € 9,00. Made in 1999.");
    const r = readDetails([
      { src: colnect, j: item({ year: "1998", maker: "Vista Alegre", series: "Expo 98 official", price: "€ 3,00", rarity: "rare", catalogue: "EX-98" }) },
      { src: wiki, j: item({ maker: "Acme", year: "1998" }) },
      { src: ebay, j: item({ year: "1997", maker: "Vista Alegre", price: "€ 5,50", sold: true }) },
      { src: shop, j: item({ year: "1999", price: "€ 9,00", maker: "Nobody" }) },
    ], o);
    expect(aboutThisItem(wiki, o)).toBe(false);
    expect(r.details).toEqual({
      year: { value: "1998", sources: ["S1"] },                                          // the catalogue; 1997 and 1999 from single listings don't count
      maker: { value: "Vista Alegre", sources: ["S1", "S3"] },
      series: { value: "Expo 98 official", sources: ["S1"] },
      catalogue: { value: "Colnect 412345", sources: ["S1"], url: colnect.url },         // "EX-98" isn't on the page: the address gives the number
      rarity: { value: "rare", sources: ["S1"] },
      value: { lowCents: 300, highCents: 550, avgCents: 425, n: 2, sources: ["S1", "S3"], asking: false, converted: [], rateDate: "" },   // the average
    });
    expect(r.prices).toEqual([{ text: "€ 9,00", source: "S4" }]);                      // an asking price: shown, not used
    expect(r.similar.map((x) => x.url)).toEqual([colnect.url, ebay.url, shop.url]);
    expect(r.disagreements).toEqual([]);
    // two ranked sources with different years: a disagreement, and the better-supported one wins
    const museum = src("S5", "https://museu.example.pt/pin", 2, "Expo 98 Lisboa pin, made in 1997.");
    const d = readDetails([{ src: colnect, j: item({ year: "1998" }) }, { src: museum, j: item({ year: "1997" }) }], o);
    expect(d.details.year).toEqual({ value: "1997", sources: ["S5"] });
    expect(d.disagreements[0]!.about).toBe("Year: 1997 [S5] / 1998 [S1]");
    // a model that says "same item" about a page that isn't (or gives nothing usable) adds nothing
    expect(readDetails([{ src: wiki, j: item({ year: "1998" }) }, { src: colnect, j: null }], o).details).toEqual({ catalogue: { value: "Colnect 412345", sources: ["S1"], url: colnect.url } });
  });

  it("writes the description in three parts, each tidied, and takes a single text too", () => {
    expect(descriptionOf({ what: "An Expo 98 pin.", represents: "Expo 98 was held in Lisboa in 1998. See https://x.example.", details: "Made in 1950 of enamel. It is round." }, "Expo 98 Lisboa 1998"))
      .toBe("An Expo 98 pin.\n\nExpo 98 was held in Lisboa in 1998.\n\nIt is round.");
    expect(descriptionOf("A round pin.", "")).toBe("A round pin.");
    expect(descriptionOf({ what: 5, represents: null }, "")).toBe("");
  });
});

describe("the report and the subjects (1.5.1)", () => {
  const o = readObservation({ category: "lanyard", text: [{ text: "THE LAST SHIP BY STING THE MUSICAL", clear: true }],
    subjects: [{ name: "The Last Ship", type: "brand", basis: "observed" }, { name: "Sting", type: "person", basis: "observed" }, { name: "Acme", type: "brand", basis: "interpreted" }] });   // a guess: left out (1.9.0)
  const src = (id: string, url: string, tier: number, text: string): Source => ({ id, url, title: id, tier, kind: "", excerpt: text, full: text });

  it("calls a musical, film or book a work, not a brand, and knows people", () => {
    expect(o.subjects.map((x) => [x.name, x.type])).toEqual([["The Last Ship", "work"], ["Sting", "person"]]);
    expect(sourceTier("https://www.thelastshipmusical.com/", o.subjects).tier).toBe(5);       // the show's own website
  });

  it("doesn't count the item's own text said back as a fact", () => {
    const pages = [src("S1", "https://a.example/x", 7, "THE LAST SHIP BY STING THE MUSICAL. Tickets on sale."), src("S2", "https://b.example/y", 7, "The Last Ship is a musical with music and lyrics by Sting, first staged in Chicago in 2014.")];
    const r = checkClaims({ claims: [
      { claim: "THE LAST SHIP BY STING THE MUSICAL.", about: "subject", sources: ["S1"] },
      { claim: "The Last Ship is a musical with music and lyrics by Sting.", about: "subject", sources: ["S2"] },
    ] }, pages, o);
    expect(r.claims.map((c) => [c.status, c.why])).toEqual([["unverified", "It only repeats the text on the item."], ["verified", ""]]);
  });

  it("lists every field, also when nothing was seen or found", () => {
    const none = { level: "unverified" as const, why: "x", parts: [] };
    const base = { searched: true, queries: [], sources: [], claims: [], disagreements: [], visual: none, historical: none, provenance: none, details: {}, prices: [], similar: [] };
    const rep = reportOf(readObservation({ category: "pin" }), base, "");
    for (const f of ["Inscriptions", "Dates printed", "Marks and small print", "Numbers", "Logos", "Colours", "Materials", "Features", "Language of the text", "Country shown", "Shown on the item", "Research identification"])
      expect(rep).toContain(`**${f}:** —`);
    for (const f of ["Year or period", "Maker or issuer", "Series or edition", "Catalogue reference", "Rarity", "Value"]) expect(rep).toContain(`- **${f}:** Unknown`);
    expect(rep).not.toContain("Possible interpretation");
    expect(rep).toContain("## Layer 2: subject history");
    expect(rep).toContain("## Layer 3: verified object connection");
    expect(reportOf(readObservation({ category: "pin" }), { ...base, searched: false }, "")).toContain("- **Year or period:** Unknown (not researched)");
  });
});

describe("object provenance (1.5.3): pages about the item get read, checked details count, local marketplaces", () => {
  const o = readObservation({ category: "pin", text: [{ text: "EXPO 98", clear: true }, { text: "LISBOA", clear: true }], language: "Portuguese", country: "Portugal",
    subjects: [{ name: "Expo 98", type: "event", basis: "observed" }] });
  const r = (url: string, tier: number, order: number, item = false, title = "") => ({ url, title, snippet: "", content: "", order, item, tier });

  it("keeps places for catalogue and listing pages, even when better-ranked pages about the subject fill the list", () => {
    const subject = Array.from({ length: 10 }, (_, i) => r(`https://site${i}.org/expo`, 7, i));
    const items = [r("https://colnect.com/en/pins/1", 8, 20, true), r("https://www.ebay.de/itm/2", 9, 21, true), r("https://olx.pt/d/3", 9, 22, true),
      r("https://shop.example/expo-98-lisboa-pin", 9, 23, false, "EXPO 98 LISBOA pin"), r("https://blog.example/x", 9, 24)];
    const picked = pickSources([...subject, ...items], o).map((x) => x.url);
    // 4 pages in all (1.10.1, a page read is about a minute on a CPU): 3 about the item, the best other one
    expect(picked).toHaveLength(4);
    expect(picked).toEqual(expect.arrayContaining(["https://colnect.com/en/pins/1", "https://www.ebay.de/itm/2", "https://olx.pt/d/3", "https://site0.org/expo"]));
    expect(picked).not.toContain("https://blog.example/x");
    // at most 2 pages of one website
    const shop = Array.from({ length: 5 }, (_, i) => r(`https://www.ebay.de/itm/${i}`, 9, i, true));
    expect(pickSources(shop, o)).toHaveLength(2);
  });

  it("counts the item's checked details towards provenance", () => {
    const s = (id: string, url: string, tier: number): Source => ({ id, url, title: id, tier, kind: "", excerpt: "", full: "" });
    const sources = [s("S1", "https://colnect.com/en/pins/1", 8), s("S2", "https://www.ebay.de/itm/2", 9), s("S3", "https://expo98.pt/", 5)];
    expect(rateProvenance([], sources, true, "", {}).level).toBe("unverified");
    expect(rateProvenance([], sources, true, "", { year: { value: "1998", sources: ["S2"] } }).level).toBe("low");
    const cat = rateProvenance([], sources, true, "", { catalogue: { value: "Colnect 1", sources: ["S1"], url: "" }, year: { value: "1998", sources: ["S1"] } });
    expect(cat.level).toBe("medium");
    expect(cat.why).toBe("2 details of this item (year, maker, series or catalogue number) checked on 1 website.");
    expect(rateProvenance([], sources, true, "", { maker: { value: "X", sources: ["S3"] }, year: { value: "1998", sources: ["S1", "S2"] } }).level).toBe("high");
  });

  it("picks local marketplaces by the country shown, else by the language of the text", () => {
    expect(localMarkets("Portugal", "")).toContain("olx.pt");
    expect(localMarkets("", "Japanese")).toContain("auctions.yahoo.co.jp");
    expect(localMarkets("Brazil", "Portuguese")).toContain("mercadolivre.com.br");
    expect(localMarkets("", "English")).toEqual([]);
    expect(localMarkets("Atlantis", "")).toEqual([]);
    expect(["www.ebay.co.uk", "ebay.com.au", "olx.pt", "www.leboncoin.fr", "auctions.yahoo.co.jp"].every(isListingHost)).toBe(true);
    expect(["colnect.com", "numista.com", "en.wikipedia.org", "ebay"].some(isListingHost)).toBe(false);
  });
});

describe("an item that only shows a date (1.5.4): no made-up identity, history or provenance", () => {
  // the owner's pin: a green character and "2013"; the run found Wikipedia's "2013" and other 2013 pins
  const o = readObservation({ category: "enamel pin", text: [{ text: "2013", clear: true }], logos: ["2013"], colours: ["green", "red"],
    subjects: [{ name: "2013", type: "event", basis: "observed" }], queries: ["2013 enamel pin green character"] });
  const src = (id: string, url: string, tier: number, text: string, title = id): Source => ({ id, url, title, tier, kind: "", excerpt: text, full: text });
  const wiki = src("S1", "https://en.wikipedia.org/wiki/2013", 7, "2013 was the first year since 1987 to contain four different digits. Edward Snowden leaked NSA documents in 2013.");
  const pokemon = src("S2", "https://www.ebay.com/itm/1", 9, "Pokemon TCG Vancouver Pikachu 2013 enamel pin official, made by Pin Museum. Sold for EUR 9.", "Pokemon 2013 Enamel Pin");
  const museum = src("S3", "https://pinmuseum.org/2013", 8, "2013 enamel pin by Pin Museum, 2013.");

  it("a date or number alone is no subject, no logo and doesn't identify the item", () => {
    expect(o.subjects).toEqual([]);
    expect(o.logos).toEqual([]);
    expect(identifiable(o)).toBe(false);
    expect(rateVisual(o)).toMatchObject({ level: "low", why: "enamel pin: only a date or a number is legible, and no logo or named subject." });
  });

  it("doesn't search catalogues, listings or Wikipedia for it, and no page is about this item", () => {
    expect(queriesFor(o).filter((q) => q.domains)).toEqual([]);
    expect([wiki, pokemon, museum].some((s) => aboutThisItem(s, o))).toBe(false);
    const read = [pokemon, museum].map((s) => ({ src: s, j: { same_item: true, item: { year: "2013", maker: "Pin Museum", price: "EUR 9", sold: true } } }));
    expect(readDetails(read, o)).toMatchObject({ details: {}, similar: [] });
  });

  it("checks no history for it, and says why", () => {
    const r = checkClaims({ claims: [{ claim: "Edward Snowden leaked NSA documents in 2013.", about: "subject", sources: ["S1"], quote: "Edward Snowden leaked NSA documents in 2013." }] }, [wiki], o);
    expect(r.claims[0]).toMatchObject({ status: "unverified", why: "Nothing on the item names what it shows, so this can't be about it." });
    expect(rateHistory(r.claims, [wiki], 0, true, "", identifiable(o)).level).toBe("unverified");
  });

  it("still identifies items with words on them", () => {
    expect(identifiable(readObservation({ category: "pin", text: [{ text: "EXPO 98", clear: true }] }))).toBe(true);
    expect(identifiable(readObservation({ category: "pin", logos: ["Coca-Cola"] }))).toBe(true);
  });
});

describe("prices in any currency and an average value (1.5.10)", () => {
  const rates = { date: "2026-12-11", perEuro: { USD: 1.05, JPY: 160, GBP: 0.84 } };
  const src = (id: string, url: string, tier: number, text: string): Source => ({ id, url, title: id, tier, kind: "", excerpt: text, full: text });
  const o = readObservation({ category: "pin", text: [{ text: "EXPO 98", clear: true }, { text: "LISBOA", clear: true }], logos: ["Gil"], language: "Portuguese",
    subjects: [{ name: "Expo 98", type: "event", basis: "observed" }], country: "Portugal" });
  it("reads the currency and up to two amounts, and converts at the ECB rate", () => {
    expect(readPrice("$12.90 to $16.90")).toEqual({ currency: "USD", amounts: [1290, 1690] });
    expect(readPrice("US$ 1,200.50")).toEqual({ currency: "USD", amounts: [120050] });
    expect(readPrice("€ 4,50")).toEqual({ currency: "EUR", amounts: [450] });
    expect(readPrice("1.500 JPY")).toEqual({ currency: "JPY", amounts: [150000] });
    expect(readPrice("£3")).toEqual({ currency: "GBP", amounts: [300] });
    expect(readPrice("12,50")).toBeNull();                                               // no currency: not a price we can use
    expect(readPrice("R$ 30,00")?.currency).toBe("BRL");
    expect(toEuroCents(1050, "USD", rates)).toBe(1000);
    expect(toEuroCents(1050, "USD", null)).toBeNull();                                   // no rates: not converted
    expect(toEuroCents(450, "EUR", null)).toBe(450);
    expect(toEuroCents(100, "XYZ", rates)).toBeNull();
  });
  it("parses only the ECB's rates file", () => {
    expect(parseRates(ECB_XML)).toEqual({ date: "2026-12-11", perEuro: { USD: 1.05, JPY: 160, GBP: 0.84 } });
    expect(parseRates("<html>not the rates</html>")).toBeNull();
  });
  it("fetches the rates from the ECB's fixed address only, and keeps working without them", async () => {
    resetRates();
    const asked: string[] = [];
    const down: typeof fetch = async (u) => { asked.push(String(u)); throw new TypeError("fetch failed"); };
    expect((await euroRates(down))?.date).toBe("approximate");                         // 1.18.4: approximate rates, the report says so
    expect(asked).toEqual([ECB_RATES]);
    const up: typeof fetch = async (u, init) => { asked.push(String(u)); expect(init?.redirect).toBe("error"); return new Response(ECB_XML, { status: 200 }); };
    expect((await euroRates(up))?.date).toBe("2026-12-11");
    expect((await euroRates(down))?.date).toBe("2026-12-11");                           // cached: no new fetch
    expect(asked).toEqual([ECB_RATES, ECB_RATES]);
    resetRates();
  });
  it("averages asking prices from pages about this item when nothing sold, converted to euros; a year from one shop is filled but not counted", () => {
    const item = (x: object) => ({ same_item: true, item: { year: "", maker: "", series: "", catalogue: "", price: "", sold: false, rarity: "", ...x } });
    const a = src("S1", "https://shop-a.example/pin", 9, "Expo 98 Lisboa pin. Released 1998. Price $12.90 to $16.90.");
    const b = src("S2", "https://shop-b.example/pin", 9, "Expo 98 Lisboa pin for € 14,00.");
    const c = src("S3", "https://shop-c.example/pin", 9, "Expo 98 Lisboa pin for € 400,00.");             // far from the others
    const r = readDetails([
      { src: a, j: item({ price: "$12.90 to $16.90", year: "1998" }) },
      { src: b, j: item({ price: "€ 14,00" }) },
      { src: c, j: item({ price: "€ 400,00" }) },
    ], o, rates);
    expect(r.details.value).toEqual({ lowCents: 1229, highCents: 1610, avgCents: 1413, n: 3, sources: ["S1", "S2"], asking: true, converted: ["USD"], rateDate: "2026-12-11" });
    expect(r.prices).toEqual([{ text: "€ 400,00", source: "S3" }]);
    expect(r.details.year).toEqual({ value: "1998", sources: ["S1"], oneSite: true });
    expect(rateProvenance([], [a, b, c], true, "", r.details).level).toBe("unverified");     // one shop's year isn't provenance
    const report = reportOf(o, { searched: true, queries: [], sources: [a, b, c], claims: [], disagreements: [], visual: rateVisual(o), historical: rateVisual(o), provenance: rateVisual(o), details: r.details, prices: r.prices, similar: [] }, "");
    expect(report).toContain("- **Value:** € 14,13 on average (3 prices, € 12,29 to € 16,10) [S1, S2] (asking prices in shops and listings) (converted from USD at the European Central Bank rate of 2026-12-11)");
    expect(report).toContain("**Other prices seen (not counted in the value):** € 400,00 [S3]");
    expect(report).toContain("- **Year or period:** 1998 [S1] (one shop or listing only, not verified)");
    // without rates, the dollar prices stay out of the value and are shown
    const none = readDetails([{ src: a, j: item({ price: "$12.90 to $16.90" }) }, { src: b, j: item({ price: "€ 14,00" }) }], o, null);
    expect(none.details.value).toMatchObject({ avgCents: 1400, n: 1, converted: [] });
    expect(none.prices).toEqual([{ text: "$12.90 to $16.90", source: "S1" }]);
  });
});

describe("1.5.12: Portugal's words, provenance only when documented, a collector database's page as the catalogue link", () => {
  it("uses Portugal's words for a small model's Brazilian ones, whole words only", () => {
    expect(portugalWords("Pin do filme? Não: da Película A Bela e o Monstro; películas da Disney, equipe, celular.")).toBe("Pin do filme? Não: da Filme A Bela e o Monstro; filmes da Disney, equipa, telemóvel.");
    expect(portugalWords("telas")).toBe("telas");
  });
  it("leaves object provenance out of the report when nothing documents it", () => {
    const o = readObservation({ category: "pin", text: [{ text: "Disney Collection", clear: true }] });
    const base = { searched: true, queries: [], sources: [], claims: [], disagreements: [], details: {}, prices: [], similar: [], visual: rateVisual(o), historical: rateVisual(o) };
    expect(reportOf(o, { ...base, provenance: rateProvenance([], [], true) }, "")).not.toContain("Object provenance");
    expect(reportOf(o, { ...base, provenance: { level: "medium", why: "x", parts: [] } }, "")).toContain("- **Object provenance: MEDIUM** – x");
  });
  it("gives no catalogue reference without its number (1.10.2), but still reads the page's details", () => {
    const o = readObservation({ category: "pin", text: [{ text: "Beauty and the Beast", clear: true }] });
    const s: Source = { id: "S1", url: "https://pinpics.com/pin/beauty-and-the-beast-family", title: "", tier: 8, kind: "", excerpt: "Beauty and the Beast family pin. Release date 2021.", full: "Beauty and the Beast family pin. Release date 2021." };
    const r = readDetails([{ src: s, j: { same_item: true, item: { year: "2021" } } }], o);
    expect(r.details.catalogue).toBeUndefined();                                          // "PinPics" alone told nothing
    expect(r.similar.map((x) => x.url)).toContain(s.url);                                  // the page stays as a similar item
    expect(r.details.year).toEqual({ value: "2021", sources: ["S1"] });
  });
});

describe("wording (1.10.2)", () => {
  it("writes Portugal's word for an enamel pin and British spelling", async () => {
    const { britishWords } = await import("../server/src/ai/research/pipeline.js");
    expect(portugalWords("É um pin de medalha dourado. Dois pins de medalha.")).toBe("É um pin esmaltado dourado. Dois pins esmaltados.");
    expect(britishWords("An enamel pin with a gold-colored crown, gray center and Color print.")).toBe("An enamel pin with a gold-coloured crown, grey centre and Colour print.");
  });
});
