/** The same chords, the way each instrument needs them: names in its own key, and what to hold down. */
import type { Item } from "@shared/lyrics";
import { noteName, notesOf, partsOf, transpose, usesFlats } from "./chords";

export const INSTRUMENTS = ["guitar", "ukulele", "piano", "bass", "trumpet", "alto"] as const;
export type Instrument = (typeof INSTRUMENTS)[number];
export const LABEL: Record<Instrument, string> = { guitar: "Guitar", ukulele: "Ukulele", piano: "Piano", bass: "Bass", trumpet: "Trumpet, tenor sax (B♭)", alto: "Alto sax (E♭)" };
export const isInstrument = (x: unknown): x is Instrument => INSTRUMENTS.includes(x as Instrument);

/** From the chord that sounds to the one this instrument reads. */
export const shiftOf = (i: Instrument, capo: number) => (i === "guitar" ? -capo : i === "trumpet" ? 2 : i === "alto" ? 9 : 0);

export const namesIn = (items: Item[]) => items.flatMap((i) => (i.kind === "line" ? i.chords.map((c) => c.name) : i.kind === "chords" ? i.names : []));

/** The lyrics with the chords as this instrument reads them. */
export function forInstrument(items: Item[], instrument: Instrument, capo: number): Item[] {
  const shift = shiftOf(instrument, capo), flats = usesFlats(namesIn(items), shift);
  const read = (name: string) => {
    if (instrument === "bass") { const p = partsOf(name); return p ? noteName(p.bass ?? p.root, flats) : name; }
    return transpose(name, shift, flats);
  };
  return items.map((i) => (i.kind === "line" ? { ...i, chords: i.chords.map((c) => ({ ...c, name: read(c.name) })) } : i.kind === "chords" ? { ...i, names: i.names.map(read) } : i));
}

// ---- strings: where to put the fingers (-1 = don't play this string)
const STRINGS = { guitar: [40, 45, 50, 55, 59, 64], ukulele: [67, 60, 64, 69] } as const;
/** The shapes every guitarist learns first, by what the chord is written as with sharps. */
const OPEN: Record<string, string> = {
  C: "x32010", D: "xx0232", E: "022100", G: "320003", A: "x02220", Dm: "xx0231", Em: "022000", Am: "x02210",
  C7: "x32310", D7: "xx0212", E7: "020100", G7: "320001", A7: "x02020", B7: "x21202", Dm7: "xx0211", Em7: "020000", Am7: "x02010",
  Cmaj7: "x32000", Dmaj7: "xx0222", Emaj7: "021100", Fmaj7: "xx3210", Gmaj7: "320002", Amaj7: "x02120",
  Dsus4: "xx0233", Esus4: "022200", Asus4: "x02230", Dsus2: "xx0230", Asus2: "x02200", Cadd9: "x32030", "G/B": "x20003", "D/F#": "200232", "C/G": "332010", "Am/G": "302210",
};
/** Shapes that slide up the neck, held down with one finger across: root on the lowest string, and on the one above it. */
const SLIDE: Record<string, [string, string]> = {
  "": ["022100", "x02220"], m: ["022000", "x02210"], "7": ["020100", "x02020"], m7: ["020000", "x02010"], maj7: ["021100", "x02120"], sus4: ["022200", "x02230"], sus2: ["", "x02200"],
};
const ALIAS: Record<string, string> = { M: "", maj: "", min: "m", "-": "m", min7: "m7", "-7": "m7", M7: "maj7", sus: "sus4" };
const frets = (s: string) => [...s].map((c) => (c === "x" ? -1 : Number(c)));

