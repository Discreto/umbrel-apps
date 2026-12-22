/** Trip pieces used on several screens: the trip card, the Add menu, a booking's icon and time, and the side panel. */
import { ChevronDown, Luggage, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { Field, Section } from "@/components/kit/blocks";
import { Flag } from "@/components/kit/flag";
import { NativeSelect } from "@/components/ui/native-select";
import { api, errorText } from "@/lib/api";
import { notify } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { moneyList } from "@/lib/expenses";
import { plural, regionName, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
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

export function TripCard({ trip }: { trip: Trip }) {
  const { go } = useNav();
  const when = whenText(trip);
  return <button type="button" onClick={() => go(`trip/${trip.id}`)} className="flex w-full flex-col gap-3 rounded-xl bg-card p-4 text-left shadow-border-xs transition-shadow hover:shadow-md">
    <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted">
          {trip.destination.country ? <Flag code={trip.destination.country} name={regionName(trip.destination.country)} size="md" /> : <Luggage className="size-5 text-muted-foreground" />}
        </span>
        <div className="min-w-0">
          <div className="truncate text-lg font-medium" translate={trip.name ? undefined : "no"}>{tripName(trip)}</div>
          <div className="text-sm text-muted-foreground">{tripDates(trip)}</div>
        </div>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        {when && <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", trip.now ? "bg-sky-500/10 text-sky-700 dark:text-sky-400" : "bg-muted text-muted-foreground")}>{when}</span>}
        {trip.needsConfirm > 0 && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium whitespace-nowrap text-amber-700 dark:text-amber-400">{t("Confirm details")}</span>}
      </div>
    </div>
    <div className="flex items-center justify-between gap-3"><Counts counts={trip.counts} />
      {trip.spent.length > 0 && <span className="privacy-sensitive ml-auto truncate text-sm font-medium tabular-nums" translate="no">{moneyList(trip.spent)}</span>}</div>
  </button>;
}

/** "Add" with the kinds: a flight opens the flight dialog, the rest the booking form. */
export function AddMenu({ onFlight, onBooking, label = "Add", size }: { onFlight: () => void; onBooking: (k: Kind) => void; label?: string; size?: "sm" | "default" }) {
  return <DropdownMenu>
    <DropdownMenuTrigger asChild><Button size={size}><Plus />{t(label)}<ChevronDown className="opacity-70" /></Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-48">
      <DropdownMenuItem onSelect={onFlight}><KindGlyph kind="flight" />{t("Flight")}</DropdownMenuItem>
      <DropdownMenuSeparator />
      {KINDS.map((k) => <DropdownMenuItem key={k} onSelect={() => onBooking(k)}><KindGlyph kind={k} />{t(KIND[k].label)}</DropdownMenuItem>)}
    </DropdownMenuContent>
  </DropdownMenu>;
}
const KindGlyph = ({ kind }: { kind: Kind | "flight" }) => { const I = KIND[kind].icon; return <I />; };

/** Side panel: the next trip in short, then the ones after it. */
export function TripsPanel({ onNavigate }: { onNavigate: () => void }) {
  const { go, view, id } = useNav();
  const [list, setList] = useState<Trip[] | null>(null);
  useEffect(() => {
    const load = () => listTrips("upcoming").then(setList, () => setList([]));
    void load();
    window.addEventListener("flights-changed", load);
    return () => window.removeEventListener("flights-changed", load);
  }, []);
  const next = list?.[0];
  return <div className="flex flex-col gap-4">
    <div><div className="text-sm text-muted-foreground">{t("Next trip")}</div>
      <div className="text-2xl font-medium">{next ? whenText(next) : list ? t("None planned") : "…"}</div></div>
    <div className="flex flex-col gap-1">
      {(list ?? []).map((trip) => <button key={trip.id} type="button" onClick={() => { go(`trip/${trip.id}`); onNavigate(); }}
        className={cn("flex flex-col gap-0.5 rounded-lg px-3 py-2 text-left hover:bg-accent", view === "trip" && id === trip.id && "bg-accent")}>
        <div className="flex items-center gap-2 text-sm font-medium">
          {trip.destination.country && <Flag code={trip.destination.country} name={regionName(trip.destination.country)} size="sm" />}
          <span className="truncate" translate={trip.name ? undefined : "no"}>{tripName(trip)}</span>
        </div>
        <div className="text-xs text-muted-foreground">{tripDates(trip)} · {plural(Object.values(trip.counts).reduce((a, b) => a + b, 0), "{n} booking", "{n} bookings")}</div>
      </button>)}
    </div>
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
