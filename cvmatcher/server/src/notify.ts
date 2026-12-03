/**
 * Phone notifications when the job feed finds a new match for one of your CVs (ported from MyParcels'
 * notify.ts, same checks), sent with ntfy (ntfy.sh or your own server, e.g. the ntfy app on Umbrel) and/or a Home
 * Assistant webhook (an automation there sends it to the Home Assistant phone app).
 *
 * Both addresses are the owner's choice, so they are checked like any outbound URL [A01-4]: http(s) only,
 * no credentials, a fixed shape (ntfy: server only; Home Assistant: /api/webhook/<id>), and after DNS no
 * unspecified, link-local (incl. cloud metadata) or multicast addresses. Private LAN addresses stay
 * allowed on purpose (self-hosted ntfy, Home Assistant on the Umbrel). Redirects are refused, calls time
 * out. The ntfy token and the webhook address (its id is a secret) are stored encrypted.
 */
import dns from "node:dns/promises";
import net from "node:net";
import { deleteSetting, getSetting, setSetting, type DB } from "./db.js";
import { decrypt, encrypt } from "./security/crypto.js";
import { HttpError } from "./security/http.js";
import { logError, logSecurityEvent } from "./security/log.js";

export type NotifyFetch = (url: string, init: { method: "POST"; headers: Record<string, string>; body: string; redirect: "error"; signal: AbortSignal }) => Promise<{ status: number }>;
export const defaultNotifyFetch: NotifyFetch = async (url, init) => { const r = await fetch(url, init); await r.body?.cancel(); return { status: r.status }; };
/** The fetch the job feed's notes go through (tests swap in a fake). */
let feedFetch: NotifyFetch = defaultNotifyFetch;
export const useNotifyFetch = (f: NotifyFetch) => { feedFetch = f; };
export const notifyFetch = (): NotifyFetch => feedFetch;

export const TOPIC_RE = /^[A-Za-z0-9_-]{1,64}$/;
export const DEFAULT_NTFY = "https://ntfy.sh";

export interface NotifySettings { ntfyServer: string; ntfyTopic: string; ntfyTokenSet: boolean; haWebhookSet: boolean; haWebhookHint: string | null; lang: "en" | "pt" }
/** Everyone sets up their own phone notifications: settings rows "<name>:<user id>". */
export const NOTIFY_KEYS = ["ntfy_server", "ntfy_topic", "ntfy_token", "ha_webhook", "ha_webhook_hint", "notify_lang"] as const;
const k = (name: string, owner: string) => `${name}:${owner}`;
export function readNotify(db: DB, owner: string): NotifySettings {
  const g = (n: string) => getSetting(db, k(n, owner))?.value;
  return { ntfyServer: g("ntfy_server") ?? DEFAULT_NTFY, ntfyTopic: g("ntfy_topic") ?? "", ntfyTokenSet: !!getSetting(db, k("ntfy_token", owner)),
    haWebhookSet: !!getSetting(db, k("ha_webhook", owner)), haWebhookHint: g("ha_webhook_hint") ?? null, lang: g("notify_lang") === "pt" ? "pt" : "en" };
}
// the AAD stays the setting's own name, so secrets saved before people had their own settings still open
function secret(db: DB, key: Buffer, owner: string, name: string, value?: string | null) {
  if (value === undefined) { const s = getSetting(db, k(name, owner)); if (!s) return null; try { return decrypt(key, s.value, `setting:${name}`); } catch { return null; } }
  if (value === null) { deleteSetting(db, k(name, owner)); deleteSetting(db, k(`${name}_hint`, owner)); return null; }
  setSetting(db, k(name, owner), encrypt(key, value, `setting:${name}`), true);
  return value;
}
export function saveNotify(db: DB, key: Buffer, owner: string, o: { ntfyServer: string; ntfyTopic: string; lang: "en" | "pt"; ntfyToken?: string | null; haWebhook?: string | null }) {
  setSetting(db, k("ntfy_server", owner), o.ntfyServer);
  setSetting(db, k("ntfy_topic", owner), o.ntfyTopic);
  setSetting(db, k("notify_lang", owner), o.lang);
  if (o.ntfyToken !== undefined) secret(db, key, owner, "ntfy_token", o.ntfyToken);
  if (o.haWebhook !== undefined) {
    secret(db, key, owner, "ha_webhook", o.haWebhook);
    if (o.haWebhook) setSetting(db, k("ha_webhook_hint", owner), new URL(o.haWebhook).host);
  }
}

