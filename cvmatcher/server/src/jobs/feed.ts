/**
 * The job feed: fetch new postings from the enabled job sites, then score the most promising ones
 * against every CV with the AI. Matches from your minimum score and confidence (default 75 and 50) are shown.
 * Spending is capped: a daily limit of AI calls, and a posting is never scored twice for the same CV.
 */
import { forgetShared, sharedHint, sharedKey } from "../mykeys/client.js";
import { refuseWhenManaged } from "../settings.js";
import crypto from "node:crypto";
import { deleteSetting, getSetting, setSetting, tx, type DB } from "../db.js";
import { decrypt, encrypt } from "../security/crypto.js";
import { HttpError } from "../security/http.js";
import { logError, logSecurityEvent } from "../security/log.js";
import type { AiFactory } from "../settings.js";
import { withSignal } from "../ai/client.js";
import { matchPosting } from "./match.js";
import { readNotify, sendNote } from "../notify.js";
import { matchNote, notifyFetch } from "./notes.js";
import { aiTiming, recordAiRun } from "../ai/timing.js";
import { COUNTRY_NAMES, fetchArbeitnow, fetchFantastic, fetchRemotive, inCountries, type CountryCode, type JobFetch, type Posting } from "./sources.js";

export const MIN_SCORE = 75;
export const MIN_CONFIDENCE = 50;
export const SOURCES = ["fantastic", "arbeitnow", "remotive"] as const;
export type SourceName = (typeof SOURCES)[number];

export interface JobSettings {
  sources: Record<SourceName, boolean>;
  keywords: string;
  location: string;
  /** countries that interest you, searched on fantastic.jobs and used to filter the other sources */
  countries: string[];
  dailyBudget: number;
  perCv: number;
  auto: boolean;
  /** fantastic.jobs: most jobs per search (each returned job costs a credit), and whether to add job boards (LinkedIn…) */
  fantasticMaxJobs: number;
  fantasticBoards: boolean;
  fantasticKeySet: boolean;
  /** shown in Matches from this score and AI confidence */
  minScore: number;
  minConfidence: number;
  /** the time zone of the night window (00:00-06:00), e.g. Europe/Lisbon; "" until set (then TZ or UTC) */
  timeZone: string;
}
export interface RunSummary {
  at: number; finishedAt: number | null; terms: string[]; fetched: number; newPostings: number; scored: number; shown: number;
  budgetLeft: number; errors: string[];
}

const json = <T>(v: string | undefined, fallback: T): T => { if (!v) return fallback; try { return JSON.parse(v) as T; } catch { return fallback; } };

