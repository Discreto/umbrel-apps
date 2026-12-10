import dns from "node:dns/promises";
import net from "node:net";
import { HttpError } from "../security/http.js";
import { stopped, type AiClient, type ToolCall } from "./client.js";
import { longFetch } from "./long-fetch.js";
import { ollamaRoute } from "./queue.js";

/** Where Ollama runs when installed from the Umbrel App Store (its container on Umbrel's app network). */
export const DEFAULT_OLLAMA_URL = "http://ollama_ollama_1:11434";
/** Models that fit a home server's memory, smallest first. Names as in the Ollama library. */
export const SUGGESTED_OLLAMA_MODELS = [
  { name: "qwen3:8b", size: "about 5.2 GB", note: "Most accurate that fits 12 GB of memory. Slow on a CPU." },
  { name: "qwen2.5:7b", size: "about 4.7 GB", note: "Very close to qwen3:8b, dependable structured answers. Slow on a CPU." },
  { name: "qwen3:4b", size: "about 2.6 GB", note: "Good middle ground: clearly better than the 3B models, still fairly quick." },
  { name: "gemma3:4b", size: "about 3.3 GB", note: "Similar to qwen3:4b." },
  { name: "qwen2.5:3b", size: "about 2 GB", note: "Fastest, but misses more." },
  { name: "llama3.2:3b", size: "about 2 GB", note: "Fast, but misses more." },
] as const;
export const OLLAMA_MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._\-/]{0,80}(:[A-Za-z0-9._-]{1,40})?$/;

// A local model on a CPU can need minutes for one CV: generous timeout, small responses.
const CHAT_TIMEOUT_MS = 15 * 60_000;
// Through the shared AI Queue the wait for other apps comes first (a MyCollections photo run alone can take a
// quarter of an hour on a CPU), so the whole call may take up to 3 hours.
const QUEUED_CHAT_TIMEOUT_MS = 180 * 60_000;
const SMALL_TIMEOUT_MS = 15_000;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

/**
 * The Ollama address is set by the signed-in owner, and it points at the local network on
 * purpose (that is where Ollama runs), so private and Docker addresses are allowed. What stays
 * blocked [A01-4]: anything but http(s), credentials, paths or queries in the URL, and addresses
 * that are never an Ollama server: link-local / cloud metadata (169.254.0.0/16, fe80::/10),
 * "this host" (0.0.0.0, ::) and multicast; checked again after DNS resolution. Redirects are
 * refused on every request, and only Ollama's own API paths are ever called.
 */
export async function checkOllamaUrl(raw: string): Promise<string> {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new HttpError(400, "bad_request", "Enter the Ollama address, for example http://ollama_ollama_1:11434.");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new HttpError(400, "bad_request", "The Ollama address must start with http:// or https://.");
  if (u.username || u.password || u.search || u.hash || (u.pathname !== "/" && u.pathname !== "")) {
    throw new HttpError(400, "bad_request", "Enter only the Ollama address and port, without a path, for example http://ollama_ollama_1:11434.");
  }
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!host || host.length > 253) throw new HttpError(400, "bad_request", "The Ollama address has no host name.");
  let addresses: string[];
  try {
    addresses = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true, verbatim: true })).map((a) => a.address);
  } catch {
    throw new HttpError(400, "ollama_unreachable", `Can't find "${host}". Is Ollama installed and running? On Umbrel the address is ${DEFAULT_OLLAMA_URL}.`);
  }
  if (!addresses.length || addresses.some(blockedAddress)) throw new HttpError(400, "bad_request", "That address can't be used for Ollama.");
  return `${u.protocol}//${u.host}`;
}

function blockedAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a = 0, b = 0] = ip.split(".").map(Number);
    return a === 0 || (a === 169 && b === 254) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith("::ffff:")) return blockedAddress(v.slice(7));
  return v === "::" || v.startsWith("fe8") || v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb") || v.startsWith("ff");
}

async function request(url: string, init: { method: string; body?: unknown; timeoutMs: number; stop?: AbortSignal; headers?: Record<string, string> }): Promise<Response> {
  try {
    return await longFetch(url, {
      method: init.method,
      headers: { ...(init.body === undefined ? {} : { "content-type": "application/json" }), ...init.headers },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      redirect: "error",
      signal: init.stop ? AbortSignal.any([AbortSignal.timeout(init.timeoutMs), init.stop]) : AbortSignal.timeout(init.timeoutMs),
    });
  } catch (e) {
    if (init.stop?.aborted) throw stopped();
    if ((e as Error).name === "TimeoutError") throw new HttpError(504, "ai_timeout", "The local model took too long to answer. Try a smaller model.");
    throw new HttpError(503, "ai_unreachable", "Ollama isn't answering: it may be stopped. Open your Umbrel, start the Ollama app, then try again. (Also check the address in Settings → AI.)");
  }
}

