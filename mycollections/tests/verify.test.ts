import { describe, expect, it } from "vitest";
import { checkParts, namesIn, sentencesOf, unsupported, type Evidence } from "../server/src/ai/research/verify.js";
import { countryConflict, lensBacked, namesItem, readObservation, reportOf, type Source } from "../server/src/ai/research/pipeline.js";

// the owner's Spanish Correos pin (1.11.0): what the photo model saw, and nothing verified on the web
const pin: Evidence = { seen: "Spain Correos enamel pin CORREOS gold crown red yellow enamel metal butterfly clutch", objectFacts: [], subjectFacts: [], backSeen: false, country: "spain" };

describe("sentence-level check of the descriptions (1.11.0)", () => {
  it("keeps what the photo shows", () => {
    expect(unsupported("An enamel pin with the inscription “CORREOS” under a gold crown.", pin, "en")).toBe("");
    expect(unsupported("It is red and yellow, on a metal base.", pin, "en")).toBe("");
    expect(unsupported("Pin esmaltado com a inscrição “CORREOS” sob uma coroa dourada.", pin, "pt")).toBe("");
  });
  it("drops a name, a country or a number that nothing gives", () => {
    expect(unsupported("It was made for the Royal Mint.", pin, "en")).toMatch(/^It names “Royal”/);
    expect(unsupported("A souvenir of Russia's postal history.", pin, "en")).toBe("It names a country that no fact or the photo gives.");
    expect(unsupported("Um recuerdo da história postal da Rússia.", pin, "pt")).toBe("It names a country that no fact or the photo gives.");
    expect(unsupported("Issued in 2013.", pin, "en")).toBe("It gives 2013, which no fact holds.");
    // the item's own country is fine, in either language
    expect(unsupported("A pin from Spain.", pin, "en")).toBe("");
    expect(unsupported("Um pin de Espanha.", pin, "pt")).toBe("");
  });
  it("drops official status, meaning and the back without a fact behind them", () => {
    expect(unsupported("It is an official pin of the Spanish postal service.", pin, "en")).toMatch(/official/);
    expect(unsupported("É um pin oficial dos Correos.", pin, "pt")).toMatch(/official/);
    expect(unsupported("The crown symbolises the Spanish monarchy.", pin, "en")).toMatch(/means or commemorates/);
    expect(unsupported("A coroa simboliza a monarquia.", pin, "pt")).toMatch(/means or commemorates/);
    expect(unsupported("On the back there is a butterfly clutch.", pin, "en")).toBe("It describes the back, and no photo shows the back.");
    expect(unsupported("No verso tem um fecho de borboleta.", pin, "pt")).toBe("It describes the back, and no photo shows the back.");
  });
  it("keeps them when a fact from a page about this item says so", () => {
    const backed: Evidence = { ...pin, objectFacts: ["It was made or issued by Correos.", "This Correos pin was issued for postal staff."], subjectFacts: ["Correos is the state postal service of Spain."], backSeen: true,
      seen: `${pin.seen} back: butterfly clutch` };
    expect(unsupported("It was issued by Correos for postal staff.", backed, "en")).toBe("");
    expect(unsupported("On the back there is a butterfly clutch.", backed, "en")).toBe("");
    expect(unsupported("Correos is the state postal service.", backed, "en")).toBe("");
  });
  it("drops the Portuguese sentence that goes with a dropped English one", () => {
    const r = checkParts(
      { what: "An enamel pin with the inscription “CORREOS”. It commemorates the history of the Russian post.", details: "It is red and yellow." },
      { what: "Pin esmaltado com a inscrição “CORREOS”. Comemora a história dos correios.", details: "É vermelho e amarelo." }, pin);
    expect(r.en.what).toBe("An enamel pin with the inscription “CORREOS”.");
    expect(r.pt.what).toBe("Pin esmaltado com a inscrição “CORREOS”.");
    expect(r.en.details).toBe("It is red and yellow.");
    expect(r.dropped.map((d) => d.lang)).toEqual(["en", "pt"]);
  });
  it("finds names past the first word, and whole sentences", () => {
    expect(namesIn("The pin shows the CORREOS crown and Lisbon.")).toEqual(["CORREOS", "Lisbon"]);
    expect(namesIn("Correos pin.")).toEqual([]);
    expect(sentencesOf("One. Two “three.” Four")).toEqual(["One.", "Two “three.”", "Four"]);
  });
});

describe("names and look-alikes (1.11.0)", () => {
  const o = readObservation({ category: "enamel pin", text: [{ text: "CORREOS", clear: true }] });
  const src = (id: string, url: string, full: string): Source => ({ id, url, title: "", tier: 9, kind: "Other website", full, excerpt: full });
  it("a name must share a word with the item", () => {
    expect(namesItem("Correos enamel pin", o)).toBe(true);
    expect(namesItem("PIN \"ИСТОРИЯ ПОЧТЫ РОССИИ\" (HISTORIA DEL CORREO DE RUSIA)", o)).toBe(false);
  });
  it("Google Lens' guess counts only when a page about the item (not Lens' own) names it", () => {
    o.lens = { guess: "Correos crown pin", entities: [], pages: [{ url: "https://lens.example/1", title: "x", price: "" }] };
    expect(lensBacked(o, [src("S1", "https://lens.example/1", "Correos crown pin enamel pin")])).toBe(false);
    expect(lensBacked(o, [src("S2", "https://shop.example/2", "Correos crown pin, enamel pin")])).toBe(true);
    expect(lensBacked(o, [src("S3", "https://shop.example/3", "Disney enamel pin")])).toBe(false);
  });
  it("the photo's country is Unknown when only another country is named by the pages about the item", () => {
    const p = readObservation({ category: "enamel pin", country: "Russia", text: [{ text: "CORREOS", clear: true }] });
    expect(countryConflict(p, ["Pin Correos España, corona", "Correos pin – Spain"])).toBe("the photo says russia, the image search or the pages say spain");
    expect(countryConflict(p, ["Pin Correos Rusia", "Correos pin – Spain"])).toBe("");                 // one agrees
    expect(countryConflict(p, ["Disney pin from Spain"])).toBe("");                                    // not about the item
    expect(countryConflict(readObservation({ category: "pin", text: [{ text: "CORREOS", clear: true }] }), ["Correos Spain"])).toBe("");   // no country read
  });
  it("the report lists what was removed and why, and an Unknown country", () => {
    const r = reportOf(o, { searched: false, queries: [], sources: [], claims: [], disagreements: [], visual: { level: "low", why: "", parts: [] }, historical: { level: "unverified", why: "", parts: [] }, provenance: { level: "unverified", why: "", parts: [] }, details: {}, prices: [], similar: [] }, "",
      { dropped: [{ sentence: "It is official.", lang: "en", why: "It says who made, issued or licensed it, or that it is official, and no page about this item says so." }], countryNote: "the photo says russia" });
    expect(r).toContain("## Removed from the description\n- (EN) “It is official.” – It says who made");
    expect(r).toContain("**Country shown:** Unknown (the photo, the image search and the pages disagree)");
  });
});
