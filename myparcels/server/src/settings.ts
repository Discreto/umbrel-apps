import { deleteSetting, getSetting, setSetting, type DB } from "./db.js";
import { decrypt, encrypt } from "./security/crypto.js";
import { HttpError } from "./security/http.js";
import { SeventeenTrack, type TrackFetch } from "./track/seventeen.js";

export interface AppSettings {
  trackKeySet: boolean;
  trackKeyHint: string | null;
  /** hours between automatic checks of packages on the way */
  checkEveryHours: number;
  autoCheck: boolean;
}

export function readSettings(db: DB): AppSettings {
  return {
    trackKeySet: !!getSetting(db, "track_api_key"),
    trackKeyHint: getSetting(db, "track_api_key_hint")?.value ?? null,
    checkEveryHours: Number(getSetting(db, "check_every_hours")?.value ?? 4),
    autoCheck: getSetting(db, "auto_check")?.value !== "0",
  };
}

/** The 17TRACK key is stored with AES-256-GCM, key derived from the app secret [A04-2]. */
export function saveTrackKey(db: DB, settingsKey: Buffer, key: string): void {
  setSetting(db, "track_api_key", encrypt(settingsKey, key, "setting:track_api_key"), true);
  setSetting(db, "track_api_key_hint", "…" + key.slice(-4));
}

export function removeTrackKey(db: DB): void {
  deleteSetting(db, "track_api_key");
  deleteSetting(db, "track_api_key_hint");
}

export function saveChecking(db: DB, checkEveryHours: number, autoCheck: boolean): void {
  setSetting(db, "check_every_hours", String(checkEveryHours));
  setSetting(db, "auto_check", autoCheck ? "1" : "0");
}

export type TrackerFactory = (db: DB) => SeventeenTrack;

export function defaultTrackerFactory(settingsKey: Buffer, base: string, fetcher?: TrackFetch): TrackerFactory {
  return (db) => {
    const stored = getSetting(db, "track_api_key");
    if (!stored) throw new HttpError(409, "track_not_configured", "Add your 17TRACK API key in Settings first.");
    let key: string;
    try {
      key = decrypt(settingsKey, stored.value, "setting:track_api_key");
    } catch {
      throw new HttpError(409, "track_not_configured", "The saved 17TRACK key can't be read (the app secret changed). Enter it again in Settings.");
    }
    return new SeventeenTrack(key, base, fetcher);
  };
}
