/**
 * Organisations: the ones MyVouchers knows (with the page where a voucher is used and, where there is one, the
 * page of their offers), the person's own (every organisation they've added a voucher for), their logos and
 * finding an offers feed or page on a website.
 *
 * Logos come straight from the organisation's own website (its icon), fetched once by the Umbrel through the same
 * SSRF-safe fetcher as offers (fetch.ts) and kept in DATA_DIR/logos; no third-party logo service sees what you
 * have. Only PNG, JPEG, ICO, GIF and WebP are kept, checked by their first bytes (no SVG: it can hold scripts),
 * at most 300 KB, and they are served with a sandbox CSP [A05-6].
 */
import fs from "node:fs";
import path from "node:path";
import type { DB } from "../db.js";
import { decode } from "./offers.js";
import { fetchableUrl, fetchImage, fetchOffers, type ImageFetch, type OfferFetch } from "./fetch.js";

export interface KnownOrganisation { name: string; website: string; offersUrl: string }
/** Picking one of these fills in the website and, when known, the offers page; everything stays editable. */
export const KNOWN: KnownOrganisation[] = [
  { name: "Bongo", website: "https://www.bongo.nl", offersUrl: "" },
  { name: "Podium Cadeaukaart", website: "https://www.podiumcadeaukaart.nl", offersUrl: "https://podiumcadeaukaart.nl/uitgaanstips" },
  { name: "IKEA", website: "https://www.ikea.com/nl/en/customer-service/payment-options/gift-cards", offersUrl: "" },
  { name: "Ticketmaster", website: "https://www.ticketmaster.nl", offersUrl: "" },
  { name: "KLM", website: "https://www.klm.nl", offersUrl: "https://www.klm.nl/information/deals" },
  { name: "bol", website: "https://www.bol.com", offersUrl: "" },
  { name: "Fnac", website: "https://www.fnac.pt", offersUrl: "" },
  { name: "Continente", website: "https://www.continente.pt", offersUrl: "https://www.continente.pt/campanhas/" },
];

/** "www.ikea.com" for "https://www.ikea.com/nl/…"; null for anything that isn't a public web address. */
export function logoHost(website: string): string | null {
  const u = website ? fetchableUrl(website) : null;
  return u && HOST.test(u.hostname) ? u.hostname.toLowerCase() : null;
}
const HOST = /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

export interface Organisation { name: string; website: string; offersUrl: string; logo: string | null; mine: boolean }
/** The person's organisations (newest website and offers page they used for each) first, then the known ones. */
export function organisations(db: DB, ownerId: string): Organisation[] {
  const rows = db.prepare(`SELECT organisation, website, offers_url FROM vouchers WHERE owner_id = ? ORDER BY updated_at DESC LIMIT 1000`).all(ownerId) as { organisation: string; website: string; offers_url: string }[];
  const out = new Map<string, Organisation>();
  for (const r of rows) {
    const key = r.organisation.trim().toLowerCase();
    const o = out.get(key);
    if (!o) out.set(key, { name: r.organisation, website: r.website, offersUrl: r.offers_url, logo: logoHost(r.website), mine: true });
    else { o.website ||= r.website; o.offersUrl ||= r.offers_url; o.logo ??= logoHost(r.website); }
  }
  for (const k of KNOWN) {
    const o = out.get(k.name.toLowerCase());
    if (o) { o.website ||= k.website; o.offersUrl ||= k.offersUrl; o.logo ??= logoHost(k.website); }
    else out.set(k.name.toLowerCase(), { ...k, logo: logoHost(k.website), mine: false });
  }
  return [...out.values()].slice(0, 300);
}

/** Hosts whose logo this person may ask for: their vouchers' websites and the known organisations (the Umbrel
 *  won't fetch icons from arbitrary hosts on request). */
export function allowedLogoHost(db: DB, ownerId: string, host: string): boolean {
  if (KNOWN.some((k) => logoHost(k.website) === host)) return true;
  const rows = db.prepare("SELECT DISTINCT website FROM vouchers WHERE owner_id = ? AND website != ''").all(ownerId) as { website: string }[];
  return rows.some((r) => logoHost(r.website) === host);
}

/** Image type from its first bytes; everything else (SVG, HTML, …) is refused. */
export function imageType(b: Uint8Array): string | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x00 && b[1] === 0x00 && b[2] === 0x01 && b[3] === 0x00) return "image/x-icon";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return "image/gif";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
}
const EXT: Record<string, string> = { "image/png": ".png", "image/jpeg": ".jpg", "image/x-icon": ".ico", "image/gif": ".gif", "image/webp": ".webp" };
const TYPE_OF_EXT = Object.fromEntries(Object.entries(EXT).map(([t, e]) => [e, t]));
const MAX_LOGO = 300_000;
const RETRY_MISSING = 7 * 24 * 3600_000;

