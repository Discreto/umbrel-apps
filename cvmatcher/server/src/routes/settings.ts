import { Router } from "express";
import { z } from "zod";
import { tx, type DB } from "../db.js";
import { ALLOWED_MODELS, AnthropicClient } from "../ai/client.js";
import { ctx, HttpError } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { rateLimit } from "../security/ratelimit.js";
import { isAdmin, requireAdmin, requireRecentAuth } from "../security/auth.js";
import { readSettings, refuseWhenManaged, removeApiKey, saveApiKey, saveModel, saveOllama, useAnthropic } from "../settings.js";
import { checkOllamaUrl, listOllamaModels, OLLAMA_MODEL_RE, pullState, startOllamaPull, SUGGESTED_OLLAMA_MODELS } from "../ai/ollama.js";
import { myKeysState, sharedHint, type MyKeysLink } from "../mykeys/client.js";
import { pagination, parseBody } from "../validation.js";
import { cleanPublicAddress, readPublicAddress, savePublicAddress } from "../security/public-address.js";
import { removeUpload } from "../security/uploads.js";
import { checkNtfyServer, DEFAULT_NTFY, readNotify, saveNotify, sendNote, TOPIC_RE } from "../notify.js";
import { notifyFetch } from "../jobs/notes.js";
import { readJobSettings, saveSourceKey } from "../jobs/feed.js";

