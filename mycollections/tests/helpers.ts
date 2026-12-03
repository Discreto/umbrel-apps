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
  if (url.endsWith("/api/chat") && (aiCalls.at(-1)!.body as { model?: string }).model === "mistral:7b") return new Response(JSON.stringify({ error: "Multimodal data provided, but model does not support multimodal requests." }), { status: 500 });
  if (url.endsWith("/api/chat") && (aiCalls.at(-1)!.body as { model?: string }).model === "missing-model") return new Response(JSON.stringify({ error: "model 'missing-model' not found, try pulling it first" }), { status: 404 });
  // a report as the owner's prompt asks, then the JSON summary; with things the app must clean or refuse: HTML,
  // a control character, a rarity in the wrong case, a price range the wrong way round, too many tags, an extra key
  if (url.endsWith("/api/chat")) return new Response(JSON.stringify({ message: { content: [
    "## Identification", "", "**Item name:** Lisbon tram pin", "**Country of origin:** Portugal", "", "## Description - English", "", "Round enamel pin with a yellow tram.",
    "", "## Sources", "", "- [Numista](https://en.numista.com/) <script>alert(1)</script>", "",
    "```json", JSON.stringify({ name: "Lisbon <b>tram</b> pin", category: "Pins and badges", countryOfOrigin: "Portugal", region: "Lisbon",
      descriptionEn: "Round **enamel** pin with a yellow tram.\u0007 <b>LISBOA 2025</b>", descriptionPt: "Pin redondo de esmalte com um elétrico amarelo.",
      rarity: "Uncommon", valueLowEur: 8, valueHighEur: 4, condition: "Very good", confidence: "high",
      tags: ["Lisbon", "tram", "enamel", "pin", "Portugal", "souvenir", "extra"], run: "rm -rf /" }), "```",
  ].join("\n") } }), { status: 200 });
  if (url.endsWith("/v1/messages")) return new Response(JSON.stringify({ content: [{ type: "text", text: "A blue lanyard." }] }), { status: 200 });
  if (url.endsWith("/api/tags")) return new Response(JSON.stringify({ models: [{ name: "qwen2.5vl:3b" }, { name: "mistral:7b" }, { name: "old:1b" }] }), { status: 200 });
  if (url.endsWith("/api/show")) {
    const m = (aiCalls.at(-1)!.body as { model?: string }).model;
    if (m === "old:1b") return new Response(JSON.stringify({ details: {} }), { status: 200 }); // an older Ollama: no capabilities
    return new Response(JSON.stringify({ capabilities: m === "qwen2.5vl:3b" ? ["completion", "vision"] : ["completion", "tools"] }), { status: 200 });
  }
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

export const OTHER_PASSWORD = "copper lantern meadow sixteen";
/** The admin adds a second person (a regular user), who signs in on their own client. */
export async function addPerson(app: TestApp, admin: Client, username = "bruno"): Promise<{ client: Client; id: string }> {
  const r = await admin.post("/api/admin/users", { username, password: OTHER_PASSWORD });
  if (r.status !== 201) throw new Error("adding a person failed: " + JSON.stringify(r.data));
  const client = new Client(app.base);
  const login = await client.post("/api/auth/login", { username, password: OTHER_PASSWORD });
  if (login.status !== 200) throw new Error("their sign-in failed: " + JSON.stringify(login.data));
  return { client, id: r.data.user.id as string };
}
