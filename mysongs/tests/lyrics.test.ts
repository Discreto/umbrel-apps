import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { LyricsFetch } from "../server/src/lyrics-api.js";
import { fromOnline } from "../web/src/lib/import.js";
import { addPerson, Client, setUp, startApp, type TestApp } from "./helpers.js";

const KEY = "a1".repeat(25), ID = "0".repeat(22);
let app: TestApp, admin: Client, calls: { url: URL; headers: Record<string, string> }[], answer: () => { status: number; text: string };
const json = (status: number, body: unknown) => () => ({ status, text: JSON.stringify(body) });
const lyricsFetch: LyricsFetch = async (url, init) => { calls.push({ url: new URL(url), headers: init.headers }); return answer(); };
beforeEach(async () => { calls = []; answer = json(200, {}); app = await startApp({ lyricsFetch }); admin = (await setUp(app)).client; });
afterEach(() => app.close());
const saveKey = () => admin.put("/api/settings/apis/spotify81", { key: KEY });

describe("the Spotify81 key", () => {
  it("is stored encrypted, never sent back, and can be removed", async () => {
    expect((await admin.get("/api/lyrics")).data).toEqual({ ready: false });
    const r = await saveKey();
    expect(r.data.apis.spotify81).toEqual({ keySet: true, keyHint: "…a1a1" });
    expect(r.text + (await admin.get("/api/settings/apis")).text).not.toContain(KEY);
    const row = app.db.prepare("SELECT value, encrypted FROM settings WHERE key = 'spotify81_key'").get() as { value: string; encrypted: number };
    expect(row.encrypted).toBe(1);
    expect(row.value).not.toContain(KEY);
    const events = app.db.prepare("SELECT detail FROM security_events").all() as { detail: string }[];
    expect(JSON.stringify(events)).not.toContain(KEY);
    expect((await admin.del("/api/settings/apis/spotify81")).data.apis.spotify81.keySet).toBe(false);
    expect((await admin.post("/api/lyrics/search", { q: "harbour" })).status).toBe(409);
  });
  it("is for admins only, and refuses what isn't a key", async () => {
    const { client } = await addPerson(app, admin);
    expect((await client.get("/api/settings/apis")).status).toBe(403);
    expect((await client.put("/api/settings/apis/spotify81", { key: KEY })).status).toBe(403);
    expect((await client.del("/api/settings/apis/spotify81")).status).toBe(403);
    for (const key of ["", "short", KEY + "\r\nx: y", "https://evil.example/aaaaaaaaaaaaaaaaaaaa"]) expect((await admin.put("/api/settings/apis/spotify81", { key })).status).toBe(400);
  });
  it("needs the password again when it was confirmed too long ago", async () => {
    app.db.prepare("UPDATE sessions SET reauth_at = 0").run();
    expect((await saveKey()).status).toBe(401);
  });
});

