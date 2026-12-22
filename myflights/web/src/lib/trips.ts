/** MyTrips on the client: trips, bookings that aren't flights, their kinds, and API calls. */
import { BedDouble, Bus, CarFront, MapPin, Plane, Ship, Ticket, TrainFront, UtensilsCrossed, type LucideIcon } from "lucide-react";
import { api } from "./api";
import { dateText, dayShort, monthShort, t } from "./i18n";
import type { Expense, Money } from "./expenses";
import type { Flight } from "./flights";

export type Kind = "hotel" | "car" | "train" | "bus" | "ferry" | "restaurant" | "activity" | "other";
export const KINDS: Kind[] = ["hotel", "car", "train", "bus", "ferry", "restaurant", "activity", "other"];

export interface Moment { at: number; tz: string; offset: number | null; place: string; address: string; city: string; country: string }
export interface Booking {
  id: string; tripId: string | null; kind: Kind; title: string; provider: string; ref: string; start: Moment; end: Moment | null;
  details: string; note: string; notify: boolean; source: string; needsConfirm: boolean; sourceEmail: string | null; over: boolean;
}
export interface Trip {
  id: string; name: string; note: string; destination: { city: string; country: string }; start: number; end: number;
  startOffset: number | null; endOffset: number | null; counts: Record<string, number>; spent: Money[]; needsConfirm: number; over: boolean; now: boolean;
}
export type TripItem = { type: "flight"; start: number; flight: Flight } | { type: "booking"; start: number; booking: Booking };

/** Each kind: icon, name, and what its start, end and places are called in the form and on the timeline. */
export const KIND: Record<Kind | "flight", { icon: LucideIcon; label: string; short?: string; title: string; start: string; end: string; from?: string; to?: string; details: string; times: [string, string] }> = {
  flight: { icon: Plane, label: "Flight", title: "", start: "Departs", end: "Arrives", details: "", times: ["", ""] },
  hotel: { icon: BedDouble, label: "Hotel", title: "Hotel", start: "Check-in", end: "Check-out", details: "Room", times: ["15:00", "11:00"] },
  car: { icon: CarFront, label: "Car rental", short: "Car", title: "Rental company", start: "Pick-up", end: "Drop-off", from: "Pick-up place", to: "Drop-off place", details: "Car", times: ["10:00", "10:00"] },
  train: { icon: TrainFront, label: "Train", title: "Train", start: "Departs", end: "Arrives", from: "From (station)", to: "To (station)", details: "Coach and seat", times: ["09:00", "12:00"] },
  bus: { icon: Bus, label: "Bus", title: "Bus", start: "Departs", end: "Arrives", from: "From (stop)", to: "To (stop)", details: "Seat", times: ["09:00", "12:00"] },
  ferry: { icon: Ship, label: "Ferry", title: "Ferry", start: "Departs", end: "Arrives", from: "From (port)", to: "To (port)", details: "Cabin or seat", times: ["09:00", "12:00"] },
  restaurant: { icon: UtensilsCrossed, label: "Restaurant", title: "Restaurant", start: "Table at", end: "Until", details: "Table for", times: ["20:00", ""] },
  activity: { icon: Ticket, label: "Activity", title: "Activity", start: "Starts", end: "Ends", details: "Tickets", times: ["10:00", ""] },
  other: { icon: MapPin, label: "Other", title: "Name", start: "Starts", end: "Ends", details: "Details", times: ["10:00", ""] },
};
/** Trains, buses, ferries and cars go from one place to another. */
export const moves = (k: Kind) => k === "train" || k === "bus" || k === "ferry" || k === "car";

export const listTrips = (scope: "upcoming" | "past" = "upcoming") => api<{ trips: Trip[] }>("GET", `/api/trips?scope=${scope}`).then((r) => r.trips);
export const getTrip = (id: string) => api<{ trip: Trip; items: TripItem[]; expenses: Expense[]; currency: string }>("GET", `/api/trips/${encodeURIComponent(id)}`);

/** What a trip is called: its own name, else where it goes. */
export const tripName = (trip: Pick<Trip, "name" | "destination">) => trip.name || trip.destination.city || t("Trip");

const shifted = (ms: number, offset: number | null) => new Date(ms + (offset ?? -new Date(ms).getTimezoneOffset()) * 60_000);
/** "2030-06-01" in that place's own time. */
export const localDay = (ms: number, offset: number | null) => shifted(ms, offset).toISOString().slice(0, 10);
/** "1–15 Jun 2030", "28 May – 3 Jun 2030", "28 Dec 2030 – 3 Jan 2031". */
export function tripDates(trip: Pick<Trip, "start" | "end" | "startOffset" | "endOffset">): string {
  const a = localDay(trip.start, trip.startOffset), b = localDay(trip.end, trip.endOffset);
  if (a === b) return dateText(a);
  if (a.slice(0, 4) !== b.slice(0, 4)) return `${dateText(a)} – ${dateText(b)}`;
  if (a.slice(0, 7) !== b.slice(0, 7)) return `${dateText(a, false)} – ${dateText(b)}`;
  return `${+a.slice(8, 10)}–${dateText(b)}`;
}
/** "Sat 1 Jun" for a YYYY-MM-DD day. */
export const dayHeading = (day: string, year = false) => {
  const d = new Date(`${day}T12:00:00Z`);
  return `${dayShort(d.getUTCDay())} ${d.getUTCDate()} ${monthShort(d.getUTCMonth())}${year ? ` ${d.getUTCFullYear()}` : ""}`;
};
/** Days from now until a moment, for "in 12 days". */
export const daysUntil = (ms: number, now = Date.now()) => Math.ceil((ms - now) / 86400e3);

/** Time zones the browser knows, and this device's own. */
export const zones = (): string[] => { try { return Intl.supportedValuesOf("timeZone"); } catch { return ["UTC"]; } };
export const deviceZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; } };
/** "UTC+1" for a zone on a date. */
export function zoneLabel(tz: string, date = new Date()): string {
  try {
    const name = new Intl.DateTimeFormat("en-GB", { timeZone: tz, timeZoneName: "shortOffset" }).formatToParts(date).find((p) => p.type === "timeZoneName")?.value ?? "";
    return name.replace("GMT", "UTC") || "UTC";
  } catch { return ""; }
}
