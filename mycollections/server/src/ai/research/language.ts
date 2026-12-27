/**
 * Languages (1.25.0): the language of an item's text, from its readable words only, and the language to search in, from
 * the country shown. Fixed word lists; no web content decides what counts.
 */
import { countryOf } from "./countries.js";
import { brandOf } from "./issuers.js";
import { normal } from "./sources.js";

/** The language spoken by the collectors and sellers of a country (canonical names, as countries.ts). Countries with several are left out. */
const COUNTRY_LANGUAGE: Record<string, string> = {
  portugal: "Portuguese", brazil: "Portuguese", angola: "Portuguese", mozambique: "Portuguese", "cape verde": "Portuguese",
  spain: "Spanish", mexico: "Spanish", argentina: "Spanish", chile: "Spanish", colombia: "Spanish", peru: "Spanish", uruguay: "Spanish", cuba: "Spanish",
  france: "French", italy: "Italian", germany: "German", austria: "German", netherlands: "Dutch",
  "united kingdom": "English", ireland: "English", "united states": "English", australia: "English", "new zealand": "English",
};
export const countryLanguage = (country: string): string => COUNTRY_LANGUAGE[countryOf(country)] ?? "";

/** Everyday words that show which language a text is in: joining words, and what packets, pins and lanyards say. Names are never here. */
const EVERYDAY: Record<string, string> = {
  portuguese: "de da do das dos e em com para por uma um o os as no na não açúcar pacote saqueta café cafés sabor qualidade desde feliz festa feira câmara município coleção edição ano anos mágico cidade clube futebol jogos campanha lote bom dia obrigado produto fabricado",
  spanish: "de del la el los las y en con para por una un no azúcar sobre café cafés sabor calidad desde feliz fiesta feria ayuntamiento colección edición año años ciudad club fútbol juegos campaña buen día gracias producto fabricado",
  italian: "di del della dei delle il lo la gli e in con per una un non zucchero bustina caffè gusto qualità dal felice festa fiera comune collezione edizione anno anni città calcio giochi campagna buon giorno grazie prodotto semolato raffinato",
  french: "de du des le la les et en avec pour par une un ne pas sucre sachet café goût qualité depuis joyeux fête foire mairie collection édition année ans ville football jeux campagne bonjour merci produit fabriqué",
  german: "der die das und mit für von ein eine nicht zucker kaffee geschmack qualität seit fest messe stadt sammlung ausgabe jahr jahre verein fußball spiele guten tag danke produkt hergestellt",
  dutch: "de het een en van met voor je uit niet suiker koffie smaak kwaliteit sinds feest beurs stad verzameling editie jaar jaren club voetbal spelen actie goede dag dank product speldje vrijheid comité",
  english: "the of and with for by from a an in not sugar packet coffee taste quality since happy festival fair city collection edition year years club football games team volunteer official good day thank you product made",
};
const WORDS = Object.fromEntries(Object.entries(EVERYDAY).map(([l, w]) => [l, new Set(w.split(" ").map(normal))]));

const wordsOf = (t: string) => normal(t).split(" ").filter((w) => /\p{L}/u.test(w));

/**
 * The language of the text, strictly from readable words (1.25.0). "Segafredo ZANETTI" and "DECA Crèm" on a sugar packet
 * are a brand and its blend: Segafredo being Italian doesn't make the text Italian, so the language is "". The photo
 * model's reading stands when words other than brand names are left, and, on an item of a known brand, when at least one
 * of them is an everyday word of that language.
 */
export function readableLanguage(claimed: string, text: string[], names: string[]): string {
  const lang = claimed.trim();
  if (!lang) return "";
  const brand = brandOf([...text, ...names]);
  const ofNames = new Set([...names, brand?.name ?? ""].flatMap(wordsOf));
  const rest = text.flatMap(wordsOf).filter((w) => !ofNames.has(w));
  if (!rest.length) return "";
  const known = WORDS[lang.toLowerCase()];
  return brand && known && !rest.some((w) => known.has(w)) ? "" : lang;
}
/** Is this the language of the country the item's brand comes from (Italian for Segafredo)? Then it was an assumption, not worth searching in. */
export const brandsOwnLanguage = (claimed: string, shown: string[]): boolean => {
  const b = brandOf(shown);
  return !!b && !!claimed && countryLanguage(b.country).toLowerCase() === claimed.trim().toLowerCase();
};

/**
 * The collectors' words for the kind of object in each language, the usual one first: for searches in the country's
 * language, and to give a title from a web page in the language of the app.
 */
