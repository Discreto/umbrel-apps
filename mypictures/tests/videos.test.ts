import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { removeOrphans, videoType } from "../server/src/routes/photos.js";
import { Client, setUp, startApp, type TestApp } from "./helpers.js";

/** A minimal MP4 start ("ftyp" box, brand isom) followed by filler. */
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypisom", "latin1"), Buffer.alloc(20_000, 1)]);
let app: TestApp;
beforeEach(async () => { app = await startApp({ maxVideoBytes: 1_000_000 }); });
afterEach(async () => { await app.close(); });

async function sendVideo(c: Client, buf: Buffer, piece = 7_000, meta: Record<string, string> = {}) {
  const start = await c.post("/api/videos", { size: buf.length });
  if (start.status !== 201) return start;
  for (let o = 0; o < buf.length; o += piece) {
    const r = await c.req("PUT", `/api/videos/${start.data.id}?offset=${o}`, { body: buf.subarray(o, o + piece), headers: { "content-type": "application/octet-stream" } });
    if (r.status !== 200) return r;
  }
  return c.post(`/api/videos/${start.data.id}/finish`, { "x-duration": "12.34", "x-file-name": "clip.mp4", ...meta });
}

describe("videos", () => {
  it("recognises MP4, MOV and WebM by their bytes, and not HEIC photos", () => {
    expect(videoType(MP4)).toBe("video/mp4");
    expect(videoType(Buffer.concat([Buffer.from([0, 0, 0, 0x14]), Buffer.from("ftypqt  ", "latin1")]))).toBe("video/quicktime");
    expect(videoType(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0]))).toBe("video/webm");
    expect(videoType(Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypheic", "latin1")]))).toBeNull();
    expect(videoType(Buffer.from("<html><script>"))).toBeNull();
  });

  it("takes a video in pieces, lists it as a video and serves byte ranges", async () => {
    const { client } = await setUp(app);
    const r = await sendVideo(client, MP4);
    expect(r.status).toBe(201);
    const list = await client.get("/api/photos");
    expect(list.data.photos[0]).toMatchObject({ kind: "video", duration: 12.3, name: "clip.mp4" });
    const part = await client.req("GET", `/api/photos/${r.data.id}/file`, { headers: { range: "bytes=4-11" } });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-type")).toBe("video/mp4");
    expect(part.headers.get("content-range")).toBe(`bytes 4-11/${MP4.length}`);
    expect(part.text).toBe("ftypisom");
    expect(part.headers.get("content-security-policy")).toContain("sandbox");
    const row = app.db.prepare("SELECT stored_name FROM photos").get() as { stored_name: string };
    expect(fs.statSync(path.join(app.dataDir, "photos", row.stored_name)).mode & 0o777).toBe(0o600);
  });

  it("refuses what isn't a video (415) and removes the file", async () => {
    const { client } = await setUp(app);
    const r = await sendVideo(client, Buffer.concat([Buffer.from("<svg onload=alert(1)>"), Buffer.alloc(100)]));
    expect(r.status).toBe(415);
    expect((await client.get("/api/photos")).data.total).toBe(0);
    expect(fs.readdirSync(path.join(app.dataDir, "photos"))).toEqual([]);
  });

  it("refuses videos over the limit (413), pieces out of order (409) or past the size (413), and early finishing (409)", async () => {
    const { client } = await setUp(app);
    expect((await client.post("/api/videos", { size: 2_000_000 })).status).toBe(413);
    const s = await client.post("/api/videos", { size: 100 });
    const put = (o: number, b: Buffer) => client.req("PUT", `/api/videos/${s.data.id}?offset=${o}`, { body: b, headers: { "content-type": "application/octet-stream" } });
    expect((await put(10, Buffer.alloc(10))).status).toBe(409);
    expect((await put(0, Buffer.alloc(50))).status).toBe(200);
    expect((await client.post(`/api/videos/${s.data.id}/finish`, {})).status).toBe(409);
    expect((await put(50, Buffer.alloc(60))).status).toBe(413);
    expect((await client.req("PUT", `/api/videos/${s.data.id}?offset=50`, { body: Buffer.alloc(34 * 1024 * 1024), headers: { "content-type": "application/octet-stream" } })).status).toBe(413);
  });

  it("someone else can't add pieces to, finish or cancel your upload (404)", async () => {
    const { client: admin } = await setUp(app);
    await admin.post("/api/admin/users", { username: "bruno", password: "copper lantern meadow sixteen" });
    const other = new Client(app.base);
    await other.post("/api/auth/login", { username: "bruno", password: "copper lantern meadow sixteen" });
    const s = await admin.post("/api/videos", { size: MP4.length });
    expect((await other.req("PUT", `/api/videos/${s.data.id}?offset=0`, { body: MP4, headers: { "content-type": "application/octet-stream" } })).status).toBe(404);
    expect((await other.post(`/api/videos/${s.data.id}/finish`, {})).status).toBe(404);
    expect((await other.del(`/api/videos/${s.data.id}`)).status).toBe(404);
    expect((await admin.del(`/api/videos/${s.data.id}`)).status).toBe(200);
  });

  it("removes old files no photo or video points at", async () => {
    const { client } = await setUp(app);
    await client.post("/api/videos", { size: 100 }); // never finished
    const dir = path.join(app.dataDir, "photos");
    const [stray] = fs.readdirSync(dir);
    const old = new Date(Date.now() - 2 * 86400e3);
    fs.utimesSync(path.join(dir, stray!), old, old);
    expect(removeOrphans(app.db, app.dataDir)).toBe(1);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("no video route works without signing in", async () => {
    await setUp(app);
    const anon = new Client(app.base);
    expect((await anon.post("/api/videos", { size: 100 })).status).toBe(401);
  });
});
