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
 */
import type { DB } from "../../db.js";
import { apiKey } from "../../apis.js";
import type { AiFetch } from "../../ai.js";

const VISION = "https://vision.googleapis.com/v1/images:annotate";
const MAX_BYTES = 10 * 1024 * 1024;

export interface Lens {
  /** Google's best guess of what the photo shows ("pikachu pin"), "" when none */ guess: string;
  /** names linked to the picture, best first ("Pokémon", "Pikachu") */ entities: string[];
  /** pages that show this same picture (whole or in part) */ pages: { url: string; title: string }[];
}
export const NO_LENS: Lens = { guess: "", entities: [], pages: [] };

export const lensReady = (db: DB, settingsKey: Buffer) => !!apiKey(db, settingsKey, "googlevision");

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
    if (url && !pages.some((x) => x.url === url)) pages.push({ url, title: plain(p.pageTitle, 200) });
    if (pages.length >= 8) break;
  }
  return { guess, entities: [...new Set(entities)].slice(0, 6), pages };
}

/** Ask Google Cloud Vision about the photo. Throws a short, user-safe message when it fails; the research goes on without it. */
export async function lensSearch(db: DB, settingsKey: Buffer, photo: { bytes: Buffer; mime: string }, fetcher: AiFetch): Promise<Lens> {
  const key = apiKey(db, settingsKey, "googlevision");
  if (!key) return NO_LENS;
  if (photo.bytes.length > MAX_BYTES) throw new Error("The photo is too large for the image search.");
  let res: Response;
  try {
    res = await fetcher(VISION, { method: "POST", redirect: "error", signal: AbortSignal.timeout(30_000), headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ requests: [{ image: { content: photo.bytes.toString("base64") }, features: [{ type: "WEB_DETECTION", maxResults: 10 }] }] }) });
  } catch { throw new Error("Google Cloud Vision could not be reached."); }
  if (res.status === 400 || res.status === 401 || res.status === 403) throw new Error("Google Cloud Vision refused the key (is the Cloud Vision API enabled for it?).");
  if (res.status === 429) throw new Error("Google Cloud Vision's limit is reached.");
  if (!res.ok) throw new Error("Google Cloud Vision answered with an error.");
  return readLens(await res.json().catch(() => ({})));
}
