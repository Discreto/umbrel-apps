/** One trip in four parts: Plan (day by day, next to a map of its flights), Transport, Bookings and Costs. */
import { ArrowLeft, ArrowRight, ChevronsLeft, ChevronsRight, Map as MapIcon, Receipt, Settings2, Ticket, TrainFront, type LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { AddMenu, useAddInto } from "@/components/add";
import { Expenses } from "@/components/expenses";
import { FlightCard, StatusPill } from "@/components/flight-bits";
import { EmptyState, Loading } from "@/components/kit/blocks";
import { Flag } from "@/components/kit/flag";
import { KindIcon, whenText } from "@/components/trip-bits";
import { PhotoCredit, TripCover } from "@/components/trip-cover";
import { TripMap } from "@/components/trip-map";
import { TripSettings } from "@/components/trip-settings";
import { Button } from "@/components/ui/button";
import { CATEGORIES, CATEGORY, money, moneyList, totals, type Expense } from "@/lib/expenses";
import { clock, when } from "@/lib/flights";
import { dayShort, regionName, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { dayHeading, entries, getTrip, useFinding, KIND, localDay, moves, tripDates, tripName, type Entry, type Trip, type TripItem } from "@/lib/trips";
import { cn } from "@/lib/utils";

type Tab = "plan" | "transport" | "bookings" | "costs";
const TABS: { id: Tab; label: string; icon: LucideIcon }[] = [
  { id: "plan", label: "Plan", icon: MapIcon }, { id: "transport", label: "Transport", icon: TrainFront }, { id: "bookings", label: "Bookings", icon: Ticket }, { id: "costs", label: "Costs", icon: Receipt },
];
const PANEL = 420, PANEL_KEY = "mytrips-days";
const stored = (get: () => string | null) => { try { return get(); } catch { return null; } };
const keep = (set: () => void) => { try { set(); } catch { /* private mode */ } };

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

/** The days with something in them, each a card with its number in the trip. */
function Days({ list, trip }: { list: Entry[]; trip: Trip }) {
  const first = localDay(trip.start, trip.startOffset), otherYear = first.slice(0, 4) !== new Date().toISOString().slice(0, 4);
  const days = [...new Set(list.map((e) => e.day))];
  if (!days.length) return <Card><EmptyState icon={Ticket} title={t("Nothing booked")} action={<AddMenu />} /></Card>;
  return <>{days.map((day) => <section key={day} id={`day-${day}`} className="scroll-mt-24 rounded-xl bg-card p-2 shadow-border-xs sm:p-3">
    <h2 className="flex items-center gap-2.5 px-2 pt-1 pb-1.5 text-sm">
      <span className="font-semibold">{t("Day {n}", { n: Math.max(1, Math.round((Date.parse(day) - Date.parse(first)) / 86400e3) + 1) })}</span>
      <span className="text-muted-foreground">{dayHeading(day, otherYear)}</span></h2>
    <div className="flex flex-col">{list.filter((e) => e.day === day).map((e) => <Row key={e.key} e={e} />)}</div>
  </section>)}</>;
}

const Card = ({ children, className }: { children: ReactNode; className?: string }) => <section className={cn("rounded-xl bg-card p-2 shadow-border-xs sm:p-3", className)}>{children}</section>;

function Plan({ list, trip }: { list: Entry[]; trip: Trip }) {
  const [open, setOpen] = useState(() => stored(() => localStorage.getItem(PANEL_KEY)) !== "0");
  const [desktop, setDesktop] = useState(() => matchMedia("(min-width: 64rem)").matches);
  useEffect(() => { const mq = matchMedia("(min-width: 64rem)"), on = () => setDesktop(mq.matches); mq.addEventListener("change", on); return () => mq.removeEventListener("change", on); }, []);
  const toggle = () => { keep(() => localStorage.setItem(PANEL_KEY, open ? "0" : "1")); setOpen(!open); };
  const days = [...new Set(list.map((e) => e.day))];
  const chips = days.length > 1 && <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1 [scrollbar-width:none] lg:hidden">{days.map((d) => <button key={d} type="button" onClick={() => document.getElementById(`day-${d}`)?.scrollIntoView({ behavior: "smooth" })}
    className="flex min-w-13 shrink-0 flex-col items-center rounded-2xl bg-card px-3 py-2 shadow-border-xs"><span className="eyebrow text-muted-foreground">{dayShort(new Date(`${d}T12:00:00Z`).getUTCDay())}</span><span className="text-lg leading-tight font-semibold tabular-nums">{+d.slice(8, 10)}</span></button>)}</div>;
  if (!trip.legs.length) return <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 lg:px-8 lg:py-6">{chips}<Days list={list} trip={trip} /></div>;
  return <div className="flex flex-col gap-4 lg:relative lg:min-h-0 lg:flex-1 lg:gap-0">
    {chips}
    {desktop && !open ? <Button variant="outline" size="icon" className="absolute top-4 left-4 z-10 bg-card shadow-sm dark:bg-card" title={t("Show the days")} aria-label={t("Show the days")} onClick={toggle}><ChevronsRight /></Button>
      : <div className="lg:absolute lg:inset-y-4 lg:left-4 lg:z-10 lg:flex lg:flex-col lg:overflow-hidden lg:rounded-[28px] lg:bg-background/85 lg:shadow-border-lg lg:backdrop-blur-xl" style={desktop ? { width: PANEL } : undefined}>
        <div className="hidden items-center justify-between py-2.5 pr-2.5 pl-5 lg:flex"><span className="eyebrow text-muted-foreground">{t("Day by day")}</span>
          <Button variant="ghost" size="icon" className="text-muted-foreground" title={t("Hide the days")} aria-label={t("Hide the days")} onClick={toggle}><ChevronsLeft /></Button></div>
        <div className="flex flex-col gap-3 lg:min-h-0 lg:overflow-y-auto lg:px-3 lg:pb-3"><Days list={list} trip={trip} /></div>
      </div>}
    <TripMap legs={trip.legs} inset={desktop && open ? PANEL + 16 : 0} className="h-72 rounded-xl lg:absolute lg:inset-0 lg:h-auto lg:rounded-none" />
  </div>;
}

