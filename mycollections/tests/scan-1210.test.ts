import { describe, expect, it } from "vitest";
import { nameFromItem, printedFacts, readObservation, spaced, unlink } from "../server/src/ai/research/pipeline.js";
import { NO_COUNTRY, countryCounts, countryGroups, inCountry, sortByCountry } from "../web/src/lib/by-country.js";
import { reportLinePt } from "../web/src/lib/report-pt.js";

describe("printed evidence (1.21.0)", () => {
  const appacdm = () => readObservation({ category: "sugar packet", country: "Portugal", language: "Portuguese", dates: ["2003"],
    text: [{ text: "APPACDM", clear: true }, { text: "Portalegre", clear: true }, { text: "2003", clear: true }, { text: "Edição especial 25 anos", clear: true }],
    subjects: [{ name: "Portalegre", type: "place" }], logos: ["APPACDM logo"] });

  it("keeps the year, series and maker printed on the item", () => {
    const p = printedFacts(appacdm());
    expect(p.year).toBe("2003");
    expect(p.series).toBe("Edição especial 25 anos");
    expect(p.maker).toBe("APPACDM");
  });

  it("never takes an event's year in its name, a founding year or a decade as the printed year", () => {
    expect(printedFacts(readObservation({ category: "pin", text: [{ text: "RIO 2016", clear: true }] })).year).toBe("");
    expect(printedFacts(readObservation({ category: "sugar packet", dates: ["desde 1987"], text: [{ text: "Delta", clear: true }] })).year).toBe("");
    expect(printedFacts(readObservation({ category: "pin", dates: ["1990s"], text: [{ text: "Expo", clear: true }] })).year).toBe("");
    // two different years printed: neither is the item's
    expect(printedFacts(readObservation({ category: "pin", dates: ["1998", "2004"], text: [{ text: "Expo", clear: true }] })).year).toBe("");
  });

  it("names the item from its own words, never from its looks", () => {
    expect(nameFromItem(appacdm())).toMatch(/^Pacote de açúcar APPACDM Portalegre 2003$/);
    expect(nameFromItem(readObservation({ category: "lanyard", language: "Portuguese", summary: "red and black lanyard with a drawing", text: [{ text: "Gisband", clear: true }] }))).toBe("Fita Gisband");
  });

  it("reads markdown links as words and Rio2016 as Rio 2016", () => {
    expect(unlink("[Erdinger Weißbier](https://www.ebay.de/itm/1) 4,50 €")).toBe("Erdinger Weißbier 4,50 €");
    expect(spaced("Rio2016")).toBe("Rio 2016");
    expect(spaced("Atos Rio 2016")).toBe("Atos Rio 2016");
  });

  it("says in Portuguese what came from the photo and what the item prints", () => {
    expect(reportLinePt("- Year: 2003 (printed on the item) / 2004 [S2] [S2]")).toBe("- Ano: 2003 (impresso no item) / 2004 [S2] [S2]");
    expect(reportLinePt("- Series: “25 anos” (printed on the item) / “Natal” [S1] [S1]")).toBe("- Série: “25 anos” (impresso no item) / “Natal” [S1] [S1]");
  });
});

describe("the country filter and order (1.21.0)", () => {
  const items = [
    { name: "B", country: "Portugal" }, { name: "A", country: "PT" }, { name: "C", country: "" },
    { name: "D", country: "Netherlands" }, { name: "E", country: "Brazil" }, { name: "F", country: "Atlantis" },
  ];

  it("counts each country once, whatever the spelling, with items without one apart", () => {
    const { countries, none } = countryCounts(items, "en-GB");
    expect(countries.map((c) => [c.label, c.count])).toEqual([["Atlantis", 1], ["Brazil", 1], ["Netherlands", 1], ["Portugal", 2]]);
    expect(countries.find((c) => c.label === "Portugal")?.code).toBe("PT");
    expect(none).toBe(1);
    expect(countryCounts(items, "pt-PT").countries.map((c) => c.label)).toContain("Países Baixos");
  });

  it("filters on one country, on none, or shows all", () => {
    expect(inCountry(items, "Portugal", "en-GB").map((i) => i.name)).toEqual(["B", "A"]);
    expect(inCountry(items, NO_COUNTRY, "en-GB").map((i) => i.name)).toEqual(["C"]);
    expect(inCountry(items, "", "en-GB")).toHaveLength(6);
  });

  it("orders by country name, then name, with items without a country last", () => {
    expect(sortByCountry(items, "en-GB").map((i) => i.name)).toEqual(["F", "E", "D", "A", "B", "C"]);
    expect(countryGroups(items, "en-GB", "No country").map((g) => [g.label, g.items.length])).toEqual([["Atlantis", 1], ["Brazil", 1], ["Netherlands", 1], ["Portugal", 2], ["No country", 1]]);
  });
});
