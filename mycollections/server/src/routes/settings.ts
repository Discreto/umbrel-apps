import { Router } from "express";
import { z } from "zod";
import { getSetting, setSetting, tx, type DB } from "../db.js";
import { ctx, HttpError } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { rateLimit } from "../security/ratelimit.js";
import { isAdmin, requireAdmin, requireRecentAuth } from "../security/auth.js";
import { pagination, parseBody } from "../validation.js";
import { cleanPublicAddress, readPublicAddress, savePublicAddress } from "../security/public-address.js";
import fs from "node:fs";
import path from "node:path";
import { photoFiles } from "../photos/files.js";
import { readSearch, saveSearch, SEARCH_PROVIDERS, webSearch } from "../ai/research/search.js";
import { API_IDS, API_KEYS, apiKey, keyFits, readApis, refuseWhenManaged, saveApiKey, type ApiId } from "../apis.js";
import { myKeysState, type MyKeysLink } from "../mykeys/client.js";
import { AI_PROVIDERS, checkOllamaUrl, CLAUDE_MODELS, DEFAULT_OLLAMA_URL, OLLAMA_MODEL_RE, ollamaModels, pullModel, pullStatus, readAi, saveAi, TEXT_MODELS, VISION_MODELS, type AiFetch } from "../ai.js";
import { groundedPaused, resetGroundPause } from "../ai/chat.js";
import { ollamaRoute } from "../ai/queue.js";
import { longFetch } from "../ai/long-fetch.js";
import { checkLensKey, checkSerpKey } from "../ai/research/lens.js";
import { checkGeminiKey, GEMINI_MODEL_RE, GEMINI_MODELS } from "../ai/gemini.js";
import { capsSchema, readRefusal, readUsage, saveCaps, saveRefusal } from "../ai/usage.js";

/** A new Gemini key or model (1.25.1): what Google refused before says nothing about it, so it may be asked at once. */
export const googleAnew = (db: DB) => { resetGroundPause(); saveRefusal(db, null); };

