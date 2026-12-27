import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addPerson, Client, fakePhotos, photoCalls, photoState, resetFakes, setUp, startApp, type TestApp } from "./helpers.js";
import { PhotoFinder } from "../server/src/trips/photos.js";

let app: TestApp;
beforeEach(async () => { resetFakes(); app = await startApp(); });
afterEach(async () => { await app.close(); });

const files = () => { try { return fs.readdirSync(path.join(app.dataDir, "covers")); } catch { return []; } };
const trip = async (c: Client, city = "Amsterdam", country = "NL") =>
  (await c.post("/api/bookings", { kind: "hotel", title: "Secret hotel", start: { date: "2030-05-01", time: "15:00", tz: "UTC", city, country } })).data.booking.tripId as string;
const picture = (pageid: number, name: string, more: Record<string, unknown> = {}) => ({
  pageid, title: `File:${name}.jpg`, index: pageid,
  imageinfo: [{
    mime: "image/jpeg", width: 4000, height: 2500, descriptionurl: `https://commons.wikimedia.org/wiki/File:${name}.jpg`,
    thumburl: `https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/${name}.jpg/1280px-${name}.jpg?utm_source=commons.wikimedia.org`,
    extmetadata: { Artist: { value: '<a href="//x">Ana &amp; Rui</a><script>' }, LicenseShortName: { value: "CC BY-SA 4.0" }, LicenseUrl: { value: "http://creativecommons.org/licenses/by-sa/4.0" } }, ...more,
  }],
});
/** Wikipedia knows these articles (title → article); Commons answers these pictures. */
const wikimedia = (articles: Record<string, object>, lead: object[], search: object[]) => {
  photoState.answer = (u) => u.host === "en.wikipedia.org"
    ? { query: { pages: u.searchParams.get("titles")!.split("|").map((title) => (articles[title] ? { title, ...articles[title] } : { title, missing: true })) } }
    : { query: { pages: u.searchParams.has("titles") ? lead : search } };
};
/** Opens the trip until its photo has been looked for. */
const settled = async (c: Client, id: string) => {
  for (let i = 0; i < 100; i++) { const t = (await c.get(`/api/trips/${id}`)).data.trip; if (!t.finding) return t; await new Promise((r) => setTimeout(r, 10)); }
  throw new Error("still looking");
};

