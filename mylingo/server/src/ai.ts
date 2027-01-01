/**
 * The AI behind the conversations. An admin picks one in Settings → AI; until then nothing is sent anywhere:
 * - Google Gemini with your key (quick; it can also listen to what you say),
 * - Claude (Anthropic) with your key (quick; text only),
 * - Ollama on your own Umbrel (private: nothing leaves your network; slower).
 * One call = instructions, the data as text, and the JSON shape of the answer. The answer is untrusted [L-01]:
 * tutor.ts reads it key by key. Hosts are fixed in code, except Ollama's, which an admin sets [A01-4].
 */
import dns from "node:dns/promises";
import net from "node:net";
import { deleteSetting, getSetting, setSetting, type DB } from "./db.js";
import { longFetch } from "./ai/long-fetch.js";
import { ollamaRoute } from "./ai/queue.js";
import { forgetShared, myKeysState, sharedKey, type OwnKeys } from "./mykeys/client.js";
import { decrypt, encrypt } from "./security/crypto.js";
import { HttpError } from "./security/http.js";
import { logInfo } from "./security/log.js";
import { clean, obj } from "./text.js";

export type AiFetch = typeof fetch;
export const PROVIDERS = ["none", "gemini", "anthropic", "ollama"] as const;
export type Provider = (typeof PROVIDERS)[number];

const GEMINI = "https://generativelanguage.googleapis.com";
const ANTHROPIC = "https://api.anthropic.com";
export const DEFAULT_OLLAMA_URL = "http://ollama_ollama_1:11434";
export const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.5-flash"] as const;
export const GEMINI_MODEL_RE = /^gemini-[a-z0-9][a-z0-9.-]{1,60}$/;
export const CLAUDE_MODELS = ["claude-haiku-5-5", "claude-sonnet-5-5"] as const;
export const OLLAMA_MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._\-/]{0,80}(:[A-Za-z0-9._-]{1,40})?$/;
/** Text models that fit a home server and know several languages, as named in the Ollama library. */
export const OLLAMA_MODELS = [
  { name: "gemma3:4b", size: "about 3.3 GB", note: "Good Dutch for its size; the best start." },
  { name: "qwen2.5:7b", size: "about 4.7 GB", note: "Better corrections, slower." },
  { name: "gemma3:12b", size: "about 8.1 GB", note: "The best of these; needs a strong computer." },
] as const;
const MAX_ANSWER = 1024 * 1024;

/** The answer's shape, as JSON Schema; Gemini and Ollama are held to it, Claude gets it as a tool's input. */
export interface Shape { type: "object" | "array" | "string" | "boolean" | "integer"; description?: string; properties?: Record<string, Shape>; items?: Shape; required?: string[]; enum?: string[] }
export interface Ask { system: string; prompt: string; shape: Shape; maxTokens: number; /** a recording (WAV), only for Gemini */ audio?: Buffer; ticket?: string }

// ---- settings and keys

export const API_IDS = ["gemini", "anthropic"] as const;
export type ApiId = (typeof API_IDS)[number];
export const KEY_HINT: Record<ApiId, string> = {
  gemini: "Paste the key exactly as Google AI Studio shows it (it starts with AQ. or AIza).",
  anthropic: "Paste the key exactly as Anthropic shows it (it starts with sk-ant-).",
};
export const keyFits = (id: ApiId, key: string): boolean => (id === "gemini" ? /^(?:AQ\.[A-Za-z0-9_.-]{20,300}|AIza[A-Za-z0-9_-]{30,60})$/ : /^sk-ant-[A-Za-z0-9_-]{20,300}$/).test(key);