async function readCapped(res: Response): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_RESPONSE_BYTES) {
      await reader.cancel();
      throw new HttpError(502, "ai_error", "The local model's answer was too large.");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Models installed in Ollama (GET /api/tags). */
export async function listOllamaModels(baseUrl: string): Promise<{ name: string; sizeBytes: number; parameters: string }[]> {
  const res = await request(`${baseUrl}/api/tags`, { method: "GET", timeoutMs: SMALL_TIMEOUT_MS });
  if (!res.ok) throw new HttpError(502, "ai_error", `Ollama answered with an error (${res.status}). Is this really Ollama?`);
  let json: { models?: { name?: unknown; size?: unknown; details?: { parameter_size?: unknown } }[] };
  try {
    json = JSON.parse(await readCapped(res));
  } catch {
    throw new HttpError(502, "ai_error", "That address answered, but not like Ollama.");
  }
  return (Array.isArray(json.models) ? json.models : [])
    .filter((m) => typeof m.name === "string" && OLLAMA_MODEL_RE.test(m.name))
    .slice(0, 200)
    .map((m) => ({ name: m.name as string, sizeBytes: typeof m.size === "number" ? m.size : 0, parameters: typeof m.details?.parameter_size === "string" ? m.details.parameter_size.slice(0, 20) : "" }));
}

/** One model download at a time, followed in the background (POST /api/pull, streamed progress). */
export interface PullState { model: string; status: "running" | "done" | "failed"; completedBytes: number; totalBytes: number; message: string; startedAt: number }
let pull: PullState | null = null;
export const pullState = (): PullState | null => pull;

export function startOllamaPull(baseUrl: string, model: string): PullState {
  if (pull?.status === "running") throw new HttpError(409, "conflict", `Already downloading ${pull.model}. Wait for it to finish.`);
  const state: PullState = { model, status: "running", completedBytes: 0, totalBytes: 0, message: "Starting…", startedAt: Date.now() };
  pull = state;
  void (async () => {
    try {
      const res = await request(`${baseUrl}/api/pull`, { method: "POST", body: { model, stream: true }, timeoutMs: 6 * 3600_000 });
      if (!res.ok || !res.body) throw new HttpError(502, "ai_error", `Ollama refused the download (${res.status}). Check the model name.`);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          let ev: { status?: unknown; total?: unknown; completed?: unknown; error?: unknown };
          try { ev = JSON.parse(line); } catch { continue; }
          if (typeof ev.error === "string") throw new HttpError(502, "ai_error", ev.error.slice(0, 200));
          if (typeof ev.status === "string") state.message = ev.status.slice(0, 120);
          if (typeof ev.total === "number") state.totalBytes = ev.total;
          if (typeof ev.completed === "number") state.completedBytes = ev.completed;
          if (ev.status === "success") state.status = "done";
        }
        if (buf.length > 64_000) buf = "";
      }
      if (state.status !== "done") throw new HttpError(502, "ai_error", "The download stopped before it finished.");
    } catch (e) {
      state.status = "failed";
      state.message = e instanceof HttpError ? e.message : "The download failed.";
    }
  })();
  return state;
}

/**
 * Runs the "tool call" with a local model: Ollama's structured outputs (format = the tool's JSON
 * schema) make the model answer with exactly that JSON. Nothing is executed; the answer is parsed
 * and then validated by the caller like any other model output [L-01].
 */
function failure(why: string): HttpError {
  if (/unsupported device|16-bit storage|vulkan|cuda|gpu/i.test(why)) {
    return new HttpError(502, "ai_error", `Ollama couldn't load the model on the graphics card (${why}). Turn off "Use the graphics card" in Settings → AI provider.`);
  }
  if (/memory|out of memory|oom/i.test(why)) return new HttpError(502, "ai_error", `Not enough memory for this model (${why}). Try a smaller model.`);
  return new HttpError(502, "ai_error", why ? `Ollama: ${why}` : "The local model returned an error. Check the Ollama app's logs, or try a smaller model.");
}

