/** Job feed routes. All need a session (deny by default in app.ts); key changes need a recent password [A06-4]. */
import { Router } from "express";
import { z } from "zod";
import type { DB } from "../db.js";
import { requireRecentAuth } from "../security/auth.js";
import { ctx } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { rateLimit } from "../security/ratelimit.js";
import { readSettings, type AiFactory } from "../settings.js";
import { parseBody } from "../validation.js";
import { aiUsedToday, feedGroups, recentPostings, isRunning, lastRun, MIN_CONFIDENCE, MIN_SCORE, readJobSettings, runFeed, saveJobSettings, saveSourceKey, SOURCES } from "../jobs/feed.js";
import { ADZUNA_COUNTRIES, type JobFetch } from "../jobs/sources.js";
import { logError } from "../security/log.js";

const plain = (max: number) => z.string().trim().max(max).regex(/^[^<>\u0000-\u001f]*$/, "Use plain text.");

export function jobFeedRouter(getDb: () => DB, settingsKey: Buffer, aiFactory: AiFactory, fetcher: JobFetch): Router {
  const r = Router();
  const runLimit = rateLimit("job-feed-run", 10, 60 * 60_000);

  r.get("/jobfeed", (_req, res) => {
    const db = getDb();
    const ai = readSettings(db);
    const provider = ai.provider === "ollama" ? (ai.ollamaModel ? { provider: "ollama", model: ai.ollamaModel } : null) : ai.aiKeySet ? { provider: "anthropic", model: ai.model } : null;
    res.json({ ai: provider, settings: readJobSettings(db), lastRun: lastRun(db), running: isRunning(), aiUsedToday: aiUsedToday(db), minScore: MIN_SCORE, minConfidence: MIN_CONFIDENCE, groups: feedGroups(db), postings: recentPostings(db) });
  });

  r.put("/jobfeed/settings", (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({
      sources: z.object(Object.fromEntries(SOURCES.map((s) => [s, z.boolean()])) as Record<(typeof SOURCES)[number], z.ZodBoolean>).strict(),
      keywords: plain(300),
      location: plain(100),
      countries: z.array(z.enum(ADZUNA_COUNTRIES)).min(1, "Pick at least one country.").max(6, "Pick up to 6 countries.").transform((c) => [...new Set(c)]),
      dailyBudget: z.number().int().min(0).max(200),
      perCv: z.number().int().min(1).max(20),
      auto: z.boolean(),
      adzunaAppId: z.string().trim().max(40).regex(/^[A-Za-z0-9]*$/, "The Adzuna app ID is letters and digits."),
    }).strict(), req.body);
    saveJobSettings(db, b);
    logSecurityEvent(db, "job_feed_settings", ctx(req, res), { sources: b.sources, auto: b.auto });
    res.json({ settings: readJobSettings(db) });
  });

  r.put("/jobfeed/keys", requireRecentAuth, (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({
      adzunaAppKey: z.string().trim().regex(/^[A-Za-z0-9]{10,100}$/, "The Adzuna key is letters and digits.").nullable().optional(),
      joobleKey: z.string().trim().regex(/^[A-Za-z0-9-]{10,80}$/, "The Jooble key is letters, digits and dashes.").nullable().optional(),
    }).strict(), req.body);
    if (b.adzunaAppKey !== undefined) saveSourceKey(db, settingsKey, "adzuna_app_key", b.adzunaAppKey);
    if (b.joobleKey !== undefined) saveSourceKey(db, settingsKey, "jooble_key", b.joobleKey);
    logSecurityEvent(db, "settings_change", ctx(req, res), { what: "job site keys" });
    res.json({ settings: readJobSettings(db) });
  });

  r.post("/jobfeed/run", runLimit, (req, res) => {
    const db = getDb();
    if (isRunning()) return void res.status(409).json({ error: "busy", message: "The job feed is already running." });
    runFeed(db, { settingsKey, aiFactory, fetcher }).catch((e) => logError("job_feed_failed", e));
    res.status(202).json({ started: true });
  });

  return r;
}