/** The key an admin saved in this app itself. */
function ownKey(db: DB, settingsKey: Buffer, id: ApiId): string {
  const s = getSetting(db, `${id}_key`);
  if (!s) return "";
  try { return decrypt(settingsKey, s.value, `setting:${id}_key`); } catch { return ""; }
}
/** The key to use: the one from MyKeys, otherwise this app's own. */
export const apiKey = (db: DB, settingsKey: Buffer, id: ApiId): string => sharedKey(db, settingsKey, id) || ownKey(db, settingsKey, id);
/** What MyKeys may ask of this app's own keys: read them to move them, and let go of them (mykeys/client.ts). */
export const ownKeys = (db: DB, settingsKey: Buffer): OwnKeys => Object.fromEntries(API_IDS.map((id) => [id, { read: () => ownKey(db, settingsKey, id), drop: () => deleteSetting(db, `${id}_key`) }]));
export function saveApiKey(db: DB, settingsKey: Buffer, id: ApiId, key: string | null): void {
  if (myKeysState(db).managed) throw new HttpError(409, "managed", "MyKeys looks after the keys now. Add or change them there.");
  forgetShared(db, id);
  if (key === null) deleteSetting(db, `${id}_key`);
  else setSetting(db, `${id}_key`, encrypt(settingsKey, key, `setting:${id}_key`), true);
}
/** What the page may know: whether a key is saved, and its last four characters [L-03]. */
export function apiStatus(db: DB, settingsKey: Buffer) {
  return Object.fromEntries(API_IDS.map((id) => { const k = apiKey(db, settingsKey, id); return [id, { keySet: !!k, keyHint: k ? `…${k.slice(-4)}` : "", shared: !!sharedKey(db, settingsKey, id) }]; }));
}

export interface AiChoice { provider: Provider; geminiModel: string; claudeModel: string; ollamaUrl: string; ollamaModel: string }
export function readAi(db: DB): AiChoice {
  const get = (k: string) => getSetting(db, k)?.value ?? "";
  const pick = <T extends string>(all: readonly T[], v: string, other: T): T => ((all as readonly string[]).includes(v) ? (v as T) : other);
  return {
    provider: pick(PROVIDERS, get("ai_provider"), "none"),
    geminiModel: GEMINI_MODEL_RE.test(get("gemini_model")) ? get("gemini_model") : GEMINI_MODELS[0],
    claudeModel: pick(CLAUDE_MODELS, get("claude_model"), CLAUDE_MODELS[0]),
    ollamaUrl: get("ollama_url") || DEFAULT_OLLAMA_URL,
    ollamaModel: OLLAMA_MODEL_RE.test(get("ollama_model")) ? get("ollama_model") : OLLAMA_MODELS[0].name,
  };
}
export function saveAi(db: DB, v: AiChoice): void {
  setSetting(db, "ai_provider", v.provider); setSetting(db, "gemini_model", v.geminiModel); setSetting(db, "claude_model", v.claudeModel);
  setSetting(db, "ollama_url", v.ollamaUrl); setSetting(db, "ollama_model", v.ollamaModel);
}
/** For everyone: whether the AI can be used, which one it is, and whether it can listen. */
export function aiReady(db: DB, settingsKey: Buffer) {
  const { provider } = readAi(db);
  const ready = provider === "ollama" || ((provider === "gemini" || provider === "anthropic") && !!apiKey(db, settingsKey, provider));
  return { ready, provider, listens: ready && provider === "gemini" };
}

// ---- calls

const NAME: Record<Exclude<Provider, "none">, string> = { gemini: "Gemini", anthropic: "Claude", ollama: "Ollama" };
const notSetUp = () => new HttpError(409, "ai_off", "The AI isn't set up yet. An admin can choose one in Settings → AI.");
const unreadable = () => new HttpError(502, "ai_error", "The AI's answer couldn't be read. Try again.");

async function readCapped(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(parts).toString("utf8");
    size += value.byteLength;
    if (size > MAX_ANSWER) { await reader.cancel(); throw unreadable(); }
    parts.push(value);
  }
}

