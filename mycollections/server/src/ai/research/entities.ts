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

/** Windows-1252's letters in 0x80–0x9F, back to their byte (for text that was UTF-8 read as Windows-1252). */
const CP1252: Record<string, number> = { "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "ˆ": 0x88, "‰": 0x89, "Š": 0x8a, "‹": 0x8b, "Œ": 0x8c, "Ž": 0x8e,
  "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "˜": 0x98, "™": 0x99, "š": 0x9a, "›": 0x9b, "œ": 0x9c, "ž": 0x9e, "Ÿ": 0x9f };
/** Two or three letters that are one UTF-8 letter read as Latin-1 or Windows-1252: "MÃ¡gico", "â€™". */
const MOJIBAKE = /[ÂÃÅâ][\u0080-\u00bf€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/;
/**
 * Text that was UTF-8 read as Latin-1 / Windows-1252, repaired (1.19.4): "Pirilampo MÃ¡gico" becomes "Pirilampo
 * Mágico". Only when the whole text then reads as valid UTF-8; else as it was, without replacement marks (U+FFFD).
 */
export function repairText(s: string): string {
  let out = s;
  if (MOJIBAKE.test(s)) {
    const bytes: number[] = [];
    let ok = true;
    for (const ch of s) {
      const c = ch.codePointAt(0)!;
      if (c < 0x100) bytes.push(c);
      else if (CP1252[ch] !== undefined) bytes.push(CP1252[ch]!);
      else { ok = false; break; }
    }
    if (ok) {
      const fixed = Buffer.from(bytes).toString("utf8");
      if (!fixed.includes("\ufffd")) out = fixed;
    }
  }
  return out.replace(/\ufffd/g, "");
}
