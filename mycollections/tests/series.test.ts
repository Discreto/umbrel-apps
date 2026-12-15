import { describe, expect, it } from "vitest";
import { canonicalSeries, seriesKey } from "../server/src/ai/research/pipeline.js";
import { seriesGroups } from "../web/src/lib/series.js";

const item = (id: string, series: string, valueCents: number | null = null, quantity = 1) => ({ id, series, valueCents, quantity });

describe("grouping by series or edition (1.7.0)", () => {
  it("groups case-insensitively with trimmed spaces, keeps the sort, puts items without a series last", () => {
    const g = seriesGroups([item("a", "Amadora BD", 300), item("b", "Expo 98"), item("c", " amadora  bd ", 200, 2), item("d", ""), item("e", "Unknown"), item("f", "Amadora BD")]);
    expect(g.map((x) => [x.key, x.label, x.items.map((i) => i.id), x.valueCents])).toEqual([
      ["amadora bd", "Amadora BD", ["a", "c", "f"], 700],
      ["expo 98", "Expo 98", ["b"], null],
      ["", "", ["d", "e"], null],
    ]);
    expect(seriesGroups([item("a", "amadora bd"), item("b", "Amadora BD")])[0]!.label).toBe("Amadora BD");   // a tie: the one with capitals
    expect(seriesGroups([item("a", ""), item("b", "")])).toEqual([{ key: "", label: "", items: [item("a", ""), item("b", "")], valueCents: null }]);
  });
});

describe("a suggestion reuses the collection's series name (1.7.0)", () => {
  const known = ["Amadora BD", "Expo 98"];
  it("maps a found series onto the known one that it contains or that contains it", () => {
    expect(seriesKey("  Amadora   BD ")).toBe("amadora bd");
    expect(canonicalSeries("Amadora BD 34th", known, "")).toEqual({ series: "Amadora BD", known: true });
    expect(canonicalSeries("35º Amadora BD", known, "")).toEqual({ series: "Amadora BD", known: true });
    expect(canonicalSeries("amadora bd", known, "")).toEqual({ series: "Amadora BD", known: true });
    expect(canonicalSeries("Lisbon Pride", known, "")).toEqual({ series: "Lisbon Pride", known: false });
    expect(canonicalSeries("Amadora", known, "")).toEqual({ series: "Amadora", known: false });   // one word of two isn't the series
  });
  it("with no series found, uses a known one whose words are all on the item", () => {
    expect(canonicalSeries("", known, "34º Festival Internacional de BD Amadora 2023")).toEqual({ series: "Amadora BD", known: true });
    expect(canonicalSeries("", known, "Festival de Banda Desenhada")).toEqual({ series: "", known: false });
    expect(canonicalSeries("", [], "anything")).toEqual({ series: "", known: false });
  });
});
