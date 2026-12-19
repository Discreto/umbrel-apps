import { describe, expect, it } from "vitest";
import { brandOf, generalPage, keepPrintedBrands, readObservation, readSynthesis, reportOf } from "../server/src/ai/research/pipeline.js";
import { countryLabel } from "../server/src/ai/research/countries.js";
import { reportLinePt } from "../web/src/lib/report-pt.js";

const rating = { level: "LOW" as const, why: "x" };
const research = (extra: Record<string, unknown> = {}) => ({ searched: true, queries: ["Segafredo açucar ebay – 3 results"], sources: [], claims: [], disagreements: [], visual: rating, historical: rating, provenance: rating, details: {}, prices: [], similar: [], ...extra });

describe("scan logs of 19 December (1.20.8)", () => {
  it("1. keeps why Google gave no page out of the searches, on its own line", () => {
    const o = readObservation({ category: "sugar packet", country: "Portugal", text: [{ text: "Segafredo ZANETTI", clear: true }] });
    const r = reportOf(o, research({ groundNote: "Gemini answered without searching Google (no grounding data; finish reason STOP)" }) as never, "");
    expect(r).toContain("**Searched for:** “Segafredo açucar ebay – 3 results”");
    expect(r).toContain("**Google Search through Gemini:** Gemini answered without searching Google (no grounding data; finish reason STOP)");
    expect(reportLinePt("**Google Search through Gemini:** Gemini answered without searching Google (no grounding data; finish reason STOP)"))
      .toBe("**Pesquisa Google através do Gemini:** o Gemini respondeu sem pesquisar no Google (sem dados da pesquisa; motivo de fim STOP)");
  });

  it("2. tells company, finance, press, category and social pages from pages about the item", () => {
    expect(generalPage("https://gruponabeiro.com/en/own-brands/delta-cafes")).toMatch(/company page/);
    expect(generalPage("https://ca.finance.yahoo.com/news/portugals-delta-cafes-founder-rui-174935907.html")).toMatch(/finance/);
    expect(generalPage("https://www.signa.pt/brindes/categoria.asp?idCategoria=33&idSubCategoria=207")).toMatch(/category/);
    expect(generalPage("https://empresa.nestle.pt/media/pressreleases/allpressreleases/tofa-patrocina-a-82%C2%AA-feira-do-livro-de-lisboa")).toMatch(/press release/);
    expect(generalPage("https://www.instagram.com/delta_cafes?hl=en")).toMatch(/social/);
    expect(generalPage("https://www.deltacafes.com/")).toMatch(/home page/);
    expect(generalPage("https://delta-cafes.pt/en")).toMatch(/home page/);
    for (const u of ["https://www.ebay.com/itm/156608822950", "https://barmeister24.com/products/1x-havana-rum-lanyard-black", "https://en.wikipedia.org/wiki/Delta_Caf%C3%A9s", "https://www.lastdodo.nl/nl/items/1134457-vomar"])
      expect(generalPage(u)).toBe("");
  });

  it("2. marks a page used only when something kept cites it; general pages back the maker alone", () => {
    const o = readObservation({ category: "sublimated lanyard", country: "Portugal", language: "Portuguese", text: [{ text: "Delta Cafés", clear: true }] });
    const results = [
      { id: "R1", url: "https://gruponabeiro.com/en/own-brands/delta-cafes", title: "Delta Cafés – Grupo Nabeiro", text: "Delta Cafés, the coffee brand of Grupo Nabeiro, promotional merchandise lanyard" },
      { id: "R2", url: "https://ca.finance.yahoo.com/news/portugals-delta-cafes-founder-rui-174935907.html", title: "Portugal's Delta Cafés founder Rui Nabeiro", text: "Delta Cafés founder" },
      { id: "R3", url: "https://www.signa.pt/brindes/categoria.asp?idCategoria=33", title: "Fitas porta-chaves Delta Cafés", text: "Fita Delta Cafés 1,20 €" },
      { id: "R4", url: "https://www.olx.pt/d/anuncio/fita-delta-cafes", title: "Fita Delta Cafés lanyard", text: "Fita Delta Cafés, nova. 3,00 €" },
      { id: "R5", url: "https://www.reddit.com/r/portugal/comments/x/delta", title: "Delta Cafés lanyard?", text: "Anyone seen this Delta Cafés lanyard" },
    ];
    const j = { relevant: ["R1", "R2", "R3", "R4", "R5"], identity: "Delta Cafés lanyard",
      fields: { maker: { value: "Delta Cafés", sources: ["R1", "R2"] }, series: { value: "Delta Cafés promotional merchandise", sources: ["R1"] } },
      prices: [{ text: "1,20 €", source: "R3", pack: "", sold: false, exact: true }, { text: "3,00 €", source: "R4", pack: "", sold: false, exact: true }],
      facts: [{ claim: "Delta Cafés handed out this promotional lanyard.", about: "object", sources: ["R1"], quote: "" }] };
    const r = readSynthesis(j, results, o, null);
    expect(r.details.maker?.value).toBe("Delta Cafés");                                     // the company's own page may back its maker
    expect(r.details.series).toBeUndefined();
    expect(r.log).toContainEqual(expect.objectContaining({ field: "series", kept: false, why: "only company, news, press or category pages support it" }));
    expect(r.log).toContainEqual(expect.objectContaining({ field: "price", value: "1,20 €", kept: false }));
    expect(r.claims[0]!.status).toBe("unverified");
    const page = (u: string) => r.pages.find((p) => p.url === u)!;
    expect(page(results[1]!.url)).toMatchObject({ about: true, used: true });                // it backs the maker
    expect(page(results[2]!.url)).toMatchObject({ about: false, used: false, why: "a category page, not about this item" });
    expect(page(results[3]!.url)).toMatchObject({ about: true, used: true });                // a counted price
    expect(page(results[4]!.url)).toMatchObject({ about: true, used: false, why: "relevant, but nothing kept comes from it" });
  });

  it("2. never takes a press release for the item", () => {
    const o = readObservation({ category: "sugar packet", country: "Portugal", text: [{ text: "Café Tofa", clear: true }, { text: "Mané do Café", clear: true }] });
    const results = [{ id: "R1", url: "https://empresa.nestle.pt/media/pressreleases/allpressreleases/tofa-patrocina-a-82-feira-do-livro-de-lisboa", title: "Tofa patrocina a 82ª Feira do Livro de Lisboa", text: "Tofa, Mané do Café" }];
    const r = readSynthesis({ relevant: ["R1"], fields: { series: { value: "Mané do Café", sources: ["R1"] } } }, results, o, null);
    expect(r.pages[0]).toMatchObject({ about: false, used: false, why: "a press release, not about this item" });
    expect(r.details.series).toBeUndefined();
  });

  it("3. keeps an item listing on another country's eBay when it names the item", () => {
    const o = readObservation({ category: "lanyard", country: "Brazil", language: "English", text: [{ text: "Atos", clear: true }, { text: "Rio 2016", clear: true }] });
    const results = [
      { id: "R1", url: "https://www.ebay.co.uk/itm/186954738460", title: "Atos Rio 2016 Olympic lanyard", text: "Official Atos lanyard, Rio 2016. £12.00" },
      { id: "R2", url: "https://www.ebay.co.uk/itm/111", title: "London 2012 lanyard", text: "Olympic lanyard" },
    ];
    const r = readSynthesis({ relevant: ["R1", "R2"], fields: { maker: { value: "Atos", sources: ["R1"] } } }, results, o, null);
    expect(r.pages[0]).toMatchObject({ about: true, used: true });
    expect(r.pages[1]).toMatchObject({ about: false, why: "a listing that doesn't name this item" });   // judged by what it names, not its shop's country (1.21.0)
  });

  it("4. counts a price only when its listing shows the item's own words, not the brand alone", () => {
    const o = readObservation({ category: "sugar packet", country: "Portugal", language: "Portuguese", text: [{ text: "Segafredo ZANETTI", clear: true }, { text: "DECA Crèm", clear: true }, { text: "Açúcar 6/8 g", clear: true }] });
    const results = [
      { id: "R1", url: "https://www.olx.pt/d/anuncio/pacote-acucar-segafredo", title: "Pacote de açúcar Segafredo", text: "Pacote de açúcar Segafredo Zanetti 0,30 €" },
      { id: "R2", url: "https://www.olx.pt/d/anuncio/pacote-segafredo-deca", title: "Pacote açúcar Segafredo Zanetti DECA Crèm", text: "Segafredo Zanetti Deca Crèm pacote 0,50 €" },
    ];
    const r = readSynthesis({ relevant: ["R1", "R2"], prices: [{ text: "0,30 €", source: "R1", pack: "", sold: false, exact: true }, { text: "0,50 €", source: "R2", pack: "", sold: false, exact: true }] }, results, o, null);
    expect(r.log).toContainEqual(expect.objectContaining({ field: "price", value: "0,30 €", kept: false }));
    expect(r.log).toContainEqual(expect.objectContaining({ field: "price", value: "0,50 €", kept: true }));
    expect(r.details.value).toMatchObject({ lowCents: 50, highCents: 50 });
    expect(r.prices).toContainEqual({ text: "0,30 € (a similar item)", source: "S1" });
  });

  it("5. keeps a printed brand among the logos, and its origin apart from the item's country", () => {
    const o = readObservation({ category: "sublimated lanyard", country: "", language: "English", text: [{ text: "HAVANA CLUB", clear: true }], logos: [], subjects: [{ name: "Havana Club", type: "brand", basis: "observed" }] });
    keepPrintedBrands(o);
    expect(o.logos).toEqual(["Havana Club"]);
    keepPrintedBrands(o);
    expect(o.logos).toEqual(["Havana Club"]);                                                // never twice
    expect(brandOf(o)).toEqual({ name: "Havana Club", country: "Cuba" });
    expect(o.country).toBe("");                                                              // the brand's origin is not the item's country
    const r = reportOf(o, research() as never, "");
    expect(r).toContain("**Brand from:** Cuba (Havana Club; not where this item comes from)");
    expect(reportLinePt("- **Brand from:** Cuba (Havana Club; not where this item comes from)")).toBe("- **Origem da marca:** Cuba (Havana Club; não é a origem deste item)");
    // nothing added that isn't printed: a drawing is never a logo
    const pin = readObservation({ category: "pin", text: [], logos: [], subjects: [{ name: "Sonic", type: "brand", basis: "observed" }] });
    keepPrintedBrands(pin);
    expect(pin.logos).toEqual([]);
  });

  it("6. one spelling for the country: English in the item, Portuguese in the Portuguese report", () => {
    expect(countryLabel("Brasil")).toBe("Brazil");
    expect(countryLabel("BRAZIL")).toBe("Brazil");
    expect(countryLabel("Estados Unidos")).toBe("United States");
    expect(countryLabel("Portuguese India")).toBe("Portuguese India");
    expect(countryLabel("")).toBe("");
    expect(reportLinePt("- **Country shown:** Brazil")).toBe("- **País indicado no item:** Brasil");
    expect(reportLinePt("- **Country shown:** Netherlands (the issuer, Vomar)")).toBe("- **País indicado no item:** Países Baixos (do emissor, Vomar)");
  });
});
