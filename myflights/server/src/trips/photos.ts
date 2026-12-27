/**
 * Photos of places for trip covers, from Wikipedia and Wikimedia Commons (free licences, no key).
 *
 * Threat note (2.3.0, December 2026):
 * - Entry points: a trip without a cover looks for a photo when its owner opens the app (unless they turned that off
 *   in Settings); GET /api/trips/:id/cover/photos[?q=] and /photos/:photo, and POST /api/trips/:id/cover. All behind
 *   the session and CSRF middleware, and only for one's own trips [A01-2].
 * - Trust boundary: Wikimedia's answers. Only the hosts below are ever asked; a picture's address comes from the
 *   answer and must be on one of Wikimedia's two picture hosts; redirects are refused, 10 s, size caps [A01-4, A06-3]. A picture
 *   is what its first bytes say, and is kept like an uploaded one (covers.ts) [A05-6]. Author and licence become plain
 *   text with a length limit; links must be to Commons and Creative Commons.
 * - Data that leaves: a city and country name, or what the person types in the search box. Never dates, flights,
 *   names or the browser's address (the Umbrel asks, not the browser).
 * - Abuse cases: using the app to fetch other addresses (fixed hosts), search operators in the typed text (removed),
 *   flooding Wikimedia (one at a time, rate limits, answers kept for a day, a limit it answers with is
 *   respected, a failed search waits), another
 *   person's trip (404), filling the disk (one photo per trip).
 */
import type { DB } from "../db.js";
import { fetchBytes, USER_AGENT, type FetchBytes } from "../outbound.js";
import { logError } from "../security/log.js";
import { pictureType, removeCover, saveCover } from "./covers.js";

const WIKIPEDIA = "https://en.wikipedia.org/w/api.php", COMMONS = "https://commons.wikimedia.org/w/api.php", PICTURES = ["thumb.wikimedia.org", "upload.wikimedia.org"];
const WIDTH = 1280, SMALL = 500; // two of the widths Wikimedia serves
const HOUR = 3600e3, DAY = 24 * HOUR, MAX_JSON = 2 * 1024 * 1024, MAX_PICTURE = 3 * 1024 * 1024, NEAR_KM = 250;

export interface Credit { author: string; license: string; licenseUrl: string | null; page: string }
export interface Photo extends Credit { id: number; title: string; image: string; small: string }
export interface Place { city: string; country: string; near?: { lat: number; lon: number } }

