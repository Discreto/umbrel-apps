import { describe, expect, it } from "vitest";
import { makerAlbums } from "../web/src/lib/series.js";

const it_ = (name: string, maker: string, series: string, valueCents: number | null = null, quantity = 1) => ({ name, maker, series, valueCents, quantity });

describe("albums by maker and series (1.20.7)", () => {
  it("groups by maker, then series, with the items in no series and without a maker apart", () => {
    const items = [it_("Frankrijk", "Vomar", "WK 2010 shirts", 250), it_("Mexico", "vomar ", "wk 2010 shirts", 300, 2), it_("Lone", "Vomar", ""),
      it_("Açúcar 1", "Delta Cafés", "Pacotes 2019"), it_("Loose", "", ""), it_("Açúcar 2", "Delta Cafés", "")];
    const a = makerAlbums(items);
    expect(a.map((m) => m.label)).toEqual(["Delta Cafés", "Vomar", ""]);                 // alphabetical, no maker last
    const vomar = a[1]!;
    expect(vomar.items).toHaveLength(3);
    expect(vomar.valueCents).toBe(850);                                                 // 250 + 300 × 2
    expect(vomar.series.map((g) => [g.key, g.label, g.items.length])).toEqual([["wk 2010 shirts", "WK 2010 shirts", 2], ["", "", 1]]);   // "Not in a series" last
    expect(a[2]).toMatchObject({ key: "", items: [{ name: "Loose" }] });
    expect(a[0]!.series.map((g) => g.key)).toEqual(["pacotes 2019", ""]);
  });

  it("is empty for no items, and keeps the list's order inside an album", () => {
    expect(makerAlbums([])).toEqual([]);
    const a = makerAlbums([it_("B", "X", "S"), it_("A", "X", "S")]);
    expect(a[0]!.series[0]!.items.map((i) => i.name)).toEqual(["B", "A"]);
  });
});
