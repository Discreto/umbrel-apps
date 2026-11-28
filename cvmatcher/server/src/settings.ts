import { deleteSetting, getSetting, setSetting, type DB } from "./db.js";
import { ALLOWED_MODELS, AnthropicClient, DEFAULT_MODEL, type AiClient } from "./ai/client.js";
import { decrypt, encrypt } from "./security/crypto.js";
import { HttpError } from "./security/http.js";

export const DEFAULT_RETENTION_DAYS = 180;

export interface AppSettings {
  aiKeySet: boolean;
  aiKeyHint: string | null;
  model: string;
  retentionDays: number;
}

export function readSettings(db: DB): AppSettings {
  const hint = getSetting(db, "ai_api_key_hint")?.value ?? null;
  return {
    aiKeySet: !!getSetting(db, "ai_api_key"),
    aiKeyHint: hint,
    model: getSetting(db, "ai_model")?.value ?? DEFAULT_MODEL,
    retentionDays: Number(getSetting(db, "retention_days")?.value ?? DEFAULT_RETENTION_DAYS),
  };
}

/** The API key is stored with AES-256-GCM, key derived from the app secret [A04-2, L-03]. */
export function saveApiKey(db: DB, settingsKey: Buffer, apiKey: string): void {
  setSetting(db, "ai_api_key", encrypt(settingsKey, apiKey, "setting:ai_api_key"), true);
  setSetting(db, "ai_api_key_hint", "…" + apiKey.slice(-4));
}

export function removeApiKey(db: DB): void {
  deleteSetting(db, "ai_api_key");
  deleteSetting(db, "ai_api_key_hint");
}

export function saveModel(db: DB, model: string): void {
  if (!(ALLOWED_MODELS as readonly string[]).includes(model)) throw new HttpError(400, "bad_request", "Unknown model.");
  setSetting(db, "ai_model", model);
}

export function saveRetention(db: DB, days: number): void {
  setSetting(db, "retention_days", String(days));
}

export type AiFactory = (db: DB) => AiClient;

export function defaultAiFactory(settingsKey: Buffer, baseUrl: string): AiFactory {
  return (db) => {
    const stored = getSetting(db, "ai_api_key");
    if (!stored) throw new HttpError(409, "ai_not_configured", "AI is not set up yet. Add an API key in Settings.");
    let key: string;
    try {
      key = decrypt(settingsKey, stored.value, "setting:ai_api_key");
    } catch {
      throw new HttpError(409, "ai_not_configured", "The saved API key can't be read (the app secret changed). Enter it again in Settings.");
    }
    return new AnthropicClient(key, readSettings(db).model, baseUrl);
  };
}
