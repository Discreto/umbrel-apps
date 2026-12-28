/**
 * One call to the AI chosen in Settings → AI (Ollama on your network, or Claude or Gemini with your key), with or
 * without photos, asking for one JSON object. The answer is untrusted [L-01]: callers read it key by key.
 * The research steps (research/pipeline.ts) use this; nothing here knows about collectibles.
 */
import { checkOllamaUrl, DEFAULT_OLLAMA_URL, NOT_VISION, readAi, VISION_MODELS, type AiFetch } from "../ai.js";
import { ollamaRoute } from "./queue.js";
import type { DB } from "../db.js";
import { apiKey } from "../apis.js";
import { HttpError } from "../security/http.js";
import { GeminiRateLimit, geminiChat, geminiGrounded, type Grounded, type Schema } from "./gemini.js";
import { logInfo } from "../security/log.js";
import { capReached, countFailedSearch, countGemini, readUsage, saveRefusal } from "./usage.js";

const ANTHROPIC = "https://api.anthropic.com";

export interface ChatRequest {
  prompt: string;
  /** base64 photos (JPEG/PNG/WebP) */
  images?: { mime: string; b64: string }[];
  /** at most this many tokens in the answer */
  maxTokens: number;
  /** the run's ticket in the shared AI Queue (ai/queue.ts), to show its place in line */
  ticket?: string;
  /** a text-only step (reading a page, writing): Ollama uses the text model of Settings → AI when one is chosen (1.9.0) */
  text?: boolean;
  /** the answer's JSON shape: Gemini keeps to it (structured output); the others get it from the prompt (1.14.0) */
  schema?: Schema;
}

/**
 * The context Ollama keeps (1.9.0: 4,096 tokens instead of 8,192, much less work on a CPU). A photo at 896 px is
 * about 1,000 tokens for qwen2.5vl and the others (448 px, 1.10.1) about 250 each, so a run with several photos gets a little more room.
 */
export const contextFor = (photos: number) => (photos <= 1 ? 4096 : Math.min(8192, 4096 + 300 * (photos - 1)));

/** Plain-text error from Ollama, without markup or control characters. */
const tidy = (s: string) => s.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);

const anthropicKey = (db: DB, settingsKey: Buffer) => apiKey(db, settingsKey, "anthropic");

/**
 * Pacing of Google Search through Gemini (1.25.1): at least `gapMs` between two searches (a batch of scans doesn't
 * burst), and one more try after a short limit, `secondMs` × the wait Google asks for (`defaultS` when it doesn't say),
 * when that is at most `maxS`. Tests set the waits to 0.
 */
export const groundPacing = { gapMs: 4000, secondMs: 1000, defaultS: 30, maxS: 60 };
let nextSlot = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Waits for this search's turn. */
async function groundTurn(): Promise<void> {
  const at = Math.max(Date.now(), nextSlot);
  nextSlot = at + groundPacing.gapMs;
  if (at > Date.now()) await sleep(at - Date.now());
}
/**
 * The pause after a short limit that a second try didn't clear (a minute, or as long as Google asks) or after a daily
 * quota (until Google resets it). A block (limit 0, plan, billing) sets no pause: no time would be true, and asking once
 * per scan costs nothing and notices by itself when it is solved. Kept in memory: a restart clears it.
 */
export const GROUND_COOLDOWN = { minS: 60 };
const groundPause = { until: 0, why: "" };
/** Clears the pause (tests, and a new key or model). */
export const resetGroundPause = () => { groundPause.until = 0; groundPause.why = ""; nextSlot = 0; };
/** The pause on Google Search through Gemini after a 429, or null when it may run. */
export function groundedPaused(now = Date.now()): { until: number; why: string } | null {
  return groundPause.until > now ? { ...groundPause } : null;
}
/** Throws when Google Search may not be asked now: Google's pause, or a cap the owner set (1.20.6). */
function mayGround(db: DB): void {
  const paused = groundedPaused();
  if (paused) throw new HttpError(503, "ground_paused", `paused until ${new Date(paused.until).toISOString().slice(11, 16)} UTC after ${paused.why}`);
  const cap = capReached(db);
  if (cap) throw new HttpError(503, "ground_capped", `Google Search through Gemini wasn't asked: ${cap}`);
}
/**
 * Google Search through Gemini (1.20.0): null unless the AI is Gemini, "Search with Google" is on and a key is saved.
 * The only place that sends the google_search tool. Errors are thrown as clear HttpErrors; the caller falls back to
 * the web search service.
 */