describe("photos of the place", () => {
  it("gives a new trip its city's photo with the credit, sending only the place", async () => {
    wikimedia({ Amsterdam: { pageimage: "Canal.jpg" } }, [picture(1, "Canal")], [picture(2, "Skyline")]);
    const { client } = await setUp(app);
    const id = await trip(client);
    expect((await client.get("/api/trips")).data.trips[0].finding).toBe(true);
    const t = await settled(client, id);
    expect(t).toMatchObject({ coverKind: "auto", credit: { author: "Ana & Rui", license: "CC BY-SA 4.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0", page: "https://commons.wikimedia.org/wiki/File:Canal.jpg" } });
    expect(files()).toEqual([t.cover]);
    expect((await client.get(`/api/trips/${id}/cover`)).headers.get("content-type")).toBe("image/jpeg");
    expect(photoCalls.join(" ")).not.toMatch(/Secret|2030|reviewer|Rita/i);
    expect(new Set(photoCalls.map((u) => new URL(u).host))).toEqual(new Set(["en.wikipedia.org", "commons.wikimedia.org", "thumb.wikimedia.org"]));
    // once is enough
    const n = photoCalls.length;
    await settled(client, id);
    expect(photoCalls).toHaveLength(n);
  });

  it("uses the country when the city has none, and the map when nothing is found", async () => {
    wikimedia({ Netherlands: { pageimage: "Flag.svg" } }, [], []);
    const { client } = await setUp(app);
    const id = await trip(client);
    expect(await settled(client, id)).toMatchObject({ cover: null, coverKind: "auto", credit: null });
    expect(photoCalls.some((u) => new URL(u).searchParams.get("titles") === "Netherlands")).toBe(true);
    expect(files()).toEqual([]);
  });

  it("skips flags, small and tall pictures, and pictures kept anywhere else", async () => {
    wikimedia({ Amsterdam: {} }, [], [picture(1, "Flag of Amsterdam"), picture(2, "Small", { width: 900 }), picture(3, "Tall", { height: 6000 }), picture(4, "Elsewhere", { thumburl: "https://evil.example/1280px-x.jpg" }), picture(5, "Inside", { thumburl: "http://10.21.0.1/x.jpg" }), picture(6, "Good")]);
    const { client } = await setUp(app);
    const id = await trip(client);
    const r = await client.get(`/api/trips/${id}/cover/photos`);
    expect(r.data.photos).toEqual([{ id: 6, title: "Good", author: "Ana & Rui", license: "CC BY-SA 4.0" }]);
  });

  it("doesn't take a place of the same name far from the airport", async () => {
    wikimedia({ "San José": { pageimage: "California.jpg", coordinates: [{ lat: 37.3, lon: -121.9 }] } }, [picture(1, "California")], []);
    const { client } = await setUp(app);
    const f = await client.post("/api/flights/manual", { number: "IB1", date: "2030-05-01", from: "MAD", to: "SJO", departs: "08:00", arrives: "11:00", depOffset: 60, arrOffset: -360 });
    app.db.prepare("UPDATE flights SET dep_lat = 40.5, dep_lon = -3.6, dep_city = 'Madrid', arr_lat = 9.99, arr_lon = -84.2, arr_city = 'San José', arr_country = 'CR'").run();
    expect((await client.get(`/api/trips/${f.data.flight.tripId}/cover/photos`)).data.photos).toEqual([]);
  });

  it("lets the person choose a listed photo, the map, their own, or the automatic one again", async () => {
    wikimedia({ Amsterdam: { pageimage: "Canal.jpg" }, Utrecht: {} }, [picture(1, "Canal")], [picture(2, "Tower")]);
    const { client } = await setUp(app);
    const id = await trip(client);
    await settled(client, id);
    await client.get(`/api/trips/${id}/cover/photos?q=${encodeURIComponent('Utrecht" incategory:x -y')}`);
    const typed = photoCalls.map((u) => new URL(u).searchParams.get("titles") ?? "").filter((x) => x.startsWith("Utrecht"));
    expect(typed).toEqual(["Utrecht incategory x y"]);
    const small = await client.get(`/api/trips/${id}/cover/photos/2`);
    expect(small.status).toBe(200);
    expect(photoCalls.at(-1)).toContain("/500px-");

    expect((await client.post(`/api/trips/${id}/cover`, { photo: 2 })).status).toBe(200);
    expect(await settled(client, id)).toMatchObject({ coverKind: "chosen", credit: { page: "https://commons.wikimedia.org/wiki/File:Tower.jpg" } });
    expect(files()).toHaveLength(1);
    expect((await client.post(`/api/trips/${id}/cover`, { map: true })).status).toBe(200);
    expect(await settled(client, id)).toMatchObject({ coverKind: "map", cover: null, credit: null });
    expect(files()).toEqual([]);
    await client.req("PUT", `/api/trips/${id}/cover`, { body: photoState.picture, headers: { "content-type": "image/jpeg" } });
    expect(await settled(client, id)).toMatchObject({ coverKind: "own", credit: null });
    await client.del(`/api/trips/${id}/cover`);
    expect(await settled(client, id)).toMatchObject({ coverKind: "auto", credit: { author: "Ana & Rui" } });
    expect(files()).toHaveLength(1);
  });

  it("looks for nothing when the person turned it off", async () => {
    const { client } = await setUp(app);
    await client.put("/api/settings/maps", { style: "quiet", autoPhotos: false });
    const id = await trip(client);
    expect((await client.get(`/api/trips/${id}`)).data.trip.finding).toBe(false);
    expect(photoCalls).toEqual([]);
  });

  it("keeps working when Wikimedia doesn't, and never stores what isn't a picture", async () => {
    wikimedia({ Amsterdam: { pageimage: "Canal.jpg" } }, [picture(1, "Canal")], []);
    photoState.picture = Buffer.from("<html>not a picture</html>");
    const { client } = await setUp(app);
    const id = await trip(client);
    expect((await settled(client, id)).cover).toBeNull();
    expect((await client.post(`/api/trips/${id}/cover`, { photo: 1 })).status).toBe(502);
    expect(files()).toEqual([]);
    photoState.status = 503;
    expect((await client.get(`/api/trips/${id}/cover/photos?q=Utrecht`)).status).toBe(502);
  });

  it("needs a sign-in, the trip's owner, the app's own origin and a listed photo", async () => {
    wikimedia({ Amsterdam: { pageimage: "Canal.jpg" } }, [picture(1, "Canal")], []);
    const { client } = await setUp(app);
    const id = await trip(client);
    await settled(client, id);
    const anon = new Client(app.base), { client: other } = await addPerson(app, client);
    for (const [c, status] of [[anon, 401], [other, 404]] as const) {
      expect((await c.get(`/api/trips/${id}/cover/photos`)).status).toBe(status);
      expect((await c.get(`/api/trips/${id}/cover/photos/1`)).status).toBe(status);
      expect((await c.post(`/api/trips/${id}/cover`, { map: true })).status).toBe(status);
    }
    expect((await client.get(`/api/trips/${id}/cover/photos/999`)).status).toBe(404);
    expect((await client.post(`/api/trips/${id}/cover`, { photo: 999 })).status).toBe(404);
    expect((await client.post(`/api/trips/${id}/cover`, { photo: "https://evil.example" })).status).toBe(400);
    expect((await client.get(`/api/trips/${id}/cover/photos?q=${"x".repeat(81)}`)).status).toBe(400);
    client.origin = "https://evil.example";
    expect((await client.post(`/api/trips/${id}/cover`, { map: true })).status).toBe(403);
  });

  it("asks nothing more while Wikimedia says to wait, then carries on", async () => {
    wikimedia({ Amsterdam: { pageimage: "Canal.jpg" } }, [picture(1, "Canal")], []);
    const { client } = await setUp(app);
    await client.put("/api/settings/maps", { style: "quiet", autoPhotos: false });
    const id = await trip(client);
    const waits: number[] = [];
    const finder = new PhotoFinder(() => app.db, app.dataDir, fakePhotos, async (ms) => { waits.push(ms); photoState.status = 200; vi.setSystemTime(Date.now() + ms); });
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      photoState.status = 429; photoState.retryAfter = 24;
      const row = app.db.prepare("SELECT * FROM trips WHERE id = ?").get(id) as never;
      expect(finder.want(row, { city: "Amsterdam", country: "NL" })).toBe(true);
      await vi.waitFor(() => expect(files()).toHaveLength(1));
      expect(waits).toHaveLength(1);
      expect(waits[0]).toBeGreaterThan(23_000);
      photoState.status = 429;
      const n = photoCalls.length;
      await expect(finder.ofText("Utrecht")).rejects.toThrow();
      await expect(finder.ofText("Leiden")).rejects.toThrow();
      expect(photoCalls).toHaveLength(n + 1);
    } finally { vi.useRealTimers(); }
  });
});