export function blockedAddress(ip: string): boolean {
  if (net.isIPv4(ip)) { const [a = 0, b = 0] = ip.split(".").map(Number); return a === 0 || (a === 169 && b === 254) || a >= 224; }
  const v = ip.toLowerCase();
  if (v.startsWith("::ffff:")) return blockedAddress(v.slice(7));
  return v === "::" || v.startsWith("fe8") || v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb") || v.startsWith("ff");
}
async function checkHost(u: URL, what: string) {
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!host || host.length > 253) throw new HttpError(400, "bad_request", `The ${what} address has no host name.`);
  let addresses: string[];
  try { addresses = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true, verbatim: true })).map((a) => a.address); }
  catch { throw new HttpError(400, "unreachable", `Can't find "${host}". Check the ${what} address.`); }
  if (!addresses.length || addresses.some(blockedAddress)) throw new HttpError(400, "bad_request", `That address can't be used for ${what}.`);
}
/** "https://ntfy.sh" (server only). */
export async function checkNtfyServer(raw: string): Promise<string> {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { throw new HttpError(400, "bad_request", "Enter the ntfy server, for example https://ntfy.sh."); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new HttpError(400, "bad_request", "The ntfy server must start with http:// or https://.");
  if (u.username || u.password || u.search || u.hash || (u.pathname !== "/" && u.pathname !== "")) throw new HttpError(400, "bad_request", "Enter only the ntfy server address, without a path or topic.");
  await checkHost(u, "ntfy");
  return `${u.protocol}//${u.host}`;
}
/** "http://umbrel.local:8123/api/webhook/<id>": Home Assistant's webhook trigger. */
export async function checkWebhook(raw: string): Promise<string> {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { throw new HttpError(400, "bad_request", "Paste the webhook address from Home Assistant, like http://umbrel.local:8123/api/webhook/…"); }
  if ((u.protocol !== "http:" && u.protocol !== "https:") || u.username || u.password || u.search || u.hash || !/^\/api\/webhook\/[A-Za-z0-9_-]{8,128}$/.test(u.pathname))
    throw new HttpError(400, "bad_request", "That isn't a Home Assistant webhook address (…/api/webhook/<id>).");
  await checkHost(u, "Home Assistant");
  return u.toString();
}

const header = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`);
export interface Note { title: string; message: string; tags?: string[]; priority?: 1 | 2 | 3 | 4 | 5 }

/** Sends to every channel that is set up. Returns how many got it; throws only when `strict`. */
export async function sendNote(db: DB, key: Buffer, owner: string, note: Note, fetcher: NotifyFetch = defaultNotifyFetch, strict = false): Promise<number> {
  const s = readNotify(db, owner);
  const webhook = secret(db, key, owner, "ha_webhook");
  if (!s.ntfyTopic && !webhook) { if (strict) throw new HttpError(409, "not_configured", "Set up ntfy or a Home Assistant webhook first."); return 0; }
  let sent = 0;
  const go = async (what: string, run: () => Promise<{ status: number }>) => {
    try {
      const r = await run();
      if (r.status >= 400) throw new HttpError(502, "notify_error", `${what} answered with an error (${r.status}).`);
      sent++;
    } catch (e) {
      logSecurityEvent(db, "notification_failed", { ip: "system", requestId: "notify", userId: owner }, { channel: what, error: e instanceof HttpError ? e.code : "network" });
      if (!(e instanceof HttpError)) logError("notify_failed", e);
      if (strict) throw e instanceof HttpError ? e : new HttpError(503, "unreachable", `${what} can't be reached.`);
    }
  };
  if (s.ntfyTopic) await go("ntfy", async () => {
    const base = await checkNtfyServer(s.ntfyServer);
    const token = secret(db, key, owner, "ntfy_token");
    const headers: Record<string, string> = { Title: header(note.title.slice(0, 200)), Priority: String(note.priority ?? 3), "Content-Type": "text/plain; charset=utf-8" };
    if (note.tags?.length) headers.Tags = note.tags.join(",");
    if (token) headers.Authorization = `Bearer ${token}`;
    return fetcher(`${base}/${encodeURIComponent(s.ntfyTopic)}`, { method: "POST", headers, body: note.message.slice(0, 2000), redirect: "error", signal: AbortSignal.timeout(15_000) });
  });
  if (webhook) await go("Home Assistant", async () => {
    const url = await checkWebhook(webhook);
    return fetcher(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: note.title.slice(0, 200), message: note.message.slice(0, 2000) }), redirect: "error", signal: AbortSignal.timeout(15_000) });
  });
  if (sent) logSecurityEvent(db, "notification_sent", { ip: "system", requestId: "notify", userId: owner }, { channels: sent });
  return sent;
}

/** One note per run and person: the new matches, best first. */
export function matchNote(matches: { title: string; company: string; score: number; cv: string }[], lang: "en" | "pt"): Note {
  const top = [...matches].sort((a, b) => b.score - a.score);
  const first = top[0]!;
  const title = top.length === 1
    ? (lang === "pt" ? `Nova correspondência: ${first.title}` : `New match: ${first.title}`)
    : (lang === "pt" ? `${top.length} novas correspondências` : `${top.length} new matches`);
  const lines = top.slice(0, 8).map((m) => `${m.score}% · ${m.title}${m.company ? ` · ${m.company}` : ""} (${m.cv})`);
  if (top.length > 8) lines.push(lang === "pt" ? `e mais ${top.length - 8} no feed de vagas` : `and ${top.length - 8} more in the job feed`);
  return { title: title.slice(0, 200), message: lines.join("\n"), tags: ["briefcase"], priority: 3 };
}
