/** 1.25.0: searches while Google is paused, repeated inscriptions, the language of the text, and titles from pages. */
import { describe, expect, it } from "vitest";
import { cleanQueries, fallbackQueries, nameFromItem, readObservation, reportOf, searchLanguage, type Research } from "../server/src/ai/research/pipeline.js";
import { titleIn } from "../server/src/ai/research/language.js";
import { reportLinePt } from "../web/src/lib/report-pt.js";

const packet = (extra: Record<string, unknown> = {}) => readObservation({ category: "sugar packet", language: "Italian", country: "Portugal",
  text: [{ text: "Segafredo ZANETTI", clear: true }, { text: "ZANETTI", clear: true }, { text: "DECA Crèm", clear: true }], logos: ["Segafredo Zanetti"], ...extra });
const rating = { level: "low" as const, why: "x", parts: [] };
const research: Research = { searched: true, queries: [], sources: [], claims: [], disagreements: [], visual: rating, historical: rating, provenance: rating, details: {}, prices: [], similar: [] };

describe("fallback searches for the country shown", () => {
  it("looks for a Portuguese sugar packet in Portuguese and in Colnect, never in the brand's Italian", () => {
    const q = fallbackQueries(packet());
    // 1.26.0: the whole list is in exact-1260.test.ts
    for (const x of ['"Segafredo" "DECA Crèm" pacote de açúcar', '"Segafredo" saqueta de açúcar coleção']) expect(q.map((y) => y.q)).toContain(x);
    expect(q.some((x) => x.domains?.includes("colnect.com"))).toBe(true);
    expect(q.map((x) => x.q).join(" ")).not.toMatch(/bustina|zucchero|portogallo|ebay/i);
  });
  it("uses the country shown even when the text is in another language", () => {
    const q = fallbackQueries(packet({ text: [{ text: "Segafredo", clear: true }, { text: "zucchero semolato", clear: true }] }));
    expect(q.some((x) => /pacote de açúcar$/.test(x.q))).toBe(true);
    expect(q.map((x) => x.q).join(" ")).not.toMatch(/bustina|collezione/);
  });
  it("has a catalogue search for pins and lanyards, and none for other kinds or an item with no words", () => {
    const of = (category: string) => fallbackQueries(readObservation({ category, country: "Portugal", language: "Portuguese", text: [{ text: "Pirilampo Mágico", clear: true }] }));
    expect(of("enamel pin").some((x) => x.domains?.includes("colnect.com"))).toBe(true);
    expect(of("woven lanyard").some((x) => x.domains?.includes("colnect.com"))).toBe(true);
    expect(of("thimble").some((x) => x.domains)).toBe(false);
    expect(fallbackQueries(readObservation({ category: "pin", country: "Portugal" }))).toEqual([]);
  });
  it("puts the model's own Italian or Spanish searches in the country's language", () => {
    const q = cleanQueries(["Segafredo bustina zucchero portogallo", "Segafredo Deca sobre de azúcar ebay.es", "Segafredo pacote de açúcar olx"], packet());
    expect(q).toContain("Segafredo pacote de açúcar Portugal");
    expect(q.join(" ")).not.toMatch(/bustina|zucchero|portogallo|azúcar/i);
  });
});

describe("inscriptions listed once", () => {
  const texts = (text: unknown[]) => readObservation({ category: "sugar packet", text }).text.map((t) => t.text);
  it("drops a word only read inside a longer inscription", () => {
    expect(packet().text.map((t) => t.text)).toEqual(["Segafredo ZANETTI", "DECA Crèm"]);
    expect(texts(["ZANETTI", "Segafredo ZANETTI"])).toEqual(["Segafredo ZANETTI"]);
    expect(texts(["DELTA", "Delta"])).toEqual(["DELTA"]);
  });
  it("keeps a word of its own on another photo, a year, part of a word, and the only clear reading", () => {
    expect(texts([{ text: "Segafredo ZANETTI", photo: 1 }, { text: "ZANETTI", photo: 2 }])).toEqual(["Segafredo ZANETTI", "ZANETTI"]);
    expect(texts(["Pirilampo Mágico 2008", "2008"])).toEqual(["Pirilampo Mágico 2008", "2008"]);
    expect(texts(["Portugal", "Port"])).toEqual(["Portugal", "Port"]);
    expect(texts([{ text: "Segafredo ZANETTI", clear: false }, { text: "ZANETTI", clear: true }])).toEqual(["Segafredo ZANETTI", "ZANETTI"]);
  });
});

describe("the language of the text", () => {
  it("isn't taken from the brand's country", () => {
    const o = packet();
    expect(o.language).toBe("");
    expect(o.languageGuess).toBeUndefined();
    expect(searchLanguage(o)).toBe("portuguese");
    expect(searchLanguage(packet({ country: "" }))).toBe("");
    expect(reportOf(o, research, "")).toContain("**Language of the text:** —");
  });
  it("is kept when ordinary words show it", () => {
    expect(packet({ text: ["Segafredo", "zucchero semolato"] }).language).toBe("Italian");
    expect(packet({ language: "Portuguese", text: ["Segafredo", "Pacote de açúcar"] }).language).toBe("Portuguese");
    expect(readObservation({ category: "pin", language: "Portuguese", text: ["Pirilampo Mágico"] }).language).toBe("Portuguese");
    expect(readObservation({ category: "pin", language: "Dutch", text: ["VRIJHEID DRAAG JE UIT"] }).language).toBe("Dutch");
  });
});

describe("titles from web pages", () => {
  it("name the object in the app's language and leave the other words alone", () => {
    expect(titleIn("sobre de azúcar Segafredo Zanetti", "sugar packet", "en")).toBe("Segafredo Zanetti sugar packet");
    expect(titleIn("sobre de azúcar Segafredo Zanetti", "sugar packet", "pt")).toBe("Pacote de açúcar Segafredo Zanetti");
    expect(titleIn("Segafredo Zanetti sugar packet", "sugar packet", "en")).toBe("Segafredo Zanetti sugar packet");
    expect(titleIn("Segafredo DECA Crèm", "sugar packet", "pt")).toBe("Segafredo DECA Crèm");
    expect(nameFromItem(packet(), "en")).toMatch(/^Sugar packet Segafredo/);
    expect(nameFromItem(packet(), "pt")).toMatch(/^Pacote de açúcar Segafredo/);
  });
  it("stay apart from the inscriptions in the report", () => {
    const rep = reportOf(packet(), research, "Segafredo Zanetti sugar packet", { dropped: [], countryNote: "", pageTitle: "sobre de azúcar Segafredo Zanetti" });
    expect(rep).toContain("**Research identification:** Segafredo Zanetti sugar packet");
    expect(rep).toContain("**Title on a web page, not on the item:** “sobre de azúcar Segafredo Zanetti”");
    expect(rep.match(/\*\*Inscriptions:\*\* .*/)![0]).toBe("**Inscriptions:** “Segafredo ZANETTI”, “DECA Crèm”");
    expect(reportLinePt("**Title on a web page, not on the item:** “x”")).toBe("**Título numa página web, não no item:** “x”");
  });
});
