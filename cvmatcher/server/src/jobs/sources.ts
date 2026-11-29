/**
 * Job sources for the job feed. Each one is called only at its fixed host over https; nothing in a
 * request URL comes from upstream data [A01-4]. Every answer is untrusted [C-06]: fields are
 * type-checked, HTML is reduced to text, links must be https, sizes are capped.
 */
import { HttpError } from "../security/http.js";

export interface Posting {
  source: "adzuna" | "jooble" | "arbeitnow" | "remotive";
  externalId: string;
  title: string;
  company: string;
  location: string;
  url: string;
  description: string;
  postedAt: number | null;
}

/** fetch-like function; tests pass a fake. */
export type JobFetch = (url: string, init: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ status: number; text: string }>;

export const SOURCE_HOSTS = { adzuna: "api.adzuna.com", jooble: "jooble.org", arbeitnow: "www.arbeitnow.com", remotive: "remotive.com" } as const;
export const ADZUNA_COUNTRIES = ["at", "au", "be", "br", "ca", "ch", "de", "es", "fr", "gb", "in", "it", "mx", "nl", "nz", "pl", "sg", "us", "za"] as const;
/** English names, for Jooble's location and to recognise postings' locations. */
export const COUNTRY_NAMES: Record<(typeof ADZUNA_COUNTRIES)[number], string> = {
  at: "Austria", au: "Australia", be: "Belgium", br: "Brazil", ca: "Canada", ch: "Switzerland", de: "Germany", es: "Spain", fr: "France", gb: "United Kingdom",
  in: "India", it: "Italy", mx: "Mexico", nl: "Netherlands", nz: "New Zealand", pl: "Poland", sg: "Singapore", us: "United States", za: "South Africa",
};
// Words that show a posting's location fits a country: the country, big cities, and regions.
const EUROPE = ["europe", "emea", "eu"];
const REGION: Record<string, string[]> = {
  at: [...EUROPE, "austria", "vienna", "wien"], be: [...EUROPE, "belgium", "brussels", "antwerp", "ghent"], ch: [...EUROPE, "switzerland", "zurich", "geneva", "basel"],
  de: [...EUROPE, "germany", "deutschland", "berlin", "munich", "hamburg", "frankfurt", "cologne"], es: [...EUROPE, "spain", "madrid", "barcelona", "valencia"],
  fr: [...EUROPE, "france", "paris", "lyon"], gb: [...EUROPE, "uk", "united kingdom", "britain", "england", "scotland", "london", "manchester"],
  it: [...EUROPE, "italy", "milan", "rome"], nl: [...EUROPE, "netherlands", "holland", "amsterdam", "rotterdam", "utrecht", "eindhoven", "the hague"],
  pl: [...EUROPE, "poland", "warsaw", "krakow"], us: ["us", "usa", "united states", "americas", "north america"], ca: ["canada", "toronto", "vancouver", "americas", "north america"],
  br: ["brazil", "latam", "latin america", "south america", "americas"], mx: ["mexico", "latam", "latin america", "americas"], in: ["india", "apac", "asia", "bangalore"],
  sg: ["singapore", "apac", "asia"], au: ["australia", "apac", "oceania", "sydney", "melbourne"], nz: ["new zealand", "apac", "oceania", "auckland"], za: ["south africa", "emea", "africa", "cape town"],
};
const ANYWHERE = ["worldwide", "anywhere", "global", "any location"];

/** The location as lower-case words joined by single spaces, without regular expressions (untrusted text). */
function words(text: string): string {
  let out = "", gap = false;
  for (const ch of text.slice(0, 300).toLowerCase()) {
    const letter = (ch >= "a" && ch <= "z") || ch > "\u007f";
    if (letter) { if (gap && out) out += " "; out += ch; gap = false; } else gap = true;
  }
  return ` ${out} `;
}

/** Does a posting's location fit one of the chosen countries? Worldwide and "anywhere" fit all. */
export function inCountries(location: string, countries: readonly string[]): boolean {
  const w = words(location);
  const has = (term: string) => w.includes(` ${term} `);
  if (ANYWHERE.some(has)) return true;
  return countries.some((c) => (REGION[c] ?? [COUNTRY_NAMES[c as keyof typeof COUNTRY_NAMES]?.toLowerCase() ?? ""]).filter(Boolean).some(has));
}

const MAX_BYTES = 3 * 1024 * 1024;

