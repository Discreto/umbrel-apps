// Product settings: each person's notifications (ntfy) and reminder days, and whether offers pages are checked.
import { deleteSetting, getSetting, setSetting, type DB } from "./db.js";
import { decrypt, encrypt } from "./security/crypto.js";

export interface VoucherSettings {
  /** offers pages are checked once a day (the same for everyone; an admin sets it) */
  offersCheck: boolean;
  ntfyServer: string; ntfyTopic: string; ntfyTokenSet: boolean;
  /** days before expiry to be reminded, largest first, e.g. [30, 7, 1] */
  remindDays: number[];
  notifyOffers: boolean;
  lang: "en" | "pt";
}
export const DEFAULT_NTFY = "https://ntfy.sh";
export const DEFAULT_REMIND_DAYS = [30, 7, 1];

/** Notifications are each person's own: settings rows "<name>:<user id>". */
export const PERSONAL_KEYS = ["ntfy_server", "ntfy_topic", "ntfy_token", "ntfy_token_hint", "remind_days", "notify_offers", "lang"] as const;
const own = (name: string, owner: string | null) => (owner ? `${name}:${owner}` : `${name}:-`);

export function parseDays(raw: string | undefined): number[] {
  if (raw === undefined) return DEFAULT_REMIND_DAYS;
  const out = raw.split(",").map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 365);
  return [...new Set(out)].sort((a, b) => b - a).slice(0, 5);
}

export function readSettings(db: DB, owner: string | null = null): VoucherSettings {
  const g = (k: string) => getSetting(db, k)?.value;
  const p = (k: string) => g(own(k, owner));
  return {
    offersCheck: g("offers_check") !== "0",
    ntfyServer: p("ntfy_server") ?? DEFAULT_NTFY, ntfyTopic: p("ntfy_topic") ?? "", ntfyTokenSet: !!getSetting(db, own("ntfy_token", owner)),
    remindDays: parseDays(p("remind_days")),
    notifyOffers: p("notify_offers") !== "0",
    lang: p("lang") === "pt" ? "pt" : "en",
  };
}

/** Secrets are stored with AES-256-GCM, key derived from the app secret [A04-2]. */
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
export const saveNtfyToken = (db: DB, k: Buffer, owner: string, token: string | null) => saveSecret(db, k, "ntfy_token", own("ntfy_token", owner), token);
export const readNtfyToken = (db: DB, k: Buffer, owner: string) => readSecret(db, k, "ntfy_token", own("ntfy_token", owner));

export const saveOffersCheck = (db: DB, on: boolean) => setSetting(db, "offers_check", on ? "1" : "0");
export function saveOptions(db: DB, owner: string, o: { ntfyServer: string; ntfyTopic: string; remindDays: number[]; notifyOffers: boolean; lang: "en" | "pt" }) {
  setSetting(db, own("ntfy_server", owner), o.ntfyServer);
  setSetting(db, own("ntfy_topic", owner), o.ntfyTopic);
  setSetting(db, own("remind_days", owner), parseDays(o.remindDays.join(",")).join(","));
  setSetting(db, own("notify_offers", owner), o.notifyOffers ? "1" : "0");
  setSetting(db, own("lang", owner), o.lang);
}
