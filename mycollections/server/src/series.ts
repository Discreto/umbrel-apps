/**
 * What a collector's catalogue says about a series (1.28.0): its reference, how many items it has, their size, its date,
 * a few details and the maker's logo. One row per collection, maker and series, compared as the albums do
 * (web/src/lib/series.ts); the items themselves keep only their number in the series (items.series_no).
 *
 * The logo is untrusted input [A05-6]: at most 48 KB, JPEG, PNG or WebP by its first bytes, decoded with a pixel limit and
 * written again as a small JPEG, kept in the database (so it is in backups and goes with its collection) and shown as a
 * data: address.
 */
import sharp from "sharp";
import { z } from "zod";
import type { DB } from "./db.js";
import { newId } from "./security/crypto.js";
import { HttpError } from "./security/http.js";

/** The same key as the web app's seriesKey (tests/series-sheet.test.ts checks that they agree). */
export const seriesKeyOf = (s: string) => { const k = s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase(); return k === "unknown" || k === "desconhecido" || k === "—" ? "" : k; };

const LOGO_SIDE = 192, MAX_LOGO = 48 * 1024;
export const MAX_SERIES_NO = 9999, MAX_SERIES_TOTAL = 1000, MAX_SERIES = 2000;
export const SERIES_TEXTS = ["ref", "size", "date", "weight", "closure", "printer", "packer"] as const;
type Texts = Record<(typeof SERIES_TEXTS)[number], string>;
export type SeriesInfo = Texts & { maker: string; series: string; total: number | null; /** whether its items have an order; null = by the kind of collection */ numbered: boolean | null; logo: string; colour: string };
type Row = Texts & { maker_key: string; series_key: string; total: number | null; numbered: number | null; logo: string; colour: string };

export const seriesInput = (plain: (max: number) => z.ZodType<string>) => z.object({
  maker: plain(120), series: plain(120),
  total: z.number().int().min(1).max(MAX_SERIES_TOTAL).nullable(),
  /** whether its items have an order (1.30.0); null = by the kind of collection, left out to keep what it has */
  numbered: z.boolean().nullable().optional(),
  /** its new name and maker (1.30.0): every item of the series gets them */
  rename: z.object({ maker: plain(120), series: plain(120) }).strict().optional(),
  ref: plain(60), size: plain(40), date: plain(30), weight: plain(40), closure: plain(60), printer: plain(60), packer: plain(60),
  /** a new logo as base64, null to remove it, left out to keep it */
  logo: z.string().min(1).max(Math.ceil(MAX_LOGO / 3) * 4).regex(/^[A-Za-z0-9+/]+={0,2}$/, "Send the logo as an image.").nullable().optional(),
}).strict();

/** The logo's main colour, dark enough for white text on it (WCAG 4.5:1); "" for a white, grey or pale logo. */
export function stripColour(r: number, g: number, b: number): string {
  if (Math.max(r, g, b) - Math.min(r, g, b) < 30) return "";
  const lin = (v: number) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  let k = 1;
  while (1.05 / (0.2126 * lin(r * k) + 0.7152 * lin(g * k) + 0.0722 * lin(b * k) + 0.05) < 4.5) k -= 0.02;
  return `#${[r, g, b].map((v) => Math.round(v * k).toString(16).padStart(2, "0")).join("")}`;
}

