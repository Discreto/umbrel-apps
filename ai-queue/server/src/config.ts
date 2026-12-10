/**
 * Settings come from the environment (the Umbrel package or a plain docker-compose.yml) and are checked once at
 * start: a wrong value stops the app with a clear log line instead of running half-configured [A02-4].
 */
export interface Config {
  port: number;
  /** where Ollama answers, for example http://ollama_ollama_1:11434 (only this server is ever called) */
  ollamaUrl: string;
  /** the key app tokens are derived from (HMAC-SHA256 of the app's id); at least 32 characters */
  clientKey: string;
  /** most requests waiting at once, all apps together, and per app */
  maxWaiting: number;
  maxWaitingPerApp: number;
  /** a request may wait this long for its turn, and then run this long */
  maxWaitMs: number;
  maxRunMs: number;
  /** largest request body (photos travel base64 in the JSON) */
  maxBodyBytes: number;
}

const int = (env: NodeJS.ProcessEnv, name: string, def: number, min: number, max: number): number => {
  const raw = env[name];
  if (raw === undefined || raw === "") return def;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${name} must be a whole number from ${min} to ${max}.`);
  return n;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const clientKey = env.CLIENT_KEY ?? "";
  if (clientKey.length < 32 || clientKey.length > 512) throw new Error("CLIENT_KEY must be set (32 to 512 characters). On Umbrel the package sets it; elsewhere use `openssl rand -hex 32`.");
  let u: URL;
  try { u = new URL(env.OLLAMA_URL ?? ""); } catch { throw new Error("OLLAMA_URL must be Ollama's address, for example http://ollama:11434."); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("OLLAMA_URL must start with http:// or https://.");
  if (u.username || u.password || u.search || u.hash || (u.pathname !== "/" && u.pathname !== "")) throw new Error("OLLAMA_URL is only the address and port, without a path.");
  return {
    port: int(env, "PORT", 8080, 1, 65535),
    ollamaUrl: `${u.protocol}//${u.host}`,
    clientKey,
    maxWaiting: int(env, "MAX_WAITING", 24, 1, 200),
    maxWaitingPerApp: int(env, "MAX_WAITING_PER_APP", 8, 1, 200),
    maxWaitMs: int(env, "MAX_WAIT_MINUTES", 360, 1, 24 * 60) * 60_000,
    maxRunMs: int(env, "MAX_RUN_MINUTES", 180, 1, 24 * 60) * 60_000,
    maxBodyBytes: int(env, "MAX_BODY_MB", 96, 1, 512) * 1024 * 1024,
  };
}
