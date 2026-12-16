import { describe, expect, it } from "vitest";
import { readDetails, readObservation, relevance, type Source } from "../server/src/ai/research/pipeline.js";
import { britishWords } from "../server/src/ai/research/pipeline.js";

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
