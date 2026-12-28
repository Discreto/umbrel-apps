/**
 * Image search ("Google Lens"-style) for "Suggest from the photo": Google Cloud Vision's Web Detection finds the
 * web pages that show this same picture, Google's best guess of what it is, and the names it links to it. A small
 * vision model can't name a character, a mascot or a design from its drawing; the web's copies of the photo can.
 *
 * - Used only when an admin saved a Google Cloud Vision key in Settings → APIs, which says that the cover photo
 *   is then sent to Google (one request per suggestion). The key is stored encrypted and sent in a header, never
 *   in the address [L-03, C-05].
 * - One fixed https address [A01-4]; the photo goes inline (base64), never by a link to the Umbrel.
 * - The answer is untrusted data [C-06]: expected keys only, plain text, length-capped; page addresses must be
 *   http(s) and are read later through page.ts, which blocks private and local addresses.
 *
 * Google Lens (1.5.11), through SerpApi (Google has no public Lens API), is tried first when its key is saved: it
 * finds far more pages for drawings and merchandise than Web Detection, with shop prices. The cover photo is made
 * a JPEG under 500 KB (SerpApi's limit), uploaded to SerpApi's fixed address (multipart, the key in the form body),
 * and searched by the image_id it returns (expires in 10 minutes). SerpApi takes the key only in the address of a
 * search, so those addresses are never logged. Cloud Vision is the fallback when Lens fails.
 */
import sharp from "sharp";
import type { DB } from "../../db.js";
import { apiKey } from "../../apis.js";
import type { AiFetch } from "../../ai.js";
import { cached } from "./cache.js";

const VISION = "https://vision.googleapis.com/v1/images:annotate";
const MAX_BYTES = 10 * 1024 * 1024;

export interface Lens {
  /** Google's best guess of what the photo shows ("pikachu pin"), "" when none */ guess: string;
  /** names linked to the picture, best first ("Pokémon", "Pikachu") */ entities: string[];
  /** pages that show this same picture (whole or in part); a shop's price as written ("$12.99") when Lens gives one */ pages: { url: string; title: string; price?: string; /** 1.27.0: the matching picture's address */ image?: string }[];
  /** which service answered */ by?: "Google Lens" | "Google Cloud Vision";
  /** why Google Lens failed when Cloud Vision answered instead */ note?: string;
}
export const NO_LENS: Lens = { guess: "", entities: [], pages: [] };

export const lensReady = (db: DB, settingsKey: Buffer) => !!apiKey(db, settingsKey, "googlelens") || !!apiKey(db, settingsKey, "googlevision");

const plain = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/<[^>]*>/g, " ").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const httpUrl = (v: unknown): string => {
  if (typeof v !== "string" || v.length > 500) return "";
  try { const u = new URL(v); return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password ? u.href : ""; } catch { return ""; }
};

/** Read Web Detection's answer (untrusted): the guess, up to 6 names scored 0.5 or more, up to 8 pages. */
export function readLens(j: unknown): Lens {
  const r = (((j as Record<string, unknown>)?.responses as unknown[]) ?? [])[0] as Record<string, unknown> | undefined;
  const w = (r?.webDetection ?? {}) as Record<string, unknown>;
  const arr = (v: unknown) => (Array.isArray(v) ? v : []) as Record<string, unknown>[];
  const guess = plain(arr(w.bestGuessLabels)[0]?.label, 100);
  const entities = arr(w.webEntities).filter((e) => typeof e.score === "number" && e.score >= 0.5).map((e) => plain(e.description, 80)).filter(Boolean);
  const pages: Lens["pages"] = [];
  for (const p of arr(w.pagesWithMatchingImages)) {
    const url = httpUrl(p.url);
    const image = httpUrl(arr(p.fullMatchingImages)[0]?.url) || httpUrl(arr(p.partialMatchingImages)[0]?.url);
    if (url && !pages.some((x) => x.url === url)) pages.push({ url, title: plain(p.pageTitle, 200), ...(image ? { image } : {}) });
    if (pages.length >= 8) break;
  }
  return { guess, entities: [...new Set(entities)].slice(0, 6), pages };
}

