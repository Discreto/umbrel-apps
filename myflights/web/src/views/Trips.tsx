/** The start screen: the next trip as a large cover, a few figures, the other trips (planned or past), and at the side
 *  what comes next, the time where you are going and what the next trip costs so far. */
import { ArrowRight, Clock, Globe, History, Luggage, Pencil, Receipt, CalendarClock } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { AddMenu } from "@/components/add";
import { EmptyState, Loading } from "@/components/kit/blocks";
import { Flag, FlagStack } from "@/components/kit/flag";
import { Counts, KindIcon, whenText } from "@/components/trip-bits";
import { PhotoCredit, TripCover } from "@/components/trip-cover";
import { TripSettings } from "@/components/trip-settings";
import { api, errorText } from "@/lib/api";
import { money, moneyList } from "@/lib/expenses";
import { clock } from "@/lib/flights";
import { locale, monthShort, plural, regionName, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";
import { dayHeading, daysUntil, deviceZone, entries, getTrip, useFinding, KIND, listTrips, localDay, tripDates, tripDays, tripName, zoneLabel, type Entry, type Trip, type TripItem } from "@/lib/trips";
import { cn } from "@/lib/utils";

const num = (n: number) => new Intl.NumberFormat(locale()).format(n);
const EARTH_KM = 40_075;
interface Flown { totals: { km: number; countries: number; flights: number }; top: { countries: { code: string }[] } }

export default function Trips({ past = false }: { past?: boolean }) {
  const [planned, setPlanned] = useState<Trip[] | null>(null), [over, setOver] = useState<Trip[] | null>(null);
  const [flown, setFlown] = useState<Flown | null>(null);
  const [showPast, setShowPast] = useState(past), [editing, setEditing] = useState<Trip | null>(null);
  const loadTrips = () => {
    void listTrips("upcoming").then(setPlanned, (e) => { notify(errorText(e), true); setPlanned([]); });
    void listTrips("past").then(setOver, () => setOver([]));
  };
  const load = () => {
    loadTrips();
    void api<Flown>("GET", "/api/stats?year=all&scope=past").then(setFlown, () => setFlown(null));
  };
  useEffect(() => {
    load();
    window.addEventListener("flights-changed", load);
    return () => window.removeEventListener("flights-changed", load);
  }, []);
  useFinding([...(planned ?? []), ...(over ?? [])].some((x) => x.finding), loadTrips);
  // the address follows the choice, so a reload or the back button shows the same list
  const pick = (p: boolean) => { setShowPast(p); history.replaceState(null, "", p ? "#past-trips" : "#trips"); };

  if (!planned || !over) return <Loading />;
  const [next, ...later] = planned;
  const list = showPast ? over : later;
  return <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
    <div className="flex min-w-0 flex-col gap-6">
      {next ? <Hero trip={next} onEdit={() => setEditing(next)} /> : <section className="rounded-xl bg-card shadow-border-xs">
        <EmptyState icon={Luggage} title={t("No trips planned")} action={<AddMenu />}>{t("Add a flight, hotel, car, train or anything else you booked, or forward the booking e-mail. Bookings close in time and place become one trip.")}</EmptyState></section>}
      <Figures planned={planned.length} over={over} flown={flown} />
      <section className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold tracking-tight whitespace-nowrap sm:text-xl">{t("My trips")}</h2>
          <div className="segmented shrink-0 flex-nowrap" role="group" aria-label={t("My trips")}>
            <button type="button" aria-pressed={!showPast} onClick={() => pick(false)}>{t("Planned")}</button>
            <button type="button" aria-pressed={showPast} onClick={() => pick(true)}>{t("Past")}</button>
          </div>
        </div>
        {list.length ? <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">{list.map((trip) => <TripCard key={trip.id} trip={trip} />)}</div>
          : showPast ? <EmptyState icon={History} title={t("No past trips yet")}>{t("Trips move here a day after they end.")}</EmptyState>
          : <p className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">{next ? t("Nothing else planned after this trip.") : t("Your planned trips appear here.")}</p>}
      </section>
    </div>
    {next && <Widgets trips={planned.slice(0, 3)} />}
    {editing && <TripSettings trip={editing} onClose={() => setEditing(null)} />}
  </div>;
}

/** A day as the ticket shows it: a large number over a small month. */
function Day({ day }: { day: string }) {
  return <span className="flex flex-col items-center"><span className="text-xl leading-tight font-semibold tabular-nums sm:text-2xl">{+day.slice(8, 10)}</span><span className="eyebrow opacity-70">{monthShort(+day.slice(5, 7) - 1)}</span></span>;
}
function Stub({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return <div className={cn("flex min-w-0 flex-col items-center gap-1 px-2 text-center", className)}><span className="eyebrow max-w-full truncate opacity-70">{label}</span><div className="flex flex-1 items-center justify-center gap-2 sm:gap-3">{children}</div></div>;
}

function Hero({ trip, onEdit }: { trip: Trip; onEdit: () => void }) {
  const { go } = useNav();
  const a = localDay(trip.start, trip.startOffset), b = localDay(trip.end, trip.endOffset);
  const days = tripDays(trip), today = Math.min(days, tripDays({ ...trip, end: Math.max(trip.start, Date.now()) }));
  const started = trip.start <= Date.now(), left = Math.max(1, daysUntil(trip.start));
  const n = Object.values(trip.counts).reduce((x, y) => x + y, 0);
  return <section className="hero relative isolate flex min-h-[380px] flex-col justify-between gap-6 overflow-hidden rounded-[28px] p-4 text-white sm:min-h-[420px] sm:p-6">
    <TripCover trip={trip} className="-z-10" />
    {trip.credit && <PhotoCredit credit={trip.credit} className="absolute right-4 bottom-0.5 left-4 z-10 truncate text-right text-[10px] text-white/70 sm:right-6 sm:bottom-1.5" />}
    <div className="flex items-start justify-between gap-3">
      <span className="eyebrow rounded-full bg-black/40 px-3 py-1.5 backdrop-blur-md">{started ? t("Happening now") : t("Up next")}</span>
      <button type="button" onClick={onEdit} aria-label={t("Trip settings")} title={t("Trip settings")} className="relative z-10 flex size-9 items-center justify-center rounded-full bg-black/40 backdrop-blur-md hover:bg-black/60"><Pencil className="size-4" /></button>
    </div>
    <div className="flex flex-col gap-4">
      <div>
        {trip.destination.country && <div className="mb-2 flex items-center gap-2 text-sm font-medium"><Flag code={trip.destination.country} name={regionName(trip.destination.country)} size="md" />{regionName(trip.destination.country)}</div>}
        <h1 className="line-clamp-2 text-4xl font-semibold tracking-tight break-words sm:text-6xl" translate={trip.name ? undefined : "no"}>
          {/* the whole cover opens the trip */}
          <button type="button" onClick={() => go(`trip/${trip.id}`)} className="text-left after:absolute after:inset-0">{tripName(trip)}</button></h1>
        {trip.needsConfirm > 0 && <span className="mt-2 inline-block rounded-full bg-amber-400 px-2.5 py-0.5 text-xs font-medium text-amber-950">{t("Confirm details")}</span>}
      </div>
      <div className="ticket grid grid-cols-[1.4fr_1fr_1fr] divide-x divide-dashed divide-white/30 rounded-2xl bg-black/35 py-3 backdrop-blur-xl sm:py-4">
        <Stub label={t("Trip dates")}><Day day={a} />{a !== b && <><ArrowRight className="size-4 opacity-70" /><Day day={b} /></>}</Stub>
        <Stub label={started ? t("Day") : t("Starts in")}><span className="flex flex-col items-center"><span className="text-xl leading-tight font-semibold tabular-nums sm:text-2xl">{started ? today : left}</span>
          <span className="eyebrow opacity-70">{started ? t("of {n}", { n: days }) : left === 1 ? t("day") : t("days")}</span></span></Stub>
        <Stub label={t("Bookings")}><span className="text-xl font-semibold tabular-nums sm:text-2xl">{n}</span><Counts counts={trip.counts} className="hidden flex-nowrap text-white/80 md:flex" /></Stub>
      </div>
    </div>
  </section>;
}

function Figure({ label, value, hint, dark, children }: { label: string; value: ReactNode; hint?: string; dark?: boolean; children?: ReactNode }) {
  return <div className={cn("flex min-w-0 flex-col gap-1.5 rounded-xl p-4 shadow-border-xs sm:p-5", dark ? "bg-neutral-900 text-white dark:bg-neutral-800" : "bg-card")}>
    <span className={cn("eyebrow truncate", dark ? "text-white/70" : "text-muted-foreground")}>{label}</span>
    <span className="text-2xl font-semibold tracking-tight whitespace-nowrap tabular-nums sm:text-3xl">{value}</span>
    {hint && <span className={cn("truncate text-xs", dark ? "text-white/70" : "text-muted-foreground")}>{hint}</span>}
    {children}
  </div>;
}
function Figures({ planned, over, flown }: { planned: number; over: Trip[]; flown: Flown | null }) {
  const { go } = useNav();
  const km = flown?.totals.km ?? 0, days = over.reduce((s, x) => s + tripDays(x), 0);
  const codes = flown?.top.countries.map((c) => c.code) ?? [];
  return <button type="button" onClick={() => go("stats")} title={t("Statistics")} className="grid grid-cols-2 gap-3 text-left sm:gap-4 lg:grid-cols-4">
    <Figure dark label={t("Countries")} value={num(flown?.totals.countries ?? 0)}>{codes.length > 0 && <span className="flex items-center gap-1.5">{codes.slice(0, 5).map((c) => <Flag key={c} code={c} name={regionName(c)} size="sm" />)}{(flown?.totals.countries ?? 0) > 5 && <span className="text-xs text-white/70">+{(flown?.totals.countries ?? 0) - Math.min(5, codes.length)}</span>}</span>}</Figure>
    <Figure label={t("Trips")} value={num(planned + over.length)} hint={planned ? t("{n} planned", { n: planned }) : undefined} />
    <Figure label={t("Days away")} value={num(days)} hint={plural(over.length, "on {n} past trip", "on {n} past trips")} />
    <Figure label={t("Distance flown")} value={<>{num(km)} <span className="text-base font-medium text-muted-foreground">km</span></>} hint={km >= EARTH_KM / 10 ? t("{x}× around the Earth", { x: new Intl.NumberFormat(locale(), { maximumFractionDigits: 1 }).format(km / EARTH_KM) }) : undefined} />
  </button>;
}

function TripCard({ trip }: { trip: Trip }) {
  const { go } = useNav();
  const when = whenText(trip);
  return <button type="button" onClick={() => go(`trip/${trip.id}`)} className="group flex min-w-0 flex-col overflow-hidden rounded-xl bg-card text-left shadow-border-xs transition-shadow hover:shadow-md">
    <div className="relative isolate flex h-40 w-full flex-col justify-between p-4 text-white">
      <TripCover trip={trip} className="-z-10" />
      <div className="flex min-h-6 flex-wrap items-start gap-1.5">
        {when && <span className="rounded-full bg-black/40 px-2.5 py-1 text-xs font-medium whitespace-nowrap backdrop-blur-md">{when}</span>}
        {trip.needsConfirm > 0 && <span className="rounded-full bg-amber-400 px-2.5 py-1 text-xs font-medium whitespace-nowrap text-amber-950">{t("Confirm details")}</span>}
      </div>
      <div className="flex w-full items-center gap-2">
        {trip.destination.country && <Flag code={trip.destination.country} name={regionName(trip.destination.country)} size="md" />}
        <span className="truncate text-xl font-semibold tracking-tight" translate={trip.name ? undefined : "no"}>{tripName(trip)}</span>
      </div>
    </div>
    <div className="flex w-full flex-col gap-2 p-4">
      <div className="text-sm font-medium">{tripDates(trip)}</div>
      <div className="flex items-center justify-between gap-3"><Counts counts={trip.counts} />
        {trip.spent.length > 0 && <span className="privacy-sensitive ml-auto truncate text-sm font-medium tabular-nums" translate="no">{moneyList(trip.spent)}</span>}</div>
    </div>
  </button>;
}

function Widget({ icon: I, title, children }: { icon: typeof Clock; title: string; children: ReactNode }) {
  return <section className="flex min-w-0 flex-col gap-3 rounded-xl bg-card p-5 shadow-border-xs"><h2 className="eyebrow flex items-center gap-2 text-muted-foreground"><I className="size-3.5" />{title}</h2>{children}</section>;
}

const titleOf = (e: Entry) => (e.type === "flight" ? `${e.flight.number} · ${e.flight.dep.iata || "?"} → ${e.flight.arr.iata || "?"}` : e.booking.title);
const whatOf = (e: Entry) => (e.type === "flight" ? "Flight" : e.booking.kind === "hotel" || e.booking.kind === "car" ? KIND[e.booking.kind][e.edge] : KIND[e.booking.kind].label);

function Widgets({ trips }: { trips: Trip[] }) {
  const { go } = useNav();
  const [items, setItems] = useState<TripItem[]>([]);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const h = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(h); }, []);
  useEffect(() => {
    let live = true;
    void Promise.all(trips.map((x) => getTrip(x.id).then((r) => r.items, () => []))).then((r) => { if (live) setItems(r.flat()); });
    return () => { live = false; };
  }, [trips.map((x) => x.id).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const soon = entries(items).filter((e) => e.at > now).slice(0, 5);
  // the time where the bookings are (flights only know their airports' offset on the day, not a time zone)
  const zones = new Map<string, string>();
  for (const i of items) if (i.type === "booking" && i.booking.start.tz !== "UTC" && !zones.has(i.booking.start.tz)) zones.set(i.booking.start.tz, i.booking.start.city || i.booking.start.tz.split("/").pop()!.replaceAll("_", " "));
  const here = deviceZone();
  zones.delete(here);
  const time = (tz: string) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(now);
  const next = trips[0]!;
  return <aside className="grid min-w-0 gap-4 md:grid-cols-2 xl:grid-cols-1">
    {soon.length > 0 && <Widget icon={CalendarClock} title={t("Upcoming bookings")}>
      <ul className="-mx-2 flex flex-col">{soon.map((e) => <li key={e.key}>
        <button type="button" onClick={() => go(e.type === "flight" ? `flight/${e.flight.id}` : `booking/${e.booking.id}`)} className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-accent">
          <span className="w-9 shrink-0"><span className="flex flex-col items-center"><span className="text-lg leading-tight font-semibold tabular-nums">{+e.day.slice(8, 10)}</span><span className="eyebrow text-muted-foreground">{monthShort(+e.day.slice(5, 7) - 1)}</span></span></span>
          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium" translate="no">{titleOf(e)}</span><span className="block truncate text-xs text-muted-foreground">{t(whatOf(e))} · {clock(e.at, e.offset)}</span></span>
          <KindIcon kind={e.type === "flight" ? "flight" : e.booking.kind} />
        </button></li>)}</ul>
    </Widget>}
    {zones.size > 0 && <Widget icon={Globe} title={t("Time zones")}>
      <ul className="flex flex-col gap-3">{[[here, t("Here")] as const, ...[...zones].slice(0, 3)].map(([tz, name]) => <li key={tz} className="flex items-center justify-between gap-3">
        <span className="min-w-0"><span className="block truncate text-sm font-medium" translate={tz === here ? undefined : "no"}>{name}</span><span className="block text-xs text-muted-foreground">{zoneLabel(tz)}</span></span>
        <span className="text-xl font-semibold tabular-nums">{time(tz)}</span></li>)}</ul>
    </Widget>}
    {next.spent.length > 0 && <Widget icon={Receipt} title={t("Next trip's costs")}>
      <button type="button" onClick={() => { try { sessionStorage.setItem(`mytrips-tab-${next.id}`, "costs"); } catch { /* private mode */ } go(`trip/${next.id}`); }} className="privacy-sensitive flex flex-col text-left tabular-nums" translate="no">
        {next.spent.map((m, i) => <span key={m.currency} className={i ? "text-sm font-medium text-muted-foreground" : "text-2xl font-semibold tracking-tight"}>{money(m)}</span>)}</button>
    </Widget>}
  </aside>;
}
