/**
 * The day-before reminder for bookings that aren't flights (ntfy, in the person's language): check-in at a hotel,
 * picking up a car (and returning it), a train, bus or ferry leaving, a table, an activity. Sent once each
 * (bookings.reminded: 1 = the start, 2 = a car's return), only when the booking's reminders and the person's
 * "reminder the day before" are on. Nothing is called but ntfy.
 */
import type { DB } from "../db.js";
import { readSettings } from "../settings.js";
import { localClock } from "../flights/store.js";
import { sendNote, type NotifyFetch } from "../flights/notify.js";
import { zoneOffset } from "../flights/aerodatabox.js";
import type { BookingRow, Kind } from "./bookings.js";

const H = 3600e3;
const TAGS: Record<Kind, string> = { hotel: "hotel", car: "red_car", train: "train", bus: "bus", ferry: "ferry", restaurant: "fork_and_knife", activity: "ticket", other: "calendar" };

const at = (b: BookingRow, edge: "start" | "end") => {
  const ms = edge === "start" ? b.start_at : b.end_at!;
  return localClock(ms, zoneOffset(edge === "start" ? b.start_tz : b.end_tz ?? b.start_tz, ms));
};
const where = (b: BookingRow, edge: "start" | "end") => (edge === "start" ? b.start_place || b.start_city : b.end_place || b.end_city || b.start_place);

const T = {
  en: {
    hotel: (b: BookingRow) => `Tomorrow: check-in at ${b.title} from ${at(b, "start")}${b.start_city ? `, ${b.start_city}` : ""}.`,
    car: (b: BookingRow) => `Tomorrow: pick up your car${b.provider || b.title ? ` at ${b.provider || b.title}` : ""}${where(b, "start") ? `, ${where(b, "start")}` : ""}, at ${at(b, "start")}.`,
    carReturn: (b: BookingRow) => `Tomorrow: return your car${where(b, "end") ? ` to ${where(b, "end")}` : ""} by ${at(b, "end")}.`,
    leaves: (b: BookingRow) => `Tomorrow: ${b.title} leaves${where(b, "start") ? ` ${where(b, "start")}` : ""} at ${at(b, "start")}${where(b, "end") ? `, to ${where(b, "end")}` : ""}.`,
    restaurant: (b: BookingRow) => `Tomorrow: table at ${b.title} at ${at(b, "start")}.`,
    other: (b: BookingRow) => `Tomorrow: ${b.title} at ${at(b, "start")}${where(b, "start") ? `, ${where(b, "start")}` : ""}.`,
    ref: "Booking",
  },
  pt: {
    hotel: (b: BookingRow) => `Amanhã: check-in em ${b.title} a partir das ${at(b, "start")}${b.start_city ? `, ${b.start_city}` : ""}.`,
    car: (b: BookingRow) => `Amanhã: levante o carro${b.provider || b.title ? ` na ${b.provider || b.title}` : ""}${where(b, "start") ? `, ${where(b, "start")}` : ""}, às ${at(b, "start")}.`,
    carReturn: (b: BookingRow) => `Amanhã: devolva o carro${where(b, "end") ? ` em ${where(b, "end")}` : ""} até às ${at(b, "end")}.`,
    leaves: (b: BookingRow) => `Amanhã: ${b.title} parte${where(b, "start") ? ` de ${where(b, "start")}` : ""} às ${at(b, "start")}${where(b, "end") ? `, para ${where(b, "end")}` : ""}.`,
    restaurant: (b: BookingRow) => `Amanhã: mesa em ${b.title} às ${at(b, "start")}.`,
    other: (b: BookingRow) => `Amanhã: ${b.title} às ${at(b, "start")}${where(b, "start") ? `, ${where(b, "start")}` : ""}.`,
    ref: "Reserva",
  },
};

/** The notification for a booking's start (or a car's return). */
export function bookingNote(b: BookingRow, edge: "start" | "end", lang: "en" | "pt") {
  const l = T[lang];
  const message = edge === "end" ? l.carReturn(b)
    : b.kind === "hotel" ? l.hotel(b) : b.kind === "car" ? l.car(b)
    : b.kind === "train" || b.kind === "bus" || b.kind === "ferry" ? l.leaves(b) : b.kind === "restaurant" ? l.restaurant(b) : l.other(b);
  return { title: b.title.slice(0, 80), message: b.ref ? `${message}\n${l.ref}: ${b.ref}` : message, tags: [TAGS[b.kind]], priority: 4 as const };
}

/** Sends the reminders that are due (20 to 26 hours ahead). */
export async function bookingReminders(db: DB, settingsKey: Buffer, now: number, notifyFetch?: NotifyFetch): Promise<number> {
  let sent = 0;
  const due = db.prepare(`SELECT * FROM bookings WHERE notify = 1 AND (
      ((reminded & 1) = 0 AND start_at BETWEEN ? AND ?) OR (kind = 'car' AND (reminded & 2) = 0 AND end_at BETWEEN ? AND ?))`)
    .all(now + 20 * H, now + 26 * H, now + 20 * H, now + 26 * H) as unknown as BookingRow[];
  const inWindow = (ms: number | null) => ms !== null && ms >= now + 20 * H && ms <= now + 26 * H;
  for (const b of due) {
    const s = readSettings(db, b.owner_id);
    const edges = [...((b.reminded & 1) === 0 && inWindow(b.start_at) ? ["start" as const] : []), ...(b.kind === "car" && (b.reminded & 2) === 0 && inWindow(b.end_at) ? ["end" as const] : [])];
    // marked first: a reminder that can't be sent isn't tried every 5 minutes
    db.prepare("UPDATE bookings SET reminded = reminded | ? WHERE id = ?").run(edges.reduce((m, e) => m | (e === "start" ? 1 : 2), 0), b.id);
    if (!s.notifyReminder || !s.ntfyTopic) continue;
    for (const edge of edges) if (await sendNote(db, settingsKey, b.owner_id, bookingNote(b, edge, s.lang), notifyFetch).catch(() => false)) sent++;
  }
  return sent;
}
