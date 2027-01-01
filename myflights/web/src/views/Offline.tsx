/** The trips saved on this device, to read without a connection and without signing in: the list, and one trip day by day
 *  with everything about each booking in place (nothing here can ask the Umbrel for more). */
import { ArrowLeft, ArrowRight, ChevronRight, CloudOff } from "lucide-react";
import { StatusPill } from "@/components/flight-bits";
import { EmptyState, Loading, PageHeader } from "@/components/kit/blocks";
import { Flag } from "@/components/kit/flag";
import { SavedPage } from "@/components/saved";
import { KindIcon, whenText } from "@/components/trip-bits";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { clock, dayAt, statusOf, when, type Place } from "@/lib/flights";
import { fmtDate } from "@/lib/format";
import { regionName, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { useSaved, type Saved } from "@/lib/saved";
import type { SavedTrip } from "@/lib/saved-trips";
import type { SlimTrip } from "@/lib/slim-trip";
import { dayHeading, entries, KIND, localDay, tripDates, tripName, zoneLabel, type Entry, type Moment } from "@/lib/trips";

/** "Now" or "In 3 days", worked out here: the copy may be days old. */
const soon = (x: SlimTrip) => { const now = Date.now(); return whenText({ start: x.start, end: x.end, over: x.end < now, now: x.start <= now && x.end >= now }); };

export default function Offline() {
  const { id, go } = useNav();
  const all = useSaved<SavedTrip>();
  const one = id ? all?.find((x) => x.id === id) : undefined;
  return <SavedPage onApp={() => go("trips")}>
    {!all ? <Loading /> : one ? <OneTrip key={one.id} saved={one} /> : <>
      <PageHeader title={t("Saved trips")} description={t("On this device, ready without internet.")} />
      {!all.length ? <EmptyState icon={CloudOff} title={t("Nothing saved")}>{t("While you are online, open Settings → Without internet and keep your planned trips on this device.")}</EmptyState>
        : <Card className="gap-0 divide-y overflow-hidden p-0">{[...all].sort((a, b) => a.data.trip.start - b.data.trip.start).map(({ id: key, data: { trip } }) =>
          <button key={key} type="button" onClick={() => go(`offline/${key}`)} className="flex w-full items-center gap-4 px-5 py-4 text-left hover:bg-accent/60">
            {trip.destination.country && <Flag code={trip.destination.country} name={regionName(trip.destination.country)} size="lg" />}
            <span className="min-w-0 flex-1"><span className="block truncate font-medium" translate="no">{tripName(trip)}</span>
              <span className="block truncate text-sm text-muted-foreground">{[tripDates(trip), soon(trip)].filter(Boolean).join(" · ")}</span></span>
            <ChevronRight className="size-4 shrink-0 text-subdued" /></button>)}</Card>}
    </>}
  </SavedPage>;
}

function OneTrip({ saved: { savedAt, data: { trip, items } } }: { saved: Saved<SavedTrip> }) {
  const { go } = useNav();
  const list = entries(items), days = [...new Set(list.map((e) => e.day))];
  return <>
    <Button variant="ghost" size="sm" className="mb-3 -ml-2 text-muted-foreground" onClick={() => go("offline")}><ArrowLeft />{t("Saved trips")}</Button>
    <PageHeader title={<span className="flex items-center gap-3">{trip.destination.country && <Flag code={trip.destination.country} name={regionName(trip.destination.country)} size="lg" />}<span className="min-w-0 break-words" translate="no">{tripName(trip)}</span></span>}
      description={[tripDates(trip), soon(trip)].filter(Boolean).join(" · ")} />
    <p className="mb-5 text-sm text-muted-foreground">{t("Saved {x}. Times and gates may have changed since.", { x: fmtDate(savedAt) })}</p>
    <div className="flex flex-col gap-5">
      {trip.note && <p className="text-sm whitespace-pre-line" translate="no">{trip.note}</p>}
      {days.map((day) => <section key={day} className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold">{dayHeading(day, true)}</h2>
        {list.filter((e) => e.day === day).map((e) => <Item key={e.key} e={e} />)}
      </section>)}
    </div>
  </>;
}

const Facts = ({ rows }: { rows: [string, string | undefined][] }) => {
  const full = rows.filter(([, v]) => v);
  return full.length ? <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">{full.map(([k, v]) => <div key={k} className="min-w-0 rounded-lg bg-container-inset px-2.5 py-2">
    <dt className="text-xs text-muted-foreground">{k}</dt><dd className="text-base font-medium break-words" translate="no">{v}</dd></div>)}</dl> : null;
};
const Note = ({ text }: { text: string }) => (text ? <p className="text-sm whitespace-pre-line" translate="no">{text}</p> : null);

