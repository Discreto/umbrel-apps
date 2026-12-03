/**
 * pkge.net tracking API (v1): add packages, refresh them, read their checkpoints, delete them.
 * Same safety rules as the 17TRACK client: a fixed host (no SSRF surface), TLS on, redirects refused,
 * a timeout and a response size cap per call, and every answer parsed field by field as untrusted data.
 * Docs: https://business.pkge.net (Developers → Documentation), as provided by the owner.
 */
import { HttpError } from "../security/http.js";
import { defaultTrackFetch, type Rejected, type Status, type TrackEvent, type TrackFetch, type TrackInfo, type Tracker } from "./seventeen.js";
import { postcodeParts } from "./carriers.js";

const str = (v: unknown, max = 500) => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const time = (v: unknown) => { const s = str(v, 40); if (!s) return null; const t = Date.parse(s); return Number.isFinite(t) ? t : null; };

/** pkge.net package status → MyParcels status (see "Package statuses" in their docs). */
export function pkgeStatus(code: number | null): Status {
  switch (code) {
    case 2: return "NotFound";             // updated, but nothing from the carrier yet
    case 3: return "InTransit";
    case 4: return "AvailableForPickup";   // arrived at the delivery point
    case 5: return "Delivered";
    case 6: return "DeliveryFailure";      // e.g. nobody home
    case 7: return "Exception";            // e.g. destroyed
    case 8: return "InfoReceived";         // being prepared, not departed yet
    case 9: return "InTransit";            // end of the tracked route (e.g. abroad, not tracked further)
    default: return "pending";             // -1, 0, 1: added or first update still running
  }
}

/** "Delivered" in the carrier's own words (when the service's status lags behind its latest checkpoint). */
const DELIVERED_TEXT = /\b(delivered|bezorgd|afgeleverd|zugestellt|entregue|livr[ée]|consegnato|entregado)\b/i;
const NOT_DELIVERED_TEXT = /\b(not|niet|nicht|não|nao|pas|non|no)\b.{0,20}\b(delivered|bezorgd|afgeleverd|zugestellt|entregue|livr[ée]|consegnato|entregado)|attempt|poging|versuch|tentativa/i;
export const saysDelivered = (text: string) => DELIVERED_TEXT.test(text) && !NOT_DELIVERED_TEXT.test(text);

/** A pkge.net Package object into our shape. */
export function parsePkgePackage(p: unknown): TrackInfo | null {
  const o = obj(p);
  const number = str(o.track_number, 40);
  if (!number) return null;
  // a checkpoint without an id is pkge.net's own stub ("Tracking has started"), not news from the carrier
  const events: TrackEvent[] = arr(o.checkpoints).map(obj).filter((c) => !("id" in c) || (c.id !== null && c.id !== ""))
    .map((c) => ({ at: time(c.date), text: str(c.title, 300), place: str(c.location, 120) }))
    .filter((e) => e.text || e.place)
    .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
    .slice(0, 100);
  const code = num(o.status);
  const courier = obj(o.courier);
  let status = pkgeStatus(code);
  if ((status === "InTransit" || status === "AvailableForPickup" || status === "InfoReceived") && events[0] && saysDelivered(events[0].text)) status = "Delivered";
  const tracked = str(o.last_tracking_date, 40);
  return {
    number,
    carrierCode: num(o.courier_id) ?? num(courier.id),
    carrierName: str(courier.name, 80),
    status,
    inProgress: o.updating === true || code === -1 || code === 0 || code === 1,
    note: `status ${code ?? "?"}${code === 2 ? " (nothing from the carrier)" : ""}${o.updating === true ? ", updating" : ""}${str(courier.name, 60) ? `, carrier ${str(courier.name, 60)}` : ", carrier not recognised"}${tracked ? `, carrier last asked ${tracked}` : ", carrier not asked yet"}`,
    subStatus: code === 9 ? "Tracking ended at the border" : "",
    latest: events[0] ?? (o.last_status ? { at: time(o.last_status_date), text: str(o.last_status, 300), place: "" } : null),
    etaFrom: time(o.est_delivery_date_from),
    etaTo: time(o.est_delivery_date_to) ?? time(o.est_delivery_date_from),
    events,
  };
}

export class PkgeTrack implements Tracker {
  constructor(private key: string, private base: string, private fetcher: TrackFetch = defaultTrackFetch) {}

