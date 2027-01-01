/**
 * An app's side of MyKeys. Source: mykeys/server/src/mykeys; scripts/sync-ui-kit.mjs copies it to the apps.
 *
 * Every minute the app asks MyKeys for the keys it may use and keeps an encrypted copy, so it goes on working when
 * MyKeys is stopped. Keys the app still has of its own are offered; the app lets go of one only when MyKeys says it
 * has it in safe keeping (or that it isn't wanted). Used only when the package sets MYKEYS_URL and MYKEYS_TOKEN;
 * the address never comes from a person [A01-4]. Without MyKeys, the app keeps its own keys as before.
 */
import { randomBytes } from "node:crypto";
import { deleteSetting, getSetting, setSetting, tx, type DB } from "../db.js";
import { decrypt, encrypt } from "../security/crypto.js";
import { logInfo } from "../security/log.js";
import { seal, unseal, type Answer } from "./seal.js";

/** How the app reads and removes its own key for a service (the name MyKeys uses for it). */
export type OwnKeys = Record<string, { read(): string; drop(): void }>;

const EVERY = 60_000, AGAIN = 20_000, TIMEOUT = 4000, MAX_ANSWER = 64 * 1024;
/** After this long without an answer, the app lets an admin enter keys in the app itself again. */
const GONE_AFTER = 60 * 60_000;
const row = (service: string) => `mykeys:${service}`, hintRow = (service: string) => `mykeys_hint:${service}`;

/** This app's copy of a key from MyKeys, or "". */
export function sharedKey(db: DB, settingsKey: Buffer, service: string): string {
  const s = getSetting(db, row(service));
  if (!s) return "";
  try { return decrypt(settingsKey, s.value, `setting:${row(service)}`); } catch { return ""; }
}
/** How this app's copy ends ("…ab12"), or null when it has none: for places that only need to know whether there is a key. */
export const sharedHint = (db: DB, service: string): string | null => (getSetting(db, row(service)) ? getSetting(db, hintRow(service))?.value ?? "" : null);
/** A key entered or removed in the app itself wins over an old copy. */
export const forgetShared = (db: DB, service: string): void => { deleteSetting(db, row(service)); deleteSetting(db, hintRow(service)); };

export interface MyKeysState { /** keys are added and changed in MyKeys, not here */ managed: boolean; /** where its page opens on this server, 0 = unknown */ port: number }
export function myKeysState(db: DB, now = Date.now()): MyKeysState {
  const [at = 0, port = 0] = (getSetting(db, "mykeys_answered")?.value ?? "").split(" ").map(Number);
  return { managed: at > 0 && now - at < GONE_AFTER, port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 0 };
}

export function myKeysConfig(env: NodeJS.ProcessEnv = process.env): { url: string; app: string; secret: Buffer } | null {
  const m = /^([a-z0-9][a-z0-9-]{0,39})\.([0-9a-f]{64})$/.exec(env.MYKEYS_TOKEN ?? "");
  if (!m || !env.MYKEYS_URL) return null;
  try {
    const u = new URL(env.MYKEYS_URL);
    if ((u.protocol !== "http:" && u.protocol !== "https:") || u.username || u.password || u.search || u.hash || u.pathname !== "/") return null;
    return { url: `${u.protocol}//${u.host}/v1/sync`, app: m[1]!, secret: Buffer.from(m[2]!, "hex") };
  } catch { return null; }
}

/** The answer's text, or an error when it is larger than any real answer [A06-3]. */
async function capped(res: Response): Promise<string> {
  const reader = res.body?.getReader(), parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const r = await reader?.read();
    if (!r || r.done) return Buffer.concat(parts).toString("utf8");
    size += r.value.byteLength;
    if (size > MAX_ANSWER) { await reader!.cancel(); throw new Error("answer too large"); }
    parts.push(r.value);
  }
}

export interface MyKeysOptions { db: DB; settingsKey: Buffer; own: OwnKeys; config?: ReturnType<typeof myKeysConfig>; fetcher?: typeof fetch; /** services whose key is new, changed or gone */ onChange?: (services: string[]) => void }

export class MyKeysLink {
  private readonly cfg: ReturnType<typeof myKeysConfig>;
  private running: Promise<boolean> | null = null;
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;
  private ok: boolean | null = null;
  private readonly o: MyKeysOptions;
  constructor(o: MyKeysOptions) { this.o = o; this.cfg = o.config === undefined ? myKeysConfig() : o.config; }

