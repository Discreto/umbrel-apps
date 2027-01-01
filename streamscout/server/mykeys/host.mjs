/**
 * What the MyKeys client needs from StreamScout: its settings rows, its cipher and its log. client.mjs and seal.mjs are
 * made by scripts/sync-ui-kit.mjs from mykeys/server/src/mykeys; this file is StreamScout's own.
 */
import storage from "../db.js";
import crypto from "../security/crypto.js";

let logger = { info() {} };
export const useLogger = (l) => { logger = l; };
export const logInfo = (msg, fields) => logger.info(msg, fields);

export const getSetting = (db, key) => db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
export const setSetting = (db, key, value, encrypted = false) => { db.prepare("INSERT INTO settings (key, value, encrypted) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, encrypted = excluded.encrypted").run(key, value, encrypted ? 1 : 0); };
export const deleteSetting = (db, key) => { db.prepare("DELETE FROM settings WHERE key = ?").run(key); };
export const tx = (db, fn) => storage.transaction(db, fn);

// the row's name travels inside the box, so a value moved to another row is refused
export const encrypt = (key, value, name) => crypto.makeCipher(key).encrypt(`${name}\n${value}`);
export function decrypt(key, box, name) {
  const text = crypto.makeCipher(key).decrypt(box);
  if (!text.startsWith(`${name}\n`)) throw new Error("This value belongs to another setting");
  return text.slice(name.length + 1);
}