/** Google's reason for refusing (its fixed codes, never its text), as a fixed message that says what to change. */
const REASONS: Record<string, string> = {
  API_KEY_INVALID: "Google Cloud Vision says the key isn't valid. Copy it again from Google Cloud → APIs & Services → Credentials.",
  SERVICE_DISABLED: "The Cloud Vision API isn't enabled in the key's Google Cloud project. Enable it there (APIs & Services → Library → Cloud Vision API).",
  BILLING_DISABLED: "The key's Google Cloud project has no billing account. Link one in Google Cloud → Billing (the first 1,000 images a month stay free).",
  API_KEY_SERVICE_BLOCKED: "The key is restricted to other APIs. In Google Cloud → Credentials, edit the key and allow the Cloud Vision API.",
  API_KEY_HTTP_REFERRER_BLOCKED: "The key only works from certain websites. In Google Cloud → Credentials, set its application restriction to None.",
  API_KEY_IP_ADDRESS_BLOCKED: "The key only works from certain IP addresses. In Google Cloud → Credentials, set its application restriction to None.",
  ACCESS_TOKEN_SCOPE_INSUFFICIENT: "The key can't use the Cloud Vision API. Create an API key in the project where the API is enabled.",
};
export function refusal(body: unknown): string {
  const e = ((body as Record<string, unknown> | null)?.error ?? {}) as Record<string, unknown>;
  const details = (Array.isArray(e.details) ? e.details : []) as Record<string, unknown>[];
  const reason = details.map((d) => (typeof d.reason === "string" ? d.reason : "")).find((r) => r in REASONS);
  if (reason) return REASONS[reason]!;
  const msg = typeof e.message === "string" ? e.message : "";
  if (/billing/i.test(msg)) return REASONS.BILLING_DISABLED!;
  if (/has not been used|is disabled/i.test(msg)) return REASONS.SERVICE_DISABLED!;
  if (/api key not valid/i.test(msg)) return REASONS.API_KEY_INVALID!;
  return "Google Cloud Vision refused the key (is the Cloud Vision API enabled for it, with billing linked?).";
}

/** One Web Detection request with the given key; throws a short, user-safe message when Google refuses or can't be reached. */
async function annotate(key: string, bytes: Buffer, max: number, fetcher: AiFetch): Promise<unknown> {
  let res: Response;
  try {
    res = await fetcher(VISION, { method: "POST", redirect: "error", signal: AbortSignal.timeout(30_000), headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ requests: [{ image: { content: bytes.toString("base64") }, features: [{ type: "WEB_DETECTION", maxResults: max }] }] }) });
  } catch { throw new Error("Google Cloud Vision could not be reached."); }
  if (res.status === 400 || res.status === 401 || res.status === 403) throw new Error(refusal(await res.json().catch(() => null)));
  if (res.status === 429) throw new Error("Google Cloud Vision's limit is reached.");
  if (!res.ok) throw new Error("Google Cloud Vision answered with an error.");
  return res.json().catch(() => ({}));
}

/**
 * Ask Google Lens (SerpApi) about the photo, else Google Cloud Vision. Throws a short, user-safe message when every
 * saved service fails; the research goes on without it.
 */
export async function lensSearch(db: DB, settingsKey: Buffer, photo: { bytes: Buffer; mime: string }, fetcher: AiFetch, /** 1.27.0: one search only: no second one for shop prices */ once = false): Promise<Lens> {
  const lensKey = apiKey(db, settingsKey, "googlelens"), visionKey = apiKey(db, settingsKey, "googlevision");
  if (!lensKey && !visionKey) return NO_LENS;
  if (photo.bytes.length > MAX_BYTES) throw new Error("The photo is too large for the image search.");
  // the same photo within a week is answered from this Umbrel (research/cache.ts, 1.9.0); a partial answer isn't kept
  return (await cached(db, "lens", [lensKey ? "lens" : "", visionKey ? "vision" : "", once ? "pictures" : "prices", photo.bytes], () => askLens(lensKey, visionKey, photo, fetcher, once), (l) => !l.note && (l.pages.length > 0 || l.entities.length > 0 || !!l.guess))).value;
}

async function askLens(lensKey: string, visionKey: string, photo: { bytes: Buffer; mime: string }, fetcher: AiFetch, once: boolean): Promise<Lens> {
  let note = "";
  if (lensKey) {
    try { return { ...readGoogleLens(await googleLens(lensKey, photo.bytes, fetcher, once)), by: "Google Lens" }; } catch (e) {
      note = e instanceof Error ? e.message : "Google Lens failed.";
      if (!visionKey) throw new Error(note);
    }
  }
  return { ...readLens(await annotate(visionKey, photo.bytes, 10, fetcher)), by: "Google Cloud Vision", ...(note ? { note } : {}) };
}

// ---------- Google Lens through SerpApi
export const SERPAPI_IMAGE = "https://serpapi.com/image", SERPAPI_SEARCH = "https://serpapi.com/search.json", SERPAPI_ACCOUNT = "https://serpapi.com/account.json";
const LENS_MAX = 500_000;

/** The photo as a JPEG under 500 KB: smaller and lighter until it fits. */
export async function smallJpeg(bytes: Buffer): Promise<Buffer> {
  for (const [side, quality] of [[1280, 82], [1024, 75], [768, 70], [512, 60]] as const) {
    const out = await sharp(bytes, { limitInputPixels: 60_000_000 }).rotate().resize(side, side, { fit: "inside", withoutEnlargement: true }).jpeg({ quality }).toBuffer();
    if (out.length <= LENS_MAX) return out;
  }
  throw new Error("The photo couldn't be made small enough for Google Lens.");
}

