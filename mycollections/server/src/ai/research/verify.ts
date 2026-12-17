/**
 * Sentence-level check of the written descriptions (1.11.0). Before, only numbers and links were checked, so a
 * small model could still write "issued by Correos to mark the history of the Spanish post" or "on the back…"
 * with nothing behind it. Now every sentence is checked, deterministically, against what the photo model saw and
 * the facts verified on pages about this item:
 *  - every number in it is in that evidence;
 *  - every name in it (a capitalised word past the sentence's first) is in that evidence;
 *  - every country it names is the item's or one the evidence names;
 *  - official status, maker or issuer ("official", "issued by", "licenciado"…) needs a verified fact about the object;
 *  - meaning or symbolism ("commemorates", "symbolises", "homenageia"…) needs a verified fact;
 *  - the back or reverse ("on the back", "no verso") needs a back seen in the photos;
 * A sentence that fails one rule is dropped whole, with the reason. The English and Portuguese texts are written as
 * the same parts with the same sentences: when a part has as many sentences in both, a sentence dropped in English
 * is dropped in Portuguese too (the Portuguese can't be compared word for word with English evidence).
 * Fixed word lists only: nothing from a web page decides what a rule is.
 */
import { normal, STOP } from "./sources.js";
import { countriesIn } from "./countries.js";

export interface Evidence {
  /** what the photo model saw, the owner's hint and the form: inscriptions, logos, marks, features, summary */
  seen: string;
  /** facts verified on pages about this item (maker, year, series, object claims) */
  objectFacts: string[];
  /** verified background facts about what the item shows (event, organisation, place) */
  subjectFacts: string[];
  /** a back or reverse side was seen in the photos */
  backSeen: boolean;
  /** the item's country, canonical ("spain"), or "" */
  country: string;
  /** the text read clearly on the item, the owner's hint and the facts: what a quotation may quote (1.19.4) */
  quotable?: string;
}
export interface Dropped { sentence: string; lang: "en" | "pt"; why: string }

// Fixed word lists, matched on whole words of the sentence without accents (verify.ts compares text, it runs no
// regular expression on the model's words): a stem ends in "*" and matches any word that starts with it.
const OFFICIAL = ["official", "officially", "licensed", "licenced", "authorised", "authorized", "issued by", "produced by", "made by", "manufactured by", "commissioned", "distributed by",
  "oficial", "oficiais", "oficialmente", "licenciad*", "autorizad*", "emitid* pel*", "produzid* pel*", "fabricad* pel*", "feit* pel*", "encomendad*", "distribuid* pel*"];
const MEANING = ["symbol*", "represent*", "commemorat*", "celebrat*", "tribute", "homage", "honour*", "honor*", "evok*", "signif*", "meaning*", "embod*", "marks the", "marked the", "marking the", "in memory",
  "simboli*", "simbolo*", "comemor*", "celebr*", "homenage*", "evoc*", "significad*", "assinal*", "em memoria", "alusao", "alusiv*"];
const BACK = ["back", "backside", "backsides", "reverse", "rear", "backstamp", "verso", "reverso", "traseira", "parte de tras", "costas"];
/** Does the text hold one of these words or phrases (accents and case aside)? */
export function says(text: string, words: string[]): boolean {
  const t = normal(text).split(" ");
  return words.some((p) => {
    const parts = p.split(" ");
    for (let i = 0; i + parts.length <= t.length; i++) {
      if (parts.every((w, k) => (w.endsWith("*") ? t[i + k]!.startsWith(w.slice(0, -1)) : t[i + k] === w))) return true;
    }
    return false;
  });
}
/** words that are capitalised for grammar, not because they name something */
const CAPS_OK = new Set(["i", "it", "its", "the", "this", "these", "a", "an", "o", "a", "os", "as", "um", "uma", "este", "esta", "estes", "estas", "no", "na", "nos", "nas", "em", "de", "do", "da", "e", "and", "on", "in", "at",
  "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december",
  "janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"]);

