import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAiQueueServer } from "../server/src/app.js";
import { tokenFor } from "../server/src/auth.js";
import type { Config } from "../server/src/config.js";

const KEY = "k".repeat(64);
const auth = (app: string) => ({ authorization: `Bearer ${tokenFor(KEY, app)}` });

/** A stand-in for Ollama: /api/chat answers when the test says so; records what it got. */
function fakeOllama() {
  const pending: { body: string; res: http.ServerResponse; headers: http.IncomingHttpHeaders }[] = [];
  const seen: string[] = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => { body += c; });
    req.on("end", () => {
      seen.push(`${req.method} ${req.url}`);
      if (req.url === "/api/chat" || req.url === "/api/generate") { pending.push({ body, res, headers: req.headers }); return; }
      if (req.url === "/api/tags") { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ models: [{ name: "m:1" }] })); return; }
      if (req.url === "/api/version") { res.writeHead(200, { "content-type": "application/json" }); res.end('{"version":"0"}'); return; }
      res.writeHead(404); res.end();
    });
  });
  return { server, pending, seen };
}

let ollama: ReturnType<typeof fakeOllama>;
let base = "";
let stop: () => Promise<void>;
let cfg: Config;

async function listen(s: http.Server): Promise<number> {
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  return (s.address() as AddressInfo).port;
}

beforeEach(async () => {
  ollama = fakeOllama();
  const op = await listen(ollama.server);
  cfg = { port: 0, ollamaUrl: `http://127.0.0.1:${op}`, clientKey: KEY, maxWaiting: 4, maxWaitingPerApp: 3, maxWaitMs: 60_000, maxRunMs: 60_000, maxBodyBytes: 1024 };
  const { server } = createAiQueueServer(cfg);
  const p = await listen(server);
  base = `http://127.0.0.1:${p}`;
  stop = async () => {
    server.closeAllConnections(); ollama.server.closeAllConnections();
    await Promise.all([new Promise((r) => server.close(r)), new Promise((r) => ollama.server.close(r))]);
  };
});
afterEach(async () => { await stop(); });

const until = async (f: () => boolean, ms = 3000) => { const end = Date.now() + ms; while (!f()) { if (Date.now() > end) throw new Error("timed out"); await new Promise((r) => setTimeout(r, 10)); } };
const chat = (app: string, ticket: string, extra: Record<string, string> = {}, body = '{"model":"m:1","messages":[]}') =>
  fetch(`${base}/api/chat`, { method: "POST", headers: { ...auth(app), "content-type": "application/json", "x-queue-ticket": ticket, ...extra }, body });