export async function groundedSearch(db: DB, settingsKey: Buffer, prompt: string, fetcher: AiFetch): Promise<Grounded | null> {
  const s = readAi(db, settingsKey);
  if (s.provider !== "gemini" || !s.googleSearch) return null;
  const key = apiKey(db, settingsKey, "gemini");
  if (!key) return null;
  for (let attempt = 0; ; attempt++) {
    mayGround(db);
    await groundTurn();
    mayGround(db);   // another scan may have been refused while this one waited
    try {
      const g = await geminiGrounded(key, s.geminiModel, { prompt, maxTokens: 3000 }, fetcher);
      // an answer from memory, without searching, is a Gemini request but not a Google search
      countGemini(db, g.metadata || g.chunks.length > 0);
      saveRefusal(db, null);
      return g;
    } catch (e) {
      if (!(e instanceof GeminiRateLimit)) { countFailedSearch(db, "failed"); throw e; }
      countFailedSearch(db, "refused");
      saveRefusal(db, { at: Date.now(), model: s.geminiModel, ...e.info });
      const wait = e.retryAfterS || groundPacing.defaultS;
      const again = e.kind === "minute" && attempt === 0 && wait <= groundPacing.maxS;
      const until = again || e.kind === "blocked" ? 0 : e.kind === "daily" ? Date.parse(readUsage(db).resets.day) : Date.now() + Math.max(GROUND_COOLDOWN.minS, e.retryAfterS) * 1000;
      // Google's answer, so the owner can see which quota (no key, no project, no user data) [A09-2]
      const { body, quota, message, retryAfterS, ...said } = e.info;
      logInfo("grounding_rate_limited", { model: s.geminiModel, ...said, quota: quota || "not given", message: message || "not given", retryAfterSeconds: retryAfterS, action: again ? "try again" : until ? "pause" : "blocked", pausedSeconds: until ? Math.round((until - Date.now()) / 1000) : 0, googleError: body });
      if (until) { groundPause.until = until; groundPause.why = e.kind === "daily" ? "a daily quota ran out" : "a rate limit"; }
      if (!again) throw e;
      // the other scans wait as well, then this one asks again
      nextSlot = Math.max(nextSlot, Date.now() + wait * groundPacing.secondMs);
    }
  }
}

/** The model's text answer. Throws a clear HttpError when the AI isn't set up, can't be reached or fails. */
export async function chat(db: DB, settingsKey: Buffer, req: ChatRequest, fetcher: AiFetch): Promise<{ text: string; model: string; provider: "ollama" | "anthropic" | "gemini" }> {
  const s = readAi(db, settingsKey);
  const images = req.images ?? [];
  if (s.provider === "gemini") {
    const key = apiKey(db, settingsKey, "gemini");
    if (!key) throw new HttpError(409, "ai_not_configured", "Add your Gemini API key in Connections → APIs, or choose another AI in Settings → AI.");
    let text: string;
    try { text = await geminiChat(key, s.geminiModel, { prompt: req.prompt, images, maxTokens: req.maxTokens, schema: req.schema }, fetcher); }
    catch (e) { if (!(e instanceof GeminiRateLimit) && e instanceof HttpError && !["ai_unreachable", "ai_timeout", "ai_model_missing"].includes(e.code)) countGemini(db, false); throw e; }
    countGemini(db, false);
    return { text, model: s.geminiModel, provider: "gemini" };
  }
  if (s.provider === "anthropic") {
    const key = anthropicKey(db, settingsKey);
    if (!key) throw new HttpError(409, "ai_not_configured", "Add your Anthropic API key in Settings → APIs, or choose Ollama in Settings → AI.");
    let res: Response;
    try {
      res = await fetcher(`${ANTHROPIC}/v1/messages`, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(5 * 60_000),
        headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({ model: s.claudeModel, max_tokens: req.maxTokens, temperature: 0, messages: [{ role: "user", content: [
          ...images.map((p) => ({ type: "image", source: { type: "base64", media_type: p.mime, data: p.b64 } })),
          { type: "text", text: req.prompt },
        ] }] }),
      });
    } catch { throw new HttpError(503, "ai_unreachable", "Anthropic could not be reached. Check the network and try again."); }
    if (res.status === 401 || res.status === 403) throw new HttpError(502, "ai_key_rejected", "Anthropic refused the API key. Check it in Settings → APIs.");
    if (res.status === 429) throw new HttpError(503, "ai_busy", "Anthropic asks to slow down. Try again in a minute.");
    if (!res.ok) throw new HttpError(502, "ai_error", "Anthropic answered with an error. Try again later.");
    const j = (await res.json().catch(() => ({}))) as { content?: { type: string; text?: string }[]; stop_reason?: string };
    if (j.stop_reason === "refusal") throw new HttpError(502, "ai_refused", "Claude declined to describe this photo.");
    return { text: (j.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join(""), model: s.claudeModel, provider: "anthropic" };
  }
  // through the shared AI Queue when it is installed (ai/queue.ts), otherwise straight to Ollama
  // the vision model reads the photo; a text model, when chosen, reads the pages and writes (1.9.0)
  const model = req.text && !images.length && s.ollamaTextModel ? s.ollamaTextModel : s.ollamaModel;
  try { return await ollamaTry(s, model, req, images, fetcher); }
  catch (e) {
    // the text model isn't downloaded yet: the vision model can do it (slower), as before 1.9.0
    if (model !== s.ollamaModel && e instanceof HttpError && e.code === "ai_model_missing") return await ollamaTry(s, s.ollamaModel, req, images, fetcher);
    throw e;
  }
}