export function readJobSettings(db: DB): JobSettings {
  const sources = json<Partial<Record<SourceName, boolean>>>(getSetting(db, "job_sources")?.value, {});
  return {
    sources: { fantastic: !!sources.fantastic, arbeitnow: sources.arbeitnow ?? true, remotive: sources.remotive ?? true },
    keywords: getSetting(db, "job_keywords")?.value ?? "",
    location: getSetting(db, "job_location")?.value ?? "",
    countries: json<string[]>(getSetting(db, "job_countries")?.value, [getSetting(db, "job_country")?.value ?? "nl"]),
    dailyBudget: Number(getSetting(db, "job_daily_budget")?.value ?? 30),
    perCv: Number(getSetting(db, "job_per_cv")?.value ?? 5),
    auto: getSetting(db, "job_auto")?.value === "1",
    fantasticMaxJobs: Number(getSetting(db, "fantastic_max_jobs")?.value ?? 100),
    fantasticBoards: getSetting(db, "fantastic_boards")?.value === "1",
    fantasticKeySet: sharedHint(db, "fantastic") !== null || !!getSetting(db, "fantastic_key"),
    minScore: Number(getSetting(db, "job_min_score")?.value ?? MIN_SCORE),
    minConfidence: Number(getSetting(db, "job_min_confidence")?.value ?? MIN_CONFIDENCE),
    timeZone: getSetting(db, "job_time_zone")?.value ?? "",
  };
}
export function saveJobSettings(db: DB, s: Omit<JobSettings, "fantasticKeySet" | "timeZone"> & { timeZone?: string }): void {
  tx(db, () => {
    if (s.timeZone) setSetting(db, "job_time_zone", s.timeZone);
    setSetting(db, "job_sources", JSON.stringify(s.sources));
    setSetting(db, "job_keywords", s.keywords);
    setSetting(db, "job_location", s.location);
    setSetting(db, "job_countries", JSON.stringify(s.countries));
    setSetting(db, "job_daily_budget", String(s.dailyBudget));
    setSetting(db, "job_per_cv", String(s.perCv));
    setSetting(db, "job_auto", s.auto ? "1" : "0");
    setSetting(db, "fantastic_max_jobs", String(s.fantasticMaxJobs));
    setSetting(db, "fantastic_boards", s.fantasticBoards ? "1" : "0");
    setSetting(db, "job_min_score", String(s.minScore));
    setSetting(db, "job_min_confidence", String(s.minConfidence));
    // Adzuna and Jooble were removed in 1.6: forget their settings and saved keys
    for (const old of ["adzuna_app_id", "adzuna_app_key", "jooble_key", "job_country"]) deleteSetting(db, old);
  });
}
/** Job-site keys are stored encrypted, like the AI key [A04-2]. */
export function saveSourceKey(db: DB, settingsKey: Buffer, name: "fantastic_key", value: string | null): void {
  refuseWhenManaged(db);
  forgetShared(db, "fantastic");
  if (value === null) deleteSetting(db, name);
  else setSetting(db, name, encrypt(settingsKey, value, `setting:${name}`), true);
}
/** The key to use: the one from MyKeys, otherwise this app's own. */
const sourceKey = (db: DB, settingsKey: Buffer, name: "fantastic_key"): string => sharedKey(db, settingsKey, "fantastic") || ownSourceKey(db, settingsKey, name);
export function ownSourceKey(db: DB, settingsKey: Buffer, name: "fantastic_key"): string {
  const s = getSetting(db, name);
  if (!s) return "";
  try { return decrypt(settingsKey, s.value, `setting:${name}`); } catch { return ""; }
}

export const lastRun = (db: DB) => json<RunSummary | null>(getSetting(db, "job_last_run")?.value, null);

// ---- the night window: the feed's AI work runs only from 00:00 to 06:00 local time, so the shared AI
// (one request at a time on Ollama) is free for the other apps during the day
export const NIGHT_START = 0;
export const NIGHT_END = 6;
export const validTimeZone = (tz: string): boolean => {
  if (!tz || tz.length > 64) return false;
  try { new Intl.DateTimeFormat("en-GB", { timeZone: tz }); return true; } catch { return false; }
};
/** The time zone in use: the one saved (from the admin's browser or Settings), else TZ, else UTC. */
export function timeZoneOf(db: DB): string {
  const saved = getSetting(db, "job_time_zone")?.value ?? "";
  if (validTimeZone(saved)) return saved;
  const env = process.env.TZ ?? "";
  return validTimeZone(env) ? env : "UTC";
}
/** The local date (YYYY-MM-DD) and hour at a moment, in a time zone. */
export function localTime(now: number, tz: string): { date: string; hour: number } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(now)).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}
export const inNight = (now: number, tz: string): boolean => { const h = localTime(now, tz).hour; return h >= NIGHT_START && h < NIGHT_END; };

const today = (now: number, tz: string) => localTime(now, tz).date;
export function aiUsedToday(db: DB, now = Date.now()): number {
  const u = json<{ day: string; count: number }>(getSetting(db, "job_ai_used")?.value, { day: "", count: 0 });
  return u.day === today(now, timeZoneOf(db)) ? u.count : 0;
}