describe("AI Queue server", () => {
  it("needs an app token for anything that reaches Ollama (401), and refuses Ollama's admin routes (404)", async () => {
    expect((await fetch(`${base}/api/tags`)).status).toBe(401);
    expect((await fetch(`${base}/api/chat`, { method: "POST", body: "{}" })).status).toBe(401);
    expect((await fetch(`${base}/queue/position?ticket=abcdefgh`)).status).toBe(401);
    const wrong = tokenFor("z".repeat(64), "mycollections");
    expect((await fetch(`${base}/api/tags`, { headers: { authorization: `Bearer ${wrong}` } })).status).toBe(401);
    expect((await fetch(`${base}/api/delete`, { method: "DELETE", headers: auth("a") })).status).toBe(404);
    expect((await fetch(`${base}/api/create`, { method: "POST", headers: auth("a"), body: "{}" })).status).toBe(404);
    expect((await fetch(`${base}/api/copy`, { method: "POST", headers: auth("a"), body: "{}" })).status).toBe(404);
    expect(ollama.seen).toEqual([]);
  });

  it("serves what a phone needs to install the page, and no other file", async () => {
    const page = await fetch(`${base}/`);
    expect(await page.text()).toContain('<link rel="manifest" href="/manifest.webmanifest" crossorigin="use-credentials">');
    expect(page.headers.get("content-security-policy")).toContain("manifest-src 'self'");
    const manifest = await (await fetch(`${base}/manifest.webmanifest`)).json() as { icons: { src: string; sizes: string; type: string }[] };
    expect(manifest.icons.map((i) => i.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    for (const i of manifest.icons) {
      const r = await fetch(base + i.src);
      expect(r.status).toBe(200);
      expect(r.headers.get("content-type")).toBe(i.type);
    }
    expect((await fetch(`${base}/icon-513.png`)).status).toBe(404);
    expect((await fetch(`${base}/..%2fpackage.json`)).status).toBe(404);
  });

  it("slows down an address after many bad tokens (429)", async () => {
    for (let i = 0; i < 30; i++) await fetch(`${base}/api/tags`, { headers: { authorization: "Bearer x.y" } });
    expect((await fetch(`${base}/api/tags`, auth("a") as RequestInit)).status).toBe(429);
  });

  it("passes quick reads straight through, without the token", async () => {
    const r = await fetch(`${base}/api/tags`, { headers: auth("a") });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ models: [{ name: "m:1" }] });
  });

  it("runs chats one at a time and tells each app who is ahead", async () => {
    const first = chat("cvmatcher", "ticket-one", { "x-queue-label": "CV Matcher", "x-queue-model": "qwen3:8b" });
    await until(() => ollama.pending.length === 1);
    const second = chat("mycollections", "ticket-two", { "x-queue-label": "MyCollections" });
    await until(() => false, 150).catch(() => {});
    expect(ollama.pending.length).toBe(1); // the second waits

    const pos = await fetch(`${base}/queue/position?ticket=ticket-two`, { headers: auth("mycollections") });
    expect(await pos.json()).toMatchObject({ position: 1, ahead: ["CV Matcher"] });
    // another app can't look up that ticket
    expect((await fetch(`${base}/queue/position?ticket=ticket-two`, { headers: auth("cvmatcher") })).status).toBe(404);
    expect((await fetch(`${base}/queue/position?ticket=../x`, { headers: auth("cvmatcher") })).status).toBe(400);

    const status = await (await fetch(`${base}/status.json`)).json();
    expect(status).toMatchObject({ running: { app: "CV Matcher", model: "qwen3:8b" }, waiting: [{ app: "MyCollections" }], ollama: true });
    expect(JSON.stringify(status)).not.toContain("ticket-");

    // the token never reaches Ollama
    expect(ollama.pending[0]!.headers.authorization).toBeUndefined();
    ollama.pending[0]!.res.writeHead(200, { "content-type": "application/json" }); ollama.pending[0]!.res.end('{"message":{"content":"one"}}');
    expect(await (await first).json()).toEqual({ message: { content: "one" } });
    await until(() => ollama.pending.length === 2);
    expect(ollama.pending[1]!.body).toBe('{"model":"m:1","messages":[]}');
    ollama.pending[1]!.res.writeHead(200, { "content-type": "application/json" }); ollama.pending[1]!.res.end('{"message":{"content":"two"}}');
    expect((await second).status).toBe(200);
  });

  it("forgets a waiting request whose app hung up, and starts the next one", async () => {
    const first = chat("a", "ticket-run");
    await until(() => ollama.pending.length === 1);
    const ac = new AbortController();
    const gone = fetch(`${base}/api/chat`, { method: "POST", headers: { ...auth("b"), "x-queue-ticket": "ticket-gone" }, body: "{}", signal: ac.signal }).catch(() => "aborted");
    await until(() => false, 100).catch(() => {});
    ac.abort();
    expect(await gone).toBe("aborted");
    await until(() => false, 100).catch(() => {});
    expect(((await (await fetch(`${base}/status.json`)).json()) as { waiting: unknown[] }).waiting).toEqual([]);
    ollama.pending[0]!.res.end("{}");
    await first;
  });

  it("refuses an oversized request (413) and a full line (503)", async () => {
    expect((await chat("a", "ticket-big", {}, "x".repeat(2000))).status).toBe(413);
    const running = chat("a", "ticket-r00");
    await until(() => ollama.pending.length === 1);
    const waiting = ["w1", "w2", "w3"].map((w) => chat("a", `ticket-${w}`));
    await until(() => false, 150).catch(() => {});
    expect((await chat("a", "ticket-w4")).status).toBe(503);
    ollama.pending[0]!.res.end("{}"); await running;
    for (let i = 1; i <= 3; i++) { await until(() => ollama.pending.length === i + 1); ollama.pending[i]!.res.end("{}"); }
    await Promise.all(waiting);
  });

  it("says when Ollama isn't there (502) and still serves the next request", async () => {
    ollama.server.closeAllConnections();
    await new Promise((r) => ollama.server.close(r));
    const r = await chat("a", "ticket-off");
    expect(r.status).toBe(502);
    expect(((await r.json()) as { error: string }).error).toMatch(/Ollama/);
    ollama.server = http.createServer(); // closed again by afterEach
    ollama.server.listen(0);
  });

  it("serves the page with security headers and a health check that reveals nothing", async () => {
    const page = await fetch(`${base}/`);
    expect(page.status).toBe(200);
    expect(page.headers.get("content-security-policy")).toContain("script-src 'self'");
    expect(page.headers.get("content-security-policy")).not.toContain("unsafe-inline");
    expect(page.headers.get("x-content-type-options")).toBe("nosniff");
    expect(page.headers.get("referrer-policy")).toBe("same-origin");
    expect(page.headers.get("permissions-policy")).toBeTruthy();
    expect(await (await fetch(`${base}/health`)).json()).toEqual({ ok: true });
    expect((await fetch(`${base}/../package.json`)).status).toBe(404);
    expect((await fetch(`${base}/status.js/../../package.json`)).status).toBe(404);
  });
});