/** A logo made small and safe, with its colour. */
export async function readLogo(b64: string, imageType: (b: Buffer) => string | null): Promise<{ logo: string; colour: string }> {
  const bytes = Buffer.from(b64, "base64");
  if (bytes.length > MAX_LOGO) throw new HttpError(413, "too_large", "The logo is too large.");
  if (!imageType(bytes)) throw new HttpError(415, "unsupported_type", "Only JPEG, PNG and WebP pictures can be used as a logo.");
  try {
    const small = await sharp(bytes, { limitInputPixels: 4_000_000 }).rotate().resize(LOGO_SIDE, LOGO_SIDE, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer();
    const { dominant } = await sharp(small).stats();
    return { logo: `data:image/jpeg;base64,${small.toString("base64")}`, colour: stripColour(dominant.r, dominant.g, dominant.b) };
  } catch { throw new HttpError(415, "unsupported_type", "This picture can't be read."); }
}

const view = (r: Row): SeriesInfo => ({ maker: r.maker_key, series: r.series_key, total: r.total, numbered: r.numbered === null ? null : r.numbered === 1, logo: r.logo, colour: r.colour, ...(Object.fromEntries(SERIES_TEXTS.map((k) => [k, r[k]])) as Texts) });
/** Every series with details in a collection (the caller has checked whose it is). */
export const seriesOf = (db: DB, collectionId: string): SeriesInfo[] =>
  (db.prepare("SELECT * FROM series_info WHERE collection_id = ? ORDER BY maker_key, series_key").all(collectionId) as unknown as Row[]).map(view);

/**
 * Gives a series another name or maker (1.30.0): on all its items, wishlist too, and its details move along. Refused when
 * that name is already another series', because the two couldn't be told apart again. Call it inside a transaction.
 */
export function renameSeries(db: DB, collectionId: string, from: { maker: string; series: string }, to: { maker: string; series: string }): void {
  const a = [seriesKeyOf(from.maker), seriesKeyOf(from.series)] as const, b = [seriesKeyOf(to.maker), seriesKeyOf(to.series)] as const;
  if (!a[1] || !b[1]) throw new HttpError(400, "invalid", "Give the series a name.");
  const tidy = (s: string) => s.trim().replace(/\s+/g, " "), moved = a[0] !== b[0] || a[1] !== b[1];
  const items = db.prepare("SELECT id, maker, series FROM items WHERE collection_id = ? AND series <> ''").all(collectionId) as { id: string; maker: string; series: string }[];
  const of = (k: readonly [string, string]) => items.filter((i) => seriesKeyOf(i.maker) === k[0] && seriesKeyOf(i.series) === k[1]);
  if (moved && of(b).length) throw new HttpError(409, "exists", "Another series already has this name.");
  const set = db.prepare("UPDATE items SET maker = ?, series = ?, updated_at = ? WHERE id = ?"), now = Date.now();
  for (const i of of(a)) set.run(tidy(to.maker), tidy(to.series), now, i.id);
  if (!moved) return;
  // details left behind by a series that has no items any more
  db.prepare("DELETE FROM series_info WHERE collection_id = ? AND maker_key = ? AND series_key = ?").run(collectionId, ...b);
  db.prepare("UPDATE series_info SET maker_key = ?, series_key = ? WHERE collection_id = ? AND maker_key = ? AND series_key = ?").run(...b, collectionId, ...a);
}

/** Saves a series' details, over what was there. `logo` undefined keeps the one it has. */
export function saveSeries(db: DB, collectionId: string, b: Omit<z.infer<ReturnType<typeof seriesInput>>, "logo" | "rename">, logo: { logo: string; colour: string } | undefined): SeriesInfo {
  const maker = seriesKeyOf(b.maker), series = seriesKeyOf(b.series);
  if (!series) throw new HttpError(400, "invalid", "Give the series a name.");
  const old = db.prepare("SELECT * FROM series_info WHERE collection_id = ? AND maker_key = ? AND series_key = ?").get(collectionId, maker, series) as Row | undefined;
  if (!old && (db.prepare("SELECT COUNT(*) AS n FROM series_info WHERE collection_id = ?").get(collectionId) as { n: number }).n >= MAX_SERIES) throw new HttpError(409, "too_many", "This collection has too many series.");
  const l = logo ?? { logo: old?.logo ?? "", colour: old?.colour ?? "" };
  db.prepare(`INSERT INTO series_info (id, collection_id, maker_key, series_key, total, ref, size, date, weight, closure, printer, packer, logo, colour, numbered, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (collection_id, maker_key, series_key) DO UPDATE SET total = excluded.total, ref = excluded.ref, size = excluded.size, date = excluded.date, weight = excluded.weight, closure = excluded.closure,
      printer = excluded.printer, packer = excluded.packer, logo = excluded.logo, colour = excluded.colour, numbered = excluded.numbered, updated_at = excluded.updated_at`)
    .run(newId(), collectionId, maker, series, b.total, b.ref, b.size, b.date, b.weight, b.closure, b.printer, b.packer, l.logo, l.colour, b.numbered === undefined ? old?.numbered ?? null : b.numbered === null ? null : Number(b.numbered), Date.now());
  return seriesOf(db, collectionId).find((x) => x.maker === maker && x.series === series)!;
}