/** Flights as their live cards, everything else as timeline lines. */
function Items({ list, empty, icon }: { list: Entry[]; empty: string; icon: LucideIcon }) {
  const flights = list.filter((e) => e.type === "flight"), rest = list.filter((e) => e.type === "booking");
  if (!list.length) return <Card><EmptyState icon={icon} title={empty} action={<AddMenu />} /></Card>;
  const days = [...new Set(rest.map((e) => e.day))];
  return <>
    {flights.map((e) => <FlightCard key={e.key} f={e.flight} />)}
    {days.map((day) => <Card key={day}><h2 className="px-2 pt-1 pb-1.5 text-sm text-muted-foreground">{dayHeading(day, true)}</h2>{rest.filter((e) => e.day === day).map((e) => <Row key={e.key} e={e} />)}</Card>)}
  </>;
}

function Costs({ trip, list, currency, onChanged }: { trip: Trip; list: Expense[]; currency: string; onChanged: () => void }) {
  const sum = totals(list);
  const by = CATEGORIES.map((c) => ({ c, sum: totals(list.filter((e) => e.category === c)) })).filter((x) => x.sum.length).sort((a, b) => b.sum[0]!.amount - a.sum[0]!.amount);
  return <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
    <section className="flex flex-col gap-5 rounded-xl bg-neutral-900 p-5 text-white lg:order-2 dark:bg-neutral-800">
      <div className="flex flex-col gap-1"><h2 className="eyebrow text-white/70">{t("Total cost of the trip")}</h2>
        <div className="privacy-sensitive flex flex-col tabular-nums" translate="no">{sum.length ? sum.map((m, i) => <span key={m.currency} className={i ? "text-lg font-medium text-white/80" : "text-4xl font-semibold tracking-tight"}>{money(m)}</span>) : <span className="text-4xl font-semibold tracking-tight">{money({ amount: 0, currency })}</span>}</div></div>
      {by.length > 0 && <ul className="flex flex-col gap-2.5 border-t border-white/15 pt-4 text-sm">{by.map(({ c, sum: s }) => { const I = CATEGORY[c].icon; return <li key={c} className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2 text-white/80"><I className="size-4 shrink-0" /><span className="truncate">{t(CATEGORY[c].label)}</span></span>
        <span className="privacy-sensitive shrink-0 font-medium tabular-nums" translate="no">{moneyList(s)}</span></li>; })}</ul>}
    </section>
    <Expenses list={list} on={{ type: "trip", id: trip.id }} tripId={trip.id} currency={currency} onChanged={onChanged} />
  </div>;
}

