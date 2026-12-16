import { describe, expect, it } from "vitest";
import { findPlace, nameIn, englishName, REGIONS, COUNTRY_CODES } from "../web/src/lib/places.js";
import { FLAG_SVGS } from "../web/src/components/kit/flags.js";

describe("countries and regions (1.13.0)", () => {
  it("recognises names typed before, in English, Portuguese or short forms", () => {
    expect(findPlace("Spain")).toMatchObject({ code: "ES", english: "Spain" });
    expect(findPlace("espanha")).toMatchObject({ code: "ES", english: "Spain" });
    expect(findPlace("USA")).toMatchObject({ code: "US" });
    expect(findPlace("UK")).toMatchObject({ code: "GB", english: "United Kingdom" });
    expect(findPlace("Açores")).toMatchObject({ code: "", english: "Azores" });
    expect(findPlace("Soviet Union")).toMatchObject({ code: "", english: "Soviet Union" });
    expect(findPlace("Narnia")).toBeNull();
    expect(findPlace("")).toBeNull();
  });
  it("lists every country with a flag, then the regions, each once", () => {
    for (const c of COUNTRY_CODES) expect(FLAG_SVGS[c], c).toBeTruthy();
    const values = [...COUNTRY_CODES.map(englishName), ...REGIONS.map(([en]) => en)];
    expect(new Set(values).size).toBe(values.length);
    expect(nameIn("ES", "pt-PT")).toBe("Espanha");
    expect(findPlace("Spain", "pt-PT")).toMatchObject({ label: "Espanha" });
    expect(findPlace("Azores", "pt-PT")).toMatchObject({ label: "Açores" });
  });
});
