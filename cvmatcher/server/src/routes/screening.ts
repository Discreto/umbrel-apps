import fs from "node:fs";
import { Router } from "express";
import { z } from "zod";
import { tx, type DB } from "../db.js";
import { adjustRatings, runAssessment, suggestCriteria, type AssessmentResult, type Criterion } from "../ai/assess.js";
import { extractCvText, extractText } from "../cv/extract.js";
import { requirementLines } from "../cv/requirements.js";
import { cvTips, interviewPrep, keywordCheck } from "../ai/improve.js";
import { newId } from "../security/crypto.js";
import { HttpError, badRequest, ctx, notFound } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { rateLimit } from "../security/ratelimit.js";
import { requireRecentAuth } from "../security/auth.js";
import { cleanFileName, detectCvType, removeUpload, storeUpload, uploadPath, MAX_UPLOAD_BYTES } from "../security/uploads.js";
import type { AiFactory } from "../settings.js";
import { idParam, pagination, parseBody } from "../validation.js";


const criterionInput = z.object({
  text: z.string().trim().min(3).max(300),
  weight: z.number().int().min(1).max(5),
  mustHave: z.boolean(),
});

const jobInput = z.object({
  title: z.string().trim().min(1).max(200),
  postingText: z.string().max(30_000).default(""),
});

const jobUpdate = jobInput.extend({ criteria: z.array(criterionInput).max(30) });

