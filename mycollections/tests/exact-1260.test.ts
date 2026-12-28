/** Sugar packet sites and Iberian marketplaces in the fallback searches, and fields only from pages that name the item itself (1.26.0). */
import { describe, expect, it } from "vitest";
import { type AgentResult, fallbackQueries, keyInscriptions, namesInscription, priceLines, readObservation, readSynthesis, reportOf, type Research } from "../server/src/ai/research/pipeline.js";
import { reportLinePt } from "../web/src/lib/report-pt.js";

const packet = (extra: Record<string, unknown> = {}) => readObservation({ category: "sugar packet", country: "Portugal",
  text: [{ text: "Segafredo ZANETTI", clear: true }, { text: "DECA Crèm", clear: true }], logos: ["Segafredo Zanetti"], ...extra });
const field = (value: string, ...sources: string[]) => ({ value, sources });
const RESULTS: AgentResult[] = [
  { id: "R1", url: "https://www.pacotada.com/pacote/segafredo-2025", title: "Série Segafredo 2025", text: "Pacotes de açúcar Segafredo Zanetti, Portugal, 2025. Série Segafredo 2025. Referência 4711." },
  { id: "R2", url: "https://www.olx.pt/d/anuncio/pacotes-acucar-segafredo-ID1.html", title: "Pacotes de açúcar Segafredo", text: "Pacotes de açúcar Segafredo para coleção. 0,30 €" },
  { id: "R3", url: "https://colnect.com/en/sugar_packets/item/245-Segafredo_Coffee_System", title: "Segafredo Coffee System", text: "Sugar packet Segafredo Coffee System, Portugal, 2025." },
  { id: "R4", url: "https://www.segafredo.at/produkte/deca-crem", title: "Segafredo Deca Crem", text: "Segafredo Deca Crem is a decaffeinated coffee blend, sold as beans and as ground coffee in packs of 250 g." },
  { id: "R5", url: "https://colnect.com/en/sugar_packets/item/9001-Segafredo_Deca_Crem", title: "Segafredo Zanetti Deca Crèm", text: "Sugar packet Segafredo Zanetti Deca Crèm, Portugal, 2019, series Coffee Blends. € 0,50" },
];
const run = (j: Record<string, unknown>, ids: string[], o = packet()) => readSynthesis({ identity: "", ignored: [], prices: [], facts: [], ...j }, RESULTS.filter((r) => ids.includes(r.id)), o, null);

describe("fallback searches for a Portuguese sugar packet", () => {
  const q = fallbackQueries(packet());
  const at = (site: string) => q.filter((x) => x.domains?.includes(site)).map((x) => x.q);
  it("asks pacotada.com for the brand alone and with the inscription, then Colnect and LastDodo", () => {
    expect(at("pacotada.com")).toEqual(['"Segafredo"', '"Segafredo" "DECA Crèm"']);
    expect(at("colnect.com")).toEqual(['"Segafredo" "DECA Crèm" sugar packet']);
    expect(at("lastdodo.com")).toEqual(['"Segafredo" sugar sachet']);
  });
  it("asks in Portuguese, on the Iberian marketplaces, and once for the brand and line as a product", () => {
    const open = q.filter((x) => !x.domains).map((x) => x.q);
    expect(open).toEqual(['"Segafredo" "DECA Crèm" pacote de açúcar', '"Segafredo" saqueta de açúcar coleção', '"Segafredo" "DECA Crèm"']);
    for (const d of ["olx.pt", "todocoleccion.net", "delcampe.net"]) expect(at(d)).toEqual(['"Segafredo" açúcar']);
  });
  it("leaves out what needs an inscription when only the brand is shown, and other countries and kinds keep theirs", () => {
    expect(fallbackQueries(packet({ text: [{ text: "Segafredo ZANETTI", clear: true }] })).map((x) => x.q)).toEqual(['"Segafredo"', '"Segafredo" sugar packet', '"Segafredo" sugar sachet', '"Segafredo" pacote de açúcar', '"Segafredo" saqueta de açúcar coleção', '"Segafredo" açúcar']);
    expect(fallbackQueries(packet({ country: "Spain" })).some((x) => x.domains?.includes("pacotada.com"))).toBe(false);
    expect(fallbackQueries(packet({ category: "pin" })).some((x) => x.domains?.includes("pacotada.com"))).toBe(false);
  });
});

describe("the item's own inscription", () => {
  it("is what it shows beyond its brand and small print", () => {
    expect(keyInscriptions(packet()).map((k) => k.words)).toEqual([["deca", "crem"]]);
    expect(keyInscriptions(packet({ text: ["Segafredo ZANETTI", "AÇÚCAR BRANCO", "Portugal"] }))).toEqual([]);
    expect(keyInscriptions(packet({ logos: ["Segafredo Zanetti", "DECA Crèm"] })).map((k) => k.words)).toEqual([["deca", "crem"]]);
  });
  it("is found in its other spellings, never in the brand alone or half of it", () => {
    for (const t of ["Segafredo Deca Crem", "Deca Crème", "segafredo decacrem"]) expect(namesInscription(t, packet())).toBe(true);
    for (const t of ["Série Segafredo 2025", "Segafredo Zanetti decade", "Segafredo Zanetti Intermezzo", "Segafredo crema"]) expect(namesInscription(t, packet())).toBe(false);
    expect(namesInscription("Série Segafredo 2025", packet({ text: ["Segafredo"] }))).toBe(true);   // nothing more to ask for
  });
});