/** Letters, digits and simple punctuation only: the search box can't carry search operators. */
const words = (s: string) => s.normalize("NFC").replace(/[^\p{L}\p{M}\p{N}'’., -]/gu, " ").replace(/(^|\s)-+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
const ENTITIES: Record<string, string> = { amp: "&", quot: '"', "#39": "'", "#039": "'", nbsp: " " };
const text = (html: unknown, max: number) => String(html ?? "").replace(/<[^>]*>/g, " ").replace(/&([a-z]+|#\d+);/g, (m, e: string) => ENTITIES[e] ?? " ").replace(/[<>\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const countryName = (code: string) => { try { return code ? new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? "" : ""; } catch { return ""; } };
const km = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => {
  const r = Math.PI / 180, h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
/** Pictures that say nothing about how a place looks. */
const DULL = /\b(maps?|flag|coat of arms|logo|locator|seal|emblem|montage|collage|diagram|plan|chart|poster|stamp|coin|banknote|portrait|satellite|airport|airlines?|aircraft|boeing|airbus|nissan|cars?|painting|drawing|18\d\d|19\d\d)\b/i;

interface Info { url?: string; thumburl?: string; width?: number; height?: number; mime?: string; descriptionurl?: string; extmetadata?: Record<string, { value?: unknown }> }
interface Page { pageid?: number; title: string; index?: number; missing?: boolean; pageimage?: string; pageprops?: Record<string, unknown>; coordinates?: { lat: number; lon: number }[]; imageinfo?: Info[] }
interface Answer { error?: unknown; query?: { pages?: Page[]; redirects?: { from: string; to: string }[]; normalized?: { from: string; to: string }[] } }

/** A wide, large, freely licensed photo, or null. */
function photoOf(p: Page): Photo | null {
  const i = p.imageinfo?.[0], w = i?.width ?? 0, h = i?.height ?? 0;
  if (!i || !p.pageid || i.mime !== "image/jpeg" || w < WIDTH || w < h * 1.25 || w > h * 3 || DULL.test(p.title.replaceAll("_", " "))) return null;
  const image = (i.thumburl ?? "").split("?")[0]!, page = i.descriptionurl ?? "", meta = i.extmetadata ?? {};
  if (!onPictures(image) || !page.startsWith("https://commons.wikimedia.org/wiki/")) return null;
  const license = text(meta.LicenseShortName?.value, 40), licenseUrl = String(meta.LicenseUrl?.value ?? "").replace(/^http:/, "https:");
  if (!license) return null;
  return {
    id: p.pageid, title: text(p.title.replace(/^File:/, "").replace(/\.\w+$/, "").replaceAll("_", " "), 120), image, small: image.replace(`/${WIDTH}px-`, `/${SMALL}px-`),
    author: text(meta.Artist?.value, 80) || "Wikimedia Commons", license, licenseUrl: licenseUrl.startsWith("https://creativecommons.org/") ? licenseUrl.slice(0, 200) : null, page: page.slice(0, 500),
  };
}
function onPictures(address: string): boolean {
  try { const u = new URL(address); return u.protocol === "https:" && PICTURES.includes(u.host) && !u.username && !u.password; } catch { return false; }
}

/** Wikimedia asked to wait (429 with Retry-After): nothing more is asked until then. */
class Busy extends Error { constructor(readonly until: number) { super("photo service is busy"); } }

interface TripBits { id: string; cover: string; cover_kind: string; cover_place: string; cover_tried: number }

export class PhotoFinder {
  private readonly found = new Map<string, { at: number; photos: Photo[] }>();
  private readonly byId = new Map<number, Photo>();
  private readonly waiting = new Map<string, Place>();
  /** Wikimedia's last answers, so that a search cut short by a limit carries on where it stopped */
  private readonly answers = new Map<string, Answer>();
  /** until when each host asked to be left alone */
  private readonly quiet = new Map<string, number>();
  /** small pictures already fetched for the list, and the queue that fetches them one at a time */
  private readonly smalls = new Map<number, Buffer>();
  private queue: Promise<unknown> = Promise.resolve();
  private busy = false;

  constructor(private readonly getDb: () => DB, private readonly dataDir: string, private readonly get: FetchBytes = fetchBytes, private readonly sleep = (ms: number) => new Promise<void>((r) => { setTimeout(r, ms).unref(); })) {}

  private async bytes(url: string, accept: string, max: number): Promise<Buffer> {
    const host = new URL(url).host, until = this.quiet.get(host) ?? 0;
    if (Date.now() < until) throw new Busy(until);
    const out = await this.get(url, { headers: { "User-Agent": USER_AGENT, Accept: accept }, redirect: "error", signal: AbortSignal.timeout(10_000) }, max);
    if (out.status === 429) throw this.hush(host, Math.min(600, Math.max(5, out.retryAfter ?? (PICTURES.includes(host) ? 8 : 60))));
    if (out.status !== 200) throw new Error(`photo service answered ${out.status}`);
    return out.body;
  }
  private hush(host: string, seconds: number): Busy {
    const until = Date.now() + seconds * 1000;
    this.quiet.set(host, until);
    return new Busy(until);
  }
  private async ask(api: string, q: Record<string, string>): Promise<Answer> {
    const url = `${api}?${new URLSearchParams({ action: "query", format: "json", formatversion: "2", ...q })}`, have = this.answers.get(url);
    if (have) return have;
    const a = JSON.parse((await this.bytes(url, "application/json", MAX_JSON)).toString("utf8")) as Answer;
    // "search is too busy" comes as an ordinary answer
    if (a.error) throw this.hush(new URL(api).host, 30);
    this.answers.set(url, a);
    while (this.answers.size > 20) this.answers.delete(this.answers.keys().next().value!);
    return a;
  }
  private async pictures(q: Record<string, string>): Promise<Photo[]> {
    const a = await this.ask(COMMONS, { ...q, prop: "imageinfo", iiprop: "url|size|mime|extmetadata", iiurlwidth: String(WIDTH), iiextmetadatafilter: "Artist|LicenseShortName|LicenseUrl" });
    return (a.query?.pages ?? []).sort((x, y) => (x.index ?? 0) - (y.index ?? 0)).map(photoOf).filter((p) => p !== null);
  }
  private search(terms: string): Promise<Photo[]> {
    return this.pictures({ generator: "search", gsrnamespace: "6", gsrlimit: "30", gsrsearch: `${terms} filetype:bitmap` });
  }

  /** The first of these Wikipedia articles that is a place (near the airport, when that is known): its name and photo. */
  private async article(titles: string[], near: Place["near"]): Promise<{ name: string; file: string | null } | null> {
    const a = await this.ask(WIKIPEDIA, { redirects: "1", prop: "pageimages|pageprops|coordinates", piprop: "name", pilicense: "free", ppprop: "disambiguation", titles: titles.join("|") });
    const step = (list: { from: string; to: string }[] | undefined, t: string) => list?.find((r) => r.from === t)?.to ?? t;
    for (const t of titles) {
      const name = step(a.query?.redirects, step(a.query?.normalized, t)), p = a.query?.pages?.find((x) => x.title === name), at = p?.coordinates?.[0];
      if (!p || p.missing || p.pageprops?.disambiguation !== undefined || (near && at && km(near, at) > NEAR_KM)) continue;
      return { name: p.title, file: p.pageimage ?? null };
    }
    return null;
  }

  /** Photos of a place, best first: its Wikipedia photo, then what Commons finds for its views. */
  private async lookUp(titles: string[], near: Place["near"], views: string[]): Promise<Photo[]> {
    const page = titles.length ? await this.article(titles, near) : null;
    const name = words((page?.name ?? titles.at(-1) ?? "").split(",")[0]!);
    const out: Photo[] = page?.file ? await this.pictures({ titles: `File:${page.file}` }) : [];
    for (const v of name ? views : []) {
      if (out.length >= 8) break;
      // pictures named after the place show it most often
      const found = await this.search(`"${name}" ${v}`), named = (p: Photo) => p.title.toLowerCase().includes(name.toLowerCase());
      out.push(...found.filter(named), ...found.filter((p) => !named(p)));
    }
    return [...new Map(out.map((p) => [p.id, p])).values()].slice(0, 18);
  }

  private async kept(key: string, look: () => Promise<Photo[]>): Promise<Photo[]> {
    const have = this.found.get(key);
    if (have && Date.now() - have.at < DAY) return have.photos;
    const photos = await look();
    for (const p of photos) { this.byId.delete(p.id); this.byId.set(p.id, p); }
    while (this.byId.size > 1000) this.byId.delete(this.byId.keys().next().value!);
    this.found.delete(key); this.found.set(key, { at: Date.now(), photos });
    while (this.found.size > 100) this.found.delete(this.found.keys().next().value!);
    return photos;
  }

  /** Photos of where a trip goes: its city, else its country. */
  async ofPlace(place: Place): Promise<Photo[]> {
    // a destination known only by its airport code has no city to look for
    const city = /^[A-Z]{3}$/.test(place.city) ? "" : words(place.city), country = words(countryName(place.country));
    if (city) {
      const photos = await this.kept(`city ${city}|${country}`, () => this.lookUp(country ? [`${city}, ${country}`, city] : [city], place.near, ["skyline", "cityscape", "view"]));
      if (photos.length) return photos;
    }
    return country ? this.kept(`country ${country}`, () => this.lookUp([country], undefined, ["landscape", "panorama"])) : [];
  }
  /** Photos for what the person typed. */
  async ofText(typed: string): Promise<Photo[]> {
    const q = words(typed);
    return q ? this.kept(`text ${q}`, () => this.lookUp([q], undefined, ["skyline", "landscape", "view"])) : [];
  }

  /** A photo that was listed before; anything else is unknown. */
  known(id: number): Photo | undefined { return this.byId.get(id); }
  /** The small version for the list. One at a time. */
  small(p: Photo): Promise<Buffer> {
    const next = this.queue.then(async () => {
      const have = this.smalls.get(p.id);
      if (have) return have;
      const body = await this.picture(p.small);
      this.smalls.set(p.id, body);
      while (this.smalls.size > 60) this.smalls.delete(this.smalls.keys().next().value!);
      return body;
    });
    this.queue = next.catch(() => {});
    return next;
  }
  private async picture(url: string): Promise<Buffer> {
    if (!onPictures(url)) throw new Error("not a Wikimedia picture");
    // a short wait asked for is waited out, once
    const body = await this.bytes(url, "image/jpeg", MAX_PICTURE).catch(async (e: unknown) => {
      if (!(e instanceof Busy) || e.until - Date.now() > 15_000) throw e;
      await this.sleep(e.until - Date.now() + 200);
      return this.bytes(url, "image/jpeg", MAX_PICTURE);
    });
    if (!pictureType(body)) throw new Error("not a picture");
    return body;
  }

  /** Makes this photo the trip's cover. An automatic one never replaces what the person chose meanwhile. */
  async use(tripId: string, photo: Photo, kind: "auto" | "chosen", place = ""): Promise<boolean> {
    const cover = saveCover(this.dataDir, await this.picture(photo.image));
    const credit: Credit = { author: photo.author, license: photo.license, licenseUrl: photo.licenseUrl, page: photo.page };
    const db = this.getDb(), before = db.prepare("SELECT cover FROM trips WHERE id = ?").get(tripId) as { cover: string } | undefined;
    const done = db.prepare(`UPDATE trips SET cover = ?, cover_kind = ?, cover_credit = ?, cover_place = ?, cover_tried = ? WHERE id = ?${kind === "auto" ? " AND cover_kind = 'auto'" : ""}`)
      .run(cover, kind, JSON.stringify(credit), place, Date.now(), tripId).changes;
    removeCover(this.dataDir, done ? before?.cover ?? "" : cover);
    return done > 0;
  }

  /** Looks for this trip's photo in the background if it needs one. True while it is being looked for. */
  want(trip: TripBits, place: Place): boolean {
    if (this.waiting.has(trip.id)) return true;
    const key = `${place.city}|${place.country}`;
    if (trip.cover_kind !== "auto" || key === "|") return false;
    if (trip.cover_place === key && (trip.cover || Date.now() - trip.cover_tried < DAY)) return false;
    this.waiting.set(trip.id, place);
    void this.work();
    return true;
  }
  private async work() {
    if (this.busy) return;
    this.busy = true;
    for (let next = this.waiting.entries().next(); !next.done; next = this.waiting.entries().next()) {
      const [id, place] = next.value, key = `${place.city}|${place.country}`;
      for (let tries = 1; ; tries++) {
        try {
          let done = false;
          for (const p of (await this.ofPlace(place)).slice(0, 3)) {
            try { await this.use(id, p, "auto", key); done = true; break; } catch (e) { if (e instanceof Busy) throw e; logError("cover_photo_failed", e); }
          }
          if (!done) this.none(id, key, DAY);
        } catch (e) {
          if (e instanceof Busy && tries < 12) { await this.sleep(e.until - Date.now() + 500); continue; }
          logError("cover_search_failed", e); this.none(id, key, HOUR);
        }
        break;
      }
      this.waiting.delete(id);
    }
    this.busy = false;
  }
  /** Nothing found (or no answer): the map is the cover, and it is tried again after `wait`. */
  private none(id: string, key: string, wait: number) {
    try {
      const db = this.getDb(), t = db.prepare("SELECT cover FROM trips WHERE id = ? AND cover_kind = 'auto'").get(id) as { cover: string } | undefined;
      if (!t) return;
      db.prepare("UPDATE trips SET cover = '', cover_credit = '', cover_place = ?, cover_tried = ? WHERE id = ?").run(key, Date.now() - DAY + wait, id);
      removeCover(this.dataDir, t.cover);
    } catch (e) { logError("cover_save_failed", e); }
  }
}