async function ollamaTry(s: ReturnType<typeof readAi>, model: string, req: ChatRequest, images: { mime: string; b64: string }[], fetcher: AiFetch) {
  const route = await ollamaRoute(s.ollamaUrl, DEFAULT_OLLAMA_URL, { model, ticket: req.ticket }, fetcher);
  const base = route.base ?? await checkOllamaUrl(s.ollamaUrl);
  const via = { headers: route.headers, queued: route.queued };
  // temperature 0: the same photo and pages give the same answer, and no invented detail "for variety" (1.9.0)
  try { return await ollamaChat(base, model, req, images, { temperature: 0, repeat_penalty: 1.1 }, via, fetcher); }
  catch (e) {
    // a small model can get stuck repeating itself; Ollama then stops it ("token repeat limit reached").
    // One more try, a little less predictable and more strongly kept from repeating, usually gets through.
    if (!(e instanceof HttpError && e.code === "ai_repeating")) throw e;
    return await ollamaChat(base, model, req, images, { temperature: 0.6, repeat_penalty: 1.25 }, via, fetcher);
  }
}

async function ollamaChat(base: string, model: string, req: ChatRequest, images: { mime: string; b64: string }[], tune: { temperature: number; repeat_penalty: number }, via: { headers: Record<string, string>; queued: boolean }, fetcher: AiFetch): Promise<{ text: string; model: string; provider: "ollama" }> {
  let res: Response;
  try {
    res = await fetcher(`${base}/api/chat`, {
      // long: Ollama answers one request at a time, so this one may wait behind other apps' requests first
      // (in AI Queue's line, up to 3 hours: a photo run on a CPU alone can take a quarter of an hour)
      method: "POST", redirect: "error", signal: AbortSignal.timeout((via.queued ? 180 : 60) * 60_000),
      headers: { "content-type": "application/json", ...via.headers },
      // format json: Ollama keeps the answer to one JSON object (a small model drifts otherwise).
      // num_gpu 0: keep the whole model on the CPU. Many home servers (Umbrel Home included) have an integrated
      // GPU that Ollama detects but can't load models on ("error loading model: Unsupported device").
      body: JSON.stringify({ model, stream: false, format: "json", options: { ...tune, num_predict: req.maxTokens, num_ctx: contextFor(images.length), num_gpu: 0 },
        messages: [{ role: "user", content: req.prompt, ...(images.length ? { images: images.map((p) => p.b64) } : {}) }] }),
    });
  } catch (e) {
    if ((e as Error).name === "TimeoutError") throw new HttpError(504, "ai_timeout", "The local model took too long. Try a smaller vision model in Settings → AI.");
    throw new HttpError(503, "ai_unreachable", "Ollama isn't answering. Start the Ollama app on your Umbrel, or check the address in Settings → AI.");
  }
  const raw = await res.text();
  if (!res.ok) {
    let msg = "";
    try { msg = tidy(String((JSON.parse(raw) as { error?: unknown }).error ?? "")); } catch { /* not JSON */ }
    if (NOT_VISION.test(msg)) throw new HttpError(409, "ai_not_vision", `${model} only reads text, not photos. Pick a vision model in Settings → AI, such as ${VISION_MODELS[0].name}.`);
    if (/not found|pull/i.test(msg)) throw new HttpError(409, "ai_model_missing", `The model ${model} isn't in Ollama yet. Download it in Settings → AI.`);
    if (/repeat limit|repetition/i.test(msg)) throw new HttpError(502, "ai_repeating", "The AI got stuck repeating itself, twice. Try again, or try another photo of the item.");
    throw new HttpError(502, "ai_error", msg ? `Ollama: ${msg}` : "Ollama answered with an error.");
  }
  let text = "";
  try { const c = (JSON.parse(raw) as { message?: { content?: unknown } }).message?.content; text = typeof c === "string" ? c : ""; } catch { /* handled by the caller */ }
  return { text, model, provider: "ollama" };
}

/** The first JSON object in a model's answer (in a ```json block or bare), or null. */
export function jsonObject(text: string): Record<string, unknown> | null {
  const tries = [text, ...[...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map((m) => m[1]!)];
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a >= 0 && b > a) tries.push(text.slice(a, b + 1));
  for (const t of tries) {
    try { const v = JSON.parse(t.trim()) as unknown; if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>; } catch { /* next */ }
  }
  return null;
}
