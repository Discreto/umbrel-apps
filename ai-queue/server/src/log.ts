/**
 * Structured logs to stdout (Docker keeps them) [A09-3]. Only fixed event names and short, known fields go
 * in: never tokens, headers or request bodies (prompts and photos) [A09-2]. Strings lose control characters,
 * so a value can't start a fake log line.
 */
const clean = (v: unknown): unknown => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 120) : typeof v === "number" || typeof v === "boolean" || v === null ? v : undefined);

export type LogEvent = "started" | "queued" | "running" | "finished" | "refused" | "auth_refused" | "upstream_error" | "error";

export function log(event: LogEvent, fields: Record<string, string | number | boolean | null | undefined> = {}): void {
  const out: Record<string, unknown> = { time: new Date().toISOString(), event };
  for (const [k, v] of Object.entries(fields)) { const c = clean(v); if (c !== undefined) out[k] = c; }
  process.stdout.write(`${JSON.stringify(out)}\n`);
}
