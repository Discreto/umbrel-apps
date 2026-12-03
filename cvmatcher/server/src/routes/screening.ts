import fs from "node:fs";
import { withSignal } from "../ai/client.js";
import { Router, type Response } from "express";
import { z } from "zod";
import { tx, type DB } from "../db.js";
import { adjustRatings, runAssessment, suggestCriteria, type AssessmentResult, type Criterion } from "../ai/assess.js";
import { extractCvText, extractText } from "../cv/extract.js";
import { requirementLines } from "../cv/requirements.js";
import { cvTips, interviewPrep, keywordCheck } from "../ai/improve.js";
import { cvLanguage } from "../cv/language.js";
import { readJobSettings } from "../jobs/feed.js";
import { newId } from "../security/crypto.js";
import { HttpError, badRequest, ctx, notFound } from "../security/http.js";
import { logError, logSecurityEvent } from "../security/log.js";
import { isRunning as isFeedRunning, setFeedYield } from "../jobs/feed.js";
import { rateLimit } from "../security/ratelimit.js";
import { requireRecentAuth } from "../security/auth.js";
import { cleanFileName, detectCvType, removeUpload, storeUpload, uploadPath, MAX_UPLOAD_BYTES } from "../security/uploads.js";
import type { AiFactory } from "../settings.js";
import { idParam, pagination, parseBody } from "../validation.js";
import { aiTiming, recordAiRun } from "../ai/timing.js";


/** Per person, so one account can't fill the disk or the AI queue. */
const MAX_JOBS = 500;
const MAX_CVS = 200;

const criterionInput = z.object({
  text: z.string().trim().min(3).max(300),
  weight: z.number().int().min(1).max(5),
  mustHave: z.boolean(),
});

const jobInput = z.object({
  title: z.string().trim().min(1).max(200),
  postingText: z.string().max(30_000).default(""),
});

/** A link to the posting: https only (shown as a link; anything else is dropped), or empty. */
const postingUrl = z.string().trim().max(1000).refine((u) => { if (!u) return true; try { const x = new URL(u); return x.protocol === "https:" && !x.username && !x.password; } catch { return false; } }, "Paste the posting's link, starting with https://.");
const jobUpdate = jobInput.extend({ criteria: z.array(criterionInput).max(30), url: postingUrl.optional() });
/** How a job ended. Archived jobs leave Home and wait in the Archive tab. */
export const OUTCOMES = ["offer", "rejected", "withdrew", "not_applied", "closed"] as const;
const jobStatus = z.object({
  applied: z.boolean().optional(),
  outcome: z.enum(OUTCOMES).nullable().optional(),
}).strict();

interface JobRow {
  id: string;
  title: string;
  posting_text: string;
  posting_id: string | null;
  source: string;
  company: string;
  location: string;
  url: string;
  owner_id: string;
  applied_at: number | null;
  archived_at: number | null;
  outcome: string;
  created_at: number;
  updated_at: number;
}
interface CandidateRow {
  id: string;
  label: string;
  original_name: string;
  stored_name: string;
  file_type: string;
  file_size: number;
  cv_text: string;
  text_truncated: number;
  owner_id: string;
  created_at: number;
}
interface AssessmentRow {
  id: string;
  candidate_id: string;
  job_id: string;
  created_at: number;
  model: string;
  criteria_snapshot: string;
  result_json: string;
  ai_score: number;
  ai_confidence: number;
  status: "ai_draft" | "signed_off";
  final_score: number | null;
  decision: string | null;
  review_notes: string | null;
  override_reason: string | null;
  reviewed_by: string | null;
  reviewed_at: number | null;
}

/** The signed-in person: every job, CV and assessment belongs to one person, and others' are "not found". */
const me = (res: Response) => String(res.locals.userId);

function getJob(db: DB, id: string, owner: string): JobRow {
  const job = db.prepare("SELECT * FROM jobs WHERE id = ? AND owner_id = ?").get(id, owner) as JobRow | undefined;
  if (!job) throw notFound();
  return job;
}

function getCriteria(db: DB, jobId: string): Criterion[] {
  return (
    db.prepare("SELECT id, text, weight, must_have FROM criteria WHERE job_id = ? ORDER BY position").all(jobId) as {
      id: string;
      text: string;
      weight: number;
      must_have: number;
    }[]
  ).map((c) => ({ id: c.id, text: c.text, weight: c.weight, mustHave: c.must_have === 1 }));
}

function getCandidate(db: DB, id: string, owner: string): CandidateRow {
  const c = db.prepare("SELECT * FROM candidates WHERE id = ? AND owner_id = ?").get(id, owner) as CandidateRow | undefined;
  if (!c) throw notFound();
  return c;
}

function assessmentSummary(a: AssessmentRow | undefined) {
  if (!a) return null;
  const result = JSON.parse(a.result_json) as AssessmentResult;
  return {
    id: a.id,
    createdAt: a.created_at,
    aiScore: a.ai_score,
    aiConfidence: a.ai_confidence,
    confidenceLabel: result.confidenceLabel,
    flagCount: result.flags.length,
    status: a.status,
    finalScore: a.final_score,
    decision: a.decision,
    reviewedBy: a.reviewed_by,
    reviewedAt: a.reviewed_at,
  };
}

/** An assessment of one of your jobs (a job and its CVs always have the same owner). */
function ownAssessment(db: DB, id: string, owner: string): AssessmentRow | undefined {
  return db.prepare("SELECT a.* FROM assessments a JOIN jobs j ON j.id = a.job_id WHERE a.id = ? AND j.owner_id = ?").get(id, owner) as AssessmentRow | undefined;
}

function latestAssessment(db: DB, candidateId: string, jobId: string): AssessmentRow | undefined {
  return db.prepare("SELECT * FROM assessments WHERE candidate_id = ? AND job_id = ? ORDER BY created_at DESC LIMIT 1").get(candidateId, jobId) as AssessmentRow | undefined;
}

