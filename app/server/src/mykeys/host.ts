/**
 * What the MyKeys client needs from MyFinances: its settings rows, a cipher and its log. client.ts and seal.ts are made by
 * scripts/sync-ui-kit.mjs from mykeys/server/src/mykeys; this file is MyFinances' own. Only index.ts may import these
 * files: they use node:crypto, which the browser preview hasn't got.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { settings } from "../db/schema";
import type { DB } from "../db/types";
import type { SharedKeys } from "../tax";
import { log } from "../security/log";
import { forgetShared, myKeysState, sharedKey, MyKeysLink, type OwnKeys } from "./client";

export type { DB };
export const getSetting = (db: DB, key: string) => db.select().from(settings).where(eq(settings.key, key)).get();
/** The client encrypts what it stores itself, so a value is always written as it comes. */
export const setSetting = (db: DB, key: string, value: string, _encrypted = false): void => { db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run(); };
export const deleteSetting = (db: DB, key: string): void => { db.delete(settings).where(eq(settings.key, key)).run(); };
export const tx = <T>(db: DB, fn: () => T): T => db.transaction(() => fn());
export const logInfo = (event: string, fields?: Record<string, unknown>): void => log("info", event, fields);

// the format of security/crypto.ts ("enc:v1:" + iv + ":" + ciphertext and tag), without waiting, and bound to the row's name
const PREFIX = "enc:v1:";
export function encrypt(key: Uint8Array, plain: string, name?: string): string {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", key, iv);
  if (name) c.setAAD(Buffer.from(name));
  const box = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `${PREFIX}${iv.toString("base64")}:${Buffer.concat([box, c.getAuthTag()]).toString("base64")}`;
}
export function decrypt(key: Uint8Array, stored: string, name?: string): string {
  const [iv = "", box = ""] = stored.slice(PREFIX.length).split(":"), b = Buffer.from(box, "base64");
  if (!stored.startsWith(PREFIX) || b.length < 16) throw new Error("not an encrypted value");
  const d = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"), { authTagLength: 16 });
  if (name) d.setAAD(Buffer.from(name));
  d.setAuthTag(b.subarray(-16));
  return Buffer.concat([d.update(b.subarray(0, -16)), d.final()]).toString("utf8");
}

/** The Anthropic key saved in Taxes, in the first account's finances (tax_kv, encrypted): MyKeys may take it over. */
export function ownKeys(db: DB, secretKey: Uint8Array): OwnKeys {
  const read = (): { apiKey?: string } => {
    const v = db.get<{ value: string } | undefined>(sql`SELECT value FROM tax_kv WHERE key = 'settings'`)?.value;
    if (!v) return {};
    try { return JSON.parse(v.startsWith(PREFIX) ? decrypt(secretKey, v) : v) as { apiKey?: string }; } catch { return {}; }
  };
  return { anthropic: {
    read: () => read().apiKey ?? "",
    drop: () => { const s = read(); if (s.apiKey) db.run(sql`UPDATE tax_kv SET value = ${encrypt(secretKey, JSON.stringify({ ...s, apiKey: "" }))} WHERE key = 'settings'`); },
  } };
}

/** MyKeys for this app: the link that asks for the key, and what the API may do with it (see tax.ts). */
export function connectMyKeys(db: DB, secretKey: Uint8Array): { link: MyKeysLink; keys: SharedKeys } {
  const settingsKey = Buffer.from(secretKey), link = new MyKeysLink({ db, settingsKey, own: ownKeys(db, secretKey) });
  return { link, keys: { key: () => sharedKey(db, settingsKey, "anthropic"), forget: () => forgetShared(db, "anthropic"), state: () => myKeysState(db), sync: () => link.sync() } };
}
