/**
 * Google Gemini (1.14.0), called over its REST API with fetch: no SDK, so no new dependencies [A03-2].
 * One fixed https host (no address from the page or from results) [A01-4]; the key goes in the x-goog-api-key
 * header (never in the URL, so it can't end up in a log) and is never logged [A09-2, C-05].
 *
 * - temperature 0: the same photo and pages give the same answer, no invented detail "for variety";
 * - structured output: responseMimeType application/json with a response schema, so the answer is one JSON object
 *   of the expected shape (still untrusted: callers read it key by key) [L-01];
 * - rate limits: 500/503 and a short-lived 429 are tried again, up to GEMINI_TRIES times, after the wait Google asks
 *   for or a growing one; a daily quota or a block (limit 0, plan, billing) is thrown at once (1.25.1).
 */
import { HttpError } from "../security/http.js";
import type { AiFetch } from "../ai.js";

const HOST = "https://generativelanguage.googleapis.com";

/** Gemini model names: "gemini-" and lowercase letters, digits, dots and dashes (no path, no query) [A05-4]. */
export const GEMINI_MODEL_RE = /^gemini-[a-z0-9][a-z0-9.-]{1,60}$/;
/** Suggested models: fast and low-cost multimodal ones (December 2026). Any other Gemini model name can be typed. */
export const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.5-flash"] as const;
export const DEFAULT_GEMINI_MODEL = GEMINI_MODELS[0];

/** Tries per call, and the first wait in ms (doubled each time); tests set the wait to 0. */
export const GEMINI_TRIES = 4;
export const geminiRetry = { baseMs: 2000, maxMs: 60_000 };

/** A JSON schema in Gemini's form (an OpenAPI subset: OBJECT, ARRAY, STRING, BOOLEAN, NUMBER). */
export type Schema =
  | { type: "STRING"; enum?: string[] }
  | { type: "BOOLEAN" } | { type: "NUMBER" } | { type: "INTEGER" }
  | { type: "ARRAY"; items: Schema }
  | { type: "OBJECT"; properties: Record<string, Schema>; required?: string[] };

export interface GeminiRequest {
  prompt: string;
  images?: { mime: string; b64: string }[];
  maxTokens: number;
  schema?: Schema;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** How long to wait before the next try: Retry-After in seconds when Google sends it, else 2 s, 4 s, 8 s… */
export function waitFor(res: Response | null, attempt: number): number {
  const ra = Number(res?.headers.get("retry-after") ?? "");
  const ms = Number.isFinite(ra) && ra > 0 ? ra * 1000 : geminiRetry.baseMs * 2 ** attempt;
  return Math.min(geminiRetry.maxMs, ms);
}

/** Gemini's error message, tidied (no markup or control characters, never the key: Google doesn't echo it). */
const tidy = (s: unknown) => (typeof s === "string" ? s.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 200) : "");

/**
 * What a 429 means (1.25.1). "minute": a short limit, gone in a minute or so. "daily": back at midnight Pacific Time.
 * "blocked": waiting doesn't help, because the project has no quota for this at all; `reason` says how we know:
 * "zero" (Google says limit 0), "spend" (prepaid credits or a spending cap used up), "month" (a monthly quota ran out),
 * "tier" (Google only says "check your plan and billing", with no quota and no waiting time).
 */
