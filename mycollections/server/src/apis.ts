/**
 * The outside APIs this app can use, and their keys (Settings → APIs). One place for every key: each is stored
 * encrypted under its own label (AES-256-GCM with the setting's name as associated data) [A04-2, A04-4], is never
 * sent to the page (only whether one is saved and its last four characters) [L-03, C-05], and is set or removed
 * by an admin who confirmed their password. Only the services below can be added: the list is fixed in code, so
 * a key can never send requests to a host chosen in the browser [A01-4].
 */
import { deleteSetting, getSetting, setSetting, type DB } from "./db.js";
import { forgetShared, myKeysState, sharedKey, type OwnKeys } from "./mykeys/client.js";
import { decrypt, encrypt } from "./security/crypto.js";
import { HttpError } from "./security/http.js";

export const API_IDS = ["anthropic", "gemini", "tavily", "rapidapi", "brave", "serper", "googlevision", "googlelens"] as const;
export type ApiId = (typeof API_IDS)[number];

/** Per API: where its key is kept, and the message when a key doesn't fit (keyFits, before saving) [A05-4]. */
export const API_KEYS: Record<ApiId, { setting: string; shape: string }> = {
  anthropic: { setting: "anthropic_key", shape: "Paste the key exactly as Anthropic shows it (it starts with sk-ant-)." },
  gemini: { setting: "gemini_key", shape: "Paste the key exactly as Google AI Studio shows it (it starts with AQ. or AIza)." },
  tavily: { setting: "tavily_key", shape: "Paste the key exactly as Tavily shows it (it starts with tvly-)." },
  rapidapi: { setting: "rapidapi_key", shape: "Paste your RapidAPI key (letters and digits, from the X-RapidAPI-Key field)." },
  brave: { setting: "brave_key", shape: "Paste your Brave Search API key exactly as Brave shows it." },
  serper: { setting: "serper_key", shape: "Paste your Serper API key exactly as serper.dev shows it." },
  googlevision: { setting: "googlevision_key", shape: "Paste the API key exactly as Google Cloud shows it (it starts with AIza)." },
  googlelens: { setting: "serpapi_key", shape: "Paste your SerpApi Private API Key exactly as serpapi.com shows it (64 letters and digits)." },
};

/** Whether a key has the shape of the given API's keys. Fixed, anchored patterns without nested repetition. */
export function keyFits(id: ApiId, key: string): boolean {
  switch (id) {
    case "anthropic": return /^sk-ant-[A-Za-z0-9_-]{20,300}$/.test(key);
    // AI Studio's auth keys (AQ., from 2026) and the older standard keys (AIza) (1.14.1)
    case "gemini": return /^AQ\.[A-Za-z0-9_.-]{20,300}$/.test(key) || /^AIza[A-Za-z0-9_-]{30,60}$/.test(key);
    case "tavily": return /^tvly-[A-Za-z0-9_-]{10,200}$/.test(key);
    case "rapidapi": return /^[A-Za-z0-9]{30,80}$/.test(key);
    case "brave": return /^[A-Za-z0-9_-]{20,80}$/.test(key);
    case "serper": return /^[A-Za-z0-9]{20,80}$/.test(key);
    case "googlevision": return /^AIza[A-Za-z0-9_-]{35}$/.test(key);
    case "googlelens": return /^[a-f0-9]{64}$/.test(key);
  }
}

/**
 * Keys that may come from the environment when none is saved in the app (1.14.0): only a default for a fresh
 * install, so normal setup still needs no .env edits [U-02]. A key saved in Settings → APIs wins.
 */
const ENV_KEYS: Partial<Record<ApiId, string>> = { gemini: "GEMINI_API_KEY", rapidapi: "RAPIDAPI_KEY" };
/** The key from the environment, when it has the API's shape (an invalid value is ignored, never logged). */
export function envKey(id: ApiId, env: NodeJS.ProcessEnv = process.env): string {
  const name = ENV_KEYS[id];
  const v = name ? (env[name] ?? "").trim() : "";
  return v && keyFits(id, v) ? v : "";
}

/** The key an admin saved in this app itself, or "". */
function ownKey(db: DB, settingsKey: Buffer, id: ApiId): string {
  const name = API_KEYS[id].setting, s = getSetting(db, name);
  if (!s) return "";
  try { return decrypt(settingsKey, s.value, `setting:${name}`); } catch { return ""; }
}
/** The key to use: the one from MyKeys, otherwise the one saved here (or, for a few APIs, from the environment), or "". */
export function apiKey(db: DB, settingsKey: Buffer, id: ApiId): string {
  const shared = sharedKey(db, settingsKey, id);
  if (shared) return shared;
  return getSetting(db, API_KEYS[id].setting) ? ownKey(db, settingsKey, id) : envKey(id);
}
/** What MyKeys may ask of this app's own keys: read them to move them, and let go of them (mykeys/client.ts). */
export const ownKeys = (db: DB, settingsKey: Buffer): OwnKeys => Object.fromEntries(API_IDS.map((id) => [id, { read: () => ownKey(db, settingsKey, id), drop: () => deleteSetting(db, API_KEYS[id].setting) }]));

/** While MyKeys looks after the keys, they can't be changed here. */
export function refuseWhenManaged(db: DB): void {
  if (myKeysState(db).managed) throw new HttpError(409, "managed", "MyKeys looks after the keys now. Add or change them there.");
}

/** Save (a string) or remove (null) an API's key. The caller has checked the key's shape. */
export function saveApiKey(db: DB, settingsKey: Buffer, id: ApiId, key: string | null) {
  refuseWhenManaged(db);
  const name = API_KEYS[id].setting;
  forgetShared(db, id);
  if (key === null) deleteSetting(db, name);
  else setSetting(db, name, encrypt(settingsKey, key, `setting:${name}`), true);
}

/** What the page may know: per API, whether a key is saved and its last four characters. */
/** fromEnv: the key comes from the environment (it can't be removed in the app, only replaced). */
export function readApis(db: DB, settingsKey: Buffer): Record<ApiId, { keySet: boolean; keyHint: string; shared?: boolean; fromEnv?: boolean }> {
  return Object.fromEntries(API_IDS.map((id) => {
    const k = apiKey(db, settingsKey, id);
    const shared = !!sharedKey(db, settingsKey, id), fromEnv = !!k && !shared && !getSetting(db, API_KEYS[id].setting);
    return [id, { keySet: !!k, keyHint: k ? `…${k.slice(-4)}` : "", ...(shared ? { shared } : {}), ...(fromEnv ? { fromEnv } : {}) }];
  })) as Record<ApiId, { keySet: boolean; keyHint: string; shared?: boolean; fromEnv?: boolean }>;
}