/** The icons a page names, biggest first (apple-touch icons count as 180 px); no SVG. */
export function iconLinks(html: string, base: string): string[] {
  const found: [number, string][] = [];
  for (const m of html.slice(0, 500_000).matchAll(/<link\b[^>]*>/gi)) {
    const t = m[0];
    const rel = (/\brel\s*=\s*["']?([^"'>]+)/i.exec(t)?.[1] ?? "").toLowerCase();
    const href = /\bhref\s*=\s*["']?([^"' >]+)/i.exec(t)?.[1];
    if (!href || !rel.includes("icon") || rel.includes("mask") || /\.svg(\?|$)/i.test(href)) continue;
    let size = Number(/\bsizes\s*=\s*["']?(\d+)/i.exec(t)?.[1] ?? 0);
    if (rel.includes("apple-touch")) size = Math.max(size, 180);
    try { const u = new URL(decode(href), base); if (u.protocol === "https:" || u.protocol === "http:") found.push([size, u.href]); } catch { /* bad href */ }
  }
  return found.sort((a, b) => b[0] - a[0]).map(([, u]) => u).slice(0, 4);
}

export interface Logo { bytes: Buffer; type: string }
export type LogoSource = (host: string) => Promise<Logo | null>;

/** Logos kept in <dataDir>/logos/<host>.<ext>; a host without a usable icon is tried again after a week. */
export function makeLogos(dataDir: string, page: OfferFetch = fetchOffers, image: ImageFetch = fetchImage): LogoSource {
  const dir = path.resolve(dataDir, "logos");
  const busy = new Map<string, Promise<Logo | null>>();
  const fromDisk = (base: string): Logo | null => {
    for (const [ext, type] of Object.entries(TYPE_OF_EXT)) if (fs.existsSync(base + ext)) return { bytes: fs.readFileSync(base + ext), type: type! };
    return null;
  };
  const download = async (host: string, base: string): Promise<Logo | null> => {
    let links: string[] = [];
    try { const p = await page(`https://${host}/`); if (p && /html/.test(p.type)) links = iconLinks(p.body, p.url); } catch { /* no page: try the usual places */ }
    for (const url of [...links, `https://${host}/apple-touch-icon.png`, `https://${host}/favicon.ico`]) {
      const r = await image(url);
      if (!r || r.bytes.length < 64 || r.bytes.length >= MAX_LOGO) continue;
      const type = imageType(r.bytes);
      if (!type) continue;
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const tmp = `${base}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, r.bytes, { mode: 0o600 });
      fs.renameSync(tmp, base + EXT[type]!); // whole file or nothing [A10-4]
      return { bytes: r.bytes, type };
    }
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(base + ".none", "", { mode: 0o600 });
    return null;
  };
  return async (raw) => {
    const host = raw.toLowerCase();
    if (!HOST.test(host)) return null;
    const base = path.resolve(dir, host);
    if (!base.startsWith(dir + path.sep)) return null; // path traversal guard [A01-6]
    const cached = fromDisk(base);
    if (cached) return cached;
    try { if (Date.now() - fs.statSync(base + ".none").mtimeMs < RETRY_MISSING) return null; } catch { /* not tried yet */ }
    let p = busy.get(host);
    if (!p) { p = download(host, base).finally(() => busy.delete(host)); busy.set(host, p); }
    return p;
  };
}

const OFFER_WORDS = /\b(aanbieding(en)?|acties|actie|deals?|offers?|promo(s|ties|tions|ções|coes)?|promoções|campanhas?|sale|korting(en)?|uitgaanstips|agenda|oportunidades|novidades|nieuw)\b/i;

/** On an organisation's website: its RSS/Atom feed (best) or, failing that, a link to its offers page. */
export async function discoverOffers(website: string, page: OfferFetch = fetchOffers): Promise<{ offersUrl: string; kind: "feed" | "page" } | null> {
  const start = fetchableUrl(website);
  if (!start) return null;
  const p = await page(start.origin + "/").catch(() => null) ?? await page(start.href).catch(() => null);
  if (!p || !/html/.test(p.type)) return null;
  const html = p.body.slice(0, 1_000_000);
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const t = m[0];
    if (!/\brel\s*=\s*["']?alternate/i.test(t) || !/\btype\s*=\s*["']?application\/(rss|atom)\+xml/i.test(t)) continue;
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(t)?.[1];
    if (!href) continue;
    try { const u = new URL(decode(href), p.url); if (fetchableUrl(u.href) && u.href.length <= 500) return { offersUrl: u.href, kind: "feed" }; } catch { /* bad href */ }
  }
  const site = new URL(p.url).hostname.replace(/^www\./, "");
  for (const m of html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]{0,300}?)<\/a>/gi)) {
    let u: URL;
    try { u = new URL(decode(m[1]!), p.url); } catch { continue; }
    if (!fetchableUrl(u.href) || u.href.length > 500 || u.hostname.replace(/^www\./, "") !== site) continue;
    u.hash = "";
    if (u.pathname === "/" && !u.search) continue; // "#", or back to the home page
    if (OFFER_WORDS.test(decode(m[2]!)) || OFFER_WORDS.test(u.pathname.replace(/[-_/]/g, " "))) return { offersUrl: u.href, kind: "page" };
  }
  return null;
}
