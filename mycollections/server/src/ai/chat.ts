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
import { capReached, countGemini } from "./usage.js";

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

/** The model's text answer. Throws a clear HttpError when the AI isn't set up, can't be reached or fails. */
/**
 * Google Search through Gemini (1.20.0): null unless the AI is Gemini, "Search with Google" is on and a key is saved.
 * Errors are thrown as clear HttpErrors; the caller falls back to the web search service.
 */
/**
 * After a 429 on Google Search through Gemini (1.20.3), the step is paused for this many seconds at least, or as long
 * as Google asks; an hour when a daily quota ran out. Kept in memory: a restart clears it.
 */
export const GROUND_COOLDOWN = { minS: 300, dailyS: 3600 };
const groundPause = { until: 0, why: "" };
/** Clears the pause (tests). */
export const resetGroundPause = () => { groundPause.until = 0; groundPause.why = ""; };
/** The pause on Google Search through Gemini after a 429, or null when it may run. */
export function groundedPaused(now = Date.now()): { until: number; why: string } | null {
  return groundPause.until > now ? { ...groundPause } : null;
}
export async function groundedSearch(db: DB, settingsKey: Buffer, prompt: string, fetcher: AiFetch): Promise<Grounded | null> {
  const s = readAi(db, settingsKey);
  if (s.provider !== "gemini" || !s.googleSearch) return null;
  const key = apiKey(db, settingsKey, "gemini");
  if (!key) return null;
  const paused = groundedPaused();
  if (paused) throw new HttpError(503, "ground_paused", `paused until ${new Date(paused.until).toISOString().slice(11, 16)} UTC after ${paused.why}`);
  // the owner's own limits (1.20.6): past one, Google isn't asked until it resets
  const cap = capReached(db);
  if (cap) throw new HttpError(503, "ground_capped", `Google Search through Gemini wasn't asked: ${cap}`);
  try {
    const g = await geminiGrounded(key, s.geminiModel, { prompt, maxTokens: 3000 }, fetcher);
    countGemini(db, true);
    return g;
  } catch (e) {
    // a request Google answered (with an error other than 429) still counts
    if (!(e instanceof GeminiRateLimit) && e instanceof HttpError && !["ai_unreachable", "ai_timeout", "ai_model_missing"].includes(e.code)) countGemini(db, true);
    if (e instanceof GeminiRateLimit) {
      const wait = Math.max(GROUND_COOLDOWN.minS, e.retryAfterS, e.daily ? GROUND_COOLDOWN.dailyS : 0);
      groundPause.until = Date.now() + wait * 1000;
      groundPause.why = e.daily ? "a daily quota ran out" : "a rate limit";
      // what Google said about the quota, so the owner can see which one (no key, no user data) [A09-2]
      logInfo("grounding_rate_limited", { model: s.geminiModel, quota: e.quota || "not given", message: e.detail || "not given", daily: e.daily, retryAfterSeconds: e.retryAfterS || null, pausedSeconds: wait });
    }
    throw e;
  }
}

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
