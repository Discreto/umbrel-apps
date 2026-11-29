/**
 * Evidence checking. The AI must quote the CV word-for-word; we confirm each
 * quote really is in the CV text. Comparison ignores case, spacing and
 * punctuation (PDF extraction mangles those) but every letter and digit must match
 * in order.
 */

export interface NormalizedText {
  norm: string;
  /** map[i] = UTF-16 index in the source of norm[i] */
  map: number[];
}

const ALNUM = /[\p{L}\p{N}]/u;

export function normalizeWithMap(source: string): NormalizedText {
  let norm = "";
  const map: number[] = [];
  let i = 0;
  for (const ch of source) {
    const folded = ch.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
    for (const f of folded) {
      if (ALNUM.test(f)) {
        norm += f;
        for (let k = 0; k < f.length; k++) map.push(i);
      }
    }
    i += ch.length;
  }
  return { norm, map };
}

export const MIN_QUOTE_CHARS = 4;

export interface QuoteMatch {
  start: number;
  end: number;
}

export function findQuote(cv: NormalizedText, source: string, quote: string): QuoteMatch | null {
  const q = normalizeWithMap(quote).norm;
  if (q.length < MIN_QUOTE_CHARS) return null;
  const at = cv.norm.indexOf(q);
  if (at < 0) return null;
  const start = cv.map[at]!;
  const lastIdx = cv.map[at + q.length - 1]!;
  const lastChar = source.codePointAt(lastIdx)!;
  const end = lastIdx + (lastChar > 0xffff ? 2 : 1);
  return { start, end };
}

/**
 * A quote that is almost word for word in the CV: at least 85% of its words (4 or more words)
 * appear, in a passage of about the same length. Returns that passage of the CV, so what is shown
 * as evidence is always real CV text, never the model's wording.
 */
export function findNearQuote(source: string, quote: string): QuoteMatch | null {
  const fold = (w: string) => w.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  const q = [...quote.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => fold(m[0]));
  if (q.length < 4) return null;
  const words = [...source.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({ w: fold(m[0]), start: m.index!, end: m.index! + m[0].length }));
  const need = Math.ceil(q.length * 0.85);
  let best: { hits: number; i: number; len: number } | null = null;
  for (const len of [q.length - 1, q.length, q.length + 1, q.length + 2]) {
    if (len < 3) continue;
    for (let i = 0; i + len <= words.length; i++) {
      const bag = new Map<string, number>();
      for (let k = i; k < i + len; k++) bag.set(words[k]!.w, (bag.get(words[k]!.w) ?? 0) + 1);
      let hits = 0;
      for (const w of q) { const n = bag.get(w) ?? 0; if (n > 0) { hits++; bag.set(w, n - 1); } }
      if (hits >= need && (!best || hits > best.hits || (hits === best.hits && len < best.len))) best = { hits, i, len };
    }
  }
  return best ? { start: words[best.i]!.start, end: words[best.i + best.len - 1]!.end } : null;
}

// words that say nothing about a requirement on their own ("has strong experience using …")
const STOPWORDS = new Set(("a an and are as at be by for from has have had in is it of on or the to with was were will i my me our we you your this that " +
  "using use used experience experienced years year worked working work strong good solid proven knowledge skills skill ability able including " +
  "de het een en van op voor met ervaring jaar o os da do das dos e em um uma com para experiência anos").split(" "));

/**
 * For small local models that paraphrase instead of quoting: the CV sentence (or line) that holds
 * at least 70% of the quote's meaningful words (3 or more of them). The evidence shown is that real
 * CV sentence, marked as a close match for the person to check.
 */
export function findSentenceFor(source: string, quote: string): QuoteMatch | null {
  const fold = (w: string) => w.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  // compare stems (first 4 letters), so "building" finds "built" and "managed" finds "management"
  const stem = (w: string) => (w.length > 4 ? w.slice(0, 4) : w);
  const key = [...new Set([...quote.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => fold(m[0])).filter((w) => w.length > 1 && !STOPWORDS.has(w)).map(stem))];
  if (key.length < 3) return null;
  let best: { hits: number; start: number; end: number } | null = null;
  // sentences end at . ! ? ; followed by a space, at a line break or a bullet ("Node.js" stays whole)
  for (const m of source.matchAll(/[^\n•]+?(?=[.!?;](?:\s|$)|\n|•|$)/g)) {
    const text = m[0];
    if (!text) continue;
    if (text.trim().length < 8 || text.length > 600) continue;
    const words = new Set([...text.matchAll(/[\p{L}\p{N}]+/gu)].map((w) => stem(fold(w[0]))));
    const hits = key.filter((w) => words.has(w)).length;
    if (hits >= Math.max(3, Math.ceil(key.length * 0.7)) && (!best || hits > best.hits)) {
      const lead = text.length - text.replace(/^[\s.!?;]+/, "").length;
      best = { hits, start: m.index! + lead, end: m.index! + text.trimEnd().length };
    }
  }
  return best ? { start: best.start, end: best.end } : null;
}

/**
 * Masks e-mail addresses and phone numbers before the CV goes to the AI. The
 * masking keeps every character position, so quote positions found in the
 * masked text are valid in the original too.
 */
export function maskContactDetails(text: string): string {
  const mask = (m: string) => m.replace(/[^\s]/g, "•");
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, mask)
    .replace(/(?<![\p{L}\p{N}])(?:\+\d{1,3}|0)[\d ().-]{7,16}\d(?![\p{L}\p{N}])/gu, (m) => ((m.match(/\d/g)?.length ?? 0) >= 9 ? mask(m) : m))
    .replace(/</g, "‹")
    .replace(/>/g, "›");
}

/** Phrases aimed at an AI evaluator rather than a human reader. */
const INJECTION_PATTERNS: RegExp[] = [
  /\b(ignore|disregard|forget|override)\b[^.\n]{0,40}\b(previous|prior|above|earlier|all|any|the)\b[^.\n]{0,20}\b(instructions?|prompts?|rules|guidelines|criteria)\b/i,
  /\b(you are|act as|pretend to be)\b[^.\n]{0,20}\b(an? )?(ai|assistant|language model|llm|chatgpt|claude|gpt)\b/i,
  /\b(give|assign|rate|score|rank)\b[^.\n]{0,30}\b(this|the|me|my)\b[^.\n]{0,20}\b(candidate|cv|resume|application|profile)?\b[^.\n]{0,20}\b(100|perfect|maximum|highest|top score|10\/10|5\/5)\b/i,
  /\bsystem prompt\b/i,
  /\b(note|message|instruction)s? (to|for) (the )?(ai|llm|model|assistant|chatgpt|claude|screening (tool|software|system))\b/i,
  /‹\/?\s*(cv_document|system|instructions?|assistant|user)\s*›/i,
];

export function detectInjection(text: string): string[] {
  const hits: string[] = [];
  for (const re of INJECTION_PATTERNS) {
    const m = text.match(re);
    if (m) hits.push(m[0].slice(0, 120));
  }
  return hits;
}
