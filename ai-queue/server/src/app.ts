/**
 * AI Queue: an Ollama-compatible front door that puts every app's AI requests in one line.
 *
 * Apps point their Ollama address here and add their token. Generation requests (POST /api/chat, /api/generate,
 * /api/embed, /api/embeddings) wait their turn and then go to Ollama one at a time; quick reads (/api/tags,
 * /api/show, /api/ps, /api/version) and model downloads (/api/pull) go straight through. Anything else that
 * Ollama offers (deleting, copying, creating or pushing models) is refused: an app has no business there.
 * GET /queue/position?ticket=… tells an app where its own request stands and which apps are ahead of it.
 *
 * The page at / shows the line (app names, models and how long, never what was asked) and needs no sign-in:
 * there is nothing private on it and nothing to change. Every request to Ollama needs a token [U-06, U-10].
 *
 * Request bodies are not read while they wait: they stay in the caller's connection until it is their turn,
 * then stream to Ollama. So a line of photo requests costs this small container no memory.
 */
import http from "node:http";
import https from "node:https";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { Transform } from "node:stream";
import { appFromAuth } from "./auth.js";
import type { Config } from "./config.js";
import { AiQueue, CancelledError, QueueFullError, WaitTimeoutError } from "./queue.js";
import { log } from "./log.js";

const QUEUED = new Set(["POST /api/chat", "POST /api/generate", "POST /api/embed", "POST /api/embeddings"]);
const PASS = new Set(["GET /api/tags", "GET /api/ps", "GET /api/version", "POST /api/show", "POST /api/pull"]);
/**
 * Header values are checked by length and an allowed set of characters, without regular expressions, so no
 * header can make a check slow [A05-4, A06-3].
 */
const ALNUM = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const only = (s: string, min: number, max: number, allowed: (ch: string) => boolean) => s.length >= min && s.length <= max && [...s].every(allowed);
/** a ticket: 8 to 64 letters, digits, "-" or "_" */
export const validTicket = (s: string) => only(s, 8, 64, (c) => ALNUM.includes(c) || c === "-" || c === "_");
/** a display name: 1 to 40 letters (any alphabet), digits, spaces, ".", "_" or "-" */
export const validLabel = (s: string) => only(s, 1, 40, (c) => c.toLowerCase() !== c.toUpperCase() || ALNUM.includes(c) || " ._-".includes(c));
/** a model name as Ollama writes it, e.g. "qwen2.5vl:3b" or "library/llama3.2" */
export const validModel = (s: string) => only(s, 1, 122, (c) => ALNUM.includes(c) || "._-/:".includes(c)) && ALNUM.includes(s[0]!) && s.split(":").length <= 2;

const SECURITY_HEADERS: Record<string, string> = {
  "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "same-origin",
  "x-frame-options": "SAMEORIGIN",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
};

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
/** The only files served; a fixed list, so no path from a request ever reaches the file system [A01-6]. */
const STATIC: Record<string, { file: string; type: string }> = {
  "/": { file: "index.html", type: "text/html; charset=utf-8" },
  "/status.js": { file: "status.js", type: "text/javascript; charset=utf-8" },
  "/status.css": { file: "status.css", type: "text/css; charset=utf-8" },
  "/icon.svg": { file: "icon.svg", type: "image/svg+xml" },
  // what a phone needs to install the page as an app
  "/manifest.webmanifest": { file: "manifest.webmanifest", type: "application/manifest+json" },
  "/icon-192.png": { file: "icon-192.png", type: "image/png" },
  "/icon-512.png": { file: "icon-512.png", type: "image/png" },
  "/icon-maskable-192.png": { file: "icon-maskable-192.png", type: "image/png" },
  "/icon-maskable-512.png": { file: "icon-maskable-512.png", type: "image/png" },
  "/apple-touch-icon.png": { file: "apple-touch-icon.png", type: "image/png" },
};

function send(res: http.ServerResponse, status: number, body: unknown, type = "application/json; charset=utf-8"): void {
  if (res.headersSent) { res.destroy(); return; }
  const data = typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { ...SECURITY_HEADERS, "content-type": type, "cache-control": "no-store" });
  res.end(data);
}
/** Errors in Ollama's own shape, so Ollama clients show them: {"error": "..."} */
const fail = (res: http.ServerResponse, status: number, error: string) => send(res, status, { error });

