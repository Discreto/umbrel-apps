/**
 * Flights in the database: saving what AeroDataBox says, noticing what changed (delay, cancellation,
 * diversion, gate, terminal, baggage belt, departed, arrived) and turning changes into timeline events and
 * notifications in the language chosen in Settings.
 */
import type { DB } from "../db.js";
import type { FlightInfo } from "./aerodatabox.js";

export interface FlightRow {
  id: string; number: string; flight_date: string; airline: string; airline_iata: string; status: string;
  dep_iata: string; dep_name: string; dep_city: string; dep_country: string; dep_lat: number | null; dep_lon: number | null; dep_offset: number | null;
  arr_iata: string; arr_name: string; arr_city: string; arr_country: string; arr_lat: number | null; arr_lon: number | null; arr_offset: number | null;
  sched_dep: number | null; rev_dep: number | null; act_dep: number | null; sched_arr: number | null; rev_arr: number | null; act_arr: number | null;
  dep_terminal: string; dep_gate: string; dep_checkin: string; arr_terminal: string; arr_gate: string; baggage: string;
  aircraft: string; distance_km: number | null; seat: string; booking_ref: string; note: string; notify: number; source: string;
  last_error: string; checked_at: number | null; created_at: number; updated_at: number; owner_id: string | null; needs_confirm: number; email_import_id: string | null; trip_id: string | null;
}
export interface Change { kind: "delay" | "status" | "gate" | "terminal" | "baggage" | "departed" | "arrived" | "reminder"; detail: Record<string, string | number | null> }

export const depTime = (f: Pick<FlightRow, "act_dep" | "rev_dep" | "sched_dep">) => f.act_dep ?? f.rev_dep ?? f.sched_dep;
export const arrTime = (f: Pick<FlightRow, "act_arr" | "rev_arr" | "sched_arr">) => f.act_arr ?? f.rev_arr ?? f.sched_arr;
/** Minutes late at departure (0 when on time or early, null when unknown). */
export const delayMinutes = (f: Pick<FlightRow, "act_dep" | "rev_dep" | "sched_dep">) => {
  const d = depTime(f);
  return f.sched_dep && d ? Math.max(0, Math.round((d - f.sched_dep) / 60_000)) : null;
};
export const isOver = (f: Pick<FlightRow, "status" | "act_arr">) => !!f.act_arr || ["Arrived", "Canceled", "Diverted"].includes(f.status);

export function columns(i: FlightInfo) {
  return {
    airline: i.airline, airline_iata: i.airlineIata, status: i.status,
    dep_iata: i.dep.airport.iata, dep_name: i.dep.airport.name, dep_city: i.dep.airport.city, dep_country: i.dep.airport.country, dep_lat: i.dep.airport.lat, dep_lon: i.dep.airport.lon, dep_offset: i.dep.offset,
    arr_iata: i.arr.airport.iata, arr_name: i.arr.airport.name, arr_city: i.arr.airport.city, arr_country: i.arr.airport.country, arr_lat: i.arr.airport.lat, arr_lon: i.arr.airport.lon, arr_offset: i.arr.offset,
    sched_dep: i.dep.scheduled, rev_dep: i.dep.revised, act_dep: i.dep.actual, sched_arr: i.arr.scheduled, rev_arr: i.arr.revised, act_arr: i.arr.actual,
    dep_terminal: i.dep.terminal, dep_gate: i.dep.gate, dep_checkin: i.dep.checkIn, arr_terminal: i.arr.terminal, arr_gate: i.arr.gate, baggage: i.arr.baggage,
    aircraft: i.aircraft, distance_km: i.distanceKm,
  };
}
type Cols = ReturnType<typeof columns>;

/** Column order of saveColumns (fixed SQL, no names from input). */
const SAVE_SQL = `UPDATE flights SET airline = ?, airline_iata = ?, status = ?,
  dep_iata = ?, dep_name = ?, dep_city = ?, dep_country = ?, dep_lat = ?, dep_lon = ?, dep_offset = ?,
  arr_iata = ?, arr_name = ?, arr_city = ?, arr_country = ?, arr_lat = ?, arr_lon = ?, arr_offset = ?,
  sched_dep = ?, rev_dep = ?, act_dep = ?, sched_arr = ?, rev_arr = ?, act_arr = ?,
  dep_terminal = ?, dep_gate = ?, dep_checkin = ?, arr_terminal = ?, arr_gate = ?, baggage = ?, aircraft = ?, distance_km = ?,
  last_error = '', checked_at = ?, updated_at = ? WHERE id = ?`;
