/**
 * Kinds of collection (1.30.0): which details a collection's items and series have. The kind is the one chosen for the
 * collection, or else read from its name ("Lanyards", "Pacotes de açúcar") or the item's category. A detail that has a
 * value always shows, whatever the kind. No browser APIs, so the tests use it too.
 */
import type { SpecKey } from "./specs.js";

export type Kind = "lanyard" | "pin" | "sugar" | "stamp" | "coin" | "other";
export type SeriesDetail = "ref" | "size" | "weight" | "closure" | "printer" | "packer";
export interface KindInfo {
  /** not just "Lanyards": the page translator would then translate a collection with that name too */ title: string;
  /** an item's specifications */ specs: SpecKey[];
  /** a series' details, besides how many items it has and its date */ series: SeriesDetail[];
  /** what a series' size is called */ size: string; sizeHint: string;
  /** whether a series' items have an order, unless the series says otherwise */ numbered: boolean;
  /** whether items belong to an area (football clubs, telecommunications…) */ area: boolean;
  words: string[];
}
export const KINDS: Record<Kind, KindInfo> = {
  sugar: { title: "Sugar packets and sticks", specs: ["packaging", "contents", "colours"], series: ["ref", "size", "weight", "closure", "printer", "packer"], size: "Packet size", sizeHint: "70 × 55 mm", numbered: true, area: false,
    words: ["sugar", "sugarpacket", "acucar", "azucar", "suiker", "suikerzakje", "suikerzakjes", "zucker", "sucre", "saqueta"] },
  stamp: { title: "Postage stamps", specs: ["denomination", "status", "perforation", "colours"], series: ["ref", "size", "printer"], size: "Stamp size", sizeHint: "40 × 30 mm", numbered: true, area: false,
    words: ["stamp", "selo", "postzegel", "philatel*", "filatel*"] },
  coin: { title: "Coins and banknotes", specs: ["denomination", "metal", "mintMark"], series: ["ref", "size", "weight"], size: "Diameter", sizeHint: "25.75 mm", numbered: true, area: false,
    words: ["coin", "moeda", "munt", "munten", "numismat*", "banknote", "nota"] },
  lanyard: { title: "Lanyards and keycords", specs: ["material", "colours", "attachment", "width"], series: ["size"], size: "Width", sizeHint: "20 mm", numbered: false, area: true,
    words: ["lanyard", "keycord", "fita", "fitas", "koord", "cordao", "cordon"] },
  pin: { title: "Pins and badges", specs: ["material", "hardware", "colours"], series: ["ref", "size"], size: "Pin size", sizeHint: "25 mm", numbered: true, area: true,
    words: ["pin", "cracha", "badge", "emblema", "patch", "speld", "speldje", "speldjes"] },
  other: { title: "Something else", specs: [], series: ["ref", "size"], size: "Item size", sizeHint: "70 × 55 mm", numbered: true, area: false, words: [] },
};
export const KIND_ORDER: Kind[] = ["lanyard", "pin", "sugar", "stamp", "coin", "other"];

const wordsOf = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/[^a-z]+/).filter(Boolean);
// a word, its plural ("pins", "selos"), or a stem marked with * ("philatelic")
const fits = (w: string, x: string) => (x.endsWith("*") ? w.startsWith(x.slice(0, -1)) : w === x || w === `${x}s` || w === `${x}es`);
const read = (s: string): Kind | undefined => { const words = wordsOf(s); return (Object.keys(KINDS) as Kind[]).find((k) => words.some((w) => KINDS[k].words.some((x) => fits(w, x)))); };
/** The kind of a collection, or of an item in it. */
export function kindOf(c: { name: string; kind?: string } | undefined, category = ""): Kind {
  if (c?.kind && c.kind in KINDS) return c.kind as Kind;
  return read(c?.name ?? "") ?? read(category) ?? "other";
}