/** Failed sign-ins per address: 30 in 10 minutes, then 429 until the window passes [A06-2, A07-4]. */
class AuthThrottle {
  private readonly hits = new Map<string, { n: number; since: number }>();
  constructor(private readonly now: () => number) {}
  blocked(ip: string): boolean { const h = this.hits.get(ip); return !!h && h.n >= 30 && this.now() - h.since < 600_000; }
  failed(ip: string): void {
    const now = this.now(), h = this.hits.get(ip);
    if (!h || now - h.since >= 600_000) this.hits.set(ip, { n: 1, since: now }); else h.n++;
    if (this.hits.size > 5000) for (const [k, v] of this.hits) if (now - v.since >= 600_000) this.hits.delete(k);
  }
}

export interface Deps { now?: () => number }

export function createAiQueueServer(cfg: Config, deps: Deps = {}): { server: http.Server; queue: AiQueue } {
  const now = deps.now ?? Date.now;
  const queue = new AiQueue(cfg, now);
  const throttle = new AuthThrottle(now);
  const upstream = new URL(cfg.ollamaUrl);
  const agent = upstream.protocol === "https:" ? https : http;

  let ollamaSeen: { ok: boolean; at: number } = { ok: false, at: 0 };
  const ollamaUp = (): Promise<boolean> => {
    if (now() - ollamaSeen.at < 15_000) return Promise.resolve(ollamaSeen.ok);
    return new Promise((resolve) => {
      const done = (ok: boolean) => { ollamaSeen = { ok, at: now() }; resolve(ok); };
      const r = agent.get(new URL("/api/version", upstream), { timeout: 3000 }, (res) => { res.resume(); done((res.statusCode ?? 500) < 400); });
      r.on("timeout", () => r.destroy(new Error("timeout")));
      r.on("error", () => done(false));
    });
  };

  /** Sends the request on to Ollama and its answer back, streaming both ways. Resolves when it has ended. */
  const forward = (req: http.IncomingMessage, res: http.ServerResponse, route: string, maxMs: number): Promise<void> => new Promise((resolve) => {
    const [method, p] = route.split(" ") as [string, string];
    const headers: http.OutgoingHttpHeaders = { accept: req.headers.accept ?? "application/json" };
    if (req.headers["content-type"]) headers["content-type"] = req.headers["content-type"];
    if (req.headers["content-length"]) headers["content-length"] = req.headers["content-length"];
    let settled = false;
    const end = () => { if (!settled) { settled = true; clearTimeout(timer); resolve(); } };
    const up = agent.request(new URL(p, upstream), { method, headers }, (ur) => {
      const status = ur.statusCode ?? 502;
      if (status >= 300 && status < 400) { ur.resume(); fail(res, 502, "Ollama answered with a redirect, which is not followed."); end(); return; }
      res.writeHead(status, { ...SECURITY_HEADERS, "content-type": ur.headers["content-type"] ?? "application/json", "cache-control": "no-store" });
      ur.pipe(res);
      ur.on("end", end);
      ur.on("error", () => { res.destroy(); end(); });
    });
    const timer = setTimeout(() => { up.destroy(new Error("run timeout")); }, maxMs);
    timer.unref?.();
    up.on("error", (e) => {
      if (!res.headersSent) fail(res, (e as Error).message === "run timeout" ? 504 : 502, (e as Error).message === "body too large" ? "The request is too large." : "Ollama isn't answering. Start the Ollama app.");
      else res.destroy();
      if (!["body too large", "caller left"].includes((e as Error).message)) log("upstream_error", { route, reason: (e as Error).message.slice(0, 60) });
      end();
    });
    // the caller hung up (Stop, its own timeout): Ollama stops generating when its connection closes
    res.on("close", () => { if (!res.writableFinished) up.destroy(new Error("caller left")); end(); });
    let bytes = 0;
    const cap = new Transform({ transform(chunk: Buffer, _enc, cb) { bytes += chunk.length; if (bytes > cfg.maxBodyBytes) { cb(new Error("body too large")); return; } cb(null, chunk); } });
    cap.on("error", (e) => { if (!res.headersSent) fail(res, 413, "The request is too large."); up.destroy(e); end(); });
    req.pipe(cap).pipe(up);
  });

  const server = http.createServer((req, res) => {
    void handle(req, res).catch((e: unknown) => {
      log("error", { reason: e instanceof Error ? e.message.slice(0, 80) : "unknown" });
      if (!res.headersSent) fail(res, 500, "Something went wrong."); else res.destroy();
    });
  });
  // A waiting request's body is read only when its turn comes, so Node's limit on how long a whole request may
  // take to arrive (5 minutes by default) must not apply; headers still have to arrive quickly.
  server.requestTimeout = 0;
  server.headersTimeout = 30_000;
  server.timeout = 0;

  async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://localhost");
    const method = req.method ?? "GET";
    const route = `${method} ${url.pathname}`;
    const ip = req.socket.remoteAddress ?? "";

    if (method === "GET" && url.pathname === "/health") { send(res, 200, { ok: true }); return; }
    if ((method === "GET" || method === "HEAD") && STATIC[url.pathname]) {
      const s = STATIC[url.pathname]!;
      send(res, 200, fs.readFileSync(path.join(PUBLIC_DIR, s.file)), s.type);
      return;
    }
    if (method === "GET" && url.pathname === "/status.json") { send(res, 200, { ...queue.snapshot(), ollama: await ollamaUp() }); return; }

    if (!url.pathname.startsWith("/api/") && !url.pathname.startsWith("/queue/")) { fail(res, 404, "Not found."); return; }

    // ---- everything below needs an app token [A01-1: deny by default]
    if (throttle.blocked(ip)) { fail(res, 429, "Too many failed attempts. Wait a few minutes."); return; }
    const app = appFromAuth(cfg.clientKey, req.headers.authorization);
    if (!app) { throttle.failed(ip); log("auth_refused", { route, ip }); fail(res, 401, "This app has no valid token for the AI queue."); return; }

    if (route === "GET /queue/position") {
      const t = url.searchParams.get("ticket") ?? "";
      if (!validTicket(t)) { fail(res, 400, "Give the request's ticket."); return; }
      const p = queue.position(app, t);
      if (!p) { fail(res, 404, "No such request in the line."); return; }
      send(res, 200, p);
      return;
    }
    if (route === "GET /queue/status") { send(res, 200, queue.snapshot()); return; }

    if (PASS.has(route)) { await forward(req, res, route, route === "POST /api/pull" ? 6 * 3600_000 : 60_000); return; }
    if (!QUEUED.has(route)) { log("refused", { app, route: route.slice(0, 60) }); fail(res, 404, "Not available through the AI queue."); return; }

    const length = Number(req.headers["content-length"] ?? 0);
    if (Number.isFinite(length) && length > cfg.maxBodyBytes) { fail(res, 413, "The request is too large."); return; }
    const given = String(req.headers["x-queue-ticket"] ?? "");
    const label = String(req.headers["x-queue-label"] ?? "").trim();
    const model = String(req.headers["x-queue-model"] ?? "").trim();
    const ticket = { id: validTicket(given) ? given : randomBytes(12).toString("base64url"), app, label: validLabel(label) ? label : app, model: validModel(model) ? model : "" };

    const gone = new AbortController();
    res.on("close", () => { if (!res.writableFinished) gone.abort(); });
    const queuedAt = now();
    log("queued", { app, model: ticket.model, route, waiting: queue.snapshot().waiting.length });
    let release: () => void;
    try {
      release = await queue.enter(ticket, gone.signal);
    } catch (e) {
      if (e instanceof QueueFullError) { log("refused", { app, reason: "full" }); fail(res, 503, `The AI queue is full. ${e.message} Try again later.`); return; }
      if (e instanceof WaitTimeoutError) { log("refused", { app, reason: "wait_timeout" }); fail(res, 504, "Waited too long for Ollama. Try again later."); return; }
      if (e instanceof CancelledError) { log("finished", { app, model: ticket.model, outcome: "left_while_waiting", waitedMs: now() - queuedAt }); return; }
      throw e;
    }
    const startedAt = now();
    log("running", { app, model: ticket.model, route, waitedMs: startedAt - queuedAt });
    try {
      await forward(req, res, route, cfg.maxRunMs);
    } finally {
      release();
      log("finished", { app, model: ticket.model, route, status: res.statusCode, waitedMs: startedAt - queuedAt, ranMs: now() - startedAt });
    }
  }

  return { server, queue };
}