export const COLLECTOR_WORDS: Record<string, { collection: string; kinds: Record<string, string[]> }> = {
  portuguese: { collection: "coleção", kinds: { "sugar packet": ["pacote de açúcar", "saqueta de açúcar", "pacotes de açúcar"], pin: ["pin", "alfinete"], lanyard: ["fita", "porta-crachás"] } },
  spanish: { collection: "colección", kinds: { "sugar packet": ["sobre de azúcar", "azucarillo", "sobres de azúcar", "sobre azúcar"], pin: ["pin", "insignia"], lanyard: ["lanyard", "cinta"] } },
  italian: { collection: "collezione", kinds: { "sugar packet": ["bustina di zucchero", "bustina zucchero", "bustine di zucchero"], pin: ["spilla", "pin"], lanyard: ["laccetto", "lanyard"] } },
  french: { collection: "collection", kinds: { "sugar packet": ["sachet de sucre", "sucre en sachet", "sachets de sucre"], pin: ["pin's", "épinglette"], lanyard: ["tour de cou", "lanyard"] } },
  german: { collection: "Sammlung", kinds: { "sugar packet": ["Zuckertütchen", "Zuckertüte", "Zuckerbeutel"], pin: ["Anstecker", "Pin"], lanyard: ["Schlüsselband", "Lanyard"] } },
  dutch: { collection: "verzameling", kinds: { "sugar packet": ["suikerzakje", "suikerzakjes"], pin: ["speldje", "pin"], lanyard: ["keycord", "koord"] } },
  english: { collection: "collection", kinds: { "sugar packet": ["sugar packet", "sugar sachet", "sugar packets"], pin: ["pin"], lanyard: ["lanyard"] } },
};

const split = (x: string) => x.split(" ").filter(Boolean);
/** Puts `to` in place of a phrase, compared word by word whatever its case or accents; null when the text doesn't hold it. */
function swap(text: string, phrase: string, to: string): string | null {
  const words = split(text), want = split(phrase).map(normal);
  const at = words.findIndex((_, i) => want.every((w, k) => i + k < words.length && normal(words[i + k]!) === w));
  return at < 0 ? null : [...words.slice(0, at), ...split(to), ...words.slice(at + want.length)].join(" ");
}
/** The first name of this kind of object in another language than `lang` that the text holds, or "". */
function foreignKind(text: string, kind: string, lang: string): string {
  const own = new Set((COLLECTOR_WORDS[lang]?.kinds[kind] ?? []).map(normal));
  return Object.entries(COLLECTOR_WORDS).filter(([l]) => l !== lang).flatMap(([, x]) => x.kinds[kind] ?? [])
    .filter((p) => !own.has(normal(p))).sort((a, b) => b.length - a.length).find((p) => swap(text, p, "") !== null) ?? "";
}
/**
 * A title from a web page in the language of the app (1.25.0): "sobre de azúcar Segafredo Zanetti" is "Segafredo Zanetti
 * sugar packet" in English and "Pacote de açúcar Segafredo Zanetti" in Portuguese. Only the name of the object is put in
 * the app's language, never the brand, series or other words; a title that names no object stays as it is.
 */
export function titleIn(title: string, kind: string, lang: "en" | "pt"): string {
  const l = lang === "pt" ? "portuguese" : "english", to = COLLECTOR_WORDS[l]?.kinds[kind]?.[0];
  const from = to ? foreignKind(title, kind, l) : "";
  if (!to || !from) return title;
  const rest = (swap(title, from, "") ?? title).replace(/^[\s,:–-]+|[\s,:–-]+$/g, "").trim();
  if (!rest) return title;
  return lang === "pt" ? `${to[0]!.toUpperCase()}${to.slice(1)} ${rest}` : `${rest[0]!.toUpperCase()}${rest.slice(1)} ${to}`;
}
/** A search with the object's name in this language: "Segafredo bustina zucchero" → "Segafredo pacote de açúcar" for an item from Portugal. */
export function kindIn(query: string, kind: string, lang: string): string {
  const to = COLLECTOR_WORDS[lang]?.kinds[kind]?.[0], from = to ? foreignKind(query, kind, lang) : "";
  // the English name stays: catalogues use it in every country
  return to && from && !COLLECTOR_WORDS.english!.kinds[kind]!.some((x) => normal(x) === normal(from)) ? swap(query, from, to) ?? query : query;
}

/**
 * The same words listed twice (1.25.0): "ZANETTI" next to "Segafredo ZANETTI" goes, as it is only read inside the longer
 * inscription. It stays when it is on a photograph that doesn't show the longer one, when it is the only clear reading,
 * and when it is a number or a year ("2003"), which is a printed date of its own.
 */
export function withoutRepeats<T extends { text: string; clear: boolean; photos?: number[] }>(text: T[]): T[] {
  return text.filter((t, i) => {
    const n = normal(t.text).trim();
    if (!n || /^[\d\s]+$/.test(n)) return true;
    return !text.some((x, k) => {
      const m = normal(x.text).trim();
      if (k === i || (t.clear && !x.clear) || !` ${m} `.includes(` ${n} `)) return false;
      if (m === n && (x.clear === t.clear ? k > i : false)) return false;   // the same words in another case: the first stays
      return !(t.photos?.length && x.photos?.length && t.photos.some((p) => !x.photos!.includes(p)));
    });
  });
}
