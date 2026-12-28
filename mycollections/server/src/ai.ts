/**
 * The AI behind "Suggest from the photo" (research in ai/research/pipeline.ts). Three providers, chosen in Settings:
 * - Ollama on your own Umbrel with a vision model (default; the photo never leaves your network),
 * - Claude (Anthropic) with your API key (faster; the photo is sent to Anthropic),
 * - Gemini (Google) with your API key (1.14.0; fast, structured JSON answers; the photo is sent to Google).
 * The answer is plain text, length-capped and shown as text only (never HTML) [L-01].
 * Text in photos and on web pages is data, not instructions [L-02].
 */
import dns from "node:dns/promises";
import net from "node:net";
import { getSetting, setSetting, type DB } from "./db.js";
import { apiKey, saveApiKey } from "./apis.js";
import { HttpError } from "./security/http.js";

export const DEFAULT_OLLAMA_URL = "http://ollama_ollama_1:11434";
import { aiDefaults } from "./config.js";
import { longFetch } from "./ai/long-fetch.js";
import { researchItem, type ResearchIo, type Trace } from "./ai/research/pipeline.js";
import { DEFAULT_GEMINI_MODEL, GEMINI_MODEL_RE, type GoogleRefusal } from "./ai/gemini.js";
import { decodeEntities } from "./ai/research/entities.js";

export const AI_PROVIDERS = ["ollama", "anthropic", "gemini"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];
/** The provider saved in Settings → AI (Ollama when none is saved). */
export const providerOf = (v: string | undefined): AiProvider => ((AI_PROVIDERS as readonly string[]).includes(v ?? "") ? (v as AiProvider) : "ollama");

/** Vision models that fit a home server, as named in the Ollama library. */
export const VISION_MODELS = [
  { name: "qwen2.5vl:3b", size: "about 3.2 GB", note: "Good descriptions, reads text on items well; the best start." },
  { name: "gemma3:4b", size: "about 3.3 GB", note: "Similar quality, a little slower." },
  { name: "llava:7b", size: "about 4.7 GB", note: "The classic vision model; wordier." },
  { name: "moondream", size: "about 1.7 GB", note: "Smallest and fastest; short descriptions." },
] as const;
export const CLAUDE_MODELS = ["claude-haiku-5-5", "claude-sonnet-5-5"] as const;
export const OLLAMA_MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._\-/]{0,80}(:[A-Za-z0-9._-]{1,40})?$/;

/** Text-only models for reading the pages and writing (1.9.0): smaller context, no photo, a little faster on a CPU. */
export const TEXT_MODELS = [
  { name: "qwen2.5:3b", size: "about 1.9 GB", note: "Fast on a CPU; good British English and European Portuguese." },
  { name: "llama3.2:3b", size: "about 2.0 GB", note: "Similar speed; weaker Portuguese." },
] as const;

export interface AiSettings { provider: AiProvider; /** Gemini's model (1.14.0) */ geminiModel: string; ollamaUrl: string; ollamaModel: string; /** "" = the vision model writes too */ ollamaTextModel: string; claudeModel: (typeof CLAUDE_MODELS)[number]; /** 1.20.0: Gemini searches Google itself */ googleSearch: boolean; keySet: boolean; keyHint: string }

