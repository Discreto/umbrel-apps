import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createApp, type AppOptions } from "../server/src/app.js";
import { openDatabase, type DB } from "../server/src/db.js";
import { deriveKey, loadSecretKey } from "../server/src/security/crypto.js";
import type { AiClient, ToolCall } from "../server/src/ai/client.js";
import { defaultAiFactory } from "../server/src/settings.js";
import type { JobFetch } from "../server/src/jobs/sources.js";

export const FIXTURES = path.join(path.dirname(new URL(import.meta.url).pathname), "fixtures");
export const PASSWORD = "plum tractor violet harbour";

export class FakeAi implements AiClient {
  model = "fake-model";
  calls: ToolCall[] = [];
  respond: (call: ToolCall) => unknown = () => ({ criteria: [], summary: "", concerns: [], injection_suspected: false });
  async callTool(call: ToolCall): Promise<unknown> {
    this.calls.push(call);
    return this.respond(call);
  }
}

export interface TestApp {
  base: string;
  db: DB;
  dataDir: string;
  ai: FakeAi;
  close(): Promise<void>;
}

export async function startApp(opts: { realAiFactory?: boolean; jobFetch?: JobFetch; more?: (db: DB, settingsKey: Buffer) => Partial<AppOptions> } = {}): Promise<TestApp> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cvm-test-"));
  const db = openDatabase(dataDir);
  const settingsKey = deriveKey(loadSecretKey(dataDir), "settings-encryption");
  const ai = new FakeAi();
  const app = createApp({
    db,
    dataDir,
    settingsKey,
    aiFactory: opts.realAiFactory ? defaultAiFactory(settingsKey, "https://api.anthropic.com") : () => ai,
    aiBaseUrl: "https://api.anthropic.com",
    trustProxy: 0,
    jobFetch: opts.jobFetch ?? (async () => ({ status: 503, text: "" })),
    ...opts.more?.(db, settingsKey),
  });
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    db,
    dataDir,
    ai,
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
  patch(url: string, json: unknown) {
    return this.req("PATCH", url, { json });
  }
  /** Uploads a CV to your CV list. */
  upload(file: Buffer, name: string, label = "My CV") {
    return this.req("POST", "/api/candidates", {
      body: file,
      headers: { "content-type": "application/octet-stream", "x-file-name": encodeURIComponent(name), "x-candidate-label": encodeURIComponent(label) },
    });
  }
}

export async function setUp(app: TestApp): Promise<{ client: Client; recoveryCodes: string[] }> {
  const client = new Client(app.base);
  const r = await client.post("/api/auth/setup", { username: "reviewer", displayName: "Rita Reviewer", password: PASSWORD });
  if (r.status !== 201) throw new Error("setup failed: " + JSON.stringify(r.data));
  return { client, recoveryCodes: r.data.recoveryCodes };
}

export function fixture(name: string): Buffer {
  return fs.readFileSync(path.join(FIXTURES, name));
}

/** Fake AI answer that quotes the example CV honestly for every criterion. */
export function honestAnswer(call: ToolCall, overrides: Record<string, unknown> = {}) {
  const ids = [...call.user.matchAll(/"id": "([^"]+)"/g)].map((m) => m[1]!);
  return {
    criteria: ids.map((id) => ({ id, rating: 3, confidence: 0.9, evidence: ["7 years of experience building APIs in TypeScript and Node.js"], rationale: "Shown directly." })),
    summary: "Strong backend profile.",
    concerns: [],
    injection_suspected: false,
    ...overrides,
  };
}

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
