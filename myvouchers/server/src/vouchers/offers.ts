/**
 * "Where could I use this voucher?" Each voucher can watch one page of its organisation: an RSS or Atom feed
 * (best), or an offers / deals web page. Once a day (and on "Check now") the page is read through fetch.ts and
 * its items (feed entries, or the page's links with their text) are compared with what was there before. The
 * first read only remembers what is there; later reads report what is new, optionally only items whose title
 * holds one of the voucher's keywords, with a price when one is written in the title ("€ 49,99"), and whether
 * it fits the voucher's balance. New finds go to the voucher's page and, if wanted, one ntfy notification.
 *
 * Privacy: nothing about the person or the voucher is sent anywhere; only the address they gave is fetched,
 * from the Umbrel, without cookies. No tracking or affiliate services, no third-party "deals" API.
 */
import { tx, type DB } from "../db.js";
import { sha256 } from "../security/crypto.js";
import { logError } from "../security/log.js";
import { readSettings } from "../settings.js";
import { fetchOffers, FetchProblem, type OfferFetch } from "./fetch.js";
import { sendNote, type NotifyFetch } from "./notify.js";
import { money, type VoucherRow } from "./store.js";

export interface OfferItem { title: string; url: string; price: number | null }
const MAX_ITEMS = 200;
const MAX_KEPT = 1000;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", euro: "€", eacute: "é", aacute: "á", oacute: "ó", iacute: "í", uacute: "ú", ccedil: "ç", atilde: "ã", otilde: "õ", ecirc: "ê", acirc: "â", ocirc: "ô", agrave: "à", euml: "ë", iuml: "ï" };
export function decode(s: string): string {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (m, e: string) => {
      if (e[0] === "#") { const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 31 && n < 0x110000 ? String.fromCodePoint(n) : " "; }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim();
}

/** A price written in the text, in cents: "€ 49,99", "€49.99", "49,99 €", "EUR 10", "€ 1.299,-". */
export function priceOf(text: string): number | null {
  const m = /(?:€|eur\b)\s*(\d{1,3}(?:[.\s]\d{3})*|\d+)(?:[.,](\d{2}|-{1,2}))?/i.exec(text) ?? /(\d{1,3}(?:[.\s]\d{3})*|\d+)(?:[.,](\d{2}|-{1,2}))?\s*(?:€|eur\b)/i.exec(text);
  if (!m) return null;
  const whole = Number(m[1]!.replace(/[.\s]/g, ""));
  const cents = m[2] && /^\d{2}$/.test(m[2]) ? Number(m[2]) : 0;
  const v = whole * 100 + cents;
  return Number.isFinite(v) && v > 0 && v < 100_000_000 ? v : null;
}

function absolute(href: string, base: string): string | null {
  try {
    const u = new URL(decode(href), base);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    u.hash = "";
    return u.href.length <= 500 ? u.href : null;
  } catch { return null; }
}
const tag = (block: string, name: string) => new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, "i").exec(block)?.[1] ?? "";
const attr = (t: string, name: string) => new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(t);

/** Items of an RSS/Atom feed, or the links of a web page (same site only, with real text). */
export function parseOffers(body: string, baseUrl: string): OfferItem[] {
  const text = body.slice(0, 2_000_000);
  const out = new Map<string, OfferItem>();
  const add = (title: string, href: string | null, extra = "") => {
    if (!href || out.size >= MAX_ITEMS) return;
    const t = decode(title).slice(0, 200);
    if (t.length < 4 || out.has(href)) return;
    out.set(href, { title: t, url: href, price: priceOf(t) ?? priceOf(decode(extra).slice(0, 500)) });
  };
  if (/<(rss|feed|rdf:RDF)\b/i.test(text.slice(0, 5000))) {
    for (const m of text.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/gi)) {
      const block = m[0];
      const atom = /<link\b[^>]*>/gi;
      let link = decode(tag(block, "link"));
      if (!link) for (const l of block.matchAll(atom)) { const rel = attr(l[0], "rel"); if (!rel || (rel[1] ?? rel[2]) === "alternate") { const h = attr(l[0], "href"); link = (h?.[1] ?? h?.[2]) ?? ""; break; } }
      add(tag(block, "title"), absolute(link, baseUrl), tag(block, "description") || tag(block, "summary"));
    }
    return [...out.values()];
  }
  const host = new URL(baseUrl).hostname.replace(/^www\./, "");
  const clean = text.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|noscript|svg|nav|header|footer|form|template)\b[\s\S]*?<\/\1\s*>/gi, " ");
  for (const m of clean.matchAll(/<a\b([^>]*)>([\s\S]{1,2000}?)<\/a>/gi)) {
    const h = attr(m[1]!, "href");
    const href = absolute((h?.[1] ?? h?.[2]) ?? "", baseUrl);
    if (!href) continue;
    const linkHost = new URL(href).hostname.replace(/^www\./, "");
    if (linkHost !== host && !linkHost.endsWith(`.${host}`) && !host.endsWith(`.${linkHost}`)) continue;
    const label = decode(m[2]!) || decode((attr(m[1]!, "title")?.[1]) ?? "");
    if (label.split(" ").length < 2) continue; // "Home", "Login", icons: not an offer
    add(label, href);
  }
  return [...out.values()];
}

