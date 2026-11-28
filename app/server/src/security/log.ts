/**
 * Structured logging (A09-3): one JSON object per line on stdout, which Docker collects.
 * JSON encoding escapes CR/LF, so user input can't forge log lines. Keys that look like
 * secrets are redacted (A09-2); never pass request bodies or personal data in here.
 */
const SECRET_KEY = /pass|token|cookie|secret|session|authorization|apikey|api_key|key$/i;

function redact(v: unknown, depth = 0): unknown {
  if (depth > 3 || v === null || typeof v !== "object") return typeof v === "string" && v.length > 300 ? v.slice(0, 300) + "…" : v;
  if (Array.isArray(v)) return v.slice(0, 20).map((x) => redact(x, depth + 1));
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, SECRET_KEY.test(k) ? "[redacted]" : redact(x, depth + 1)]));
}

export type Level = "info" | "warn" | "error";
let sink: (line: string) => void = (line) => console.log(line);
/** Tests can capture log lines. */
export const setLogSink = (fn: (line: string) => void) => { sink = fn; };

export function log(level: Level, event: string, fields: Record<string, unknown> = {}) {
  sink(JSON.stringify({ time: new Date().toISOString(), level, event, ...(redact(fields) as object) }));
}