  /** Ask now and then every minute. */
  start(): void {
    if (!this.cfg || this.stopped) return;
    void this.sync().then((ok) => { if (!this.stopped) { this.timer = setTimeout(() => this.start(), ok ? EVERY : AGAIN); this.timer.unref(); } });
  }
  stop(): void { this.stopped = true; clearTimeout(this.timer); }

  /** Ask once. false when MyKeys isn't there or its answer isn't genuine: then nothing changes here [A10-1]. */
  sync(): Promise<boolean> {
    if (!this.cfg || this.stopped) return Promise.resolve(false);
    return (this.running ??= this.ask(this.cfg).then(() => true, () => false).then((ok) => {
      if (ok !== this.ok) logInfo(ok ? "mykeys_connected" : "mykeys_not_reached");
      this.ok = ok; this.running = null;
      return ok;
    }));
  }

  private async ask({ url, app, secret }: NonNullable<ReturnType<typeof myKeysConfig>>): Promise<void> {
    const { db, settingsKey, own } = this.o, nonce = randomBytes(16).toString("hex");
    // copies from a MyKeys that was installed anew are offered like the app's own keys, not erased
    const orphans = new Set((getSetting(db, "mykeys_orphans")?.value ?? "").split(" ").filter((x) => Object.hasOwn(own, x)));
    const offers = Object.entries(own).map(([service, k]) => ({ service, key: k.read() || (orphans.has(service) ? sharedKey(db, settingsKey, service) : "") })).filter((x) => x.key);
    const res = await (this.o.fetcher ?? fetch)(url, { method: "POST", redirect: "error", signal: AbortSignal.timeout(TIMEOUT), headers: { "content-type": "application/json" },
      body: JSON.stringify({ app, nonce, box: seal(secret, app, "question", nonce, { v: 1, at: Date.now(), nonce, offers }) }) });
    const text = await capped(res);
    if (!res.ok || this.stopped) throw new Error("refused");
    const a = unseal(secret, app, "answer", nonce, (JSON.parse(text) as { box: string }).box) as Answer;
    if (a.v !== 1 || typeof a.keys !== "object" || !a.keys || !Array.isArray(a.taken) || typeof a.home !== "string" || !/^[0-9a-f]{32}$/.test(a.home)) throw new Error("unknown answer");
    const home = getSetting(db, "mykeys_home")?.value;
    if (home !== a.home) {
      setSetting(db, "mykeys_home", a.home);
      const copies = Object.keys(own).filter((x) => getSetting(db, row(x)));
      // this answer knows nothing of them yet: ask again, offering them
      if (home && copies.length) { setSetting(db, "mykeys_orphans", copies.join(" ")); return this.ask({ url, app, secret }); }
    }
    const changed: string[] = [];
    tx(db, () => {
      for (const service of Object.keys(own)) {
        const k = Object.hasOwn(a.keys, service) ? a.keys[service] : undefined, was = sharedKey(db, settingsKey, service);
        if (typeof k === "string" && k && k.length <= 1000) {
          if (k !== was || !getSetting(db, hintRow(service))) setSetting(db, hintRow(service), `…${k.slice(k.length >= 20 ? -4 : -2)}`);
          if (k !== was) { setSetting(db, row(service), encrypt(settingsKey, k, `setting:${row(service)}`), true); changed.push(service); }
          orphans.delete(service);
        } else if (getSetting(db, row(service)) && !(orphans.has(service) && !a.taken.includes(service))) { orphans.delete(service); forgetShared(db, service); changed.push(service); }
        // only the very key that was offered: one entered in the meantime stays
        const offered = offers.find((x) => x.service === service)?.key;
        if (offered && a.taken.includes(service) && own[service]!.read() === offered) { own[service]!.drop(); if (!changed.includes(service)) changed.push(service); }
      }
      if (orphans.size) setSetting(db, "mykeys_orphans", [...orphans].join(" ")); else deleteSetting(db, "mykeys_orphans");
      setSetting(db, "mykeys_answered", `${Date.now()} ${Number.isInteger(a.port) ? a.port : 0}`);
    });
    // which services, never the keys [A09-2]
    if (changed.length) { logInfo("mykeys_changed", { services: changed }); this.o.onChange?.(changed); }
  }
}
