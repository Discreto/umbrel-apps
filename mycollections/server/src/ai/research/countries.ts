/**
 * Countries named in a text (1.10.3), in English, Portuguese, Spanish, French, German, Dutch and Italian, and in
 * the country's own script where it isn't Latin. Used to keep pages, names and facts about an item from another
 * country away from this one: a Spanish "Correos" pin got the name of a Russian postal pin ("Historia del Correo de
 * Rusia") from a shop page. Whole words only; a fixed list (no web content decides what counts).
 */
import { normal } from "./sources.js";

const COUNTRIES: Record<string, string[]> = {
  portugal: ["portugal", "portogallo", "portugália", "portuguese", "português", "portuguesa", "portugués", "portugiesisch", "portugees"],
  spain: ["spain", "spanish", "espanha", "espanhol", "espanhola", "españa", "espana", "español", "española", "espagne", "spanien", "spanje", "spagna"],
  france: ["france", "french", "frança", "francês", "francia", "francés", "frankreich", "frankrijk", "francese"],
  germany: ["germany", "german", "alemanha", "alemão", "alemania", "alemán", "allemagne", "deutschland", "duitsland", "germania", "ddr"],
  netherlands: ["netherlands", "dutch", "holland", "países baixos", "holanda", "nederland", "pays-bas", "paesi bassi", "olanda"],
  belgium: ["belgium", "belgian", "bélgica", "belgique", "belgië", "belgien", "belgio"],
  italy: ["italy", "italian", "itália", "italia", "italiano", "italie", "italien"],
  "united kingdom": ["united kingdom", "britain", "british", "england", "reino unido", "royaume-uni", "großbritannien", "verenigd koninkrijk"],
  ireland: ["ireland", "irish", "irlanda", "irlande", "irland", "ierland"],
  "united states": ["united states", "usa", "u.s.a.", "american", "estados unidos", "états-unis", "vereinigte staaten", "verenigde staten", "stati uniti"],
  canada: ["canada", "canadian", "canadá"],
  brazil: ["brazil", "brazilian", "brasil", "brasileiro", "brasileira", "brésil", "brasilien", "brazilië"],
  mexico: ["mexico", "mexican", "méxico", "mexique", "mexiko"],
  argentina: ["argentina", "argentine", "argentinien", "argentinië"],
  russia: ["russia", "russian", "rússia", "russo", "russa", "rusia", "ruso", "rusa", "russie", "russland", "rusland", "россия", "россии", "российская", "ссср", "ussr", "soviet", "soviética", "soviético", "urss"],
  ukraine: ["ukraine", "ukrainian", "ucrânia", "ucrania", "oekraïne", "україна"],
  poland: ["poland", "polish", "polónia", "polonia", "pologne", "polen", "polska"],
  czechia: ["czechia", "czech republic", "czechoslovakia", "chéquia", "república checa", "tschechien", "tsjechië", "česko"],
  austria: ["austria", "austrian", "áustria", "autriche", "österreich", "oostenrijk"],
  switzerland: ["switzerland", "swiss", "suíça", "suiza", "suisse", "schweiz", "zwitserland", "svizzera"],
  sweden: ["sweden", "swedish", "suécia", "suecia", "suède", "schweden", "zweden", "sverige"],
  norway: ["norway", "norwegian", "noruega", "norvège", "norwegen", "noorwegen", "norge"],
  denmark: ["denmark", "danish", "dinamarca", "danemark", "dänemark", "denemarken", "danmark"],
  finland: ["finland", "finnish", "finlândia", "finlandia", "finlande", "finnland", "suomi"],
  greece: ["greece", "greek", "grécia", "grecia", "grèce", "griechenland", "griekenland", "ελλάδα"],
  turkey: ["turkey", "turkish", "turquia", "turquía", "turquie", "türkei", "turkije", "türkiye"],
  japan: ["japan", "japanese", "japão", "japón", "japon", "日本"],
  china: ["china", "chinese", "chine", "中国"],
  "south korea": ["south korea", "korean", "coreia do sul", "corea del sur", "corée du sud", "südkorea", "zuid-korea", "한국"],
  india: ["india", "indian", "índia", "inde", "indien"],
  australia: ["australia", "australian", "austrália", "australie", "australien", "australië"],
  "south africa": ["south africa", "áfrica do sul", "sudáfrica", "afrique du sud", "südafrika", "zuid-afrika"],
  angola: ["angola", "angolan", "angolano"],
  mozambique: ["mozambique", "moçambique", "mosambik"],
  "cape verde": ["cape verde", "cabo verde"],
  // 1.20.5: the rest of the World Cup and Euro teams and common issuing countries (a Havana Club lanyard's "Cuba" was "not a country")
  uruguay: ["uruguay", "uruguai", "uruguayan"], chile: ["chile", "chilean", "chileno", "chilena"], colombia: ["colombia", "colômbia", "colombian", "colombie", "kolumbien"],
  peru: ["peru", "perú", "pérou", "peruvian"], paraguay: ["paraguay", "paraguai"], ecuador: ["ecuador", "equador", "équateur"], bolivia: ["bolivia", "bolívia", "bolivie"],
  venezuela: ["venezuela"], cuba: ["cuba", "cuban", "cubano", "cubana", "kuba"], "dominican republic": ["dominican republic", "república dominicana"], jamaica: ["jamaica", "jamaïque", "jamaika"],
  "costa rica": ["costa rica"], honduras: ["honduras"], panama: ["panama", "panamá"], "el salvador": ["el salvador"], "trinidad and tobago": ["trinidad and tobago", "trinidad en tobago"],
  croatia: ["croatia", "croácia", "croacia", "croatie", "kroatien", "kroatië", "hrvatska"], serbia: ["serbia", "sérvia", "serbie", "serbien", "servië", "srbija"],
  slovenia: ["slovenia", "eslovénia", "eslovenia", "slovénie", "slowenien", "slovenië"], slovakia: ["slovakia", "eslováquia", "eslovaquia", "slovaquie", "slowakei", "slowakije"],
  hungary: ["hungary", "hungria", "hungría", "hongrie", "ungarn", "hongarije", "magyarország"], romania: ["romania", "roménia", "rumania", "roumanie", "rumänien", "roemenië"],
  bulgaria: ["bulgaria", "bulgária", "bulgarie", "bulgarien", "bulgarije"], scotland: ["scotland", "escócia", "escocia", "écosse", "schottland", "schotland"],
  wales: ["wales", "país de gales", "pays de galles"], "northern ireland": ["northern ireland", "noord-ierland"], iceland: ["iceland", "islândia", "islandia", "islande", "ijsland"],
  luxembourg: ["luxembourg", "luxemburgo", "luxemburg"], albania: ["albania", "albânia", "albanie", "albanien", "albanië"], "bosnia and herzegovina": ["bosnia and herzegovina", "bosnia", "bósnia"],
  "north macedonia": ["north macedonia", "macedonia", "macedónia"], montenegro: ["montenegro"], israel: ["israel"], egypt: ["egypt", "egipto", "egito", "égypte", "ägypten", "egypte"],
  morocco: ["morocco", "marrocos", "marruecos", "maroc", "marokko"], tunisia: ["tunisia", "tunísia", "túnez", "tunisie", "tunesien", "tunesië"], algeria: ["algeria", "argélia", "argelia", "algérie", "algerien", "algerije"],
  nigeria: ["nigeria", "nigéria"], ghana: ["ghana", "gana"], cameroon: ["cameroon", "camarões", "camerún", "cameroun", "kamerun"], senegal: ["senegal", "sénégal"],
  "ivory coast": ["ivory coast", "côte d'ivoire", "cote d'ivoire", "costa do marfim", "costa de marfil", "ivoorkust", "elfenbeinküste"],
  "saudi arabia": ["saudi arabia", "arábia saudita", "arabia saudí", "arabie saoudite", "saoedi-arabië"], qatar: ["qatar", "catar"], iran: ["iran", "irão", "irã"],
  "new zealand": ["new zealand", "nova zelândia", "nueva zelanda", "nouvelle-zélande", "neuseeland", "nieuw-zeeland"], thailand: ["thailand", "tailândia", "tailandia", "thaïlande"],
  vietnam: ["vietnam", "vietname", "viêt nam"], indonesia: ["indonesia", "indonésia", "indonésie", "indonesien", "indonesië"], philippines: ["philippines", "filipinas", "philippinen", "filipijnen"],
  "north korea": ["north korea", "coreia do norte", "noord-korea"], "guinea-bissau": ["guinea-bissau", "guiné-bissau"], "são tomé and príncipe": ["são tomé and príncipe", "são tomé e príncipe", "sao tome"],
  "east timor": ["east timor", "timor-leste", "timor leste"], macau: ["macau", "macao"],
};