export function saveColumns(db: DB, id: string, c: Cols, now: number) {
  db.prepare(SAVE_SQL).run(c.airline, c.airline_iata, c.status,
    c.dep_iata, c.dep_name, c.dep_city, c.dep_country, c.dep_lat, c.dep_lon, c.dep_offset,
    c.arr_iata, c.arr_name, c.arr_city, c.arr_country, c.arr_lat, c.arr_lon, c.arr_offset,
    c.sched_dep, c.rev_dep, c.act_dep, c.sched_arr, c.rev_arr, c.act_arr,
    c.dep_terminal, c.dep_gate, c.dep_checkin, c.arr_terminal, c.arr_gate, c.baggage, c.aircraft, c.distance_km, now, now, id);
}

/** What changed between the saved flight and the new data. */
export function diff(old: FlightRow, next: Cols, delayThreshold: number): Change[] {
  const out: Change[] = [];
  if (next.status !== old.status && ["Canceled", "Diverted", "CanceledUncertain"].includes(next.status)) out.push({ kind: "status", detail: { from: old.status, to: next.status } });
  const before = delayMinutes(old) ?? 0, after = delayMinutes(next as unknown as FlightRow) ?? 0;
  if (!next.act_dep && after >= delayThreshold && Math.abs(after - before) >= 10) out.push({ kind: "delay", detail: { minutes: after, before, time: depTime(next as unknown as FlightRow) } });
  if (!next.act_dep && before >= delayThreshold && after < delayThreshold && after < before) out.push({ kind: "delay", detail: { minutes: after, before, time: depTime(next as unknown as FlightRow) } });
  if (next.dep_gate && next.dep_gate !== old.dep_gate) out.push({ kind: "gate", detail: { from: old.dep_gate || null, to: next.dep_gate } });
  if (next.dep_terminal && old.dep_terminal && next.dep_terminal !== old.dep_terminal) out.push({ kind: "terminal", detail: { from: old.dep_terminal, to: next.dep_terminal } });
  if (next.baggage && next.baggage !== old.baggage) out.push({ kind: "baggage", detail: { belt: next.baggage } });
  if (next.act_dep && !old.act_dep) out.push({ kind: "departed", detail: { time: next.act_dep } });
  if (next.act_arr && !old.act_arr) out.push({ kind: "arrived", detail: { time: next.act_arr } });
  return out;
}

