/**
 * Lyrics as text → what the stage shows. Used by the server (how many sung lines, keeping timings after an edit)
 * and by the web app (stage, preview, imports). No imports, no side effects.
 *
 * The text is what a person types or pastes:
 *   [Chorus] or Chorus:       a section label
 *   [Solo 0:24], [Intro]      a break without singing, with its length when known
 *   [Am]Words [G]words        chords inside a line (ChordPro)
 *   a line of only chords     belongs to the line under it; on its own, it is what the band plays there
 * Everything else is a sung line. Timings are one start time per sung line, in order.
 */
export interface Chord { at: number; name: string }
/** row = the line of the text it comes from (an import has its times per row). */
export interface Line { kind: "line"; index: number; row: number; text: string; chords: Chord[]; gap: boolean }
export interface Label { kind: "section"; text: string; gap: boolean }
export interface Break { kind: "break"; text: string; ms: number | null; gap: boolean }
/** Chords without words: an intro, a solo, the end. */
export interface Bars { kind: "chords"; names: string[]; gap: boolean }
export type Item = Line | Label | Break | Bars;

export const MAX_LYRICS = 20_000;
export const MAX_LINES = 600;
export const MAX_LINE = 500;

const CHORD = /^(?:N\.?C\.?|[A-G][#b♯♭]?(?:maj|min|dim|aug|sus|add|m|M|\+|-|°|ø)?\d{0,2}(?:(?:maj|sus|add|dim|aug|no|b|#|\+|-)\d{1,2}){0,3}(?:\/[A-G][#b♯♭]?)?)$/;
export const isChord = (s: string) => s.length <= 16 && CHORD.test(s);

const BREAK = /^(?:(?:guitar|piano|drum|bass|sax|guitarra)\s+)?(?:intro|solo|instrumental|interlude|break|introdução|interlúdio|pausa)(?:\s+(?:de\s+)?(?:guitarra|piano|bateria|baixo|saxofone|guitar))?$/i;
const SECTION = /^(?:verse|chorus|pre-?\s?chorus|post-?\s?chorus|bridge|outro|refrain|hook|coda|tag|ending|verso|estrofe|refrão|pré-?\s?refrão|ponte|final)(?:\s+\d{1,2})?(?:\s*\(?x\s?\d{1,2}\)?)?$/i;
const LENGTH = /^(.*?)\s+(\d{1,2}):([0-5]\d)$/;

function bracketed(inner: string): Label | Break | null {
  const text = inner.trim();
  if (!text) return null;
  const m = LENGTH.exec(text);
  if (m) return { kind: "break", text: m[1]!.trim(), ms: (Number(m[2]) * 60 + Number(m[3])) * 1000, gap: false };
  if (BREAK.test(text)) return { kind: "break", text, ms: null, gap: false };
  return { kind: "section", text, gap: false };
}

/** "Am    G/B   C" → the chords with their columns, or null when the line has a word that isn't one. */
function chordLine(line: string): Chord[] | null {
  const out: Chord[] = [];
  for (const m of line.matchAll(/\S+/g)) {
    const word = m[0].replace(/^\[(.+)\]$/, "$1");
    if (word === "|" || word === "-") continue;
    if (!isChord(word)) return null;
    out.push({ at: m.index, name: word });
  }
  // "A" alone may be a word that is sung; a single chord needs something a word can't have
  if (!out.length || (out.length === 1 && /^[A-G]$/.test(out[0]!.name) && !line.includes("["))) return null;
  return out;
}

/** "[Am]Hello [G]you" → the words, and where each chord goes. Brackets that aren't chords stay as they are. */
function inline(line: string): { text: string; chords: Chord[] } {
  let text = "", last = 0;
  const chords: Chord[] = [];
  for (const m of line.matchAll(/\[([^\]\[]{1,16})\]/g)) {
    if (!isChord(m[1]!)) continue;
    text += line.slice(last, m.index);
    chords.push({ at: text.length, name: m[1]! });
    last = m.index + m[0].length;
  }
  return { text: text + line.slice(last), chords };
}

export function parseLyrics(lyrics: string): Item[] {
  const items: Item[] = [];
  let index = 0, gap = false, waiting: Chord[] | null = null;
  const add = (i: Item) => { items.push({ ...i, gap: gap && items.length > 0 }); gap = false; };
  const alone = () => { if (waiting) add({ kind: "chords", names: waiting.map((c) => c.name), gap: false }); waiting = null; };
  for (const [row, raw] of lyrics.split("\n").slice(0, MAX_LINES).entries()) {
    const line = raw.slice(0, MAX_LINE).trimEnd();
    if (!line.trim()) { alone(); gap = true; continue; }
    const chords = chordLine(line);
    if (chords) { alone(); waiting = chords; continue; }
    const trimmed = line.trim();
    if (trimmed.startsWith("[") && trimmed.indexOf("]") === trimmed.length - 1) {
      const b = bracketed(trimmed.slice(1, -1));
      if (b) { alone(); add(b); continue; }
    }
    const bare = trimmed.replace(/:$/, "");
    if (SECTION.test(bare)) { alone(); add({ kind: "section", text: bare, gap: false }); continue; }
    if (BREAK.test(bare)) { alone(); add({ kind: "break", text: bare, ms: null, gap: false }); continue; }
    const lead = line.length - line.trimStart().length;
    const x = inline(line.slice(lead));
    if (x.chords.length) alone();
    const text = x.text.trim() || "…";
    const above: Chord[] = (waiting ?? []).map((c) => ({ at: Math.min(Math.max(0, c.at - lead), text.length), name: c.name }));
    waiting = null;
    add({ kind: "line", index: index++, row, text, chords: x.chords.length ? x.chords : above, gap: false });
  }
  alone();
  return items;
}

/** The items back as text, chords inside their lines: what the chords screen saves. */
export function writeLyrics(items: Item[]): string {
  const length = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.round(ms / 1000) % 60).padStart(2, "0")}`;
  return items.map((i) => {
    let text: string;
    if (i.kind === "section") text = `[${i.text}]`;
    else if (i.kind === "break") text = `[${i.text}${i.ms === null ? "" : ` ${length(i.ms)}`}]`;
    // in brackets, so a single C or A isn't taken for a word
    else if (i.kind === "chords") text = i.names.map((n) => `[${n}]`).join(" ");
    else {
      let last = 0; text = "";
      for (const c of [...i.chords].sort((a, b) => a.at - b.at)) { text += `${i.text.slice(last, c.at)}[${c.name}]`; last = c.at; }
      text += i.text.slice(last);
    }
    return (i.gap ? "\n" : "") + text;
  }).join("\n");
}

export const sungLines = (lyrics: string): string[] => parseLyrics(lyrics).flatMap((i) => (i.kind === "line" ? [i.text] : []));

const same = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * After an edit, each line that is still there keeps its time (longest common subsequence on the words, so a
 * corrected comma, a new verse or a removed line doesn't cost the whole timing). A line that changed in place,
 * between two lines that stayed, keeps its time too. New lines get none: the stage fills them in between.
 */
export function keepTimings(before: string, after: string, timings: (number | null)[]): (number | null)[] {
  const a = sungLines(before).map(same), b = sungLines(after).map(same);
  const n = a.length, m = b.length;
  const len = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    len[i]![j] = a[i] === b[j] ? len[i + 1]![j + 1]! + 1 : Math.max(len[i + 1]![j]!, len[i]![j + 1]!);
  const out: (number | null)[] = b.map(() => null);
  let i = 0, j = 0, fromI = 0, fromJ = 0;
  const changed = (toI: number, toJ: number) => { if (toI - fromI === toJ - fromJ) for (let k = 0; k < toI - fromI; k++) out[fromJ + k] = timings[fromI + k] ?? null; };
  while (i < n && j < m) {
    if (a[i] === b[j]) { changed(i, j); out[j] = timings[i] ?? null; i++; j++; fromI = i; fromJ = j; }
    else if (len[i + 1]![j]! >= len[i]![j + 1]!) i++;
    else j++;
  }
  changed(n, m);
  return out;
}
