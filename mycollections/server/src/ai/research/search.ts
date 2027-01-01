/**
 * The web search service that "Suggest from the photo" researches with. A vision model can't browse, so the
 * app searches for it. Chosen in Settings → Web research by an admin; the key (Settings → APIs, apis.ts) is stored encrypted and only ever
 * used here on the server [L-03, C-05]: it is never sent to the page (only its last four characters).
 *
 * Four services, each at its fixed https address (no address from the page or from results) [A01-4]:
 * - Tavily: https://api.tavily.com/search (free plan: 1,000 searches a month). It returns each page's text with the
 *   results, so the app doesn't have to fetch and clean every page itself (minutes saved on a CPU-only server).
 * - Real-Time Web Search on RapidAPI (OpenWeb Ninja): https://real-time-web-search.p.rapidapi.com/search, Google results.
 * - Brave Search API: https://api.search.brave.com/res/v1/web/search.
 * - Serper: https://google.serper.dev/search, Google results.
 * - SearXNG (1.14.0): your own SearXNG, at SEARXNG_URL from the environment only (never from the page), with its
 *   JSON format turned on. It runs on your network, so private addresses are allowed (as for Ollama), but not
 *   link-local / cloud metadata ones, credentials or paths; redirects are refused [A01-4]. No key, nothing paid.
 * The last four send titles, addresses and snippets only; the research then reads the pages itself (page.ts).
 * Results are untrusted data [C-06]: text only, length-capped.
 */
import { getSetting, setSetting, type DB } from "../../db.js";
import { apiKey, saveApiKey, type ApiId } from "../../apis.js";
import { HttpError } from "../../security/http.js";
import type { AiFetch } from "../../ai.js";
import { cached } from "./cache.js";
import { decodeEntities, repairText } from "./entities.js";
import { aiDefaults } from "../../config.js";
import { checkServiceUrl } from "../../ai.js";

export const SEARCH_PROVIDERS = ["none", "tavily", "rapidapi", "brave", "serper", "searxng"] as const;
export type SearchProvider = (typeof SEARCH_PROVIDERS)[number];
/** The services that need a key (all but SearXNG). */
type Keyed = Exclude<SearchProvider, "none" | "searxng">;
/** SearXNG's address from the environment, or "" (checked again before each search). */
export const searxngUrl = (env: NodeJS.ProcessEnv = process.env) => (env.SEARXNG_URL ?? "").trim().slice(0, 300);
export const TAVILY_KEY_RE = /^tvly-[A-Za-z0-9_-]{10,200}$/;
const NAMES: Record<Exclude<SearchProvider, "none">, string> = { tavily: "Tavily", rapidapi: "RapidAPI (Real-Time Web Search)", brave: "Brave Search", serper: "Serper", searxng: "SearXNG" };
const TAVILY = "https://api.tavily.com/search";
const RAPIDAPI_HOST = "real-time-web-search.p.rapidapi.com";
const BRAVE = "https://api.search.brave.com/res/v1/web/search";
const SERPER = "https://google.serper.dev/search";

/** provider: the chosen service; keySet/keyHint: its key; ready: the services that have a key saved. */
export interface SearchSettings { provider: SearchProvider; keySet: boolean; keyHint: string; ready: Exclude<SearchProvider, "none">[] }
export interface SearchResult { url: string; title: string; snippet: string; /** the page's text, when the service sends it */ content: string }

