/** Trip pieces used on several screens: a kind's icon, when a trip starts, what is in it, and moving something to another trip. */
import { Luggage } from "lucide-react";
import { useEffect, useState } from "react";
import { Field, Section } from "@/components/kit/blocks";
import { NativeSelect } from "@/components/ui/native-select";
import { api, errorText } from "@/lib/api";
import { notify } from "@/lib/toast";
import { t } from "@/lib/i18n";
import { daysUntil, KIND, KINDS, listTrips, tripDates, tripName, type Kind, type Trip } from "@/lib/trips";
import { cn } from "@/lib/utils";

/** A kind's icon in a small tile, the same everywhere. */
export function KindIcon({ kind, className }: { kind: Kind | "flight"; className?: string }) {
  const I = KIND[kind].icon;
  return <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground", className)}><I className="size-4" /></span>;
}

/** "Now", "Tomorrow", "In 12 days" for a trip that hasn't ended. */
export function whenText(trip: Pick<Trip, "start" | "end" | "now" | "over">): string {
  if (trip.over) return "";
  if (trip.now || trip.start <= Date.now()) return t("Now");
  const d = daysUntil(trip.start);
  return d <= 1 ? t("Tomorrow") : t("In {n} days", { n: d });
}

/** What's in a trip: one icon per kind with its count. */
export function Counts({ counts, className }: { counts: Record<string, number>; className?: string }) {
  const order: (Kind | "flight")[] = ["flight", ...KINDS];
  return <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground", className)}>
    {order.filter((k) => counts[k]).map((k) => { const I = KIND[k].icon; return <span key={k} className="flex items-center gap-1 whitespace-nowrap" title={t(KIND[k].label)}><I className="size-3.5" />{counts[k]}</span>; })}
  </div>;
}

/** "In trip": the trips to move a flight or booking to, or a new trip of its own. Tells the page the trip it's in. */
export function MoveToTrip({ type, id, tripId, onMoved, onTrip }: { type: "flights" | "bookings"; id: string; tripId: string | null; onMoved: () => void; onTrip?: (trip: Trip | undefined) => void }) {
  const [trips, setTrips] = useState<Trip[]>([]);
  const load = () => Promise.all([listTrips("upcoming"), listTrips("past")]).then(([u, p]) => setTrips([...u, ...p]), () => setTrips([]));
  useEffect(() => { void load(); }, [tripId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onTrip?.(trips.find((x) => x.id === tripId)); }, [trips, tripId]); // eslint-disable-line react-hooks/exhaustive-deps
  const move = async (to: string) => {
    try { await api("PUT", `/api/${type}/${encodeURIComponent(id)}/trip`, { tripId: to }); notify(t("Moved")); window.dispatchEvent(new Event("flights-changed")); onMoved(); }
    catch (e) { notify(errorText(e), true); }
  };
  return <Section title={<><Luggage className="size-4" />{t("Trip")}</>} description={t("Bookings close in time and place are put in the same trip. Move this one if it belongs elsewhere.")}>
    <Field label={t("In trip")}>
      <NativeSelect value={tripId ?? ""} onChange={(e) => void move(e.target.value)}>
        {!tripId && <option value="">–</option>}
        {trips.map((x) => <option key={x.id} value={x.id}>{tripName(x)} · {tripDates(x)}</option>)}
        <option value="new">{t("A new trip of its own")}</option>
      </NativeSelect>
    </Field>
  </Section>;
}
