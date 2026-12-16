/**
 * Countries and regions for "Country or region" (1.13.0): every ISO 3166-1 country and territory, the European
 * Union, and regions and former countries collectors use (England, the Azores, the Soviet Union…). Names in the
 * chosen language (the browser's own country names); flags from the shared kit, where one exists. An item keeps the
 * English name, so its value doesn't change with the language; names typed before (in English, Portuguese, or
 * a short form like "USA") are recognised and shown with their flag.
 */
export const COUNTRY_CODES = (
  "AC AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ " +
  "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET EU FI FJ FK FM FO FR " +
  "GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU IC ID IE IL IM IN IO IQ IR IS IT JE JM JO " +
  "JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR " +
  "MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO " +
  "RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TA TC TD TF TG TH TJ TK TL TM TN TO TR TT TV " +
  "TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW"
).split(" ");

/** Regions, parts of countries and former countries: no ISO code, so no flag; [English, Portuguese (Portugal)]. */
export const REGIONS: [string, string][] = [
  ["England", "Inglaterra"], ["Scotland", "Escócia"], ["Wales", "País de Gales"], ["Northern Ireland", "Irlanda do Norte"],
  ["Azores", "Açores"], ["Madeira", "Madeira"], ["Catalonia", "Catalunha"], ["Basque Country", "País Basco"], ["Galicia", "Galiza"], ["Andalusia", "Andaluzia"],
  ["Flanders", "Flandres"], ["Wallonia", "Valónia"], ["Bavaria", "Baviera"], ["Corsica", "Córsega"], ["Sicily", "Sicília"], ["Sardinia", "Sardenha"],
  ["Quebec", "Quebeque"], ["Hawaii", "Havai"], ["Tibet", "Tibete"],
  ["Europe", "Europa"], ["Africa", "África"], ["Asia", "Ásia"], ["North America", "América do Norte"], ["Central America", "América Central"], ["South America", "América do Sul"],
  ["Oceania", "Oceânia"], ["Middle East", "Médio Oriente"], ["Caribbean", "Caraíbas"], ["Scandinavia", "Escandinávia"], ["Benelux", "Benelux"], ["Iberian Peninsula", "Península Ibérica"], ["Balkans", "Balcãs"],
  ["Soviet Union", "União Soviética"], ["Yugoslavia", "Jugoslávia"], ["Czechoslovakia", "Checoslováquia"], ["East Germany", "Alemanha de Leste"], ["West Germany", "Alemanha Ocidental"],
  ["Portuguese India", "Índia Portuguesa"], ["Zaire", "Zaire"], ["Rhodesia", "Rodésia"], ["Ottoman Empire", "Império Otomano"], ["Austria-Hungary", "Áustria-Hungria"],
  ["International", "Internacional"],
];

/** Other ways a country is written ("USA", "Holland", "UK", "Russia"…): lower case, without accents. */
const ALIASES: Record<string, string> = {
  usa: "US", "u.s.a.": "US", us: "US", america: "US", "united states of america": "US", eua: "US", uk: "GB", "great britain": "GB", britain: "GB", "reino unido": "GB",
  holland: "NL", holanda: "NL", russia: "RU", "russian federation": "RU", "south korea": "KR", "north korea": "KP", "czech republic": "CZ", czechia: "CZ",
  "ivory coast": "CI", "cote d'ivoire": "CI", burma: "MM", "vatican": "VA", "vatican city": "VA", macao: "MO", "hong kong": "HK", turkey: "TR", turkiye: "TR",
  eu: "EU", "european union": "EU", "uniao europeia": "EU", "canary islands": "IC", canarias: "IC", "ilhas canarias": "IC",
};

const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
let named: Map<string, string> | null = null;
/** English and Portuguese names of every code, for recognising what was typed before. */
function byName(): Map<string, string> {
  if (named) return named;
  named = new Map();
  for (const l of ["en-GB", "pt-PT"]) {
    let dn: Intl.DisplayNames | null = null;
    try { dn = new Intl.DisplayNames([l], { type: "region" }); } catch { dn = null; }
    for (const c of COUNTRY_CODES) { const n = dn?.of(c); if (n && n !== c) named.set(plain(n), c); }
  }
  for (const [k, c] of Object.entries(ALIASES)) named.set(plain(k), c);
  return named;
}
let english: Intl.DisplayNames | null = null;
/** A code's English name (what an item keeps). */
export function englishName(code: string): string {
  try { english ??= new Intl.DisplayNames(["en-GB"], { type: "region" }); return english.of(code) || code; } catch { return code; }
}

const shown = new Map<string, Intl.DisplayNames | null>();
/** A code's name in a language (the browser's own names), else its English name. */
export function nameIn(code: string, lang: string): string {
  if (!shown.has(lang)) { try { shown.set(lang, new Intl.DisplayNames([lang], { type: "region" })); } catch { shown.set(lang, null); } }
  return shown.get(lang)?.of(code) || englishName(code);
}

export interface Place { code: string; english: string; label: string }
/** What a typed country or region is: its code (a country) or "" (a region), its English name, its name to show in `lang`. */
export function findPlace(text: string | null | undefined, lang = "en-GB"): Place | null {
  const v = plain(text ?? "");
  if (!v) return null;
  const up = v.toUpperCase();
  const code = COUNTRY_CODES.includes(up) ? up : byName().get(v);
  if (code) return { code, english: englishName(code), label: nameIn(code, lang) };
  const r = REGIONS.find(([en, pt]) => plain(en) === v || plain(pt) === v);
  return r ? { code: "", english: r[0], label: lang === "pt-PT" ? r[1] : r[0] } : null;
}