const providerOf = (v: string | undefined): SearchProvider => ((SEARCH_PROVIDERS as readonly string[]).includes(v ?? "") ? (v as SearchProvider) : "none");
/** The key of a keyed service; SearXNG has none, so "" (its address is what it needs). */
const keyOf = (db: DB, settingsKey: Buffer, p: SearchProvider) => (p === "none" || p === "searxng" ? "" : apiKey(db, settingsKey, p as ApiId));
const usable = (db: DB, settingsKey: Buffer, p: SearchProvider) => (p === "searxng" ? !!searxngUrl() : p !== "none" && !!keyOf(db, settingsKey, p));
export function readSearch(db: DB, settingsKey: Buffer): SearchSettings {
  // the saved choice; on a fresh install SEARCH_PROVIDER from the environment (1.14.0)
  const provider = providerOf(getSetting(db, "search_provider")?.value ?? aiDefaults().SEARCH_PROVIDER);
  const ready = (SEARCH_PROVIDERS.filter((p) => p !== "none") as Exclude<SearchProvider, "none">[]).filter((p) => usable(db, settingsKey, p));
  const key = keyOf(db, settingsKey, provider);
  return { provider, keySet: usable(db, settingsKey, provider), keyHint: key ? `…${key.slice(-4)}` : "", ready };
}
/** Choose the service (and, for older pages, save or remove its key in the same step). */
export function saveSearch(db: DB, settingsKey: Buffer, v: { provider: SearchProvider; key?: string | null }) {
  if (v.provider === "searxng") {
    if (!searxngUrl()) throw new HttpError(400, "bad_request", "Set SEARXNG_URL in the app's environment to use SearXNG.");
  } else if (v.provider !== "none") {
    const willHaveKey = v.key ? true : v.key === null ? false : !!apiKey(db, settingsKey, v.provider);
    if (!willHaveKey) throw new HttpError(400, "bad_request", `Add your ${NAMES[v.provider]} key under Settings → APIs first.`);
    if (v.key !== undefined) saveApiKey(db, settingsKey, v.provider, v.key);
  } else if (v.key === null) saveApiKey(db, settingsKey, "tavily", null);
  setSetting(db, "search_provider", v.provider);
}

/** Whether research can search the web now. */
export const searchReady = (db: DB, settingsKey: Buffer) => { const s = readSearch(db, settingsKey); return s.provider !== "none" && s.keySet; };
export type { Keyed as KeyedSearchProvider };

