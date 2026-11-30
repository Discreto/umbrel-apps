/**
 * Carrier logos. The Umbrel downloads each carrier's own website icon once (straight from the carrier's
 * site, no third-party logo service) and keeps it in DATA_DIR/logos. Copied from MyFinances' merchant logos.
 *
 * The domain never comes from a request: a carrier name maps to a key in a fixed list (CARRIERS), and the
 * route only takes that key. The fetcher still applies every SSRF check (CLAUDE.md A01-4):
 * - only public host names (no IP literals, no localhost, no single-label names), ports 80/443, http(s) only
 * - every DNS answer is checked against loopback, private, link-local, CGNAT, multicast, reserved,
 *   documentation, IPv6 ULA/link-local and cloud-metadata ranges, and the connection is pinned to
 *   the checked address (no DNS-rebinding gap)
 * - redirects are followed by hand (at most 3) and each hop is checked again
 * - 6 s timeout, size caps, and only PNG / JPEG / ICO accepted, checked by magic bytes (no SVG)
 */
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import { resolve, sep } from "node:path";

const blocked = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24],
  ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]] as const)
  blocked.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::", 128], ["::1", 128], ["64:ff9b::", 96], ["100::", 64], ["2001::", 32], ["2001:db8::", 32], ["fc00::", 7], ["fe80::", 10], ["fec0::", 10], ["ff00::", 8]] as const)
  blocked.addSubnet(net, bits, "ipv6");
// Umbrel's Docker network, when known (it's a private range anyway)
if (process.env.NETWORK_IP && isIP(process.env.NETWORK_IP) === 4) blocked.addSubnet(process.env.NETWORK_IP, 16, "ipv4");

/** True only for addresses on the public internet. */
export function isPublicAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return !blocked.check(ip, "ipv4");
  if (v === 6) {
    const mapped = ip.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPublicAddress(mapped[1]!);
    return !blocked.check(ip, "ipv6");
  }
  return false;
}

/** A host name we're willing to contact: letters/digits/hyphens, at least one dot, no IP literal, not local. */
export function isPublicHostname(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  if (!h || h.length > 253 || isIP(h) || isIP(h.replace(/^\[|\]$/g, ""))) return false;
  if (!/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(h)) return false;
  return !/(^|\.)(localhost|local|internal|lan|home|arpa|test|invalid|example|onion)$/.test(h);
}

type LookupCb = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;
/** DNS lookup that refuses any non-public answer; used as the socket's lookup, so the checked address is the one connected to. */
function safeLookup(hostname: string, options: { all?: boolean }, cb: LookupCb) {
  dnsLookup(hostname, { all: true }, (err, addrs) => {
    if (err) return cb(err, "");
    if (!addrs.length || addrs.some((a) => !isPublicAddress(a.address))) return cb(Object.assign(new Error(`Blocked address for ${hostname}`), { code: "EBLOCKED" }), "");
    return options?.all ? cb(null, addrs) : cb(null, addrs[0]!.address, addrs[0]!.family);
  });
}

export type Fetched = { bytes: Uint8Array; type: string; url: string };
/** GET with all the checks above. Returns null on any failure. */
export async function safeGet(url: string, limit = 400_000, hops = 3, deadline = Date.now() + 6000): Promise<Fetched | null> {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (!["https:", "http:"].includes(u.protocol) || !isPublicHostname(u.hostname) || (u.port && !["80", "443"].includes(u.port)) || u.username || u.password) return null;
  const mod = u.protocol === "https:" ? https : http;
  const res = await new Promise<{ status: number; location?: string; type: string; bytes: Uint8Array } | null>((done) => {
    const req = mod.get(u, { lookup: safeLookup as never, timeout: Math.max(500, deadline - Date.now()), headers: { "User-Agent": "Mozilla/5.0 (MyParcels on Umbrel)", Accept: "text/html,image/*;q=0.9" } }, (r) => {
      const chunks: Buffer[] = []; let size = 0;
      r.on("data", (d: Buffer) => { size += d.length; if (size > limit) { r.destroy(); done(null); } else chunks.push(d); });
      r.on("end", () => done({ status: r.statusCode || 0, location: r.headers.location, type: String(r.headers["content-type"] || "").split(";")[0]!.trim().toLowerCase(), bytes: new Uint8Array(Buffer.concat(chunks)) }));
      r.on("error", () => done(null));
    });
    req.on("timeout", () => { req.destroy(); done(null); });
    req.on("error", () => done(null));
  });
  if (!res) return null;
  if (res.status >= 300 && res.status < 400 && res.location) {
    if (hops <= 0 || Date.now() > deadline) return null;
    try { return await safeGet(new URL(res.location, u).toString(), limit, hops - 1, deadline); } catch { return null; }
  }
  return res.status >= 200 && res.status < 300 ? { bytes: res.bytes, type: res.type, url: u.toString() } : null;
}

/** Image type from the first bytes; SVG and everything else is refused. */
export function imageType(b: Uint8Array): string | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x00 && b[1] === 0x00 && b[2] === 0x01 && b[3] === 0x00) return "image/x-icon";
  return null;
}
const EXT: Record<string, string> = { "image/png": ".png", "image/jpeg": ".jpg", "image/x-icon": ".ico" };

