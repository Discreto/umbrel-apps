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
  if (!url.includes("/flights/number/KL1693/")) return { status: 204, text: "" };
  return { status: 200, text: JSON.stringify(flightJson()) };
};
/** A fake tile server: a tiny PNG for any tile, counting calls. */
export const tileCalls: string[] = [];
export const fakeTiles = async (url: string) => { tileCalls.push(url); return { status: 200, body: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]) }; };
export const notes: { url: string; headers: Record<string, string>; body: string }[] = [];
export const fakeNotify = async (url: string, init: { headers: Record<string, string>; body: string }) => { notes.push({ url, headers: init.headers, body: init.body }); return { status: 200 }; };
export function resetFakes() {
  Object.assign(flightState, { status: "Expected", depRevised: "", depActual: "", arrActual: "", gate: "", terminal: "2", belt: "", calls: 0, answer: 200 });
  flightCalls.length = 0; notes.length = 0;
}

export async function startApp(): Promise<TestApp> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "myflights-test-"));
  const db = openDatabase(dataDir);
  const settingsKey = deriveKey(loadSecretKey(dataDir), "settings-encryption");
  const app = createApp({ db, settingsKey, trustProxy: 0, dataDir, flightFetch: fakeFlights, notifyFetch: fakeNotify, tileFetch: fakeTiles });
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
