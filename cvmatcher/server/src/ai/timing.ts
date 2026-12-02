/**
 * How long the AI usually takes, so the page can count down instead of showing a stopwatch: the median of
 * the last 8 finished runs per kind of work and model, kept in the settings table (a few numbers, no
 * content). Same file in every app that uses AI.
 */
import { getSetting, setSetting, type DB } from "../db.js";

const KEY = "ai_timing";
const KEEP = 8, MAX_KEYS = 40;
type Timing = Record<string, number[]>;

function read(db: DB): Timing {
  try {
    const v = JSON.parse(getSetting(db, KEY)?.value ?? "{}") as unknown;
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: Timing = {};
    for (const [k, xs] of Object.entries(v as Record<string, unknown>)) if (Array.isArray(xs)) out[k] = xs.filter((x): x is number => typeof x === "number" && Number.isFinite(x) && x > 0).slice(-KEEP);
    return out;
  } catch { return {}; }
}

/** The key for one kind of work done by one model, e.g. "assess:ollama:qwen2.5:7b". */
export const timingKey = (kind: string, provider: string, model: string) => `${kind}:${provider}:${model}`.slice(0, 120);

/** Remembers how long a finished run took (failed and stopped runs aren't representative: don't record them). */
export function recordAiRun(db: DB, key: string, ms: number): void {
  if (!Number.isFinite(ms) || ms <= 0 || ms > 6 * 3600e3) return;
  const all = read(db);
  all[key] = [...(all[key] ?? []), Math.round(ms / 1000)].slice(-KEEP);
  const keys = Object.keys(all);
  if (keys.length > MAX_KEYS) for (const k of keys.slice(0, keys.length - MAX_KEYS)) delete all[k];
  setSetting(db, KEY, JSON.stringify(all));
}

/** Seconds per kind of work when there's nothing to go by yet: Claude answers in about half a minute, a local model on a CPU in minutes. */
const FALLBACK: Record<string, { cloud: number; local: number }> = {
  assess: { cloud: 40, local: 420 }, tips: { cloud: 40, local: 360 }, interview: { cloud: 50, local: 420 }, match: { cloud: 20, local: 240 },
};
/** The key and usual seconds for one kind of work by the AI chosen in Settings now. */
export function aiTiming(db: DB, kind: keyof typeof FALLBACK): { key: string; expected: number | null } {
  const provider = getSetting(db, "ai_provider")?.value === "ollama" ? "ollama" : "anthropic";
  const model = provider === "ollama" ? getSetting(db, "ollama_model")?.value ?? "" : getSetting(db, "ai_model")?.value ?? "";
  const key = timingKey(kind, provider, model);
  return { key, expected: expectedAiSeconds(db, key, FALLBACK[kind]![provider === "ollama" ? "local" : "cloud"]) };
}

/** Seconds it usually takes: the median of the recent runs, or the fallback when there are none yet. */
export function expectedAiSeconds(db: DB, key: string, fallback: number | null = null): number | null {
  const xs = [...(read(db)[key] ?? [])].sort((a, b) => a - b);
  if (!xs.length) return fallback;
  const m = Math.floor(xs.length / 2);
  return xs.length % 2 ? xs[m]! : Math.round((xs[m - 1]! + xs[m]!) / 2);
}
