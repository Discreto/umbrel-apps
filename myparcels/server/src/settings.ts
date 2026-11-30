import { deleteSetting, getSetting, setSetting, type DB } from "./db.js";
import { decrypt, encrypt } from "./security/crypto.js";
import { HttpError } from "./security/http.js";
import { PkgeTrack } from "./track/pkge.js";
import { SeventeenTrack, type TrackFetch, type Tracker } from "./track/seventeen.js";

/** Tracking services MyParcels can use. pkge.net is the default when its key is set. */
export const PROVIDERS = ["pkge", "17track"] as const;
export type Provider = (typeof PROVIDERS)[number];
const KEY_SETTING: Record<Provider, string> = { pkge: "pkge_api_key", "17track": "track_api_key" };

export interface AppSettings {
  provider: Provider;
  keys: Record<Provider, { set: boolean; hint: string | null }>;
  /** kept for older clients: the active service's key */
  trackKeySet: boolean;
  /** hours between automatic checks of packages on the way */
  checkEveryHours: number;
  autoCheck: boolean;
}

export function activeProvider(db: DB): Provider {
  const chosen = getSetting(db, "track_provider")?.value;
  if (chosen === "pkge" || chosen === "17track") return chosen;
  return getSetting(db, "track_api_key") && !getSetting(db, "pkge_api_key") ? "17track" : "pkge";
}

export function readSettings(db: DB): AppSettings {
  const key = (p: Provider) => ({ set: !!getSetting(db, KEY_SETTING[p]), hint: getSetting(db, `${KEY_SETTING[p]}_hint`)?.value ?? null });
  const provider = activeProvider(db);
  const keys = { pkge: key("pkge"), "17track": key("17track") };
  return {
    provider, keys, trackKeySet: keys[provider].set,
    checkEveryHours: Number(getSetting(db, "check_every_hours")?.value ?? 4),
    autoCheck: getSetting(db, "auto_check")?.value !== "0",
  };
}

/** Keys are stored with AES-256-GCM, key derived from the app secret [A04-2]. */
export function saveKey(db: DB, settingsKey: Buffer, provider: Provider, key: string): void {
  const name = KEY_SETTING[provider];
  setSetting(db, name, encrypt(settingsKey, key, `setting:${name}`), true);
  setSetting(db, `${name}_hint`, "…" + key.slice(-4));
}

export function removeKey(db: DB, provider: Provider): void {
  deleteSetting(db, KEY_SETTING[provider]);
  deleteSetting(db, `${KEY_SETTING[provider]}_hint`);
}

/** Switching services: packages on the way are added to the new one at the next check. */
export function setProvider(db: DB, provider: Provider): void {
  if (activeProvider(db) === provider && getSetting(db, "track_provider")) return;
  const changed = activeProvider(db) !== provider;
  setSetting(db, "track_provider", provider);
  if (changed) db.prepare("UPDATE parcels SET registered = 0, checked_at = NULL, carrier_code = NULL WHERE received_at IS NULL").run();
}

/** Older name, used by tests and the 17TRACK route. */
export const saveTrackKey = (db: DB, settingsKey: Buffer, key: string) => saveKey(db, settingsKey, "17track", key);

export function saveChecking(db: DB, checkEveryHours: number, autoCheck: boolean): void {
  setSetting(db, "check_every_hours", String(checkEveryHours));
  setSetting(db, "auto_check", autoCheck ? "1" : "0");
}

export type TrackerFactory = (db: DB) => Tracker;

export function makeTracker(provider: Provider, key: string, bases: { track: string; pkge: string }, fetcher?: TrackFetch): Tracker {
  return provider === "pkge" ? new PkgeTrack(key, bases.pkge, fetcher) : new SeventeenTrack(key, bases.track, fetcher);
}

export function defaultTrackerFactory(settingsKey: Buffer, bases: { track: string; pkge: string } | string, fetcher?: TrackFetch): TrackerFactory {
  const b = typeof bases === "string" ? { track: bases, pkge: "https://api.pkge.net/v1" } : bases;
  return (db) => {
    const provider = activeProvider(db);
    const name = KEY_SETTING[provider];
    const label = provider === "pkge" ? "pkge.net" : "17TRACK";
    const stored = getSetting(db, name);
    if (!stored) throw new HttpError(409, "track_not_configured", `Add your ${label} API key in Settings first.`);
    let key: string;
    try {
      key = decrypt(settingsKey, stored.value, `setting:${name}`);
    } catch {
      throw new HttpError(409, "track_not_configured", `The saved ${label} key can't be read (the app secret changed). Enter it again in Settings.`);
    }
    return makeTracker(provider, key, b, fetcher);
  };
}
