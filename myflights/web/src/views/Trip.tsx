/** One trip: everything in it day by day (flights with their live status, check-ins and check-outs, pick-ups,
 *  trains, tables…), Add, rename and delete. */
import { ArrowRight, Pencil, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { AddFlight } from "@/components/add-flight";
import { BookingForm } from "@/components/booking-form";
import { Expenses } from "@/components/expenses";
import { StatusPill } from "@/components/flight-bits";
import { ConfirmButton, ErrorText, Field, FormPanel, Loading, PageHeader } from "@/components/kit/blocks";
import { Flag } from "@/components/kit/flag";
import { AddMenu, Counts, KindIcon, whenText } from "@/components/trip-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, errorText } from "@/lib/api";
import { useCrumbs } from "@/lib/crumbs";
import { clock, flightsChanged, when, type Flight } from "@/lib/flights";
import { regionName, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";
import { dayHeading, getTrip, KIND, localDay, moves, tripDates, tripName, type Booking, type Kind, type Trip, type TripItem } from "@/lib/trips";
import { cn } from "@/lib/utils";

/** One line of the timeline: a flight, or a booking's start or end (a hotel's check-out, a car's drop-off). */
type Entry = { day: string; at: number; offset: number | null } & ({ type: "flight"; flight: Flight } | { type: "booking"; edge: "start" | "end"; booking: Booking });

function entries(items: TripItem[]): Entry[] {
  const out: Entry[] = [];
  for (const i of items) {
    if (i.type === "flight") { const at = when(i.flight.dep) ?? i.start; out.push({ type: "flight", flight: i.flight, at, offset: i.flight.dep.offset, day: localDay(at, i.flight.dep.offset) }); continue; }
    const b = i.booking;
    out.push({ type: "booking", edge: "start", booking: b, at: b.start.at, offset: b.start.offset, day: localDay(b.start.at, b.start.offset) });
    // a stay or a rental shows again on the day it ends
    if (b.end && (b.kind === "hotel" || b.kind === "car") && localDay(b.end.at, b.end.offset) !== localDay(b.start.at, b.start.offset))
      out.push({ type: "booking", edge: "end", booking: b, at: b.end.at, offset: b.end.offset, day: localDay(b.end.at, b.end.offset) });
  }
  return out.sort((a, b) => a.at - b.at);
}

const join = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(", ");

function Row({ e }: { e: Entry }) {
  const { go } = useNav();
  if (e.type === "flight") {
    const f = e.flight;
    return <button type="button" onClick={() => go(`flight/${f.id}`)} className="flex w-full items-start gap-3 rounded-lg px-2 py-2.5 text-left hover:bg-accent">
      <span className="w-12 shrink-0 pt-1.5 text-sm font-medium tabular-nums">{clock(e.at, e.offset)}</span>
      <KindIcon kind="flight" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 font-medium" translate="no">{f.number}<span className="text-muted-foreground">·</span>{f.dep.iata || "?"}<ArrowRight className="size-3.5 text-muted-foreground" />{f.arr.iata || "?"}</div>
        <div className="line-clamp-2 text-sm text-muted-foreground">
          <span translate="no">{[f.dep.city || f.dep.name, f.arr.city || f.arr.name].filter(Boolean).join(" → ")}</span>
          {when(f.arr) ? <>{f.dep.city || f.arr.city ? " · " : ""}{t("arrives {x}", { x: clock(when(f.arr), f.arr.offset) })}</> : null}
          {f.dep.gate ? <> · {t("Gate {x}", { x: f.dep.gate })}</> : null}
        </div>
      </div>
      <StatusPill f={f} className="mt-1" />
    </button>;
  }
  const b = e.booking, m = KIND[b.kind];
  const sub = e.edge === "end"
    ? (b.kind === "hotel" ? t("Check-out") : join(t("Drop-off"), b.end?.place))
    : b.kind === "hotel" ? join(t("Check-in"), b.start.address, b.start.city)
    : b.kind === "car" ? join(t("Pick-up"), b.start.place, b.start.city)
    : moves(b.kind) ? join([b.start.place, b.end?.place].filter(Boolean).join(" → "), b.end ? t("arrives {x}", { x: clock(b.end.at, b.end.offset) }) : "")
    : join(b.start.address, b.start.city, b.details);
  return <button type="button" onClick={() => go(`booking/${b.id}`)} className="flex w-full items-start gap-3 rounded-lg px-2 py-2.5 text-left hover:bg-accent">
    <span className="w-12 shrink-0 pt-1.5 text-sm font-medium tabular-nums">{clock(e.at, e.offset)}</span>
    <KindIcon kind={b.kind} className={e.edge === "end" ? "opacity-60" : undefined} />
    <div className="min-w-0 flex-1">
      <div className="truncate font-medium" translate="no">{b.title}</div>
      <div className="line-clamp-2 text-sm text-muted-foreground">{sub || t(m.label)}</div>
    </div>
    {b.needsConfirm && e.edge === "start" && <span className="mt-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium whitespace-nowrap text-amber-700 dark:text-amber-400">{t("Confirm details")}</span>}
  </button>;
}

function Rename({ trip, onClose, onSaved }: { trip: Trip; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(trip.name), [error, setError] = useState("");
  const save = async () => {
    try { await api("PATCH", `/api/trips/${encodeURIComponent(trip.id)}`, { name: name.trim() }); notify(t("Saved")); flightsChanged(); onSaved(); }
    catch (e) { setError(errorText(e)); }
  };
  return <FormPanel title={<><Pencil className="size-4" />{t("Rename trip")}</>} onClose={onClose}
    description={t("Leave it empty to name the trip after where it goes ({x}).", { x: trip.destination.city || t("Trip") })}
    footer={<><Button onClick={() => void save()}>{t("Save")}</Button><Button variant="ghost" onClick={onClose}>{t("Cancel")}</Button></>}>
    <Field label={t("Name")}><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={trip.destination.city} autoFocus /></Field>
    <ErrorText msg={error} />
  </FormPanel>;
}

export default function TripView({ id }: { id: string }) {
  const { go } = useNav();
  const [data, setData] = useState<Awaited<ReturnType<typeof getTrip>> | null>(null);
  const [keySet, setKeySet] = useState<boolean | null>(null);
  const [adding, setAdding] = useState<Kind | "flight" | null>(null), [renaming, setRenaming] = useState(false);
  const load = () => getTrip(id).then(setData, () => go("trips"));
  useEffect(() => {
    void load();
    api<{ keySet: boolean }>("GET", "/api/settings/flights").then((s) => setKeySet(s.keySet), () => setKeySet(false));
    window.addEventListener("flights-changed", load);
    return () => window.removeEventListener("flights-changed", load);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const trip = data?.trip;
  useCrumbs(trip ? [...(trip.over ? [{ label: t("Past trips"), onClick: () => go("past-trips") }] : []), { label: <span translate={trip.name ? undefined : "no"}>{tripName(trip)}</span> }] : undefined, [trip?.id, trip?.name, trip?.over]);
  if (!data || !trip) return <Loading />;

  const list = entries(data.items);
  const days = [...new Set(list.map((e) => e.day))];
  const lastZone = [...data.items].reverse().find((i): i is Extract<TripItem, { type: "booking" }> => i.type === "booking")?.booking.start.tz;
  const firstDay = localDay(trip.start, trip.startOffset);
  const when = whenText(trip);
  return <>
    <PageHeader
      title={<span className="flex flex-wrap items-center gap-3">
        {trip.destination.country && <Flag code={trip.destination.country} name={regionName(trip.destination.country)} size="lg" />}
        <span translate={trip.name ? undefined : "no"}>{tripName(trip)}</span>
        {when && <span className={cn("rounded-full px-2.5 py-0.5 text-sm font-medium", trip.now ? "bg-sky-500/10 text-sky-700 dark:text-sky-400" : "bg-muted text-muted-foreground")}>{when}</span>}
      </span>}
      description={<span className="flex flex-wrap items-center gap-x-3 gap-y-1">{tripDates(trip)}<Counts counts={trip.counts} className="text-sm" /></span>}
      action={<div className="flex flex-wrap gap-2 sm:justify-end">
        <Button variant="outline" onClick={() => setRenaming(true)}><Pencil />{t("Rename")}</Button>
        <AddMenu onFlight={() => setAdding("flight")} onBooking={(k) => setAdding(k)} />
      </div>} />
    <div className="flex flex-col gap-4">
      {days.map((day) => <section key={day} className="rounded-xl bg-card p-2 shadow-border-xs sm:p-3">
        <h2 className="px-2 pt-1 pb-1.5 text-sm font-medium text-muted-foreground">{dayHeading(day, day.slice(0, 4) !== new Date().toISOString().slice(0, 4))}</h2>
        <div className="flex flex-col">{list.filter((e) => e.day === day).map((e, i) => <Row key={`${e.type === "flight" ? e.flight.id : `${e.booking.id}-${e.edge}`}-${i}`} e={e} />)}</div>
      </section>)}
      <Expenses list={data.expenses} on={{ type: "trip", id: trip.id }} tripId={trip.id} currency={data.currency} onChanged={() => void load()} />
      <div className="flex justify-end">
        <ConfirmButton confirmText={t("Delete this trip and everything in it?")} onConfirm={async () => {
          try { await api("DELETE", `/api/trips/${encodeURIComponent(trip.id)}`); notify(t("Trip deleted")); flightsChanged(); go(trip.over ? "past-trips" : "trips"); } catch (e) { notify(errorText(e), true); }
        }}><Trash2 />{t("Delete trip")}</ConfirmButton>
      </div>
    </div>
    {renaming && <Rename trip={trip} onClose={() => setRenaming(false)} onSaved={() => { setRenaming(false); void load(); }} />}
    {adding === "flight" && keySet !== null && <AddFlight keySet={keySet} tripId={trip.id} date={trip.over ? undefined : firstDay} onClose={() => setAdding(null)} />}
    {adding && adding !== "flight" && <BookingForm kind={adding} tripId={trip.id} zone={lastZone} date={firstDay} onClose={() => setAdding(null)} onSaved={() => { setAdding(null); void load(); }} />}
  </>;
}
