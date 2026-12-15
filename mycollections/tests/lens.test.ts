import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { migrate, openDatabase } from "../server/src/db.js";
import { keyFits, saveApiKey } from "../server/src/apis.js";
import sharp from "sharp";
import { lensReady, lensSearch, readGoogleLens, readLens, refusal, SERPAPI_IMAGE, SERPAPI_SEARCH, smallJpeg } from "../server/src/ai/research/lens.js";
import { aboutThisItem, identifiable, lensFacts, queriesFor, readDetails, readObservation, type Source } from "../server/src/ai/research/pipeline.js";

// a made-up key of the right shape (not a real credential)
const KEY = `AIza${"x".repeat(35)}`;
const answer = { responses: [{ webDetection: {
  bestGuessLabels: [{ label: "nicolas pin 2013" }],
  webEntities: [{ description: "Nicolas", score: 0.9 }, { description: "<b>Mascot</b>", score: 0.7 }, { description: "Noise", score: 0.2 }],
  pagesWithMatchingImages: [{ url: "https://colnect.com/en/pins/item/1", pageTitle: "Nicolas 2013 pin" }, { url: "javascript:alert(1)" }, { url: "https://user:pw@evil.example/" }, { url: "https://colnect.com/en/pins/item/1" }],
} }] };

describe("image search (1.5.5): Google Cloud Vision web detection", () => {
  it("reads only plain text and http(s) pages from the answer", () => {
    expect(readLens(answer)).toEqual({ guess: "nicolas pin 2013", entities: ["Nicolas", "Mascot"], pages: [{ url: "https://colnect.com/en/pins/item/1", title: "Nicolas 2013 pin" }] });
    expect(readLens(null)).toEqual({ guess: "", entities: [], pages: [] });
    expect(readLens({ responses: [{ webDetection: { webEntities: "x", pagesWithMatchingImages: [{ url: 5 }] } }] })).toEqual({ guess: "", entities: [], pages: [] });
  });

  it("sends the photo inline with the key in a header, only when a key is saved", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mc-lens-")), db = openDatabase(dir); migrate(db);
    const sk = crypto.randomBytes(32);
    const calls: { url: string; init: RequestInit }[] = [];
    const fetcher = (async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response(JSON.stringify(answer), { status: 200 }); }) as unknown as typeof fetch;
    const photo = { bytes: Buffer.from("photo"), mime: "image/jpeg" };
    expect(lensReady(db, sk)).toBe(false);
    expect(await lensSearch(db, sk, photo, fetcher)).toEqual({ guess: "", entities: [], pages: [] });
    expect(calls).toHaveLength(0);
    expect(keyFits("googlevision", KEY)).toBe(true);
    expect(keyFits("googlevision", "sk-ant-123")).toBe(false);
    saveApiKey(db, sk, "googlevision", KEY);
    expect(lensReady(db, sk)).toBe(true);
    const r = await lensSearch(db, sk, photo, fetcher);
    expect(r.guess).toBe("nicolas pin 2013");
    expect(calls[0]!.url).toBe("https://vision.googleapis.com/v1/images:annotate");          // fixed address, no key in it
    expect((calls[0]!.init.headers as Record<string, string>)["x-goog-api-key"]).toBe(KEY);
    expect(JSON.parse(String(calls[0]!.init.body)).requests[0]).toEqual({ image: { content: Buffer.from("photo").toString("base64") }, features: [{ type: "WEB_DETECTION", maxResults: 10 }] });
    const refused = (async () => new Response("{}", { status: 403 })) as unknown as typeof fetch;
    // the same photo within a week is answered from this Umbrel, without asking Google (1.9.0)
    expect(await lensSearch(db, sk, photo, refused)).toMatchObject({ guess: "nicolas pin 2013" });
    expect(calls).toHaveLength(1);
    db.exec("DELETE FROM search_cache");
    await expect(lensSearch(db, sk, photo, refused)).rejects.toThrow("refused the key");
    const billing = (async () => new Response(JSON.stringify({ error: { code: 403, message: "x", details: [{ reason: "BILLING_DISABLED" }] } }), { status: 403 })) as unknown as typeof fetch;
    await expect(lensSearch(db, sk, photo, billing)).rejects.toThrow("no billing account");
    db.close(); fs.rmSync(dir, { recursive: true, force: true });
  });

  it("lets an item with only a date be identified by its picture, and reads the pages that show it", () => {
    const o = readObservation({ category: "enamel pin", text: [{ text: "2013", clear: true }] });
    expect(identifiable(o)).toBe(false);
    o.lens = readLens(answer);
    expect(identifiable(o)).toBe(true);
    const q = queriesFor(o);
    expect(q[0]!.q).toBe("nicolas pin 2013");                                                 // Google's guess searched first
    expect(q.some((x) => x.item && x.q.includes("nicolas pin 2013"))).toBe(true);           // and in collector catalogues
    expect(q.some((x) => x.domains?.includes("wikipedia.org"))).toBe(false);                 // never a topic on Wikipedia (1.9.0)
    const src = (url: string, text: string): Source => ({ id: "S1", url, title: "", tier: 8, kind: "", excerpt: text, full: text });
    expect(aboutThisItem(src("https://colnect.com/en/pins/item/1", "A pin."), o)).toBe(true);  // shows this same picture
    expect(aboutThisItem(src("https://www.ebay.com/itm/9", "Pokemon 2013 enamel pin"), o)).toBe(false);
  });

  it("tells the writer what the image search matched (1.5.8), and nothing without it", () => {
    const o = readObservation({ category: "enamel pin" });
    expect(lensFacts(o)).toBe("");
    o.lens = { guess: "beauty and the beast pin", entities: ["Beauty and the Beast", "Cogsworth", "Lumière"], pages: [{ url: "https://pinpics.com/x", title: "" }] };
    expect(lensFacts(o)).toContain('(1 web pages show the same picture): best guess "beauty and the beast pin"; related names: Beauty and the Beast, Cogsworth, Lumière.');
  });

  it("says what Google refused, from its fixed codes only (1.5.9)", () => {
    expect(refusal({ error: { details: [{ reason: "SERVICE_DISABLED" }] } })).toContain("isn't enabled");
    expect(refusal({ error: { message: "API key not valid. Please pass a valid API key." } })).toContain("isn't valid");
    expect(refusal({ error: { details: [{ reason: "API_KEY_SERVICE_BLOCKED" }] } })).toContain("restricted to other APIs");
    expect(refusal({ error: { message: "<script>x</script>" } })).not.toContain("<script>");
    expect(refusal(null)).toContain("refused the key");
  });
});

