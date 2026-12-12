/**
 * Statistics over one person's flights: totals, the routes map, top lists, flights per month or year,
 * punctuality and records. Worked out from what is stored (no outside calls). Cancelled flights count only
 * under punctuality; everything else counts the flights that flew or will fly.
 */
import { depTime, type FlightRow } from "./store.js";

export type Scope = "all" | "past" | "upcoming";
export interface StatsQuery { year: number | null; scope: Scope; now: number }

const CANCELLED = ["Canceled", "CanceledUncertain"];
/** A flight is on time when it arrives (or, without an arrival time, leaves) less than 15 minutes late. */
export const ON_TIME_MINUTES = 15;
const TOP = 10;
const MAX_MAP_AIRPORTS = 300, MAX_MAP_ROUTES = 500;

const rad = (d: number) => (d * Math.PI) / 180;
/** Great-circle distance in km between two points (haversine). */
export function greatCircleKm(lat1: number, lon1: number, lat2: number, lon2: number) {
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}
/** The flight's distance: AeroDataBox's, else worked out from the airports' coordinates, else null. */
export function distanceOf(f: FlightRow): number | null {
  if (f.distance_km && f.distance_km > 0) return f.distance_km;
  if (f.dep_lat === null || f.dep_lon === null || f.arr_lat === null || f.arr_lon === null) return null;
  const d = greatCircleKm(f.dep_lat, f.dep_lon, f.arr_lat, f.arr_lon);
  return d > 0 ? Math.round(d) : null;
}
/** Minutes from departure to arrival (actual, else revised, else scheduled), null when unknown or implausible. */
export function minutesOf(f: FlightRow): number | null {
  const dep = f.act_dep ?? f.rev_dep ?? f.sched_dep, arr = f.act_arr ?? f.rev_arr ?? f.sched_arr;
  if (!dep || !arr) return null;
  const m = Math.round((arr - dep) / 60_000);
  return m > 0 && m < 24 * 60 ? m : null;
}
/** Minutes late from real times: at arrival when known, else at departure; null without real times. */
export function realDelay(f: FlightRow): number | null {
  if (f.act_arr && f.sched_arr) return Math.round((f.act_arr - f.sched_arr) / 60_000);
  if (f.act_dep && f.sched_dep) return Math.round((f.act_dep - f.sched_dep) / 60_000);
  return null;
}
const yearOf = (f: FlightRow) => Number(f.flight_date.slice(0, 4));
const when = (f: FlightRow) => depTime(f) ?? Date.parse(`${f.flight_date}T12:00:00Z`);
const isPast = (f: FlightRow, now: number) => when(f) < now;

interface Ref { id: string; number: string; date: string; from: string; to: string }
const ref = (f: FlightRow): Ref => ({ id: f.id, number: f.number, date: f.flight_date, from: f.dep_iata, to: f.arr_iata });

function top<K>(m: Map<string, { n: number; item: K }>, limit = TOP) {
  return [...m.values()].sort((a, b) => b.n - a.n).slice(0, limit).map((v) => ({ ...v.item, count: v.n }));
}
function bump<K>(m: Map<string, { n: number; item: K }>, key: string, item: K) {
  const v = m.get(key);
  if (v) v.n++; else m.set(key, { n: 1, item });
}