function iconLinks(html: string, base: string): string[] {
  const found: [number, string][] = [];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    const rel = (tag.match(/\brel=["']?([^"'>]+)/i)?.[1] || "").toLowerCase();
    const href = tag.match(/\bhref=["']?([^"' >]+)/i)?.[1];
    if (!href || !rel.includes("icon") || /\.svg(\?|$)/i.test(href)) continue;
    let size = Number(tag.match(/\bsizes=["']?(\d+)/i)?.[1] || 0);
    if (rel.includes("apple-touch")) size = Math.max(size, 180);
    try { found.push([size, new URL(href, base).toString()]); } catch { /* bad href */ }
  }
  return found.sort((a, b) => b[0] - a[0]).map(([, u]) => u).slice(0, 4);
}

export function makeLogoFetcher(dataDir: string, get: typeof safeGet = safeGet) {
  const dir = resolve(dataDir, "logos");
  return async (domain: string) => {
    if (!isPublicHostname(domain)) return null;
    mkdirSync(dir, { recursive: true });
    const base = resolve(dir, domain);
    if (!base.startsWith(dir + sep)) return null; // path traversal guard (A01-6)
    if (existsSync(base + ".none")) return null;
    for (const [type, ext] of Object.entries(EXT)) if (existsSync(base + ext)) return { bytes: new Uint8Array(readFileSync(base + ext)), type };
    const page = await get(`https://${domain}/`, 300_000);
    const candidates = [...(page && page.type === "text/html" ? iconLinks(new TextDecoder().decode(page.bytes), page.url) : []), `https://${domain}/apple-touch-icon.png`, `https://${domain}/favicon.ico`];
    for (const url of candidates) {
      const r = await get(url);
      if (!r || r.bytes.length < 100) continue;
      const type = imageType(r.bytes);
      if (!type) continue;
      writeFileSync(base + EXT[type], r.bytes, { mode: 0o600 });
      return { bytes: r.bytes, type };
    }
    writeFileSync(base + ".none", "", { mode: 0o600 });
    return null;
  };
}

/** Carrier key → its website. Matched against the carrier name in order (most specific first). */
export const CARRIERS: { key: string; domain: string; match: RegExp }[] = [
  { key: "postnl", domain: "postnl.nl", match: /post\s*nl/ },
  { key: "dhl", domain: "dhl.com", match: /\bdhl\b/ },
  { key: "dpd", domain: "dpd.com", match: /\bdpd\b/ },
  { key: "ups", domain: "ups.com", match: /\bups\b/ },
  { key: "gls", domain: "gls-group.com", match: /\bgls\b/ },
  { key: "fedex", domain: "fedex.com", match: /fed\s*ex/ },
  { key: "tnt", domain: "tnt.com", match: /\btnt\b/ },
  { key: "amazon", domain: "amazon.com", match: /amazon/ },
  { key: "budbee", domain: "budbee.com", match: /budbee/ },
  { key: "homerr", domain: "homerr.com", match: /homerr/ },
  { key: "trunkrs", domain: "trunkrs.nl", match: /trunkrs/ },
  { key: "bpost", domain: "bpost.be", match: /\bbpost\b/ },
  { key: "deutschepost", domain: "deutschepost.de", match: /deutsche\s*post/ },
  { key: "hermes", domain: "myhermes.de", match: /hermes/ },
  { key: "evri", domain: "evri.com", match: /\bevri\b/ },
  { key: "royalmail", domain: "royalmail.com", match: /royal\s*mail/ },
  { key: "postnord", domain: "postnord.com", match: /post\s*nord/ },
  { key: "inpost", domain: "inpost.eu", match: /\binpost\b/ },
  { key: "colissimo", domain: "colissimo.fr", match: /colissimo/ },
  { key: "laposte", domain: "laposte.fr", match: /la\s*poste/ },
  { key: "correos", domain: "correos.es", match: /correos/ },
  { key: "ctt", domain: "ctt.pt", match: /\bctt\b/ },
  { key: "poste", domain: "poste.it", match: /poste\s*italiane/ },
  { key: "swisspost", domain: "post.ch", match: /swiss\s*post|post\s*ch\b/ },
  { key: "austrianpost", domain: "post.at", match: /austrian\s*post|österreichische\s*post/ },
  { key: "usps", domain: "usps.com", match: /\busps\b/ },
  { key: "cainiao", domain: "cainiao.com", match: /cainiao/ },
  { key: "yunexpress", domain: "yunexpress.com", match: /yun\s*express/ },
  { key: "4px", domain: "4px.com", match: /\b4px\b/ },
  { key: "sfexpress", domain: "sf-express.com", match: /\bsf\s*express\b/ },
  { key: "aliexpress", domain: "aliexpress.com", match: /aliexpress/ },
];
/** The logo key for a carrier name, or "" when we don't know its website. */
export function carrierLogoKey(name: string): string {
  const n = name.toLowerCase().slice(0, 80);
  return n ? CARRIERS.find((c) => c.match.test(n))?.key ?? "" : "";
}
export const carrierDomain = (key: string) => CARRIERS.find((c) => c.key === key)?.domain ?? null;
