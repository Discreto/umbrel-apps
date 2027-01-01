/** Settings → AI and → APIs: which AI answers, and its key. Admins only; changes also need a recent password [A01-2]. */
import { Router } from "express";
import { z } from "zod";
import type { DB } from "../db.js";
import { API_IDS, apiStatus, ask, checkOllamaUrl, CLAUDE_MODELS, DEFAULT_OLLAMA_URL, GEMINI_MODELS, GEMINI_MODEL_RE, KEY_HINT, keyFits, OLLAMA_MODELS, OLLAMA_MODEL_RE, ollamaModels, PROVIDERS, pullModel, pullStatus, readAi, saveAi, saveApiKey, type AiFetch, type ApiId } from "../ai.js";
import { longFetch } from "../ai/long-fetch.js";
import { myKeysState, type MyKeysLink } from "../mykeys/client.js";
import { requireAdmin, requireRecentAuth } from "../security/auth.js";
import { ctx, HttpError, notFound } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { rateLimit } from "../security/ratelimit.js";
import { parseBody } from "../validation.js";

const model = z.string().max(130).regex(OLLAMA_MODEL_RE, "That isn't a model name.");
const aiSchema = z.object({ provider: z.enum(PROVIDERS), geminiModel: z.string().max(70).regex(GEMINI_MODEL_RE, "That isn't a Gemini model name."), claudeModel: z.enum(CLAUDE_MODELS), ollamaUrl: z.string().max(300), ollamaModel: model }).strict();

export function aiSettingsRouter(getDb: () => DB, settingsKey: Buffer, fetcher: AiFetch = longFetch, link?: MyKeysLink): Router {
  const r = Router(), admin = requireAdmin(getDb);
  const view = (db: DB) => ({ ...readAi(db), defaultOllamaUrl: DEFAULT_OLLAMA_URL, geminiModels: GEMINI_MODELS, claudeModels: CLAUDE_MODELS, ollamaModels: OLLAMA_MODELS, pulls: pullStatus() });

  r.get("/settings/ai", admin, (_req, res) => { res.json(view(getDb())); });
  r.put("/settings/ai", admin, requireRecentAuth, async (req, res) => {
    const db = getDb(), b = parseBody(aiSchema, req.body);
    // checked when it changes, so an Ollama that is switched off doesn't stop someone from choosing Gemini
    const ollamaUrl = b.ollamaUrl === readAi(db).ollamaUrl || b.ollamaUrl === DEFAULT_OLLAMA_URL ? b.ollamaUrl : await checkOllamaUrl(b.ollamaUrl);
    saveAi(db, { ...b, ollamaUrl });
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["ai_provider", "ai_model", "ollama_url"], provider: b.provider });
    res.json(view(db));
  });
  r.get("/settings/ai/models", admin, async (_req, res) => { res.json({ models: await ollamaModels(getDb(), fetcher) }); });
  r.post("/settings/ai/pull", admin, requireRecentAuth, async (req, res) => {
    const b = parseBody(z.object({ model }).strict(), req.body);
    await pullModel(getDb(), b.model, fetcher);
    res.status(202).json({ pulls: pullStatus() });
  });
  // one small question, to see that the key and the model work (Gemini and Claude answer within seconds)
  r.post("/settings/ai/test", admin, rateLimit("ai-test", 10, 5 * 60_000), async (_req, res) => {
    if (readAi(getDb()).provider === "ollama") { await ollamaModels(getDb(), fetcher); res.json({ ok: true }); return; }
    await ask(getDb(), settingsKey, { system: "Answer with one word.", prompt: "Say hello in Dutch.", shape: { type: "object", properties: { word: { type: "string" } }, required: ["word"] }, maxTokens: 100 }, "test", fetcher);
    res.json({ ok: true });
  });

  const idOf = (v: unknown): ApiId => { const id = API_IDS.find((x) => x === v); if (!id) throw notFound(); return id; };
  const keys = (db: DB) => ({ apis: apiStatus(db, settingsKey), myKeys: myKeysState(db) });
  // asks MyKeys first, so a key added there a moment ago is here when this page opens
  r.get("/settings/apis", admin, async (_req, res) => { await link?.sync(); res.json(keys(getDb())); });
  r.put("/settings/apis/:id", admin, requireRecentAuth, (req, res) => {
    const db = getDb(), id = idOf(req.params.id), b = parseBody(z.object({ key: z.string().trim().max(400) }).strict(), req.body);
    if (!keyFits(id, b.key)) throw new HttpError(400, "bad_request", KEY_HINT[id]);
    saveApiKey(db, settingsKey, id, b.key);
    // the first key says which AI is wanted, so there is nothing more to choose
    if (readAi(db).provider === "none") saveAi(db, { ...readAi(db), provider: id });
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: [`${id}_key`] });
    res.json(keys(db));
  });
  r.delete("/settings/apis/:id", admin, requireRecentAuth, (req, res) => {
    const db = getDb(), id = idOf(req.params.id);
    saveApiKey(db, settingsKey, id, null);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: [`${id}_key`], removed: true });
    res.json(keys(db));
  });
  return r;
}
