import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createApp, type AppOptions } from "../server/src/app.js";
import { openDatabase, type DB } from "../server/src/db.js";
import { deriveKey, loadSecretKey } from "../server/src/security/crypto.js";
import { defaultTrackerFactory, saveTrackKey, type TrackerFactory } from "../server/src/settings.js";
import type { TrackFetch } from "../server/src/track/seventeen.js";

export const PASSWORD = "plum tractor violet harbour";
export const TRACK_BASE = "https://api.17track.net";
export const PKGE_BASE = "https://api.pkge.net/v1";
export const BASES = { track: TRACK_BASE, pkge: PKGE_BASE };

/** A fake pkge.net, following its documentation: { code, payload } answers, packages by tracking number. */
export class FakePkge {
  calls: { method: string; path: string; query: Record<string, string>; form: Record<string, string>; key: string }[] = [];
  added = new Map<string, { courierId: number; form: Record<string, string> }>();
  /** what GET /packages returns per number (a pkge.net Package object without track_number) */
  packages = new Map<string, Record<string, unknown>>();
  undetectable = new Set<string>();
  limitReached = false;
  status = 200;
  fetch: TrackFetch = async (url, init) => {
    const u = new URL(url);
    const path = u.pathname.replace("/v1", "");
    const query = Object.fromEntries(u.searchParams);
    const form = init.body ? Object.fromEntries(new URLSearchParams(init.body)) : {};
    this.calls.push({ method: init.method, path, query, form, key: init.headers["X-Api-Key"]! });
    const send = (code: number, payload: unknown, http = code >= 900 ? 400 : code) => ({ status: http, text: JSON.stringify({ code, payload }) });
    if (this.status !== 200) return send(this.status, "error", this.status);
    const n = query.trackNumber ?? "";
    if (path === "/couriers/enabled") return send(200, [{ id: 1, name: "PostNL", slug: "postnl", extra_fields: [] }, { id: 2, name: "DHL", slug: "dhl", extra_fields: [] }]);
    if (path === "/packages" && init.method === "POST") {
      if (this.limitReached) return send(905, "You've reached your plan's limit for adding packages for the billing period");
      if (this.undetectable.has(n)) return send(904, "Failed to automatically identify the delivery service");
      if (this.added.has(n)) return send(902, "Package with the specified tracking number has already been added");
      this.added.set(n, { courierId: Number(query.courierId), form });
      return send(200, { track_number: n, status: -1, last_status: "Receiving status...", checkpoints: [{ id: "", date: "2026-11-30T10:00:00+01:00", title: "Tracking has started", location: "Your package may not have been sent yet" }], courier_id: null });
    }
    if (path === "/packages/update") return this.added.has(n) ? send(200, "95e4adc3") : send(404, "not found");
    if (path === "/packages" && init.method === "GET") {
      if (!this.added.has(n)) return send(404, "not found");
      return send(200, { track_number: n, ...(this.packages.get(n) ?? { status: 0, last_status: "Receiving status...", checkpoints: [] }) });
    }
    if (path === "/packages" && init.method === "DELETE") { const had = this.added.delete(n); return had ? send(200, true) : send(404, "not found"); }
    return send(404, "not found");
  };
}


