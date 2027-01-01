/** What of a trip is kept on a device: what you need on the way. Costs, e-mails, covers and the history of changes stay on the Umbrel. */
type Item = { type: "flight"; start: number; flight: object } | { type: "booking"; start: number; booking: object };
export interface SlimTrip { id: string; name: string; note: string; destination: { city: string; country: string }; start: number; end: number; startOffset: number | null; endOffset: number | null }

export function slimTrip<I extends Item>(r: { trip: SlimTrip; items: I[] }): { trip: SlimTrip; items: I[] } {
  const { id, name, note, destination, start, end, startOffset, endOffset } = r.trip;
  return {
    trip: { id, name, note, destination, start, end, startOffset, endOffset },
    items: r.items.map((i) => (i.type === "flight" ? { ...i, flight: { ...i.flight, sourceEmail: null, events: [], lastError: "" } } : { ...i, booking: { ...i.booking, sourceEmail: null } })),
  };
}