/** "14:05" at the airport (its UTC offset in minutes). */
export function localClock(ms: number | null, offset: number | null): string {
  if (!ms) return "?";
  const d = new Date(ms + (offset ?? 0) * 60_000);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

const T = {
  en: {
    delay: (f: FlightRow, c: Change) => Number(c.detail.minutes) > 0 ? `Delayed ${c.detail.minutes} min: now leaves ${localClock(Number(c.detail.time), f.dep_offset)} from ${f.dep_iata}.` : `Back on time: leaves ${localClock(Number(c.detail.time), f.dep_offset)} from ${f.dep_iata}.`,
    status: (f: FlightRow, c: Change) => c.detail.to === "Diverted" ? `Diverted. Check with ${f.airline || "the airline"}.` : `Cancelled. Check with ${f.airline || "the airline"} for a new flight.`,
    gate: (f: FlightRow, c: Change) => c.detail.from ? `Gate changed from ${c.detail.from} to ${c.detail.to}.` : `Gate ${c.detail.to}${f.dep_terminal ? `, terminal ${f.dep_terminal}` : ""}.`,
    terminal: (_f: FlightRow, c: Change) => `Terminal changed from ${c.detail.from} to ${c.detail.to}.`,
    baggage: (_f: FlightRow, c: Change) => `Baggage on belt ${c.detail.belt}.`,
    departed: (f: FlightRow, c: Change) => `Departed ${f.dep_iata} at ${localClock(Number(c.detail.time), f.dep_offset)}. Arrives about ${localClock(arrTime(f), f.arr_offset)}.`,
    arrived: (f: FlightRow, c: Change) => `Landed in ${f.arr_city || f.arr_iata} at ${localClock(Number(c.detail.time), f.arr_offset)}.${f.baggage ? ` Baggage belt ${f.baggage}.` : ""}`,
    reminder: (f: FlightRow) => `Tomorrow: ${f.dep_iata} ${localClock(depTime(f), f.dep_offset)} → ${f.arr_iata} ${localClock(arrTime(f), f.arr_offset)}${f.dep_terminal ? `, terminal ${f.dep_terminal}` : ""}.`,
  },
  pt: {
    delay: (f: FlightRow, c: Change) => Number(c.detail.minutes) > 0 ? `Atrasado ${c.detail.minutes} min: parte agora às ${localClock(Number(c.detail.time), f.dep_offset)} de ${f.dep_iata}.` : `De novo a horas: parte às ${localClock(Number(c.detail.time), f.dep_offset)} de ${f.dep_iata}.`,
    status: (f: FlightRow, c: Change) => c.detail.to === "Diverted" ? `Desviado. Confirme com a ${f.airline || "companhia aérea"}.` : `Cancelado. Fale com a ${f.airline || "companhia aérea"} para um novo voo.`,
    gate: (f: FlightRow, c: Change) => c.detail.from ? `Porta mudou de ${c.detail.from} para ${c.detail.to}.` : `Porta ${c.detail.to}${f.dep_terminal ? `, terminal ${f.dep_terminal}` : ""}.`,
    terminal: (_f: FlightRow, c: Change) => `Terminal mudou de ${c.detail.from} para ${c.detail.to}.`,
    baggage: (_f: FlightRow, c: Change) => `Bagagem no tapete ${c.detail.belt}.`,
    departed: (f: FlightRow, c: Change) => `Partiu de ${f.dep_iata} às ${localClock(Number(c.detail.time), f.dep_offset)}. Chega por volta das ${localClock(arrTime(f), f.arr_offset)}.`,
    arrived: (f: FlightRow, c: Change) => `Aterrou em ${f.arr_city || f.arr_iata} às ${localClock(Number(c.detail.time), f.arr_offset)}.${f.baggage ? ` Tapete de bagagem ${f.baggage}.` : ""}`,
    reminder: (f: FlightRow) => `Amanhã: ${f.dep_iata} ${localClock(depTime(f), f.dep_offset)} → ${f.arr_iata} ${localClock(arrTime(f), f.arr_offset)}${f.dep_terminal ? `, terminal ${f.dep_terminal}` : ""}.`,
  },
};

/** The notification for a change, or null when that kind isn't wanted. */
export function noteFor(f: FlightRow, c: Change, lang: "en" | "pt", opts: { notifyGate: boolean; notifyReminder: boolean }) {
  if ((c.kind === "gate" || c.kind === "terminal") && !opts.notifyGate) return null;
  if (c.kind === "reminder" && !opts.notifyReminder) return null;
  const urgent = c.kind === "status" || (c.kind === "delay" && Number(c.detail.minutes) >= 60);
  const tags: Record<Change["kind"], string> = { delay: "hourglass", status: "warning", gate: "door", terminal: "door", baggage: "luggage", departed: "airplane", arrived: "airplane", reminder: "calendar" };
  return {
    title: `${f.number} ${f.dep_iata || "?"} → ${f.arr_iata || "?"}`,
    message: T[lang][c.kind](f, c),
    tags: [tags[c.kind]],
    priority: (urgent ? 5 : c.kind === "departed" || c.kind === "arrived" ? 2 : 4) as 2 | 4 | 5,
  };
}

export function addEvents(db: DB, flightId: string, changes: Change[], at: number) {
  for (const c of changes) db.prepare("INSERT INTO flight_events (flight_id, at, kind, detail) VALUES (?, ?, ?, ?)").run(flightId, at, c.kind, JSON.stringify(c.detail));
}