/** A time with what happens then and where. */
function Stop({ time, label, where }: { time: string; label: string; where: string }) {
  return <div className="flex gap-3 text-sm"><span className="w-12 shrink-0 text-base leading-5 font-semibold tabular-nums">{time}</span>
    <span className="min-w-0 break-words"><span className="text-muted-foreground">{label}</span>{where && <span className="block" translate="no">{where}</span>}</span></div>;
}
const otherDay = (a: Moment, b: Moment) => localDay(a.at, a.offset) !== localDay(b.at, b.offset);
const airport = (p: Place) => [p.city && p.city !== p.name ? p.city : "", p.name, p.iata && (p.city || p.name ? `(${p.iata})` : p.iata)].filter(Boolean).join(" ");
const place = (m: Moment) => [m.place, m.address, m.city, m.country && regionName(m.country)].filter(Boolean).join(", ");

function Item({ e }: { e: Entry }) {
  if (e.type === "flight") {
    const f = e.flight, arrives = when(f.arr);
    return <Card className="gap-4 p-4">
      <div className="flex items-center gap-3"><KindIcon kind="flight" />
        <div className="min-w-0 flex-1" translate="no"><div className="flex items-center gap-1.5 font-medium">{f.number}<span className="text-muted-foreground">·</span>{f.dep.iata || "?"}<ArrowRight className="size-3.5 text-muted-foreground" />{f.arr.iata || "?"}</div>
          {f.airline && <div className="truncate text-sm text-muted-foreground">{f.airline}</div>}</div>
        {statusOf(f).tone === "bad" && <StatusPill f={f} />}</div>
      <Stop time={clock(when(f.dep), f.dep.offset)} label={t("Departure")} where={airport(f.dep)} />
      <Stop time={clock(arrives, f.arr.offset)} label={[t("Arrival"), arrives && dayAt(arrives, f.arr.offset) !== dayAt(when(f.dep), f.dep.offset) && dayAt(arrives, f.arr.offset)].filter(Boolean).join(" · ")} where={airport(f.arr)} />
      <Facts rows={[[t("Booking reference"), f.bookingRef], [t("Seat"), f.seat], [t("Terminal"), f.dep.terminal], [t("Gate"), f.dep.gate], [t("Check-in"), f.dep.checkIn], [t("Arrival terminal"), f.arr.terminal]]} />
      <Note text={f.note} />
    </Card>;
  }
  const b = e.booking, k = KIND[b.kind];
  const ends = e.edge === "end"; // a hotel's check-out or a car's drop-off on a later day: the rest is on its first day
  const later = (b.kind === "hotel" || b.kind === "car") && !!b.end && otherDay(b.start, b.end); // then the end has its own line on that day
  const zone = (m: Moment) => `${t(m === b.end ? k.end : k.start)} · ${zoneLabel(m.tz, new Date(m.at))}`;
  return <Card className="gap-4 p-4">
    <div className="flex items-center gap-3"><KindIcon kind={b.kind} className={ends ? "opacity-60" : undefined} />
      <div className="min-w-0 flex-1"><div className="font-medium break-words" translate="no">{b.title}</div>
        <div className="truncate text-sm text-muted-foreground">{t(k.label)}{b.provider && <span translate="no"> · {b.provider}</span>}</div></div></div>
    {!ends && <Stop time={clock(b.start.at, b.start.offset)} label={zone(b.start)} where={place(b.start)} />}
    {b.end && (ends || !later) && <Stop time={clock(b.end.at, b.end.offset)} label={[zone(b.end), !ends && otherDay(b.start, b.end) && dayHeading(localDay(b.end.at, b.end.offset))].filter(Boolean).join(" · ")} where={place(b.end)} />}
    {ends ? <Facts rows={[[t("Confirmation code"), b.ref]]} /> : <><Facts rows={[[t("Confirmation code"), b.ref], [t(k.details), b.details]]} /><Note text={b.note} /></>}
  </Card>;
}