/** POST JSON, read JSON. Network trouble and the usual refusals become clear messages; what the service says isn't passed on. */
async function post(who: Exclude<Provider, "none">, url: string, headers: Record<string, string>, body: unknown, timeoutMs: number, fetcher: AiFetch): Promise<Record<string, unknown>> {
  let status: number, text: string;
  try {
    const res = await fetcher(url, { method: "POST", redirect: "error", signal: AbortSignal.timeout(timeoutMs), headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
    status = res.status; text = await readCapped(res);
  } catch (e) {
    if (e instanceof HttpError) throw e;
    if ((e as Error).name === "TimeoutError") throw new HttpError(504, "ai_timeout", "The AI took too long to answer. Try again.");
    throw new HttpError(503, "ai_unreachable", who === "ollama" ? "Ollama isn't answering. Start the Ollama app on your Umbrel, or check the address in Settings → AI." : "The AI can't be reached right now. Check the connection and try again.");
  }
  let j: Record<string, unknown> = {};
  try { j = obj(JSON.parse(text)); } catch { /* handled below */ }
  if (status >= 200 && status < 300) return j;
  // keys and project numbers never reach the log, should a service repeat them [A09-2]
  const said = (who === "ollama" ? clean(j.error, 300) : clean(obj(j.error).message, 300)).replace(/AIza[\w-]+|AQ\.[\w.-]+|sk-ant-[\w-]+/g, "[key]").replace(/\bprojects?[/ :]+[\w-]+/gi, "[project]");
  logInfo("ai_refused", { provider: who, status, said });
  if (who === "ollama" && /not found|pull/i.test(said)) throw new HttpError(409, "ai_model_missing", "Ollama doesn't have this model yet. Download it in Settings → AI.");
  if (status === 401 || status === 403 || (who === "gemini" && status === 400 && /api key/i.test(said))) throw new HttpError(502, "ai_key_rejected", "The AI service refused the key. Check it in Settings → APIs.");
  if (status === 404) throw new HttpError(409, "ai_model_missing", "The AI service doesn't know this model. Choose another in Settings → AI.");
  if (status === 429) throw new HttpError(503, "ai_busy", "The AI service has no room right now, or your plan's limit is reached. Try again in a minute.");
  if (status >= 500) throw new HttpError(503, "ai_busy", "The AI service is busy or has a problem. Try again in a minute.");
  throw new HttpError(502, "ai_error", "The AI service answered with an error. Try again later.");
}

/** The first JSON object in a text answer. */
export function jsonObject(text: string): Record<string, unknown> | null {
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  for (const s of [text, a >= 0 && b > a ? text.slice(a, b + 1) : ""]) {
    try { const v = JSON.parse(s) as unknown; if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>; } catch { /* next */ }
  }
  return null;
}
/** Gemini's responseSchema is JSON Schema with capital type names. */
const geminiShape = (s: Shape): unknown => ({ type: s.type.toUpperCase(), ...(s.description ? { description: s.description } : {}), ...(s.enum ? { enum: s.enum } : {}), ...(s.items ? { items: geminiShape(s.items) } : {}),
  ...(s.properties ? { properties: Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, geminiShape(v)])), propertyOrdering: Object.keys(s.properties) } : {}), ...(s.required ? { required: s.required } : {}) });

