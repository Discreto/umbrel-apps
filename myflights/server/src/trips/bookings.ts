/**
 * Bookings that aren't flights: hotel, car rental, train, bus, ferry, restaurant, activity, other. Each has a start
 * (check-in, pick-up, departure, table…) and maybe an end (check-out, drop-off, arrival), each a moment with its own
 * time zone, place, address, city and country. Times are kept in UTC with the IANA time zone they were entered in,
 * so they show in local time wherever the person is when they look.
 */
import { z } from "zod";
import { zoneOffset } from "../flights/aerodatabox.js";

export const KINDS = ["hotel", "car", "train", "bus", "ferry", "restaurant", "activity", "other"] as const;
export type Kind = (typeof KINDS)[number];

export interface BookingRow {
  id: string; owner_id: string; trip_id: string | null; kind: Kind; title: string; provider: string; ref: string;
  start_at: number; start_tz: string; start_place: string; start_address: string; start_city: string; start_country: string;
  end_at: number | null; end_tz: string | null; end_place: string; end_address: string; end_city: string; end_country: string;
  details: string; note: string; notify: number; reminded: number; source: string; needs_confirm: number; email_import_id: string | null;
  created_at: number; updated_at: number;
}

/** A time zone this server knows (IANA name, or UTC). */
export function validZone(tz: string): boolean {
  if (tz.length > 64 || !/^(?:UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){1,2})$/.test(tz)) return false;
  try { new Intl.DateTimeFormat("en-GB", { timeZone: tz }); return true; } catch { return false; }
}

/** The UTC moment of a local date and time in a time zone (checked twice, so a time next to a DST change is right). */
export function localToUtc(date: string, time: string, tz: string): number | null {
  const naive = Date.parse(`${date}T${time}:00Z`);
  if (!Number.isFinite(naive)) return null;
  const first = zoneOffset(tz, naive);
  if (first === null) return null;
  const at = naive - first * 60_000;
  const second = zoneOffset(tz, at);
  return second !== null && second !== first ? naive - second * 60_000 : at;
}

/** Plain text: no markup and no control characters (the same rule as the flight fields). */
export const plain = (max: number) => z.string().trim().max(max).regex(/^[^<>\u0000-\u0008\u000b-\u001f]*$/, "Use plain text.");
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the date as YYYY-MM-DD.").refine((d) => Number.isFinite(Date.parse(d)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d && d >= "1990-01-01" && d <= "2100-12-31", "That date doesn't exist.");
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Times are like 14:05.");
const zoneSchema = z.string().refine(validZone, "Pick a time zone from the list.");
const country = z.string().trim().toUpperCase().regex(/^([A-Z]{2})?$/, "Countries are 2-letter codes like PT or NL.").default("");

const momentSchema = z.object({
  date: dateSchema, time: timeSchema, tz: zoneSchema,
  place: plain(120).default(""), address: plain(200).default(""), city: plain(80).default(""), country,
}).strict();

export const bookingSchema = z.object({
  kind: z.enum(KINDS),
  title: plain(120).min(1, "Give it a name."),
  provider: plain(80).default(""),
  ref: plain(40).default(""),
  start: momentSchema,
  end: momentSchema.nullable().default(null),
  details: plain(300).default(""),
  note: plain(1000).default(""),
}).strict();
export type BookingInput = z.infer<typeof bookingSchema>;

/** The columns for a booking from checked input; throws a message when the end is before the start. */
export function bookingColumns(b: BookingInput): { cols: Record<string, string | number | null> } | { error: string } {
  const start = localToUtc(b.start.date, b.start.time, b.start.tz);
  const end = b.end ? localToUtc(b.end.date, b.end.time, b.end.tz) : null;
  if (start === null || (b.end && end === null)) return { error: "That date or time doesn't exist in that time zone." };
  if (end !== null && end < start) return { error: "The end must be after the start." };
  return {
    cols: {
      kind: b.kind, title: b.title, provider: b.provider, ref: b.ref,
      start_at: start, start_tz: b.start.tz, start_place: b.start.place, start_address: b.start.address, start_city: b.start.city, start_country: b.start.country,
      end_at: end, end_tz: b.end?.tz ?? null, end_place: b.end?.place ?? "", end_address: b.end?.address ?? "", end_city: b.end?.city ?? "", end_country: b.end?.country ?? "",
      details: b.details, note: b.note,
    },
  };
}

/** Column names bookingColumns returns, in a fixed order (never from input). */
export const BOOKING_COLUMNS = ["kind", "title", "provider", "ref", "start_at", "start_tz", "start_place", "start_address", "start_city", "start_country",
  "end_at", "end_tz", "end_place", "end_address", "end_city", "end_country", "details", "note"] as const;

/** Over: a day after it ends (or starts, without an end). */
export const bookingOver = (b: Pick<BookingRow, "start_at" | "end_at">, now = Date.now()) => (b.end_at ?? b.start_at) < now - 24 * 3600e3;

export function bookingView(b: BookingRow, now = Date.now()) {
  const moment = (at: number, tz: string, p: { place: string; address: string; city: string; country: string }) => ({ at, tz, offset: zoneOffset(tz, at), ...p });
  return {
    id: b.id, tripId: b.trip_id, kind: b.kind, title: b.title, provider: b.provider, ref: b.ref,
    start: moment(b.start_at, b.start_tz, { place: b.start_place, address: b.start_address, city: b.start_city, country: b.start_country }),
    end: b.end_at !== null && b.end_tz ? moment(b.end_at, b.end_tz, { place: b.end_place, address: b.end_address, city: b.end_city, country: b.end_country }) : null,
    details: b.details, note: b.note, notify: !!b.notify, source: b.source, needsConfirm: !!b.needs_confirm, sourceEmail: b.email_import_id,
    over: bookingOver(b, now),
  };
}
