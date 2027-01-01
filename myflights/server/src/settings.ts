// Product settings: flight data (RapidAPI key for AeroDataBox), notifications (ntfy) and how often flights are checked.
import { deleteSetting, getSetting, setSetting, type DB } from "./db.js";
import { MAP_STYLES } from "./routes/tiles.js";
import { forgetShared, myKeysState, sharedHint, sharedKey, type OwnKeys } from "./mykeys/client.js";
import { decrypt, encrypt } from "./security/crypto.js";
import { HttpError } from "./security/http.js";

export interface FlightSettings {
  keySet: boolean; keyHint: string | null;
  autoCheck: boolean;
  ntfyServer: string; ntfyTopic: string; ntfyTokenSet: boolean;
  delayMinutes: number; notifyGate: boolean; notifyReminder: boolean;
  lang: "en" | "pt";
  /** API calls this month (AeroDataBox plans count them) */
  callsThisMonth: number;
}
export const DEFAULT_NTFY = "https://ntfy.sh";
const month = (now = Date.now()) => new Date(now).toISOString().slice(0, 7);

/** The flight-data key, automatic checks and the call count are the same for everyone (an admin sets them);
 *  notifications are each person's own: settings rows "<name>:<user id>". */
export const PERSONAL_KEYS = ["ntfy_server", "ntfy_topic", "ntfy_token", "ntfy_token_hint", "delay_minutes", "notify_gate", "notify_reminder", "lang", "map_style", "auto_photos"] as const;
const own = (name: string, owner: string | null) => (owner ? `${name}:${owner}` : `${name}:-`);

export function readSettings(db: DB, owner: string | null = null): FlightSettings {
  const g = (k: string) => getSetting(db, k)?.value;
  const p = (k: string) => g(own(k, owner));
  const calls = g("api_calls")?.split(" ") ?? [];
  return {
    keySet: sharedHint(db, "rapidapi") !== null || !!getSetting(db, "rapidapi_key"), keyHint: sharedHint(db, "rapidapi") ?? g("rapidapi_key_hint") ?? null,
    autoCheck: g("auto_check") !== "0",
    ntfyServer: p("ntfy_server") ?? DEFAULT_NTFY, ntfyTopic: p("ntfy_topic") ?? "", ntfyTokenSet: !!getSetting(db, own("ntfy_token", owner)),
    delayMinutes: Number(p("delay_minutes") ?? 15), notifyGate: p("notify_gate") !== "0", notifyReminder: p("notify_reminder") !== "0",
    lang: p("lang") === "pt" ? "pt" : "en",
    callsThisMonth: calls[0] === month() ? Number(calls[1]) || 0 : 0,
  };
}

/** Secrets are stored with AES-256-GCM, key derived from the app secret [A04-2]. The AAD is the setting's own
 *  name (without the person), so a token saved before people had their own settings still opens. */
function saveSecret(db: DB, settingsKey: Buffer, name: string, row: string, value: string | null) {
  if (value === null) { deleteSetting(db, row); deleteSetting(db, row.replace(name, `${name}_hint`)); return; }
  setSetting(db, row, encrypt(settingsKey, value, `setting:${name}`), true);
  setSetting(db, row.replace(name, `${name}_hint`), "…" + value.slice(-4));
}
function readSecret(db: DB, settingsKey: Buffer, name: string, row: string): string | null {
  const s = getSetting(db, row);
  if (!s) return null;
  try { return decrypt(settingsKey, s.value, `setting:${name}`); } catch { return null; }
}
/** While MyKeys looks after the keys, they can't be changed here. */
export function refuseWhenManaged(db: DB): void {
  if (myKeysState(db).managed) throw new HttpError(409, "managed", "MyKeys looks after the keys now. Add or change them there.");
}
export function saveKey(db: DB, k: Buffer, key: string | null): void {
  refuseWhenManaged(db);
  forgetShared(db, "rapidapi");
  saveSecret(db, k, "rapidapi_key", "rapidapi_key", key);
}
/** The key to use: the one from MyKeys, otherwise this app's own. */
export const readKey = (db: DB, k: Buffer) => sharedKey(db, k, "rapidapi") || readSecret(db, k, "rapidapi_key", "rapidapi_key");
/** What MyKeys may ask of this app's own key: read it to move it, and let go of it (mykeys/client.ts). */
export const ownKeys = (db: DB, k: Buffer): OwnKeys => ({ rapidapi: { read: () => readSecret(db, k, "rapidapi_key", "rapidapi_key") ?? "", drop: () => saveSecret(db, k, "rapidapi_key", "rapidapi_key", null) } });
export const saveNtfyToken = (db: DB, k: Buffer, owner: string, token: string | null) => saveSecret(db, k, "ntfy_token", own("ntfy_token", owner), token);
export const readNtfyToken = (db: DB, k: Buffer, owner: string) => readSecret(db, k, "ntfy_token", own("ntfy_token", owner));

export const saveAutoCheck = (db: DB, on: boolean) => setSetting(db, "auto_check", on ? "1" : "0");
export function saveOptions(db: DB, owner: string, o: { ntfyServer: string; ntfyTopic: string; delayMinutes: number; notifyGate: boolean; notifyReminder: boolean; lang: "en" | "pt" }) {
  setSetting(db, own("ntfy_server", owner), o.ntfyServer);
  setSetting(db, own("ntfy_topic", owner), o.ntfyTopic);
  setSetting(db, own("delay_minutes", owner), String(o.delayMinutes));
  setSetting(db, own("notify_gate", owner), o.notifyGate ? "1" : "0");
  setSetting(db, own("notify_reminder", owner), o.notifyReminder ? "1" : "0");
  setSetting(db, own("lang", owner), o.lang);
}

export type MapStyle = (typeof MAP_STYLES)[number];
/** How this person's maps look, and whether trips get a photo of the place by themselves. */
export function readMaps(db: DB, owner: string): { style: MapStyle; autoPhotos: boolean } {
  const s = getSetting(db, own("map_style", owner))?.value;
  return { style: MAP_STYLES.find((x) => x === s) ?? "quiet", autoPhotos: getSetting(db, own("auto_photos", owner))?.value !== "0" };
}
export function saveMaps(db: DB, owner: string, o: { style: MapStyle; autoPhotos: boolean }) {
  setSetting(db, own("map_style", owner), o.style);
  setSetting(db, own("auto_photos", owner), o.autoPhotos ? "1" : "0");
}

export function countCall(db: DB, now = Date.now()) {
  const s = readSettings(db);
  setSetting(db, "api_calls", `${month(now)} ${s.callsThisMonth + 1}`);
}