export function computeStats(all: FlightRow[], q: StatsQuery) {
  const years = [...new Set(all.map(yearOf).filter((y) => y > 1900))].sort((a, b) => b - a);
  const chosen = all.filter((f) => (q.year === null || yearOf(f) === q.year)
    && (q.scope === "all" || (q.scope === "past") === isPast(f, q.now)));
  const flown = chosen.filter((f) => !CANCELLED.includes(f.status));

  let km = 0, minutes = 0, withKm = 0, withMinutes = 0;
  const airports = new Map<string, { n: number; item: { iata: string; name: string; city: string; country: string; lat: number | null; lon: number | null } }>();
  const routes = new Map<string, { n: number; item: { a: string; b: string } }>();
  const airlines = new Map<string, { n: number; item: { name: string; iata: string } }>();
  const aircraft = new Map<string, { n: number; item: { name: string } }>();
  const countries = new Map<string, { n: number; item: { code: string } }>();
  for (const f of flown) {
    const d = distanceOf(f), m = minutesOf(f);
    if (d !== null) { km += d; withKm++; }
    if (m !== null) { minutes += m; withMinutes++; }
    for (const s of ["dep", "arr"] as const) {
      const iata = f[`${s}_iata`];
      if (!iata) continue;
      const known = airports.get(iata);
      const item = { iata, name: f[`${s}_name`], city: f[`${s}_city`], country: f[`${s}_country`], lat: f[`${s}_lat`], lon: f[`${s}_lon`] };
      if (known) { known.n++; if (known.item.lat === null && item.lat !== null) known.item = item; } else airports.set(iata, { n: 1, item });
    }
    // a country counts once per flight (a domestic flight is one visit)
    for (const c of new Set([f.dep_country, f.arr_country].filter(Boolean))) bump(countries, c, { code: c });
    if (f.dep_iata && f.arr_iata) { const [a, b] = [f.dep_iata, f.arr_iata].sort() as [string, string]; bump(routes, `${a}-${b}`, { a, b }); }
    const airline = f.airline || f.airline_iata;
    if (airline) bump(airlines, airline.toLowerCase(), { name: f.airline || f.airline_iata, iata: f.airline_iata });
    if (f.aircraft) bump(aircraft, f.aircraft.toLowerCase(), { name: f.aircraft });
  }

  // flights per month (one year chosen, or all flights within two calendar years) or per year
  const span = flown.length ? Math.max(...flown.map(yearOf)) - Math.min(...flown.map(yearOf)) : 0;
  const unit: "month" | "year" = q.year !== null || span < 2 ? "month" : "year";
  const buckets = new Map<string, { past: number; upcoming: number }>();
  if (unit === "month" && q.year !== null) for (let i = 1; i <= 12; i++) buckets.set(`${q.year}-${String(i).padStart(2, "0")}`, { past: 0, upcoming: 0 });
  for (const f of flown) {
    const key = unit === "month" ? f.flight_date.slice(0, 7) : f.flight_date.slice(0, 4);
    const b = buckets.get(key) ?? { past: 0, upcoming: 0 };
    if (isPast(f, q.now)) b.past++; else b.upcoming++;
    buckets.set(key, b);
  }
  if (unit === "month" && q.year === null && buckets.size) {
    // fill the gaps so the chart reads as a timeline
    const keys = [...buckets.keys()].sort(), last = keys[keys.length - 1]!;
    let [y, mo] = keys[0]!.split("-").map(Number) as [number, number];
    for (let k = keys[0]!; k < last;) {
      if (++mo > 12) { y++; mo = 1; }
      k = `${y}-${String(mo).padStart(2, "0")}`;
      if (!buckets.has(k)) buckets.set(k, { past: 0, upcoming: 0 });
    }
  }
  if (unit === "year") for (let y = Math.min(...flown.map(yearOf)); y <= Math.max(...flown.map(yearOf)); y++) if (!buckets.has(String(y))) buckets.set(String(y), { past: 0, upcoming: 0 });
  const periods = [...buckets.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([key, v]) => ({ key, ...v }));

  // punctuality: past flights with real times, plus cancellations and diversions
  const timed = chosen.filter((f) => !CANCELLED.includes(f.status) && isPast(f, q.now)).map((f) => ({ f, d: realDelay(f) })).filter((x): x is { f: FlightRow; d: number } => x.d !== null);
  const late = timed.map((x) => Math.max(0, x.d));
  const worst = timed.reduce<{ f: FlightRow; d: number } | null>((w, x) => (!w || x.d > w.d ? x : w), null);
  const punctuality = {
    basis: timed.length,
    onTime: timed.filter((x) => x.d < ON_TIME_MINUTES).length,
    averageDelay: late.length ? Math.round(late.reduce((s, x) => s + x, 0) / late.length) : null,
    worst: worst && worst.d > 0 ? { ...ref(worst.f), minutes: worst.d } : null,
    cancelled: chosen.filter((f) => CANCELLED.includes(f.status)).length,
    diverted: chosen.filter((f) => f.status === "Diverted").length,
  };

  // records
  const byKm = flown.map((f) => ({ f, km: distanceOf(f) })).filter((x): x is { f: FlightRow; km: number } => x.km !== null);
  const longest = byKm.reduce<typeof byKm[number] | null>((w, x) => (!w || x.km > w.km ? x : w), null);
  const shortest = byKm.reduce<typeof byKm[number] | null>((w, x) => (!w || x.km < w.km ? x : w), null);
  const localMinute = (f: FlightRow) => { const t = f.sched_dep; if (!t || f.dep_offset === null) return null; const d = new Date(t + f.dep_offset * 60_000); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
  // "earliest" means the earliest morning departure: the day starts at 04:00 so a 23:50 or 03:30 red-eye isn't "early"
  const early = flown.map((f) => ({ f, m: localMinute(f) })).filter((x): x is { f: FlightRow; m: number } => x.m !== null)
    .reduce<{ f: FlightRow; m: number } | null>((w, x) => (!w || (x.m + 1440 - 240) % 1440 < (w.m + 1440 - 240) % 1440 ? x : w), null);
  const first = flown.reduce<FlightRow | null>((w, f) => (!w || when(f) < when(w) ? f : w), null);
  const perMonth = new Map<string, number>();
  for (const f of flown) perMonth.set(f.flight_date.slice(0, 7), (perMonth.get(f.flight_date.slice(0, 7)) ?? 0) + 1);
  // shown only when one month stands out (a tie between months says nothing)
  const counts = [...perMonth.entries()].sort((a, b) => b[1] - a[1]);
  const busiest = counts[0] && counts[0][1] > 1 && (counts[1]?.[1] ?? 0) < counts[0][1] ? counts[0] : null;
  const records = {
    longest: longest ? { ...ref(longest.f), km: longest.km } : null,
    shortest: shortest && byKm.length > 1 ? { ...ref(shortest.f), km: shortest.km } : null,
    earliest: early ? { ...ref(early.f), time: `${String(Math.floor(early.m / 60)).padStart(2, "0")}:${String(early.m % 60).padStart(2, "0")}` } : null,
    first: first ? ref(first) : null,
    busiestMonth: busiest ? { month: busiest[0], count: busiest[1] } : null,
  };

  const mapAirports = top(airports, MAX_MAP_AIRPORTS).filter((a) => a.lat !== null && a.lon !== null);
  const located = new Set(mapAirports.map((a) => a.iata));
  return {
    years,
    totals: {
      flights: flown.length, past: flown.filter((f) => isPast(f, q.now)).length, upcoming: flown.filter((f) => !isPast(f, q.now)).length,
      km: Math.round(km), kmBasis: withKm, minutes, minutesBasis: withMinutes,
      airports: airports.size, countries: countries.size, airlines: airlines.size, aircraft: aircraft.size,
    },
    map: {
      airports: mapAirports,
      routes: top(routes, MAX_MAP_ROUTES).filter((r) => located.has(r.a) && located.has(r.b)),
    },
    top: {
      airports: top(airports).map(({ iata, name, city, country, count }) => ({ iata, name, city, country, count })),
      routes: top(routes).map((r) => ({ ...r, aCity: airports.get(r.a)?.item.city ?? "", bCity: airports.get(r.b)?.item.city ?? "" })),
      airlines: top(airlines),
      aircraft: top(aircraft),
      countries: top(countries),
    },
    periods: { unit, items: periods },
    punctuality,
    records,
  };
}
export type Stats = ReturnType<typeof computeStats>;
