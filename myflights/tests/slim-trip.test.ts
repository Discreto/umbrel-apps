import { expect, it } from "vitest";
import { slimTrip } from "../web/src/lib/slim-trip.js";

it("keeps on a device only what you need on the way: no costs, e-mails, covers or history", () => {
  const trip = { id: "t", name: "Rome", note: "n", destination: { city: "Rome", country: "IT" }, start: 1, end: 2, startOffset: 60, endOffset: 60, spent: [{ amount: 100, currency: "EUR" }], cover: "c", credit: { author: "a" } };
  const r = { trip, currency: "EUR", expenses: [{ description: "private", amount: 1 }], items: [
    { type: "flight" as const, start: 1, flight: { number: "TP1", bookingRef: "ABC", sourceEmail: "mail1", events: [{ at: 1 }], lastError: "x" } },
    { type: "booking" as const, start: 2, booking: { title: "Hotel", ref: "H1", note: "late", sourceEmail: "mail2" } }] };
  const s = slimTrip(r);
  expect(Object.keys(s).sort()).toEqual(["items", "trip"]);
  expect(Object.keys(s.trip).sort()).toEqual(["destination", "end", "endOffset", "id", "name", "note", "start", "startOffset"]);
  expect(s.items[0]).toMatchObject({ flight: { number: "TP1", bookingRef: "ABC", sourceEmail: null, events: [] } });
  expect(s.items[1]).toMatchObject({ booking: { ref: "H1", note: "late", sourceEmail: null } });
});
