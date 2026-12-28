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

/**
 * The page's bytes as text in its own character set (1.20.6): the Content-Type's charset, else the page's <meta charset>,
 * else UTF-8, and when that isn't valid UTF-8, Windows-1252. A Latin-1 page read as UTF-8 lost its accents
 * ("Identificao e Solues", "Pvoa de Varzim"). Only a fixed list of character sets is accepted.
 */
const CHARSETS = new Set(["utf-8", "utf8", "iso-8859-1", "latin1", "windows-1252", "cp1252", "iso-8859-15", "us-ascii", "ascii"]);
export function decodeBody(buf: Buffer, type: string): string {
  const declared = (type.match(/charset=["']?([\w-]+)/i)?.[1] ?? buf.subarray(0, 4096).toString("latin1").match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ?? "").toLowerCase();
  const label = CHARSETS.has(declared) ? (declared === "utf8" ? "utf-8" : declared === "latin1" || declared === "cp1252" ? "windows-1252" : declared === "ascii" ? "us-ascii" : declared) : "";
  if (label && label !== "utf-8" && label !== "us-ascii") return new TextDecoder(label).decode(buf);
  // a page cut at the size limit may end inside a character: up to 3 bytes off the end are tried too
  for (let cut = 0; cut <= 3 && cut < buf.length; cut++) {
    try { return new TextDecoder("utf-8", { fatal: true }).decode(buf.subarray(0, buf.length - cut)); } catch { /* the next */ }
  }
  return new TextDecoder("windows-1252").decode(buf);
}

/** A picture on a page found on the web (1.27.0): the same checked connection, image types only, at most 4 MB. */
const MAX_IMAGE = 4_000_000;
function getImage(u: URL): Promise<{ location?: string; body: Buffer | null }> {
  return new Promise((resolve, reject) => {
    const req = (u.protocol === "https:" ? https : http).request(u, { method: "GET", lookup: safeLookup, timeout: TIMEOUT, headers: { "user-agent": "Mozilla/5.0 (compatible; MyCollections research)", accept: "image/jpeg,image/png,image/webp,image/gif" } }, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400) { res.resume(); resolve({ location: String(res.headers.location ?? ""), body: null }); return; }
      if (status !== 200 || !/^image\/(jpeg|jpg|png|webp|gif)/.test(String(res.headers["content-type"] ?? "").toLowerCase())) { res.resume(); resolve({ body: null }); return; }
      const chunks: Buffer[] = []; let size = 0;
      res.on("data", (c: Buffer) => { size += c.length; if (size > MAX_IMAGE) { req.destroy(); resolve({ body: null }); return; } chunks.push(c); });
      res.on("end", () => resolve({ body: Buffer.concat(chunks) }));
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end();
  });
}
/** The picture at this address, or null when it can't or mustn't be read. Every redirect is checked again [A01-4]. Never throws. */
export async function fetchImage(raw: string): Promise<Buffer | null> {
  let u = fetchableUrl(raw);
  for (let hop = 0; u && hop <= 3; hop++) {
    try {
      const r = await getImage(u);
      if (r.location === undefined) return r.body;
      u = r.location ? fetchableUrl(new URL(r.location, u).href) : null;
    } catch { return null; }
  }
  return null;
}
/** The page's own picture (og:image, twitter:image, image_src), as an address that may be fetched, or "". */
export function pictureOf(html: string, base: string): string {
  for (const [tag] of html.slice(0, 300_000).matchAll(/<(?:meta|link)\s[^>]{1,2000}>/gi)) {
    if (!/(?:property|name|itemprop|rel)=["']?(?:og:image(?::secure_url|:url)?|twitter:image(?::src)?|image|image_src)["'\s]/i.test(tag)) continue;
    const v = tag.match(/(?:content|href)=["']([^"']{4,1000})["']/i)?.[1];
    try { const u = v ? fetchableUrl(new URL(decodeEntities(v), base).href) : null; if (u) return u.href; } catch { /* the next tag */ }
  }
  return "";
}
const PICTURES = new Map<string, string>();
/** The picture of a page: from the last pages read, else the page is read for it. */
export async function pagePicture(url: string): Promise<string> {
  if (!PICTURES.has(url)) await fetchPage(url);
  return PICTURES.get(url) ?? "";
}

function getOnce(u: URL): Promise<{ status: number; location?: string; type: string; body: string }> {
  return new Promise((resolve, reject) => {
    const mod = u.protocol === "https:" ? https : http;
    const req = mod.request(u, { method: "GET", lookup: safeLookup, timeout: TIMEOUT, headers: { "user-agent": "Mozilla/5.0 (compatible; MyCollections research)", accept: "text/html,text/plain;q=0.9" } }, (res) => {
      const status = res.statusCode ?? 0;
      const type = String(res.headers["content-type"] ?? "").toLowerCase();
      if (status >= 300 && status < 400) { res.resume(); resolve({ status, location: String(res.headers.location ?? ""), type, body: "" }); return; }
      if (status !== 200 || !/^text\/(html|plain)/.test(type)) { res.resume(); resolve({ status, type, body: "" }); return; }
      const chunks: Buffer[] = []; let size = 0;
      res.on("data", (c: Buffer) => { size += c.length; if (size > MAX_BYTES) { req.destroy(); resolve({ status, type, body: decodeBody(Buffer.concat(chunks), type) }); return; } chunks.push(c); });
      res.on("end", () => resolve({ status, type, body: decodeBody(Buffer.concat(chunks), type) }));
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
      if (r.type.startsWith("text/html")) {
        PICTURES.delete(raw); PICTURES.set(raw, pictureOf(r.body, u.href)); while (PICTURES.size > 200) PICTURES.delete(PICTURES.keys().next().value!);
        const title = titleOf(r.body); if (title) rememberTitle(raw, title); return htmlToText(r.body); }
      return r.body.slice(0, 60_000);
    } catch { return null; }
  }
  return null;
};

/**
 * Page titles (1.20.6), so the report names a page by its title ("Havana Rum Lanyard Black"), not only its website:
 * Google's grounding gives the website as the title. The last 200 addresses read, in memory only.
 */
const TITLES = new Map<string, string>();
const rememberTitle = (url: string, title: string) => { TITLES.delete(url); TITLES.set(url, title); while (TITLES.size > 200) TITLES.delete(TITLES.keys().next().value!); };
export const pageTitle = (url: string) => TITLES.get(url) ?? "";
/** The page's own title: og:title, else <title>, tidied (entities, mojibake, " | Shop" tails kept as they are), at most 160 characters. */
export function titleOf(html: string): string {
  const head = html.slice(0, 200_000);
  const og = head.match(/<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']{2,300})["']/i) ?? head.match(/<meta[^>]+content=["']([^"']{2,300})["'][^>]*property=["']og:title["']/i);
  const tag = head.match(/<title[^>]*>([\s\S]{2,400}?)<\/title>/i);
  const raw = (og?.[1] ?? tag?.[1] ?? "").replace(/<[^>]*>/g, " ");
  return repairText(decodeEntities(raw)).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
}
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
