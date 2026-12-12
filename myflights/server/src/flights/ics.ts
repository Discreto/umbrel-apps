/**
 * A person's flights as an iCalendar (RFC 5545) feed, for Google Calendar, Apple Calendar or Outlook to
 * subscribe to. Times are in UTC (the calendar shows them in its own time zone); airport times are written
 * in the description too. Seat, booking reference and notes are left out: the feed address is the only key
 * to it, and a booking reference with a surname is enough to change a booking.
 */
import { arrTime, delayMinutes, depTime, localClock, type FlightRow } from "./store.js";

/** Escape a TEXT value [RFC 5545 3.3.11]; control characters (CR/LF included) can't break out of a line. */
export function icsText(s: string): string {
  return s.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
}

/** Fold a content line at 75 octets, never inside a UTF-8 character [RFC 5545 3.1]. */
export function fold(line: string): string {
  const out: string[] = [];
  let cur = "", size = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch, "utf8");
    if (size + n > (out.length ? 74 : 75)) { out.push(cur); cur = ""; size = 0; }
    cur += ch; size += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

const L = {
  en: { cancelled: "Cancelled", diverted: "Diverted", departs: "Departs", arrives: "Arrives", local: "local time", terminal: "terminal", gate: "gate", checkIn: "check-in", belt: "baggage belt", seat: "seat", delayed: (n: number) => `Delayed ${n} min`, aircraft: "Aircraft", open: "Open in MyFlights" },
  pt: { cancelled: "Cancelado", diverted: "Desviado", departs: "Parte", arrives: "Chega", local: "hora local", terminal: "terminal", gate: "porta", checkIn: "check-in", belt: "tapete de bagagem", seat: "lugar", delayed: (n: number) => `Atrasado ${n} min`, aircraft: "Avião", open: "Abrir no MyFlights" },
};

/** One flight as a calendar event, the same for the iCalendar feed and Google Calendar. */
export interface FlightEvent {
  id: string; summary: string; location: string; description: string; cancelled: boolean;
  /** UTC instants, or null when no time is known (then `date` is an all-day event, YYYY-MM-DD) */
  start: number | null; end: number | null; date: string | null; updated: number;
}

export function flightEvent(f: FlightRow, lang: "en" | "pt", appUrl: string): FlightEvent | null {
  const l = L[lang];
  const start = depTime(f), end = arrTime(f);
  const cancelled = f.status === "Canceled" || f.status === "CanceledUncertain";
  const route = `${f.dep_city || f.dep_iata || "?"} → ${f.arr_city || f.arr_iata || "?"}`;
  const prefix = cancelled ? `${l.cancelled}: ` : f.status === "Diverted" ? `${l.diverted}: ` : "";
  const delay = delayMinutes(f);
  const side = (what: string, t: number | null, offset: number | null, iata: string, name: string, extra: [string, string][]) =>
    `${what} ${iata || "?"}${t ? ` ${localClock(t, offset)} (${l.local})` : ""}${name ? ` · ${name}` : ""}${extra.filter(([, v]) => v).map(([k, v]) => `, ${k} ${v}`).join("")}`;
  const description = [
    [f.airline, f.number].filter(Boolean).join(" "),
    side(l.departs, start, f.dep_offset, f.dep_iata, f.dep_name, [[l.terminal, f.dep_terminal], [l.gate, f.dep_gate], [l.checkIn, f.dep_checkin]]),
    side(l.arrives, end, f.arr_offset, f.arr_iata, f.arr_name, [[l.terminal, f.arr_terminal], [l.belt, f.baggage]]),
    ...(delay && delay >= 5 && !cancelled && !f.act_dep ? [l.delayed(delay)] : []),
    ...(f.aircraft ? [`${l.aircraft}: ${f.aircraft}`] : []),
    ...(appUrl ? [`${l.open}: ${appUrl}/#flight/${f.id}`] : []),
  ].filter(Boolean).join("\n");
  let date: string | null = null;
  if (!start) {
    // no time known (e.g. added by hand without one): an all-day event on the flight's date (YYYY-MM-DD, checked on input)
    const day = Date.parse(`${f.flight_date}T00:00:00Z`);
    if (!Number.isFinite(day)) return null;
    date = new Date(day).toISOString().slice(0, 10);
  }
  return {
    id: f.id, summary: `✈ ${prefix}${f.number} ${route}`, description, cancelled,
    location: f.dep_name ? `${f.dep_name}${f.dep_iata ? ` (${f.dep_iata})` : ""}` : f.dep_iata,
    start: start ?? null, end: start && end && end > start ? end : null, date, updated: f.updated_at,
  };
}

/** The day after YYYY-MM-DD (the end of an all-day event is exclusive). */
export const nextDay = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + 86400e3).toISOString().slice(0, 10);

function event(f: FlightRow, lang: "en" | "pt", now: number, appUrl: string): string[] | null {
  const e = flightEvent(f, lang, appUrl);
  if (!e) return null;
  const lines = ["BEGIN:VEVENT", `UID:${e.id}@myflights`, `DTSTAMP:${stamp(now)}`, `LAST-MODIFIED:${stamp(e.updated)}`];
  if (e.start) {
    lines.push(`DTSTART:${stamp(e.start)}`);
    if (e.end) lines.push(`DTEND:${stamp(e.end)}`);
  } else if (e.date) lines.push(`DTSTART;VALUE=DATE:${e.date.replace(/-/g, "")}`, `DTEND;VALUE=DATE:${nextDay(e.date).replace(/-/g, "")}`);
  lines.push(
    `SUMMARY:${icsText(e.summary)}`,
    `LOCATION:${icsText(e.location)}`,
    `DESCRIPTION:${icsText(e.description)}`,
    `STATUS:${e.cancelled ? "CANCELLED" : "CONFIRMED"}`,
    "TRANSP:OPAQUE",
    "END:VEVENT",
  );
  return lines;
}

/** The whole calendar. `appUrl` is the public address (https://…) for a link back to each flight, or "". */
export function flightsCalendar(flights: FlightRow[], lang: "en" | "pt", now: number, appUrl = ""): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//MyFlights//Umbrel//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:MyFlights",
    `X-WR-CALDESC:${icsText(lang === "pt" ? "Os seus voos no MyFlights" : "Your flights in MyFlights")}`,
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];
  for (const f of flights) { const e = event(f, lang, now, appUrl); if (e) lines.push(...e); }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
