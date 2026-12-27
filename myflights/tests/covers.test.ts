import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sweepCovers } from "../server/src/trips/covers.js";
import { addPerson, Client, resetFakes, setUp, startApp, type TestApp } from "./helpers.js";

let app: TestApp;
beforeEach(async () => { resetFakes(); app = await startApp(); });
afterEach(async () => { await app.close(); });

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 2)]);
const files = () => { try { return fs.readdirSync(path.join(app.dataDir, "covers")); } catch { return []; } };
const put = (c: Client, id: string, body: Buffer | string, type = "image/jpeg") => c.req("PUT", `/api/trips/${id}/cover`, { body, headers: { "content-type": type } });
async function trip(c: Client) {
  const r = await c.req("POST", "/api/bookings", { json: { kind: "hotel", title: "Hotel", start: { date: "2030-05-01", time: "15:00", tz: "UTC", city: "Amsterdam", country: "NL" } } });
  expect(r.status).toBe(201);
  return r.data.booking.tripId as string;
}

describe("trip cover photos", () => {
  it("keeps one photo per trip, served as what its bytes are", async () => {
    const { client } = await setUp(app);
    const id = await trip(client);
    expect((await client.get(`/api/trips/${id}/cover`)).status).toBe(404);
    expect((await client.get(`/api/trips/${id}`)).data.trip.cover).toBeNull();

    const a = await put(client, id, JPEG);
    expect(a.status).toBe(200);
    expect(files()).toEqual([a.data.cover]);
    expect(fs.statSync(path.join(app.dataDir, "covers", a.data.cover)).mode & 0o777).toBe(0o600);
    // a PNG sent as JPEG is stored, and served as the PNG it is; the first photo is gone
    const b = await put(client, id, PNG);
    expect(files()).toEqual([b.data.cover]);
    const got = await client.get(`/api/trips/${id}/cover?v=${b.data.cover}`);
    expect(got.status).toBe(200);
    expect(got.headers.get("content-type")).toBe("image/png");
    expect(got.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await client.get("/api/trips")).data.trips[0].cover).toBe(b.data.cover);

    expect((await client.req("DELETE", `/api/trips/${id}/cover`)).status).toBe(200);
    expect(files()).toEqual([]);
    expect((await client.get(`/api/trips/${id}/cover`)).status).toBe(404);
  });

  it("refuses anything that isn't a picture, and pictures over 3 MB", async () => {
    const { client } = await setUp(app);
    const id = await trip(client);
    expect((await put(client, id, "<html><script>alert(1)</script></html>")).status).toBe(400);
    expect((await put(client, id, "<svg xmlns='http://www.w3.org/2000/svg'/>", "image/svg+xml")).status).toBe(400);
    expect((await put(client, id, "")).status).toBe(400);
    expect((await put(client, id, Buffer.concat([JPEG, Buffer.alloc(3 * 1024 * 1024)]))).status).toBe(413);
    expect(files()).toEqual([]);
  });

  it("needs a sign-in, the trip's owner and the app's own origin", async () => {
    const { client } = await setUp(app);
    const id = await trip(client);
    await put(client, id, JPEG);
    const anon = new Client(app.base);
    expect((await anon.get(`/api/trips/${id}/cover`)).status).toBe(401);
    expect((await put(anon, id, JPEG)).status).toBe(401);
    const { client: other } = await addPerson(app, client);
    expect((await other.get(`/api/trips/${id}/cover`)).status).toBe(404);
    expect((await put(other, id, JPEG)).status).toBe(404);
    expect((await other.req("DELETE", `/api/trips/${id}/cover`)).status).toBe(404);
    expect((await put(client, "..%2F..%2Fetc", JPEG)).status).toBe(404);
    client.origin = "https://evil.example";
    expect((await put(client, id, JPEG)).status).toBe(403);
    expect(files()).toHaveLength(1);
  });

  it("goes with its trip, and sweeps files nothing points to", async () => {
    const { client } = await setUp(app);
    const id = await trip(client);
    const { data } = await put(client, id, JPEG);
    fs.writeFileSync(path.join(app.dataDir, "covers", "left-over.tmp"), "x");
    sweepCovers(app.db, app.dataDir);
    expect(files()).toEqual([data.cover]);
    expect((await client.req("DELETE", `/api/trips/${id}`)).status).toBe(200);
    expect(files()).toEqual([]);
  });

  it("gives the route of a trip's flights with known airports", async () => {
    const { client } = await setUp(app);
    const f = await client.req("POST", "/api/flights/manual", { json: { number: "TP1", date: "2030-05-01", from: "AMS", to: "LIS", departs: "08:00", arrives: "11:00", depOffset: 60, arrOffset: 0 } });
    app.db.prepare("UPDATE flights SET dep_lat = 52.31, dep_lon = 4.76, arr_lat = 38.77, arr_lon = -9.13").run();
    const { trip: t } = (await client.get(`/api/trips/${f.data.flight.tripId}`)).data;
    expect(t.legs).toMatchObject([{ from: { iata: "AMS", lat: 52.31, lon: 4.76 }, to: { iata: "LIS", lat: 38.77, lon: -9.13 } }]);
    app.db.prepare("UPDATE flights SET arr_lat = NULL").run();
    expect((await client.get(`/api/trips/${f.data.flight.tripId}`)).data.trip.legs).toEqual([]);
  });
});