// entities decoded first (1.16.0): "M&aacute;gico" is "Mágico" in titles, snippets and page text
const text = (v: unknown, max: number) => (typeof v === "string" ? repairText(decodeEntities(v)).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ").slice(0, max) : "");
const httpUrl = (v: unknown): string => {
  if (typeof v !== "string" || v.length > 500) return "";
  try { const u = new URL(v); return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password ? u.href : ""; } catch { return ""; }
};

/** Collector catalogues, price guides and listings where small collectibles are documented (round 2 of the research). */
export const COLLECTOR_DOMAINS = ["colnect.com", "numista.com", "worthpoint.com", "pinpics.com", "ebay.com", "ebay.co.uk", "ebay.de", "ebay.es", "delcampe.net", "todocoleccion.net", "catawiki.com"];

export interface SearchOptions {
  /** only these websites: Tavily's include_domains; for the others "site:" terms in the query */
  domains?: string[];
  /** Tavily's "advanced" depth: better pages, 2 credits a search instead of 1 */
  deep?: boolean;
  /** this service instead of the chosen one (Settings → APIs → Check the key) */
  provider?: SearchProvider;
}

/** One web search: at most `max` results. Throws a clear HttpError when the service refuses or can't be reached. */
export async function webSearch(db: DB, settingsKey: Buffer, query: string, max: number, fetcher: AiFetch, opts: SearchOptions = {}): Promise<SearchResult[]> {
  const s = readSearch(db, settingsKey);
  const p = opts.provider ?? s.provider;
  if (p === "none") return [];
  const name = NAMES[p];
  let key: string;
  if (p === "searxng") {
    if (!searxngUrl()) throw new HttpError(409, "search_not_configured", "Set SEARXNG_URL in the app's environment, or choose another web search in Settings → AI.");
    key = await checkServiceUrl(searxngUrl(), "SearXNG");
  } else {
    key = apiKey(db, settingsKey, p);
    if (!key) throw new HttpError(409, "search_not_configured", `Add your ${name} key in Settings → APIs.`);
  }
  const n = Math.min(10, Math.max(1, max));   // 10 for the agentic research (1.19.0)
  const domains = (opts.domains ?? []).filter((d) => /^[a-z0-9.-]{3,60}$/.test(d)).slice(0, 12);
  // Google (Serper, RapidAPI) and Brave read "site:" terms; Brave only a few, so the first four
  // SearXNG: the address goes in place of a key (checked above); Google, Brave and SearXNG's engines read "site:" terms
  const sites = domains.length && p !== "tavily" ? ` (${domains.slice(0, p === "brave" ? 4 : 12).map((d) => `site:${d}`).join(" OR ")})` : "";
  const q = query.slice(0, 380 - sites.length) + sites;
  // the same search within a week is answered from this Umbrel (research/cache.ts, 1.9.0)
  const deep = !!opts.deep && p === "tavily";
  return (await cached(db, "search", [p, q, String(n), String(max), domains.join(","), deep ? "deep" : ""], () => ask(p, name, key, q, n, max, domains, deep, fetcher), () => true)).value;   // a search that found nothing is an answer too
}

async function ask(p: Exclude<SearchProvider, "none">, name: string, key: string, q: string, n: number, max: number, domains: string[], deep: boolean, fetcher: AiFetch): Promise<SearchResult[]> {
  const call = (): [string, RequestInit] => {
    const base: RequestInit = { redirect: "error", signal: AbortSignal.timeout(30_000) };
    if (p === "tavily") return [TAVILY, { ...base, method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ query: q, search_depth: deep ? "advanced" : "basic", max_results: n, include_raw_content: true, include_answer: false, include_images: false, ...(domains.length ? { include_domains: domains } : {}) }) }];
    if (p === "rapidapi") return [`https://${RAPIDAPI_HOST}/search?${new URLSearchParams({ q, num: String(n) })}`, { ...base, method: "GET", headers: { "x-rapidapi-key": key, "x-rapidapi-host": RAPIDAPI_HOST, accept: "application/json" } }];
    // SearXNG: the address checked by checkServiceUrl (passed in place of a key), JSON results
    if (p === "searxng") return [`${key}/search?${new URLSearchParams({ q, format: "json", safesearch: "1" })}`, { ...base, method: "GET", headers: { accept: "application/json" } }];
    if (p === "brave") return [`${BRAVE}?${new URLSearchParams({ q, count: String(n) })}`, { ...base, method: "GET", headers: { "x-subscription-token": key, accept: "application/json" } }];
    return [SERPER, { ...base, method: "POST", headers: { "content-type": "application/json", "x-api-key": key }, body: JSON.stringify({ q, num: n }) }];
  };
  let res: Response;
  try { const [url, init] = call(); res = await fetcher(url, init); }
  catch { throw new HttpError(503, "search_unreachable", "The web search service could not be reached. Check the network and try again."); }
  if (p === "searxng" && res.status === 403) throw new HttpError(502, "search_error", "SearXNG refused the JSON format. Add json to search.formats in SearXNG's settings.yml.");
  if (res.status === 401 || res.status === 403) throw new HttpError(502, "search_key_rejected", `${name} refused the API key${p === "rapidapi" ? " (or you aren't subscribed to Real-Time Web Search)" : ""}. Check it in Settings → APIs.`);
  if (res.status === 429 || res.status === 432 || res.status === 433) throw new HttpError(503, "search_limit", "The web search service's monthly or per-minute limit is reached. Try again later.");
  if (!res.ok) throw new HttpError(502, "search_error", "The web search service answered with an error. Try again later.");
  const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const out: SearchResult[] = [];
  for (const r of resultList(p, j).slice(0, max)) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const url = httpUrl(p === "serper" ? o.link : o.url);
    if (!url) continue;
    const snippet = p === "tavily" || p === "searxng" ? o.content : p === "brave" ? o.description : o.snippet;
    out.push({ url, title: text(o.title, 200), snippet: text(snippet, 1000).replace(/<\/?strong>/g, ""), content: p === "tavily" ? text(o.raw_content, 60_000) : "" });
  }
  return out;
}

/** Where each service puts its results. RapidAPI's has sent them as data[] and as data.organic_results[]. */
function resultList(p: Exclude<SearchProvider, "none">, j: Record<string, unknown>): unknown[] {
  const arr = (v: unknown) => (Array.isArray(v) ? v : []);
  if (p === "tavily") return arr(j.results);
  if (p === "serper") return arr(j.organic);
  if (p === "brave") return arr((j.web as Record<string, unknown> | undefined)?.results);
  if (p === "searxng") return arr(j.results);
  const d = j.data;
  return Array.isArray(d) ? d : arr((d as Record<string, unknown> | undefined)?.organic_results);
}
