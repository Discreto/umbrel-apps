import { describe, expect, it } from "vitest";
import { parseLyrics, sungLines, writeLyrics } from "../server/src/shared/lyrics.js";
import { intervals, keyName, keyOf, transpose, usesFlats } from "../web/src/lib/chords.js";
import { detectChords } from "../web/src/lib/detect-chords.js";
import { placeChords } from "../web/src/lib/find-chords.js";
import { chordSheet } from "../web/src/lib/chord-sheet.js";
import { easyCapo, fingering, forInstrument, namesIn, noteNames } from "../web/src/lib/instruments.js";
import { makePlan } from "../web/src/lib/timing.js";
import { play, right, type Part } from "./synth.js";

const SONG = `[Intro 0:06]
Am  F  C

[Verse 1]
[G]Boats come in when the [C]day is done
Am        D
Ropes are cold

Chorus:
Harbour [Bm7/A]lights
[A]A
[C]`;

describe("chords in the lyrics", () => {
  it("keeps chords without words under them, and never counts them as a sung line", () => {
    const items = parseLyrics(SONG);
    expect(items.flatMap((i) => (i.kind === "chords" ? [i.names.join(" ")] : []))).toEqual(["Am F C", "C"]);
    expect(sungLines(SONG)).toEqual(["Boats come in when the day is done", "Ropes are cold", "Harbour lights", "A"]);
    expect(items.find((i) => i.kind === "line" && i.index === 1)).toMatchObject({ chords: [{ at: 0, name: "Am" }, { at: 10, name: "D" }] });
  });
  it("writes them back as text that reads the same", () => {
    const strip = (t: string) => parseLyrics(t).map((i) => (i.kind === "line" ? { ...i, row: 0 } : i));
    expect(strip(writeLyrics(parseLyrics(SONG)))).toEqual(strip(SONG));
    expect(writeLyrics(parseLyrics("A\nC D\n\nHello"))).toBe("A\n[C] [D]\n\nHello");
  });
});

describe("chord names", () => {
  it("knows their notes", () => {
    const sets: [string, number[]][] = [["", [0, 4, 7]], ["m", [0, 3, 7]], ["7", [0, 4, 7, 10]], ["maj7", [0, 4, 7, 11]], ["m7", [0, 3, 7, 10]], ["sus4", [0, 5, 7]], ["sus2", [0, 2, 7]], ["dim", [0, 3, 6]], ["dim7", [0, 3, 6, 9]], ["aug", [0, 4, 8]], ["add9", [0, 2, 4, 7]], ["m7b5", [0, 3, 6, 10]], ["6", [0, 4, 7, 9]], ["9", [0, 2, 4, 7, 10]], ["5", [0, 7]], ["ø", [0, 3, 6, 10]]];
    for (const [kind, notes] of sets) expect(intervals(kind).sort((a, b) => a - b), kind).toEqual(notes);
  });
  it("moves them, spelled for the key they land in", () => {
    expect(usesFlats(["C", "F", "G", "C"], 10)).toBe(true);
    expect(["C", "Am7", "G/B", "N.C."].map((n) => transpose(n, 10, true))).toEqual(["Bb", "Gm7", "F/A", "N.C."]);
    expect(keyName(keyOf(["G", "D", "Em", "C", "G"])!)).toBe("G");
    expect(keyName(keyOf(["Am", "F", "C", "G", "Am"])!)).toBe("Am");
    expect(keyName(keyOf(["Bb", "Eb", "F", "Bb"])!)).toBe("Bb");
  });
});

