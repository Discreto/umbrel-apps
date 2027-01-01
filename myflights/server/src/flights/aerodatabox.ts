/**
 * AeroDataBox (through RapidAPI): a flight by number and date. The host is fixed (no SSRF surface), TLS
 * verification is on, redirects are refused, every call has a timeout and a size cap, and answers are
 * parsed defensively: they are untrusted data [A01-4, A04-5, A06-3].
 */
import { HttpError } from "../security/http.js";

export const AERODATABOX_HOST = "aerodatabox.p.rapidapi.com";
export type FlightFetch = (url: string, init: { method: "GET"; headers: Record<string, string>; signal: AbortSignal }) => Promise<{ status: number; text: string }>;

export const defaultFlightFetch: FlightFetch = async (url, init) => {
  const res = await fetch(url, { ...init, redirect: "error" });
  const reader = res.body?.getReader();
  let text = "", size = 0;
  if (reader) {
    const dec = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2 * 1024 * 1024) { await reader.cancel(); throw new HttpError(502, "flight_bad_answer", "AeroDataBox sent an answer that is too large."); }
      text += dec.decode(value, { stream: true });
    }
  }
  return { status: res.status, text };
};

/** AeroDataBox's flight statuses. */
export const STATUSES = ["Unknown", "Expected", "EnRoute", "CheckIn", "Boarding", "GateClosed", "Departed", "Delayed", "Approaching", "Arrived", "Canceled", "Diverted", "CanceledUncertain"] as const;
export type Status = (typeof STATUSES)[number];

export interface Airport { iata: string; name: string; city: string; country: string; lat: number | null; lon: number | null }
export interface Movement { airport: Airport; offset: number | null; scheduled: number | null; revised: number | null; actual: number | null; terminal: string; gate: string; checkIn: string; baggage: string }
export interface FlightInfo { number: string; airline: string; airlineIata: string; status: Status; dep: Movement; arr: Movement; aircraft: string; distanceKm: number | null }

/** "KL 1234", "kl1234", "U2 8331" → "KL1234"; anything else → null. Airline codes are 2 letters/digits (at least one letter) or 3 letters. */
export function cleanFlightNumber(raw: string): string | null {
  const s = raw.toUpperCase().replace(/[\s-]+/g, "");
  if (s.length < 3 || s.length > 8) return null;
  const three = /^[A-Z]{3}\d{1,4}[A-Z]?$/.test(s);
  const two = /^[A-Z0-9]{2}\d{1,4}[A-Z]?$/.test(s) && /[A-Z]/.test(s.slice(0, 2));
  return three || two ? s : null;
}

const str = (v: unknown, max = 120) => (typeof v === "string" ? v.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, max) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** "2025-08-01 10:25Z" → ms; "2025-08-01 12:25+02:00" → offset 120 (minutes). */
export function utcTime(v: unknown): number | null {
  const s = str(v, 40);
  if (!s) return null;
  const t = Date.parse(s.replace(" ", "T"));
  return Number.isFinite(t) ? t : null;
}
export function offsetOf(v: unknown): number | null {
  const m = /([+-])(\d{2}):?(\d{2})$/.exec(str(v, 40));
  if (!m) return null;
  return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
}
/** Newer answers use { scheduledTime: { utc, local } }, older ones scheduledTimeUtc / scheduledTimeLocal. */
function timeField(o: Record<string, unknown>, name: string): { utc: number | null; local: unknown } {
  const nested = obj(o[name]);
  if (Object.keys(nested).length) return { utc: utcTime(nested.utc), local: nested.local };
  return { utc: utcTime(o[`${name}Utc`]), local: o[`${name}Local`] };
}

function movement(v: unknown): Movement {
  const o = obj(v);
  const a = obj(o.airport), loc = obj(a.location);
  const sched = timeField(o, "scheduledTime"), revised = timeField(o, "revisedTime"), runway = timeField(o, "runwayTime"), actual = timeField(o, "actualTime");
  const iata = str(a.iata, 3).toUpperCase();
  return {
    airport: {
      iata: /^[A-Z]{3}$/.test(iata) ? iata : "", name: str(a.name), city: str(a.municipalityName) || str(a.shortName),
      country: /^[A-Za-z]{2}$/.test(str(a.countryCode, 2)) ? str(a.countryCode, 2).toUpperCase() : "", lat: num(loc.lat), lon: num(loc.lon),
    },
    offset: offsetOf(sched.local) ?? offsetOf(revised.local),
    scheduled: sched.utc, revised: revised.utc, actual: actual.utc ?? runway.utc,
    terminal: str(o.terminal, 10), gate: str(o.gate, 10), checkIn: str(o.checkInDesk, 30), baggage: str(o.baggageBelt, 10),
  };
}

