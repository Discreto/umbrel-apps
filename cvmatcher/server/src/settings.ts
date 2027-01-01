import { deleteSetting, getSetting, setSetting, type DB } from "./db.js";
import { ALLOWED_MODELS, AnthropicClient, DEFAULT_MODEL, type AiClient } from "./ai/client.js";
import { DEFAULT_OLLAMA_URL, OLLAMA_MODEL_RE, OllamaClient } from "./ai/ollama.js";
import { forgetShared, myKeysState, sharedHint, sharedKey, type OwnKeys } from "./mykeys/client.js";
import { ownSourceKey } from "./jobs/feed.js";
import { decrypt, encrypt } from "./security/crypto.js";
import { HttpError } from "./security/http.js";


export type AiProvider = "anthropic" | "ollama";
export interface AppSettings {
  provider: AiProvider;
  ollamaUrl: string;
  ollamaModel: string | null;
  ollamaUseGpu: boolean;
  aiKeySet: boolean;
  aiKeyHint: string | null;
  /** the chosen AI can be used. A key from MyKeys alone chooses nothing: CVs go to Anthropic only after an admin picks it. */
  aiReady: boolean;
  model: string;
}

export function readSettings(db: DB): AppSettings {
  const shared = sharedHint(db, "anthropic"), own = !!getSetting(db, "ai_api_key"), chosen = getSetting(db, "ai_provider")?.value, ollamaModel = getSetting(db, "ollama_model")?.value ?? null;
  return {
    provider: chosen === "ollama" ? "ollama" : "anthropic",
    aiReady: chosen === "ollama" ? !!ollamaModel : own || (shared !== null && !!chosen),
    ollamaUrl: getSetting(db, "ollama_url")?.value ?? DEFAULT_OLLAMA_URL,
    ollamaModel,
    ollamaUseGpu: getSetting(db, "ollama_use_gpu")?.value === "1",
    aiKeySet: shared !== null || own,
    aiKeyHint: shared ?? getSetting(db, "ai_api_key_hint")?.value ?? null,
    model: getSetting(db, "ai_model")?.value ?? DEFAULT_MODEL,
  };
}

/** The API key is stored with AES-256-GCM, key derived from the app secret [A04-2, L-03]. */
export function saveApiKey(db: DB, settingsKey: Buffer, apiKey: string): void {
  refuseWhenManaged(db);
  forgetShared(db, "anthropic");
  setSetting(db, "ai_api_key", encrypt(settingsKey, apiKey, "setting:ai_api_key"), true);
  setSetting(db, "ai_api_key_hint", "…" + apiKey.slice(-4));
}

export function removeApiKey(db: DB): void {
  refuseWhenManaged(db);
  forgetShared(db, "anthropic");
  dropApiKey(db);
}
function dropApiKey(db: DB): void {
  deleteSetting(db, "ai_api_key");
  deleteSetting(db, "ai_api_key_hint");
}

/** While MyKeys looks after the keys, they can't be changed here. */
export function refuseWhenManaged(db: DB): void {
  if (myKeysState(db).managed) throw new HttpError(409, "managed", "MyKeys looks after the keys now. Add or change them there.");
}
/** The Anthropic key saved in this app itself, or "". */
function ownApiKey(db: DB, settingsKey: Buffer): string {
  const s = getSetting(db, "ai_api_key");
  if (!s) return "";
  try { return decrypt(settingsKey, s.value, "setting:ai_api_key"); } catch { return ""; }
}
/** What MyKeys may ask of this app's own keys: read them to move them, and let go of them (mykeys/client.ts). */
export const ownKeys = (db: DB, settingsKey: Buffer): OwnKeys => ({
  // a key saved here was in use unless Ollama was chosen: that choice stays when the key moves
  anthropic: { read: () => ownApiKey(db, settingsKey), drop: () => { if (!getSetting(db, "ai_provider")) useAnthropic(db); dropApiKey(db); } },
  fantastic: { read: () => ownSourceKey(db, settingsKey, "fantastic_key"), drop: () => deleteSetting(db, "fantastic_key") },
});

export function saveModel(db: DB, model: string): void {
  if (!(ALLOWED_MODELS as readonly string[]).includes(model)) throw new HttpError(400, "bad_request", "Unknown model.");
  setSetting(db, "ai_model", model);
}

/** Local AI with Ollama: the address is checked by the route (checkOllamaUrl) before it gets here. */
export function saveOllama(db: DB, url: string, model: string, useGpu = false): void {
  if (!OLLAMA_MODEL_RE.test(model)) throw new HttpError(400, "bad_request", "Unknown model name.");
  setSetting(db, "ollama_use_gpu", useGpu ? "1" : "0");
  setSetting(db, "ollama_url", url);
  setSetting(db, "ollama_model", model);
  setSetting(db, "ai_provider", "ollama");
}

export function useAnthropic(db: DB): void {
  setSetting(db, "ai_provider", "anthropic");
}

export type AiFactory = (db: DB) => AiClient;

export function defaultAiFactory(settingsKey: Buffer, baseUrl: string): AiFactory {
  return (db) => {
    const s = readSettings(db);
    if (s.provider === "ollama") {
      if (!s.ollamaModel) throw new HttpError(409, "ai_not_configured", "Pick an Ollama model in Settings first.");
      return new OllamaClient(s.ollamaUrl, s.ollamaModel, s.ollamaUseGpu);
    }
    const shared = sharedKey(db, settingsKey, "anthropic");
    if (shared) {
      if (!s.aiReady) throw new HttpError(409, "ai_not_configured", "Choose an AI in Settings first.");
      return new AnthropicClient(shared, s.model, baseUrl);
    }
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
