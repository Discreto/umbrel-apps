import { describe, expect, it } from "vitest";
import { applyIssuer, hostElsewhere, readObservation, readSynthesis, reportOf, marketsFor, rateVisual, relevance, searchLanguage, type Source } from "../server/src/ai/research/pipeline.js";
import { issuerOf } from "../server/src/ai/research/issuers.js";
import { reportLinePt } from "../web/src/lib/report-pt.js";

// 1.20.3: the Vomar "MEXICO" pin of 18 Dec, as the photo step read it
const mexico = () => readObservation({ category: "enamel pin", name: "MEXICO Vomar pin", summary: "A football shirt pin.", language: "English", country: "Mexico",
  text: [{ text: "MEXICO", clear: true }, { text: "Vomar", clear: true }, { text: "WK shirts", clear: true }], logos: ["Mexico football federation crest"] });

describe("issuer's country, not the motif's (1.20.3)", () => {
  it("knows a local issuer by its name on the item, as a whole word with a capital", () => {
    expect(issuerOf(["MEXICO", "Vomar"])).toMatchObject({ name: "Vomar", country: "netherlands", language: "Dutch" });
    expect(issuerOf(["VOMAR WK 2010"])?.name).toBe("Vomar");
    expect(issuerOf(["Pingo Doce Mundial"])?.country).toBe("portugal");
    expect(issuerOf(["o continente africano"])).toBeNull();                        // a word in a sentence, not the chain
    expect(issuerOf(["Vomarket"])).toBeNull();
    expect(issuerOf(["Shell", "Lidl"])).toBeNull();                                 // chains of many countries: the photo's reading stands
  });

  it("turns the photo's Mexico into the motif and searches as a Dutch item (marktplaats.nl kept)", () => {
    const o = mexico();
    expect(hostElsewhere("https://www.marktplaats.nl/q/vomar+voetbal", o)).toBe(true);   // the 1.20.2 drop
    applyIssuer(o);
    expect(o).toMatchObject({ country: "Netherlands", motifCountry: "Mexico", language: "English", issuer: { name: "Vomar" } });
    expect(searchLanguage(o)).toBe("dutch");                                                 // searched as a Dutch item; the text's language stays as read (1.25.0)
    expect(hostElsewhere("https://www.marktplaats.nl/q/vomar+voetbal", o)).toBe(false);
    expect(hostElsewhere("https://www.lastdodo.nl/nl/areas/1134457-vomar-wk-2010-shirts", o)).toBe(false);
    expect(hostElsewhere("https://www.etsy.com/mx/market/vomar", o)).toBe(false);
    expect(hostElsewhere("https://www.olx.pt/d/anuncio/pin", o)).toBe(true);          // still another country
    expect(marketsFor(o)).toContain("marktplaats.nl");
    expect(marketsFor(o).some((d) => d.includes("mercadolibre"))).toBe(false);
    // a page naming the motif's country is fine: MEXICO is written on the pin
    const src: Source = { id: "S1", url: "https://www.lastdodo.nl/nl/items/1", title: "Vomar WK 2010 shirts Mexico", tier: 8, kind: "", excerpt: "Speldje Vomar WK 2010 Mexico", full: "Speldje Vomar WK 2010 Mexico" };
    expect(relevance(src, o).why).not.toMatch(/another country/);
  });

  it("never drops the issuer's websites, even when the owner kept another country", () => {
    const o = mexico();
    applyIssuer(o);
    o.country = "Mexico";                                                            // the owner's choice in the check step
    expect(hostElsewhere("https://www.marktplaats.nl/v/123", o)).toBe(false);
  });

  it("keeps the owner's own country when it isn't the motif", () => {
    const o = mexico();
    o.country = "Belgium";                                                           // typed by the owner in the form
    applyIssuer(o, "Mexico");
    expect(o.country).toBe("Belgium");
    expect(o.issuer).toBeUndefined();
  });

  it("leaves items without a known issuer as read", () => {
    const o = readObservation({ category: "enamel pin", language: "Portuguese", country: "Portugal", text: [{ text: "PORTUGAL", clear: true }, { text: "FPF", clear: true }] });
    applyIssuer(o);
    expect(o).toMatchObject({ country: "Portugal", language: "Portuguese" });
    expect(o.motifCountry).toBeUndefined();
    const t = readObservation({ category: "pin", language: "English", country: "France", text: [{ text: "FRANCE", clear: true }] });
    applyIssuer(t);
    expect(t).toMatchObject({ country: "France", language: "English" });
    expect(t.issuer).toBeUndefined();
  });

  it("says so in the report, in English and Portuguese", () => {
    const o = mexico();
    applyIssuer(o);
    const en = reportOf(o, { searched: true, queries: [], sources: [], claims: [], disagreements: [], visual: rateVisual(o), historical: rateVisual(o), provenance: rateVisual(o), details: {}, prices: [], similar: [] }, "");
    expect(en).toContain("**Country shown:** Netherlands (the issuer, Vomar)");
    expect(en).toContain("**Country on the motif:** Mexico");
    expect(en).toContain("**Language of the text:** English");
    const pt = en.split("\n").map((l) => reportLinePt(l)).join("\n");
    expect(pt).toContain("(do emissor, Vomar)");
    expect(pt).toContain("País no motivo");
    expect(pt).toContain("**Língua do texto:** ");
  });

  it("rejects a SYNTH country that is only the motif's", () => {
    const o = mexico();
    applyIssuer(o);
    const results = [{ id: "R1", url: "https://www.lastdodo.nl/nl/areas/1134457-vomar-wk-2010-shirts", title: "Vomar WK 2010 shirts", text: "Vomar WK 2010 shirts speldjes Mexico. 32 items." }];
    const r = readSynthesis({ relevant: ["R1"], ignored: [], identity: "", facts: [], prices: [],
      fields: { country: { value: "Mexico", sources: ["R1"] }, maker: { value: "Vomar", sources: ["R1"] } } }, results, o, null);
    expect(r.country).toBe("");
    expect(r.log.find((l) => l.field === "country")).toMatchObject({ kept: false });
  });
});