/** Numbers of 2+ digits as written ("50,000", "1992"), without thousands separators. */
const numbers = (s: string) => [...new Set((s.match(/\d{1,3}(?:[,.  ]\d{3})+(?!\d)|\d{2,}/g) ?? []).map((n) => n.replace(/[,.  ]/g, "")))];
const stem = (w: string) => w.replace(/s$/, "").slice(0, 6);
const contentWords = (t: string) => [...new Set(normal(t).split(" ").filter((w) => w.length >= 4 && !STOP.has(w) && !/^\d+$/.test(w)).map(stem))];
/** The names in a sentence: capitalised or all-caps words past its first word, and a first word in capitals. */
const isLetter = (c: string) => c.toLowerCase() !== c.toUpperCase();
const isWordChar = (c: string) => isLetter(c) || (c >= "0" && c <= "9");
/** A word without the punctuation around it. */
function bare(w: string): string {
  const cs = [...w];
  let a = 0, b = cs.length;
  while (a < b && !isWordChar(cs[a]!)) a++;
  while (b > a && !isWordChar(cs[b - 1]!)) b--;
  return cs.slice(a, b).join("");
}
export function namesIn(sentence: string): string[] {
  const words = [...sentence].map((c) => ("“”\"'‘’«»()[]".includes(c) ? " " : c)).join("").split(" ").filter(Boolean);
  const out: string[] = [];
  words.forEach((w0, i) => {
    const w = bare(w0), first = [...w][0] ?? "";
    if (!w || !isLetter(first) || first !== first.toUpperCase()) return;
    const caps = w.length >= 2 && w === w.toUpperCase() && [...w].filter(isLetter).length >= 2;
    // the first word is capitalised anyway; after a full stop, a colon or a dash too
    const before = words[i - 1] ?? "", end = [...before].at(-1) ?? "";
    const starts = i === 0 || ".:;!?–—".includes(end);
    if (starts && !caps) return;
    if (CAPS_OK.has(w.toLowerCase())) return;
    out.push(w);
  });
  return out;
}

/**
 * The sentences of a text, as written: a full stop with no space after it ("ebay.com", "olx.pt", "3.5") is inside a
 * sentence, never the end of one, so it is never rejoined as "ebay. com" (1.19.4).
 */