interface JobRow {
  id: string;
  title: string;
  posting_text: string;
  created_at: number;
  updated_at: number;
}
interface CandidateRow {
  id: string;
  job_id: string;
  label: string;
  original_name: string;
  stored_name: string;
  file_type: string;
  file_size: number;
  cv_text: string;
  text_truncated: number;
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

function getJob(db: DB, id: string): JobRow {
  const job = db.prepare("SELECT * FROM jobs WHERE id = ?").get(id) as JobRow | undefined;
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

function getCandidate(db: DB, id: string): CandidateRow {
  const c = db.prepare("SELECT * FROM candidates WHERE id = ?").get(id) as CandidateRow | undefined;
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

function latestAssessment(db: DB, candidateId: string): AssessmentRow | undefined {
  return db.prepare("SELECT * FROM assessments WHERE candidate_id = ? ORDER BY created_at DESC LIMIT 1").get(candidateId) as AssessmentRow | undefined;
}

function decodeHeader(v: string | undefined, max: number): string {
  if (!v) return "";
  try {
    return decodeURIComponent(v).slice(0, max);
  } catch {
    throw badRequest("A request header was not valid.");
  }
}

/** Stored CV file names for a job's candidates, or for candidates older than a cutoff. */
export function candidateFiles(db: DB, scope: { jobId: string } | { olderThan: number }): string[] {
  const rows = (
    "jobId" in scope
      ? db.prepare("SELECT stored_name FROM candidates WHERE job_id = ?").all(scope.jobId)
      : db.prepare("SELECT stored_name FROM candidates WHERE created_at < ?").all(scope.olderThan)
  ) as { stored_name: string }[];
  return rows.map((r) => r.stored_name);
}

export function screeningRouter(getDb: () => DB, dataDir: string, aiFactory: AiFactory): Router {
  const r = Router();
  const uploadLimit = rateLimit("upload", 60, 10 * 60_000);
  const aiLimit = rateLimit("ai", 60, 60 * 60_000);

  // ---- Jobs

  r.get("/jobs", (req, res) => {
    const db = getDb();
    const { limit, offset } = pagination(req);
    const rows = db
      .prepare(
        `SELECT j.id, j.title, j.updated_at,
          (SELECT COUNT(*) FROM criteria c WHERE c.job_id = j.id) AS criteria_count,
          (SELECT COUNT(*) FROM candidates c WHERE c.job_id = j.id) AS candidate_count
         FROM jobs j ORDER BY j.updated_at DESC LIMIT ? OFFSET ?`,
      )
      .all(limit, offset) as { id: string; title: string; updated_at: number; criteria_count: number; candidate_count: number }[];
    const total = (db.prepare("SELECT COUNT(*) AS n FROM jobs").get() as { n: number }).n;
    res.json({
      total,
      jobs: rows.map((j) => ({ id: j.id, title: j.title, updatedAt: j.updated_at, criteriaCount: j.criteria_count, candidateCount: j.candidate_count })),
    });
  });

  r.post("/jobs", (req, res) => {
    const db = getDb();
    const body = parseBody(jobInput, req.body);
    const id = newId();
    const now = Date.now();
    db.prepare("INSERT INTO jobs (id, title, posting_text, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(id, body.title, body.postingText, now, now);
    res.status(201).json({ id });
  });

  r.get("/jobs/:jobId", (req, res) => {
    const db = getDb();
    const job = getJob(db, idParam(req, "jobId"));
    res.json({ id: job.id, title: job.title, postingText: job.posting_text, createdAt: job.created_at, updatedAt: job.updated_at, criteria: getCriteria(db, job.id) });
  });

  r.put("/jobs/:jobId", (req, res) => {
    const db = getDb();
    const job = getJob(db, idParam(req, "jobId"));
    const body = parseBody(jobUpdate, req.body);
    tx(db, () => {
      db.prepare("UPDATE jobs SET title = ?, posting_text = ?, updated_at = ? WHERE id = ?").run(body.title, body.postingText, Date.now(), job.id);
      db.prepare("DELETE FROM criteria WHERE job_id = ?").run(job.id);
      body.criteria.forEach((c, i) => {
        db.prepare("INSERT INTO criteria (id, job_id, position, text, weight, must_have) VALUES (?, ?, ?, ?, ?, ?)").run(newId(), job.id, i, c.text, c.weight, c.mustHave ? 1 : 0);
      });
    });
    res.json({ ok: true, criteria: getCriteria(db, job.id) });
  });

  r.delete("/jobs/:jobId", (req, res) => {
    const db = getDb();
    const job = getJob(db, idParam(req, "jobId"));
    // Rows first (in a transaction), then files: a crash leaves at worst an orphan file, never a row without its file.
    const files = tx(db, () => {
      const names = candidateFiles(db, { jobId: job.id });
      db.prepare("DELETE FROM jobs WHERE id = ?").run(job.id);
      return names;
    });
    for (const f of files) removeUpload(dataDir, f);
    const count = files.length;
    logSecurityEvent(db, "delete", ctx(req, res), { what: "job", jobId: job.id, candidates: count });
    res.json({ ok: true });
  });

  r.post("/jobs/:jobId/suggest-criteria", aiLimit, async (req, res) => {
    const db = getDb();
    const job = getJob(db, idParam(req, "jobId"));
    const posting = parseBody(z.object({ postingText: z.string().trim().min(50).max(30_000) }), req.body).postingText;
    const suggestions = await suggestCriteria(aiFactory(db), posting);
    res.json({ suggestions, note: "AI suggestions. Review and edit them before saving.", jobId: job.id });
  });

  // ---- Candidates

  // Background assessments with a local model (Ollama), by candidate id. Kept in memory: the page
  // asks for their state, also after you leave and come back.
  const localRuns = new Map<string, { status: "running" | "done" | "failed"; id?: string; error?: string; startedAt: number; label: string; jobId: string }>();
  // CV tips and interview preparation with a local model, by `${candidateId}:${kind}`.
  const helpRuns = new Map<string, { status: "running" | "done" | "failed"; error?: string; startedAt: number; label: string; jobId: string }>();
  const runningLocal = () => {
    for (const [candidateId, run] of localRuns) if (run.status === "running") return { candidateId, jobId: run.jobId, label: run.label, seconds: Math.round((Date.now() - run.startedAt) / 1000) };
    for (const [key, run] of helpRuns) if (run.status === "running") return { candidateId: key.split(":")[0]!, jobId: run.jobId, label: run.label, seconds: Math.round((Date.now() - run.startedAt) / 1000) };
    return null;
  };

  r.get("/jobs/:jobId/candidates", (req, res) => {
    const db = getDb();
    const job = getJob(db, idParam(req, "jobId"));
    const { limit, offset } = pagination(req);
    const rows = db
      .prepare("SELECT id, label, original_name, file_type, created_at FROM candidates WHERE job_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?")
      .all(job.id, limit, offset) as { id: string; label: string; original_name: string; file_type: string; created_at: number }[];
    const total = (db.prepare("SELECT COUNT(*) AS n FROM candidates WHERE job_id = ?").get(job.id) as { n: number }).n;
    res.json({
      total,
      localBusy: runningLocal(),
      candidates: rows.map((c) => ({
        id: c.id,
        label: c.label,
        fileName: c.original_name,
        fileType: c.file_type,
        createdAt: c.created_at,
        latest: assessmentSummary(latestAssessment(db, c.id)),
      })),
    });
  });

  r.post("/jobs/:jobId/candidates", uploadLimit, async (req, res) => {
    const db = getDb();
    const job = getJob(db, idParam(req, "jobId"));
    if (!Buffer.isBuffer(req.body)) throw new HttpError(415, "unsupported_type", "Send the CV file as application/octet-stream.");
    const buf = req.body as Buffer;
    if (buf.length === 0 || buf.length > MAX_UPLOAD_BYTES) throw new HttpError(413, "too_large", "The upload is empty or too large.");
    const originalName = cleanFileName(decodeHeader(req.get("x-file-name"), 300));
    const label = decodeHeader(req.get("x-candidate-label"), 300).trim();
    if (label.length < 1 || label.length > 120) throw badRequest("Give the candidate a label of 1-120 characters (a name or reference).");
    let type;
    try {
      type = detectCvType(buf);
    } catch (err) {
      logSecurityEvent(db, "upload_rejected", ctx(req, res), { reason: (err as HttpError).code ?? "unknown", size: buf.length });
      throw err;
    }
    const { text, truncated } = await extractCvText(buf, type);
    const stored = storeUpload(dataDir, buf);
    const id = newId();
    try {
      db.prepare(
        "INSERT INTO candidates (id, job_id, label, original_name, stored_name, file_type, file_size, cv_text, text_truncated, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      ).run(id, job.id, label, originalName, stored, type, buf.length, text, truncated ? 1 : 0, Date.now());
    } catch (err) {
      removeUpload(dataDir, stored);
      throw err;
    }
    res.status(201).json({ id, fileType: type, textChars: text.length, truncated });
  });

  // CVs already uploaded to other jobs, to add them to this one without uploading again.
  r.get("/jobs/:jobId/other-cvs", (req, res) => {
    const db = getDb();
    const job = getJob(db, idParam(req, "jobId"));
    const here = new Set((db.prepare("SELECT cv_text FROM candidates WHERE job_id = ?").all(job.id) as { cv_text: string }[]).map((c) => c.cv_text));
    const rows = db.prepare(`SELECT c.id, c.label, c.original_name, c.created_at, c.cv_text, j.title AS job_title FROM candidates c JOIN jobs j ON j.id = c.job_id
      WHERE c.job_id <> ? ORDER BY c.created_at DESC LIMIT 500`).all(job.id) as { id: string; label: string; original_name: string; created_at: number; cv_text: string; job_title: string }[];
    const seen = new Set<string>();
    const cvs = rows.filter((r) => !here.has(r.cv_text) && !seen.has(r.cv_text) && seen.add(r.cv_text))
      .map((r) => ({ id: r.id, label: r.label, fileName: r.original_name, jobTitle: r.job_title, createdAt: r.created_at }));
    res.json({ cvs });
  });

  // Adds a CV from another job: its own copy of the file, so deleting one never affects the other.
  // The original upload date is kept, so automatic deletion of old CVs still counts from the upload.
  r.post("/jobs/:jobId/candidates/from", uploadLimit, (req, res) => {
    const db = getDb();
    const job = getJob(db, idParam(req, "jobId"));
    const { candidateId } = parseBody(z.object({ candidateId: z.string().regex(/^[0-9a-f-]{8,64}$/) }).strict(), req.body);
    const src = getCandidate(db, candidateId);
    if (src.job_id === job.id) throw badRequest("This CV is already in this job.");
    const exists = db.prepare("SELECT 1 FROM candidates WHERE job_id = ? AND cv_text = ?").get(job.id, src.cv_text);
    if (exists) throw new HttpError(409, "conflict", "This CV is already in this job.");
    const stored = storeUpload(dataDir, fs.readFileSync(uploadPath(dataDir, src.stored_name)));
    const id = newId();
    try {
      db.prepare(
        "INSERT INTO candidates (id, job_id, label, original_name, stored_name, file_type, file_size, cv_text, text_truncated, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      ).run(id, job.id, src.label, src.original_name, stored, src.file_type, src.file_size, src.cv_text, src.text_truncated, src.created_at);
    } catch (err) {
      removeUpload(dataDir, stored);
      throw err;
    }
    logSecurityEvent(db, "cv_copied", ctx(req, res), { candidateId: id, fromCandidateId: src.id, jobId: job.id });
    res.status(201).json({ id });
  });

  // A job description or requirements list as a file: its text fills the posting, its bullet points
  // are offered as criteria. The file itself is read in memory and not kept.
  r.post("/jobs/:jobId/requirements-file", uploadLimit, async (req, res) => {
    const db = getDb();
    getJob(db, idParam(req, "jobId"));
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
    const c = getCandidate(db, idParam(req, "candidateId"));
    const assessments = (db.prepare("SELECT * FROM assessments WHERE candidate_id = ? ORDER BY created_at DESC LIMIT 50").all(c.id) as unknown as AssessmentRow[]).map(assessmentSummary);
    res.json({
      id: c.id,
      jobId: c.job_id,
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
    const c = getCandidate(db, idParam(req, "candidateId"));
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

  r.delete("/candidates/:candidateId", (req, res) => {
    const db = getDb();
    const c = getCandidate(db, idParam(req, "candidateId"));
    tx(db, () => {
      db.prepare("DELETE FROM candidates WHERE id = ?").run(c.id);
    });
    removeUpload(dataDir, c.stored_name);
    logSecurityEvent(db, "delete", ctx(req, res), { what: "candidate", candidateId: c.id });
    res.json({ ok: true });
  });

  // ---- Assessments

  // A local model (Ollama on the server's CPU) can need minutes: longer than browsers and proxies wait
  // for one request. Those assessments run in the background, one at a time, and the page asks
  // GET /candidates/:id/assess-status until it's done.
  const assess = async (db: DB, ai: ReturnType<AiFactory>, c: ReturnType<typeof getCandidate>, log: ReturnType<typeof ctx>) => {
    const criteria = getCriteria(db, c.job_id);
    const result = await runAssessment(ai, criteria, c.cv_text, c.text_truncated === 1);
    const id = newId();
    db.prepare(
      `INSERT INTO assessments (id, candidate_id, job_id, created_at, model, criteria_snapshot, result_json, ai_score, ai_confidence, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ai_draft')`,
    ).run(id, c.id, c.job_id, Date.now(), ai.model, JSON.stringify(criteria), JSON.stringify(result), result.score, result.confidence);
    logSecurityEvent(db, "ai_assessment", log, { assessmentId: id, candidateId: c.id, model: ai.model, criteria: criteria.length, score: result.score, ...result.diagnostics });
    if (result.confidenceBreakdown.injectionCap) logSecurityEvent(db, "ai_injection_suspected", log, { assessmentId: id, candidateId: c.id });
    return id;
  };

  r.post("/candidates/:candidateId/assess", aiLimit, async (req, res) => {
    const db = getDb();
    const c = getCandidate(db, idParam(req, "candidateId"));
    const ai = aiFactory(db);
    if (!ai.local) return res.status(201).json({ id: await assess(db, ai, c, ctx(req, res)) });
    const busy = runningLocal();
    if (busy) throw new HttpError(409, "conflict", busy.candidateId === c.id ? "This CV is already being assessed. The result opens when it's done." : `The local model is still busy with "${busy.label}". Try again when it's done.`);
    const run: { status: "running" | "done" | "failed"; id?: string; error?: string; startedAt: number; label: string; jobId: string } = { status: "running", startedAt: Date.now(), label: c.label, jobId: c.job_id };
    localRuns.set(c.id, run);
    const log = ctx(req, res);
    assess(db, ai, c, log).then(
      (id) => { run.status = "done"; run.id = id; },
      (e) => { run.status = "failed"; run.error = e instanceof HttpError ? e.message : "The assessment failed."; },
    );
    res.status(202).json({ pending: true });
  });

  r.get("/candidates/:candidateId/assess-status", (req, res) => {
    const c = getCandidate(getDb(), idParam(req, "candidateId"));
    const run = localRuns.get(c.id);
    res.json(run ? { status: run.status, id: run.id ?? null, error: run.error ?? null, seconds: Math.round((Date.now() - run.startedAt) / 1000) } : { status: "none" });
  });

  r.get("/assessments/:assessmentId", (req, res) => {
    const db = getDb();
    const a = db.prepare("SELECT * FROM assessments WHERE id = ?").get(idParam(req, "assessmentId")) as AssessmentRow | undefined;
    if (!a) throw notFound();
    const c = getCandidate(db, a.candidate_id);
    const job = getJob(db, a.job_id);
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
    const a = db.prepare("SELECT * FROM assessments WHERE id = ?").get(idParam(req, "assessmentId")) as AssessmentRow | undefined;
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

  // ---- Improve: keyword check (no AI), CV tips and interview preparation (AI), for your own CV

  const KINDS = ["tips", "interview"] as const;
  type Kind = (typeof KINDS)[number];
  const kindParam = (v: unknown): Kind => {
    if (typeof v !== "string" || !(KINDS as readonly string[]).includes(v)) throw notFound();
    return v as Kind;
  };
  /** Requirements the latest assessment didn't find clearly in the CV (rating below 3). */
  const weakIds = (db: DB, candidateId: string): string[] => {
    const a = latestAssessment(db, candidateId);
    if (!a) return [];
    const result = JSON.parse(a.result_json) as AssessmentResult;
    return result.criteria.filter((c) => c.rating < 3).map((c) => c.id);
  };
  const insights = (db: DB, candidateId: string) => {
    const rows = db.prepare("SELECT kind, created_at, model, result_json FROM cv_insights WHERE candidate_id = ?").all(candidateId) as { kind: Kind; created_at: number; model: string; result_json: string }[];
    const out: Record<string, unknown> = { tips: null, interview: null };
    for (const row of rows) out[row.kind] = { createdAt: row.created_at, model: row.model, result: JSON.parse(row.result_json) };
    return out;
  };
  const makeHelp = async (db: DB, ai: ReturnType<AiFactory>, c: CandidateRow, kind: Kind, log: ReturnType<typeof ctx>) => {
    const job = getJob(db, c.job_id);
    const criteria = getCriteria(db, job.id);
    const weak = weakIds(db, c.id);
    const result = kind === "tips" ? await cvTips(ai, criteria, job.posting_text, c.cv_text, weak) : await interviewPrep(ai, criteria, job.posting_text, c.cv_text, weak);
    db.prepare(
      `INSERT INTO cv_insights (candidate_id, kind, created_at, model, result_json) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (candidate_id, kind) DO UPDATE SET created_at = excluded.created_at, model = excluded.model, result_json = excluded.result_json`,
    ).run(c.id, kind, Date.now(), ai.model, JSON.stringify(result));
    logSecurityEvent(db, "cv_help", log, { candidateId: c.id, kind, model: ai.model });
  };

  r.get("/candidates/:candidateId/improve", (req, res) => {
    const db = getDb();
    const c = getCandidate(db, idParam(req, "candidateId"));
    const job = getJob(db, c.job_id);
    const criteria = getCriteria(db, job.id);
    const latest = latestAssessment(db, c.id);
    const status: Record<string, unknown> = {};
    for (const k of KINDS) {
      const run = helpRuns.get(`${c.id}:${k}`);
      status[k] = run ? { status: run.status, error: run.error ?? null, seconds: Math.round((Date.now() - run.startedAt) / 1000) } : { status: "none" };
    }
    res.json({
      candidate: { id: c.id, label: c.label, fileName: c.original_name },
      job: { id: job.id, title: job.title },
      keywords: keywordCheck(job.posting_text, criteria, c.cv_text),
      latest: assessmentSummary(latest),
      insights: insights(db, c.id),
      status,
      localBusy: runningLocal(),
    });
  });

  r.post("/candidates/:candidateId/improve/:kind", aiLimit, async (req, res) => {
    const db = getDb();
    const c = getCandidate(db, idParam(req, "candidateId"));
    const kind = kindParam(req.params.kind);
    const ai = aiFactory(db);
    const log = ctx(req, res);
    if (!ai.local) {
      await makeHelp(db, ai, c, kind, log);
      return res.status(201).json({ ok: true });
    }
    const busy = runningLocal();
    if (busy) throw new HttpError(409, "conflict", `The local model is still busy with "${busy.label}". Try again when it's done.`);
    const run: { status: "running" | "done" | "failed"; error?: string; startedAt: number; label: string; jobId: string } = { status: "running", startedAt: Date.now(), label: c.label, jobId: c.job_id };
    helpRuns.set(`${c.id}:${kind}`, run);
    makeHelp(db, ai, c, kind, log).then(
      () => { run.status = "done"; },
      (e) => { run.status = "failed"; run.error = e instanceof HttpError ? e.message : "The AI could not finish. Please try again."; },
    );
    res.status(202).json({ pending: true });
  });

  return r;
}
