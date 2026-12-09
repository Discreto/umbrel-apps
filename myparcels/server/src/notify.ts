/**
 * Phone notifications through ntfy (ntfy.sh or your own server, e.g. the ntfy app on Umbrel), per person.
 * Shared by CV Matcher and MyParcels: scripts/sync-ui-kit.mjs copies it from cvmatcher. What each app sends
 * (its notes) lives in the app's own code.
 *
 * The ntfy server is the owner's choice, so it is checked like any outbound URL [A01-4]: http(s) only, no
 * credentials, server only (no path), and after DNS no unspecified, link-local (incl. cloud metadata) or
 * multicast addresses. Private LAN addresses stay allowed on purpose (a self-hosted ntfy). Redirects are
 * refused, calls time out. The ntfy access token is stored encrypted.
 */
import dns from "node:dns/promises";
import net from "node:net";
import { deleteSetting, getSetting, setSetting, type DB } from "./db.js";
import { decrypt, encrypt } from "./security/crypto.js";
import { HttpError } from "./security/http.js";
import { logError, logSecurityEvent } from "./security/log.js";

export type NotifyFetch = (url: string, init: { method: "POST"; headers: Record<string, string>; body: string; redirect: "error"; signal: AbortSignal }) => Promise<{ status: number }>;
export const defaultNotifyFetch: NotifyFetch = async (url, init) => { const r = await fetch(url, init); await r.body?.cancel(); return { status: r.status }; };

export const TOPIC_RE = /^[A-Za-z0-9_-]{1,64}$/;
export const DEFAULT_NTFY = "https://ntfy.sh";

export interface NotifySettings { ntfyServer: string; ntfyTopic: string; ntfyTokenSet: boolean; lang: "en" | "pt" }
/** Everyone sets up their own phone notifications: settings rows "<name>:<user id>". */
export const NOTIFY_KEYS = ["ntfy_server", "ntfy_topic", "ntfy_token", "notify_lang"] as const;
const k = (name: string, owner: string) => `${name}:${owner}`;
export function readNotify(db: DB, owner: string): NotifySettings {
  const g = (n: string) => getSetting(db, k(n, owner))?.value;
  return { ntfyServer: g("ntfy_server") ?? DEFAULT_NTFY, ntfyTopic: g("ntfy_topic") ?? "", ntfyTokenSet: !!getSetting(db, k("ntfy_token", owner)),
    lang: g("notify_lang") === "pt" ? "pt" : "en" };
}
// the AAD stays the setting's own name, so secrets saved before people had their own settings still open
function secret(db: DB, key: Buffer, owner: string, name: string, value?: string | null) {
  if (value === undefined) { const s = getSetting(db, k(name, owner)); if (!s) return null; try { return decrypt(key, s.value, `setting:${name}`); } catch { return null; } }
  if (value === null) { deleteSetting(db, k(name, owner)); return null; }
  setSetting(db, k(name, owner), encrypt(key, value, `setting:${name}`), true);
  return value;
}
export function saveNotify(db: DB, key: Buffer, owner: string, o: { ntfyServer: string; ntfyTopic: string; lang: "en" | "pt"; ntfyToken?: string | null }) {
  setSetting(db, k("ntfy_server", owner), o.ntfyServer);
  setSetting(db, k("ntfy_topic", owner), o.ntfyTopic);
  setSetting(db, k("notify_lang", owner), o.lang);
  if (o.ntfyToken !== undefined) secret(db, key, owner, "ntfy_token", o.ntfyToken);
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
const header = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`);
export interface Note { title: string; message: string; tags?: string[]; priority?: 1 | 2 | 3 | 4 | 5 }

/** Sends one note through ntfy. Returns 1 when sent, 0 when ntfy isn't set up or failed; throws only when `strict`. */
export async function sendNote(db: DB, key: Buffer, owner: string, note: Note, fetcher: NotifyFetch = defaultNotifyFetch, strict = false): Promise<number> {
  const s = readNotify(db, owner);
  if (!s.ntfyTopic) { if (strict) throw new HttpError(409, "not_configured", "Choose an ntfy topic first."); return 0; }
  try {
    const base = await checkNtfyServer(s.ntfyServer);
    const token = secret(db, key, owner, "ntfy_token");
    const headers: Record<string, string> = { Title: header(note.title.slice(0, 200)), Priority: String(note.priority ?? 3), "Content-Type": "text/plain; charset=utf-8" };
    if (note.tags?.length) headers.Tags = note.tags.join(",");
    if (token) headers.Authorization = `Bearer ${token}`;
    const r = await fetcher(`${base}/${encodeURIComponent(s.ntfyTopic)}`, { method: "POST", headers, body: note.message.slice(0, 2000), redirect: "error", signal: AbortSignal.timeout(15_000) });
    if (r.status >= 400) throw new HttpError(502, "notify_error", r.status === 401 || r.status === 403 ? "ntfy refused the access token for this topic." : `ntfy answered with an error (${r.status}).`);
    logSecurityEvent(db, "notification_sent", { ip: "system", requestId: "notify", userId: owner }, { channels: 1 });
    return 1;
  } catch (e) {
    logSecurityEvent(db, "notification_failed", { ip: "system", requestId: "notify", userId: owner }, { channel: "ntfy", error: e instanceof HttpError ? e.code : "network" });
    if (!(e instanceof HttpError)) logError("notify_failed", e);
    if (strict) throw e instanceof HttpError ? e : new HttpError(503, "unreachable", "ntfy can't be reached.");
    return 0;
  }
}
