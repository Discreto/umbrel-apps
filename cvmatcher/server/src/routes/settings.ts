import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import { z } from "zod";
import { tx, type DB } from "../db.js";
import { ALLOWED_MODELS, AnthropicClient } from "../ai/client.js";
import { ctx } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { rateLimit } from "../security/ratelimit.js";
import { requireRecentAuth } from "../security/auth.js";
import { readSettings, removeApiKey, saveApiKey, saveModel, saveRetention } from "../settings.js";
import { pagination, parseBody } from "../validation.js";
import { safePath } from "../security/uploads.js";

export function settingsRouter(getDb: () => DB, dataDir: string, settingsKey: Buffer, aiBaseUrl: string): Router {
  const r = Router();
  const testLimit = rateLimit("ai-test", 10, 60 * 60_000);

  r.get("/settings", (req, res) => {
    res.json({ ...readSettings(getDb()), allowedModels: ALLOWED_MODELS });
  });

  r.put("/settings/ai", requireRecentAuth, (req, res) => {
    const db = getDb();
    const body = parseBody(
      z
        .object({
          apiKey: z
            .string()
            .trim()
            .min(20)
            .max(300)
            .regex(/^[A-Za-z0-9_-]+$/, "That doesn't look like an API key.")
            .optional(),
          model: z.enum(ALLOWED_MODELS),
        })
        .strict(),
      req.body,
    );
    if (body.apiKey) saveApiKey(db, settingsKey, body.apiKey);
    saveModel(db, body.model);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: [body.apiKey ? "ai_api_key" : null, "ai_model"].filter(Boolean) });
    res.json({ ok: true, ...readSettings(db) });
  });

  r.delete("/settings/ai-key", requireRecentAuth, (req, res) => {
    const db = getDb();
    removeApiKey(db);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["ai_api_key_removed"] });
    res.json({ ok: true });
  });

  // Checks a key before saving it, with a tiny request.
  r.post("/settings/ai/test", testLimit, async (req, res) => {
    const body = parseBody(
      z.object({ apiKey: z.string().trim().min(20).max(300).regex(/^[A-Za-z0-9_-]+$/), model: z.enum(ALLOWED_MODELS) }).strict(),
      req.body,
    );
    const client = new AnthropicClient(body.apiKey, body.model, aiBaseUrl);
    await client.callTool({
      system: "Reply by calling the tool.",
      user: "Say ok.",
      tool: { name: "ok", description: "Confirm", input_schema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] } },
      maxTokens: 50,
    });
    res.json({ ok: true });
  });

  r.put("/settings/retention", requireRecentAuth, (req, res) => {
    const db = getDb();
    const { days } = parseBody(z.object({ days: z.number().int().min(0).max(3650) }).strict(), req.body);
    saveRetention(db, days);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["retention_days"], days });
    res.json({ ok: true, ...readSettings(db) });
  });

  r.get("/security/events", (req, res) => {
    const { limit, offset } = pagination(req);
    const rows = getDb()
      .prepare("SELECT ts, event, ip, request_id, detail FROM security_events ORDER BY id DESC LIMIT ? OFFSET ?")
      .all(limit, offset) as { ts: number; event: string; ip: string; request_id: string; detail: string }[];
    res.json({ events: rows.map((e) => ({ ts: e.ts, event: e.event, ip: e.ip, requestId: e.request_id, detail: JSON.parse(e.detail) })) });
  });

  // Everything the app holds about candidates, as JSON (personal data portability).
  r.get("/export/all", rateLimit("export-all", 5, 10 * 60_000), requireRecentAuth, (req, res) => {
    const db = getDb();
    const data = {
      exportedAt: new Date().toISOString(),
      note: "AI scores are drafts. Only entries with status 'signed_off' carry a human decision.",
      jobs: db.prepare("SELECT id, title, posting_text, created_at, updated_at FROM jobs").all(),
      criteria: db.prepare("SELECT id, job_id, position, text, weight, must_have FROM criteria").all(),
      candidates: db.prepare("SELECT id, job_id, label, original_name, file_type, file_size, cv_text, created_at FROM candidates").all(),
      assessments: db
        .prepare(
          "SELECT id, candidate_id, job_id, created_at, model, result_json, ai_score, ai_confidence, status, final_score, decision, review_notes, override_reason, reviewed_by, reviewed_at FROM assessments",
        )
        .all(),
      jobFeedMatches: db
        .prepare("SELECT m.candidate_id, m.score, m.confidence, m.result_json, m.model, m.created_at, p.source, p.title, p.company, p.location, p.url FROM posting_matches m JOIN job_postings p ON p.id = m.posting_id")
        .all(),
    };
    logSecurityEvent(db, "export", ctx(req, res), { what: "all" });
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="cv-matcher-export.json"');
    res.send(JSON.stringify(data, null, 2));
  });

  r.post("/data/delete-all", requireRecentAuth, (req, res) => {
    const db = getDb();
    parseBody(z.object({ confirm: z.literal("DELETE") }).strict(), req.body);
    tx(db, () => {
      db.exec("DELETE FROM posting_matches; DELETE FROM job_postings; DELETE FROM assessments; DELETE FROM candidates; DELETE FROM criteria; DELETE FROM jobs;");
    });
    const dir = safePath(dataDir, "uploads");
    if (fs.existsSync(dir)) {
      for (const f of fs.readdirSync(dir)) {
        if (/^[0-9a-f]{32}\.bin$/.test(f)) fs.unlinkSync(path.join(dir, f));
      }
    }
    logSecurityEvent(db, "delete_all", ctx(req, res));
    res.json({ ok: true });
  });

  return r;
}