const ALIASES = new Map<string, string>();
for (const [c, names] of Object.entries(COUNTRIES)) for (const n of names) ALIASES.set(normal(n), c);

/** The countries a text names (canonical English names). */
export function countriesIn(text: string): Set<string> {
  // "Made in China" says where it was made, not whose item it is.
  const t = ` ${normal(text).replace(/\b(made in|fabricado em|fabricado en|fabrique en|hergestellt in)\s+\S+/g, " ")} `;
  const out = new Set<string>();
  for (const [alias, c] of ALIASES) if (t.includes(` ${alias} `)) out.add(c);
  return out;
}

/** The item's country (from the form, the photo or the hint), as a canonical name, or "". */
export function countryOf(...texts: string[]): string {
  for (const x of texts) { const c = [...countriesIn(x)][0]; if (c) return c; }
  return "";
}

/** Does the text name another country than the item's, and not the item's own? (false when the item's is unknown) */
export function otherCountry(text: string, mine: string): boolean {
  if (!mine) return false;
  const named = countriesIn(text);
  return named.size > 0 && !named.has(mine);
}

/** The country of a website's country-code domain (1.18.6): "shopevora.com.br" → brazil; "" for .com, .org, .eu… */
const TLD: Record<string, string> = { pt: "portugal", es: "spain", fr: "france", de: "germany", nl: "netherlands", be: "belgium", it: "italy", uk: "united kingdom", ie: "ireland",
  us: "united states", ca: "canada", br: "brazil", mx: "mexico", ar: "argentina", ru: "russia", ua: "ukraine", pl: "poland", cz: "czechia", at: "austria", ch: "switzerland",
  se: "sweden", no: "norway", dk: "denmark", fi: "finland", gr: "greece", tr: "turkey", jp: "japan", cn: "china", kr: "south korea", in: "india", au: "australia", za: "south africa",
  ao: "angola", mz: "mozambique", cv: "cape verde" };
export function hostCountry(url: string): string {
  let h = ""; try { h = new URL(url).hostname.toLowerCase(); } catch { return ""; }
  return TLD[h.split(".").at(-1) ?? ""] ?? "";
}

/** A country as the item keeps it (1.20.8): its English name ("Brasil", "BRAZIL" → "Brazil"); text that names no country stays as it is. */
export function countryLabel(text: string): string {
  const t = text.trim();
  const c = countryOf(t);
  // only a whole country name, never a phrase that happens to hold one ("Portuguese India", "East Germany")
  if (!c || !COUNTRIES[c]!.some((w) => normal(w) === normal(t))) return t;
  return c.replace(/(^|\s)\p{Ll}/gu, (m) => m.toUpperCase()).replace(/ Of /g, " of ");
}