export function parseFlight(v: unknown): FlightInfo | null {
  const o = obj(v);
  const number = cleanFlightNumber(str(o.number, 12));
  if (!number) return null;
  const airline = obj(o.airline), aircraft = obj(o.aircraft), dist = obj(o.greatCircleDistance);
  const status = str(o.status, 30);
  return {
    number, airline: str(airline.name, 80), airlineIata: str(airline.iata, 3).toUpperCase(),
    status: (STATUSES as readonly string[]).includes(status) ? (status as Status) : "Unknown",
    dep: movement(o.departure), arr: movement(o.arrival),
    aircraft: str(aircraft.model, 60), distanceKm: num(dist.km) !== null ? Math.round(num(dist.km)!) : null,
  };
}

function refusals(status: number): void {
  if (status === 401 || status === 403) throw new HttpError(409, "flight_key_refused", "RapidAPI refused the key. Check it in Settings → Flight data, and that you subscribed to AeroDataBox.");
  if (status === 429) throw new HttpError(429, "flight_quota", "Your AeroDataBox plan's limit is reached for now. Checks resume later.");
  if (status >= 400) throw new HttpError(502, "flight_error", `AeroDataBox answered with an error (${status}).`);
}
/** Whether the key works for AeroDataBox, with one small question; throws the reason when it doesn't. */
export async function checkFlightKey(key: string, fetcher: FlightFetch = defaultFlightFetch): Promise<void> {
  let res: { status: number };
  try { res = await fetcher(`https://${AERODATABOX_HOST}/airports/iata/LIS`, { method: "GET", headers: { "X-RapidAPI-Key": key, "X-RapidAPI-Host": AERODATABOX_HOST, accept: "application/json" }, signal: AbortSignal.timeout(20_000) }); }
  catch { throw new HttpError(503, "flight_unreachable", "AeroDataBox can't be reached right now. Try again later."); }
  refusals(res.status);
}

/** The legs of a flight number on a date (local date at departure). Empty when AeroDataBox doesn't know it. */
export async function lookupFlight(key: string, number: string, date: string, fetcher: FlightFetch = defaultFlightFetch): Promise<FlightInfo[]> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, "bad_request", "Enter the date as YYYY-MM-DD.");
  let res: { status: number; text: string };
  try {
    res = await fetcher(`https://${AERODATABOX_HOST}/flights/number/${encodeURIComponent(number)}/${date}?withAircraftImage=false&withLocation=false&dateLocalRole=Departure`, {
      method: "GET", headers: { "X-RapidAPI-Key": key, "X-RapidAPI-Host": AERODATABOX_HOST, accept: "application/json" }, signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(503, "flight_unreachable", "AeroDataBox can't be reached right now. Try again later.");
  }
  if (res.status === 204 || res.status === 404) return [];
  refusals(res.status);
  let data: unknown;
  try { data = JSON.parse(res.text || "[]"); } catch { throw new HttpError(502, "flight_bad_answer", "AeroDataBox sent an answer that can't be read."); }
  return (Array.isArray(data) ? data : []).slice(0, 10).map(parseFlight).filter((f): f is FlightInfo => !!f);
}

export interface AirportInfo extends Airport { timeZone: string }

/** An airport by its IATA code (for past flights AeroDataBox no longer lists). null when it doesn't know it. */
export async function lookupAirport(key: string, iata: string, fetcher: FlightFetch = defaultFlightFetch): Promise<AirportInfo | null> {
  if (!/^[A-Z]{3}$/.test(iata)) return null;
  let res: { status: number; text: string };
  try {
    res = await fetcher(`https://${AERODATABOX_HOST}/airports/iata/${iata}`, {
      method: "GET", headers: { "X-RapidAPI-Key": key, "X-RapidAPI-Host": AERODATABOX_HOST, accept: "application/json" }, signal: AbortSignal.timeout(20_000),
    });
  } catch { return null; }
  if (res.status !== 200) return null;
  let o: Record<string, unknown>;
  try { o = obj(JSON.parse(res.text)); } catch { return null; }
  const code = str(o.iata, 3).toUpperCase(), loc = obj(o.location), country = obj(o.country);
  if (code !== iata) return null;
  const tz = str(o.timeZone, 60);
  return {
    iata, name: str(o.fullName) || str(o.shortName), city: str(o.municipalityName) || str(o.shortName),
    country: /^[A-Za-z]{2}$/.test(str(country.code, 2)) ? str(country.code, 2).toUpperCase() : "", lat: num(loc.lat), lon: num(loc.lon),
    timeZone: /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,3}$/.test(tz) ? tz : "",
  };
}

/** Minutes ahead of UTC in a time zone at a moment (e.g. Europe/Lisbon in June: 60). null when unknown. */
export function zoneOffset(timeZone: string, at: number): number | null {
  if (!timeZone) return null;
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(new Date(at)).map((x) => [x.type, x.value]));
    return Math.round((Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!) - Math.floor(at / 60_000) * 60_000) / 60_000);
  } catch { return null; }
}