/** Requirements met (3-4), partly (2), weak (1) and without evidence (0) in a stored result, and its summary. */
function resultCounts(json: string) {
  let r: { summary?: string; criteria?: { rating: number }[] } = {};
  try { r = JSON.parse(json) as typeof r; } catch { /* a broken row shows as empty */ }
  const c = r.criteria ?? [];
  return { summary: r.summary ?? "", met: c.filter((x) => x.rating >= 3).length, partly: c.filter((x) => x.rating === 2).length, weak: c.filter((x) => x.rating === 1).length, none: c.filter((x) => x.rating === 0).length, total: c.length };
}

function decodeHeader(v: string | undefined, max: number): string {
  if (!v) return "";
  try {
    return decodeURIComponent(v).slice(0, max);
  } catch {
    throw badRequest("A request header was not valid.");
  }
}

export function screeningRouter(getDb: () => DB, dataDir: string, aiFactory: AiFactory): Router {
  const r = Router();
  const uploadLimit = rateLimit("upload", 60, 10 * 60_000);
  const aiLimit = rateLimit("ai", 60, 60 * 60_000);

  // ---- Jobs

  r.get("/jobs", (req, res) => {
    const db = getDb();
    const { limit, offset } = pagination(req);
    // Home: open jobs, best match first (unchecked ones last); ?archived=1: the Archive tab, last archived first
    const archived = req.query.archived === "1";
    const rows = db
      .prepare(
        `SELECT j.id, j.title, j.updated_at, j.source, j.company, j.location, j.url, j.posting_id, j.applied_at, j.archived_at, j.outcome,
          (SELECT COUNT(*) FROM criteria c WHERE c.job_id = j.id) AS criteria_count,
          (SELECT COUNT(DISTINCT a.candidate_id) FROM assessments a WHERE a.job_id = j.id) AS candidate_count,
          (SELECT MAX(a.ai_score) FROM assessments a WHERE a.job_id = j.id
            AND a.created_at = (SELECT MAX(b.created_at) FROM assessments b WHERE b.candidate_id = a.candidate_id AND b.job_id = a.job_id)) AS best_score
         FROM jobs j WHERE j.owner_id = ? AND j.archived_at IS ${archived ? "NOT NULL" : "NULL"}
         ORDER BY ${archived ? "j.archived_at DESC" : "best_score IS NULL, best_score DESC, j.updated_at DESC"} LIMIT ? OFFSET ?`,
      )
      .all(me(res), limit, offset) as { id: string; title: string; updated_at: number; source: string; company: string; location: string; url: string; posting_id: string | null; applied_at: number | null; archived_at: number | null; outcome: string; criteria_count: number; candidate_count: number }[];
    const total = (db.prepare(`SELECT COUNT(*) AS n FROM jobs WHERE owner_id = ? AND archived_at IS ${archived ? "NOT NULL" : "NULL"}`).get(me(res)) as { n: number }).n;
    // the best CV for each job: highest score among each CV's latest assessment
    const best = db.prepare(`SELECT a.id, a.candidate_id, a.ai_score, a.ai_confidence, a.result_json, c.label FROM assessments a JOIN candidates c ON c.id = a.candidate_id
      WHERE a.job_id = ? AND a.created_at = (SELECT MAX(b.created_at) FROM assessments b WHERE b.candidate_id = a.candidate_id AND b.job_id = a.job_id)
      ORDER BY a.ai_score DESC, a.ai_confidence DESC LIMIT 1`);
    res.json({
      total,
      jobs: rows.map((j) => {
        const b = best.get(j.id) as { id: string; candidate_id: string; ai_score: number; ai_confidence: number; result_json: string; label: string } | undefined;
        return {
          id: j.id, title: j.title, updatedAt: j.updated_at, criteriaCount: j.criteria_count, candidateCount: j.candidate_count,
          source: j.source, company: j.company, location: j.location, url: j.url, fromFeed: !!j.posting_id,
          appliedAt: j.applied_at, archivedAt: j.archived_at, outcome: j.outcome,
          best: b ? { assessmentId: b.id, cvId: b.candidate_id, cvLabel: b.label, score: b.ai_score, confidence: b.ai_confidence, ...resultCounts(b.result_json) } : null,
        };
      }),
    });
  });

  /** Moves a job feed posting to your selected jobs: its text, its requirements as criteria and the best CV's score come along. */
  r.post("/jobs/from-posting", (req, res) => {
    const db = getDb();
    const { postingId } = parseBody(z.object({ postingId: z.string().regex(/^[0-9a-f]{32}$/) }).strict(), req.body);
    const p = db.prepare("SELECT * FROM job_postings WHERE id = ? AND suspicious = 0").get(postingId) as
      { id: string; source: string; title: string; company: string; location: string; url: string; description: string } | undefined;
    if (!p) throw notFound();
    const existing = db.prepare("SELECT id FROM jobs WHERE posting_id = ? AND owner_id = ?").get(p.id, me(res)) as { id: string } | undefined;
    if (existing) return res.json({ id: existing.id, existed: true });
    const match = db.prepare(`SELECT m.candidate_id, m.score, m.confidence, m.result_json, m.model, m.created_at FROM posting_matches m JOIN candidates c ON c.id = m.candidate_id
      WHERE m.posting_id = ? AND c.owner_id = ? ORDER BY m.score DESC, m.confidence DESC LIMIT 1`).get(p.id, me(res)) as
      { candidate_id: string; score: number; confidence: number; result_json: string; model: string; created_at: number } | undefined;
    const result = match ? (JSON.parse(match.result_json) as AssessmentResult) : null;
    const criteria = (result?.criteria ?? []).map((c) => ({ text: c.text.trim().slice(0, 300), weight: Math.min(5, Math.max(1, Math.round(c.weight))), mustHave: !!c.mustHave }))
      .filter((c) => c.text.length >= 3).slice(0, 30);
    const id = newId();
    const now = Date.now();
    const posting = `${p.title}\n${[p.company, p.location].filter(Boolean).join(" · ")}\n\n${p.description}`.slice(0, 30_000);
    tx(db, () => {
      db.prepare("INSERT INTO jobs (id, owner_id, title, posting_text, created_at, updated_at, posting_id, source, company, location, url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(id, me(res), p.title.slice(0, 200), posting, now, now, p.id, p.source, p.company.slice(0, 200), p.location.slice(0, 200), p.url);
      const ids = criteria.map((c, i) => {
        const cid = newId();
        db.prepare("INSERT INTO criteria (id, job_id, position, text, weight, must_have) VALUES (?, ?, ?, ?, ?, ?)").run(cid, id, i, c.text, c.weight, c.mustHave ? 1 : 0);
        return cid;
      });
      // the best CV's job feed score becomes its first assessment for this job (same requirements, so nothing needs to run again)
      if (match && result && criteria.length === result.criteria.length) {
        const remapped: AssessmentResult = { ...result, criteria: result.criteria.map((c, i) => ({ ...c, id: ids[i]! })) };
        const snapshot = criteria.map((c, i) => ({ id: ids[i]!, ...c }));
        db.prepare(`INSERT INTO assessments (id, candidate_id, job_id, created_at, model, criteria_snapshot, result_json, ai_score, ai_confidence, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ai_draft')`).run(newId(), match.candidate_id, id, match.created_at, match.model, JSON.stringify(snapshot), JSON.stringify(remapped), match.score, match.confidence);
      }
    });
    logSecurityEvent(db, "job_selected", ctx(req, res), { jobId: id, postingId: p.id, criteria: criteria.length });
    res.status(201).json({ id, existed: false });
  });

  r.post("/jobs", (req, res) => {
    const db = getDb();
    const body = parseBody(jobInput, req.body);
    const id = newId();
    const now = Date.now();
    if ((db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE owner_id = ?").get(me(res)) as { n: number }).n >= MAX_JOBS) throw new HttpError(409, "limit", `You can have up to ${MAX_JOBS} jobs. Remove one first.`);
    db.prepare("INSERT INTO jobs (id, owner_id, title, posting_text, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)").run(id, me(res), body.title, body.postingText, now, now);
    res.status(201).json({ id });
  });

  r.get("/jobs/:jobId", (req, res) => {
    const db = getDb();
    const job = getJob(db, idParam(req, "jobId"), me(res));
    res.json({ id: job.id, title: job.title, postingText: job.posting_text, createdAt: job.created_at, updatedAt: job.updated_at, criteria: getCriteria(db, job.id),
      source: job.source, company: job.company, location: job.location, url: job.url, fromFeed: !!job.posting_id,
      appliedAt: job.applied_at, archivedAt: job.archived_at, outcome: job.outcome });
  });

  /** "I applied" (with the date) and archiving with how it ended; outcome null brings it back to Home. */
  r.patch("/jobs/:jobId/status", (req, res) => {
    const db = getDb();
    const job = getJob(db, idParam(req, "jobId"), me(res));
    const b = parseBody(jobStatus, req.body);
    const now = Date.now();
    const applied = b.applied === undefined ? job.applied_at : b.applied ? job.applied_at ?? now : null;
    const archived = b.outcome === undefined ? job.archived_at : b.outcome === null ? null : job.archived_at ?? now;
    const outcome = b.outcome === undefined ? job.outcome : b.outcome ?? "";
    db.prepare("UPDATE jobs SET applied_at = ?, archived_at = ?, outcome = ?, updated_at = ? WHERE id = ?").run(applied, archived, outcome, now, job.id);
    res.json({ appliedAt: applied, archivedAt: archived, outcome });
  });

  r.put("/jobs/:jobId", (req, res) => {
    const db = getDb();
    const job = getJob(db, idParam(req, "jobId"), me(res));
    const body = parseBody(jobUpdate, req.body);
    tx(db, () => {
      db.prepare("UPDATE jobs SET title = ?, posting_text = ?, url = ?, updated_at = ? WHERE id = ?").run(body.title, body.postingText, body.url ?? job.url, Date.now(), job.id);
      db.prepare("DELETE FROM criteria WHERE job_id = ?").run(job.id);
      body.criteria.forEach((c, i) => {
        db.prepare("INSERT INTO criteria (id, job_id, position, text, weight, must_have) VALUES (?, ?, ?, ?, ?, ?)").run(newId(), job.id, i, c.text, c.weight, c.mustHave ? 1 : 0);
      });
    });
    res.json({ ok: true, criteria: getCriteria(db, job.id) });
  });

  r.delete("/jobs/:jobId", (req, res) => {
    const db = getDb();
    const job = getJob(db, idParam(req, "jobId"), me(res));
    // its criteria, assessments and CV help go with it; the CVs themselves stay in your library
    db.prepare("DELETE FROM jobs WHERE id = ?").run(job.id);
    logSecurityEvent(db, "delete", ctx(req, res), { what: "job", jobId: job.id });
    res.json({ ok: true });
  });

  r.post("/jobs/:jobId/suggest-criteria", aiLimit, async (req, res) => {
    const db = getDb();
    const job = getJob(db, idParam(req, "jobId"), me(res));
    const posting = parseBody(z.object({ postingText: z.string().trim().min(50).max(30_000) }), req.body).postingText;
    const suggestions = await suggestCriteria(aiFactory(db), posting);
    res.json({ suggestions, note: "AI suggestions. Review and edit them before saving.", jobId: job.id });
  });

  // ---- Your CVs: one library, every job is checked against every CV

  const CV_HEADER_HINT = "Give the CV a name of 1-120 characters (e.g. My CV 2026).";

  r.get("/candidates", (req, res) => {
    const db = getDb();
    const rows = db.prepare("SELECT id, label, original_name, file_type, text_truncated, created_at FROM candidates WHERE owner_id = ? ORDER BY created_at DESC LIMIT 200").all(me(res)) as
      { id: string; label: string; original_name: string; file_type: string; text_truncated: number; created_at: number }[];
    const best = db.prepare(`SELECT a.ai_score, a.job_id, j.title FROM assessments a JOIN jobs j ON j.id = a.job_id
      WHERE a.candidate_id = ? AND a.created_at = (SELECT MAX(b.created_at) FROM assessments b WHERE b.candidate_id = a.candidate_id AND b.job_id = a.job_id)
      ORDER BY a.ai_score DESC`);
    res.json({
      cvs: rows.map((c) => {
        const scores = best.all(c.id) as { ai_score: number; job_id: string; title: string }[];
        return {
          id: c.id, label: c.label, fileName: c.original_name, fileType: c.file_type, truncated: c.text_truncated === 1, createdAt: c.created_at,
          jobsAssessed: scores.length, best: scores[0] ? { score: scores[0].ai_score, jobId: scores[0].job_id, jobTitle: scores[0].title } : null,
        };
      }),
    });
  });

  r.post("/candidates", uploadLimit, async (req, res) => {
    const db = getDb();
    if (!Buffer.isBuffer(req.body)) throw new HttpError(415, "unsupported_type", "Send the CV file as application/octet-stream.");
    const buf = req.body as Buffer;
    if (buf.length === 0 || buf.length > MAX_UPLOAD_BYTES) throw new HttpError(413, "too_large", "The upload is empty or too large.");
    const originalName = cleanFileName(decodeHeader(req.get("x-file-name"), 300));
    const label = decodeHeader(req.get("x-candidate-label"), 300).trim();
    if (label.length < 1 || label.length > 120) throw badRequest(CV_HEADER_HINT);
    let type;
    try {
      type = detectCvType(buf);
    } catch (err) {
      logSecurityEvent(db, "upload_rejected", ctx(req, res), { reason: (err as HttpError).code ?? "unknown", size: buf.length });
      throw err;
    }
    const { text, truncated } = await extractCvText(buf, type);
    const same = db.prepare("SELECT label FROM candidates WHERE cv_text = ? AND owner_id = ?").get(text, me(res)) as { label: string } | undefined;
    if (same) throw new HttpError(409, "conflict", `This CV is already in your list as "${same.label}".`);
    if ((db.prepare("SELECT COUNT(*) AS n FROM candidates WHERE owner_id = ?").get(me(res)) as { n: number }).n >= MAX_CVS) throw new HttpError(409, "limit", `You can have up to ${MAX_CVS} CVs. Remove one first.`);
    const stored = storeUpload(dataDir, buf);
    const id = newId();
    try {
      db.prepare(
        "INSERT INTO candidates (id, owner_id, label, original_name, stored_name, file_type, file_size, cv_text, text_truncated, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      ).run(id, me(res), label, originalName, stored, type, buf.length, text, truncated ? 1 : 0, Date.now());
    } catch (err) {
      removeUpload(dataDir, stored);
      throw err;
    }
    res.status(201).json({ id, fileType: type, textChars: text.length, truncated });
  });

  r.patch("/candidates/:candidateId", (req, res) => {
    const db = getDb();
    const c = getCandidate(db, idParam(req, "candidateId"), me(res));
    const { label } = parseBody(z.object({ label: z.string().trim().min(1).max(120) }).strict(), req.body);
    db.prepare("UPDATE candidates SET label = ? WHERE id = ?").run(label, c.id);
    res.json({ ok: true });
  });

  /** Overview: every CV with its best match, and the 10 best matches over your own opportunities and the job feed. */
  r.get("/overview", (_req, res) => {
    const owner = me(res);
    const db = getDb();
    const fs_ = readJobSettings(db);
    type Res = { summary?: string; criteria?: { rating: number }[] };
    const counts = (r: Res) => {
      const c = r.criteria ?? [];
      return { met: c.filter((x) => x.rating >= 3).length, partly: c.filter((x) => x.rating === 2).length, weak: c.filter((x) => x.rating === 1).length, none: c.filter((x) => x.rating === 0).length, total: c.length };
    };
    const parse = (t: string): Res => { try { return JSON.parse(t) as Res; } catch { return {}; } };
    const own = db.prepare(`SELECT a.id, a.candidate_id, a.job_id, a.ai_score, a.ai_confidence, a.result_json, a.created_at, j.title, j.company, j.location, j.url, j.source
      FROM assessments a JOIN jobs j ON j.id = a.job_id
      WHERE j.owner_id = ? AND a.created_at = (SELECT MAX(b.created_at) FROM assessments b WHERE b.candidate_id = a.candidate_id AND b.job_id = a.job_id)`).all(owner) as
      { id: string; candidate_id: string; job_id: string; ai_score: number; ai_confidence: number; result_json: string; created_at: number; title: string; company: string; location: string; url: string; source: string }[];
    const feed = db.prepare(`SELECT m.candidate_id, m.score, m.confidence, m.result_json, m.created_at, p.id AS posting_id, p.title, p.company, p.location, p.url, p.source
      FROM posting_matches m JOIN job_postings p ON p.id = m.posting_id JOIN candidates c ON c.id = m.candidate_id
      WHERE c.owner_id = ? AND p.suspicious = 0 AND m.score >= ? AND m.confidence >= ? AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.posting_id = p.id AND j.owner_id = ?)`).all(owner, fs_.minScore, fs_.minConfidence, owner) as
      { candidate_id: string; score: number; confidence: number; result_json: string; created_at: number; posting_id: string; title: string; company: string; location: string; url: string; source: string }[];
    const cvs = db.prepare("SELECT id, label, original_name, file_type, cv_text, created_at FROM candidates WHERE owner_id = ? ORDER BY created_at DESC LIMIT 200").all(owner) as
      { id: string; label: string; original_name: string; file_type: string; cv_text: string; created_at: number }[];
    const label = new Map(cvs.map((c) => [c.id, c.label]));
    const matches = [
      ...own.map((a) => { const r = parse(a.result_json); return { kind: "job" as const, id: a.id, jobId: a.job_id, title: a.title, company: a.company, location: a.location, url: a.url, source: a.source, cvId: a.candidate_id, score: a.ai_score, confidence: a.ai_confidence, summary: r.summary ?? "", at: a.created_at, ...counts(r) }; }),
      ...feed.map((m) => { const r = parse(m.result_json); return { kind: "feed" as const, id: m.posting_id, jobId: "", title: m.title, company: m.company, location: m.location, url: m.url, source: m.source, cvId: m.candidate_id, score: m.score, confidence: m.confidence, summary: r.summary ?? "", at: m.created_at, ...counts(r) }; }),
    ].filter((m) => label.has(m.cvId)).map((m) => ({ ...m, cvLabel: label.get(m.cvId)! }))
      .sort((a, b) => b.score - a.score || b.confidence - a.confidence || b.at - a.at);
    res.json({
      cvs: cvs.map((c) => {
        const mine = matches.filter((m) => m.cvId === c.id);
        let words = 0, inWord = false;
        for (const ch of c.cv_text) { const space = ch.trim() === ""; if (!space && !inWord) words++; inWord = !space; }
        return {
          id: c.id, label: c.label, fileName: c.original_name, fileType: c.file_type, createdAt: c.created_at, language: cvLanguage(c.cv_text), words,
          jobsChecked: mine.filter((m) => m.kind === "job").length, feedMatches: mine.filter((m) => m.kind === "feed").length,
          best: mine[0] ?? null,
        };
      }),
      top: matches.slice(0, 10),
      minScore: fs_.minScore, minConfidence: fs_.minConfidence,
    });
  });

  /** The CV's text, to read in the app (the file itself is only ever a download). */
  r.get("/candidates/:candidateId/text", (req, res) => {
    const c = getCandidate(getDb(), idParam(req, "candidateId"), me(res));
    res.json({ id: c.id, label: c.label, fileName: c.original_name, fileType: c.file_type, text: c.cv_text, truncated: c.text_truncated === 1 });
  });

  /** Every CV with its latest assessment for this job. */
  r.get("/jobs/:jobId/candidates", (req, res) => {
    const db = getDb();
    const job = getJob(db, idParam(req, "jobId"), me(res));
    const rows = db.prepare("SELECT id, label, original_name, file_type, created_at FROM candidates WHERE owner_id = ? ORDER BY created_at DESC LIMIT 200").all(me(res)) as
      { id: string; label: string; original_name: string; file_type: string; created_at: number }[];
    res.json({
      total: rows.length,
      candidates: rows.map((c) => ({
        id: c.id, label: c.label, fileName: c.original_name, fileType: c.file_type, createdAt: c.created_at,
        latest: assessmentSummary(latestAssessment(db, c.id, job.id)),
      })),
      work: workFor(job.id),
      busy: busyNow(me(res)),
      expected: expectedNow(),
    });
  });

  // A job description or requirements list as a file: its text fills the posting, its bullet points
  // are offered as criteria. The file itself is read in memory and not kept.
  r.post("/jobs/:jobId/requirements-file", uploadLimit, async (req, res) => {
    const db = getDb();
    getJob(db, idParam(req, "jobId"), me(res));
    if (!Buffer.isBuffer(req.body)) throw new HttpError(415, "unsupported_type", "Send the file as application/octet-stream.");
    const buf = req.body as Buffer;
    if (buf.length === 0 || buf.length > MAX_UPLOAD_BYTES) throw new HttpError(413, "too_large", "The upload is empty or too large.");
    let type;
    try {
      type = detectCvType(buf);
    } catch (err) {
      logSecurityEvent(db, "upload_rejected", ctx(req, res), { reason: (err as HttpError).code ?? "unknown", size: buf.length, what: "requirements" });
      throw err;
    }
    const { text, truncated } = await extractText(buf, type, { what: "file", minChars: 20, maxChars: 30_000 });
    res.json({ text, truncated, suggestions: requirementLines(text) });
  });

  r.get("/candidates/:candidateId", (req, res) => {
    const db = getDb();
    const c = getCandidate(db, idParam(req, "candidateId"), me(res));
    const assessments = (db.prepare("SELECT * FROM assessments WHERE candidate_id = ? ORDER BY created_at DESC LIMIT 50").all(c.id) as unknown as AssessmentRow[]).map(assessmentSummary);
    res.json({
      id: c.id,
      label: c.label,
      fileName: c.original_name,
      fileType: c.file_type,
      fileSize: c.file_size,
      createdAt: c.created_at,
      cvText: c.cv_text,
      truncated: c.text_truncated === 1,
      assessments,
    });
  });

  r.get("/candidates/:candidateId/file", (req, res) => {
    const db = getDb();
    const c = getCandidate(db, idParam(req, "candidateId"), me(res));
    const ext = c.file_type === "docx" ? "docx" : c.file_type === "pdf" ? "pdf" : "txt";
    const name = c.original_name.replace(/\.[^.]*$/, "") + "." + ext;
    // Always a download, never rendered inline, so a crafted file can't run in our origin.
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Disposition", `attachment; filename="cv.${ext}"; filename*=UTF-8''${encodeURIComponent(name)}`);
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    fs.createReadStream(uploadPath(dataDir, c.stored_name))
      .on("error", () => res.destroy())
      .pipe(res);
  });

  /**
   * A PDF CV shown as itself, in the browser's own PDF viewer (in the CV pop-up). Only for files that are
   * really PDFs (checked again by their first bytes); served with nosniff and a CSP that allows being framed
   * only by this app. Word and text CVs have no PDF: the app offers a print view instead.
   */
  r.get("/candidates/:candidateId/view", (req, res) => {
    const c = getCandidate(getDb(), idParam(req, "candidateId"), me(res));
    if (c.file_type !== "pdf") throw new HttpError(404, "not_found", "This CV isn't a PDF.");
    const file = uploadPath(dataDir, c.stored_name);
    let head = Buffer.alloc(0);
    try { const fd = fs.openSync(file, "r"); head = Buffer.alloc(5); fs.readSync(fd, head, 0, 5, 0); fs.closeSync(fd); } catch { throw new HttpError(404, "not_found", "The CV file is missing."); }
    if (head.toString("latin1") !== "%PDF-") throw new HttpError(404, "not_found", "This CV isn't a PDF.");
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", "inline; filename=\"cv.pdf\"");
    res.setHeader("X-Content-Type-Options", "nosniff");
    // only framing is restricted: Chrome won't show a PDF whose own policy forbids its viewer (default-src/sandbox);
    // the viewer runs isolated from this site, so a PDF can't reach the app or its cookies
    res.setHeader("Content-Security-Policy", "frame-ancestors 'self'");
    res.setHeader("Cache-Control", "private, no-store");
    fs.createReadStream(file).on("error", () => res.destroy()).pipe(res);
  });

  r.delete("/candidates/:candidateId", (req, res) => {
    const db = getDb();
    const c = getCandidate(db, idParam(req, "candidateId"), me(res));
    tx(db, () => {
      db.prepare("DELETE FROM candidates WHERE id = ?").run(c.id);
    });
    removeUpload(dataDir, c.stored_name);
    logSecurityEvent(db, "delete", ctx(req, res), { what: "candidate", candidateId: c.id });
    res.json({ ok: true });
  });

  // ---- Assessments, CV tips and interview preparation: the work queue

  // Assessing one CV with a cloud model answers right away. Everything else (a local model, which can
  // need minutes on a CPU, and "assess all CVs") runs in the background, one item at a time, and the
  // page asks GET /jobs/:id/candidates for its state, also after you leave and come back.
  type WorkKind = "assess" | "tips" | "interview";
  interface Work { kind: WorkKind; owner: string; jobId: string; cvId: string; label: string; status: "queued" | "running" | "done" | "failed" | "stopped"; id?: string; error?: string; queuedAt: number; startedAt?: number; finishedAt?: number; abort?: AbortController }
  const work = new Map<string, Work>();
  const queue: string[] = [];
  let working = false;
  const keyOf = (kind: WorkKind, jobId: string, cvId: string) => `${kind}:${jobId}:${cvId}`;
  const workFor = (jobId: string) =>
    [...work.values()].filter((w) => w.jobId === jobId).map((w) => ({
      kind: w.kind, cvId: w.cvId, status: w.status, id: w.id ?? null, error: w.error ?? null,
      seconds: w.startedAt ? Math.round(((w.finishedAt ?? Date.now()) - w.startedAt) / 1000) : 0,
      position: w.status === "queued" ? queue.indexOf(keyOf(w.kind, w.jobId, w.cvId)) + 1 : 0,
      expected: w.status === "queued" || w.status === "running" ? aiTiming(getDb(), w.kind).expected : null,
    }));
  /** Usual seconds per kind of work, for a countdown also when the answer comes straight back (cloud AI). */
  const expectedNow = () => { const db = getDb(); return { assess: aiTiming(db, "assess").expected, tips: aiTiming(db, "tips").expected, interview: aiTiming(db, "interview").expected }; };
  /** Runs one piece of AI work and remembers how long it took (finished runs only). */
  const timed = async <T,>(db: DB, kind: WorkKind, fn: () => Promise<T>): Promise<T> => {
    const { key } = aiTiming(db, kind), t0 = Date.now();
    const out = await fn();
    recordAiRun(db, key, Date.now() - t0);
    return out;
  };
  /** What the AI works on now, for the "busy" notice: queue or job feed. */
  const busyNow = (owner: string) => {
    const running = [...work.values()].find((w) => w.status === "running");
    // someone else's work shows only as "busy", without their CV or job
    if (running && running.owner !== owner) return { what: running.kind, label: "", jobId: "", cvId: "", queued: queue.length, seconds: Math.round((Date.now() - (running.startedAt ?? Date.now())) / 1000), expected: aiTiming(getDb(), running.kind).expected };
    if (running) return { what: running.kind, label: running.label, jobId: running.jobId, cvId: running.cvId, queued: queue.length, seconds: Math.round((Date.now() - (running.startedAt ?? Date.now())) / 1000), expected: aiTiming(getDb(), running.kind).expected };
    if (isFeedRunning()) return { what: "feed" as const, label: "", jobId: "", cvId: "", queued: queue.length, seconds: 0, expected: null };
    return null;
  };
  setFeedYield(() => working || queue.length > 0);

  const assess = async (db: DB, ai: ReturnType<AiFactory>, c: CandidateRow, jobId: string, log: ReturnType<typeof ctx>) => {
    const criteria = getCriteria(db, jobId);
    if (!criteria.length) throw badRequest("This job has no saved criteria yet.");
    const result = await runAssessment(ai, criteria, c.cv_text, c.text_truncated === 1);
    const id = newId();
    db.prepare(
      `INSERT INTO assessments (id, candidate_id, job_id, created_at, model, criteria_snapshot, result_json, ai_score, ai_confidence, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ai_draft')`,
    ).run(id, c.id, jobId, Date.now(), ai.model, JSON.stringify(criteria), JSON.stringify(result), result.score, result.confidence);
    logSecurityEvent(db, "ai_assessment", log, { assessmentId: id, candidateId: c.id, jobId, model: ai.model, criteria: criteria.length, score: result.score, ...result.diagnostics });
    if (result.confidenceBreakdown.injectionCap) logSecurityEvent(db, "ai_injection_suspected", log, { assessmentId: id, candidateId: c.id });
    return id;
  };

  const runNext = async (log: ReturnType<typeof ctx>) => {
    if (working) return;
    working = true;
    try {
      for (let key = queue.shift(); key; key = queue.shift()) {
        const w = work.get(key);
        if (!w || w.status !== "queued") continue;
        w.status = "running"; w.startedAt = Date.now();
        w.abort = new AbortController();
        try {
          const db = getDb();
          const c = getCandidate(db, w.cvId, w.owner);
          const ai = withSignal(aiFactory(db), w.abort.signal);
          if (w.kind === "assess") w.id = await timed(db, "assess", () => assess(db, ai, c, w.jobId, log));
          else { const kind = w.kind; await timed(db, kind, () => makeHelp(db, ai, c, w.jobId, kind, log)); }
          w.status = "done";
        } catch (e) {
          if (w.abort?.signal.aborted) { w.status = "stopped"; continue; }
          w.status = "failed";
          w.error = e instanceof HttpError ? e.message : "The AI could not finish. Please try again.";
          if (!(e instanceof HttpError)) logError("work_failed", e);
        } finally {
          w.finishedAt = Date.now();
          w.abort = undefined;
        }
      }
    } finally {
      working = false;
      // forget finished items after an hour
      for (const [k, w] of work) if (w.finishedAt && Date.now() - w.finishedAt > 3600e3) work.delete(k);
    }
  };
  /** Adds work to the queue (unless it's already waiting or running) and starts the queue. */
  const enqueue = (kind: WorkKind, jobId: string, c: CandidateRow, log: ReturnType<typeof ctx>): boolean => {
    const key = keyOf(kind, jobId, c.id);
    const cur = work.get(key);
    if (cur && (cur.status === "queued" || cur.status === "running")) return false;
    if (queue.length >= 200) throw new HttpError(429, "queue_full", "There is already a lot of work waiting. Try again later.");
    work.set(key, { kind, owner: c.owner_id, jobId, cvId: c.id, label: c.label, status: "queued", queuedAt: Date.now() });
    queue.push(key);
    void runNext(log);
    return true;
  };

  r.post("/jobs/:jobId/candidates/:candidateId/assess", aiLimit, async (req, res) => {
    const db = getDb();
    const job = getJob(db, idParam(req, "jobId"), me(res));
    const c = getCandidate(db, idParam(req, "candidateId"), me(res));
    if (!getCriteria(db, job.id).length) throw badRequest("This job has no saved criteria yet.");
    const ai = aiFactory(db);
    if (!ai.local && !working && !queue.length) return res.status(201).json({ id: await timed(db, "assess", () => assess(db, ai, c, job.id, ctx(req, res))) });
    enqueue("assess", job.id, c, ctx(req, res));
    res.status(202).json({ pending: true });
  });

  /** Stop an assessment, CV tips or interview prep: a waiting one is taken off the queue, a running one is abandoned. */
  r.post("/jobs/:jobId/work/stop", (req, res) => {
    const db = getDb();
    const job = getJob(db, idParam(req, "jobId"), me(res));
    const b = parseBody(z.object({ kind: z.enum(["assess", "tips", "interview"]), cvId: z.string().max(64) }).strict(), req.body);
    const w = work.get(keyOf(b.kind, job.id, b.cvId));
    if (!w || (w.status !== "queued" && w.status !== "running")) return void res.json({ stopped: false });
    if (w.status === "queued") {
      const i = queue.indexOf(keyOf(b.kind, job.id, b.cvId));
      if (i >= 0) queue.splice(i, 1);
      w.status = "stopped"; w.finishedAt = Date.now();
    } else w.abort?.abort();
    logSecurityEvent(db, "ai_work_stopped", ctx(req, res), { jobId: job.id, kind: b.kind });
    res.json({ stopped: true });
  });
  /** Stop everything waiting for this job ("assess all CVs"), and the one running now. */
  r.post("/jobs/:jobId/work/stop-all", (req, res) => {
    const db = getDb();
    const job = getJob(db, idParam(req, "jobId"), me(res));
    let n = 0;
    for (const [key, w] of work) {
      if (w.jobId !== job.id) continue;
      if (w.status === "queued") { const i = queue.indexOf(key); if (i >= 0) queue.splice(i, 1); w.status = "stopped"; w.finishedAt = Date.now(); n++; }
      else if (w.status === "running") { w.abort?.abort(); n++; }
    }
    if (n) logSecurityEvent(db, "ai_work_stopped", ctx(req, res), { jobId: job.id, count: n });
    res.json({ stopped: n });
  });

  /** Checks every CV against this job, one after another in the background. */
  r.post("/jobs/:jobId/assess-all", aiLimit, (req, res) => {
    const db = getDb();
    const job = getJob(db, idParam(req, "jobId"), me(res));
    if (!getCriteria(db, job.id).length) throw badRequest("This job has no saved criteria yet.");
    const { onlyNew } = parseBody(z.object({ onlyNew: z.boolean().default(false) }).strict(), req.body ?? {});
    const cvs = db.prepare("SELECT * FROM candidates WHERE owner_id = ? ORDER BY created_at DESC LIMIT 200").all(me(res)) as unknown as CandidateRow[];
    const log = ctx(req, res);
    let queued = 0;
    for (const c of cvs) {
      if (onlyNew && latestAssessment(db, c.id, job.id)) continue;
      if (enqueue("assess", job.id, c, log)) queued++;
    }
    res.status(202).json({ queued });
  });

  r.get("/assessments/:assessmentId", (req, res) => {
    const db = getDb();
    const a = ownAssessment(db, idParam(req, "assessmentId"), me(res));
    if (!a) throw notFound();
    const c = getCandidate(db, a.candidate_id, me(res));
    const job = getJob(db, a.job_id, me(res));
    res.json({
      ...assessmentSummary(a),
      model: a.model,
      result: JSON.parse(a.result_json),
      reviewNotes: a.review_notes,
      overrideReason: a.override_reason,
      candidate: { id: c.id, label: c.label, cvText: c.cv_text, fileName: c.original_name },
      job: { id: job.id, title: job.title },
    });
  });

  // Your own rating per requirement, when the AI got it wrong. The score is worked out again.
  r.put("/assessments/:assessmentId/ratings", (req, res) => {
    const db = getDb();
    const a = ownAssessment(db, idParam(req, "assessmentId"), me(res));
    if (!a) throw notFound();
    if (a.status !== "ai_draft") throw new HttpError(409, "already_signed", "This assessment was signed off and can't be changed.");
    const { ratings } = parseBody(z.object({ ratings: z.record(z.string().max(64), z.number().int().min(0).max(4)) }).strict(), req.body);
    const result = JSON.parse(a.result_json) as AssessmentResult;
    const ids = new Set(result.criteria.map((c) => c.id));
    if (!Object.keys(ratings).length || Object.keys(ratings).length > 40 || Object.keys(ratings).some((k) => !ids.has(k))) throw badRequest("Unknown requirement.");
    const next = adjustRatings(result, ratings);
    db.prepare("UPDATE assessments SET result_json = ?, ai_score = ? WHERE id = ? AND status = 'ai_draft'").run(JSON.stringify(next), next.score, a.id);
    logSecurityEvent(db, "assessment_adjusted", ctx(req, res), { assessmentId: a.id, changed: Object.keys(ratings).length, score: next.score });
    res.json({ ok: true, score: next.score });
  });

  // ---- Improve: keyword check (no AI), CV tips and interview preparation (AI), for your own CV and one job

  const KINDS = ["tips", "interview"] as const;
  type Kind = (typeof KINDS)[number];
  const kindParam = (v: unknown): Kind => {
    if (typeof v !== "string" || !(KINDS as readonly string[]).includes(v)) throw notFound();
    return v as Kind;
  };
  /** Requirements the latest assessment didn't find clearly in the CV (rating below 3). */
  const weakIds = (db: DB, candidateId: string, jobId: string): string[] => {
    const a = latestAssessment(db, candidateId, jobId);
    if (!a) return [];
    const result = JSON.parse(a.result_json) as AssessmentResult;
    return result.criteria.filter((c) => c.rating < 3).map((c) => c.id);
  };
  const insights = (db: DB, candidateId: string, jobId: string) => {
    const rows = db.prepare("SELECT kind, created_at, model, result_json FROM cv_insights WHERE candidate_id = ? AND job_id = ?").all(candidateId, jobId) as { kind: Kind; created_at: number; model: string; result_json: string }[];
    const out: Record<string, unknown> = { tips: null, interview: null };
    for (const row of rows) out[row.kind] = { createdAt: row.created_at, model: row.model, result: JSON.parse(row.result_json) };
    return out;
  };
  async function makeHelp(db: DB, ai: ReturnType<AiFactory>, c: CandidateRow, jobId: string, kind: Kind, log: ReturnType<typeof ctx>) {
    const job = getJob(db, jobId, c.owner_id);
    const criteria = getCriteria(db, job.id);
    const weak = weakIds(db, c.id, job.id);
    const result = kind === "tips" ? await cvTips(ai, criteria, job.posting_text, c.cv_text, weak) : await interviewPrep(ai, criteria, job.posting_text, c.cv_text, weak);
    db.prepare(
      `INSERT INTO cv_insights (candidate_id, job_id, kind, created_at, model, result_json) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (candidate_id, job_id, kind) DO UPDATE SET created_at = excluded.created_at, model = excluded.model, result_json = excluded.result_json`,
    ).run(c.id, job.id, kind, Date.now(), ai.model, JSON.stringify(result));
    logSecurityEvent(db, "cv_help", log, { candidateId: c.id, jobId: job.id, kind, model: ai.model });
  }

  r.get("/jobs/:jobId/candidates/:candidateId/improve", (req, res) => {
    const db = getDb();
    const job = getJob(db, idParam(req, "jobId"), me(res));
    const c = getCandidate(db, idParam(req, "candidateId"), me(res));
    const criteria = getCriteria(db, job.id);
    const mine = workFor(job.id).filter((w) => w.cvId === c.id);
    const status: Record<string, unknown> = {};
    for (const k of KINDS) status[k] = mine.find((w) => w.kind === k) ?? { status: "none" };
    res.json({
      candidate: { id: c.id, label: c.label, fileName: c.original_name },
      job: { id: job.id, title: job.title },
      keywords: keywordCheck(job.posting_text, criteria, c.cv_text),
      latest: assessmentSummary(latestAssessment(db, c.id, job.id)),
      insights: insights(db, c.id, job.id),
      status,
      busy: busyNow(me(res)),
      expected: expectedNow(),
    });
  });

  r.post("/jobs/:jobId/candidates/:candidateId/improve/:kind", aiLimit, async (req, res) => {
    const db = getDb();
    const job = getJob(db, idParam(req, "jobId"), me(res));
    const c = getCandidate(db, idParam(req, "candidateId"), me(res));
    const kind = kindParam(req.params.kind);
    const ai = aiFactory(db);
    const log = ctx(req, res);
    if (!ai.local && !working && !queue.length) {
      await timed(db, kind, () => makeHelp(db, ai, c, job.id, kind, log));
      return res.status(201).json({ ok: true });
    }
    enqueue(kind, job.id, c, log);
    res.status(202).json({ pending: true });
  });

  return r;
}
