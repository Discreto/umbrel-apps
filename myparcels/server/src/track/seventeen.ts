/**
 * 17TRACK tracking API (v2.2): register numbers, fetch their tracking, stop tracking, read the quota.
 * The host is fixed (no SSRF surface), TLS verification is on, every call has a timeout and a response
 * size cap, and answers are parsed defensively: they are untrusted data [A01-4, A04-5, A06-3].
 */
import { HttpError } from "../security/http.js";

export type TrackFetch = (url: string, init: { method: "GET" | "POST" | "DELETE"; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ status: number; text: string }>;

export const defaultTrackFetch: TrackFetch = async (url, init) => {
  const res = await fetch(url, { ...init, body: init.body || undefined, redirect: "error" });
  const reader = res.body?.getReader();
  let text = "", size = 0;
  if (reader) {
    const dec = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4 * 1024 * 1024) { await reader.cancel(); throw new HttpError(502, "track_bad_answer", "17TRACK sent an answer that is too large."); }
      text += dec.decode(value, { stream: true });
    }
  }
  return { status: res.status, text };
};

/** 17TRACK's main statuses, plus ours: pending (not fetched yet). */
export const STATUSES = ["pending", "NotFound", "InfoReceived", "InTransit", "AvailableForPickup", "OutForDelivery", "DeliveryFailure", "Delivered", "Exception", "Expired"] as const;
export type Status = (typeof STATUSES)[number];

export interface TrackEvent { at: number | null; text: string; place: string }
export interface TrackInfo {
  number: string;
  carrierCode: number | null;
  carrierName: string;
  status: Status;
  subStatus: string;
  latest: TrackEvent | null;
  etaFrom: number | null;
  etaTo: number | null;
  events: TrackEvent[];
  /** the service is still fetching from the carrier: what it says now may be a placeholder */
  inProgress?: boolean;
  /** what the service answered, in a few plain words, shown with the package (no secrets, no personal data) */
  note?: string;
  /** the service started fetching fresh news: worth reading again soon */
  refreshAsked?: boolean;
}
export interface Rejected { number: string; message: string; code: number }
/** What every tracking service offers MyParcels (17TRACK, pkge.net). */
export interface Tracker {
  register(items: { number: string; carrier?: number | null; param?: string }[]): Promise<{ accepted: { number: string; carrier: number | null }[]; rejected: Rejected[] }>;
  trackInfo(items: { number: string; carrier?: number | null }[]): Promise<{ infos: TrackInfo[]; rejected: Rejected[] }>;
  stop(items: { number: string; carrier?: number | null }[]): Promise<void>;
  quota(): Promise<{ total: number | null; used: number | null; remaining: number | null; carriers?: number }>;
  /** The service's own code for a carrier name ("PostNL", "DPD"…), when it has one. */
  carrierFor?(name: string): Promise<number | null>;
}

/**
 * 17TRACK's official list of carriers and their codes. It's read on the Umbrel (a fixed address, no input
 * in the URL), kept for a week, and parsed defensively; codes are never typed in by hand [A01-4, A08].
 */
export const CARRIER_LIST_URL = "https://res.17track.net/asset/carrier/info/apicarrier.all.json";
export interface CarrierEntry { key: number; name: string }
export function parseCarrierList(text: string): CarrierEntry[] {
  let data: unknown;
  try { data = JSON.parse(text); } catch { return []; }
  return arr(data).map(obj).map((c) => ({ key: num(c.key) ?? 0, name: str(c._name, 120) })).filter((c) => Number.isInteger(c.key) && c.key > 0 && c.name).slice(0, 20000);
}
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
/** The code for a carrier name: the same name first, else the shortest name that starts with it. */
export function pickCarrier(list: CarrierEntry[], wanted: string): number | null {
  const w = norm(wanted);
  if (w.length < 2) return null;
  const exact = list.find((c) => norm(c.name) === w);
  if (exact) return exact.key;
  return list.filter((c) => norm(c.name).startsWith(w)).sort((a, b) => a.name.length - b.name.length)[0]?.key ?? null;
}
let carrierCache: { at: number; list: CarrierEntry[] } | null = null;
export const resetCarrierCache = () => { carrierCache = null; };

const str = (v: unknown, max = 500) => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const time = (v: unknown) => { const s = str(v, 40); if (!s) return null; const t = Date.parse(s); return Number.isFinite(t) ? t : null; };
const status = (v: unknown): Status => ((STATUSES as readonly string[]).includes(str(v, 40)) ? (str(v, 40) as Status) : "NotFound");

function event(e: unknown): TrackEvent {
  const o = obj(e);
  return { at: time(o.time_utc) ?? time(o.time_iso), text: str(o.description, 300), place: str(o.location, 120) };
}

/** One accepted item of gettrackinfo into our shape. */
export function parseTrackInfo(item: unknown): TrackInfo | null {
  const o = obj(item);
  const number = str(o.number, 40);
  if (!number) return null;
  const info = obj(o.track_info);
  const latestStatus = obj(info.latest_status);
  const providers = arr(obj(info.tracking).providers).map(obj);
  const events = providers.flatMap((p) => arr(p.events).map(event)).filter((e) => e.text || e.place).sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).slice(0, 100);
  const latest = Object.keys(obj(info.latest_event)).length ? event(info.latest_event) : events[0] ?? null;
  const eta = obj(obj(info.time_metrics).estimated_delivery_date);
  const provider = obj(providers[0]?.provider);
  return {
    number,
    carrierCode: num(o.carrier),
    carrierName: str(provider.name, 80),
    status: status(latestStatus.status),
    subStatus: str(latestStatus.sub_status, 60),
    latest,
    etaFrom: time(eta.from),
    etaTo: time(eta.to),
    events,
  };
}