// ---- cheap pre-filter: words the CV and the posting share, so the AI only sees likely fits
const STOP = new Set(("the and for with you your our are will have from this that who all can any job work team role new years year experience strong good " +
  "een het van voor met zijn wij jij als ook bij naar wordt deze die dat aan door hebben").split(" "));
const words = (t: string) => new Set((t.toLowerCase().match(/[a-z0-9+#.]{3,}/g) ?? []).filter((w) => !STOP.has(w)));
export function overlap(cvWords: Set<string>, text: string): number {
  const w = words(text);
  let shared = 0;
  for (const x of w) if (cvWords.has(x)) shared++;
  return shared < 3 ? 0 : shared / Math.sqrt(w.size + 1);
}

let running = false;
export const isRunning = () => running;
/** What the run is doing now, for the page (polled while it runs). */
export interface FeedProgress {
  phase: "fetching" | "scoring"; done: number; total: number; current: string; startedAt: number; stopping: boolean;
  /** for the countdown: seconds since scoring began, and how long scoring all of them should take */
  elapsed?: number; expected?: number | null;
}
let scoringAt = 0, itemAt = 0, perItem: number | null = null;
/** The progress, with the countdown worked out now: what's behind plus the usual time for each one left. */
export const feedProgressNow = (): FeedProgress | null => {
  if (!progress || progress.phase !== "scoring" || !scoringAt) return progress;
  const t = Date.now();
  return { ...progress, elapsed: Math.round((t - scoringAt) / 1000), expected: perItem === null ? null : Math.round((itemAt - scoringAt) / 1000 + (progress.total - progress.done) * perItem) };
};
let progress: FeedProgress | null = null;
export const feedProgress = () => progress;
let stopper: AbortController | null = null;
/** "Stop": the posting being scored now is abandoned and no further ones are started. Results so far stay. */
export function stopFeed(): boolean {
  if (!running || !stopper) return false;
  if (progress) progress.stopping = true;
  stopper.abort();
  return true;
}
/** While your own assessments or CV help wait for the AI, the feed pauses between postings. */
let yieldTo: () => boolean = () => false;
export const setFeedYield = (fn: () => boolean) => { yieldTo = fn; };
const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** Search words a posting fits: all words of the search term are in its title or description. */
export function termsFor(terms: string[], title: string, description: string): string[] {
  const have = words(`${title} ${description}`);
  const lowerTitle = title.toLowerCase();
  return terms.filter((t) => {
    const need = [...words(t)];
    return need.length ? need.every((w) => have.has(w)) : lowerTitle.includes(t.trim().toLowerCase());
  });
}
/**
 * The search words set in the job feed settings, or else the titles of the latest jobs: everyone's for the
 * run itself (owner undefined), one person's own when showing them the feed.
 */
export function searchTerms(db: DB, owner?: string): string[] {
  const own = readJobSettings(db).keywords.split(",").map((k) => k.trim()).filter(Boolean);
  const titles = owner === undefined
    ? db.prepare("SELECT title FROM jobs ORDER BY updated_at DESC LIMIT 5").all()
    : db.prepare("SELECT title FROM jobs WHERE owner_id = ? ORDER BY updated_at DESC LIMIT 5").all(owner);
  const terms = own.length ? own : (titles as { title: string }[]).map((r) => r.title);
  return [...new Set(terms.map((t) => t.slice(0, 80)))].slice(0, 5);
}

export interface FeedDeps { settingsKey: Buffer; aiFactory: AiFactory; fetcher: JobFetch; now?: () => number }

/**
 * One run: fetch new postings (unless fetch is false), store them, then score the most promising ones per CV
 * one at a time. Each score is saved the moment it's done, so the page shows matches while the run goes on.
 * maxScore limits how many postings this run scores; stopFeed() ends it early, and so does `until`
 * returning true (the night run at 06:00): what's left waits for the next night.
 */
export async function runFeed(db: DB, deps: FeedDeps, opts: { fetch?: boolean; maxScore?: number; until?: () => boolean } = {}): Promise<RunSummary> {
  if (running) throw new HttpError(409, "busy", "The job feed is already running.");
  running = true;
  const fetchNew = opts.fetch !== false;
  const now = deps.now ?? Date.now;
  stopper = new AbortController();
  const stop = stopper.signal;
  progress = { phase: fetchNew ? "fetching" : "scoring", done: 0, total: 0, current: "", startedAt: now(), stopping: false };
  const s = readJobSettings(db);
  const previous = lastRun(db);
  const summary: RunSummary = fetchNew || !previous
    ? { at: now(), finishedAt: null, terms: [], fetched: 0, newPostings: 0, scored: 0, shown: 0, budgetLeft: 0, errors: [] }
    : { ...previous, errors: [] }; // a scoring-only run adds to the day's run
  try {
    summary.terms = searchTerms(db);
    if (!summary.terms.length) throw new HttpError(400, "no_terms", "Add search words in the job feed settings, or add a job first.");

    // 1. fetch (unless this run only scores)
    const found: Posting[] = [];
    if (fetchNew) {
    const attempt = async (label: string, fn: () => Promise<Posting[]>) => { try { found.push(...(await fn())); } catch (e) { summary.errors.push(e instanceof HttpError ? e.message : `${label} failed.`); } };
    if (s.sources.fantastic) {
      const key = sourceKey(db, deps.settingsKey, "fantastic_key");
      if (!key) summary.errors.push("fantastic.jobs is on, but its API key is missing.");
      else {
        // Only jobs indexed since the last search (with 2 hours' overlap for the API's indexing delay),
        // so the same jobs aren't paid for twice. First search, or after a week: the last 7 days.
        const last = Number(getSetting(db, "fantastic_last_at")?.value ?? 0);
        const since = last && now() - last < 7 * 86400e3 ? last - 2 * 3600e3 : now() - 7 * 86400e3;
        const timeFrame = now() - since <= 24 * 3600e3 ? "24h" : "7d";
        const createdAfter = new Date(since).toISOString().slice(0, 19);
        const places = s.location ? [s.location] : s.countries.map((c) => COUNTRY_NAMES[c as CountryCode]).filter(Boolean);
        const feeds: ("active-ats" | "active-jb")[] = s.fantasticBoards ? ["active-ats", "active-jb"] : ["active-ats"];
        let ok = false;
        for (const feed of feeds) await attempt("fantastic.jobs", async () => {
          const jobs = await fetchFantastic(deps.fetcher, { key, feed, titles: summary.terms, places, timeFrame, createdAfter, limit: s.fantasticMaxJobs });
          ok = true;
          return jobs;
        });
        if (ok) setSetting(db, "fantastic_last_at", String(now()));
      }
    }
    // Arbeitnow (a German job board) and Remotive (remote jobs) don't search by country: keep only
    // postings whose location fits one of your countries (remote and worldwide ones always fit)
    const fits = (p: Posting) => { const l = p.location.toLowerCase(); return l.endsWith("(remote)") || l.trim() === "remote" || inCountries(p.location, s.countries); };
    if (s.sources.arbeitnow) await attempt("Arbeitnow", async () => (await fetchArbeitnow(deps.fetcher, { keywords: summary.terms })).filter(fits));
    if (s.sources.remotive) for (const t of summary.terms) await attempt("Remotive", async () => (await fetchRemotive(deps.fetcher, { search: t })).filter(fits));
    summary.fetched = found.length;
    }

    // 2. store (new ones inserted, known ones refreshed), and forget postings older than 30 days
    const id = (p: Posting) => crypto.createHash("sha256").update(`${p.source}:${p.externalId}`).digest("hex").slice(0, 32);
    const ins = db.prepare("INSERT OR IGNORE INTO job_postings (id, source, external_id, title, company, location, url, description, posted_at, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
    const touch = db.prepare("UPDATE job_postings SET fetched_at = ? WHERE id = ?");
    tx(db, () => {
      for (const p of found) {
        const r = ins.run(id(p), p.source, p.externalId, p.title, p.company, p.location, p.url, p.description, p.postedAt, now());
        if (Number(r.changes) > 0) summary.newPostings++; else touch.run(now(), id(p));
      }
      db.prepare("DELETE FROM job_postings WHERE fetched_at < ?").run(now() - 30 * 86400e3);
    });

    if (fetchNew) setSetting(db, "job_last_fetch_at", String(now()));
    // 3. score the best fits per CV, within the daily AI budget (and this batch's limit)
    let used = aiUsedToday(db, now());
    const budget = () => Math.max(0, s.dailyBudget - used);
    const cvs = db.prepare("SELECT id, owner_id, label, cv_text, text_truncated FROM candidates ORDER BY created_at DESC").all() as { id: string; owner_id: string | null; label: string; cv_text: string; text_truncated: number }[];
    const newMatches = new Map<string, { title: string; company: string; score: number; cv: string }[]>();
    const open = db.prepare(`SELECT p.* FROM job_postings p WHERE p.suspicious = 0 AND p.fetched_at >= ?
      AND NOT EXISTS (SELECT 1 FROM posting_matches m WHERE m.posting_id = p.id AND m.candidate_id = ?)`);
    const save = db.prepare("INSERT OR REPLACE INTO posting_matches (candidate_id, posting_id, score, confidence, result_json, model, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
    const flag = db.prepare("UPDATE job_postings SET suspicious = 1 WHERE id = ?");
    let ai: ReturnType<AiFactory> | null = null;
    type Row = { id: string; source: Posting["source"]; external_id: string; title: string; company: string; location: string; url: string; description: string; posted_at: number | null };
    // the work list first (so the page can say "3 of 12"), then one posting at a time
    const plan: { cv: (typeof cvs)[number]; r: Row }[] = [];
    for (const cv of cvs) {
      const cvWords = words(cv.cv_text);
      const rows = open.all(now() - 14 * 86400e3, cv.id) as Row[];
      for (const x of rows.map((r) => ({ r, o: overlap(cvWords, `${r.title} ${r.description}`) })).filter((x) => x.o > 0).sort((a, b) => b.o - a.o).slice(0, s.perCv)) plan.push({ cv, r: x.r });
    }
    const todo = plan.slice(0, Math.min(budget(), opts.maxScore ?? Infinity));
    progress.phase = "scoring"; progress.total = todo.length;
    const timing = aiTiming(db, "match");
    scoringAt = itemAt = now(); perItem = timing.expected;
    const over = () => opts.until?.() === true;
    let endedByMorning = false;
    outer: for (const { cv, r } of todo) {
      {
        if (!budget() || stop.aborted) break outer;
        if (over()) { endedByMorning = true; break outer; }
        if (progress) progress.current = `${r.title}${r.company ? ` · ${r.company}` : ""}`;
        for (let waited = 0; yieldTo() && !over() && waited < 6 * 3600e3; waited += 5000) await pause(5000);
        if (stop.aborted) break outer;
        if (over()) { endedByMorning = true; break outer; }
        ai ??= withSignal(deps.aiFactory(db), stop);
        const posting: Posting = { source: r.source, externalId: r.external_id, title: r.title, company: r.company, location: r.location, url: r.url, description: r.description, postedAt: r.posted_at };
        try {
          itemAt = now();
          const m = await matchPosting(ai, cv.cv_text, cv.text_truncated === 1, posting);
          recordAiRun(db, timing.key, now() - itemAt);
          perItem = aiTiming(db, "match").expected;
          used++;
          if (m.postingSuspicious) { flag.run(r.id); continue; }
          save.run(cv.id, r.id, m.result.score, m.result.confidence, JSON.stringify(m.result), ai.model, now());
          summary.scored++;
          if (m.result.score >= s.minScore && m.result.confidence >= s.minConfidence) {
            summary.shown++;
            if (cv.owner_id) { const l = newMatches.get(cv.owner_id) ?? []; l.push({ title: r.title, company: r.company, score: m.result.score, cv: cv.label }); newMatches.set(cv.owner_id, l); }
          }
        } catch (e) {
          if (stop.aborted) break outer; // stopped: this posting isn't counted and is tried again next time
          used++;
          summary.errors.push(e instanceof HttpError ? e.message : "The AI could not score a posting.");
          if (e instanceof HttpError && ["ai_key_rejected", "ai_not_configured", "ai_unreachable"].includes(e.code)) break outer;
        } finally {
          setSetting(db, "job_ai_used", JSON.stringify({ day: today(now(), timeZoneOf(db)), count: used }));
          if (progress) progress.done++;
        }
      }
    }
    summary.budgetLeft = budget();
    if (endedByMorning) summary.errors.push("Scoring stops at 06:00. The postings still waiting are scored next night.");
    // a phone note per person with new matches (when they set up notifications in Settings)
    for (const [owner, list] of newMatches) await sendNote(db, deps.settingsKey, owner, matchNote(list, readNotify(db, owner).lang), notifyFetch()).catch(() => 0);
    if (!cvs.length) summary.errors.push("There are no CVs yet. Upload your CV on the CVs page to get matches.");
  } catch (e) {
    summary.errors.push(e instanceof HttpError ? e.message : "The job feed failed.");
    if (!(e instanceof HttpError)) logError("job_feed_failed", e);
  } finally {
    summary.finishedAt = now();
    if (stop.aborted) summary.errors.unshift("Stopped. The matches found so far are kept; the rest is scored next time.");
    summary.errors = [...new Set(summary.errors)].slice(0, 10);
    setSetting(db, "job_last_run", JSON.stringify(summary));
    running = false; progress = null; stopper = null; scoringAt = 0;
  }
  logSecurityEvent(db, "job_feed_run", { ip: "system", requestId: "job-feed" }, { fetched: summary.fetched, scored: summary.scored, shown: summary.shown });
  return summary;
}

/** One person's matches worth showing, per CV (a posting can appear under several CVs), with the search words each fits. */
export function feedGroups(db: DB, owner: string) {
  const s = readJobSettings(db);
  const terms = searchTerms(db, owner);
  const rows = db.prepare(`SELECT m.candidate_id, m.score, m.confidence, m.result_json, m.created_at, p.id AS posting_id, p.source, p.title, p.company, p.location, p.url, p.posted_at, p.description,
      c.label, c.original_name AS file_name, (SELECT j.id FROM jobs j WHERE j.posting_id = p.id AND j.owner_id = c.owner_id) AS selected_job_id
    FROM posting_matches m JOIN job_postings p ON p.id = m.posting_id JOIN candidates c ON c.id = m.candidate_id
    WHERE c.owner_id = ? AND m.score >= ? AND m.confidence >= ? AND p.suspicious = 0 ORDER BY c.created_at DESC, m.score DESC, m.confidence DESC`).all(owner, s.minScore, s.minConfidence) as Record<string, unknown>[];
  const groups = new Map<string, { candidate: { id: string; label: string; fileName: string }; matches: unknown[] }>();
  for (const r of rows) {
    const key = String(r.candidate_id);
    if (!groups.has(key)) groups.set(key, { candidate: { id: key, label: String(r.label), fileName: String(r.file_name ?? "") }, matches: [] });
    const result = json<{ summary?: string; concerns?: string[]; criteria?: { text: string; ratingLabel: string; rating: number; mustHave: boolean; evidence: { quote: string; verified: boolean }[] }[] }>(String(r.result_json), {});
    // a posting you moved to your selected jobs leaves the feed
    if (r.selected_job_id) continue;
    groups.get(key)!.matches.push({
      postingId: r.posting_id, source: r.source, title: r.title, company: r.company, location: r.location, url: r.url, postedAt: r.posted_at,
      score: r.score, confidence: r.confidence, scoredAt: r.created_at, summary: result.summary ?? "", concerns: result.concerns ?? [],
      terms: termsFor(terms, String(r.title), String(r.description ?? "")),
      selectedJobId: r.selected_job_id ?? null,
      requirements: (result.criteria ?? []).map((c) => ({ text: c.text, rating: c.rating, ratingLabel: c.ratingLabel, mustHave: c.mustHave, quotes: c.evidence.filter((e) => e.verified).map((e) => e.quote) })),
    });
  }
  return [...groups.values()];
}

/** Every posting fetched in the last 14 days (newest first), with how each of this person's CVs scored on it. */
export function recentPostings(db: DB, owner: string, now = Date.now()) {
  const s = readJobSettings(db);
  const terms = searchTerms(db, owner);
  const posts = db.prepare(`SELECT id, source, title, company, location, url, posted_at, fetched_at, description, (SELECT j.id FROM jobs j WHERE j.posting_id = job_postings.id AND j.owner_id = ?) AS selected_job_id FROM job_postings
    WHERE suspicious = 0 AND fetched_at >= ? ORDER BY COALESCE(posted_at, fetched_at) DESC LIMIT 200`).all(owner, now - 14 * 86400e3) as Record<string, unknown>[];
  const scores = db.prepare(`SELECT m.posting_id, m.score, m.confidence, c.id AS candidate_id, c.label FROM posting_matches m JOIN candidates c ON c.id = m.candidate_id WHERE c.owner_id = ?`).all(owner) as Record<string, unknown>[];
  const byPosting = new Map<string, { candidateId: string; label: string; score: number; confidence: number; shown: boolean }[]>();
  for (const r of scores) {
    const list = byPosting.get(String(r.posting_id)) ?? [];
    const score = Number(r.score), confidence = Number(r.confidence);
    list.push({ candidateId: String(r.candidate_id), label: String(r.label), score, confidence, shown: score >= s.minScore && confidence >= s.minConfidence });
    byPosting.set(String(r.posting_id), list);
  }
  return posts.filter((p) => !p.selected_job_id).map((p) => ({
    postingId: p.id, source: p.source, title: p.title, company: p.company, location: p.location, url: p.url, postedAt: p.posted_at, fetchedAt: p.fetched_at,
    terms: termsFor(terms, String(p.title), String(p.description ?? "")),
    selectedJobId: p.selected_job_id ?? null,
    scores: (byPosting.get(String(p.id)) ?? []).sort((a, b) => b.score - a.score),
  }));
}

/**
 * "Look for new jobs automatically": once a night, between 00:00 and 06:00 local time, new postings are
 * fetched and scored within the daily AI budget. At 06:00 scoring stops and the rest waits for the next
 * night, so the AI (one request at a time on Ollama) is free for the other apps during the day.
 * Checked every 5 minutes, so a restart in the night still gets that night's run.
 */
export function nightTick(db: DB | undefined, deps: FeedDeps): Promise<RunSummary> | null {
  const now = deps.now ?? Date.now;
  if (!db || running || !readJobSettings(db).auto) return null;
  const tz = timeZoneOf(db);
  if (!inNight(now(), tz)) return null;
  const night = localTime(now(), tz).date;
  if (getSetting(db, "job_night_run")?.value === night) return null; // tonight's run already happened
  setSetting(db, "job_night_run", night);
  const run = runFeed(db, deps, { until: () => !inNight(now(), tz) });
  run.catch((e) => logError("job_feed_failed", e));
  return run;
}
export function scheduleJobFeed(getDb: () => DB | undefined, deps: FeedDeps): NodeJS.Timeout {
  const tick = () => { nightTick(getDb(), deps); };
  const t = setInterval(tick, 5 * 60e3);
  t.unref();
  return t;
}