describe("finding lyrics", () => {
  it("is refused without signing in, and from another site", async () => {
    await saveKey();
    const anon = new Client(app.base);
    expect((await anon.get("/api/lyrics")).status).toBe(401);
    expect((await anon.post("/api/lyrics/search", { q: "harbour" })).status).toBe(401);
    admin.origin = "https://evil.example";
    expect((await admin.post("/api/lyrics/search", { q: "harbour" })).status).toBe(403);
    expect(calls).toHaveLength(0);
  });
  it("sends only the search to the fixed host and keeps what it needs, as plain text", async () => {
    await saveKey();
    answer = json(200, { tracks: [
      { data: { id: ID, name: "Harbour\nLights", artists: { items: [{ profile: { name: "The Quay" } }, { profile: { name: "Ana Sol" } }] }, duration: { totalMilliseconds: 80500 }, uri: "x" } },
      { data: { id: "../../etc", name: "Bad id" } }, { data: null }, 7,
    ] });
    const r = await admin.post("/api/lyrics/search", { q: "harbour & lights?id=1" });
    expect(r.data).toEqual({ songs: [{ id: ID, title: "Harbour Lights", artist: "The Quay, Ana Sol", durationMs: 80500 }] });
    expect(calls[0]!.url.origin + calls[0]!.url.pathname).toBe("https://spotify81.p.rapidapi.com/search");
    expect(Object.fromEntries(calls[0]!.url.searchParams)).toEqual({ q: "harbour & lights?id=1", type: "tracks", limit: "10" });
    expect(calls[0]!.headers["x-rapidapi-key"]).toBe(KEY);
  });
  it("gets timed lyrics, and untimed ones without inventing times", async () => {
    await saveKey();
    answer = json(200, { error: false, syncType: "LINE_SYNCED", lines: [{ startTimeMs: "7000", words: "One line" }, { startTimeMs: "oops", words: "Two" }] });
    expect((await admin.post("/api/lyrics/get", { id: ID })).data).toEqual({ synced: true, lines: [{ at: 7000, words: "One line" }, { at: null, words: "Two" }] });
    answer = json(200, { syncType: "UNSYNCED", lines: [{ startTimeMs: "0", words: "One line" }] });
    expect((await admin.post("/api/lyrics/get", { id: ID })).data).toEqual({ synced: false, lines: [{ at: null, words: "One line" }] });
  });
  it("explains each refusal without passing on what the service said", async () => {
    await saveKey();
    const get = () => admin.post("/api/lyrics/get", { id: ID });
    for (const [a, status, code] of [
      [json(200, { error: true, message: "SECRET" }), 404, "no_lyrics"], [json(404, { code: "LYRICS_NOT_AVAILABLE" }), 404, "no_lyrics"], [json(200, { syncType: "LINE_SYNCED", lines: [{ startTimeMs: "0", words: "♪" }] }), 404, "no_lyrics"],
      [json(403, { message: "SECRET" }), 502, "lyrics_key"], [json(429, {}), 503, "lyrics_quota"], [json(503, {}), 502, "lyrics_unreachable"],
      [() => ({ status: 200, text: "<html>SECRET" }), 502, "lyrics_bad_answer"], [json(200, { lines: "SECRET" }), 502, "lyrics_bad_answer"],
      [() => { throw new Error("SECRET"); }, 502, "lyrics_unreachable"],
    ] as const) {
      answer = a;
      const r = await get();
      expect([r.status, r.data.error]).toEqual([status, code]);
      expect(r.text).not.toContain("SECRET");
    }
  });
  it("refuses malformed input before calling the service, and limits how often it's called", async () => {
    await saveKey();
    for (const id of ["x", "../" + ID, ID + "&a=b", 5]) expect((await admin.post("/api/lyrics/get", { id })).status).toBe(400);
    expect((await admin.post("/api/lyrics/search", { q: "x".repeat(151) })).status).toBe(400);
    expect(calls).toHaveLength(0);
    answer = json(200, { tracks: [] });
    let last = 200;
    for (let i = 0; i < 41; i++) last = (await admin.post("/api/lyrics/search", { q: "harbour" })).status;
    expect(last).toBe(429);
  });
});

describe("found lyrics as a song", () => {
  const track = { title: "Harbour Lights", artist: "The Quay", durationMs: 80_500 };
  it("keeps each line's time and writes the silences as breaks", () => {
    const s = fromOnline(track, [{ at: 7000, words: "One" }, { at: 10_000, words: "Two" }, { at: 14_000, words: "♪" }, { at: 34_000, words: "Three" }, { at: 37_000, words: "" }, { at: 38_000, words: "Four" }, { at: 41_000, words: "♪" }]);
    expect(s.lyrics).toBe("[Intro 0:07]\n\nOne\nTwo\n\n[Instrumental 0:20]\n\nThree\n\nFour");
    expect(s.timings).toEqual([7000, 10_000, 34_000, 38_000]);
    expect(s).toMatchObject({ mode: "learned", durationMs: 80_500, title: "Harbour Lights" });
  });
  it("gives the words alone when there are no times, and drops times that go backwards", () => {
    expect(fromOnline(track, [{ at: null, words: "One" }, { at: null, words: "" }, { at: null, words: "Two" }])).toMatchObject({ lyrics: "One\n\nTwo", timings: [], mode: "steady" });
    expect(fromOnline(track, [{ at: 5000, words: "One" }, { at: 2000, words: "Two" }, { at: 8000, words: "Three" }]).timings).toEqual([5000, null, 8000]);
  });
});
