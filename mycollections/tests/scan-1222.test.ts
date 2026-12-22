import { describe, expect, it } from "vitest";
import { fallbackIdentity, generalPage, readObservation, readSynthesis, reportOf, siteless, specsOfPhoto, titleFor, withoutSources, writtenOn, type Details } from "../server/src/ai/research/pipeline.js";
import { reportLinePt } from "../web/src/lib/report-pt.js";

const rating = { level: "LOW" as const, why: "x" };
const research = (extra: Record<string, unknown> = {}) => ({ searched: true, queries: ["Segafredo DECA Crèm – 3 results"], sources: [], claims: [], disagreements: [], visual: rating, historical: rating, provenance: rating, details: {}, prices: [], similar: [], ...extra });
const segafredo = (extra: Record<string, unknown> = {}) => readObservation({ category: "sugar packet", country: "Portugal", text: [{ text: "Segafredo", clear: true }, { text: "DECA Crèm", clear: true }], logos: ["Segafredo Zanetti"], ...extra });

describe("source gating (1.22.1)", () => {
  it("tells blogs and news articles from pages about the item", () => {
    expect(generalPage("https://coffeelover.blogspot.com/2019/05/segafredo-history.html")).toMatch(/blog post or news article/);
    expect(generalPage("https://www.publico.pt/2020/01/02/economia/segafredo")).toMatch(/blog post or news article/);
    expect(generalPage("https://www.example.com/blog/the-best-sugar-packets")).toMatch(/blog post or news article/);
    expect(generalPage("https://www.ebay.com/itm/156608822950")).toBe("");
  });

  it("never fills the maker or series from a page that doesn't name the item", () => {
    const o = segafredo();
    const results = [
      { id: "R1", url: "https://www.coffee-world.example/history-of-espresso", title: "The history of espresso in Italy", text: "Lavazza and Illy shaped espresso; the Massimo Zanetti group grew fast" },
      { id: "R2", url: "https://www.olx.pt/d/anuncio/pacote-segafredo-deca-crem", title: "Pacote açúcar Segafredo DECA Crèm", text: "Pacote de açúcar Segafredo DECA Crèm, 0,30 €" },
    ];
    const r = readSynthesis({ relevant: ["R1", "R2"], fields: { maker: { value: "Massimo Zanetti Beverage Group", sources: ["R1"] }, series: { value: "Espresso history", sources: ["R1"] } },
      prices: [{ text: "0,30 €", source: "R2", pack: "", sold: false, exact: true }] }, results, o, null);
    expect(r.details.maker).toBeUndefined();
    expect(r.details.series).toBeUndefined();
    expect(r.log).toContainEqual(expect.objectContaining({ field: "maker", kept: false, why: "the pages it comes from don't name this item" }));
    expect(r.details.value?.avgCents).toBe(30);                                                // the listing that names it still counts
  });

  it("gives one citation per page, however its address is written", () => {
    const o = segafredo();
    const results = [
      { id: "R1", url: "https://www.olx.pt/d/anuncio/pacote-segafredo-deca-crem", title: "Pacote Segafredo DECA Crèm", text: "Segafredo DECA Crèm 0,30 €" },
      { id: "R2", url: "https://olx.pt/d/anuncio/pacote-segafredo-deca-crem/", title: "Pacote Segafredo DECA Crèm (copy)", text: "Segafredo DECA Crèm 0,30 €" },
      { id: "R3", url: "https://colnect.com/en/sugar_packets/item/20175", title: "Segafredo DECA Crèm – Colnect", text: "Segafredo Zanetti DECA Crèm sugar packet" },
    ];
    const r = readSynthesis({ relevant: ["R1", "R2", "R3"], fields: { maker: { value: "Segafredo Zanetti", sources: ["R1", "R2", "R3"] } } }, results, o, null);
    expect(r.sources.map((s) => s.id)).toEqual(["S1", "S2"]);
    expect(r.details.maker?.sources).toEqual(["S1", "S2"]);                                     // R1 and R2 are one page
  });

  it("shows a page's title without its website twice", () => {
    expect(siteless("Fita Delta Cafés | OLX.pt", "https://www.olx.pt/d/anuncio/x")).toBe("Fita Delta Cafés");
    expect(siteless("Havana Rum Lanyard - barmeister24.com", "https://barmeister24.com/p/1")).toBe("Havana Rum Lanyard");
    expect(siteless("Pin - Vomar - WK 2010", "https://lastdodo.nl/x")).toBe("Pin - Vomar - WK 2010");     // separators inside a title stay
    expect(titleFor("olx.pt", "https://www.olx.pt/d/anuncio/fita-delta-cafes-nova")).toBe("fita delta cafes nova");
    const sources = [{ id: "S1", url: "https://www.olx.pt/d/anuncio/x", title: "Fita | OLX.pt", tier: 8, kind: "Marketplace listing", excerpt: "", full: "" }];
    const rep = reportOf(segafredo(), research({ sources }) as never, "");
    expect(rep).toContain("- S1: [Fita](https://www.olx.pt/d/anuncio/x) – olx.pt (Marketplace listing)");
  });

  it("keeps why Google gave no page out of the searches, and leaves web-only fields Unknown with no source", () => {
    const rep = reportOf(segafredo(), research({ groundNote: "Gemini answered without searching Google (no grounding data; finish reason STOP)" }) as never, "");
    expect(rep).toContain("**Searched for:** “Segafredo DECA Crèm – 3 results”\n");
    expect(rep.split("**Searched for:**")[1]!.split("\n")[0]).not.toContain("STOP");
    expect(rep).toContain("**Google Search through Gemini:** Gemini answered without searching Google");
    const d: Details = { value: { lowCents: 30, highCents: 30, avgCents: 30, n: 1, sources: [], asking: true, converted: [], rateDate: "" }, rarity: { value: "common", sources: [] },
      maker: { value: "Massimo Zanetti", sources: [] }, series: { value: "DECA Crèm", sources: [], photo: true }, year: { value: "2003", sources: [], photo: true } };
    expect(withoutSources(d).sort()).toEqual(["maker", "rarity", "value"]);
    expect(Object.keys(d).sort()).toEqual(["series", "year"]);                                  // what the item shows stays
  });
});

