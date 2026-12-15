/**
 * An item's specifications (1.8.0), by kind of collection: pins and lanyards, stamps, coins. The kind comes from
 * the collection's name (English or Portuguese, "Pins", "Selos"…) or else the item's category; other collections
 * show none, but an item keeps and shows any it has. No browser APIs, so the tests use it too.
 */
export type SpecKey = "material" | "hardware" | "denomination" | "status" | "perforation" | "metal" | "mintMark";
export const SPEC_FIELDS: Record<SpecKey, { label: string; placeholder: string }> = {
  material: { label: "Material / finish", placeholder: "e.g. hard enamel, gilt" },
  hardware: { label: "Hardware / backing", placeholder: "e.g. rubber clutch" },
  denomination: { label: "Denomination", placeholder: "e.g. €0.50 or 2 escudos" },
  status: { label: "Status", placeholder: "MNH, MH, used or on cover" },
  perforation: { label: "Perforation / watermark", placeholder: "e.g. perf 13½, no watermark" },
  metal: { label: "Metal / composition", placeholder: "e.g. bimetallic, nickel brass" },
  mintMark: { label: "Mint mark / edge", placeholder: "e.g. INCM, reeded edge" },
};
const KINDS: { words: string[]; keys: SpecKey[] }[] = [
  { words: ["stamp", "selo", "postzegel", "philatel*", "filatel*"], keys: ["denomination", "status", "perforation"] },
  { words: ["coin", "moeda", "munt", "munten", "numismat*", "banknote", "nota"], keys: ["denomination", "metal", "mintMark"] },
  { words: ["pin", "cracha", "lanyard", "keycord", "fita", "badge", "emblema", "patch", "speld", "speldje", "speldjes"], keys: ["material", "hardware"] },
];
/** The specification fields for a collection (and item category), in order. */
export function specsFor(collection: string, category = ""): SpecKey[] {
  const words = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/[^a-z]+/).filter(Boolean);
  // a word, its plural ("pins", "selos"), or a stem marked with * ("philatelic")
  const fits = (w: string, x: string) => (x.endsWith("*") ? w.startsWith(x.slice(0, -1)) : w === x || w === `${x}s` || w === `${x}es`);
  const match = (s: string) => KINDS.find((k) => words(s).some((w) => k.words.some((x) => fits(w, x))))?.keys;
  return match(collection) ?? match(category) ?? [];
}
