/**
 * Notifications through ntfy (ntfy.sh or your own ntfy server, e.g. the ntfy app on Umbrel).
 * The server address is the user's choice, so it is checked like any outbound URL [A01-4]: http(s) only,
 * no credentials or path, and after DNS no unspecified, link-local (incl. cloud metadata) or multicast
 * addresses. Private LAN addresses stay allowed: a self-hosted ntfy is the point. Redirects are refused,
 * calls time out, and the access token (if any) is stored encrypted.
 */
import dns from "node:dns/promises";
import net from "node:net";
import type { DB } from "../db.js";
import { HttpError } from "../security/http.js";
import { logError, logSecurityEvent } from "../security/log.js";
import { readNtfyToken, readSettings } from "../settings.js";

export type NotifyFetch = (url: string, init: { method: "POST"; headers: Record<string, string>; body: string; redirect: "error"; signal: AbortSignal }) => Promise<{ status: number }>;
export const defaultNotifyFetch: NotifyFetch = async (url, init) => { const r = await fetch(url, init); await r.body?.cancel(); return { status: r.status }; };

export const TOPIC_RE = /^[A-Za-z0-9_-]{1,64}$/;

export async function checkNtfyServer(raw: string, resolve = true): Promise<string> {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { throw new HttpError(400, "bad_request", "Enter the ntfy server, for example https://ntfy.sh."); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new HttpError(400, "bad_request", "The ntfy server must start with http:// or https://.");
  if (u.username || u.password || u.search || u.hash || (u.pathname !== "/" && u.pathname !== "")) throw new HttpError(400, "bad_request", "Enter only the ntfy server address, without a path or topic.");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!host || host.length > 253) throw new HttpError(400, "bad_request", "The ntfy server has no host name.");
  if (resolve) {
    let addresses: string[];
    try { addresses = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true, verbatim: true })).map((a) => a.address); }
    catch { throw new HttpError(400, "ntfy_unreachable", `Can't find "${host}". Check the ntfy server address.`); }
    if (!addresses.length || addresses.some(blockedAddress)) throw new HttpError(400, "bad_request", "That address can't be used for ntfy.");
  }
  return `${u.protocol}//${u.host}`;
}
export function blockedAddress(ip: string): boolean {
  if (net.isIPv4(ip)) { const [a = 0, b = 0] = ip.split(".").map(Number); return a === 0 || (a === 169 && b === 254) || a >= 224; }
  const v = ip.toLowerCase();
  if (v.startsWith("::ffff:")) return blockedAddress(v.slice(7));
  return v === "::" || v.startsWith("fe8") || v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb") || v.startsWith("ff");
}

/** HTTP header values must be Latin-1: ntfy reads RFC 2047 encoded words for anything else. */
const header = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`);

export interface Note { title: string; message: string; tags?: string[]; priority?: 1 | 2 | 3 | 4 | 5; click?: string }

/** Sends one notification. Returns false (and logs) when ntfy isn't set up or fails; throws only when `strict`. */
export async function sendNote(db: DB, settingsKey: Buffer, owner: string, note: Note, fetcher: NotifyFetch = defaultNotifyFetch, strict = false): Promise<boolean> {
  const s = readSettings(db, owner);
  if (!s.ntfyTopic) { if (strict) throw new HttpError(409, "ntfy_not_configured", "Choose an ntfy topic in Settings → Notifications first."); return false; }
  try {
    const base = await checkNtfyServer(s.ntfyServer);
    const token = readNtfyToken(db, settingsKey, owner);
    const headers: Record<string, string> = { Title: header(note.title.slice(0, 200)), Priority: String(note.priority ?? 3), "Content-Type": "text/plain; charset=utf-8" };
    if (note.tags?.length) headers.Tags = note.tags.join(",");
    if (note.click && /^https?:\/\//.test(note.click)) headers.Click = note.click;
    if (token) headers.Authorization = `Bearer ${token}`;
    const r = await fetcher(`${base}/${encodeURIComponent(s.ntfyTopic)}`, { method: "POST", headers, body: note.message.slice(0, 2000), redirect: "error", signal: AbortSignal.timeout(15_000) });
    if (r.status >= 400) throw new HttpError(502, "ntfy_error", r.status === 401 || r.status === 403 ? "ntfy refused the access token for this topic." : `ntfy answered with an error (${r.status}).`);
    logSecurityEvent(db, "notification_sent", { ip: "system", requestId: "notify", userId: owner }, { status: r.status });
    return true;
  } catch (e) {
    logSecurityEvent(db, "notification_failed", { ip: "system", requestId: "notify", userId: owner }, { error: e instanceof HttpError ? e.code : "network" });
    if (!(e instanceof HttpError)) logError("notify_failed", e);
    if (strict) throw e instanceof HttpError ? e : new HttpError(503, "ntfy_unreachable", "The ntfy server can't be reached.");
    return false;
  }
}
