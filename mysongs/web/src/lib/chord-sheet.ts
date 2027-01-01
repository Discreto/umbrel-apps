/** A song's chords as plain text to print or send: the words with the chords above them, per instrument. */
import type { Item } from "@shared/lyrics";
import { fingering, forInstrument, namesIn, noteNames, type Instrument } from "./instruments";
import { usesFlats } from "./chords";

function above(line: Extract<Item, { kind: "line" }>): string[] {
  let chords = "", words = line.text;
  for (const [i, c] of [...line.chords].sort((a, b) => a.at - b.at).entries()) {
    // a chord wider than its words pushes the words on, so both rows stay in step
    let at = c.at + (words.length - line.text.length);
    const need = i ? chords.length + 1 : 0;
    if (at < need) { words = words.slice(0, at) + " ".repeat(need - at) + words.slice(at); at = need; }
    chords = chords.padEnd(at) + c.name;
  }
  return chords ? [chords, words] : [words];
}
export function chordSheet(song: { title: string; artist: string; capo: number }, items: Item[], instruments: Instrument[], title: (i: Instrument) => string): string {
  return instruments.map((i) => {
    const own = forInstrument(items, i, song.capo), names = [...new Set(namesIn(own))], flats = usesFlats(names);
    const head = [[song.title, song.artist].filter(Boolean).join(" – "), title(i), ""];
    const body = own.flatMap((x) => [...(x.gap ? [""] : []), ...(x.kind === "line" ? above(x) : [x.kind === "chords" ? x.names.join("  ") : `[${x.text}]`])]);
    const shapes = i === "bass" ? [] : ["", ...names.map((n) => { const f = i === "guitar" || i === "ukulele" ? fingering(n, i) : null; return `${n.padEnd(8)}${f ? f.map((x) => (x < 0 ? "x" : x)).join(f.some((x) => x > 9) ? " " : "") : noteNames(n, flats).join(" ")}`; })];
    return [...head, ...body, ...shapes].join("\n");
  }).join(`\n\n${"=".repeat(40)}\n\n`) + "\n";
}
