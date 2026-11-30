import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import { z } from "zod";
import { tx, type DB } from "../db.js";
import { ALLOWED_MODELS, AnthropicClient } from "../ai/client.js";
import { ctx, HttpError } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { rateLimit } from "../security/ratelimit.js";
import { requireRecentAuth } from "../security/auth.js";
import { readSettings, removeApiKey, saveApiKey, saveModel, saveOllama, useAnthropic } from "../settings.js";
import { checkOllamaUrl, listOllamaModels, OLLAMA_MODEL_RE, pullState, startOllamaPull, SUGGESTED_OLLAMA_MODELS } from "../ai/ollama.js";
import { pagination, parseBody } from "../validation.js";
import { cleanPublicAddress, readPublicAddress, savePublicAddress } from "../security/public-address.js";
import { safePath } from "../security/uploads.js";

export function settingsRouter(getDb: () => DB, dataDir: string, settingsKey: Buffer, aiBaseUrl: string): Router {
  const r = Router();
  const testLimit = rateLimit("ai-test", 10, 60 * 60_000);

  r.get("/settings", (req, res) => {
    res.json({ ...readSettings(getDb()), allowedModels: ALLOWED_MODELS, suggestedOllamaModels: SUGGESTED_OLLAMA_MODELS });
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
    useAnthropic(db);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: [body.apiKey ? "ai_api_key" : null, "ai_model", "ai_provider"].filter(Boolean), provider: "anthropic" });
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

  // ---- Local AI (Ollama). The address is the owner's own local server [A01-4: see checkOllamaUrl].
  const ollamaUrlField = z.string().trim().min(8).max(300);
  const ollamaModelField = z.string().trim().regex(OLLAMA_MODEL_RE, "Unknown model name.");

  // Connects to Ollama and lists the models already downloaded there.
  r.post("/settings/ollama/models", testLimit, async (req, res) => {
    const body = parseBody(z.object({ url: ollamaUrlField }).strict(), req.body);
    const url = await checkOllamaUrl(body.url);
    res.json({ url, models: await listOllamaModels(url) });
  });

  // Downloads a model into Ollama in the background; GET shows the progress.
  r.post("/settings/ollama/pull", requireRecentAuth, rateLimit("ollama-pull", 10, 60 * 60_000), async (req, res) => {
    const body = parseBody(z.object({ url: ollamaUrlField, model: ollamaModelField }).strict(), req.body);
    const url = await checkOllamaUrl(body.url);
    const state = startOllamaPull(url, body.model);
    logSecurityEvent(getDb(), "settings_change", ctx(req, res), { settingKeys: ["ollama_model_download"], model: body.model });
    res.status(202).json(state);
  });
  r.get("/settings/ollama/pull", (req, res) => {
    res.json({ pull: pullState() });
  });

  // Switches assessments to the local model. The model must already be downloaded.
  r.put("/settings/ai/ollama", requireRecentAuth, async (req, res) => {
    const db = getDb();
    const body = parseBody(z.object({ url: ollamaUrlField, model: ollamaModelField, useGpu: z.boolean().optional() }).strict(), req.body);
    const url = await checkOllamaUrl(body.url);
    const models = await listOllamaModels(url);
    if (!models.some((m) => m.name === body.model)) throw new HttpError(400, "bad_request", `"${body.model}" isn't downloaded in Ollama yet. Download it first.`);
    saveOllama(db, url, body.model, body.useGpu ?? false);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["ai_provider", "ollama_url", "ollama_model", "ollama_use_gpu"], provider: "ollama", model: body.model, useGpu: body.useGpu ?? false });
    res.json({ ok: true, ...readSettings(db) });
  });

  // The address the app is published at (e.g. a Cloudflare tunnel), and whether local opens go there.
  r.get("/settings/public-address", (_req, res) => {
    res.json(readPublicAddress(getDb()));
  });
  r.put("/settings/public-address", requireRecentAuth, (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({ url: z.string().max(300), redirect: z.boolean() }).strict(), req.body);
    const url = cleanPublicAddress(b.url);
    if (url === null) throw new HttpError(400, "bad_request", "Enter an https address like https://app.example.com (no path).");
    savePublicAddress(db, url, b.redirect);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["public_address", "public_address_redirect"], redirect: !!url && b.redirect });
    res.json(readPublicAddress(db));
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
      note: "AI scores are suggestions; ratings marked setByYou were set by you.",
      jobs: db.prepare("SELECT id, title, posting_text, created_at, updated_at FROM jobs").all(),
      criteria: db.prepare("SELECT id, job_id, position, text, weight, must_have FROM criteria").all(),
      cvs: db.prepare("SELECT id, label, original_name, file_type, file_size, cv_text, created_at FROM candidates").all(),
      assessments: db
        .prepare(
          "SELECT id, candidate_id, job_id, created_at, model, result_json, ai_score, ai_confidence FROM assessments",
        )
        .all(),
      jobFeedMatches: db
        .prepare("SELECT m.candidate_id, m.score, m.confidence, m.result_json, m.model, m.created_at, p.source, p.title, p.company, p.location, p.url FROM posting_matches m JOIN job_postings p ON p.id = m.posting_id")
        .all(),
      cvHelp: db.prepare("SELECT candidate_id, job_id, kind, created_at, model, result_json FROM cv_insights").all(),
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
      db.exec("DELETE FROM cv_insights; DELETE FROM posting_matches; DELETE FROM job_postings; DELETE FROM assessments; DELETE FROM candidates; DELETE FROM criteria; DELETE FROM jobs;");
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