describe("Google Lens through SerpApi (1.5.11)", () => {
  const LENS_KEY = "c".repeat(64);   // made up, right shape
  const lensAnswer = {
    visual_matches: [
      { title: "Disney Beauty and the Beast Family Pin - eBay", link: "https://www.ebay.com/itm/1", price: { value: "$12.99", extracted_value: 12.99, currency: "$" } },
      { title: "<b>Beauty</b> and the Beast pin | Pin Trading", link: "https://pins.example/b" },
      { title: "bad", link: "javascript:alert(1)" }, { title: "dup", link: "https://www.ebay.com/itm/1" },
      { title: "no price digits", link: "https://shop.example/c", price: { value: "Free" } },
    ],
    related_content: [{ query: "Beauty and the Beast pin" }, { query: "Disney pin trading" }],
  };
  const photo = async () => ({ bytes: await sharp({ create: { width: 2400, height: 2400, channels: 3, background: "#808080", noise: { type: "gaussian", mean: 128, sigma: 60 } } }).jpeg({ quality: 95 }).toBuffer(), mime: "image/jpeg" });

  it("reads only plain text, http(s) pages and prices with digits", () => {
    expect(readGoogleLens(lensAnswer)).toEqual({ guess: "Beauty and the Beast pin", entities: ["Beauty and the Beast pin", "Disney pin trading"], pages: [
      { url: "https://www.ebay.com/itm/1", title: "Disney Beauty and the Beast Family Pin - eBay", price: "$12.99" },
      { url: "https://pins.example/b", title: "Beauty and the Beast pin | Pin Trading" },
      { url: "https://shop.example/c", title: "no price digits" },
    ] });
    expect(readGoogleLens({ visual_matches: [{ title: "Lumière candle pin - Etsy", link: "https://etsy.example/1" }] }).guess).toBe("Lumière candle pin");   // no related searches: the first title
    expect(readGoogleLens(null)).toEqual({ guess: "", entities: [], pages: [] });
  });

  it("makes the photo a JPEG under 500 KB", async () => {
    const p = await photo();
    expect(p.bytes.length).toBeGreaterThan(500_000);
    const small = await smallJpeg(p.bytes);
    expect(small.length).toBeLessThanOrEqual(500_000);
    expect((await sharp(small).metadata()).format).toBe("jpeg");
  });

  it("uploads the photo to SerpApi's fixed address, searches by image_id, and falls back to Cloud Vision when Lens fails", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mc-lens-")), db = openDatabase(dir); migrate(db);
    const sk = crypto.randomBytes(32);
    const calls: { url: string; init: RequestInit }[] = [];
    let lensUp = true;
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url === SERPAPI_IMAGE) return lensUp ? new Response('{"image_id":"abc_123"}', { status: 200 }) : new Response('{"error":"Your account has run out of searches."}', { status: 429 });
      if (url.startsWith(SERPAPI_SEARCH)) return new Response(JSON.stringify(lensAnswer), { status: 200 });
      return new Response(JSON.stringify(answer), { status: 200 });
    }) as unknown as typeof fetch;
    const p = await photo();
    expect(keyFits("googlelens", LENS_KEY)).toBe(true);
    expect(keyFits("googlelens", "C".repeat(64))).toBe(false);
    saveApiKey(db, sk, "googlelens", LENS_KEY);
    expect(lensReady(db, sk)).toBe(true);
    const r = await lensSearch(db, sk, p, fetcher);
    expect(r).toMatchObject({ by: "Google Lens", guess: "Beauty and the Beast pin" });
    expect(r.pages[0]!.price).toBe("$12.99");
    expect(calls[0]!.url).toBe(SERPAPI_IMAGE);
    expect(calls[0]!.init.redirect).toBe("error");
    const form = calls[0]!.init.body as FormData;
    expect((form.get("image") as Blob).size).toBeLessThanOrEqual(500_000);
    expect(form.get("api_key")).toBe(LENS_KEY);
    const q = new URL(calls[1]!.url);
    expect(q.origin + q.pathname).toBe(SERPAPI_SEARCH);
    expect(Object.fromEntries(q.searchParams)).toMatchObject({ engine: "google_lens", image_id: "abc_123" });
    expect(calls).toHaveLength(2);                                                                     // prices found: no products search
    // Lens refused, no Vision key: a fixed message; with a Vision key: Vision answers and the report says Lens failed
    lensUp = false;
    db.exec("DELETE FROM search_cache");
    await expect(lensSearch(db, sk, p, fetcher)).rejects.toThrow("This month's Google Lens searches on SerpApi are used up.");
    saveApiKey(db, sk, "googlevision", KEY);
    expect(await lensSearch(db, sk, p, fetcher)).toMatchObject({ by: "Google Cloud Vision", guess: "nicolas pin 2013", note: "This month's Google Lens searches on SerpApi are used up." });
    // an image_id that isn't plain is refused
    const odd = (async (url: string) => new Response(url === SERPAPI_IMAGE ? '{"image_id":"../x?y"}' : "{}", { status: 200 })) as unknown as typeof fetch;
    saveApiKey(db, sk, "googlevision", null);
    lensUp = true;
    db.exec("DELETE FROM search_cache");
    await expect(lensSearch(db, sk, p, odd)).rejects.toThrow("didn't take the photo");
    db.close(); fs.rmSync(dir, { recursive: true, force: true });
  });

  it("uses a shop price Google Lens gave for a page about this item", () => {
    const o = readObservation({ category: "pin", text: [{ text: "Disney Collection", clear: true }] });
    o.lens = { guess: "Beauty and the Beast pin", entities: [], pages: [{ url: "https://www.ebay.com/itm/1", title: "Beauty and the Beast pin", price: "$12.99" }], by: "Google Lens" };
    const s: Source = { id: "S1", url: "https://www.ebay.com/itm/1", title: "", tier: 9, kind: "", excerpt: "Beauty and the Beast pin. Price: $12.99.", full: "Beauty and the Beast pin. Price: $12.99." };
    const r = readDetails([{ src: s, j: { same_item: true, item: { price: "" } } }], o, { date: "2026-12-11", perEuro: { USD: 1.05 } });
    expect(r.details.value).toMatchObject({ avgCents: 1237, n: 1, asking: true, converted: ["USD"] });
  });
});

