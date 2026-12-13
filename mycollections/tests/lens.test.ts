import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { migrate, openDatabase } from "../server/src/db.js";
import { keyFits, saveApiKey } from "../server/src/apis.js";
import { lensReady, lensSearch, readLens, refusal } from "../server/src/ai/research/lens.js";
import { aboutThisItem, identifiable, lensFacts, queriesFor, readObservation, type Source } from "../server/src/ai/research/pipeline.js";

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
    expect(q.some((x) => x.domains?.[0] === "wikipedia.org" && x.q === "Nicolas")).toBe(true);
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