/** Joins Ollama's streamed chat answer (one JSON object per line), capped at MAX_RESPONSE_BYTES. */
async function readStream(res: Response): Promise<{ content: string; doneReason: string }> {
  if (!res.body) return { content: "", doneReason: "" };
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "", content = "", doneReason = "", total = 0;
  const line = (raw: string) => {
    const t = raw.trim();
    if (!t) return;
    let ev: { message?: { content?: unknown }; done?: unknown; done_reason?: unknown; error?: unknown };
    try { ev = JSON.parse(t); } catch { throw new HttpError(502, "ai_error", "Ollama sent an unreadable answer."); }
    if (typeof ev.error === "string") throw failure(ollamaError(JSON.stringify({ error: ev.error })));
    if (typeof ev.message?.content === "string") content += ev.message.content;
    if (ev.done === true && typeof ev.done_reason === "string") doneReason = ev.done_reason;
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES * 4) throw new HttpError(502, "ai_error", "The local model's answer was too large.");
      buf += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) { line(buf.slice(0, nl)); buf = buf.slice(nl + 1); }
      if (content.length > MAX_RESPONSE_BYTES) throw new HttpError(502, "ai_error", "The local model's answer was too large.");
    }
    line(buf);
  } catch (e) {
    await reader.cancel().catch(() => {});
    if (e instanceof HttpError) throw e;
    if ((e as Error).name === "AbortError") throw stopped();
    if ((e as Error).name === "TimeoutError") throw new HttpError(504, "ai_timeout", "The local model took too long to answer. Try a smaller model or fewer criteria.");
    throw new HttpError(503, "ai_unreachable", "The connection to Ollama broke off while the model was answering.");
  }
  return { content, doneReason };
}

/** Ollama's own error message ({"error": "..."}), shortened and without control characters, for the person to see. */
function ollamaError(text: string): string {
  try {
    const e = JSON.parse(text) as { error?: unknown };
    return typeof e.error === "string" ? e.error.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 200) : "";
  } catch {
    return "";
  }
}

export class OllamaClient implements AiClient {
  readonly local = true;
  /** useGpu false (the default) asks Ollama to keep the whole model on the CPU (num_gpu 0): many home
   *  servers have an integrated GPU Ollama detects but can't run models on (e.g. Intel HD 4600). */
  constructor(private readonly baseUrl: string, public readonly model: string, private readonly useGpu = false, private readonly fetcher: typeof fetch = longFetch) {}

  async callTool(call: ToolCall): Promise<unknown> {
    // Streamed: on a CPU the full answer can take longer than 5 minutes, and Node's fetch gives up
    // when no response has started after 5 minutes. With streaming, tokens arrive every second.
    // through the shared AI Queue when it is installed (ai/queue.ts), otherwise straight to Ollama
    const route = await ollamaRoute(this.baseUrl, DEFAULT_OLLAMA_URL, { model: this.model }, this.fetcher);
    const res = await request(`${route.base ?? this.baseUrl}/api/chat`, {
      method: "POST",
      timeoutMs: route.queued ? QUEUED_CHAT_TIMEOUT_MS : CHAT_TIMEOUT_MS,
      stop: call.signal,
      headers: route.headers,
      body: {
        model: this.model,
        stream: true,
        // thinking models (qwen3, deepseek-r1) would first write long reasoning: answer directly
        ...(/^(qwen3|deepseek-r1|magistral)/i.test(this.model) ? { think: false } : {}),
        format: call.tool.input_schema,
        options: { temperature: 0, num_ctx: 16384, num_predict: call.maxTokens, ...(this.useGpu ? {} : { num_gpu: 0 }) },
        messages: [
          { role: "system", content: `${call.system}\n\nAnswer only with JSON for "${call.tool.name}": ${call.tool.description}` },
          { role: "user", content: call.user },
        ],
      },
    });
    if (res.status >= 400) {
      const text = await readCapped(res);
      if (res.status === 404) throw new HttpError(409, "ai_not_configured", `The model "${this.model}" isn't downloaded in Ollama. Download it in Settings.`);
      throw failure(ollamaError(text));
    }
    const { content, doneReason } = await readStream(res);
    if (doneReason === "length") throw new HttpError(502, "ai_error", "The local model's answer was cut off. Try fewer criteria.");
    if (!content.trim()) throw new HttpError(502, "ai_error", "The local model did not return an answer.");
    try {
      return JSON.parse(content);
    } catch {
      throw new HttpError(502, "ai_error", "The local model did not return a structured answer. Try another model.");
    }
  }
}