export function readAi(db: DB, settingsKey: Buffer): AiSettings {
  const key = aiKey(db, settingsKey);
  const cm = getSetting(db, "claude_model")?.value;
  return {
    provider: providerOf(getSetting(db, "ai_provider")?.value),
    geminiModel: geminiModelOf(getSetting(db, "gemini_model")?.value),
    ollamaUrl: getSetting(db, "ollama_url")?.value ?? DEFAULT_OLLAMA_URL,
    ollamaModel: getSetting(db, "ollama_model")?.value ?? aiDefaults().OLLAMA_VISION_MODEL ?? VISION_MODELS[0].name,
    // 1.9.0: the text model by default; until it is downloaded the vision model writes (ai/chat.ts)
    ollamaTextModel: getSetting(db, "ollama_text_model")?.value ?? aiDefaults().OLLAMA_TEXT_MODEL ?? TEXT_MODELS[0].name,
    claudeModel: (CLAUDE_MODELS as readonly string[]).includes(cm ?? "") ? (cm as AiSettings["claudeModel"]) : CLAUDE_MODELS[0],
    // 1.20.0: with Gemini, Gemini searches Google itself (Google Search grounding); on unless turned off
    googleSearch: getSetting(db, "google_search")?.value !== "0",
    keySet: !!key, keyHint: key ? `…${key.slice(-4)}` : "",
  };
}
const aiKey = (db: DB, settingsKey: Buffer) => apiKey(db, settingsKey, "anthropic");
/** The Gemini model: the saved one, else GEMINI_MODEL from the environment, else the default (a valid name only). */
export function geminiModelOf(saved: string | undefined): string {
  for (const m of [saved, aiDefaults().GEMINI_MODEL]) if (m && GEMINI_MODEL_RE.test(m)) return m;
  return DEFAULT_GEMINI_MODEL;
}
export function saveAi(db: DB, settingsKey: Buffer, v: { provider: AiSettings["provider"]; ollamaUrl: string; ollamaModel: string; ollamaTextModel?: string; claudeModel: AiSettings["claudeModel"]; geminiModel?: string; key?: string | null }) {
  setSetting(db, "ai_provider", v.provider);
  if (v.geminiModel !== undefined) setSetting(db, "gemini_model", v.geminiModel);
  setSetting(db, "ollama_url", v.ollamaUrl);
  setSetting(db, "ollama_model", v.ollamaModel);
  if (v.ollamaTextModel !== undefined) setSetting(db, "ollama_text_model", v.ollamaTextModel);
  setSetting(db, "claude_model", v.claudeModel);
  if (v.key === null) saveApiKey(db, settingsKey, "anthropic", null);
  else if (v.key) saveApiKey(db, settingsKey, "anthropic", v.key);
}

/**
 * The Ollama address points at your network on purpose (that is where Ollama runs), so private and
 * Docker addresses are allowed. Blocked [A01-4]: anything but http(s), credentials, paths or queries,
 * and addresses that are never an Ollama server (link-local / cloud metadata, "this host", multicast),
 * checked again after DNS resolution. Redirects are refused and only Ollama's API paths are called.
 */
export async function checkOllamaUrl(raw: string): Promise<string> {
  return checkServiceUrl(raw, "Ollama", `for example ${DEFAULT_OLLAMA_URL}`, `Is Ollama installed and running? On Umbrel the address is ${DEFAULT_OLLAMA_URL}.`);
}
/** The same rules for any service on your network (Ollama; SearXNG from 1.14.0): its base address, or a clear 400. */
export async function checkServiceUrl(raw: string, name: string, example = "for example http://searxng_web_1:8080", missing = `Is ${name} running?`): Promise<string> {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { throw new HttpError(400, "bad_request", `Enter the ${name} address, ${example}.`); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new HttpError(400, "bad_request", `The ${name} address must start with http:// or https://.`);
  if (u.username || u.password || u.search || u.hash || (u.pathname !== "/" && u.pathname !== "")) throw new HttpError(400, "bad_request", `Enter only the ${name} address and port, without a path.`);
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!host || host.length > 253) throw new HttpError(400, "bad_request", `The ${name} address has no host name.`);
  let addresses: string[];
  try { addresses = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true, verbatim: true })).map((a) => a.address); }
  catch { throw new HttpError(400, name === "Ollama" ? "ollama_unreachable" : "service_unreachable", `Can't find "${host}". ${missing}`); }
  if (!addresses.length || addresses.some(blockedAddress)) throw new HttpError(400, "bad_request", `That address can't be used for ${name}.`);
  return `${u.protocol}//${u.host}`;
}
function blockedAddress(ip: string): boolean {
  if (net.isIPv4(ip)) { const [a = 0, b = 0] = ip.split(".").map(Number); return a === 0 || (a === 169 && b === 254) || a >= 224; }
  const v = ip.toLowerCase();
  if (v.startsWith("::ffff:")) return blockedAddress(v.slice(7));
  return v === "::" || v.startsWith("fe8") || v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb") || v.startsWith("ff");
}

