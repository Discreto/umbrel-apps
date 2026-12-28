/**
 * Phone notifications through ntfy (ntfy.sh or your own server, e.g. the ntfy app on Umbrel). Node only.
 * The server address is the person's choice, so it is checked like any outbound URL (A01-4): http(s) only, no
 * credentials or path, and after DNS no unspecified, loopback, link-local (incl. cloud metadata) or multicast address.
 * Private LAN addresses stay allowed: a self-hosted ntfy is the point. Redirects are refused and calls time out.
 */
import dns from "node:dns/promises";
import net from "node:net";
import { HttpError, bad } from "./errors";
import type { Note, Ntfy } from "./subscriptions";

export type NtfyFetch = (url: string, init: { method: "POST"; headers: Record<string, string>; body: string; redirect: "error"; signal: AbortSignal }) => Promise<{ status: number }>;
const defaultFetch: NtfyFetch = async (url, init) => { const r = await fetch(url, init); await r.body?.cancel(); return { status: r.status }; };

export function blockedAddress(ip: string): boolean {
  if (net.isIPv4(ip)) { const [a = 0, b = 0] = ip.split(".").map(Number); return a === 0 || a === 127 || (a === 169 && b === 254) || a >= 224; }
  const v = ip.toLowerCase();
  if (v.startsWith("::ffff:")) { const v4 = v.slice(7); return net.isIPv4(v4) ? blockedAddress(v4) : true; }
  return v === "::" || v === "::1" || /^fe[89ab]/.test(v) || v.startsWith("ff");
}

export async function checkNtfyServer(raw: string): Promise<string> {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { throw bad("Enter the ntfy server, for example https://ntfy.sh."); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw bad("The ntfy server must start with http:// or https://.");
  if (u.username || u.password || u.search || u.hash || (u.pathname !== "/" && u.pathname !== "")) throw bad("Enter only the ntfy server address, without a path or topic.");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!host || host.length > 253) throw bad("The ntfy server has no host name.");
  let addresses: string[];
  try { addresses = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true, verbatim: true })).map((a) => a.address); }
  catch { throw bad("Can't find that ntfy server. Check the address."); }
  if (!addresses.length || addresses.some(blockedAddress)) throw bad("That address can't be used for ntfy.");
  return `${u.protocol}//${u.host}`;
}

/** HTTP header values must be Latin-1: ntfy reads RFC 2047 encoded words for anything else. */
const header = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`);

export function makeNtfy(fetcher: NtfyFetch = defaultFetch): Ntfy {
  return {
    check: checkNtfyServer,
    async send(to, note: Note) {
      const base = await checkNtfyServer(to.server); // again at every send: the name may point elsewhere by now
      const headers: Record<string, string> = { Title: header(note.title.slice(0, 200)), Priority: String(note.priority ?? 3), "Content-Type": "text/plain; charset=utf-8" };
      if (note.tags?.length) headers.Tags = note.tags.join(",");
      if (note.click && /^https?:\/\//.test(note.click)) headers.Click = note.click;
      if (to.token) headers.Authorization = `Bearer ${to.token}`;
      let status: number;
      try { ({ status } = await fetcher(`${base}/${encodeURIComponent(to.topic)}`, { method: "POST", headers, body: note.message.slice(0, 2000), redirect: "error", signal: AbortSignal.timeout(15_000) })); }
      catch { throw new HttpError(502, "The ntfy server can't be reached."); }
      if (status === 401 || status === 403) throw new HttpError(502, "ntfy refused the access token for this topic.");
      if (status >= 400) throw new HttpError(502, "ntfy answered with an error.");
    },
  };
}