/** Asks the chosen AI once. Throws a clear HttpError when it isn't set up, can't be reached or answers nonsense. */
export async function ask(db: DB, settingsKey: Buffer, req: Ask, kind: string, fetcher: AiFetch = longFetch): Promise<Record<string, unknown>> {
  const s = readAi(db), started = Date.now();
  if (s.provider === "none") throw notSetUp();
  let out: Record<string, unknown> | null = null, model = "";
  if (s.provider === "ollama") {
    if (req.audio) throw new HttpError(409, "cannot_listen", "Only Gemini can listen to recordings.");
    model = s.ollamaModel;
    // through the shared AI Queue when it is installed (ai/queue.ts), otherwise straight to Ollama
    const route = await ollamaRoute(s.ollamaUrl, DEFAULT_OLLAMA_URL, { model, ticket: req.ticket }, fetcher);
    const base = route.base ?? await checkOllamaUrl(s.ollamaUrl);
    // num_gpu 0: keep the model on the CPU. Many home servers (Umbrel Home included) have an integrated GPU that
    // Ollama detects but can't load models on ("error loading model: Unsupported device").
    const j = await post("ollama", `${base}/api/chat`, route.headers, { model, stream: false, format: req.shape, options: { temperature: 0.4, num_predict: req.maxTokens, num_ctx: req.system.length + req.prompt.length > 7000 ? 8192 : 4096, num_gpu: 0 },
      messages: [{ role: "system", content: req.system }, { role: "user", content: req.prompt }] }, 60 * 60_000, fetcher);
    out = jsonObject(clean(obj(j.message).content, 20_000, true));
  } else {
    const key = apiKey(db, settingsKey, s.provider);
    if (!key) throw notSetUp();
    if (s.provider === "gemini") {
      model = s.geminiModel;
      const j = await post("gemini", `${GEMINI}/v1beta/models/${model}:generateContent`, { "x-goog-api-key": key }, {
        systemInstruction: { parts: [{ text: req.system }] },
        contents: [{ role: "user", parts: [...(req.audio ? [{ inlineData: { mimeType: "audio/wav", data: req.audio.toString("base64") } }] : []), { text: req.prompt }] }],
        // room for the thoughts some models write first
        generationConfig: { maxOutputTokens: req.maxTokens + 2000, responseMimeType: "application/json", responseSchema: geminiShape(req.shape) },
      }, 90_000, fetcher);
      const cand = obj(Array.isArray(j.candidates) ? j.candidates[0] : null);
      if (obj(j.promptFeedback).blockReason || cand.finishReason === "SAFETY" || cand.finishReason === "PROHIBITED_CONTENT") throw refused();
      const parts = obj(cand.content).parts;
      out = jsonObject((Array.isArray(parts) ? parts : []).map(obj).filter((p) => p.thought !== true && typeof p.text === "string").map((p) => p.text as string).join(""));
    } else {
      if (req.audio) throw new HttpError(409, "cannot_listen", "Only Gemini can listen to recordings.");
      model = s.claudeModel;
      const j = await post("anthropic", `${ANTHROPIC}/v1/messages`, { "x-api-key": key, "anthropic-version": "2023-06-01" }, {
        model, max_tokens: req.maxTokens + 500, system: req.system, messages: [{ role: "user", content: req.prompt }],
        // not a real tool, nothing is run: it makes the answer keep to the shape
        tools: [{ name: "answer", description: "Give your answer.", input_schema: req.shape }], tool_choice: { type: "tool", name: "answer" },
      }, 90_000, fetcher);
      if (j.stop_reason === "refusal") throw refused();
      const block = (Array.isArray(j.content) ? j.content : []).map(obj).find((c) => c.type === "tool_use");
      out = block && j.stop_reason !== "max_tokens" ? obj(block.input) : null;
    }
  }
  // what kind of request, which AI and how long: never the texts [A09-2]
  logInfo("ai_call", { kind, provider: s.provider, model, ms: Date.now() - started, ok: !!out });
  if (!out) throw unreadable();
  return out;
}
const refused = () => new HttpError(502, "ai_refused", "The AI didn't want to answer that. Say it another way.");
export const providerName = (p: Provider) => (p === "none" ? "" : NAME[p]);

// ---- Ollama's address and models

/**
 * Ollama's address points at your own network on purpose, so private and Docker addresses are allowed. Blocked
 * [A01-4]: anything but http(s), credentials, paths and queries, and addresses that are never an Ollama server
 * (link-local and cloud metadata, "this host", multicast), checked again after DNS. Redirects are refused.
 */
