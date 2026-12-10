import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_OLLAMA_URL, OllamaClient } from "../server/src/ai/ollama.js";
import { forgetQueue } from "../server/src/ai/queue.js";

const TOKEN = `cvmatcher.${"c".repeat(64)}`;
const call = { system: "s", user: "u", tool: { name: "score", description: "d", input_schema: { type: "object" } }, maxTokens: 50 };

/** Stands in for AI Queue (or Ollama itself): records each request and answers a chat like Ollama, streamed. */
let seen: { url: string; headers: http.IncomingHttpHeaders }[] = [];
let server: http.Server, base = "";
beforeEach(async () => {
  seen = [];
  server = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      seen.push({ url: req.url ?? "", headers: req.headers });
      if (req.url === "/health") { res.end('{"ok":true}'); return; }
      if (req.url === "/api/chat") { res.writeHead(200, { "content-type": "application/x-ndjson" }); res.end('{"message":{"content":"{\\"ok\\":true}"},"done":true,"done_reason":"stop"}\n'); return; }
      res.writeHead(404); res.end();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  forgetQueue();
});
afterEach(async () => {
  delete process.env.AI_QUEUE_URL; delete process.env.AI_QUEUE_TOKEN;
  await new Promise((r) => server.close(r));
});

describe("CV Matcher and the shared AI Queue", () => {
  it("sends the scoring call through the queue with its own token when the default Ollama address is set", async () => {
    process.env.AI_QUEUE_URL = base; process.env.AI_QUEUE_TOKEN = TOKEN;
    expect(await new OllamaClient(DEFAULT_OLLAMA_URL, "qwen3:8b").callTool(call)).toEqual({ ok: true });
    const chat = seen.find((s) => s.url === "/api/chat")!;
    expect(chat.headers).toMatchObject({ authorization: `Bearer ${TOKEN}`, "x-queue-label": "CV Matcher", "x-queue-model": "qwen3:8b" });
  });

  it("calls another Ollama address directly, without the token", async () => {
    process.env.AI_QUEUE_URL = "http://127.0.0.1:1"; process.env.AI_QUEUE_TOKEN = TOKEN;
    expect(await new OllamaClient(base, "qwen3:8b").callTool(call)).toEqual({ ok: true });
    expect(seen.map((s) => s.url)).toEqual(["/api/chat"]);
    expect(seen[0]!.headers.authorization).toBeUndefined();
  });

  it("without a valid token the queue isn't used", async () => {
    process.env.AI_QUEUE_URL = base; process.env.AI_QUEUE_TOKEN = "cvmatcher.short";
    // the default address doesn't resolve in a test, so the direct call fails: what matters is that the queue got nothing
    await expect(new OllamaClient(DEFAULT_OLLAMA_URL, "qwen3:8b").callTool(call)).rejects.toThrow();
    expect(seen).toEqual([]);
  });
});
