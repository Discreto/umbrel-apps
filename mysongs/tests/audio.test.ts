import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { audioType, makeAudioStore, MAX_AUDIO } from "../server/src/audio.js";
import { addPerson, Client, setUp, startApp, type TestApp } from "./helpers.js";

/** Not music, but it starts like an MP3. */
const mp3 = (n = 5000, fill = 7) => Buffer.concat([Buffer.from("ID3\x04\0\0\0\0\0\0", "latin1"), Buffer.alloc(n, fill)]);
const OCTET = { "content-type": "application/octet-stream" };
const files = (app: TestApp) => fs.readdirSync(path.join(app.dataDir, "audio"));

describe("song files", () => {
  let app: TestApp, me: Client, other: Client, id: string;
  const put = (c: Client, song: string, body: Buffer, name = "My song.mp3", headers: Record<string, string> = OCTET) => c.req("PUT", `/api/songs/${song}/audio?name=${encodeURIComponent(name)}`, { body, headers });
  const add = async (c: Client, title = "Song") => (await c.post("/api/songs", { title, lyrics: "one\ntwo" })).data.song.id as string;
  beforeAll(async () => { app = await startApp(); me = (await setUp(app)).client; other = (await addPerson(app, me)).client; id = await add(me); });
  afterAll(() => app.close());

  it("keeps a file with the song, plays it back whole and in parts, and replaces it", async () => {
    const r = await put(me, id, mp3());
    expect(r.status).toBe(200);
    expect(r.data.song.audio).toMatchObject({ name: "My song.mp3", bytes: 5010, offsetMs: 0 });
    const whole = await me.get(`/api/songs/${id}/audio`);
    expect(whole.status).toBe(200);
    expect(whole.headers.get("content-type")).toBe("audio/mpeg");
    expect(whole.headers.get("x-content-type-options")).toBe("nosniff");
    expect(whole.headers.get("content-security-policy")).toContain("sandbox");
    expect(whole.text.length).toBe(5010);
    const part = await me.req("GET", `/api/songs/${id}/audio`, { headers: { range: "bytes=10-19" } });
    expect(part.status).toBe(206);
    expect(part.text.length).toBe(10);
    const again = await put(me, id, mp3(100), "Other.mp3");
    expect(again.data.song.audio.id).not.toBe(r.data.song.audio.id);
    expect(files(app)).toEqual([again.data.song.audio.id]);
  });

  it("shifts the lyrics against the file, within reason", async () => {
    expect((await me.put(`/api/songs/${id}/audio/offset`, { offsetMs: -1500 })).data.song.audio.offsetMs).toBe(-1500);
    for (const offsetMs of [0.5, 1e9, "1"]) expect((await me.put(`/api/songs/${id}/audio/offset`, { offsetMs })).status).toBe(400);
    expect((await me.put(`/api/songs/${await add(me)}/audio/offset`, { offsetMs: 1 })).status).toBe(404);
  });

  it("is for its owner only", async () => {
    const out = new Client(app.base);
    expect((await out.get(`/api/songs/${id}/audio`)).status).toBe(401);
    expect((await put(out, id, mp3())).status).toBe(401);
    expect((await other.get(`/api/songs/${id}/audio`)).status).toBe(404);
    expect((await put(other, id, mp3())).status).toBe(404);
    expect((await other.put(`/api/songs/${id}/audio/offset`, { offsetMs: 1 })).status).toBe(404);
    expect((await other.del(`/api/songs/${id}/audio`)).status).toBe(404);
    const foreign = new Client(app.base, "https://evil.example"); foreign.cookie = me.cookie;
    expect((await put(foreign, id, mp3())).status).toBe(403);
    expect(files(app)).toHaveLength(1);
  });

  it("refuses what isn't a sound file, whatever it is called, and leaves nothing behind", async () => {
    for (const body of [Buffer.from("<html><script>alert(1)</script></html>"), Buffer.alloc(0), Buffer.from("ID3"), Buffer.concat([Buffer.from("%PDF-1.7 "), Buffer.alloc(2_000_000)])])
      expect((await put(me, id, body)).status).toBe(415);
    expect((await put(me, id, mp3(), "x.mp3", { "content-type": "audio/mpeg" })).status).toBe(415);
    expect((await put(me, id, mp3(), "a\nb")).status).toBe(400);
    expect((await put(me, id, mp3(), "x".repeat(201))).status).toBe(400);
    expect(files(app)).toHaveLength(1);
  });

  it("refuses a file that is too large, also when it doesn't say so first", async () => {
    const s = makeAudioStore(app.dataDir);
    const { Readable } = await import("node:stream");
    await expect(s.save(Readable.from([mp3(500), mp3(600)]), 1000)).rejects.toMatchObject({ status: 413 });
    expect(files(app)).toHaveLength(1);
    const r = await put(me, id, mp3(MAX_AUDIO)).catch(() => ({ status: 413 }));
    expect(r.status).toBe(413);
  });

  it("removes the file with the file button, the song, and everything", async () => {
    expect((await me.del(`/api/songs/${id}/audio`)).data.song.audio).toBeNull();
    expect(files(app)).toHaveLength(0);
    expect((await me.get(`/api/songs/${id}/audio`)).status).toBe(404);
    await put(me, id, mp3()); await me.del(`/api/songs/${id}`);
    expect(files(app)).toHaveLength(0);
    const theirs = await add(other), mine = await add(me);
    await put(other, theirs, mp3()); await put(me, mine, mp3());
    await me.post("/api/data/delete-all", { confirm: "DELETE" });
    expect(files(app)).toHaveLength(1);
    expect((await other.get(`/api/songs/${theirs}/audio`)).status).toBe(200);
  });

  it("sweeps files no song has, but not one that is still coming in", () => {
    const s = makeAudioStore(app.dataDir), stray = path.join(app.dataDir, "audio", "11111111-1111-4111-8111-111111111111");
    fs.writeFileSync(stray, "x");
    expect(s.sweep(app.db)).toBe(0);
    fs.utimesSync(stray, new Date(0), new Date(0));
    expect(s.sweep(app.db)).toBe(1);
    expect(files(app)).toHaveLength(1);
    expect(() => s.path("../mysongs.sqlite")).toThrow();
  });

  it("knows sound files by how they start", () => {
    const b = (s: string) => Buffer.from(s.padEnd(16, "\0"), "latin1");
    expect([b("fLaC"), b("OggS"), b("RIFFxxxxWAVE"), b("\0\0\0\x20ftypM4A "), b("\xff\xfb\x90\x64"), b("\xff\xf1\x50\x80")].map(audioType)).toEqual(["audio/flac", "audio/ogg", "audio/wav", "audio/mp4", "audio/mpeg", "audio/aac"]);
    expect([b("RIFFxxxxWEBP"), b("\xff\xfeh\0i\0"), b("GIF89a"), b("\0\0\0\x20ftypheic")].map(audioType)).toEqual([null, null, null, null]);
  });
});
