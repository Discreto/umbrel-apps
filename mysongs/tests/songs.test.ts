import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isChord, keepTimings, parseLyrics, sungLines } from "../server/src/shared/lyrics.js";
import { addPerson, setUp, startApp, type Client, type TestApp } from "./helpers.js";

const LYRICS = "[Intro 0:08]\n\nVerse 1:\nThe tide is slow\nThe night is long\n\n[Chorus]\nHarbour lights\n[Guitar solo]\nCarry me home";

describe("reading lyrics", () => {
  it("tells sung lines from sections and breaks", () => {
    expect(parseLyrics(LYRICS).map((i) => (i.kind === "line" ? `${i.index} ${i.text}` : i.kind === "break" ? `(${i.text} ${i.ms})` : i.kind === "section" ? `#${i.text}` : i.names.join(" "))))
      .toEqual(["(Intro 8000)", "#Verse 1", "0 The tide is slow", "1 The night is long", "#Chorus", "2 Harbour lights", "(Guitar solo null)", "3 Carry me home"]);
    expect(parseLyrics("Refrão\nOlá\n\nPonte:\nAdeus").map((i) => i.kind)).toEqual(["section", "line", "section", "line"]);
  });

  it("keeps ordinary lines that only look like something else", () => {
    expect(sungLines("A\nBridge over the water\nSolo tonight I walk\nI am [so] tired\nChorus of angels")).toEqual(["A", "Bridge over the water", "Solo tonight I walk", "I am [so] tired", "Chorus of angels"]);
  });

  it("takes chords out of the words, inside a line or on the line above", () => {
    expect(["Am", "F#m7", "G/B", "Bb", "Csus4", "Cmaj7", "D7b9", "N.C."].filter((c) => !isChord(c))).toEqual([]);
    expect(["Bridge", "Hey", "Add", "Chorus", "Am I"].filter(isChord)).toEqual([]);
    expect(parseLyrics("[Am]Hello [G]you")[0]).toMatchObject({ text: "Hello you", chords: [{ at: 0, name: "Am" }, { at: 6, name: "G" }] });
    expect(parseLyrics("Am    G\nHello you")).toMatchObject([{ text: "Hello you", chords: [{ at: 0, name: "Am" }, { at: 6, name: "G" }] }]);
  });

  it("reads the longest allowed hostile text quickly", () => {
    const t = Date.now();
    parseLyrics(("[".repeat(499) + "\n").repeat(40));
    parseLyrics(("A ".repeat(249) + "\n").repeat(40));
    parseLyrics(("solo " + " ".repeat(490) + "x\n").repeat(40));
    expect(Date.now() - t).toBeLessThan(1000);
  });
});

describe("keeping the timing after an edit", () => {
  it("survives punctuation, a corrected line, a new line and a removed one", () => {
    const old = "one\ntwo\nthree\nfour";
    const t = [1000, 2000, 3000, 4000];
    expect(keepTimings(old, "One,\ntwo!\nthree\nfour", t)).toEqual(t);
    expect(keepTimings(old, "one\ntwo and a bit\nthree\nfour", t)).toEqual(t);
    expect(keepTimings(old, "one\ntwo\nnew\nthree\nfour", t)).toEqual([1000, 2000, null, 3000, 4000]);
    expect(keepTimings(old, "one\nthree\nfour", t)).toEqual([1000, 3000, 4000]);
    expect(keepTimings(old, "[Verse]\none\ntwo\nthree\nfour", t)).toEqual(t);
    expect(keepTimings(old, "", t)).toEqual([]);
  });
});