describe("what the photo shows apart from what is inferred (1.22.1)", () => {
  it("lists each inscription once, how often and on which photograph", () => {
    const o = readObservation({ category: "sugar packet", text: [{ text: "DECA Crèm", clear: true, photo: 1 }, { text: "DECA Crèm", clear: false, photo: 2 }, { text: "Segafredo", clear: true, photo: 1 }, { text: "ZANETTI", clear: true, photo: 2 }] });
    expect(o.text).toEqual([{ text: "DECA Crèm", clear: true, seen: 2, photos: [1, 2] }, { text: "Segafredo", clear: true, photos: [1] }, { text: "ZANETTI", clear: true, photos: [2] }]);
    const rep = reportOf(o, research() as never, "");
    expect(rep).toContain("**Inscriptions:** “DECA Crèm” (read 2 times) (photo 1, 2), “Segafredo” (photo 1), “ZANETTI” (photo 2)");
    expect(reportLinePt("**Inscriptions:** “DECA Crèm” (read 2 times) (photo 1, 2), “Segafredo” (photo 1)")).toBe("**Inscrições:** “DECA Crèm” (lido 2 vezes) (fotografias 1, 2), “Segafredo” (fotografia 1)");
  });

  it("keeps a recognised logo apart from the text written on the item", () => {
    const o = readObservation({ category: "phone card", text: [{ text: "T-Home", clear: true }], logos: ["T-Home", "T-Mobile logo"], subjects: [{ name: "Deutsche Telekom", type: "organisation", basis: "observed" }] });
    expect(writtenOn("T-Home", o)).toBe(true);
    expect(writtenOn("T-Mobile", o)).toBe(false);
    const rep = reportOf(o, research() as never, "");
    expect(rep).toContain("**Logos:** T-Home\n");
    expect(rep).toContain("**Recognised, not written on the item:** T-Mobile (logo), Deutsche Telekom (organisation)");
    expect(reportLinePt("**Recognised, not written on the item:** T-Mobile (logo), Deutsche Telekom (organisation)")).toBe("**Reconhecido, não escrito no item:** T-Mobile (logótipo), Deutsche Telekom (organização)");
  });

  it("flags colours read through glare instead of stating them", () => {
    const pin = readObservation({ category: "epoxy dome pin", colours: ["red", "gold"], features: ["gold ring around the edge"], text: [{ text: "EXPO", clear: true }] });
    expect(pin.glare).toBe(true);
    const rep = reportOf(pin, research() as never, "");
    expect(rep).toContain("**Colours:** red, gold (uncertain: glare on a glossy, domed or foil surface)");
    expect(rep).toContain("**Features:** gold ring around the edge (fine details uncertain: glare)");
    expect(specsOfPhoto(pin).colours).toBe("");
    expect(readObservation({ category: "woven lanyard", colours: ["blue"] }).glare).toBeUndefined();
    expect(readObservation({ category: "lanyard", glare: true }).glare).toBe(true);
    expect(reportLinePt("**Colours:** red, gold (uncertain: glare on a glossy, domed or foil surface)")).toContain("(incertas: reflexos");
  });
});

describe("a research identification when no page names the item (1.22.1)", () => {
  it("is built from the maker and series, else the maker, a key inscription and the kind", () => {
    const o = segafredo();
    expect(fallbackIdentity(o, { maker: { value: "Segafredo Zanetti", sources: ["S1"] }, series: { value: "DECA Crèm", sources: [], photo: true } })).toBe("Segafredo Zanetti DECA Crèm sugar packet");
    expect(fallbackIdentity(o, {})).toBe("Segafredo DECA Crèm sugar packet");
    expect(fallbackIdentity(readObservation({ category: "", text: [{ text: "Segafredo", clear: true }] }), {})).toBe("");
    const rep = reportOf(o, research({ details: { maker: { value: "Segafredo Zanetti", sources: [] }, series: { value: "DECA Crèm", sources: [] } } }) as never, "");
    expect(rep).toContain("**Research identification:** Segafredo Zanetti DECA Crèm sugar packet (from the details found, not a page)");
    expect(reportOf(o, research() as never, "Segafredo DECA Crèm sugar packet 2003")).toContain("**Research identification:** Segafredo DECA Crèm sugar packet 2003\n");
    expect(reportLinePt("**Research identification:** Segafredo DECA Crèm sugar packet (from the details found, not a page)")).toBe("**Identificação pela pesquisa:** Segafredo DECA Crèm sugar packet (a partir dos detalhes encontrados, não de uma página)");
  });
});
