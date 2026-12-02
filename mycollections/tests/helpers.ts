import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createApp } from "../server/src/app.js";
import { openDatabase, type DB } from "../server/src/db.js";
import { deriveKey, loadSecretKey } from "../server/src/security/crypto.js";
export const PASSWORD = "plum tractor violet harbour";

export interface TestApp {
  base: string;
  db: DB;
  dataDir: string;
  settingsKey: Buffer;
  close(): Promise<void>;
}

/** Fake AI: records calls and answers like Ollama or Anthropic would. */
export const aiCalls: { url: string; body: unknown }[] = [];
export const fakeAi: typeof fetch = async (input, init) => {
  const url = String(input);
  aiCalls.push({ url, body: JSON.parse(String(init?.body ?? "{}")) });
  if (url.endsWith("/api/chat") && (aiCalls.at(-1)!.body as { model?: string }).model === "missing-model") return new Response(JSON.stringify({ error: "model 'missing-model' not found, try pulling it first" }), { status: 404 });
  // a JSON answer as asked, with things the app must clean or refuse: markup, a control character, an unknown rarity
  // in a second key, a price out of range, too many tags and an extra key that isn't read
  if (url.endsWith("/api/chat")) return new Response(JSON.stringify({ message: { content: JSON.stringify({
    name: "Lisbon <b>tram</b> pin", description: "Round **enamel** pin with a yellow tram.\u0007 <b>LISBOA 2025</b>", rarity: "Uncommon",
    valueLowEur: 8, valueHighEur: 4, valueNote: "Recent sales of similar pins.", tags: ["Lisbon", "tram", "enamel", "pin", "Portugal", "souvenir", "extra"],
    confidence: "high", run: "rm -rf /" }) } }), { status: 200 });
  if (url.endsWith("/v1/messages")) return new Response(JSON.stringify({ content: [{ type: "text", text: "A blue lanyard." }] }), { status: 200 });
  if (url.endsWith("/api/tags")) return new Response(JSON.stringify({ models: [{ name: "qwen2.5vl:3b" }] }), { status: 200 });
  return new Response("{}", { status: 404 });
};

export async function startApp(): Promise<TestApp> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "mycollections-test-"));
  const db = openDatabase(dataDir);
  const settingsKey = deriveKey(loadSecretKey(dataDir), "settings-encryption");
  const app = createApp({ db, settingsKey, trustProxy: 0, dataDir, aiFetch: fakeAi });
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    db,
    dataDir,
    settingsKey,
    async close() {
      await new Promise<void>((r) => server.close(() => r()));
      db.close();
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

/** A tiny browser: keeps the session cookie and sends a same-origin Origin header. */
export class Client {
  cookie = "";
  constructor(
    private base: string,
    public origin: string | null = base,
  ) {}

  async req(method: string, url: string, opts: { json?: unknown; body?: Buffer | string; headers?: Record<string, string> } = {}) {
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    if (this.origin) headers.origin = this.origin;
    if (this.cookie) headers.cookie = this.cookie;
    let body: RequestInit["body"];
    if (opts.json !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(opts.json);
    } else if (opts.body !== undefined) {
      body = opts.body as RequestInit["body"];
    }
    const res = await fetch(this.base + url, { method, headers, body, redirect: "manual" });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";");
      const [name, value] = pair!.split("=");
      if (name === "cvm_session") this.cookie = value ? `cvm_session=${value}` : "";
    }
    const text = await res.text();
    let data: any = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { status: res.status, data, headers: res.headers, text };
  }

  get(url: string) {
    return this.req("GET", url);
  }
  post(url: string, json?: unknown) {
    return this.req("POST", url, { json: json ?? {} });
  }
  put(url: string, json: unknown) {
    return this.req("PUT", url, { json });
  }
  del(url: string) {
    return this.req("DELETE", url);
  }
}

export async function setUp(app: TestApp): Promise<{ client: Client; recoveryCodes: string[] }> {
  const client = new Client(app.base);
  const r = await client.post("/api/auth/setup", { username: "reviewer", displayName: "Rita Reviewer", password: PASSWORD });
  if (r.status !== 201) throw new Error("setup failed: " + JSON.stringify(r.data));
  return { client, recoveryCodes: r.data.recoveryCodes };
}


/** Fake AI answer that quotes the example CV honestly for every criterion. */