export async function checkOllamaUrl(raw: string): Promise<string> {
  const bad = (m: string) => new HttpError(400, "bad_request", m);
  let u: URL;
  try { u = new URL(raw.trim()); } catch { throw bad("Enter Ollama's address, for example http://ollama_ollama_1:11434."); }
  if ((u.protocol !== "http:" && u.protocol !== "https:") || u.username || u.password || u.search || u.hash || (u.pathname !== "/" && u.pathname !== "")) throw bad("Enter only Ollama's http address and port, without a path.");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  let addresses: string[];
  try { addresses = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true, verbatim: true })).map((a) => a.address); }
  catch { throw new HttpError(400, "ai_unreachable", "Ollama can't be found at this address. Is it installed and running?"); }
  if (!addresses.length || addresses.some(blockedAddress)) throw bad("That address can't be used for Ollama.");
  return `${u.protocol}//${u.host}`;
}
function blockedAddress(ip: string): boolean {
  if (net.isIPv4(ip)) { const [a = 0, b = 0] = ip.split(".").map(Number); return a === 0 || (a === 169 && b === 254) || a >= 224; }
  const v = ip.toLowerCase();
  // an IPv4 address written as IPv6: new URL() turns ::ffff:169.254.1.1 into ::ffff:a9fe:101
  const hex = v.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hex) { const n = (parseInt(hex[1]!, 16) << 16 | parseInt(hex[2]!, 16)) >>> 0; return blockedAddress([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".")); }
  if (v.startsWith("::ffff:")) return blockedAddress(v.slice(7));
  return v === "::" || /^fe[89ab]/.test(v) || v.startsWith("ff");
}

export async function ollamaModels(db: DB, fetcher: AiFetch = longFetch): Promise<string[]> {
  const base = await checkOllamaUrl(readAi(db).ollamaUrl);
  try {
    const res = await fetcher(`${base}/api/tags`, { redirect: "error", signal: AbortSignal.timeout(10_000) });
    const j = obj(JSON.parse(await readCapped(res)));
    return (Array.isArray(j.models) ? j.models : []).map((m) => String(obj(m).name ?? "")).filter((n) => OLLAMA_MODEL_RE.test(n)).slice(0, 100);
  } catch { throw new HttpError(503, "ai_unreachable", "Ollama isn't answering. Start the Ollama app on your Umbrel, or check the address in Settings → AI."); }
}

/** Model downloads in progress (memory only), shown in Settings → AI. */
const pulls = new Map<string, { status: string; percent: number | null; error: string }>();
export const pullStatus = () => [...pulls.entries()].map(([model, p]) => ({ model, ...p }));
/** Asks Ollama to download a model; it goes on in the background. */
export async function pullModel(db: DB, model: string, fetcher: AiFetch = longFetch): Promise<void> {
  const now = pulls.get(model);
  if (now && !now.error && now.status !== "success") return;
  const base = await checkOllamaUrl(readAi(db).ollamaUrl);
  let res: Response;
  try { res = await fetcher(`${base}/api/pull`, { method: "POST", redirect: "error", signal: AbortSignal.timeout(6 * 3600_000), headers: { "content-type": "application/json" }, body: JSON.stringify({ model, stream: true }) }); }
  catch { throw new HttpError(503, "ai_unreachable", "Ollama isn't answering. Start the Ollama app on your Umbrel, or check the address in Settings → AI."); }
  if (!res.ok || !res.body) throw new HttpError(502, "ai_error", "Ollama couldn't start the download.");
  const state = { status: "starting", percent: null as number | null, error: "" };
  pulls.set(model, state);
  const reader = res.body.getReader();
  void (async () => {
    const dec = new TextDecoder();
    let buf = "";
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const lines = (buf + dec.decode(value, { stream: true })).split("\n");
        buf = lines.pop()!.slice(-10_000);
        for (const line of lines) {
          const ev = jsonObject(line);
          if (!ev) continue;
          if (typeof ev.error === "string") state.error = "The download stopped. Try again.";
          if (typeof ev.status === "string") state.status = clean(ev.status, 60);
          if (typeof ev.total === "number" && typeof ev.completed === "number" && ev.total > 0) state.percent = Math.min(100, Math.round((ev.completed / ev.total) * 100));
        }
      }
      if (state.status !== "success") state.error ||= "The download stopped. Try again.";
    } catch { state.error ||= "The download stopped. Try again."; }
  })();
}