/** Comma-separated keywords; an item matches when its title holds any of them (no keywords: everything). */
export function matches(title: string, keywords: string): boolean {
  const words = keywords.split(",").map((w) => w.trim().toLowerCase()).filter(Boolean);
  if (!words.length) return true;
  const t = title.toLowerCase();
  return words.some((w) => t.includes(w));
}

export interface OfferDeps { settingsKey: Buffer; offerFetch?: OfferFetch; notifyFetch?: NotifyFetch }

/** Reads one voucher's offers page and stores what is new. Returns the new items that match its keywords. */
export async function checkOffers(db: DB, deps: OfferDeps, v: VoucherRow, now = Date.now()): Promise<{ found: OfferItem[]; error: string }> {
  if (!v.offers_url) return { found: [], error: "" };
  let items: OfferItem[];
  try {
    const page = await (deps.offerFetch ?? fetchOffers)(v.offers_url);
    if (!page) throw new FetchProblem("The page couldn't be read.");
    items = parseOffers(page.body, page.url);
    if (!items.length) throw new FetchProblem("No offers or links were found on this page. A feed (RSS) works best.");
  } catch (e) {
    const error = e instanceof FetchProblem ? e.message : "The page couldn't be read.";
    if (!(e instanceof FetchProblem)) logError("offers_fetch_failed", e);
    db.prepare("UPDATE vouchers SET offers_checked_at = ?, offers_error = ? WHERE id = ?").run(now, error, v.id);
    return { found: [], error };
  }
  const first = !(db.prepare("SELECT 1 FROM voucher_offers WHERE voucher_id = ? LIMIT 1").get(v.id));
  const fresh: OfferItem[] = [];
  tx(db, () => {
    const has = db.prepare("SELECT 1 FROM voucher_offers WHERE voucher_id = ? AND key = ?");
    const ins = db.prepare("INSERT INTO voucher_offers (voucher_id, key, title, url, price, first_seen, baseline) VALUES (?, ?, ?, ?, ?, ?, ?)");
    for (const it of items) {
      const key = sha256(it.url);
      if (has.get(v.id, key)) continue;
      ins.run(v.id, key, it.title, it.url, it.price, now, first ? 1 : 0);
      if (!first && matches(it.title, v.offers_keywords)) fresh.push(it);
    }
    // keep the table small: the oldest rows go first
    db.prepare("DELETE FROM voucher_offers WHERE voucher_id = ? AND key IN (SELECT key FROM voucher_offers WHERE voucher_id = ? ORDER BY first_seen DESC LIMIT -1 OFFSET ?)").run(v.id, v.id, MAX_KEPT);
    db.prepare("UPDATE vouchers SET offers_checked_at = ?, offers_error = '' WHERE id = ?").run(now, v.id);
  });
  if (fresh.length) await notifyOffers(db, deps, v, fresh);
  return { found: fresh, error: "" };
}

const fits = (v: VoucherRow, it: OfferItem) => it.price !== null && (v.balance ?? v.amount) !== null && it.price <= (v.balance ?? v.amount)!;

async function notifyOffers(db: DB, deps: OfferDeps, v: VoucherRow, found: OfferItem[]) {
  const s = readSettings(db, v.owner_id);
  if (!s.notifyOffers || !s.ntfyTopic || v.status !== "active") return;
  const pt = s.lang === "pt";
  const sorted = [...found].sort((a, b) => Number(fits(v, b)) - Number(fits(v, a)));
  const lines = sorted.slice(0, 5).map((it) => `• ${it.title}${it.price !== null ? ` (${money(it.price, v.currency, s.lang)}${fits(v, it) ? (pt ? ", cabe no vale" : ", fits your voucher") : ""})` : ""}`);
  if (found.length > 5) lines.push(pt ? `… e mais ${found.length - 5}` : `… and ${found.length - 5} more`);
  const value = money(v.balance ?? v.amount, v.currency, s.lang);
  await sendNote(db, deps.settingsKey, v.owner_id, {
    title: pt ? `${v.organisation}: novidades para o seu vale` : `${v.organisation}: new things for your voucher`,
    message: `${value ? (pt ? `Vale de ${value}. ` : `Voucher of ${value}. `) : ""}${lines.join("\n")}`,
    tags: ["gift"], priority: 3, click: sorted.length === 1 ? sorted[0]!.url : v.offers_url,
  }, deps.notifyFetch);
}

/** New finds (not what was on the page at the first read), newest first. */
export function recentOffers(db: DB, voucherId: string, limit = 20) {
  const rows = db.prepare("SELECT title, url, price, first_seen FROM voucher_offers WHERE voucher_id = ? AND baseline = 0 ORDER BY first_seen DESC, rowid DESC LIMIT ?").all(voucherId, limit) as { title: string; url: string; price: number | null; first_seen: number }[];
  const watching = (db.prepare("SELECT COUNT(*) AS n FROM voucher_offers WHERE voucher_id = ?").get(voucherId) as { n: number }).n;
  return { items: rows.map((r) => ({ title: r.title, url: r.url, price: r.price, foundAt: r.first_seen })), watching };
}
