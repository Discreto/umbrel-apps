/**
 * An item's specifications (1.8.0), by kind of collection: pins and lanyards, stamps, coins. The kind comes from
 * the collection's name (English or Portuguese, "Pins", "Selos"…) or else the item's category; other collections
 * show none, but an item keeps and shows any it has. No browser APIs, so the tests use it too.
 */
export type SpecKey = "material" | "hardware" | "denomination" | "status" | "perforation" | "metal" | "mintMark" | "colours" | "attachment";
export const SPEC_FIELDS: Record<SpecKey, { label: string; placeholder: string }> = {
  material: { label: "Material / finish", placeholder: "e.g. hard enamel, gilt" },
  hardware: { label: "Hardware / backing", placeholder: "e.g. rubber clutch" },
  denomination: { label: "Denomination", placeholder: "e.g. €0.50 or 2 escudos" },
  status: { label: "Status", placeholder: "MNH, MH, used or on cover" },
  perforation: { label: "Perforation / watermark", placeholder: "e.g. perf 13½, no watermark" },
  metal: { label: "Metal / composition", placeholder: "e.g. bimetallic, nickel brass" },
  mintMark: { label: "Mint mark / edge", placeholder: "e.g. INCM, reeded edge" },
  colours: { label: "Colours", placeholder: "e.g. red, white, blue" },
  attachment: { label: "Clip / attachment", placeholder: "e.g. metal lobster clip, safety breakaway" },
};
// 1.19.1: lanyards have a clip, not a pin's backing; pins, lanyards and stamps show their colours
const KINDS: { words: string[]; keys: SpecKey[] }[] = [
  { words: ["stamp", "selo", "postzegel", "philatel*", "filatel*"], keys: ["denomination", "status", "perforation", "colours"] },
  { words: ["coin", "moeda", "munt", "munten", "numismat*", "banknote", "nota"], keys: ["denomination", "metal", "mintMark"] },
  { words: ["lanyard", "keycord", "fita", "fitas", "koord", "cordao", "cordon"], keys: ["material", "colours", "attachment"] },
  { words: ["pin", "cracha", "badge", "emblema", "patch", "speld", "speldje", "speldjes"], keys: ["material", "hardware", "colours"] },
];
/** The specification fields for a collection (and item category), in order. */
export function specsFor(collection: string, category = ""): SpecKey[] {
  const words = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/[^a-z]+/).filter(Boolean);
  // a word, its plural ("pins", "selos"), or a stem marked with * ("philatelic")
  const fits = (w: string, x: string) => (x.endsWith("*") ? w.startsWith(x.slice(0, -1)) : w === x || w === `${x}s` || w === `${x}es`);
  const match = (s: string) => KINDS.find((k) => words(s).some((w) => k.words.some((x) => fits(w, x))))?.keys;
  return match(collection) ?? match(category) ?? [];
}

/**
 * The photo's words for a specification in European Portuguese (1.19.1): colours and common materials, word by word;
 * any other word stays as it is. The AI reads the photo in British English.
 */
const PT: Record<string, string> = {
  red: "vermelho", white: "branco", blue: "azul", green: "verde", yellow: "amarelo", orange: "laranja", black: "preto", grey: "cinzento", gray: "cinzento",
  pink: "cor-de-rosa", purple: "roxo", brown: "castanho", gold: "dourado", silver: "prateado", teal: "azul-petróleo", navy: "azul-marinho", beige: "bege",
  turquoise: "turquesa", cream: "creme", bronze: "bronze", copper: "cobre", multicoloured: "multicolor", multicolor: "multicolor", "light blue": "azul-claro", "dark blue": "azul-escuro",
  metal: "metal", enamel: "esmalte", "hard enamel": "esmalte duro", "soft enamel": "esmalte mole", epoxy: "resina epóxi", fabric: "tecido", polyester: "poliéster", nylon: "nylon",
  plastic: "plástico", rubber: "borracha", leather: "couro", paper: "papel", cardboard: "cartão", glass: "vidro", wood: "madeira", ceramic: "cerâmica", brass: "latão",
  "zinc alloy": "liga de zinco", steel: "aço", aluminium: "alumínio", gilt: "dourado", "gold-tone": "dourado", "silver-tone": "prateado", printed: "impresso", woven: "tecido",
  embroidered: "bordado", glossy: "brilhante", matte: "mate", "metal lobster clip": "mosquetão metálico", "lobster clip": "mosquetão", clip: "mola", "safety breakaway": "fecho de segurança",
  "butterfly clutch": "fecho de borboleta", "rubber clutch": "fecho de borracha", "pin back": "alfinete", magnet: "íman", "key ring": "argola", "split ring": "argola",
};
export function specInPortuguese(v: string): string {
  return v.split(/,\s*/).map((x) => { const k = x.trim().toLowerCase(); return PT[k] ?? x.trim(); }).join(", ");
}
