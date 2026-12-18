/** MyTrips on the client (flights): types, API calls, and times shown in each airport's own time. */
import { api } from "./api";
import { dayShort, monthShort, t } from "./i18n";

export interface Place { iata: string; name: string; city: string; country: string; lat: number | null; lon: number | null; offset: number | null; scheduled: number | null; revised: number | null; actual: number | null; terminal: string; gate: string; checkIn?: string; baggage?: string }
export interface FlightEvent { at: number; kind: string; detail: Record<string, unknown> }
export interface Flight {
  id: string; number: string; date: string; airline: string; airlineIata: string; status: string; dep: Place; arr: Place;
  aircraft: string; distanceKm: number | null; seat: string; bookingRef: string; note: string; notify: boolean; source: "api" | "manual"; needsConfirm: boolean; sourceEmail: string | null; tripId: string | null;
  delay: number | null; over: boolean; lastError: string; checkedAt: number | null; nextCheck: number | null; events?: FlightEvent[];
}
export interface Leg { index: number; number: string; airline: string; status: string; from: { iata: string; name: string; city: string; country: string }; to: { iata: string; name: string; city: string; country: string }; departs: number | null; depOffset: number | null; arrives: number | null; arrOffset: number | null }

export const flightsChanged = () => window.dispatchEvent(new Event("flights-changed"));
export const listFlights = (scope: "upcoming" | "past" = "upcoming") => api<{ flights: Flight[] }>("GET", `/api/flights?scope=${scope}`).then((r) => r.flights);

export const when = (p: Pick<Place, "actual" | "revised" | "scheduled">) => p.actual ?? p.revised ?? p.scheduled;
const shifted = (ms: number, offset: number | null) => new Date(ms + (offset ?? -new Date(ms).getTimezoneOffset()) * 60_000);
/** "14:05" in the airport's time (or this device's, when the airport's offset is unknown). */
export const clock = (ms: number | null, offset: number | null) => {
  if (!ms) return "–";
  const d = shifted(ms, offset);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
};
/** "Sun 1 Jun" in the airport's time. */
export const dayAt = (ms: number | null, offset: number | null, year = false) => {
  if (!ms) return "";
  const d = shifted(ms, offset);
  return `${dayShort(d.getUTCDay())} ${d.getUTCDate()} ${monthShort(d.getUTCMonth())}${year ? ` ${d.getUTCFullYear()}` : ""}`;
};
/** "2 h 55 min". */
export const duration = (ms: number) => { const m = Math.round(ms / 60_000); return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min` : `${m} min`; };
/** "in 3 days", "in 5 h", "in 20 min", "now". */
export function until(ms: number | null, now = Date.now()) {
  if (!ms) return "";
  const m = Math.round((ms - now) / 60_000);
  if (m < -1) return "";
  if (m < 1) return t("now");
  if (m < 60) return t("in {n} min", { n: m });
  if (m < 48 * 60) return t("in {n} h", { n: Math.round(m / 60) });
  return t("in {n} days", { n: Math.round(m / 1440) });
}

/** Status → tone and label. */
export function statusOf(f: Pick<Flight, "status" | "delay" | "over" | "dep" | "arr"> & { needsConfirm?: boolean }): { label: string; tone: "ok" | "warn" | "bad" | "info" | "muted" } {
  if (f.needsConfirm) return { label: t("Confirm details"), tone: "warn" };
  if (f.status === "Canceled" || f.status === "CanceledUncertain") return { label: t("Cancelled"), tone: "bad" };
  if (f.status === "Diverted") return { label: t("Diverted"), tone: "bad" };
  if (f.arr.actual || f.status === "Arrived") return { label: t("Landed"), tone: "muted" };
  if (f.dep.actual || f.status === "Departed" || f.status === "EnRoute" || f.status === "Approaching") return { label: t("In the air"), tone: "info" };
  if (f.delay && f.delay >= 15) return { label: t("{n} min late", { n: f.delay }), tone: "warn" };
  if (f.status === "Boarding") return { label: t("Boarding"), tone: "info" };
  if (f.status === "GateClosed") return { label: t("Gate closed"), tone: "info" };
  if (f.status === "CheckIn") return { label: t("Check-in open"), tone: "ok" };
  if (f.status === "Unknown") return { label: t("No news yet"), tone: "muted" };
  return { label: t("On time"), tone: "ok" };
}
export const TONE: Record<string, string> = {
  ok: "bg-positive/10 text-positive", warn: "bg-amber-500/15 text-amber-700 dark:text-amber-400", bad: "bg-negative/10 text-negative",
  info: "bg-sky-500/10 text-sky-700 dark:text-sky-400", muted: "bg-muted text-muted-foreground",
};
