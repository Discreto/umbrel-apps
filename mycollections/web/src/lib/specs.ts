/**
 * An item's specifications (1.8.0), by kind of collection: pins and lanyards, stamps, coins. The kind comes from
 * the collection's name (English or Portuguese, "Pins", "Selos"…) or else the item's category; other collections
 * show none, but an item keeps and shows any it has. No browser APIs, so the tests use it too.
 */
import { KINDS, kindOf } from "./kinds.js";

export type SpecKey = "material" | "hardware" | "denomination" | "status" | "perforation" | "metal" | "mintMark" | "colours" | "attachment" | "width" | "packaging" | "contents";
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
  width: { label: "Width", placeholder: "e.g. 20 mm" },
  packaging: { label: "Packaging", placeholder: "e.g. packet, stick or cube" },
  contents: { label: "Contents", placeholder: "e.g. white sugar, sweetener" },
};
/** The specification fields for a collection (by its kind, or its name) and item category, in order (kinds.ts). */
export const specsFor = (collection: string, category = "", kind = ""): SpecKey[] => KINDS[kindOf({ name: collection, kind }, category)].specs;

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
