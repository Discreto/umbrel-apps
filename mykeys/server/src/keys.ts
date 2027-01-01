/**
 * The keys, who may use them, and the keys found in the apps. Every key is stored encrypted (AES-256-GCM, its row as
 * associated data) [A04-2] and leaves only in a sealed answer to an app (sync.ts). The page gets whether there is a
 * key and how it ends [L-03].
 */
import { createHmac } from "node:crypto";
import { getSetting, tx, type DB } from "./db.js";
import { decrypt, encrypt } from "./security/crypto.js";
import { HttpError, notFound } from "./security/http.js";
import { APPS, appsFor, SERVICES, type AppId, type ServiceId } from "./shared/services.js";

/** Whether a key has the form of the service's keys. Fixed, anchored patterns without nested repetition [A05-4]. */
export function keyFits(id: ServiceId, key: string): boolean {
  switch (id) {
    case "anthropic": return /^sk-ant-[A-Za-z0-9_-]{20,300}$/.test(key);
    case "gemini": return /^AQ\.[A-Za-z0-9_.-]{20,300}$/.test(key) || /^AIza[A-Za-z0-9_-]{30,60}$/.test(key);
    case "rapidapi": return /^[A-Za-z0-9]{30,80}$/.test(key);
    case "tavily": return /^tvly-[A-Za-z0-9_-]{10,200}$/.test(key);
    case "brave": return /^[A-Za-z0-9_-]{20,80}$/.test(key);
    case "serper": return /^[A-Za-z0-9]{20,80}$/.test(key);
    case "googlelens": return /^[a-f0-9]{64}$/.test(key);
    case "googlevision": return /^AIza[A-Za-z0-9_-]{35}$/.test(key);
    case "tmdb": return /^[A-Za-z0-9._-]{20,400}$/.test(key);
    case "mdblist": return /^[A-Za-z0-9_-]{10,100}$/.test(key);
    case "omdb": return /^[A-Za-z0-9]{6,40}$/.test(key);
    case "fantastic": case "pkge": case "17track": return /^[A-Za-z0-9_-]{16,200}$/.test(key);
  }
}
/** How a key ends; less of it for a short key. */
const ending = (key: string) => `…${key.slice(key.length >= 20 ? -4 : -2)}`;
/** Tells two keys apart without keeping either readable. */
const print = (settingsKey: Buffer, key: string) => createHmac("sha256", settingsKey).update(`print:${key}`).digest("hex");

interface OfferRow { service: ServiceId; app: AppId; value: string; ending: string; print: string; status: "waiting" | "done"; held: number }

export function keyOf(db: DB, settingsKey: Buffer, id: ServiceId): string {
  const r = db.prepare("SELECT value FROM keys WHERE service = ?").get(id) as { value: string } | undefined;
  return r ? decrypt(settingsKey, r.value, `key:${id}`) : "";
}
function put(db: DB, settingsKey: Buffer, id: ServiceId, key: string): void {
  db.prepare("INSERT INTO keys (service, value, ending, print, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(service) DO UPDATE SET value = excluded.value, ending = excluded.ending, print = excluded.print, updated_at = excluded.updated_at")
    .run(id, encrypt(settingsKey, key, `key:${id}`), ending(key), print(settingsKey, key), Date.now());
  // the same key found in an app needs no decision any more
  db.prepare("DELETE FROM offers WHERE service = ? AND print = ?").run(id, print(settingsKey, key));
}
export const saveKey = (db: DB, settingsKey: Buffer, id: ServiceId, key: string): void => tx(db, () => put(db, settingsKey, id, key));
export const removeKey = (db: DB, id: ServiceId): void => { db.prepare("DELETE FROM keys WHERE service = ?").run(id); };
export function setAllowed(db: DB, service: ServiceId, app: AppId, allowed: boolean): void {
  db.prepare("INSERT INTO access (service, app, allowed) VALUES (?, ?, ?) ON CONFLICT(service, app) DO UPDATE SET allowed = excluded.allowed").run(service, app, allowed ? 1 : 0);
}
const refusedApps = (db: DB) => new Set((db.prepare("SELECT service, app FROM access WHERE allowed = 0").all() as { service: string; app: string }[]).map((r) => `${r.service} ${r.app}`));

/** Use the key found in an app: it becomes the service's key. Different keys from other apps keep waiting. */
export function useOffer(db: DB, settingsKey: Buffer, service: ServiceId, app: AppId): void {
  tx(db, () => {
    const o = db.prepare("SELECT * FROM offers WHERE service = ? AND app = ? AND status = 'waiting'").get(service, app) as OfferRow | undefined;
    if (!o) throw notFound();
    put(db, settingsKey, service, decrypt(settingsKey, o.value, `offer:${service}:${app}`));
  });
}
/** Don't use it: the key is erased here, and the app is told to let go of it too. */
export function dropOffer(db: DB, service: ServiceId, app: AppId): void {
  const r = db.prepare("UPDATE offers SET status = 'done', value = '' WHERE service = ? AND app = ? AND status = 'waiting'").run(service, app);
  if (!r.changes) throw notFound();
}
export function removeEverything(db: DB): void { tx(db, () => db.exec("DELETE FROM keys; DELETE FROM offers; DELETE FROM access;")); }

/**
 * What an app gets: the keys it may use, and which of its own keys it can let go of. That is the case when the same
 * key is kept here, when another one is (its own then waits here for a decision), or when it isn't wanted. Without
 * any key for the service, the app keeps using its own until someone decides, so nothing stops working.
 */
