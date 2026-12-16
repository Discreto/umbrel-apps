/**
 * HTML entities in text from pages, search services and models (1.16.0): "Pirilampo M&aacute;gico" and the
 * double-encoded "M&amp;aacute;gico" both become "Pirilampo Mágico" before anything is checked, compared or shown.
 * Decoding only ever gives text: callers still strip tags and "<" ">" afterwards, so "&lt;script&gt;" can't become
 * markup in the page [A05-3].
 */
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…",
  rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", laquo: "«", raquo: "»", middot: "·", bull: "•", deg: "°", ordm: "º", ordf: "ª", euro: "€", pound: "£",
  copy: "©", reg: "®", trade: "™", szlig: "ß", aelig: "æ", oslash: "ø", aring: "å", eth: "ð", thorn: "þ", iexcl: "¡", iquest: "¿", times: "×", shy: "" };
/** Accented letters by their mark: "aacute" = a + acute; "Ccedil" = C + cedilla. */
const MARKS: Record<string, string> = { acute: "́", grave: "̀", circ: "̂", tilde: "̃", uml: "̈", cedil: "̧", ring: "̊" };

function named(name: string): string | undefined {
  const lower = name.toLowerCase();
  if (NAMED[lower] !== undefined) return name[0] !== lower[0] && NAMED[lower]!.length === 1 ? NAMED[lower]!.toUpperCase() : NAMED[lower];
  const mark = MARKS[name.slice(1)];
  return mark && /^[A-Za-z]$/.test(name[0]!) ? (name[0]! + mark).normalize("NFC") : undefined;
}

const ENTITY = /&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi;
const once = (s: string) => s.replace(ENTITY, (m, e: string) => {
  if (e[0] === "#") { const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 31 && n < 0x110000 && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : " "; }
  return named(e) ?? m;
});

/** Text with its HTML entities decoded, twice at most (for text encoded twice); entities this doesn't know stay as written. */
export function decodeEntities(s: string): string {
  if (!s.includes("&")) return s;
  const one = once(s);
  return one.includes("&") ? once(one) : one;
}