export function settingsRouter(getDb: () => DB, dataDir: string, settingsKey: Buffer, aiFetch?: AiFetch, link?: MyKeysLink): Router {
  const r = Router();
  // 1.2.1, once: a search key saved under APIs in 1.2.0 didn't choose that service, so research stayed off. Choose
  // the first search API with a key when none is chosen (idempotent, restart-safe: a flag marks it done) [U-11].
  {
    const db = getDb();
    if (!getSetting(db, "search_auto_v1")) {
      const s = readSearch(db, settingsKey);
      if (s.provider === "none" && s.ready.length) saveSearch(db, settingsKey, { provider: s.ready[0]! });
      setSetting(db, "search_auto_v1", "1");
    }
  }

  // ---- AI: who writes the suggested descriptions
  r.get("/settings/ai", async (_req, res) => {
    const ai = readAi(getDb(), settingsKey);
    // whether Ollama calls go through the shared AI Queue app (ai/queue.ts)
    const queue = ai.provider === "ollama" && (await ollamaRoute(ai.ollamaUrl, DEFAULT_OLLAMA_URL, { model: ai.ollamaModel }, aiFetch ?? longFetch)).queued;
    res.json({ ...ai, queue, confirmReading: getSetting(getDb(), "confirm_reading")?.value === "1", visionModels: VISION_MODELS, textModels: TEXT_MODELS, claudeModels: CLAUDE_MODELS, geminiModels: GEMINI_MODELS, pulls: pullStatus(), geminiUsage: readUsage(getDb()), /** 1.25.0: Google asked to slow down: when it can be searched again (ms), else null */ googlePausedUntil: groundedPaused()?.until ?? null, /** 1.25.1: Google's last refusal of a search */ googleRefusal: readRefusal(getDb()), /** 1.22.0: Cut out with Google can be offered */ geminiKeySet: !!apiKey(getDb(), settingsKey, "gemini") });
  });
  r.get("/settings/ai/models", async (_req, res) => {
    const list = await ollamaModels(getDb(), settingsKey, aiFetch);
    res.json({ models: list.map((m) => m.name), vision: Object.fromEntries(list.map((m) => [m.name, m.vision])) });
  });
  /** Saving the AI provider (and a key) needs your password again: it decides where photos are sent. */
  r.put("/settings/ai", requireAdmin(getDb), requireRecentAuth, async (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({
      provider: z.enum(AI_PROVIDERS),
      ollamaUrl: z.string().max(300),
      ollamaModel: z.string().max(130).regex(OLLAMA_MODEL_RE, "That isn't a model name."),
      // "" = the vision model also reads the pages and writes (1.9.0)
      ollamaTextModel: z.union([z.literal(""), z.string().max(130).regex(OLLAMA_MODEL_RE, "That isn't a model name.")]).optional(),
      claudeModel: z.enum(CLAUDE_MODELS),
      // any Gemini model name (1.14.0): Google lists new ones often, so the name's shape is checked, not a list
      geminiModel: z.string().max(70).regex(GEMINI_MODEL_RE, "That isn't a Gemini model name (e.g. gemini-3.5-flash-lite).").optional(),
      key: z.string().trim().regex(/^sk-ant-[A-Za-z0-9_-]{20,300}$/, "Paste the key exactly as Anthropic shows it (it starts with sk-ant-).").nullable().optional(),
    }).strict(), req.body);
    const url = await checkOllamaUrl(b.ollamaUrl);
    const was = readAi(db, settingsKey).geminiModel;
    if (b.key !== undefined) refuseWhenManaged(db);   // before anything is saved
    saveAi(db, settingsKey, { ...b, ollamaUrl: url });
    if (readAi(db, settingsKey).geminiModel !== was) googleAnew(db);   // quotas are per model
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["ai_provider", "ollama_url", "ollama_model", ...(b.ollamaTextModel !== undefined ? ["ollama_text_model"] : []), "claude_model", ...(b.geminiModel !== undefined ? ["gemini_model"] : []), ...(b.key !== undefined ? ["anthropic_key"] : [])], provider: b.provider });
    res.json(readAi(db, settingsKey));
  });
  /** "Confirm what the AI read before searching" (1.11.0): off by default, for quick runs one after another. */
  r.put("/settings/ai/confirm-reading", requireAdmin(getDb), (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({ on: z.boolean() }).strict(), req.body);
    setSetting(db, "confirm_reading", b.on ? "1" : "0");
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["confirm_reading"] });
    res.json({ confirmReading: b.on });
  });
  /** "Search with Google" (1.20.0): with Gemini, Gemini searches Google itself; on by default. It decides where search words go. */
  r.put("/settings/ai/google-search", requireAdmin(getDb), (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({ on: z.boolean() }).strict(), req.body);
    setSetting(db, "google_search", b.on ? "1" : "0");
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["google_search"] });
    res.json({ googleSearch: b.on });
  });
  /** The caps on Google searches through Gemini (1.20.6), counted on this Umbrel: past one, Google isn't asked until it resets. */
  r.put("/settings/ai/gemini-caps", requireAdmin(getDb), (req, res) => {
    const db = getDb();
    const b = parseBody(capsSchema, req.body);
    saveCaps(db, b);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["gemini_caps"] });
    res.json({ geminiUsage: readUsage(db) });
  });
  // ---- web search for the research behind "Suggest from the photo" (the key stays on the server)
  r.get("/settings/search", (_req, res) => {
    res.json(readSearch(getDb(), settingsKey));
  });
  /** Saving needs an admin and your password again: it decides where search words are sent, and holds a key. */
  r.put("/settings/search", requireAdmin(getDb), requireRecentAuth, (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({
      provider: z.enum(SEARCH_PROVIDERS),
      // older pages send the key with the choice; it must fit the chosen service [A05-4]
      key: z.string().trim().max(400).nullable().optional(),
    }).strict().superRefine((v, c) => {
      if (typeof v.key !== "string") return;
      // SearXNG has no key: its address comes from the environment only
      if (v.provider === "searxng") { c.addIssue({ code: "custom", path: ["key"], message: "SearXNG needs no key." }); return; }
      const id = v.provider === "none" ? "tavily" : v.provider;
      if (!keyFits(id, v.key)) c.addIssue({ code: "custom", path: ["key"], message: API_KEYS[id].shape });
    }), req.body);
    saveSearch(db, settingsKey, b);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["search_provider", ...(b.key !== undefined && b.provider !== "searxng" ? [API_KEYS[b.provider === "none" ? "tavily" : b.provider].setting] : [])], provider: b.provider });
    res.json(readSearch(db, settingsKey));
  });

  // ---- APIs: the keys of the outside services this app can use (Settings → APIs). Admins only, with the
  // password confirmed: a key decides where data is sent and may cost money [A01-1, A06-4].
  const keys = (db: DB) => ({ apis: readApis(db, settingsKey), myKeys: myKeysState(db) });
  r.get("/settings/apis", requireAdmin(getDb), async (_req, res) => {
    // asks MyKeys first, so a key added there a moment ago is here when this page opens
    await link?.sync();
    res.json(keys(getDb()));
  });
  const apiId = (raw: unknown): ApiId => {
    if (typeof raw !== "string" || !(API_IDS as readonly string[]).includes(raw)) throw new HttpError(404, "not_found", "This app can't use that API.");
    return raw as ApiId;
  };
  r.put("/settings/apis/:id", requireAdmin(getDb), requireRecentAuth, async (req, res) => {
    const db = getDb(), id = apiId(req.params.id);
    const b = parseBody(z.object({ key: z.string().trim().max(400).refine((k) => keyFits(id, k), API_KEYS[id].shape) }).strict(), req.body);
    refuseWhenManaged(db);
    // the image search key is tried first: Google says at once whether the API is enabled and billing linked
    if (id === "googlevision") {
      try { await checkLensKey(b.key, aiFetch ?? longFetch); } catch (e) { throw new HttpError(400, "key_refused", e instanceof Error ? e.message : "Google Cloud Vision refused the key."); }
    }
    if (id === "gemini") {
      try { await checkGeminiKey(b.key, readAi(db, settingsKey).geminiModel, aiFetch ?? longFetch); } catch (e) { throw new HttpError(400, "key_refused", e instanceof Error ? e.message : "Google refused the Gemini API key."); }
    }
    if (id === "googlelens") {
      try { await checkSerpKey(b.key, aiFetch ?? longFetch); } catch (e) { throw new HttpError(400, "key_refused", e instanceof Error ? e.message : "SerpApi refused the key."); }
    }
    saveApiKey(db, settingsKey, id, b.key);
    if (id === "gemini") googleAnew(db);
    // the first web search API added is the one research uses: adding a key is the clear sign it's wanted
    const search = readSearch(db, settingsKey);
    const chose = id !== "anthropic" && id !== "gemini" && id !== "googlevision" && id !== "googlelens" && (search.provider === "none" || !search.keySet);
    if (chose) saveSearch(db, settingsKey, { provider: id as Exclude<ApiId, "anthropic" | "gemini" | "googlevision" | "googlelens"> });
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: [API_KEYS[id].setting, ...(chose ? ["search_provider"] : [])], api: id });
    res.json(keys(db));
  });
  /** RapidAPI has one key for all its services, but a subscription for each: one web search shows whether it works here. */
  r.post("/settings/apis/rapidapi/check", requireAdmin(getDb), rateLimit("key-check", 10, 10 * 60_000), async (_req, res) => {
    await webSearch(getDb(), settingsKey, "stamp catalogue", 1, aiFetch ?? longFetch, { provider: "rapidapi" });
    res.json({ ok: true });
  });
  r.delete("/settings/apis/:id", requireAdmin(getDb), requireRecentAuth, (req, res) => {
    const db = getDb(), id = apiId(req.params.id);
    saveApiKey(db, settingsKey, id, null);
    // removing the key research uses: switch to another search API with a key, or off
    const search = readSearch(db, settingsKey);
    if (search.provider === id) saveSearch(db, settingsKey, { provider: search.ready[0] ?? "none" });
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: [API_KEYS[id].setting], api: id, removed: true });
    res.json(keys(db));
  });
  r.post("/settings/ai/pull", requireAdmin(getDb), rateLimit("ai-pull", 10, 60 * 60_000), async (req, res) => {
    const b = parseBody(z.object({ model: z.string().max(130) }).strict(), req.body);
    await pullModel(getDb(), settingsKey, b.model, aiFetch);
    res.status(202).json({ started: true });
  });

  // The address the app is published at (e.g. a Cloudflare tunnel), and whether local opens go there.
  r.get("/settings/public-address", (_req, res) => {
    res.json(readPublicAddress(getDb()));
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

  // Everything the app holds (your tiles), as JSON (personal data portability).
  r.get("/export/all", rateLimit("export-all", 5, 10 * 60_000), requireRecentAuth, (req, res) => {
    const db = getDb();
    const me = res.locals.userId as string;
    const data = {
      exportedAt: new Date().toISOString(),
      collections: db.prepare("SELECT id, name, description, kind, position, created_at, updated_at FROM collections WHERE owner_id = ? ORDER BY position").all(me),
      items: db.prepare("SELECT id, collection_id, name, category, area, quantity, description, tags, acquired_on, how, price_cents, condition, rarity, value_cents, year, maker, series, series_no, catalogue_ref, catalogue_url, country, specs, extra, kept_at, notes, wishlist, created_at, updated_at FROM items WHERE collection_id IN (SELECT id FROM collections WHERE owner_id = ?) ORDER BY created_at").all(me),
      series: db.prepare("SELECT collection_id, maker_key, series_key, total, ref, size, date, weight, closure, printer, packer, numbered, logo FROM series_info WHERE collection_id IN (SELECT id FROM collections WHERE owner_id = ?) ORDER BY collection_id, maker_key, series_key").all(me),
      photos: db.prepare("SELECT id, item_id, mime, size, position, created_at FROM photos WHERE item_id IN (SELECT id FROM items WHERE collection_id IN (SELECT id FROM collections WHERE owner_id = ?)) ORDER BY item_id, position").all(me),
      note: "Photos themselves are in the app's data folder (photos/) on your Umbrel, included in Umbrel backups.",
    };
    logSecurityEvent(db, "export", ctx(req, res), { what: "all" });
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="mycollections-export.json"');
    res.send(JSON.stringify(data, null, 2));
  });

  r.post("/data/delete-all", requireRecentAuth, (req, res) => {
    const db = getDb();
    parseBody(z.object({ confirm: z.literal("DELETE") }).strict(), req.body);
    const me = res.locals.userId as string;
    const names = photoFiles(db.prepare("SELECT stored_name, original_name FROM photos WHERE item_id IN (SELECT id FROM items WHERE collection_id IN (SELECT id FROM collections WHERE owner_id = ?))").all(me) as { stored_name: string; original_name: string | null }[]);
    // your collections only; their items and photos go with them (ON DELETE CASCADE)
    tx(db, () => { db.prepare("DELETE FROM collections WHERE owner_id = ?").run(me); });
    for (const n of names) if (/^[0-9a-f]{32}\.bin$/.test(n)) { try { fs.unlinkSync(path.join(dataDir, "photos", n)); } catch { /* already gone */ } }
    logSecurityEvent(db, "delete_all", ctx(req, res));
    res.json({ ok: true });
  });

  return r;
}