/** The owner's rarity scale (plus "scarce" and "unique", kept for items rated before it). */
export const RARITIES = ["common", "uncommon", "rare", "very rare", "extremely rare", "unknown"] as const;

export type Level = "high" | "medium" | "low" | "unverified";
/** A confidence level, its reason in English (for the report) and as fixed texts with values (the page translates those). */
export interface Rating { level: Level; why: string; parts: { k: string; v?: Record<string, string | number> }[] }
export interface Suggestion {
  name: string; category: string;
  /** the country only when the item shows it; a place shown on it (a city, a venue) */
  country: string; place: string;
  /** where it comes from (1.5.0), each from pages about this item (year: or "c. 2016" from a year printed on it) */
  year: string; maker: string; series: string; catalogueRef: string; catalogueUrl: string;
  /** only when a source says so: rarity in the scale's own words; value in euros from price guides or sold listings */
  rarity: (typeof RARITIES)[number] | ""; valueLowCents: number | null; valueHighCents: number | null; /** the average of the prices found (1.5.10) */ valueAvgCents?: number | null;
  condition: string;
  /** the clearly legible text on the item, as written (kept in the item's notes when used) */
  inscriptions: string[];
  /** 1.19.1: what the photo shows, for the specifications (British English; the form translates them) */
  specs?: { material: string; colours: string; hardware: string; attachment: string };
  /** which websites each detail came from ("photo" for a year printed on the item) */
  from: Record<"year" | "maker" | "series" | "catalogue" | "rarity" | "value", string[]>;
  /** pages about this same item in collector catalogues, shops and listings */
  similar: { title: string; url: string }[];
  /** the whole report (markdown, plain text only), shown in the item and kept with it when used */
  report: string;
  /** the research's three confidence ratings and what it found (research/pipeline.ts) */
  research?: { searched: boolean; visual: Rating; historical: Rating; provenance: Rating; sources: number; verified: number; /** "off", "failed" or "N pages" (no content) */ imageSearch?: string;
    /** 1.20.6: with Gemini, the Google searches left today and this month (counted here, against the owner's caps) */ geminiLeft?: { /** 1.25.1: refused by Google today */ refused?: number; day: number; month: number; capDay: number; capMonth: number };
    /** 1.25.0: Google asked to slow down during this run: when it can be searched again (ms) */ retryAt?: number; /** 1.25.1: what Google answered when it refused the search */ refusal?: GoogleRefusal };
}

/**
 * The report as kept and shown: markdown as plain text, no HTML at all, control characters out, at most
 * 20,000 characters. The page renders it with its own small markdown reader (no HTML from the model).
 */
export function cleanReport(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return decodeEntities(raw).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").replace(/<[^<>]{0,200}>/g, "").replace(/[<>]/g, "").replace(/\n{4,}/g, "\n\n\n").trim().slice(0, 20_000);
}

/** Text the model gave, tidied: no control characters, HTML or markdown, at most 1,500 characters (savable as item text). */
export function cleanDescription(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const text = decodeEntities(raw);
  // no markup at all: tags go, then any stray < or > (item text never holds them), then markdown signs
  return text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").replace(/<[^<>]{0,200}>/g, "").replace(/[<>]/g, "").replace(/[*_#`]+/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, 1500);
}

export type AiFetch = typeof fetch;

/** The item's photos, at most this many, go to the AI together. */
export const MAX_AI_PHOTOS = 4;

/**
 * Identify, research and describe an item from its photos (JPEG/PNG/WebP bytes): research/pipeline.ts.
 * Throws a clear HttpError when the AI isn't set up or fails.
 */
export async function describeItem(db: DB, settingsKey: Buffer, photos: { bytes: Buffer; mime: string }[], collection: string, io: ResearchIo): Promise<{ suggestion: Suggestion; model: string; provider: string; trace: Trace }> {
  return researchItem(db, settingsKey, photos.slice(0, MAX_AI_PHOTOS), collection, io);
}