export const defaultJobFetch: JobFetch = async (url, init) => {
  const u = new URL(url);
  if (u.protocol !== "https:" || !(Object.values(SOURCE_HOSTS) as string[]).includes(u.hostname)) throw new HttpError(500, "bad_host", "Job source host not allowed.");
  let res: Response;
  try {
    res = await fetch(url, { method: init.method ?? "GET", headers: { accept: "application/json", "user-agent": "CVMatcher/1 (self-hosted)", ...init.headers }, body: init.body, redirect: "error", signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new HttpError(503, "source_unreachable", "A job site could not be reached.");
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_BYTES) throw new HttpError(502, "source_error", "A job site sent too much data.");
  return { status: res.status, text: buf.toString("utf8") };
};

const str = (v: unknown, max: number) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, max);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const https = (v: unknown) => {
  const s = str(v, 2000);
  try { const u = new URL(s); return u.protocol === "https:" ? u.toString() : ""; } catch { return ""; }
};
const time = (v: unknown) => { const t = typeof v === "number" ? (v < 1e12 ? v * 1000 : v) : Date.parse(str(v, 40)); return Number.isFinite(t) ? t : null; };
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
/** HTML to plain text (job descriptions): tags out, block tags to line breaks, entities decoded. Never rendered as HTML. */
export function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<\/(p|div|li|h[1-6]|tr)>|<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") { const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) && n > 31 && n < 0x110000 ? String.fromCodePoint(n) : " "; }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
const clean = (p: Omit<Posting, "description"> & { description: string }): Posting | null =>
  p.title && p.url && p.externalId ? { ...p, description: htmlToText(p.description).slice(0, 8000) } : null;

async function getJson(fetcher: JobFetch, label: string, url: string, init: Parameters<JobFetch>[1] = {}): Promise<unknown> {
  const r = await fetcher(url, init);
  if (r.status === 401 || r.status === 403) throw new HttpError(502, "source_key", `${label} rejected the key. Check it in Settings.`);
  if (r.status === 429) throw new HttpError(503, "source_busy", `${label} is rate-limiting requests. Try again later.`);
  if (r.status >= 400) throw new HttpError(502, "source_error", `${label} returned an error (${r.status}).`);
  try { return JSON.parse(r.text); } catch { throw new HttpError(502, "source_error", `${label} sent an unreadable answer.`); }
}

export async function fetchAdzuna(fetcher: JobFetch, o: { appId: string; appKey: string; country: string; what: string; where: string }): Promise<Posting[]> {
  if (!(ADZUNA_COUNTRIES as readonly string[]).includes(o.country)) return [];
  const u = new URL(`https://${SOURCE_HOSTS.adzuna}/v1/api/jobs/${o.country}/search/1`);
  for (const [k, v] of Object.entries({ app_id: o.appId, app_key: o.appKey, what: o.what, results_per_page: "50", max_days_old: "14", "content-type": "application/json" })) u.searchParams.set(k, v);
  if (o.where) u.searchParams.set("where", o.where);
  const data = obj(await getJson(fetcher, "Adzuna", u.toString()));
  return arr(data.results).map((x) => { const r = obj(x); return clean({
    source: "adzuna", externalId: str(r.id, 64), title: str(r.title, 200), company: str(obj(r.company).display_name, 200),
    location: str(obj(r.location).display_name, 200), url: https(r.redirect_url), description: str(r.description, 20000), postedAt: time(r.created),
  }); }).filter((p): p is Posting => p !== null);
}

export async function fetchJooble(fetcher: JobFetch, o: { key: string; keywords: string; location: string }): Promise<Posting[]> {
  // The key's format is checked when it is saved (routes/jobfeed.ts); here it only goes into the path, encoded.
  const data = obj(await getJson(fetcher, "Jooble", `https://${SOURCE_HOSTS.jooble}/api/${encodeURIComponent(o.key)}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ keywords: o.keywords, location: o.location, page: "1" }),
  }));
  return arr(data.jobs).map((x) => { const r = obj(x); return clean({
    source: "jooble", externalId: str(r.id, 64), title: str(r.title, 200), company: str(r.company, 200), location: str(r.location, 200),
    url: https(r.link), description: str(r.snippet, 20000), postedAt: time(r.updated),
  }); }).filter((p): p is Posting => p !== null);
}

export async function fetchArbeitnow(fetcher: JobFetch, o: { keywords: string[] }): Promise<Posting[]> {
  const data = obj(await getJson(fetcher, "Arbeitnow", `https://${SOURCE_HOSTS.arbeitnow}/api/job-board-api?page=1`));
  const words = o.keywords.map((k) => k.toLowerCase());
  return arr(data.data).map((x) => { const r = obj(x); return clean({
    source: "arbeitnow", externalId: str(r.slug, 200), title: str(r.title, 200), company: str(r.company_name, 200),
    location: str(r.location, 200) + (r.remote === true ? " (remote)" : ""), url: https(r.url), description: str(r.description, 20000), postedAt: time(r.created_at),
  }); }).filter((p): p is Posting => p !== null)
    // Arbeitnow has no search parameter: keep postings whose title mentions a search word.
    .filter((p) => !words.length || words.some((w) => w.split(/\s+/).every((part) => p.title.toLowerCase().includes(part))));
}

export async function fetchRemotive(fetcher: JobFetch, o: { search: string }): Promise<Posting[]> {
  const u = new URL(`https://${SOURCE_HOSTS.remotive}/api/remote-jobs`);
  u.searchParams.set("search", o.search);
  u.searchParams.set("limit", "50");
  const data = obj(await getJson(fetcher, "Remotive", u.toString()));
  return arr(data.jobs).map((x) => { const r = obj(x); return clean({
    source: "remotive", externalId: str(r.id, 64), title: str(r.title, 200), company: str(r.company_name, 200),
    location: str(r.candidate_required_location, 200) || "Remote", url: https(r.url), description: str(r.description, 20000), postedAt: time(r.publication_date),
  }); }).filter((p): p is Posting => p !== null);
}