/** A fake 17TRACK: remembers registered numbers and answers with the tracking you set per number. */
export class FakeTrack {
  calls: { path: string; body: unknown; token: string }[] = [];
  registered = new Set<string>();
  stopped = new Set<string>();
  tracking = new Map<string, { status: string; sub?: string; events: { time: string; text: string; place?: string }[]; eta?: [string, string]; provider?: string }>();
  reject = new Map<string, string>();
  /** numbers it can't place without a carrier code ("Carrier cannot be detected") */
  undetected = new Set<string>();
  /** numbers it only takes with "country-postcode" as param (17TRACK's wording for the refusal) */
  needsParam = new Set<string>();
  /** the carrier list (fake codes, test-only) */
  carriers: unknown = [{ key: 900001, _name: "PostNL" }, { key: 900002, _name: "PostNL International" }, { key: 900003, _name: "DPD (NL)" }, { key: 900004, _name: "DHL Paket" }];
  listCalls = 0;
  status = 200;
  hold: Promise<void> | null = null;
  fetch: TrackFetch = async (url, init) => {
    if (this.hold) await this.hold;
    if (url.endsWith("/apicarrier.all.json")) { this.listCalls++; return { status: 200, text: JSON.stringify(this.carriers) }; }
    const path = new URL(url).pathname.split("/").pop()!;
    const body = JSON.parse(init.body) as unknown;
    this.calls.push({ path, body, token: init.headers["17token"]! });
    if (this.status !== 200) return { status: this.status, text: "" };
    const items = (Array.isArray(body) ? body : []) as { number: string; carrier?: number; param?: string }[];
    const ok = (data: unknown) => ({ status: 200, text: JSON.stringify({ code: 0, data }) });
    if (path === "getquota") return ok({ quota_total: 200, quota_used: this.registered.size, quota_remain: 200 - this.registered.size });
    if (path === "register") {
      const accepted: unknown[] = [], rejected: unknown[] = [];
      for (const i of items) {
        if (this.needsParam.has(i.number) && !/^[A-Z]{2}-\S/.test(i.param ?? "")) rejected.push({ number: i.number, error: { code: -18019906, message: "The 'param' field is required for this tracking. Please provide Alpha-2 country code and postal code. Example: 'FR-1000 AA'." } });
        else if (this.undetected.has(i.number) && !i.carrier) rejected.push({ number: i.number, error: { code: -18019903, message: "Carrier cannot be detected." } });
        else if (this.reject.has(i.number)) rejected.push({ number: i.number, error: { code: -18019909, message: this.reject.get(i.number) } });
        else if (this.registered.has(i.number)) rejected.push({ number: i.number, error: { code: -18019901, message: "The tracking number is already registered." } });
        else { this.registered.add(i.number); accepted.push({ number: i.number, carrier: 14041, origin: 1 }); }
      }
      return ok({ accepted, rejected });
    }
    if (path === "gettrackinfo") {
      const accepted: unknown[] = [], rejected: unknown[] = [];
      for (const i of items) {
        const t = this.tracking.get(i.number);
        if (!this.registered.has(i.number) || !t) { rejected.push({ number: i.number, error: { code: -18019902, message: "No tracking information yet." } }); continue; }
        const events = t.events.map((e) => ({ time_iso: e.time, time_utc: e.time, description: e.text, location: e.place ?? "" }));
        accepted.push({ number: i.number, carrier: 14041, track_info: {
          latest_status: { status: t.status, sub_status: t.sub ?? `${t.status}_Other` },
          latest_event: events[0] ?? null,
          time_metrics: { estimated_delivery_date: t.eta ? { source: "Official", from: t.eta[0], to: t.eta[1] } : { from: null, to: null } },
          tracking: { providers: [{ provider: { key: 14041, name: t.provider ?? "PostNL" }, events }] },
        } });
      }
      return ok({ accepted, rejected });
    }
    if (path === "stoptrack") { for (const i of items) this.stopped.add(i.number); return ok({ accepted: items, rejected: [] }); }
    return { status: 404, text: "" };
  };
}

export interface TestApp {
  base: string;
  db: DB;
  dataDir: string;
  track: FakeTrack;
  pkge: FakePkge;
  settingsKey: Buffer;
  tracker: TrackerFactory;
  /** notifications "sent" (ntfy) */
  notes: { url: string; headers: Record<string, string>; body: string }[];
  close(): Promise<void>;
}

export async function startApp(opts: { withKey?: boolean; more?: (db: DB, settingsKey: Buffer) => Partial<AppOptions>; carrierLogo?: (domain: string) => Promise<{ bytes: Uint8Array; type: string } | null> } = {}): Promise<TestApp> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "myparcels-test-"));
  const db = openDatabase(dataDir);
  const settingsKey = deriveKey(loadSecretKey(dataDir), "settings-encryption");
  const track = new FakeTrack();
  const pkge = new FakePkge();
  const fetcher: TrackFetch = (url, init) => (url.startsWith(PKGE_BASE) ? pkge.fetch(url, init) : track.fetch(url, init));
  if (opts.withKey !== false) saveTrackKey(db, settingsKey, "fake17token_000000000000");
  const notes: TestApp["notes"] = [];
  const tracker = defaultTrackerFactory(settingsKey, BASES, fetcher);
  const app = createApp({
    notifyFetch: async (url, init) => { notes.push({ url, headers: init.headers, body: init.body }); return { status: 200 }; },
    db,
    dataDir,
    settingsKey,
    tracker,
    trackBases: BASES,
    trustProxy: 0,
    trackFetch: fetcher,
    carrierLogo: opts.carrierLogo,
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
    track,
    pkge,
    settingsKey,
    tracker,
    notes,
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
