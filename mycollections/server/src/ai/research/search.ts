/**
 * The web search service that "Suggest from the photo" researches with. A vision model can't browse, so the
 * app searches for it. Chosen in Settings → AI by an admin; the API key is stored encrypted and only ever
 * used here on the server [L-03, C-05]: it is never sent to the page (only its last four characters).
 *
 * Tavily: https://api.tavily.com/search (1 credit per basic search; the free plan has 1,000 a month). It
 * returns each page's text with the results, so the app doesn't have to fetch and clean every page itself
 * (minutes saved on a CPU-only server). Results are untrusted data [C-06]: text only, length-capped.
 */
import { deleteSetting, getSetting, setSetting, type DB } from "../../db.js";
import { decrypt, encrypt } from "../../security/crypto.js";
import { HttpError } from "../../security/http.js";
import type { AiFetch } from "../../ai.js";

export const SEARCH_PROVIDERS = ["none", "tavily"] as const;
export type SearchProvider = (typeof SEARCH_PROVIDERS)[number];
export const TAVILY_KEY_RE = /^tvly-[A-Za-z0-9_-]{10,200}$/;
const TAVILY = "https://api.tavily.com/search";

export interface SearchSettings { provider: SearchProvider; keySet: boolean; keyHint: string }
export interface SearchResult { url: string; title: string; snippet: string; /** the page's text, when the service sends it */ content: string }

function tavilyKey(db: DB, settingsKey: Buffer): string {
  const s = getSetting(db, "tavily_key");
  if (!s) return "";
  try { return decrypt(settingsKey, s.value, "setting:tavily_key"); } catch { return ""; }
}
export function readSearch(db: DB, settingsKey: Buffer): SearchSettings {
  const key = tavilyKey(db, settingsKey);
  const p = getSetting(db, "search_provider")?.value;
  return { provider: p === "tavily" ? "tavily" : "none", keySet: !!key, keyHint: key ? `…${key.slice(-4)}` : "" };
}
export function saveSearch(db: DB, settingsKey: Buffer, v: { provider: SearchProvider; key?: string | null }) {
  const willHaveKey = v.key ? true : v.key === null ? false : !!tavilyKey(db, settingsKey);
  if (v.provider === "tavily" && !willHaveKey) throw new HttpError(400, "bad_request", "Paste your Tavily API key to use Tavily.");
  if (v.key === null) deleteSetting(db, "tavily_key");
  else if (v.key) setSetting(db, "tavily_key", encrypt(settingsKey, v.key, "setting:tavily_key"), true);
  setSetting(db, "search_provider", v.provider);
}

/** Whether research can search the web now. */
export const searchReady = (db: DB, settingsKey: Buffer) => { const s = readSearch(db, settingsKey); return s.provider !== "none" && s.keySet; };

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ").slice(0, max) : "");
const httpUrl = (v: unknown): string => {
  if (typeof v !== "string" || v.length > 500) return "";
  try { const u = new URL(v); return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password ? u.href : ""; } catch { return ""; }
};

/** One web search: at most `max` results. Throws a clear HttpError when the service refuses or can't be reached. */
export async function webSearch(db: DB, settingsKey: Buffer, query: string, max: number, fetcher: AiFetch): Promise<SearchResult[]> {
  const s = readSearch(db, settingsKey);
  if (s.provider !== "tavily") return [];
  const key = tavilyKey(db, settingsKey);
  if (!key) throw new HttpError(409, "search_not_configured", "Add your Tavily API key in Settings → Web research.");
  let res: Response;
  try {
    res = await fetcher(TAVILY, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(30_000),
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ query: query.slice(0, 380), search_depth: "basic", max_results: Math.min(8, Math.max(1, max)), include_raw_content: true, include_answer: false, include_images: false }),
    });
  } catch { throw new HttpError(503, "search_unreachable", "The web search service could not be reached. Check the network and try again."); }
  if (res.status === 401 || res.status === 403) throw new HttpError(502, "search_key_rejected", "Tavily refused the API key. Check it in Settings → Web research.");
  if (res.status === 429 || res.status === 432 || res.status === 433) throw new HttpError(503, "search_limit", "The web search service's monthly or per-minute limit is reached. Try again later.");
  if (!res.ok) throw new HttpError(502, "search_error", "The web search service answered with an error. Try again later.");
  const j = (await res.json().catch(() => ({}))) as { results?: unknown };
  const list = Array.isArray(j.results) ? j.results : [];
  const out: SearchResult[] = [];
  for (const r of list.slice(0, max)) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const url = httpUrl(o.url);
    if (!url) continue;
    out.push({ url, title: text(o.title, 200), snippet: text(o.content, 1000), content: text(o.raw_content, 60_000) });
  }
  return out;
}