describe("catalogue references, not counts (1.20.3)", () => {
  const o = mexico();
  applyIssuer(o);
  const area = { id: "R1", url: "https://www.lastdodo.nl/nl/areas/1134457-vomar-wk-2010-shirts", title: "Vomar WK 2010 shirts", text: "Vomar WK 2010 shirts speldjes. 32 items. Mexico, Frankrijk." };
  const item = { id: "R2", url: "https://www.lastdodo.nl/nl/items/8234567-vomar-wk-2010-mexico", title: "Vomar WK 2010 shirts Mexico", text: "Speldje Vomar WK 2010 Mexico. Catalogusnummer 8234567." };
  const syn = (value: string, sources: string[]) => readSynthesis({ relevant: ["R1", "R2"], ignored: [], identity: "", facts: [], prices: [],
    fields: { catalogue: { value, sources } } }, [area, item], o, null);

  it("never keeps an area's item count or an area page's number", () => {
    const a = syn("LastDodo 32 items", ["R1"]);
    expect(a.details.catalogue).toBeUndefined();
    expect(a.log.find((l) => l.field === "catalogue")).toMatchObject({ kept: false, why: "a count of items, not one item's catalogue reference" });
    expect(syn("LastDodo 1134457", ["R1"]).details.catalogue).toBeUndefined();          // the area's own number
  });

  it("keeps one item's own reference", () => {
    expect(syn("LastDodo 8234567", ["R2"]).details.catalogue?.value).toBe("LastDodo 8234567");
  });
});

describe("1.20.5: names, countries and directories", () => {
  it("never takes a bare country or one word as the item's name", async () => {
    const { thinName } = await import("../server/src/ai/research/pipeline.js");
    expect(thinName("Mexico")).toBe(true);
    expect(thinName("South Africa")).toBe(true);
    expect(thinName("Zuid-Afrika")).toBe(true);
    expect(thinName("Vomar WK 2010 shirts Mexico")).toBe(false);
    expect(thinName("Delta Cafés lanyard")).toBe(false);
    const o = mexico(); applyIssuer(o);
    const r = readSynthesis({ relevant: ["R1"], ignored: [], identity: "Mexico", facts: [], prices: [], fields: {} },
      [{ id: "R1", url: "https://www.lastdodo.nl/nl/items/1", title: "Vomar WK 2010 Mexico", text: "Vomar WK 2010 shirts Mexico speldje" }], o, null);
    expect(r.identity).toBe("");
  });

  it("knows Cuba, Uruguay and the other World Cup countries", async () => {
    const { countryOf, countriesIn } = await import("../server/src/ai/research/countries.js");
    expect(countryOf("Cuba")).toBe("cuba");
    expect(countryOf("URUGUAY")).toBe("uruguay");
    expect(countryOf("Kroatië")).toBe("croatia");
    expect(countriesIn("a tropical island").size).toBe(0);                       // not Iceland
  });

  it("leaves company-data directories out of the results", async () => {
    const { DIRECTORY_HOST } = await import("../server/src/ai/research/pipeline.js");
    for (const h of ["www.zoominfo.com", "www.ampliz.com", "rocketreach.co", "m.yelp.com", "www.talio.ai"]) expect(DIRECTORY_HOST.test(h)).toBe(true);
    for (const h of ["www.olx.pt", "www.lastdodo.nl", "delta-cafes.pt", "en.wikipedia.org"]) expect(DIRECTORY_HOST.test(h)).toBe(false);
  });
});