export function answerFor(db: DB, settingsKey: Buffer, app: AppId, offered: { service: string; key: string }[]): { keys: Record<string, string>; taken: string[]; found: string[]; given: string[]; changed: boolean } {
  return tx(db, () => {
    const mine = APPS.find((a) => a.id === app)!.services as readonly ServiceId[], refused = refusedApps(db);
    const keys: Record<string, string> = {}, taken: string[] = [], found: string[] = [];
    for (const service of mine) {
      const kept = db.prepare("SELECT print FROM keys WHERE service = ?").get(service) as { print: string } | undefined;
      const was = db.prepare("SELECT * FROM offers WHERE service = ? AND app = ?").get(service, app) as OfferRow | undefined;
      const own = offered.find((o) => o.service === service)?.key;
      if (own && keyFits(service, own)) {
        const p = print(settingsKey, own);
        if (kept?.print === p || (was?.status === "done" && was.print === p)) taken.push(service);
        else {
          if (was?.status !== "waiting" || was.print !== p) {
            db.prepare("INSERT INTO offers (service, app, value, ending, print, status, held, created_at) VALUES (?, ?, ?, ?, ?, 'waiting', 0, ?) ON CONFLICT(service, app) DO UPDATE SET value = excluded.value, ending = excluded.ending, print = excluded.print, status = 'waiting', held = 0, created_at = excluded.created_at")
              .run(service, app, encrypt(settingsKey, own, `offer:${service}:${app}`), ending(own), p, Date.now());
            found.push(service);
          }
          if (kept) { taken.push(service); db.prepare("UPDATE offers SET held = 1 WHERE service = ? AND app = ?").run(service, app); }
        }
      } else if (was && !own && (was.status === "done" || !was.held)) {
        // the app has let go of it, or someone removed it there; a key that is only here now keeps waiting
        db.prepare("DELETE FROM offers WHERE service = ? AND app = ?").run(service, app);
      }
      if (kept && !refused.has(`${service} ${app}`)) keys[service] = keyOf(db, settingsKey, service);
    }
    const given = Object.keys(keys).sort(), before = (db.prepare("SELECT given FROM apps WHERE app = ?").get(app) as { given: string } | undefined)?.given;
    db.prepare("INSERT INTO apps (app, seen_at, given) VALUES (?, ?, ?) ON CONFLICT(app) DO UPDATE SET seen_at = excluded.seen_at, given = excluded.given").run(app, Date.now(), given.join(" "));
    return { keys, taken, found, given, changed: before !== given.join(" ") };
  });
}

/** This installation: an app that sees another one offers its copies again instead of erasing them (client.ts). */
export const homeOf = (db: DB): string => getSetting(db, "home")!.value;

/** What the page may know. */
export function overview(db: DB) {
  const kept = new Map((db.prepare("SELECT service, ending, updated_at FROM keys").all() as { service: string; ending: string; updated_at: number }[]).map((r) => [r.service, r]));
  const seen = new Map((db.prepare("SELECT app, seen_at, given FROM apps").all() as { app: string; seen_at: number; given: string }[]).map((r) => [r.app, r]));
  const refused = refusedApps(db);
  return {
    services: Object.fromEntries(SERVICES.map((s) => {
      const k = kept.get(s.id);
      return [s.id, { keySet: !!k, keyHint: k?.ending ?? "", updatedAt: k?.updated_at ?? null, apps: Object.fromEntries(appsFor(s.id).map((a) => [a.id, !refused.has(`${s.id} ${a.id}`)])) }];
    })),
    apps: APPS.map((a) => ({ id: a.id, seenAt: seen.get(a.id)?.seen_at ?? null, has: (seen.get(a.id)?.given ?? "").split(" ").filter(Boolean) })),
    found: (db.prepare("SELECT service, app, ending FROM offers WHERE status = 'waiting' ORDER BY service, app").all() as { service: string; app: string; ending: string }[]).map((r) => ({ service: r.service, app: r.app, ending: r.ending })),
  };
}

/**
 * Tries a key where the service has a free way to do so; the others are checked by their form only. Hosts are fixed
 * [A01-4]. Only a clear refusal stops the key from being saved: a service that is down says nothing about the key.
 */
export async function tryKey(id: ServiceId, key: string, fetcher: typeof fetch): Promise<void> {
  const c: { url: string; headers?: Record<string, string> } | null =
    id === "gemini" ? { url: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", headers: { "x-goog-api-key": key } }
    : id === "anthropic" ? { url: "https://api.anthropic.com/v1/models?limit=1", headers: { "x-api-key": key, "anthropic-version": "2023-06-01" } }
    : id === "googlelens" ? { url: `https://serpapi.com/account.json?${new URLSearchParams({ api_key: key })}` }
    : id === "tmdb" ? (key.startsWith("eyJ") ? { url: "https://api.themoviedb.org/3/authentication", headers: { authorization: `Bearer ${key}` } } : { url: `https://api.themoviedb.org/3/authentication?${new URLSearchParams({ api_key: key })}` })
    : null;
  if (!c) return;
  let status: number;
  try {
    const res = await fetcher(c.url, { headers: c.headers, redirect: "error", signal: AbortSignal.timeout(10_000) });
    status = res.status;
    await res.body?.cancel();
  } catch { return; }
  if (status === 401 || status === 403 || (id === "gemini" && status === 400)) throw new HttpError(400, "key_refused", "The service refused this key. Copy it again, or check that it is still active.");
}