describe("instruments", () => {
  const items = parseLyrics("[Bb]One [Gm]two [F/A]three");
  it("gives each the chords it reads", () => {
    const names = (i: Parameters<typeof forInstrument>[1], capo = 0) => namesIn(forInstrument(items, i, capo)).join(" ");
    expect([names("guitar"), names("guitar", 3), names("piano"), names("bass"), names("trumpet"), names("alto")]).toEqual(["Bb Gm F/A", "G Em D/F#", "Bb Gm F/A", "Bb G A", "C Am G/B", "G Em D/F#"]);
  });
  it("shows shapes that hold the chord's notes", () => {
    const g = (n: string) => fingering(n, "guitar")!.map((f) => (f < 0 ? "x" : f)).join(""), u = (n: string) => fingering(n, "ukulele")!.join("");
    expect(["Am", "C", "F", "Bm", "Bb", "F#m", "D/F#"].map(g)).toEqual(["x02210", "x32010", "133211", "x24432", "x13331", "244222", "200232"]);
    expect(["C", "Am", "F", "G", "D", "Em", "Dm", "G7"].map(u)).toEqual(["0003", "2000", "2010", "0232", "2220", "0432", "2210", "0212"]);
    for (const [on, strings] of [["guitar", [40, 45, 50, 55, 59, 64]], ["ukulele", [67, 60, 64, 69]]] as const)
      for (const root of ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]) for (const kind of ["", "m", "7", "m7", "maj7", "sus4", "sus2", "dim", "aug", "6", "m7b5", "add9"]) {
        const at = fingering(root + kind, on)!, notes = new Set(at.flatMap((f, i) => (f < 0 ? [] : [(strings[i]! + f) % 12])));
        const want = new Set(intervals(kind).map((i) => (["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"].indexOf(root) + i) % 12));
        expect(notes.size, `${on} ${root}${kind} ${at}`).toBeGreaterThan(1);
        for (const n of notes) expect(want.has(n), `${on} ${root}${kind} ${at}`).toBe(true);
      }
    expect(fingering("N.C.", "guitar")).toBeNull();
    expect(noteNames("Gm", true)).toEqual(["G", "Bb", "D"]);
    expect(easyCapo(["Bb", "Eb", "F", "Gm"])).toBe(3);
    expect(easyCapo(["G", "C", "D", "Em"])).toBe(0);
  });
  it("writes a sheet with each chord above its word", () => {
    const s = chordSheet({ title: "Song", artist: "", capo: 3 }, parseLyrics("[Bb]A [Gm7]b [F]c"), ["guitar", "bass"], (i) => i);
    expect(s).toContain("G Em7 D\nA b   c\n");
    expect(s).toContain("G       320003");
    expect(s).toContain("Bb G F\nA  b c\n");
  });
});

describe("finding chords in a recording", () => {
  it("hears a band with a singer and drums mostly right", () => {
    const parts: Part[] = [0, 9 + 12, 5, 7, 0].map((chord) => ({ chord, seconds: 2.5 }));
    expect(right(parts, detectChords(play(parts, { voice: 0.25, drums: 0.3, seed: 3 })))).toBeGreaterThan(0.8);
    const off = [7, 4 + 12, 0].map((chord) => ({ chord, seconds: 2 }));
    expect(right(off, detectChords(play(off, { tune: 0.3 })))).toBeGreaterThan(0.9);
  });
  it("finds none in silence, and survives a sound shorter than a moment", () => {
    expect(detectChords(new Float32Array(30_000)).every((f) => f.chord === -1)).toBe(true);
    expect(detectChords(new Float32Array(10))).toHaveLength(1);
  });
  it("puts them over the words sung at that moment, and in rows where nobody sings", () => {
    const lyrics = "[Intro]\none two three four\nfive six\n\n[Solo]\nseven eight", items = parseLyrics(lyrics);
    const plan = makePlan({ lyrics, mode: "learned", timings: [10_000, 14_000, 40_000], durationMs: 60_000, lpm: null }, items);
    const found = [[2, 6, 0], [6, 12, 5], [12, 14.1, 7], [14.1, 20, 21], [20, 20.2, 3], [20.2, 30, 0], [30, 41, 7], [41, 50, 0], [50, 58, 5]].map(([from, to, chord]) => ({ from: from! + 1, to: to! + 1, chord: chord! }));
    const text = writeLyrics(placeChords(items, plan, found, 1000));
    expect(text).toBe("[Intro]\n[C] [F]\n[F]one two [G]three four\n[Am]five [C]six\n\n[Solo]\n[C] [G]\n[G]seven [C]eight\n\n[F]");
    expect(sungLines(text)).toEqual(sungLines(lyrics));
    // running it again replaces, and doesn't add
    expect(writeLyrics(placeChords(parseLyrics(text), plan, found, 1000))).toBe(text);
  });
});
