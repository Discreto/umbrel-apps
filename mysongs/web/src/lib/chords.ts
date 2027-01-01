/** Chord names as music: what notes they hold, and the same chord moved up or down. No imports of the app. */
const SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const LETTER: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const mod = (n: number) => ((n % 12) + 12) % 12;
const note = (s: string) => mod(LETTER[s[0]!]! + (/[#♯]/.test(s) ? 1 : /[b♭]/.test(s) ? -1 : 0));

export interface ChordParts { root: number; /** what comes after the root: m7, sus4… */ kind: string; bass: number | null }
export function partsOf(name: string): ChordParts | null {
  const m = /^([A-G][#b♯♭]?)([^/]*)(?:\/([A-G][#b♯♭]?))?$/.exec(name);
  return m ? { root: note(m[1]!), kind: m[2]!, bass: m[3] ? note(m[3]) : null } : null;
}
export const noteName = (pc: number, flats: boolean) => (flats ? FLAT : SHARP)[mod(pc)]!;
export const nameOf = (c: ChordParts, flats: boolean) => noteName(c.root, flats) + c.kind + (c.bass === null ? "" : `/${noteName(c.bass, flats)}`);

/** The keys written with flats: F, Bb, Eb, Ab, Db and their minors (and Gb). */
const FLAT_KEYS = new Set([5, 10, 3, 8, 1]);
const isMinor = (kind: string) => /^(?:m(?!aj)|min|-)/.test(kind);
/** Sharps or flats for these chords: as the person wrote them where they did, moved along with the key otherwise. */
export function usesFlats(names: string[], shift = 0): boolean {
  if (!shift) { const f = names.filter((n) => /[b♭]/.test(n.replace(/b\d/g, ""))).length, s = names.filter((n) => /[#♯]/.test(n.replace(/#\d/g, ""))).length; if (f || s) return f > s; }
  const k = keyOf(names);
  return k ? FLAT_KEYS.has(mod(k.root + (k.minor ? 3 : 0) + shift)) : false;
}
export function transpose(name: string, shift: number, flats: boolean): string {
  const p = partsOf(name);
  return p && mod(shift) ? nameOf({ root: mod(p.root + shift), kind: p.kind, bass: p.bass === null ? null : mod(p.bass + shift) }, flats) : name;
}

/** Semitones above the root. What isn't recognised falls back to the plain chord. */
export function intervals(kind: string): number[] {
  const k = kind.replace("♭", "b").replace("♯", "#");
  const dim = /^(?:dim|°)/.test(k), half = k.startsWith("ø"), aug = /^(?:aug|\+)/.test(k), minor = isMinor(k);
  const out = new Set<number>([0]);
  if (/sus2/.test(k)) out.add(2); else if (/sus/.test(k)) out.add(5); else if (!/^5/.test(k)) out.add(minor || dim || half ? 3 : 4);
  out.add(dim || half || /b5/.test(k) ? 6 : aug || /#5/.test(k) ? 8 : 7);
  const maj7 = /(?:maj|M)(?:7|9|11|13)/.test(k), added = /add/.test(k);
  if (maj7) out.add(11); else if (dim && /7/.test(k)) out.add(9); else if (!added && /(?:^|[a-z-])(?:7|9|11|13)/.test(k)) out.add(10); else if (half) out.add(10);
  if (/6/.test(k)) out.add(9);
  if (/9/.test(k)) out.add(/b9/.test(k) ? 1 : /#9/.test(k) ? 3 : 2);
  if (/11/.test(k)) out.add(/#11/.test(k) ? 6 : 5);
  if (/13/.test(k)) out.add(/b13/.test(k) ? 8 : 9);
  if (/add(?:2|4)/.test(k)) out.add(/add2/.test(k) ? 2 : 5);
  return [...out];
}
export const notesOf = (p: ChordParts) => intervals(p.kind).map((i) => mod(p.root + i));

/** The key a song's chords are in: the one most of their notes belong to, the first and last chord counting extra. */
export function keyOf(names: string[]): { root: number; minor: boolean } | null {
  const chords = names.map(partsOf).filter((p): p is ChordParts => p !== null);
  if (!chords.length) return null;
  const MAJOR = [0, 2, 4, 5, 7, 9, 11];
  let best = { root: 0, minor: false }, top = -Infinity;
  for (let root = 0; root < 12; root++) for (const minor of [false, true]) {
    const tonic = minor ? root + 9 : root, scale = new Set(MAJOR.map((i) => mod(root + i)));
    let score = 0;
    chords.forEach((c, i) => {
      for (const n of notesOf(c)) score += scale.has(n) ? 1 : -2;
      const home = c.root === mod(tonic) && isMinor(c.kind) === minor;
      if (home) score += 0.6 + (i === 0 ? 2 : 0) + (i === chords.length - 1 ? 3 : 0);
      if (c.root === mod(tonic + 7) && !isMinor(c.kind)) score += 0.4;
    });
    if (score > top) { top = score; best = { root: mod(tonic), minor }; }
  }
  return best;
}
export const keyName = (k: { root: number; minor: boolean }) => noteName(k.root, FLAT_KEYS.has(mod(k.root + (k.minor ? 3 : 0)))) + (k.minor ? "m" : "");