/** SerpApi's answer when it refuses (fixed messages, never its own text). */
function serpRefusal(status: number): string {
  if (status === 401 || status === 403) return "SerpApi says the key isn't valid. Copy it again from serpapi.com → Api Key.";
  if (status === 429) return "This month's Google Lens searches on SerpApi are used up.";
  return "Google Lens (SerpApi) answered with an error.";
}
async function serp(fetcher: AiFetch, url: string, init: RequestInit): Promise<Record<string, unknown>> {
  let res: Response;
  try { res = await fetcher(url, { ...init, redirect: "error", signal: AbortSignal.timeout(60_000) }); } catch { throw new Error("Google Lens (SerpApi) could not be reached."); }
  if (!res.ok) throw new Error(serpRefusal(res.status));
  const j = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!j || typeof j !== "object") throw new Error("Google Lens (SerpApi) answered with an error.");
  // SerpApi says "Google Lens hasn't returned any results" as an error: no pages, not a failure
  const err = typeof j.error === "string" ? j.error.toLowerCase().slice(0, 300) : "";
  if (err && !err.includes("hasn't returned any results")) throw new Error(err.includes("run out of searches") ? serpRefusal(429) : err.includes("invalid api key") ? serpRefusal(401) : serpRefusal(500));
  return j;
}

/** Upload the photo, then search Google Lens with its image_id. */
async function googleLens(key: string, bytes: Buffer, fetcher: AiFetch, once: boolean): Promise<Record<string, unknown>> {
  const jpeg = await smallJpeg(bytes);
  const form = new FormData();
  form.append("image", new Blob([new Uint8Array(jpeg)], { type: "image/jpeg" }), "photo.jpg");
  form.append("api_key", key);
  const up = await serp(fetcher, SERPAPI_IMAGE, { method: "POST", body: form });
  const id = typeof up.image_id === "string" && /^[A-Za-z0-9_-]{1,200}$/.test(up.image_id) ? up.image_id : "";
  if (!id) throw new Error("Google Lens (SerpApi) didn't take the photo.");
  const q = new URLSearchParams({ engine: "google_lens", image_id: id, hl: "en", api_key: key });
  const all = await serp(fetcher, `${SERPAPI_SEARCH}?${q}`, { method: "GET" });
  // no shop prices among the matches: one more search, of Lens's products (shops with prices) for the same image
  const priced = (Array.isArray(all.visual_matches) ? all.visual_matches : []).some((m) => !!(m as Record<string, unknown>)?.price);
  if (priced || once) return all;
  q.set("type", "products");
  try {
    const products = await serp(fetcher, `${SERPAPI_SEARCH}?${q}`, { method: "GET" });
    const p = Array.isArray(products.visual_matches) ? products.visual_matches : [];
    return { ...all, visual_matches: [...p.filter((m) => !!(m as Record<string, unknown>)?.price).slice(0, 4), ...(Array.isArray(all.visual_matches) ? all.visual_matches : [])] };
  } catch { return all; /* the matches without prices are still worth reading */ }
}

/** "Disney Beauty and the Beast Pin - eBay" → "Disney Beauty and the Beast Pin" */
const titleOnly = (t: string) => { let x = t; for (const sep of [" | ", " - ", " – ", " — "]) { const i = x.lastIndexOf(sep); if (i > 10) x = x.slice(0, i); } return x.trim(); };

/** Read Google Lens's answer (untrusted): up to 8 matching pages with their prices, the related searches as names. */
export function readGoogleLens(j: unknown): Lens {
  const o = (j ?? {}) as Record<string, unknown>;
  const arr = (v: unknown) => (Array.isArray(v) ? v : []) as Record<string, unknown>[];
  const pages: Lens["pages"] = [];
  for (const m of arr(o.visual_matches)) {
    const url = httpUrl(m.link), title = plain(m.title, 200);
    if (!url || pages.some((x) => x.url === url)) continue;
    const pr = (m.price ?? {}) as Record<string, unknown>;
    const price = plain(pr.value, 40);
    const image = httpUrl(m.thumbnail) || httpUrl(m.image);
    pages.push({ url, title, ...(price && /\d/.test(price) ? { price } : {}), ...(image ? { image } : {}) });
    if (pages.length >= 8) break;
  }
  const kg = arr(o.knowledge_graph).map((k) => plain(k.title, 100)).filter(Boolean);
  const related = arr(o.related_content).map((r) => plain(r.query, 80)).filter(Boolean);
  const entities = [...new Set([...kg, ...related])].slice(0, 6);
  const guess = (entities[0] ?? titleOnly(pages[0]?.title ?? "")).slice(0, 100);
  return { guess, entities, pages };
}

/** Try a SerpApi key before saving it (the account page costs no search). */
export async function checkSerpKey(key: string, fetcher: AiFetch): Promise<void> {
  await serp(fetcher, `${SERPAPI_ACCOUNT}?${new URLSearchParams({ api_key: key })}`, { method: "GET" });
}

/** A 1×1 PNG: checking a new key costs one image of the free 1,000 a month. */
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
/** Try a key before saving it, so a refused key is explained in Settings, not found out later in a report. */
export async function checkLensKey(key: string, fetcher: AiFetch): Promise<void> { await annotate(key, PIXEL, 1, fetcher); }
