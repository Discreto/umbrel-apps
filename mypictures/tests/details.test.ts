import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readExif } from "../server/src/exif.js";
import { migrate } from "../server/src/db.js";
import { Client, setUp, startApp, type TestApp } from "./helpers.js";

/** A JPEG whose EXIF holds Make, Model, ExposureTime 1/250, FNumber 2.8, ISO 200 and a GPS position. */
function exifJpeg(): Buffer {
  // layout: header(8) | IFD0 | ExifIFD | GPS IFD | data
  const ascii = (s: string) => Buffer.from(s + "\0", "latin1");
  const rat = (pairs: [number, number][]) => Buffer.concat(pairs.map(([n, d]) => { const b = Buffer.alloc(8); b.writeUInt32LE(n, 0); b.writeUInt32LE(d, 4); return b; }));
  const ifd0 = [{ tag: 0x010f, type: 2, value: ascii("Canon") }, { tag: 0x0110, type: 2, value: ascii("Canon EOS R6") }, { tag: 0x8769, type: 4, value: Buffer.alloc(4) }, { tag: 0x8825, type: 4, value: Buffer.alloc(4) }];
  const exif = [{ tag: 0x829a, type: 5, value: rat([[1, 250]]) }, { tag: 0x829d, type: 5, value: rat([[28, 10]]) }, { tag: 0x8827, type: 3, value: Buffer.from([200, 0, 0, 0]) }, { tag: 0x9003, type: 2, value: ascii("2024:07:14 18:30:00") }];
  const gps = [{ tag: 1, type: 2, value: Buffer.from("N\0\0\0", "latin1") }, { tag: 2, type: 5, value: rat([[38, 1], [42, 1], [0, 1]]) }, { tag: 3, type: 2, value: Buffer.from("W\0\0\0", "latin1") }, { tag: 4, type: 5, value: rat([[9, 1], [8, 1], [0, 1]]) }];
  const sizeOf = (n: number) => 2 + n * 12 + 4;
  const off0 = 8, offEx = off0 + sizeOf(ifd0.length), offGps = offEx + sizeOf(exif.length);
  let dataOff = offGps + sizeOf(gps.length);
  const data: Buffer[] = [];
  const write = (list: { tag: number; type: number; value: Buffer }[]) => {
    const b = Buffer.alloc(sizeOf(list.length));
    b.writeUInt16LE(list.length, 0);
    list.forEach((e, i) => {
      const p = 2 + i * 12, unit = ({ 2: 1, 3: 2, 4: 4, 5: 8 } as Record<number, number>)[e.type]!;
      b.writeUInt16LE(e.tag, p); b.writeUInt16LE(e.type, p + 2); b.writeUInt32LE(Math.ceil(e.value.length / unit), p + 4);
      if (e.tag === 0x8769) b.writeUInt32LE(offEx, p + 8);
      else if (e.tag === 0x8825) b.writeUInt32LE(offGps, p + 8);
      else if (e.value.length <= 4) e.value.copy(b, p + 8);
      else { b.writeUInt32LE(dataOff, p + 8); data.push(e.value); dataOff += e.value.length; }
    });
    return b;
  };
  const tiff = Buffer.concat([Buffer.from("II*\0", "latin1"), Buffer.from([8, 0, 0, 0]), write(ifd0), write(exif), write(gps), ...data]);
  const app1 = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const len = Buffer.alloc(2); len.writeUInt16BE(app1.length + 2);
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1]), len, app1, Buffer.from([0xff, 0xda, 0, 2]), Buffer.alloc(100, 7)]);
}

let app: TestApp;
beforeEach(async () => { app = await startApp(); });
afterEach(async () => { await app.close(); });

describe("photo details", () => {
  it("reads camera, exposure and GPS from EXIF, and survives junk", () => {
    const e = readExif(exifJpeg())!;
    expect(e).toMatchObject({ make: "Canon", model: "Canon EOS R6", exposure: "1/250 s", fNumber: 2.8, iso: 200, taken: "2024:07:14 18:30:00" });
    expect(e.gps!.lat).toBeCloseTo(38.7, 3);
    expect(e.gps!.lon).toBeCloseTo(-9.1333, 3);
    expect(readExif(Buffer.from("not a jpeg"))).toBeNull();
    const broken = exifJpeg(); broken.writeUInt32LE(0xffffff00, 12 + 10); // IFD0 offset far outside the file
    expect(() => readExif(broken)).not.toThrow();
    for (let i = 0; i < 200; i++) { const b = exifJpeg(); b[20 + (i % 150)] = (i * 37) & 0xff; expect(() => readExif(b)).not.toThrow(); }
  });

  it("serves details to who may see the photo, and the date can be changed by the owner", async () => {
    const { client } = await setUp(app);
    const r = await client.req("POST", "/api/photos", { body: exifJpeg(), headers: { "content-type": "image/jpeg" } });
    expect(r.status).toBe(201);
    const d = await client.get(`/api/photos/${r.data.id}/details`);
    expect(d.data).toMatchObject({ mime: "image/jpeg", exif: { make: "Canon", iso: 200 } });
    expect((await new Client(app.base).get(`/api/photos/${r.data.id}/details`)).status).toBe(401);
    expect((await client.get("/api/photos/00000000-0000-4000-8000-000000000000/details")).status).toBe(404);
    const at = Date.UTC(2020, 4, 1, 12, 0);
    expect((await client.req("PATCH", `/api/photos/${r.data.id}`, { json: { takenAt: at } })).status).toBe(200);
    expect((await client.get("/api/photos")).data.photos[0]).toMatchObject({ takenAt: at, year: "2020" });
    expect((await client.req("PATCH", `/api/photos/${r.data.id}`, { json: { takenAt: "yesterday" } })).status).toBe(400);
  });

  it("moves a mypictures. public address to mygallery.", () => {
    app.db.prepare("DELETE FROM schema_migrations WHERE version = 4").run();
    app.db.prepare("INSERT OR REPLACE INTO settings (key, value, encrypted) VALUES ('public_address', 'https://mypictures.example.com', 0)").run();
    migrate(app.db);
    expect((app.db.prepare("SELECT value FROM settings WHERE key = 'public_address'").get() as { value: string }).value).toBe("https://mygallery.example.com");
    app.db.prepare("DELETE FROM schema_migrations WHERE version = 4").run();
    app.db.prepare("UPDATE settings SET value = 'https://photos.example.com' WHERE key = 'public_address'").run();
    migrate(app.db);
    expect((app.db.prepare("SELECT value FROM settings WHERE key = 'public_address'").get() as { value: string }).value).toBe("https://photos.example.com");
  });
});