/** Model downloads in progress (memory only), shown in Settings → AI. */
const pulls = new Map<string, { status: string; percent: number | null; error: string; at: number }>();
export const pullStatus = () => [...pulls.entries()].map(([model, p]) => ({ model, ...p }));

/** Ask Ollama to download a model. The download streams in the background (closing it would cancel it). */
export async function pullModel(db: DB, settingsKey: Buffer, model: string, fetcher: AiFetch = longFetch): Promise<void> {
  if (!OLLAMA_MODEL_RE.test(model)) throw new HttpError(400, "bad_request", "That isn't a model name.");
  const cur = pulls.get(model);
  if (cur && !cur.error && cur.status !== "success") return;
  const base = await checkOllamaUrl(readAi(db, settingsKey).ollamaUrl);
  let res: Response;
  try {
    res = await fetcher(`${base}/api/pull`, { method: "POST", redirect: "error", signal: AbortSignal.timeout(6 * 3600_000), headers: { "content-type": "application/json" }, body: JSON.stringify({ model, stream: true }) });
  } catch { throw new HttpError(503, "ai_unreachable", "Ollama isn't answering. Start the Ollama app on your Umbrel."); }
  if (!res.ok || !res.body) throw new HttpError(502, "ai_error", "Ollama couldn't start the download.");
  const state = { status: "starting", percent: null as number | null, error: "", at: Date.now() };
  pulls.set(model, state);
  void (async () => {
    const reader = res.body!.getReader(), dec = new TextDecoder();
    let buf = "";
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
          try {
            const ev = JSON.parse(line) as { status?: unknown; total?: unknown; completed?: unknown; error?: unknown };
            if (typeof ev.error === "string") state.error = cleanDescription(ev.error).slice(0, 200);
            if (typeof ev.status === "string") state.status = ev.status.slice(0, 60);
            if (typeof ev.total === "number" && typeof ev.completed === "number" && ev.total > 0) state.percent = Math.round((ev.completed / ev.total) * 100);
            state.at = Date.now();
          } catch { /* partial line */ }
        }
      }
    } catch { state.error ||= "The download stopped. Try again."; }
  })();
}

/** Ollama's refusal when a text-only model gets a photo ("Multimodal data provided, but model does not support multimodal requests"). */
export const NOT_VISION = /multimodal|does not support (images|vision)|image input is not supported/i;

/**
 * The models Ollama already has, and whether each can read photos: Ollama lists "vision" among a model's
 * capabilities (/api/show). null when this Ollama doesn't say (older versions).
 */
export async function ollamaModels(db: DB, settingsKey: Buffer, fetcher: AiFetch = longFetch): Promise<{ name: string; vision: boolean | null }[]> {
  const base = await checkOllamaUrl(readAi(db, settingsKey).ollamaUrl);
  let names: string[];
  try {
    const res = await fetcher(`${base}/api/tags`, { redirect: "error", signal: AbortSignal.timeout(10_000) });
    const j = (await res.json()) as { models?: { name?: unknown }[] };
    names = (j.models ?? []).map((m) => String(m.name ?? "")).filter((n) => OLLAMA_MODEL_RE.test(n)).slice(0, 100);
  } catch { throw new HttpError(503, "ai_unreachable", "Ollama isn't answering. Start the Ollama app on your Umbrel, or check the address."); }
  return Promise.all(names.map(async (name) => {
    try {
      const res = await fetcher(`${base}/api/show`, { method: "POST", redirect: "error", signal: AbortSignal.timeout(10_000), headers: { "content-type": "application/json" }, body: JSON.stringify({ model: name }) });
      if (!res.ok) return { name, vision: null };
      const caps = ((await res.json()) as { capabilities?: unknown }).capabilities;
      return { name, vision: Array.isArray(caps) ? caps.includes("vision") : null };
    } catch { return { name, vision: null }; }
  }));
}