export type LimitKind = "minute" | "daily" | "blocked";
export type BlockReason = "zero" | "spend" | "month" | "tier";
/** Google's refusal as the owner may see it: its own words, tidied, without keys or project numbers. */
export interface GoogleRefusal {
  at: number; model: string; kind: LimitKind; reason?: BlockReason;
  /** the HTTP status and error.status */ http: number; status: string;
  /** the quota's id (or metric), its limit and the waiting time; "" or null when Google didn't say */ quota: string; limit: string; retryAfterS: number | null;
  message: string; /** the error as Google sent it (JSON) */ body: string;
}
/** Takes API keys and project numbers or names out of Google's text [A09-2]. */
const redact = (s: string) => s.replace(/AIza[\w-]{10,}/g, "[key]").replace(/\bprojects\/[\w-]+/g, "projects/[project]").replace(/\bproject_number:\d+/g, "project_number:[project]").replace(/("(?:consumer|project|project_id)":")[^"]*"/g, '$1[project]"');
const plain = (v: unknown, max: number) => (typeof v === "string" ? redact(v.slice(0, 4000).replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim()).slice(0, max) : "");

/** Gemini's 429 (1.20.3), with what Google says about it (RetryInfo, else Retry-After; QuotaFailure; error.status). */
export class GeminiRateLimit extends HttpError {
  constructor(public kind: LimitKind, public info: Omit<GoogleRefusal, "at" | "model">) {
    super(503, "ai_busy", kind === "blocked" ? "Google refused this Gemini request: the key's project has no quota for it, so waiting won't help. Check its plan and billing in Google AI Studio."
      : kind === "daily" ? "The daily Gemini quota ran out. Google resets it at midnight Pacific Time." : "Gemini asks to slow down (rate limit or daily quota). Try again in a minute.");
  }
  get retryAfterS() { return this.info.retryAfterS ?? 0; }
  get quota() { return this.info.quota; }
}
/** "37s", "1.5s" → seconds (0 when unreadable). */
const seconds = (v: unknown) => { const m = typeof v === "string" ? v.match(/^(\d+(?:\.\d+)?)s$/) : null; return m ? Math.ceil(Number(m[1])) : 0; };

/** Which kind of 429 this is, from the quotas named, their limits, the waiting time and the message. */
export function limitKind(q: { quota: string; limits: string[]; retryAfterS: number; message: string }): { kind: LimitKind; reason?: BlockReason } {
  if (q.limits.some((l) => Number(l) === 0) || /\blimit: ?0(?![.\d])/i.test(q.message)) return { kind: "blocked", reason: "zero" };
  if (/prepa(?:id|y|yment) credits|spending (?:cap|limit)|spend cap|credits? (?:are |is )?(?:depleted|exhausted)/i.test(q.message)) return { kind: "blocked", reason: "spend" };
  if (/per\s?month|monthly/i.test(q.quota)) return { kind: "blocked", reason: "month" };
  if (/per\s?day|daily/i.test(q.quota)) return { kind: "daily" };
  // every quota message says "check your plan and billing"; alone, with no quota and no wait, it isn't a short limit
  if (!q.quota && !q.retryAfterS && /check your plan and billing/i.test(q.message)) return { kind: "blocked", reason: "tier" };
  return { kind: "minute" };
}

export function rateLimitOf(res: Response, j: Record<string, unknown>, raw = ""): GeminiRateLimit {
  const err = (j.error ?? {}) as { details?: unknown; message?: unknown; status?: unknown };
  let retry = 0; const quotas: string[] = [], limits: string[] = [];
  for (const d of Array.isArray(err.details) ? err.details.slice(0, 10) : []) {
    const x = (d ?? {}) as { retryDelay?: unknown; violations?: unknown };
    retry = Math.max(retry, seconds(x.retryDelay));
    for (const v of Array.isArray(x.violations) ? x.violations.slice(0, 5) : []) {
      const w = (v ?? {}) as { quotaId?: unknown; quotaMetric?: unknown; quotaValue?: unknown };
      const q = plain(w.quotaId, 120) || plain(w.quotaMetric, 120);
      if (q) quotas.push(q);
      const l = typeof w.quotaValue === "number" ? String(w.quotaValue) : plain(w.quotaValue, 20);
      if (/^\d+$/.test(l)) limits.push(l);
    }
  }
  const ra = Number(res.headers.get("retry-after") ?? "");
  if (!retry && Number.isFinite(ra) && ra > 0) retry = Math.ceil(ra);
  const retryAfterS = Math.min(retry, 86_400);
  const quota = [...new Set(quotas)].join(", "), message = plain(err.message, 1000);
  // Google often gives the limit only in the message ("…, limit: 0, model: …")
  if (!limits.length) limits.push(...[...message.matchAll(/\blimit: ?(\d{1,9})/gi)].map((m) => m[1]!).slice(0, 5));
  const { kind, reason } = limitKind({ quota, limits, retryAfterS, message });
  return new GeminiRateLimit(kind, { kind, ...(reason ? { reason } : {}), http: res.status, status: plain(err.status, 40), quota, limit: [...new Set(limits)].join(", "), retryAfterS: retryAfterS || null,
    message: message.slice(0, 400), body: plain(j.error ? JSON.stringify(j.error) : raw, 1500) });
}

/** One generateContent call with the body given; the first candidate and the answer's text. Retries and errors as below. */
async function generate(key: string, model: string, body: string, fetcher: AiFetch, retry429 = true): Promise<{ text: string; cand: Record<string, unknown> | undefined }> {
  if (!GEMINI_MODEL_RE.test(model)) throw new HttpError(409, "ai_model_missing", "That isn't a Gemini model name. Pick one in Settings → AI.");
  let res: Response | null = null, asked = 0;
  for (let attempt = 0; attempt < GEMINI_TRIES; attempt++) {
    // Google's own waiting time counts too, up to a minute (1.25.1)
    if (attempt) await sleep(Math.max(waitFor(res, attempt - 1), Math.min(geminiRetry.maxMs, asked * 1000)));
    asked = 0;
    try {
      res = await fetcher(`${HOST}/v1beta/models/${model}:generateContent`, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(3 * 60_000),
        headers: { "content-type": "application/json", "x-goog-api-key": key }, body,
      });
    } catch (e) {
      res = null;
      if (attempt < GEMINI_TRIES - 1) continue;
      if ((e as Error).name === "TimeoutError") throw new HttpError(504, "ai_timeout", "Gemini took too long. Try again.");
      throw new HttpError(503, "ai_unreachable", "Gemini could not be reached. Check the network and try again.");
    }
    if (res.status === 429) {
      const text = await res.text().catch(() => "");
      let e: Record<string, unknown> = {};
      try { e = JSON.parse(text) as Record<string, unknown>; } catch { /* not JSON */ }
      const limit = rateLimitOf(res, e ?? {}, text);
      // only a short limit is worth another try (1.25.1); grounding paces its own (groundedSearch)
      if (!retry429 || limit.kind !== "minute" || attempt === GEMINI_TRIES - 1) throw limit;
      asked = limit.retryAfterS;
      continue;
    }
    if ((res.status === 500 || res.status === 503) && attempt < GEMINI_TRIES - 1) continue;
    break;
  }
  if (!res) throw new HttpError(503, "ai_unreachable", "Gemini could not be reached. Check the network and try again.");
  const raw = await res.text().catch(() => "");
  let j: Record<string, unknown> = {};
  try { j = JSON.parse(raw) as Record<string, unknown>; } catch { /* not JSON */ }
  if (!res.ok) {
    const err = (j.error ?? {}) as { message?: unknown; status?: unknown };
    const msg = tidy(err.message), status = typeof err.status === "string" ? err.status : "";
    // a wrong key comes back as 400 "API key not valid"; a key without access as 403
    if (res.status === 401 || res.status === 403 || (res.status === 400 && (msg.toLowerCase().includes("api key") || status === "UNAUTHENTICATED"))) throw new HttpError(502, "ai_key_rejected", "Google refused the Gemini API key. Check it in Connections → APIs.");
    if (res.status === 404) throw new HttpError(409, "ai_model_missing", `Gemini has no model called ${model}. Pick another in Settings → AI.`);
    throw new HttpError(502, "ai_error", msg ? `Gemini: ${msg}` : "Gemini answered with an error. Try again later.");
  }
  const cand = Array.isArray(j.candidates) ? (j.candidates[0] as Record<string, unknown> | undefined) : undefined;
  const blocked = (j.promptFeedback as { blockReason?: unknown } | undefined)?.blockReason;
  if (blocked || cand?.finishReason === "SAFETY" || cand?.finishReason === "PROHIBITED_CONTENT") throw new HttpError(502, "ai_refused", "Gemini declined to describe this photo.");
  // thinking models may send their thoughts as parts marked "thought": only the answer counts
  const parts = ((cand?.content as { parts?: { text?: unknown; thought?: unknown }[] } | undefined)?.parts ?? []);
  return { text: parts.filter((p) => p.thought !== true && typeof p.text === "string").map((p) => p.text as string).join(""), cand };
}

