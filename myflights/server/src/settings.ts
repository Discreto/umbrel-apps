// Product settings: flight data (RapidAPI key for AeroDataBox), notifications (ntfy) and how often flights are checked.
import { deleteSetting, getSetting, setSetting, type DB } from "./db.js";
import { decrypt, encrypt } from "./security/crypto.js";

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

export function readSettings(db: DB): FlightSettings {
  const g = (k: string) => getSetting(db, k)?.value;
  const calls = g("api_calls")?.split(" ") ?? [];
  return {
    keySet: !!getSetting(db, "rapidapi_key"), keyHint: g("rapidapi_key_hint") ?? null,
    autoCheck: g("auto_check") !== "0",
    ntfyServer: g("ntfy_server") ?? DEFAULT_NTFY, ntfyTopic: g("ntfy_topic") ?? "", ntfyTokenSet: !!getSetting(db, "ntfy_token"),
    delayMinutes: Number(g("delay_minutes") ?? 15), notifyGate: g("notify_gate") !== "0", notifyReminder: g("notify_reminder") !== "0",
    lang: g("lang") === "pt" ? "pt" : "en",
    callsThisMonth: calls[0] === month() ? Number(calls[1]) || 0 : 0,
  };
}

/** Secrets are stored with AES-256-GCM, key derived from the app secret [A04-2]. */
function saveSecret(db: DB, settingsKey: Buffer, name: string, value: string | null) {
  if (value === null) { deleteSetting(db, name); deleteSetting(db, `${name}_hint`); return; }
  setSetting(db, name, encrypt(settingsKey, value, `setting:${name}`), true);
  setSetting(db, `${name}_hint`, "…" + value.slice(-4));
}
function readSecret(db: DB, settingsKey: Buffer, name: string): string | null {
  const s = getSetting(db, name);
  if (!s) return null;
  try { return decrypt(settingsKey, s.value, `setting:${name}`); } catch { return null; }
}
export const saveKey = (db: DB, k: Buffer, key: string | null) => saveSecret(db, k, "rapidapi_key", key);
export const readKey = (db: DB, k: Buffer) => readSecret(db, k, "rapidapi_key");
export const saveNtfyToken = (db: DB, k: Buffer, token: string | null) => saveSecret(db, k, "ntfy_token", token);
export const readNtfyToken = (db: DB, k: Buffer) => readSecret(db, k, "ntfy_token");

export function saveOptions(db: DB, o: { autoCheck: boolean; ntfyServer: string; ntfyTopic: string; delayMinutes: number; notifyGate: boolean; notifyReminder: boolean; lang: "en" | "pt" }) {
  setSetting(db, "auto_check", o.autoCheck ? "1" : "0");
  setSetting(db, "ntfy_server", o.ntfyServer);
  setSetting(db, "ntfy_topic", o.ntfyTopic);
  setSetting(db, "delay_minutes", String(o.delayMinutes));
  setSetting(db, "notify_gate", o.notifyGate ? "1" : "0");
  setSetting(db, "notify_reminder", o.notifyReminder ? "1" : "0");
  setSetting(db, "lang", o.lang);
}

export function countCall(db: DB, now = Date.now()) {
  const s = readSettings(db);
  setSetting(db, "api_calls", `${month(now)} ${s.callsThisMonth + 1}`);
}