export function settingsRouter(getDb: () => DB, dataDir: string, settingsKey: Buffer, aiBaseUrl: string, link?: MyKeysLink): Router {
  const r = Router();
  const testLimit = rateLimit("ai-test", 10, 60 * 60_000);

  r.get("/settings", (req, res) => {
    res.json({ ...readSettings(getDb()), allowedModels: ALLOWED_MODELS, suggestedOllamaModels: SUGGESTED_OLLAMA_MODELS });
  });

  r.put("/settings/ai", requireAdmin(getDb), requireRecentAuth, (req, res) => {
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

  r.delete("/settings/ai-key", requireAdmin(getDb), requireRecentAuth, (req, res) => {
    const db = getDb();
    removeApiKey(db);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["ai_api_key_removed"] });
    res.json({ ok: true });
  });

  // ---- APIs (Settings → APIs): every outside service's key in one place. Admins only, password confirmed for
  // changes [A01-1, A06-4]. Only the ids below exist (404 otherwise); a key never leaves the server [L-03].
  const API_IDS = ["anthropic", "fantastic"] as const;
  const apisView = (db: DB) => {
    const ai = readSettings(db);
    const shared = (id: string) => (sharedHint(db, id) !== null ? { shared: true } : {});
    return { apis: { anthropic: { keySet: ai.aiKeySet, keyHint: ai.aiKeyHint ?? "", ...shared("anthropic") }, fantastic: { keySet: readJobSettings(db).fantasticKeySet, keyHint: sharedHint(db, "fantastic") ?? "", ...shared("fantastic") } }, myKeys: myKeysState(db) };
  };
  const apiId = (raw: string) => {
    if (!(API_IDS as readonly string[]).includes(raw)) throw new HttpError(404, "not_found", "This app can't use that API.");
    return raw as (typeof API_IDS)[number];
  };
  r.get("/settings/apis", requireAdmin(getDb), async (_req, res) => { await link?.sync(); res.json(apisView(getDb())); });   // asks MyKeys first, so a key added there a moment ago is here
  /** Adding a key doesn't change which AI is used (that stays under AI provider). An Anthropic key is tried first. */
  r.put("/settings/apis/:id", requireAdmin(getDb), requireRecentAuth, testLimit, async (req, res) => {
    const db = getDb(), id = apiId(String(req.params.id));
    refuseWhenManaged(db);   // before the key is tried
    if (id === "anthropic") {
      const b = parseBody(z.object({ key: z.string().trim().min(20).max(300).regex(/^[A-Za-z0-9_-]+$/, "That doesn't look like an API key.") }).strict(), req.body);
      const client = new AnthropicClient(b.key, readSettings(db).model, aiBaseUrl);
      await client.callTool({
        system: "Reply by calling the tool.", user: "Say ok.", maxTokens: 50,
        tool: { name: "ok", description: "Confirm", input_schema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] } },
      });
      saveApiKey(db, settingsKey, b.key);
      logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["ai_api_key"], api: id });
    } else {
      const b = parseBody(z.object({ key: z.string().trim().regex(/^[A-Za-z0-9_-]{16,200}$/, "The fantastic.jobs key is letters, digits and underscores (it starts with zpka_).") }).strict(), req.body);
      saveSourceKey(db, settingsKey, "fantastic_key", b.key);
      logSecurityEvent(db, "settings_change", ctx(req, res), { what: "job site keys", api: id });
    }
    res.json(apisView(db));
  });
  r.delete("/settings/apis/:id", requireAdmin(getDb), requireRecentAuth, (req, res) => {
    const db = getDb(), id = apiId(String(req.params.id));
    if (id === "anthropic") removeApiKey(db); else saveSourceKey(db, settingsKey, "fantastic_key", null);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: [id === "anthropic" ? "ai_api_key_removed" : "fantastic_key"], api: id, removed: true });
    res.json(apisView(db));
  });

  // Checks a key before saving it, with a tiny request.
  r.post("/settings/ai/test", requireAdmin(getDb), testLimit, async (req, res) => {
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

  // The AI (key, model, local server) is one for the whole app, so only admins change it.
  // ---- Local AI (Ollama). The address is the owner's own local server [A01-4: see checkOllamaUrl].
  const ollamaUrlField = z.string().trim().min(8).max(300);
  const ollamaModelField = z.string().trim().regex(OLLAMA_MODEL_RE, "Unknown model name.");

  // Connects to Ollama and lists the models already downloaded there.
  r.post("/settings/ollama/models", requireAdmin(getDb), testLimit, async (req, res) => {
    const body = parseBody(z.object({ url: ollamaUrlField }).strict(), req.body);
    const url = await checkOllamaUrl(body.url);
    res.json({ url, models: await listOllamaModels(url) });
  });

  // Downloads a model into Ollama in the background; GET shows the progress.
  r.post("/settings/ollama/pull", requireAdmin(getDb), requireRecentAuth, rateLimit("ollama-pull", 10, 60 * 60_000), async (req, res) => {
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
  r.put("/settings/ai/ollama", requireAdmin(getDb), requireRecentAuth, async (req, res) => {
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
  // ---- phone notifications when the job feed finds a match: ntfy, per person
  r.get("/settings/notifications", (_req, res) => { res.json(readNotify(getDb(), res.locals.userId as string)); });
  /** Where notifications go decides who reads them: needs the password again. */
  r.put("/settings/notifications", requireRecentAuth, async (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({
      ntfyServer: z.string().max(300),
      ntfyTopic: z.string().trim().max(64).refine((t) => t === "" || TOPIC_RE.test(t), "Topics use letters, digits, - and _ only (up to 64)."),
      ntfyToken: z.string().trim().regex(/^tk_[A-Za-z0-9]{10,100}$/, "ntfy access tokens start with tk_.").nullable().optional(),
      lang: z.enum(["en", "pt"]),
    }).strict(), req.body);
    const server = await checkNtfyServer(b.ntfyServer || DEFAULT_NTFY);
    saveNotify(db, settingsKey, res.locals.userId as string, { ntfyServer: server, ntfyTopic: b.ntfyTopic, lang: b.lang, ntfyToken: b.ntfyToken });
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["notifications", ...(b.ntfyToken !== undefined ? ["ntfy_token"] : [])] });
    res.json(readNotify(db, res.locals.userId as string));
  });
  r.post("/settings/notifications/test", rateLimit("notify-test", 10, 10 * 60_000), async (_req, res) => {
    const owner = res.locals.userId as string;
    const db = getDb();
    const pt = readNotify(db, owner).lang === "pt";
    const n = await sendNote(db, settingsKey, owner, { title: "CV Matcher", message: pt ? "As notificações funcionam. Vai recebê-las quando o feed de vagas encontrar uma correspondência para um dos seus CVs." : "Notifications work. You'll get them when the job feed finds a match for one of your CVs.", tags: ["briefcase"] }, notifyFetch(), true);
    res.json({ sent: n });
  });

  r.put("/settings/public-address", requireAdmin(getDb), requireRecentAuth, (req, res) => {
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
    // admins see everyone's sign-in activity; everyone else sees their own [A01-2]
    const mine = isAdmin(res) ? null : (res.locals.userId as string);
    const rows = getDb()
      .prepare("SELECT ts, event, ip, request_id, detail FROM security_events WHERE (? IS NULL OR user_id = ?) ORDER BY id DESC LIMIT ? OFFSET ?")
      .all(mine, mine, limit, offset) as { ts: number; event: string; ip: string; request_id: string; detail: string }[];
    res.json({ events: rows.map((e) => ({ ts: e.ts, event: e.event, ip: e.ip, requestId: e.request_id, detail: JSON.parse(e.detail) })) });
  });

  // Everything the app holds about you, as JSON (personal data portability). Only your own jobs and CVs.
  r.get("/export/all", rateLimit("export-all", 5, 10 * 60_000), requireRecentAuth, (req, res) => {
    const db = getDb();
    const me = String(res.locals.userId);
    const data = {
      exportedAt: new Date().toISOString(),
      note: "AI scores are suggestions; ratings marked setByYou were set by you.",
      jobs: db.prepare("SELECT id, title, posting_text, created_at, updated_at FROM jobs WHERE owner_id = ?").all(me),
      criteria: db.prepare("SELECT c.id, c.job_id, c.position, c.text, c.weight, c.must_have FROM criteria c JOIN jobs j ON j.id = c.job_id WHERE j.owner_id = ?").all(me),
      cvs: db.prepare("SELECT id, label, original_name, file_type, file_size, cv_text, created_at FROM candidates WHERE owner_id = ?").all(me),
      assessments: db
        .prepare(
          "SELECT a.id, a.candidate_id, a.job_id, a.created_at, a.model, a.result_json, a.ai_score, a.ai_confidence FROM assessments a JOIN jobs j ON j.id = a.job_id WHERE j.owner_id = ?",
        )
        .all(me),
      jobFeedMatches: db
        .prepare("SELECT m.candidate_id, m.score, m.confidence, m.result_json, m.model, m.created_at, p.source, p.title, p.company, p.location, p.url FROM posting_matches m JOIN job_postings p ON p.id = m.posting_id JOIN candidates c ON c.id = m.candidate_id WHERE c.owner_id = ?")
        .all(me),
      cvHelp: db.prepare("SELECT i.candidate_id, i.job_id, i.kind, i.created_at, i.model, i.result_json FROM cv_insights i JOIN jobs j ON j.id = i.job_id WHERE j.owner_id = ?").all(me),
    };
    logSecurityEvent(db, "export", ctx(req, res), { what: "all" });
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="cv-matcher-export.json"');
    res.send(JSON.stringify(data, null, 2));
  });

  // Deletes your own jobs and CVs (their assessments, CV help and feed matches go with them) and your CV
  // files. Other people's data and the shared job feed postings stay.
  r.post("/data/delete-all", requireRecentAuth, (req, res) => {
    const db = getDb();
    const me = String(res.locals.userId);
    parseBody(z.object({ confirm: z.literal("DELETE") }).strict(), req.body);
    const files = (db.prepare("SELECT stored_name FROM candidates WHERE owner_id = ?").all(me) as { stored_name: string }[]).map((r) => r.stored_name);
    tx(db, () => {
      db.prepare("DELETE FROM candidates WHERE owner_id = ?").run(me);
      db.prepare("DELETE FROM jobs WHERE owner_id = ?").run(me);
    });
    for (const f of files) removeUpload(dataDir, f);
    logSecurityEvent(db, "delete_all", ctx(req, res));
    res.json({ ok: true });
  });

  return r;
}
