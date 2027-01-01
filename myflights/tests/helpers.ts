import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createApp, type AppOptions } from "../server/src/app.js";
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

/** A flight as AeroDataBox answers it; tests change fields through `flightState`. */
export const flightState = {
  status: "Expected", depRevised: "" as string, depActual: "", arrActual: "", gate: "", terminal: "2", belt: "", calls: 0, answer: 200,
};
export function flightJson() {
  const s = flightState;
  return [{
    number: "KL 1693", status: s.status, airline: { name: "KLM", iata: "KL" }, aircraft: { model: "Embraer 195 E2" }, greatCircleDistance: { km: 1846.4 },
    departure: {
      airport: { iata: "AMS", name: "Amsterdam Schiphol", municipalityName: "Amsterdam", countryCode: "NL", location: { lat: 52.31, lon: 4.76 } },
      scheduledTime: { utc: "2030-06-01 08:00Z", local: "2030-06-01 10:00+02:00" },
      ...(s.depRevised ? { revisedTime: { utc: s.depRevised, local: s.depRevised } } : {}),
      ...(s.depActual ? { runwayTime: { utc: s.depActual, local: s.depActual } } : {}),
      terminal: s.terminal, gate: s.gate, checkInDesk: "12-15",
    },
    arrival: {
      airport: { iata: "LIS", name: "Lisbon Humberto Delgado", municipalityName: "Lisbon", countryCode: "PT", location: { lat: 38.77, lon: -9.13 } },
      scheduledTime: { utc: "2030-06-01 10:55Z", local: "2030-06-01 11:55+01:00" },
      ...(s.arrActual ? { runwayTime: { utc: s.arrActual, local: s.arrActual } } : {}),
      terminal: "1", baggageBelt: s.belt,
    },
  }, {
    number: "KL 1693", status: "Expected", airline: { name: "KLM", iata: "KL" },
    departure: { airport: { iata: "LIS", name: "Lisbon", countryCode: "PT" }, scheduledTime: { utc: "2030-06-01 12:00Z", local: "2030-06-01 13:00+01:00" } },
    arrival: { airport: { iata: "OPO", name: "Porto", countryCode: "PT" }, scheduledTime: { utc: "2030-06-01 13:00Z", local: "2030-06-01 14:00+01:00" } },
  }, { number: "<script>", status: "Expected" }];
}
export const flightCalls: string[] = [];
export const fakeFlights = async (url: string, init: { headers: Record<string, string> }) => {
  flightCalls.push(url + " key=" + init.headers["X-RapidAPI-Key"]);
  flightState.calls++;
  if (flightState.answer !== 200) return { status: flightState.answer, text: "" };
  const airport = /\/airports\/iata\/([A-Z]{3})$/.exec(url)?.[1];
  if (airport) {
    const known: Record<string, unknown> = {
      AMS: { iata: "AMS", fullName: "Amsterdam Schiphol", municipalityName: "Amsterdam", country: { code: "NL" }, location: { lat: 52.31, lon: 4.76 }, timeZone: "Europe/Amsterdam" },
      LIS: { iata: "LIS", fullName: "Lisbon Humberto Delgado", municipalityName: "Lisbon", country: { code: "PT" }, location: { lat: 38.77, lon: -9.13 }, timeZone: "Europe/Lisbon" },
    };
    return known[airport] ? { status: 200, text: JSON.stringify(known[airport]) } : { status: 404, text: "" };
  }
  // AeroDataBox knows KL1693 only in 2030 (older dates: nothing, as for flights its plan doesn't reach)
  if (!url.includes("/flights/number/KL1693/") || /\/KL1693\/20(1|2)\d-/.test(url)) return { status: 204, text: "" };
  return { status: 200, text: JSON.stringify(flightJson()) };
};
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
/** A fake Wikipedia and Wikimedia Commons: `photoState.answer` gives the JSON for an address; pictures are a tiny JPEG. */
export const photoCalls: string[] = [];
export const photoState: { answer: (url: URL) => unknown; status: number; picture: Buffer; retryAfter?: number } = { answer: () => ({}), status: 200, picture: JPEG };
export const fakePhotos = async (url: string) => {
  photoCalls.push(url);
  const u = new URL(url);
  return { status: photoState.status, retryAfter: photoState.retryAfter, body: u.host === "thumb.wikimedia.org" ? photoState.picture : Buffer.from(JSON.stringify(photoState.answer(u))) };
};
/** A fake tile server: a tiny PNG for any tile, counting calls. */
export const tileCalls: string[] = [];
export const fakeTiles = async (url: string) => { tileCalls.push(url); return url.endsWith(".jpg") ? { status: 200, body: JPEG } : { status: 200, body: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]) }; };
/** A fake Google: OAuth token endpoint, calendar list and events, recording every call. */
export const googleCalls: { method: string; url: string; body?: string; auth?: string }[] = [];
export const googleState = { events: new Map<string, any>(), refreshOk: true, accessOk: true, writable: ["me@example.com", "family123@group.calendar.google.com"] };
export const fakeGoogle = async (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => {
  googleCalls.push({ method: init.method, url, body: init.body, auth: init.headers.Authorization });
  const json = (status: number, body: unknown) => ({ status, text: JSON.stringify(body) });
  if (url === "https://oauth2.googleapis.com/token") {
    const q = new URLSearchParams(init.body);
    if (q.get("grant_type") === "authorization_code") return q.get("code") === "good-code" && q.get("code_verifier")
      ? json(200, { access_token: "ya29.access", refresh_token: "1//refresh-secret", expires_in: 3599, scope: "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly" })
      : json(400, { error: "invalid_grant" });
    return googleState.refreshOk ? json(200, { access_token: "ya29.access2", expires_in: 3599 }) : json(400, { error: "invalid_grant" });
  }
  if (url === "https://oauth2.googleapis.com/revoke") return json(200, {});
  if (init.headers.Authorization?.startsWith("Bearer ya29.") !== true || !googleState.accessOk) return json(401, {});
  if (url.includes("/users/me/calendarList")) return json(200, { items: [{ id: "me@example.com", summary: "Me", primary: true }, { id: "family123@group.calendar.google.com", summary: "Family" }] });
  const m = url.match(/\/calendars\/([^/]+)\/events(?:\/([a-v0-9]+))?$/);
  if (!m) return json(404, {});
  const cal = decodeURIComponent(m[1]!), id = m[2];
  if (!googleState.writable.includes(cal)) return json(403, {});
  const k = `${cal}/${id ?? JSON.parse(init.body!).id}`;
  if (init.method === "DELETE") return googleState.events.delete(k) ? { status: 204, text: "" } : json(404, {});
  if (init.method === "PUT") { if (!googleState.events.has(k)) return json(404, {}); googleState.events.set(k, JSON.parse(init.body!)); return json(200, {}); }
  if (init.method === "POST") { googleState.events.set(k, JSON.parse(init.body!)); return json(200, {}); }
  return json(405, {});
};

export const notes: { url: string; headers: Record<string, string>; body: string }[] = [];
export const fakeNotify = async (url: string, init: { headers: Record<string, string>; body: string }) => { notes.push({ url, headers: init.headers, body: init.body }); return { status: 200 }; };
export function resetFakes() {
  Object.assign(flightState, { status: "Expected", depRevised: "", depActual: "", arrActual: "", gate: "", terminal: "2", belt: "", calls: 0, answer: 200 });
  photoCalls.length = 0; Object.assign(photoState, { answer: () => ({}), status: 200, picture: JPEG, retryAfter: undefined });
  flightCalls.length = 0; notes.length = 0; googleCalls.length = 0; googleState.events.clear(); googleState.refreshOk = true; googleState.accessOk = true;
}

export async function startApp(extra: Partial<AppOptions> | ((db: DB, settingsKey: Buffer) => Partial<AppOptions>) = {}): Promise<TestApp> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "myflights-test-"));
  const db = openDatabase(dataDir);
  const settingsKey = deriveKey(loadSecretKey(dataDir), "settings-encryption");
  const app = createApp({ db, settingsKey, trustProxy: 0, dataDir, flightFetch: fakeFlights, notifyFetch: fakeNotify, tileFetch: fakeTiles, photoFetch: fakePhotos, googleFetch: fakeGoogle, ...(typeof extra === "function" ? extra(db, settingsKey) : extra) });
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