export class SeventeenTrack implements Tracker {
  constructor(private key: string, private base: string, private fetcher: TrackFetch = defaultTrackFetch) {}

  private async call(path: string, body: unknown): Promise<Record<string, unknown>> {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 20_000);
    let res: { status: number; text: string };
    try {
      res = await this.fetcher(`${this.base}/track/v2.2/${path}`, { method: "POST", headers: { "17token": this.key, "Content-Type": "application/json" }, body: JSON.stringify(body), signal: ac.signal });
    } catch (e) {
      if (e instanceof HttpError) throw e;
      throw new HttpError(503, "track_unreachable", "17TRACK could not be reached. Check your internet connection and try again later.");
    } finally {
      clearTimeout(t);
    }
    if (res.status === 401 || res.status === 403) throw new HttpError(409, "track_key_rejected", "17TRACK refused the API key. Check it in Settings.");
    if (res.status === 429) throw new HttpError(429, "track_rate_limited", "17TRACK asks to slow down. The app tries again later.");
    if (res.status >= 400) throw new HttpError(502, "track_failed", `17TRACK answered with an error (${res.status}). Try again later.`);
    let parsed: Record<string, unknown>;
    try { parsed = obj(JSON.parse(res.text)); } catch { throw new HttpError(502, "track_bad_answer", "17TRACK sent an answer the app can't read."); }
    const code = num(parsed.code);
    if (code !== 0) {
      const msg = str(obj(parsed.data).errors ? obj(arr(obj(parsed.data).errors)[0]).message : parsed.message, 200);
      if (code === -18010002 || code === -18010001) throw new HttpError(409, "track_key_rejected", "17TRACK refused the API key. Check it in Settings.");
      throw new HttpError(502, "track_failed", msg ? `17TRACK: ${msg}` : "17TRACK answered with an error. Try again later.");
    }
    return obj(parsed.data);
  }

  private static rejected(data: Record<string, unknown>): Rejected[] {
    return arr(data.rejected).map(obj).map((r) => ({ number: str(r.number, 40), message: str(obj(r.error).message, 200), code: num(obj(r.error).code) ?? 0 }));
  }

  /** Starts tracking numbers (at most 40 at a time). Already registered counts as success. */
  async register(items: { number: string; carrier?: number | null; param?: string }[]): Promise<{ accepted: { number: string; carrier: number | null }[]; rejected: Rejected[] }> {
    const data = await this.call("register", items.slice(0, 40).map((i) => ({ number: i.number, ...(i.carrier ? { carrier: i.carrier } : {}), ...(i.param ? { param: i.param } : {}) })));
    const rejected = SeventeenTrack.rejected(data);
    const already = rejected.filter((r) => r.message.toLowerCase().includes("already") || r.code === -18019901);
    return {
      accepted: [...arr(data.accepted).map(obj).map((a) => ({ number: str(a.number, 40), carrier: num(a.carrier) })), ...already.map((r) => ({ number: r.number, carrier: null }))],
      rejected: rejected.filter((r) => !already.includes(r)),
    };
  }

  /** Current tracking of registered numbers (at most 40 at a time). */
  async trackInfo(items: { number: string; carrier?: number | null }[]): Promise<{ infos: TrackInfo[]; rejected: Rejected[] }> {
    const data = await this.call("gettrackinfo", items.slice(0, 40).map((i) => ({ number: i.number, ...(i.carrier ? { carrier: i.carrier } : {}) })));
    return { infos: arr(data.accepted).map(parseTrackInfo).filter((x): x is TrackInfo => !!x), rejected: SeventeenTrack.rejected(data) };
  }

  /** Stops updates for numbers you no longer follow (saves 17TRACK's work; the quota isn't refunded). */
  async stop(items: { number: string; carrier?: number | null }[]): Promise<void> {
    if (!items.length) return;
    await this.call("stoptrack", items.slice(0, 40).map((i) => ({ number: i.number, ...(i.carrier ? { carrier: i.carrier } : {}) })));
  }

  /** 17TRACK's code for a carrier name, from its carrier list (read once a week; an hour's pause after a failure). */
  async carrierFor(name: string): Promise<number | null> {
    const now = Date.now();
    if (!carrierCache || now - carrierCache.at > (carrierCache.list.length ? 7 * 86400e3 : 3600e3)) {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 20_000);
      let list: CarrierEntry[] = [];
      try {
        const res = await this.fetcher(CARRIER_LIST_URL, { method: "GET", headers: {}, body: "", signal: ac.signal });
        if (res.status === 200) list = parseCarrierList(res.text);
      } catch { /* not reachable now: try again in an hour */ } finally { clearTimeout(t); }
      carrierCache = { at: now, list };
    }
    return pickCarrier(carrierCache.list, name);
  }

  /** How many numbers the plan allows and how many are used. */
  async quota(): Promise<{ total: number | null; used: number | null; remaining: number | null }> {
    const d = await this.call("getquota", {});
    return { total: num(d.quota_total), used: num(d.quota_used), remaining: num(d.quota_remain) };
  }
}
