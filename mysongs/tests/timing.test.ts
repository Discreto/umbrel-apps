import { describe, expect, it } from "vitest";
import { importText } from "../web/src/lib/import.js";
import { clock, fillTimings, fine, makePlan, parseClock, positionAt, type Timed } from "../web/src/lib/timing.js";

const song = (o: Partial<Timed>): Timed => ({ lyrics: "a\nb\nc\nd", mode: "learned", timings: [], durationMs: null, lpm: null, ...o });

describe("learned timing", () => {
  const plan = makePlan(song({ timings: [10_000, 13_000, 16_000, 40_000], durationMs: 60_000 }));
  it("counts down the intro and a long gap, not the usual gaps", () => {
    expect(plan.waits).toEqual([true, false, false, true]);
    expect(positionAt(plan, 4000)).toEqual({ index: -1, wait: 6000, waitTotal: 10_000 });
    expect(positionAt(plan, 10_000)).toMatchObject({ index: 0, wait: null });
    expect(positionAt(plan, 17_000)).toMatchObject({ index: 2, wait: null });
    expect(positionAt(plan, 30_000)).toMatchObject({ index: 2, wait: 10_000 });
    expect(positionAt(plan, 40_000)).toMatchObject({ index: 3, wait: null });
    expect(plan.end).toBe(60_000);
  });
  it("counts down a written break even when it is short", () => {
    expect(makePlan(song({ lyrics: "a\nb\n[Solo]\nc\nd", timings: [0, 3000, 11_000, 14_000] })).waits).toEqual([false, false, true, false]);
  });
  it("gives lines without a time one between their neighbours", () => {
    expect(fillTimings([null, 4000, null, 8000, null], 3000)).toEqual([2000, 4000, 6000, 8000, 11_000]);
    expect(fillTimings([null, null], 3000)).toEqual([]);
  });
  it("falls back to a steady scroll when nothing was taught", () => expect(makePlan(song({})).mode).toBe("steady"));
});

describe("steady scroll", () => {
  it("fits the song's length, breaks included", () => {
    const p = makePlan(song({ mode: "steady", lyrics: "[Intro 0:10]\nshort\na much longer line than that\n[Solo 0:20]\nlast", durationMs: 120_000 }));
    expect(p.starts[0]).toBe(10_000);
    expect(p.until[1]! - p.starts[1]!).toBeGreaterThan(p.until[0]! - p.starts[0]!);
    expect(p.starts[2]! - p.until[1]!).toBe(20_000);
    expect(p.waits).toEqual([true, false, true]);
    expect(p.until[2]).toBe(120_000);
  });
  it("uses lines per minute when set", () => expect(makePlan(song({ mode: "steady", lpm: 20 })).starts).toEqual([3000, 6000, 9000, 12_000]));
  it("has no times by hand, or without lyrics", () => {
    expect(makePlan(song({ mode: "hand" })).starts).toEqual([]);
    expect(makePlan(song({ lyrics: "" })).mode).toBe("hand");
  });
});

it("writes and reads times", () => {
  expect([clock(83_000), clock(3_723_000), fine(83_450)]).toEqual(["1:23", "1:02:03", "1:23.5"]);
  expect([parseClock("3:45"), parseClock("3:45.5"), parseClock("225"), parseClock("3:75"), parseClock("abc"), parseClock("")]).toEqual([225_000, 225_500, 225_000, null, null, null]);
});

describe("importing files", () => {
  it("reads LRC with its times, sorted, sections and repeated lines included", () => {
    const s = importText("x.lrc", "[ti:Harbour Lights]\r\n[ar:Someone]\r\n[length:03:20]\r\n[00:05.00]Chorus\r\n[00:10.50][00:30.00]Harbour <00:11.00>lights\r\n[00:20.00]\r\n[00:14.2]Shine on\r\n");
    expect(s).toMatchObject({ title: "Harbour Lights", artist: "Someone", durationMs: 200_000, mode: "learned", lyrics: "Chorus\nHarbour lights\nShine on\n\nHarbour lights", timings: [10_500, 14_200, 30_000] });
  });
  it("reads ChordPro", () => {
    const s = importText("x.cho", "{title: Song}\n{st: Band}\n{key: G}\n{tempo: 92}\n# hidden\n{soc}\n[G]Hello [C]you\n{eoc}\n{c: Solo 0:20}\nBye");
    expect(s).toMatchObject({ title: "Song", artist: "Band", key: "G", bpm: 92, lyrics: "[Chorus]\n[G]Hello [C]you\n\n[Solo 0:20]\nBye", timings: [], mode: "steady" });
  });
  it("reads plain text, with the name from the file, and drops control characters", () => {
    expect(importText("The Band - My Song.txt", "\uFEFFHello\u0000\tyou\n\n[Solo 0:24]\nBye\n")).toMatchObject({ title: "My Song", artist: "The Band", lyrics: "Hello    you\n\n[Solo 0:24]\nBye" });
  });
});