  /** One call; returns { code, payload } or throws a clear HttpError for key, limit and outage problems. */
  private async call(method: "GET" | "POST" | "DELETE", path: string, form?: Record<string, string>): Promise<{ code: number; payload: unknown }> {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 20_000);
    let res: { status: number; text: string };
    const headers: Record<string, string> = { Accept: "application/json", "X-Api-Key": this.key, "X-Api-Expand-Related-Objects": "true", "Accept-Language": "en" };
    const body = form ? new URLSearchParams(form).toString() : "";
    if (form) headers["Content-Type"] = "application/x-www-form-urlencoded";
    try {
      res = await this.fetcher(`${this.base}${path}`, { method: method as "POST", headers, body, signal: ac.signal });
    } catch (e) {
      if (e instanceof HttpError) throw e;
      throw new HttpError(503, "track_unreachable", "pkge.net could not be reached. Check your internet connection and try again later.");
    } finally {
      clearTimeout(t);
    }
    let parsed: Record<string, unknown> = {};
    try { parsed = obj(JSON.parse(res.text)); } catch { /* handled below */ }
    const code = num(parsed.code) ?? res.status;
    if (res.status === 401 || code === 401) throw new HttpError(409, "track_key_rejected", "pkge.net refused the API key. Check it in Settings.");
    if (res.status === 429 || code === 429) throw new HttpError(429, "track_rate_limited", "pkge.net asks to slow down. The app tries again later.");
    if (code === 905) throw new HttpError(409, "track_limit", "Your pkge.net plan has reached its package limit for this month. New packages can be added next month (or with a bigger plan).");
    // 500-599 only: pkge.net's own codes (900-910) are ordinary answers, handled by the caller
    if (res.status >= 500 || (code >= 500 && code < 600)) throw new HttpError(502, "track_failed", "pkge.net is having problems right now. The app tries again later.");
    return { code, payload: parsed.payload ?? null };
  }

  private static message(payload: unknown, fallback: string) {
    const s = str(payload, 200);
    return s || fallback;
  }

  async register(items: { number: string; carrier?: number | null; param?: string }[]) {
    const accepted: { number: string; carrier: number | null }[] = [];
    const rejected: Rejected[] = [];
    for (const i of items.slice(0, 40)) {
      const q = `?trackNumber=${encodeURIComponent(i.number)}&courierId=${i.carrier ?? -1}`;
      // PostNL (3S/KG numbers) needs the recipient's postcode; pkge.net calls the field "zip"
      const form: Record<string, string> = {};
      const pc = i.param ? postcodeParts(i.param) : null;
      if (pc) { form.zip = pc.code; form.destinationCountry = pc.country; }
      const r = await this.call("POST", `/packages${q}`, form);
      if (r.code === 200 || r.code === 902) accepted.push({ number: i.number, carrier: num(obj(r.payload).courier_id) ?? num(obj(obj(r.payload).courier).id) });
      else if (r.code === 904) rejected.push({ number: i.number, code: 904, message: "pkge.net couldn't recognise the carrier for this number. Check the number, or try again in a day when the carrier knows it." });
      else if (r.code === 900) rejected.push({ number: i.number, code: 900, message: "pkge.net says this isn't a valid tracking number." });
      else rejected.push({ number: i.number, code: r.code, message: PkgeTrack.message(r.payload, `pkge.net didn't accept this number (${r.code}).`) });
    }
    return { accepted, rejected };
  }

  /**
   * Reads what pkge.net found since the last check, then asks it to look again (it refreshes in the
   * background, often for a minute or more). Reading right after asking only ever saw "being updated",
   * so the order matters: read first, refresh second; the next check reads the fresh result.
   */
  async trackInfo(items: { number: string; carrier?: number | null }[]) {
    const infos: TrackInfo[] = [];
    const rejected: Rejected[] = [];
    for (const i of items.slice(0, 40)) {
      const q = `?trackNumber=${encodeURIComponent(i.number)}`;
      const r = await this.call("GET", `/packages${q}`);
      if (r.code === 404) { rejected.push({ number: i.number, code: 404, message: "pkge.net doesn't know this package any more; it will be added again." }); continue; }
      const info = r.code === 200 ? parsePkgePackage(r.payload) : null;
      // 903 (too soon / already delivered, payload = when it can be next) and 909 (busy) only mean "not now"
      const u = await this.call("POST", `/packages/update${q}`).catch((e: unknown) => ({ code: e instanceof HttpError ? e.status : 0, payload: null }));
      const later = str(u.payload, 100).replace(/[\r\n]+/g, " ").trim();
      const asked = u.code === 200 ? "refresh asked" : u.code === 903 ? `refresh not possible yet${later ? ` (${later})` : ""}` : u.code === 909 ? "pkge.net busy, refresh later" : `refresh answer ${u.code}`;
      if (info) infos.push({ ...info, number: i.number, note: `${info.note}; ${asked}`, refreshAsked: u.code === 200 });
      else rejected.push({ number: i.number, code: r.code, message: PkgeTrack.message(r.payload, "No tracking information yet.") });
    }
    return { infos, rejected };
  }

  /** Removes packages you no longer follow from pkge.net (the plan's count isn't refunded). */
  async stop(items: { number: string }[]) {
    for (const i of items.slice(0, 40)) await this.call("DELETE", `/packages?trackNumber=${encodeURIComponent(i.number)}`);
  }

  /** pkge.net has no quota endpoint; reading the enabled carriers checks the key without using any packages. */
  async quota() {
    const r = await this.call("GET", "/couriers/enabled");
    if (r.code !== 200) throw new HttpError(502, "track_failed", PkgeTrack.message(r.payload, "pkge.net answered with an error."));
    return { total: null, used: null, remaining: null, carriers: arr(r.payload).length };
  }
}