/** One generateContent call. Throws a clear HttpError when the key, the model or Google fails. */
export async function geminiChat(key: string, model: string, req: GeminiRequest, fetcher: AiFetch): Promise<string> {
  const body = JSON.stringify({
    contents: [{ role: "user", parts: [...(req.images ?? []).map((p) => ({ inlineData: { mimeType: p.mime, data: p.b64 } })), { text: req.prompt }] }],
    generationConfig: { temperature: 0, maxOutputTokens: req.maxTokens, responseMimeType: "application/json", ...(req.schema ? { responseSchema: req.schema } : {}) },
  });
  return (await generate(key, model, body, fetcher)).text;
}

/** What Gemini found with Google Search (1.20.0): its answer, its searches, the pages it used and which text each supports. */
export interface Grounded {
  text: string;
  queries: string[];
  /** the pages Google gave, in order: Google's address for each (a redirect to the page) and its title (often the website) */
  chunks: { uri: string; title: string }[];
  /** parts of the answer, each with the pages (indexes into chunks) that support it */
  supports: { text: string; chunks: number[] }[];
  /** why there may be no pages (1.20.2): Google's finish reason, and whether it sent grounding data at all */
  finishReason: string; metadata: boolean;
}
const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ").slice(0, max) : "");
/**
 * A search with Google Search grounding (1.20.0): Gemini searches Google itself, as in the Gemini app, and says which
 * pages support each part of its answer. temperature 0; no JSON schema (Google doesn't take one with this tool), so the
 * prompt asks for JSON and the caller reads it as untrusted text [L-01]. Every value from Google is capped here.
 */
