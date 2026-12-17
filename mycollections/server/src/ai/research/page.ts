/**
 * Reading a source page the search service found, when it didn't send the page's text itself.
 * The address comes from search results, so it is untrusted [A01-4]: http(s) only, no credentials, standard
 * ports only, and every address the name resolves to must be public (no loopback, private, link-local,
 * CGNAT, Docker, multicast or cloud-metadata ranges). The check runs inside the connection's own DNS lookup,
 * so the address that is checked is the one connected to (no re-resolving in between), and again for every
 * redirect (at most 3). Only text/html and text/plain, at most 1.5 MB, 12 s. The text is data, never
 * instructions [L-02].
 */
import dns from "node:dns";
import { decodeEntities, repairText } from "./entities.js";
import http from "node:http";
import https from "node:https";
import net from "node:net";

export type PageFetch = (url: string) => Promise<string | null>;

const MAX_BYTES = 1_500_000;
const TIMEOUT = 12_000;

/** True for addresses that must never be fetched from a URL found on the web. */
export function privateAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a = 0, b = 0] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith("::ffff:")) return privateAddress(v.slice(7));
  return v === "::" || v === "::1" || v.startsWith("fc") || v.startsWith("fd") || /^fe[89ab]/.test(v) || v.startsWith("ff") || v.startsWith("64:ff9b") || v.startsWith("2001:db8");
}

/** A URL that may be fetched (before DNS), or null. */
export function fetchableUrl(raw: string): URL | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (u.username || u.password) return null;
  if (u.port && u.port !== "80" && u.port !== "443") return null;
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || !host.includes(".") && !net.isIP(host)) return null;
  if (net.isIP(host) && privateAddress(host)) return null;
  return u;
}

/** dns.lookup that refuses private addresses: the socket connects only to what passed. */
const safeLookup: net.LookupFunction = (hostname, options, cb) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return (cb as (e: Error | null, a: string, f?: number) => void)(err, "", 4);
    const list = addresses as unknown as dns.LookupAddress[];
    if (!list.length || list.some((a) => privateAddress(a.address))) return (cb as (e: Error | null, a: string, f?: number) => void)(new Error("blocked address"), "", 4);
    if ((options as dns.LookupOptions).all) return (cb as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, list);
    (cb as (e: null, a: string, f: number) => void)(null, list[0]!.address, list[0]!.family);
  });
};

function getOnce(u: URL): Promise<{ status: number; location?: string; type: string; body: string }> {
  return new Promise((resolve, reject) => {
    const mod = u.protocol === "https:" ? https : http;
    const req = mod.request(u, { method: "GET", lookup: safeLookup, timeout: TIMEOUT, headers: { "user-agent": "Mozilla/5.0 (compatible; MyCollections research)", accept: "text/html,text/plain;q=0.9" } }, (res) => {
      const status = res.statusCode ?? 0;
      const type = String(res.headers["content-type"] ?? "").toLowerCase();
      if (status >= 300 && status < 400) { res.resume(); resolve({ status, location: String(res.headers.location ?? ""), type, body: "" }); return; }
      if (status !== 200 || !/^text\/(html|plain)/.test(type)) { res.resume(); resolve({ status, type, body: "" }); return; }
      const chunks: Buffer[] = []; let size = 0;
      res.on("data", (c: Buffer) => { size += c.length; if (size > MAX_BYTES) { req.destroy(); resolve({ status, type, body: Buffer.concat(chunks).toString("utf8") }); return; } chunks.push(c); });
      res.on("end", () => resolve({ status, type, body: Buffer.concat(chunks).toString("utf8") }));
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end();
  });
}

/** Google's address for a page found with Google Search grounding (1.20.0): a redirect on this one host. */
const GROUNDING_HOST = "vertexaisearch.cloud.google.com";
/**
 * The page behind a grounding address: one request to Google's redirect host (never followed further here), its
 * Location checked like any page address [A01-4]. Any other address is returned as it is, when it may be fetched.
 */
export async function groundedTarget(raw: string): Promise<string | null> {
  const u = fetchableUrl(raw);
  if (!u) return null;
  if (u.hostname !== GROUNDING_HOST) return u.href;
  try {
    const r = await getOnce(u);
    return r.location ? fetchableUrl(new URL(r.location, u).href)?.href ?? null : null;
  } catch { return null; }
}

/** The page's readable text, or null when it can't or mustn't be read. Never throws. */
export const fetchPage: PageFetch = async (raw) => {
  let u = fetchableUrl(raw);
  const started = Date.now();
  for (let hop = 0; u && hop <= 3 && Date.now() - started < 2 * TIMEOUT; hop++) {
    try {
      const r = await getOnce(u);
      if (r.location !== undefined) { u = r.location ? fetchableUrl(new URL(r.location, u).href) : null; continue; }
      if (!r.body) return null;
      return r.type.startsWith("text/html") ? htmlToText(r.body) : r.body.slice(0, 60_000);
    } catch { return null; }
  }
  return null;
};

/** Readable text from HTML: scripts, styles and navigation out, block tags become line breaks, entities decoded. */
export function htmlToText(html: string): string {
  const stripped = html.slice(0, MAX_BYTES)
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|nav|header|footer|form|iframe|template)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<\/?(p|div|br|li|h[1-6]|tr|td|th|section|article|blockquote|dd|dt)\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, " ");
  // entities after the tags are gone (entities.ts), so an encoded "<" is text, never a tag
  return repairText(decodeEntities(stripped))
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
    .replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").replace(/\n{2,}/g, "\n").trim().slice(0, 60_000);
}
