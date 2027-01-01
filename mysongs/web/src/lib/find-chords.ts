/** From the chords heard in a song file to their place in the lyrics. */
import type { Bars, Chord, Item } from "@shared/lyrics";
import { keyOf, nameOf } from "./chords";
import type { Found } from "./detect-chords";
import type { Plan } from "./timing";

/** Shorter than this, a chord is more likely a passing note or a mistake. */
const SHORTEST = 0.5;
const PER_ROW = 8;

/**
 * Puts the chords found over the words sung at that moment: every line starts with its chord, and a change lands
 * on the nearest start of a word. Where nobody sings (intro, solo, end) they get a row of their own.
 * `offset`: where the song file is when the lyrics' time is 0, in ms.
 */
export function placeChords(items: Item[], plan: Plan, found: Found[], offset: number): Item[] {
  const heard = found.filter((f) => f.chord >= 0 && f.to - f.from >= SHORTEST).map((f) => ({ from: f.from * 1000 - offset, to: f.to * 1000 - offset, chord: f.chord }));
  const plain = (c: number) => nameOf({ root: c % 12, kind: c < 12 ? "" : "m", bass: null }, false);
  const key = keyOf(heard.map((h) => plain(h.chord)));
  const flats = key !== null && [5, 10, 3, 8, 1].includes((key.root + (key.minor ? 3 : 0)) % 12);
  const name = (c: number) => nameOf({ root: c % 12, kind: c < 12 ? "" : "m", bass: null }, flats);
  const between = (from: number, to: number, least = 0) => heard.filter((h) => Math.min(h.to, to) - Math.max(h.from, from) > least);
  const rows = (from: number, to: number): Bars[] => {
    const names = between(from, to, SHORTEST * 1000).map((h) => name(h.chord)).filter((n, i, all) => n !== all[i - 1]);
    return Array.from({ length: Math.ceil(names.length / PER_ROW) }, (_, i) => ({ kind: "chords", names: names.slice(i * PER_ROW, (i + 1) * PER_ROW), gap: false }));
  };

  const words = items.filter((i) => i.kind !== "chords"), lines = words.filter((i) => i.kind === "line");
  if (!lines.length || !plan.starts.length) return [...words, ...rows(-Infinity, Infinity)];
  const out: Item[] = [];
  let quiet: [number, number] | null = plan.waits[0] ? [-Infinity, plan.starts[0]!] : null;
  // after the name of the break, or right before the next line when it has none
  const fill = () => { if (!quiet) return; const r = rows(...quiet); if (r.length && out[out.length - 1]?.kind !== "break") r[0]!.gap = out.length > 0; out.push(...r); quiet = null; };
  for (const [n, it] of words.entries()) {
    if (it.kind === "break") { out.push(it); fill(); continue; }
    if (it.kind !== "line") { if (words.slice(n).find((x) => x.kind !== "section")?.kind !== "break") fill(); out.push(it); continue; }
    fill();
    const from = plan.starts[it.index]!, to = Math.max(from + 500, plan.until[it.index]!), starts = [...it.text.matchAll(/\S+/g)].map((m) => m.index);
    // a chord that ends just as the line starts belongs to the one before
    const chords: Chord[] = [];
    for (const h of between(from, to, 250)) {
      const part = Math.max(0, h.from - from) / (to - from), want = part * it.text.length;
      const at = chords.length ? starts.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a), 0) : 0;
      const last = chords[chords.length - 1];
      if (last?.name === name(h.chord)) continue;
      if (last && at <= last.at) { const later = starts.find((s) => s > last.at); if (later !== undefined) chords.push({ at: later, name: name(h.chord) }); continue; }
      chords.push({ at, name: name(h.chord) });
    }
    out.push({ ...it, chords });
    quiet = it.index + 1 < lines.length ? (plan.waits[it.index + 1] ? [plan.until[it.index]!, plan.starts[it.index + 1]!] : null) : [plan.until[it.index]!, Infinity];
  }
  if (quiet) fill();
  return out;
}
