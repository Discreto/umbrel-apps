/**
 * The outside APIs this app can use, and their keys (Settings → APIs). One place for every key: each is stored
 * encrypted under its own label (AES-256-GCM with the setting's name as associated data) [A04-2, A04-4], is never
 * sent to the page (only whether one is saved and its last four characters) [L-03, C-05], and is set or removed
 * by an admin who confirmed their password. Only the services below can be added: the list is fixed in code, so
 * a key can never send requests to a host chosen in the browser [A01-4].
 */
import { deleteSetting, getSetting, setSetting, type DB } from "./db.js";
import { decrypt, encrypt } from "./security/crypto.js";

export const API_IDS = ["anthropic", "tavily", "rapidapi", "brave", "serper"] as const;
export type ApiId = (typeof API_IDS)[number];

/** Per API: where its key is kept, and what a key looks like (checked before saving) [A05-4]. */
export const API_KEYS: Record<ApiId, { setting: string; re: RegExp; shape: string }> = {
  anthropic: { setting: "anthropic_key", re: /^sk-ant-[A-Za-z0-9_-]{20,300}$/, shape: "Paste the key exactly as Anthropic shows it (it starts with sk-ant-)." },
  tavily: { setting: "tavily_key", re: /^tvly-[A-Za-z0-9_-]{10,200}$/, shape: "Paste the key exactly as Tavily shows it (it starts with tvly-)." },
  rapidapi: { setting: "rapidapi_key", re: /^[A-Za-z0-9]{30,80}$/, shape: "Paste your RapidAPI key (letters and digits, from the X-RapidAPI-Key field)." },
  brave: { setting: "brave_key", re: /^[A-Za-z0-9_-]{20,80}$/, shape: "Paste your Brave Search API key exactly as Brave shows it." },
  serper: { setting: "serper_key", re: /^[A-Za-z0-9]{20,80}$/, shape: "Paste your Serper API key exactly as serper.dev shows it." },
};

/** The saved key, or "" when none is saved (or it can't be decrypted any more). */
export function apiKey(db: DB, settingsKey: Buffer, id: ApiId): string {
  const name = API_KEYS[id].setting;
  const s = getSetting(db, name);
  if (!s) return "";
  try { return decrypt(settingsKey, s.value, `setting:${name}`); } catch { return ""; }
}

/** Save (a string) or remove (null) an API's key. The caller has checked the key's shape. */
export function saveApiKey(db: DB, settingsKey: Buffer, id: ApiId, key: string | null) {
  const name = API_KEYS[id].setting;
  if (key === null) deleteSetting(db, name);
  else setSetting(db, name, encrypt(settingsKey, key, `setting:${name}`), true);
}

/** What the page may know: per API, whether a key is saved and its last four characters. */
export function readApis(db: DB, settingsKey: Buffer): Record<ApiId, { keySet: boolean; keyHint: string }> {
  return Object.fromEntries(API_IDS.map((id) => {
    const k = apiKey(db, settingsKey, id);
    return [id, { keySet: !!k, keyHint: k ? `…${k.slice(-4)}` : "" }];
  })) as Record<ApiId, { keySet: boolean; keyHint: string }>;
}
