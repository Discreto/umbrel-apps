/**
 * The shared AI Queue (its own app, ai-queue/ in this repository): one line for Ollama, used by every app that
 * calls it, so this app can say who is ahead of it ("2 ahead: CV Matcher, MyCollections").
 *
 * Used only when the package says where it is (AI_QUEUE_URL, AI_QUEUE_TOKEN: on Umbrel the app's own token,
 * computed in exports.sh), the queue answers, and Settings → AI still has the default Ollama address: a person
 * who typed another Ollama server gets that server, directly. Without AI Queue, Ollama is called directly as
 * before. The queue speaks Ollama's own API, so only the address and three headers change. The token is sent
 * only to AI_QUEUE_URL, which comes from the package, never from a person [A01-4].
 */
import { randomBytes } from "node:crypto";

/** this app's name as the queue shows it to people and to other apps */
export const QUEUE_LABEL = "MyCollections";
const TOKEN_RE = /^[a-z0-9][a-z0-9-]{0,39}\.[0-9a-f]{64}$/;

type Fetcher = typeof fetch;

function settings(): { url: string; token: string } | null {
  const raw = process.env.AI_QUEUE_URL ?? "", token = process.env.AI_QUEUE_TOKEN ?? "";
  if (!raw || !TOKEN_RE.test(token)) return null;
  try {
    const u = new URL(raw);
    if ((u.protocol !== "http:" && u.protocol !== "https:") || u.username || u.password || u.search || u.hash || (u.pathname !== "/" && u.pathname !== "")) return null;
    return { url: `${u.protocol}//${u.host}`, token };
  } catch { return null; }
}

/** a new ticket: the id this app gives a request, to ask the queue where it stands */
export const newTicket = (): string => randomBytes(12).toString("base64url");

let seen: { ok: boolean; at: number; url: string } = { ok: false, at: 0, url: "" };
/** Whether AI Queue answers; remembered for 30 seconds (10 when it didn't), so a run doesn't ask each time. */
async function reachable(url: string, fetcher: Fetcher): Promise<boolean> {
  const now = Date.now();
  if (seen.url === url && now - seen.at < (seen.ok ? 30_000 : 10_000)) return seen.ok;
  let ok = false;
  try { ok = (await fetcher(`${url}/health`, { redirect: "error", signal: AbortSignal.timeout(2000) })).ok; } catch { ok = false; }
  seen = { ok, at: Date.now(), url };
  return ok;
}
/** for tests: forget whether the queue answered */
export const forgetQueue = () => { seen = { ok: false, at: 0, url: "" }; };

/**
 * Where an Ollama call goes: AI Queue (with this app's token and the request's ticket) or Ollama itself.
 * `base` is null when the caller must check and use its own Ollama address.
 */
export async function ollamaRoute(ollamaUrl: string, defaultUrl: string, req: { model: string; ticket?: string }, fetcher: Fetcher): Promise<{ base: string | null; headers: Record<string, string>; queued: boolean }> {
  const q = settings();
  const isDefault = ollamaUrl.replace(/\/+$/, "") === defaultUrl;
  if (!q || !isDefault || !(await reachable(q.url, fetcher))) return { base: null, headers: {}, queued: false };
  return {
    base: q.url, queued: true,
    headers: { authorization: `Bearer ${q.token}`, "x-queue-label": QUEUE_LABEL, "x-queue-model": req.model, ...(req.ticket ? { "x-queue-ticket": req.ticket } : {}) },
  };
}

/**
 * Where this app's request stands in the shared line: how many requests are ahead and from which apps (each
 * name once, in line order). null when the queue isn't used, doesn't know the ticket (running, or not sent yet)
 * or doesn't answer within 3 seconds.
 */
export async function queuePosition(ticket: string, fetcher: Fetcher): Promise<{ ahead: number; apps: string[] } | null> {
  const q = settings();
  if (!q) return null;
  try {
    const res = await fetcher(`${q.url}/queue/position?ticket=${encodeURIComponent(ticket)}`, { redirect: "error", signal: AbortSignal.timeout(3000), headers: { authorization: `Bearer ${q.token}` } });
    if (!res.ok) return null;
    const j = (await res.json()) as { position?: unknown; ahead?: unknown };
    const n = typeof j.position === "number" && Number.isInteger(j.position) && j.position >= 0 ? Math.min(j.position, 999) : 0;
    // names come from another app: kept to short plain text, and the page shows them as text only
    const apps = Array.isArray(j.ahead) ? [...new Set(j.ahead.filter((a): a is string => typeof a === "string").map((a) => a.replace(/[^\p{L}\p{N} ._-]/gu, "").slice(0, 40)).filter(Boolean))].slice(0, 6) : [];
    return n > 0 ? { ahead: n, apps } : null;
  } catch { return null; }
}