describe("songs and setlists", () => {
  let app: TestApp, me: Client;
  beforeEach(async () => { app = await startApp(); me = (await setUp(app)).client; });
  afterEach(async () => { await app.close(); });
  const add = async (title = "Harbour Lights", more = {}) => (await me.post("/api/songs", { title, lyrics: LYRICS, durationMs: 200_000, ...more })).data.song;

  it("adds, lists, edits and deletes a song", async () => {
    const s = await add("Harbour Lights", { artist: "Me", key: "G", tags: ["slow", "slow"] });
    expect(s).toMatchObject({ title: "Harbour Lights", lines: 4, timed: false, mode: "steady", tags: ["slow"] });
    const list = (await me.get("/api/songs")).data.songs;
    expect(list).toHaveLength(1);
    expect(list[0].lyrics).toBeUndefined();
    const e = await me.put(`/api/songs/${s.id}`, { title: "Lights", lyrics: "a\r\nb" });
    expect(e.data.song).toMatchObject({ title: "Lights", lyrics: "a\nb", lines: 2 });
    expect((await me.del(`/api/songs/${s.id}`)).status).toBe(200);
    expect((await me.get(`/api/songs/${s.id}`)).status).toBe(404);
  });

  it("saves a taught timing, keeps it through an edit and clears it", async () => {
    const s = await add();
    const url = `/api/songs/${s.id}/timing`;
    expect((await me.put(url, { timings: [1, 2], durationMs: 9000 })).status).toBe(400);
    expect((await me.put(url, { timings: [1, 5, 4, 9], durationMs: 9000 })).status).toBe(400);
    expect((await me.put(url, { timings: [1, -5, 4, 9], durationMs: 9000 })).status).toBe(400);
    const r = await me.put(url, { timings: [8000, 12000, 20000, null], durationMs: 60_000 });
    expect(r.data.song).toMatchObject({ mode: "learned", timed: true, durationMs: 60_000 });
    const e = await me.put(`/api/songs/${s.id}`, { title: s.title, lyrics: LYRICS.replace("The night is long", "The night is long\nand cold"), mode: "learned" });
    expect(e.data.song.timings).toEqual([8000, 12000, null, 20000, null]);
    const c = await me.put(url, { timings: [], durationMs: null });
    expect(c.data.song).toMatchObject({ mode: "steady", timed: false, timings: [] });
  });

  it("orders a setlist with breaks, adds up its time and drops a deleted song", async () => {
    const a = await add("A"), b = await add("B", { durationMs: null });
    const made = await me.post("/api/setlists", { name: "Friday", date: "2027-01-08", items: [{ songId: b.id }, { breakMinutes: 15 }, { songId: a.id }, { songId: b.id }] });
    expect(made.status).toBe(201);
    const id = made.data.setlist.id;
    expect(made.data.setlist.items.map((i: any) => i.song?.title ?? i.breakMinutes)).toEqual(["B", 15, "A", "B"]);
    expect((await me.get("/api/setlists")).data.setlists[0]).toMatchObject({ name: "Friday", songs: 3, totalMs: 200_000 + 900_000, unknownLength: 2 });
    const stage = (await me.get(`/api/setlists/${id}/stage`)).data.setlist;
    expect(stage.items[2].song.lyrics).toBe(LYRICS);
    await me.del(`/api/songs/${b.id}`);
    expect((await me.get(`/api/setlists/${id}`)).data.setlist.items.map((i: any) => i.song?.title ?? i.breakMinutes)).toEqual([15, "A"]);
    const e = await me.put(`/api/setlists/${id}`, { name: "Saturday", items: [{ songId: a.id }] });
    expect(e.data.setlist).toMatchObject({ name: "Saturday", date: null });
    expect((await me.get(`/api/songs/${a.id}`)).data.setlists).toEqual([{ id, name: "Saturday" }]);
  });

  it("keeps people apart: someone else's song or setlist is 404, and can't be put in your setlist", async () => {
    const s = await add();
    const l = (await me.post("/api/setlists", { name: "Mine", items: [{ songId: s.id }] })).data.setlist;
    const { client: other } = await addPerson(app, me);
    expect((await other.get("/api/songs")).data.songs).toEqual([]);
    expect((await other.get("/api/setlists")).data.setlists).toEqual([]);
    for (const [m, u, json] of [["GET", `/api/songs/${s.id}`], ["PUT", `/api/songs/${s.id}`, { title: "x" }], ["PUT", `/api/songs/${s.id}/timing`, { timings: [], durationMs: null }], ["DELETE", `/api/songs/${s.id}`],
      ["GET", `/api/setlists/${l.id}`], ["GET", `/api/setlists/${l.id}/stage`], ["PUT", `/api/setlists/${l.id}`, { name: "x", items: [] }], ["DELETE", `/api/setlists/${l.id}`]] as [string, string, unknown?][])
      expect((await other.req(m, u, json ? { json } : {})).status, `${m} ${u}`).toBe(404);
    expect((await other.post("/api/setlists", { name: "Theirs", items: [{ songId: s.id }] })).status).toBe(400);
    await other.post("/api/data/delete-all", { confirm: "DELETE" });
    expect((await me.get("/api/songs")).data.songs).toHaveLength(1);
  });

  it("exports everything and deletes everything", async () => {
    const s = await add();
    await me.post("/api/setlists", { name: "Friday", items: [{ songId: s.id }, { breakMinutes: 10 }] });
    const x = (await me.get("/api/export/all")).data;
    expect(x.songs[0].lyrics).toBe(LYRICS);
    expect(x.setlists[0].items).toEqual([{ songId: s.id, title: s.title }, { breakMinutes: 10 }]);
    expect((await me.post("/api/data/delete-all", { confirm: "yes" })).status).toBe(400);
    expect((await me.post("/api/data/delete-all", { confirm: "DELETE" })).status).toBe(200);
    expect((await me.get("/api/songs")).data.songs).toEqual([]);
    expect((await me.get("/api/setlists")).data.setlists).toEqual([]);
  });
});
