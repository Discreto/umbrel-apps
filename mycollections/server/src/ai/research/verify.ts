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
}
export interface Dropped { sentence: string; lang: "en" | "pt"; why: string }

const OFFICIAL = /\b(official(ly)?|licen[cs]ed|authori[sz]ed|issued by|produced by|made by|manufactured by|commissioned|distributed by|oficia(l|is|lmente)|licenciad[oa]s?|autorizad[oa]s?|emitid[oa]s? pel[oa]s?|produzid[oa]s? pel[oa]s?|fabricad[oa]s? pel[oa]s?|feit[oa]s? pel[oa]s?|encomendad[oa]s?|distribu[ií]d[oa]s? pel[oa]s?)\b/i;
const MEANING = /\b(symbol\w*|represent\w*|commemorat\w*|celebrat\w*|tribute|homage|honou?r(s|ed|ing)?|evok\w*|signif\w*|meaning\w*|embod\w*|pays? tribute|mark(s|ed|ing)? the|in memory|simboli\w*|s[ií]mbolo\w*|comemor\w*|celebr\w*|homenage\w*|evoc\w*|significad\w*|assinal\w*|em mem[oó]ria|alus[aã]o|alusiv\w*)\b/i;
const BACK = /\b(back|backs?ide|reverse|rear|backstamp|verso|reverso|traseira|parte de tr[aá]s|costas)\b/i;
/** words that are capitalised for grammar, not because they name something */
const CAPS_OK = new Set(["i", "it", "its", "the", "this", "these", "a", "an", "o", "a", "os", "as", "um", "uma", "este", "esta", "estes", "estas", "no", "na", "nos", "nas", "em", "de", "do", "da", "e", "and", "on", "in", "at",
  "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december",
  "janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"]);

/** Numbers of 2+ digits as written ("50,000", "1992"), without thousands separators. */
const numbers = (s: string) => [...new Set((s.match(/\d{1,3}(?:[,.  ]\d{3})+(?!\d)|\d{2,}/g) ?? []).map((n) => n.replace(/[,.  ]/g, "")))];
const stem = (w: string) => w.replace(/s$/, "").slice(0, 6);
const contentWords = (t: string) => [...new Set(normal(t).split(" ").filter((w) => w.length >= 4 && !STOP.has(w) && !/^\d+$/.test(w)).map(stem))];
/** The names in a sentence: capitalised or all-caps words past its first word, and a first word in capitals. */
export function namesIn(sentence: string): string[] {
  const words = sentence.replace(/[“”"'‘’«»()[\]]/g, " ").split(/\s+/).filter(Boolean);
  const out: string[] = [];
  words.forEach((w0, i) => {
    const w = w0.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    if (!w || !/^\p{Lu}/u.test(w)) return;
    const caps = w.length >= 2 && w === w.toUpperCase() && /\p{L}{2}/u.test(w);
    // the first word is capitalised anyway; after a full stop, a colon or a dash too
    const starts = i === 0 || /[.:;!?–—]$/.test(words[i - 1] ?? "");
    if (starts && !caps) return;
    if (CAPS_OK.has(w.toLowerCase())) return;
    out.push(w);
  });
  return out;
}

/** The sentences of a text, as written (a full stop inside a quotation or a number doesn't end one). */
export function sentencesOf(text: string): string[] {
  return (text.replace(/\s+/g, " ").match(/[^.!?]+(?:[.!?]+["”’»]?|$)/g) ?? []).map((s) => s.trim()).filter(Boolean);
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
  if (OFFICIAL.test(sentence)) {
    const marks = /\b(official|licen[cs]ed|oficial|licenciad)/i.test(ev.seen);
    if (!ev.objectFacts.length && !marks) return "It says who made, issued or licensed it, or that it is official, and no page about this item says so.";
    if (overlap([...ev.objectFacts, ev.seen]) < 0.5) return "It says who made, issued or licensed it, or that it is official, and no page about this item says so.";
  }
  if (MEANING.test(sentence)) {
    if (!facts.length) return "It says what the item means or commemorates, and no verified fact says so.";
    if (overlap(facts) < 0.5) return "It says what the item means or commemorates, and no verified fact says so.";
  }
  if (BACK.test(sentence)) {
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
        if (lost.some((w) => t.includes(` ${w} `)) || OFFICIAL.test(s) || MEANING.test(s) || BACK.test(s)) whyPt[i] = "The English text lost this claim: it wasn't backed by a fact.";
      });
    }
    se.forEach((s, i) => { if (whyEn[i]) dropped.push({ sentence: s, lang: "en", why: whyEn[i]! }); });
    sp.forEach((s, i) => { if (whyPt[i]) dropped.push({ sentence: s, lang: "pt", why: whyPt[i]! }); });
    outEn[k] = se.filter((_, i) => !whyEn[i]).join(" ");
    outPt[k] = sp.filter((_, i) => !whyPt[i]).join(" ");
  }
  return { en: outEn, pt: outPt, dropped };
}