describe("fields only from pages that name the item itself", () => {
  const brandOnly = { relevant: ["R1", "R2", "R3"], fields: { year: field("2025", "R1", "R3"), series: field("Série Segafredo 2025", "R1"), catalogue: field("Colnect 245", "R3"), maker: field("Segafredo Zanetti", "R1"), rarity: field("common", "R1", "R3") },
    prices: [{ text: "0,30 €", source: "R2", pack: "", sold: false, exact: true }] };
  it("leaves year, series, catalogue, rarity and value Unknown when only the brand is named", () => {
    const r = run(brandOnly, ["R1", "R2", "R3"]);
    for (const k of ["year", "series", "catalogue", "rarity", "value"] as const) expect(r.details[k]).toBeUndefined();
    expect(r.details.maker?.value).toBe("Segafredo Zanetti");                       // written on the item
    expect(r.log.find((l) => l.field === "year")).toMatchObject({ kept: false, why: "the pages name the brand, not “DECA Crèm”: a similar item" });
    expect(r.prices).toEqual([{ text: "0,30 € (a similar item)", source: "S2" }]);   // shown, not counted
    expect(r.similar.map((x) => new URL(x.url).hostname)).toEqual(["www.pacotada.com", "www.olx.pt", "colnect.com"]);
  });
  it("keeps brand-level pages the model left out as similar items, this item's own page first", () => {
    const r = run({ relevant: ["R5"], ignored: [{ id: "R1", why: "another series" }, { id: "R2", why: "generic listing" }], fields: {} }, ["R1", "R2", "R4", "R5"]);
    expect(r.similar.map((x) => x.url)).toEqual([RESULTS[4]!.url, RESULTS[0]!.url, RESULTS[1]!.url]);
    expect(r.sources.map((s) => s.url)).toEqual([RESULTS[4]!.url]);
  });
  it("fills them from the page that names the inscription, also beside brand-level ones", () => {
    const r = run({ relevant: ["R1", "R5"], fields: { year: field("2019", "R1", "R5"), catalogue: field("Colnect 9001", "R5") }, prices: [{ text: "€ 0,50", source: "R5", pack: "", sold: false, exact: true }] }, ["R1", "R5"]);
    expect(r.details.year).toMatchObject({ value: "2019", sources: ["S2"] });
    expect(r.details.catalogue?.value).toBe("Colnect 9001");
    expect(r.details.value?.avgCents).toBe(50);
  });
  it("counts a price line only when it names the inscription, and hands on the others", () => {
    const hits = [{ url: RESULTS[1]!.url, title: RESULTS[1]!.title, snippet: "Pacote de açúcar Segafredo 0,30 €", content: "" }, { url: "https://www.todocoleccion.net/x~x1", title: "Pacote de açúcar Segafredo Deca Crem", snippet: "0,80 €", content: "" }];
    const aside: { price: string; url: string; title: string; text: string }[] = [];
    const v = priceLines(hits, packet(), ["Segafredo"], null, aside);
    expect(v?.value.avgCents).toBe(80);
    expect(aside.map((x) => x.price)).toEqual(["0,30 €"]);
  });
});

describe("Layer 2 and Layer 3", () => {
  const facts = [{ claim: "Segafredo Deca Crem is a decaffeinated coffee blend sold in packs of 250 g.", about: "subject", sources: ["R4"], quote: "" }, { claim: "The Segafredo sugar packet belongs to the Série Segafredo 2025.", about: "object", sources: ["R1"], quote: "" }];
  const report = (r: ReturnType<typeof run>) => { const x = { level: "low" as const, why: "x", parts: [] }; const research: Research = { searched: true, queries: [], sources: r.sources, claims: r.claims, disagreements: [], visual: x, historical: x, provenance: x, details: r.details, prices: r.prices, similar: r.similar }; return reportOf(packet(), research, r.identity); };
  it("puts what a brand page says in Layer 2 as general context, and nothing brand-level in Layer 3", () => {
    const r = run({ relevant: ["R1"], background: ["R4"], facts, fields: { year: field("2025", "R4") } }, ["R1", "R4"]);
    expect(r.claims.map((c) => [c.about, c.status, !!c.context])).toEqual([["subject", "verified", true], ["object", "unverified", false]]);
    expect(r.details.year).toBeUndefined();                                          // background never fills a field
    const rep = report(r), l2 = rep.split("## Layer 2")[1]!.split("## Layer 3")[0]!, l3 = rep.split("## Layer 3")[1]!.split("## D.")[0]!;
    expect(l2).toContain("(general brand or product context, not this exact item)");
    expect(l3).toContain("No evidence connects this exact object");
    expect(rep.split("## D.")[1]).toContain("name the brand, not this item's own inscription");
    expect(rep.split("\n").map((l) => reportLinePt(l)).join("\n")).toContain("(contexto geral da marca ou do produto, não deste item exato)");
  });
  it("fills Layer 3 from a page that names this packet", () => {
    const r = run({ relevant: ["R5"], facts: [{ claim: "The Segafredo Zanetti Deca Crèm sugar packet is from the series Coffee Blends.", about: "object", sources: ["R5"], quote: "" }] }, ["R5"]);
    expect(r.claims[0]).toMatchObject({ about: "object", status: "verified" });
  });
});