export function sentencesOf(text: string): string[] {
  return (text.replace(/\s+/g, " ").match(/(?:[^.!?]|[.!?](?=[^\s.!?"”’»]))+(?:[.!?]+["”’»]?|$)/g) ?? []).map((s) => s.trim()).filter(Boolean);
}

/** The names in a sentence that neither the photo nor a fact gives. */
export function unknownNames(sentence: string, ev: Evidence): string[] {
  const all = ` ${normal([ev.seen, ...ev.objectFacts, ...ev.subjectFacts].join(" "))} `;
  return namesIn(sentence).filter((w) => !all.includes(` ${normal(w)}`) && !countriesIn(w).size);
}
/** Why a sentence isn't backed by the evidence, or "" when it is. Rules that compare words run on English only. */
export function unsupported(sentence: string, ev: Evidence, lang: "en" | "pt"): string {
  const facts = [...ev.objectFacts, ...ev.subjectFacts];
  const digits = normal([ev.seen, ...facts].join(" ")).replace(/(\d)\s(?=\d{3}\b)/g, "$1");
  const n = numbers(sentence).find((x) => !digits.split(/\D+/).includes(x));
  if (n) return `It gives ${n}, which no fact holds.`;
  // a quotation of text the item doesn't clearly show ("including 'FIMFA pt'"): read into stylised lettering (1.19.4)
  if (ev.quotable !== undefined) {
    const have = ` ${normal(ev.quotable)} `;
    const q = [...sentence.matchAll(/(?:^|[\s(])['‘“"«]([^'’”"»]{2,60})['’”"»](?![\p{L}])/gu)].map((m) => m[1]!).find((x) => normal(x) && !have.includes(` ${normal(x)} `));
    if (q) return `It quotes “${q}”, which isn't read clearly on the item.`;
  }
  const known = countriesIn([ev.seen, ...facts].join(" "));
  if (ev.country) known.add(ev.country);
  const country = [...countriesIn(sentence)].find((c) => !known.has(c));
  if (country) return "It names a country that no fact or the photo gives.";
  // names in Portuguese are often Portugal's words for an English name ("Jogos" for "Games"): checked through the English
  const name = lang === "en" ? unknownNames(sentence, ev)[0] : undefined;
  if (name) return `It names “${name}”, which no fact or the photo gives.`;
  // overlap with the evidence: English only (the evidence is in English and in the item's own language)
  const overlap = (pool: string[]) => {
    if (lang !== "en") return 1;
    const cw = contentWords(sentence), have = new Set(contentWords(pool.join(" ")));
    return cw.length ? cw.filter((w) => have.has(w)).length / cw.length : 1;
  };
  if (says(sentence, OFFICIAL)) {
    const marks = says(ev.seen, ["official", "licensed", "licenced", "oficial", "licenciad*"]);
    if (!ev.objectFacts.length && !marks) return "It says who made, issued or licensed it, or that it is official, and no page about this item says so.";
    if (overlap([...ev.objectFacts, ev.seen]) < 0.5) return "It says who made, issued or licensed it, or that it is official, and no page about this item says so.";
  }
  if (says(sentence, MEANING)) {
    if (!facts.length) return "It says what the item means or commemorates, and no verified fact says so.";
    if (overlap(facts) < 0.5) return "It says what the item means or commemorates, and no verified fact says so.";
  }
  if (says(sentence, BACK)) {
    if (!ev.backSeen) return "It describes the back, and no photo shows the back.";
    if (overlap([ev.seen]) < 0.5) return "It describes the back, and no photo shows the back.";
  }
  return "";
}

/**
 * The three parts of each language, checked sentence by sentence. Returns the kept text of each part and what
 * was dropped, with why.
 */
export function checkParts(en: Record<string, string>, pt: Record<string, string>, ev: Evidence): { en: Record<string, string>; pt: Record<string, string>; dropped: Dropped[] } {
  const dropped: Dropped[] = [];
  const outEn: Record<string, string> = {}, outPt: Record<string, string> = {};
  for (const k of new Set([...Object.keys(en), ...Object.keys(pt)])) {
    const se = sentencesOf(en[k] ?? ""), sp = sentencesOf(pt[k] ?? "");
    const whyEn = se.map((s) => unsupported(s, ev, "en"));
    const paired = se.length === sp.length;
    const whyPt = sp.map((s, i) => unsupported(s, ev, "pt") || (paired && whyEn[i] ? whyEn[i]! : ""));
    // not paired: a Portuguese sentence that holds a name the English lost, or makes a claim of a kind it lost, goes too
    if (!paired && whyEn.some(Boolean)) {
      const lost = se.filter((_, i) => whyEn[i]).flatMap((x) => unknownNames(x, ev)).map((w) => normal(w));
      sp.forEach((s, i) => {
        if (whyPt[i]) return;
        const t = ` ${normal(s)} `;
        if (lost.some((w) => t.includes(` ${w} `)) || says(s, OFFICIAL) || says(s, MEANING) || says(s, BACK)) whyPt[i] = "The English text lost this claim: it wasn't backed by a fact.";
      });
    }
    se.forEach((s, i) => { if (whyEn[i]) dropped.push({ sentence: s, lang: "en", why: whyEn[i]! }); });
    sp.forEach((s, i) => { if (whyPt[i]) dropped.push({ sentence: s, lang: "pt", why: whyPt[i]! }); });
    outEn[k] = se.filter((_, i) => !whyEn[i]).join(" ");
    outPt[k] = sp.filter((_, i) => !whyPt[i]).join(" ");
  }
  return { en: outEn, pt: outPt, dropped };
}