describe("Google Lens products search (1.5.12)", () => {
  it("searches Lens's products once more when the matches have no prices", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mc-lens-")), db = openDatabase(dir); migrate(db);
    const sk = crypto.randomBytes(32);
    saveApiKey(db, sk, "googlelens", "d".repeat(64));
    const urls: string[] = [];
    const fetcher = (async (url: string) => {
      urls.push(url);
      if (url === SERPAPI_IMAGE) return new Response('{"image_id":"id1"}', { status: 200 });
      const t = new URL(url).searchParams.get("type");
      return new Response(JSON.stringify(t === "products"
        ? { visual_matches: [{ title: "Family pin - Shop", link: "https://shop.example/p", price: { value: "$12.99" } }, { title: "no price", link: "https://shop.example/q" }] }
        : { visual_matches: [{ title: "Family pin", link: "https://pins.example/a" }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const bytes = await sharp({ create: { width: 50, height: 50, channels: 3, background: "#ff0000" } }).jpeg().toBuffer();
    const r = await lensSearch(db, sk, { bytes, mime: "image/jpeg" }, fetcher);
    expect(urls.filter((u) => u.startsWith(SERPAPI_SEARCH)).map((u) => new URL(u).searchParams.get("type"))).toEqual([null, "products"]);
    expect(r.pages).toEqual([{ url: "https://shop.example/p", title: "Family pin - Shop", price: "$12.99" }, { url: "https://pins.example/a", title: "Family pin" }]);
    db.close(); fs.rmSync(dir, { recursive: true, force: true });
  });
});