export default function TripView({ id }: { id: string }) {
  const { go } = useNav();
  const [data, setData] = useState<Awaited<ReturnType<typeof getTrip>> | null>(null);
  const [settings, setSettings] = useState(false);
  // the tab is remembered per trip, so coming back from a flight shows where you were
  const key = `mytrips-tab-${id}`;
  const [tab, setTab] = useState<Tab>(() => TABS.find((x) => x.id === stored(() => sessionStorage.getItem(key)))?.id ?? "plan");
  const pick = (x: Tab) => { setTab(x); keep(() => sessionStorage.setItem(key, x)); };
  const load = () => getTrip(id).then(setData, () => go("trips"));
  useEffect(() => {
    void load();
    window.addEventListener("flights-changed", load);
    return () => window.removeEventListener("flights-changed", load);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const trip = data?.trip;
  useFinding(!!trip?.finding, load);
  const lastZone = [...(data?.items ?? [])].reverse().find((i): i is Extract<TripItem, { type: "booking" }> => i.type === "booking")?.booking.start.tz;
  useAddInto(trip ? { tripId: trip.id, date: localDay(trip.start, trip.startOffset), zone: lastZone } : null);
  if (!data || !trip) return <Loading />;

  const list = entries(data.items);
  const onRoad = (e: Entry) => e.type === "flight" || moves(e.booking.kind);
  const soon = whenText(trip);
  const back = () => go(trip.over ? "past-trips" : "trips");
  const name = <span className="truncate" translate={trip.name ? undefined : "no"}>{tripName(trip)}</span>;
  return <div className="flex flex-col gap-4 lg:h-full lg:gap-0">
    {/* phone: the cover */}
    <section className="relative isolate flex min-h-52 flex-col justify-between overflow-hidden rounded-[28px] p-4 text-white lg:hidden">
      <TripCover trip={trip} className="-z-10" />
      {trip.credit && <PhotoCredit credit={trip.credit} className="absolute right-4 bottom-0.5 left-4 truncate text-right text-[10px] text-white/70" />}
      <div className="flex justify-between">
        <button type="button" onClick={back} aria-label={t("Back to trips")} className="flex size-10 items-center justify-center rounded-full bg-black/40 backdrop-blur-md"><ArrowLeft className="size-5" /></button>
        <button type="button" onClick={() => setSettings(true)} aria-label={t("Trip settings")} className="flex size-10 items-center justify-center rounded-full bg-black/40 backdrop-blur-md"><Settings2 className="size-5" /></button>
      </div>
      <div className="flex flex-col gap-2">
        <h1 className="flex items-center gap-2.5 text-3xl font-semibold tracking-tight">{trip.destination.country && <Flag code={trip.destination.country} name={regionName(trip.destination.country)} size="lg" />}{name}</h1>
        <div className="flex flex-wrap gap-1.5 text-xs font-medium">{[tripDates(trip), soon].filter(Boolean).map((x) => <span key={x} className="rounded-full bg-black/40 px-2.5 py-1 backdrop-blur-md">{x}</span>)}</div>
      </div>
    </section>
    <div className="z-20 lg:grid lg:shrink-0 lg:grid-cols-[1fr_auto_1fr] lg:items-center lg:gap-4 lg:border-b lg:bg-card lg:px-6 lg:py-3">
      <div className="hidden min-w-0 items-center gap-3 lg:flex">
        <Button variant="ghost" size="icon" className="text-muted-foreground" aria-label={t("Back to trips")} title={t("Back to trips")} onClick={back}><ArrowLeft /></Button>
        {trip.destination.country && <Flag code={trip.destination.country} name={regionName(trip.destination.country)} size="lg" />}
        <div className="min-w-0"><h1 className="flex text-base leading-tight font-semibold">{name}</h1><div className="truncate text-xs text-muted-foreground">{[tripDates(trip), soon].filter(Boolean).join(" · ")}</div></div>
      </div>
      <div role="tablist" aria-label={t("Trip")} className="flex gap-1 rounded-full bg-segment-track p-1">{TABS.map(({ id: x, label, icon: I }) => <button key={x} type="button" role="tab" aria-selected={tab === x} onClick={() => pick(x)}
        className={cn("flex flex-1 items-center justify-center gap-2 rounded-full px-2.5 py-2 text-[13px] font-medium whitespace-nowrap transition-colors sm:px-4 sm:text-sm lg:py-1.5", tab === x ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}><I className="hidden size-4 sm:block lg:hidden xl:block" />{t(label)}</button>)}</div>
      <div className="hidden items-center gap-2 justify-self-end lg:flex"><Button variant="outline" onClick={() => setSettings(true)} aria-label={t("Trip settings")} title={t("Trip settings")}><Settings2 /><span className="hidden xl:inline">{t("Trip settings")}</span></Button><AddMenu /></div>
    </div>
    {tab === "plan" ? <Plan list={list} trip={trip} /> : <div className={cn("mx-auto flex w-full flex-col gap-4 lg:px-8 lg:py-6", tab === "costs" ? "max-w-6xl" : "max-w-3xl")}>
      {tab === "transport" && <Items list={list.filter(onRoad)} icon={TrainFront} empty={t("No flights, trains or cars in this trip")} />}
      {tab === "bookings" && <Items list={list.filter((e) => !onRoad(e))} icon={Ticket} empty={t("No hotels, tables or activities in this trip")} />}
      {tab === "costs" && <Costs trip={trip} list={data.expenses} currency={data.currency} onChanged={() => void load()} />}
    </div>}
    {settings && <TripSettings trip={trip} onClose={() => setSettings(false)} />}
  </div>;
}