export async function geminiGrounded(key: string, model: string, req: { prompt: string; maxTokens: number }, fetcher: AiFetch): Promise<Grounded> {
  const body = JSON.stringify({
    contents: [{ role: "user", parts: [{ text: req.prompt }] }],
    tools: [{ google_search: {} }],
    generationConfig: { temperature: 0, maxOutputTokens: req.maxTokens },
  });
  // no retry on 429 here (1.20.3): groundedSearch decides, as only some 429s go away by waiting
  const { text, cand } = await generate(key, model, body, fetcher, false);
  const g = (cand?.groundingMetadata ?? {}) as { webSearchQueries?: unknown; groundingChunks?: unknown; groundingSupports?: unknown };
  const queries = (Array.isArray(g.webSearchQueries) ? g.webSearchQueries : []).map((q) => str(q, 200)).filter(Boolean).slice(0, 12);
  const chunks = (Array.isArray(g.groundingChunks) ? g.groundingChunks : []).slice(0, 40).map((c) => {
    const w = ((c ?? {}) as { web?: { uri?: unknown; title?: unknown } }).web ?? {};
    return { uri: str(w.uri, 2000), title: str(w.title, 200) };
  });
  const supports = (Array.isArray(g.groundingSupports) ? g.groundingSupports : []).slice(0, 200).map((x) => {
    const y = (x ?? {}) as { segment?: { text?: unknown }; groundingChunkIndices?: unknown };
    const idx = (Array.isArray(y.groundingChunkIndices) ? y.groundingChunkIndices : []).filter((n): n is number => Number.isInteger(n) && n >= 0 && n < chunks.length).slice(0, 10);
    return { text: str(y.segment?.text, 1000), chunks: idx };
  }).filter((x) => x.text && x.chunks.length);
  return { text, queries, chunks, supports, finishReason: str(cand?.finishReason, 40), metadata: !!cand?.groundingMetadata };
}

/** Whether Google accepts the key (and knows the model): asked once when the key is saved. */
export async function checkGeminiKey(key: string, model: string, fetcher: AiFetch): Promise<void> {
  let res: Response;
  try {
    res = await fetcher(`${HOST}/v1beta/models/${GEMINI_MODEL_RE.test(model) ? model : DEFAULT_GEMINI_MODEL}`, { redirect: "error", signal: AbortSignal.timeout(15_000), headers: { "x-goog-api-key": key } });
  } catch { throw new Error("Google could not be reached to check the key. Try again."); }
  if (res.ok || res.status === 404 || res.status === 429) return; // 404: the key works, only the model name is unknown here
  throw new Error("Google refused this Gemini API key. Copy it again from aistudio.google.com → Get API key.");
}
