/**
 * Job feed routes. All need a session (deny by default in app.ts). The feed is one for the whole app: its
 * settings and keys (which spend credits and AI calls) are for admins, key changes need a recent password
 * [A06-4]. Anyone can start or stop a run; everyone sees only the matches of their own CVs.
 */
import { Router } from "express";
import { z } from "zod";
import type { DB } from "../db.js";
import { isAdmin, requireAdmin, requireRecentAuth } from "../security/auth.js";
import { ctx } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { rateLimit } from "../security/ratelimit.js";
import { readSettings, type AiFactory } from "../settings.js";
import { parseBody } from "../validation.js";
import { aiUsedToday, feedGroups, feedProgressNow, recentPostings, isRunning, stopFeed, lastRun, readJobSettings, searchTerms, runFeed, saveJobSettings, saveSourceKey, SOURCES, timeZoneOf, validTimeZone } from "../jobs/feed.js";
import { JOB_COUNTRIES, type JobFetch } from "../jobs/sources.js";
import { logError } from "../security/log.js";

const timeZone = z.string().trim().max(64).refine(validTimeZone, "Pick a time zone from the list, e.g. Europe/Lisbon.");
const plain = (max: number) => z.string().trim().max(max).regex(/^[^<>\u0000-\u001f]*$/, "Use plain text.");

export function jobFeedRouter(getDb: () => DB, settingsKey: Buffer, aiFactory: AiFactory, fetcher: JobFetch): Router {
  const r = Router();
  const runLimit = rateLimit("job-feed-run", 10, 60 * 60_000);

  r.get("/jobfeed", (_req, res) => {
    const db = getDb();
    const owner = String(res.locals.userId);
    const admin = isAdmin(res);
    // the last run's search words can be other people's job titles: others see their own
    const run = lastRun(db);
    const last = run && !admin ? { ...run, terms: searchTerms(db, owner) } : run;
    const ai = readSettings(db);
    const provider = ai.provider === "ollama" ? (ai.ollamaModel ? { provider: "ollama", model: ai.ollamaModel } : null) : ai.aiKeySet ? { provider: "anthropic", model: ai.model } : null;
    const progress = feedProgressNow();
    res.json({ ai: provider, settings: readJobSettings(db), canChange: admin, lastRun: last, running: isRunning(), progress: progress && !admin ? { ...progress, current: "" } : progress,
      aiUsedToday: aiUsedToday(db), timeZone: timeZoneOf(db), terms: searchTerms(db, owner), groups: feedGroups(db, owner), postings: recentPostings(db, owner) });
  });

  r.put("/jobfeed/settings", requireAdmin(getDb), (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({
      sources: z.object(Object.fromEntries(SOURCES.map((s) => [s, z.boolean()])) as Record<(typeof SOURCES)[number], z.ZodBoolean>).strict(),
      keywords: plain(300),
      location: plain(100),
      countries: z.array(z.enum(JOB_COUNTRIES)).min(1, "Pick at least one country.").max(6, "Pick up to 6 countries.").transform((c) => [...new Set(c)]),
      dailyBudget: z.number().int().min(0).max(200),
      perCv: z.number().int().min(1).max(20),
      auto: z.boolean(),
      fantasticMaxJobs: z.number().int().min(10).max(1000),
      fantasticBoards: z.boolean(),
      minScore: z.number().int().min(50).max(100).default(75),
      minConfidence: z.number().int().min(0).max(100).default(50),
      timeZone: z.union([z.literal(""), timeZone]).optional(), // "" = not chosen yet: keep what is saved
    }).strict(), req.body);
    saveJobSettings(db, b);
    logSecurityEvent(db, "job_feed_settings", ctx(req, res), { sources: b.sources, auto: b.auto });
    res.json({ settings: readJobSettings(db) });
  });

  /** The browser's time zone, sent once when an admin opens the app: the night window then follows local time. */
  r.put("/jobfeed/timezone", requireAdmin(getDb), (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({ timeZone }).strict(), req.body);
    if (!readJobSettings(db).timeZone) {
      saveJobSettings(db, { ...readJobSettings(db), timeZone: b.timeZone });
      logSecurityEvent(db, "job_feed_settings", ctx(req, res), { timeZone: b.timeZone });
    }
    res.json({ timeZone: timeZoneOf(db) });
  });

  r.put("/jobfeed/keys", requireAdmin(getDb), requireRecentAuth, (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({
      fantasticKey: z.string().trim().regex(/^[A-Za-z0-9_-]{16,200}$/, "The fantastic.jobs key is letters, digits and underscores (it starts with zpka_).").nullable().optional(),
    }).strict(), req.body);
    if (b.fantasticKey !== undefined) saveSourceKey(db, settingsKey, "fantastic_key", b.fantasticKey);
    logSecurityEvent(db, "settings_change", ctx(req, res), { what: "job site keys" });
    res.json({ settings: readJobSettings(db) });
  });

  r.post("/jobfeed/run", runLimit, (req, res) => {
    const db = getDb();
    if (isRunning()) return void res.status(409).json({ error: "busy", message: "The job feed is already running." });
    runFeed(db, { settingsKey, aiFactory, fetcher }).catch((e) => logError("job_feed_failed", e));
    res.status(202).json({ started: true });
  });

  /** Stop the run: what's scored so far stays; the rest waits for the next run. */
  r.post("/jobfeed/stop", (req, res) => {
    const stopped = stopFeed();
    if (stopped) logSecurityEvent(getDb(), "job_feed_stopped", ctx(req, res));
    res.json({ stopped });
  });

  return r;
}