function search(tuning: readonly number[], notes: number[], bass: number): number[] {
  const want = new Set(notes), guitar = tuning.length === 6;
  let best: number[] = tuning.map(() => -1), top = -Infinity;
  for (let base = 0; base <= 9; base++) {
    const options = tuning.map((s) => [...(guitar ? [-1] : []), ...(want.has(s % 12) ? [0] : []), ...[0, 1, 2, 3].map((k) => base + k).filter((f) => f > 0 && want.has((s + f) % 12))]);
    const shape: number[] = [];
    const go = (k: number) => {
      if (k < tuning.length) { for (const f of options[k]!) { if (f === -1 && shape.some((x) => x >= 0)) continue; shape.push(f); go(k + 1); shape.pop(); } return; }
      const played = shape.flatMap((f, i) => (f < 0 ? [] : [tuning[i]! + f]));
      if (played.length < (guitar ? 4 : tuning.length)) return;
      const have = new Set(played.map((m) => m % 12)), held = shape.filter((f) => f > 0), low = Math.min(...held), fingers = held.filter((f) => f > low).length + (held.length ? 1 : 0);
      if (fingers > 4 || (guitar && played[0]! % 12 !== bass)) return;
      // all its notes first, then easy: low on the neck, few fingers, close together, open strings
      const s = have.size * 20 - held.reduce((a, f) => a + f, 0) * 0.8 - fingers * 1.5 - (held.length ? Math.max(...held) - low : 0) + played.length - (have.has(notes[0]!) ? 0 : 10);
      if (s > top) { top = s; best = [...shape]; }
    };
    go(0);
  }
  return best;
}
const known = new Map<string, number[] | null>();
/** Frets per string, lowest-sounding side first as on the neck; null when the name isn't a chord. */
export function fingering(name: string, on: "guitar" | "ukulele"): number[] | null {
  const id = `${on} ${name}`;
  if (!known.has(id)) known.set(id, finger(name, on));
  return known.get(id)!;
}
function finger(name: string, on: "guitar" | "ukulele"): number[] | null {
  const p = partsOf(name);
  if (!p) return null;
  const kind = ALIAS[p.kind] ?? p.kind;
  if (on === "ukulele" && kind === "m" && p.root === 4) return [0, 4, 3, 2];
  if (on === "guitar") {
    const open = OPEN[noteName(p.root, false) + kind + (p.bass === null ? "" : `/${noteName(p.bass, false)}`)];
    if (open) return frets(open);
    const slide = p.bass === null ? SLIDE[kind] : undefined;
    if (slide) {
      const shapes = slide.flatMap((s, i) => { const up = (p.root - (i ? 9 : 4) + 12) % 12 || 12; return s ? [{ up, at: frets(s).map((f) => (f < 0 ? f : f + up)) }] : []; });
      return shapes.sort((a, b) => a.up - b.up)[0]!.at;
    }
  }
  const notes = notesOf(p), all = p.bass !== null && on === "guitar" && !notes.includes(p.bass) ? [...notes, p.bass] : notes;
  // four strings can't hold more than four notes: the fifth is missed least
  const enough = on === "ukulele" && all.length > 4 ? all.filter((n) => n !== (p.root + 7) % 12).slice(0, 4) : all;
  return search(STRINGS[on], enough, p.bass ?? p.root);
}
/** The notes to play, from the root up, spelled for the instrument. */
export function noteNames(name: string, flats: boolean): string[] {
  const p = partsOf(name);
  if (!p) return [];
  const all = notesOf(p).sort((a, b) => ((a - p.root + 12) % 12) - ((b - p.root + 12) % 12));
  return [...(p.bass !== null && !all.includes(p.bass) ? [p.bass] : []), ...all].map((n) => noteName(n, flats));
}
/** The capo that turns the most of a song's chords into easy open ones, 0 when none helps. */
export function easyCapo(names: string[]): number {
  const all = names.filter((n) => partsOf(n));
  const easy = (capo: number) => all.filter((n) => { const f = fingering(transpose(n, -capo, false), "guitar"); return !!f && Math.max(...f) <= 3 && f.includes(0); }).length - capo * all.length * 0.02;
  let best = 0;
  for (let c = 1; c <= 7; c++) if (easy(c) > easy(best) + all.length * 0.1) best = c;
  return best;
}
