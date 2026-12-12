/**
 * Statistics over all your flights, past and upcoming: a year and past/upcoming filter, headline cards, every
 * route on a map, flights per month or year, punctuality, the top airports, routes, airlines, aircraft and
 * countries, and records. Worked out on the Umbrel (GET /api/stats) from the flights you have.
 */
import { CalendarDays, ChartColumn, Flag as FlagIcon, Plane, Ruler, Sunrise, type LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { EmptyState, Loading, PageHeader, Section, Stat } from "@/components/kit/blocks";
import { Flag } from "@/components/kit/flag";
import { RoutesMap, type MapAirport, type MapRoute } from "@/components/routes-map";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api, errorText } from "@/lib/api";
import { dateText, locale, monthShort, monthText, plural, regionName, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

type Scope = "all" | "past" | "upcoming";
interface Ref { id: string; number: string; date: string; from: string; to: string }
interface Stats {
  years: number[];
  totals: { flights: number; past: number; upcoming: number; km: number; kmBasis: number; minutes: number; minutesBasis: number; airports: number; countries: number; airlines: number; aircraft: number };
  map: { airports: MapAirport[]; routes: MapRoute[] };
  top: {
    airports: { iata: string; name: string; city: string; country: string; count: number }[];
    routes: { a: string; b: string; aCity: string; bCity: string; count: number }[];
    airlines: { name: string; iata: string; count: number }[];
    aircraft: { name: string; count: number }[];
    countries: { code: string; count: number }[];
  };
  periods: { unit: "month" | "year"; items: { key: string; past: number; upcoming: number }[] };
  punctuality: { basis: number; onTime: number; averageDelay: number | null; worst: (Ref & { minutes: number }) | null; cancelled: number; diverted: number };
  records: { longest: (Ref & { km: number }) | null; shortest: (Ref & { km: number }) | null; earliest: (Ref & { time: string }) | null; first: Ref | null; busiestMonth: { month: string; count: number } | null };
}

const EARTH_KM = 40_075;
const num = (n: number, digits = 0) => new Intl.NumberFormat(locale(), { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(n);
const route = (r: Pick<Ref, "from" | "to">) => `${r.from || "?"} → ${r.to || "?"}`;

export default function Stats() {
  const [year, setYear] = useState("all");
  const [scope, setScope] = useState<Scope>("all");
  const [s, setS] = useState<Stats | null>(null);
  const [years, setYears] = useState<number[]>([]);
  useEffect(() => {
    let live = true;
    api<Stats>("GET", `/api/stats?year=${encodeURIComponent(year)}&scope=${scope}`).then((r) => { if (!live) return; setS(r); setYears(r.years); }, (e) => notify(errorText(e), true));
    return () => { live = false; };
  }, [year, scope]);

  const filters = <div className="flex flex-wrap items-center gap-2">
    <NativeSelect aria-label={t("Year")} value={year} onChange={(e) => setYear(e.target.value)}>
      <NativeSelectOption value="all">{t("All years")}</NativeSelectOption>
      {years.map((y) => <NativeSelectOption key={y} value={String(y)}>{y}</NativeSelectOption>)}
    </NativeSelect>
    <Tabs value={scope} onValueChange={(v) => setScope(v as Scope)}>
      <TabsList>
        <TabsTrigger value="all">{t("All")}</TabsTrigger>
        <TabsTrigger value="past">{t("Flown")}</TabsTrigger>
        <TabsTrigger value="upcoming">{t("Upcoming")}</TabsTrigger>
      </TabsList>
    </Tabs>
  </div>;

  const empty = s && !s.totals.flights && !s.punctuality.cancelled;
  return <>
    <PageHeader title={t("Statistics")} description={s ? plural(s.totals.flights, "{n} flight", "{n} flights") : undefined} action={filters} />
    {!s ? <Loading /> : empty
      ? <EmptyState icon={ChartColumn} title={t("No flights to count yet")}>{year !== "all" || scope !== "all" ? t("Nothing matches these filters. Try All years or All.") : t("Add flights, or forward old booking e-mails, and your statistics appear here.")}</EmptyState>
      : <div className="flex flex-col gap-4">
        <Headline s={s} />
        <Section title={t("Routes")} description={plural(s.map.routes.length, "{n} route", "{n} routes")}><RoutesMap airports={s.map.airports} routes={s.map.routes} /></Section>
        <div className="grid gap-4 lg:grid-cols-2">
          <Section title={s.periods.unit === "month" ? t("Flights per month") : t("Flights per year")}><PeriodChart p={s.periods} /></Section>
          <Section title={t("Punctuality")}><Punctuality p={s.punctuality} /></Section>
          <Section title={t("Airports")}><Bars rows={s.top.airports.map((a) => ({ key: a.iata, count: a.count, label: <><Flag code={a.country} name={regionName(a.country)} size="sm" /><span className="font-medium" translate="no">{a.iata}</span><span className="truncate text-muted-foreground" translate="no">{a.city || a.name}</span></> }))} /></Section>
          <Section title={t("Routes flown most")}><Bars rows={s.top.routes.map((r) => ({ key: `${r.a}-${r.b}`, count: r.count, label: <><span className="font-medium whitespace-nowrap" translate="no">{r.a} ⇄ {r.b}</span><span className="truncate text-muted-foreground" translate="no">{[r.aCity, r.bCity].filter(Boolean).join(" – ")}</span></> }))} /></Section>
          <Section title={t("Airlines")}><Bars rows={s.top.airlines.map((a) => ({ key: a.name, count: a.count, label: <span className="truncate" translate="no">{a.name}</span> }))} /></Section>
          <Section title={t("Aircraft")}><Bars rows={s.top.aircraft.map((a) => ({ key: a.name, count: a.count, label: <span className="truncate" translate="no">{a.name}</span> }))} empty={t("AeroDataBox names the aircraft once a flight is looked up.")} /></Section>
          <Section title={t("Countries")}><Bars rows={s.top.countries.map((c) => ({ key: c.code, count: c.count, label: <><Flag code={c.code} name={regionName(c.code)} size="sm" /><span className="truncate">{regionName(c.code)}</span></> }))} /></Section>
          <Section title={t("Records")}><Records r={s.records} /></Section>
        </div>
      </div>}
  </>;
}

function Headline({ s }: { s: Stats }) {
  const tt = s.totals, hours = Math.round(tt.minutes / 60);
  return <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 2xl:grid-cols-6">
    <Stat label={t("Flights")} value={num(tt.flights)} hint={tt.upcoming && tt.past ? t("{a} flown, {b} to come", { a: num(tt.past), b: num(tt.upcoming) }) : tt.upcoming ? t("All still to come") : t("All flown")} />
    <Stat label={t("Distance")} value={<span className="whitespace-nowrap">{num(tt.km)} km</span>} hint={tt.km >= EARTH_KM / 10 ? t("{x}× around the Earth", { x: num(tt.km / EARTH_KM, 1) }) : undefined} />
    <Stat label={t("Time flying")} value={`${num(hours)} h`} hint={hours >= 48 ? plural(Math.round(hours / 24), "about {n} day", "about {n} days") : undefined} />
    <Stat label={t("Airports")} value={num(tt.airports)} />
    <Stat label={t("Countries")} value={num(tt.countries)} />
    <Stat label={t("Airlines")} value={num(tt.airlines)} />
  </div>;
}

/** A ranked list with a bar for each count (one hue: it's one series). */
function Bars({ rows, empty }: { rows: { key: string; count: number; label: ReactNode }[]; empty?: string }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">{empty ?? t("Nothing to show yet.")}</p>;
  const max = Math.max(...rows.map((r) => r.count));
  return <ol className="flex flex-col gap-2.5">{rows.map((r) => <li key={r.key} className="flex flex-col gap-1">
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="flex min-w-0 items-center gap-2">{r.label}</span>
      <span className="shrink-0 tabular-nums text-muted-foreground">{num(r.count)}</span>
    </div>
    <div className="h-1.5 rounded-full bg-muted"><div className="h-full rounded-full bg-chart-1" style={{ width: `${Math.max(2, (r.count / max) * 100)}%` }} /></div>
  </li>)}</ol>;
}

/** Flights per month or year: flown in solid blue, still to come in light blue, stacked. */
function PeriodChart({ p }: { p: Stats["periods"] }) {
  const items = p.items;
  if (!items.length) return <p className="text-sm text-muted-foreground">{t("Nothing to show yet.")}</p>;
  const max = Math.max(1, ...items.map((i) => i.past + i.upcoming));
  const both = items.some((i) => i.past) && items.some((i) => i.upcoming);
  const every = items.length <= 12 ? 1 : Math.ceil(items.length / 12);
  const label = (k: string, short: boolean) => p.unit === "year" ? k : short ? monthShort(+k.slice(5, 7) - 1) : monthText(k);
  const sameYear = new Set(items.map((i) => i.key.slice(0, 4))).size === 1;
  return <div className="flex flex-col gap-3">
    <div className="flex h-44 items-end gap-0.5">{items.map((i) => {
      const total = i.past + i.upcoming;
      return <Tooltip key={i.key}><TooltipTrigger asChild>
        <div className="flex h-full min-w-0 flex-1 cursor-default flex-col justify-end gap-0.5 rounded-sm hover:bg-muted/60" tabIndex={0} aria-label={`${label(i.key, false)}: ${plural(total, "{n} flight", "{n} flights")}`}>
          {total > 0 && items.length <= 16 && <span className="text-center text-xs tabular-nums text-muted-foreground">{total}</span>}
          {i.upcoming > 0 && <div className="mx-auto w-full max-w-8 rounded-t-[4px] bg-chart-1/35" style={{ height: `${(i.upcoming / max) * 85}%` }} />}
          {i.past > 0 && <div className={cn("mx-auto w-full max-w-8 bg-chart-1", !i.upcoming && "rounded-t-[4px]")} style={{ height: `${(i.past / max) * 85}%` }} />}
        </div>
      </TooltipTrigger><TooltipContent>
        <div className="font-medium">{label(i.key, false)}</div>
        <div>{t("{n} flown", { n: i.past })}{i.upcoming ? ` · ${t("{n} to come", { n: i.upcoming })}` : ""}</div>
      </TooltipContent></Tooltip>;
    })}</div>
    <div className="-mt-2 flex gap-0.5 border-t pt-1.5 text-xs text-muted-foreground">{items.map((i, k) => <span key={i.key} className="min-w-0 flex-1 overflow-hidden text-center whitespace-nowrap">
      {k % every === 0 ? (p.unit === "month" && (!sameYear && (k === 0 || i.key.endsWith("-01"))) ? `${label(i.key, true)} ${i.key.slice(2, 4)}` : label(i.key, true)) : ""}</span>)}</div>
    {both && <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
      <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] bg-chart-1" />{t("Flown")}</span>
      <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] bg-chart-1/35" />{t("Upcoming")}</span>
    </div>}
  </div>;
}

function Punctuality({ p }: { p: Stats["punctuality"] }) {
  const { go } = useNav();
  const pct = p.basis ? Math.round((p.onTime / p.basis) * 100) : null;
  return <div className="flex flex-col gap-4">
    {pct === null ? <p className="text-sm text-muted-foreground">{t("No real departure or arrival times yet. They come from AeroDataBox while a flight is checked.")}</p> : <div className="flex flex-col gap-2">
      <div className="flex items-baseline gap-2"><span className="text-3xl font-medium tabular-nums">{pct}%</span><span className="text-sm text-muted-foreground">{t("on time")}</span></div>
      <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-positive" style={{ width: `${pct}%` }} /></div>
    </div>}
    <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-sm">
      {p.averageDelay !== null && <><dt className="text-muted-foreground">{t("Average delay")}</dt><dd className="text-right tabular-nums">{p.averageDelay} min</dd></>}
      {p.worst && <><dt className="text-muted-foreground">{t("Worst delay")}</dt><dd className="text-right">
        <button type="button" className="tabular-nums hover:underline" onClick={() => go(`flight/${p.worst!.id}`)}>{p.worst.minutes} min · <span translate="no">{route(p.worst)}</span></button></dd></>}
      <dt className="text-muted-foreground">{t("Cancelled")}</dt><dd className={cn("text-right tabular-nums", p.cancelled > 0 && "text-negative")}>{p.cancelled}</dd>
      <dt className="text-muted-foreground">{t("Diverted")}</dt><dd className={cn("text-right tabular-nums", p.diverted > 0 && "text-negative")}>{p.diverted}</dd>
    </dl>
    {p.basis > 0 && <p className="text-xs text-muted-foreground">{plural(p.basis, "Based on {n} flight with real times. On time means less than 15 minutes late.", "Based on {n} flights with real times. On time means less than 15 minutes late.")}</p>}
  </div>;
}

function Records({ r }: { r: Stats["records"] }) {
  const { go } = useNav();
  const rows: { icon: LucideIcon; label: string; value: string; sub?: string; id?: string }[] = [];
  if (r.longest) rows.push({ icon: Ruler, label: t("Longest flight"), value: `${num(r.longest.km)} km`, sub: `${route(r.longest)} · ${dateText(r.longest.date)}`, id: r.longest.id });
  if (r.shortest) rows.push({ icon: Plane, label: t("Shortest flight"), value: `${num(r.shortest.km)} km`, sub: `${route(r.shortest)} · ${dateText(r.shortest.date)}`, id: r.shortest.id });
  if (r.earliest) rows.push({ icon: Sunrise, label: t("Earliest departure"), value: r.earliest.time, sub: `${route(r.earliest)} · ${dateText(r.earliest.date)}`, id: r.earliest.id });
  if (r.first) rows.push({ icon: FlagIcon, label: t("First flight"), value: dateText(r.first.date), sub: `${route(r.first)} · ${r.first.number}`, id: r.first.id });
  if (r.busiestMonth) rows.push({ icon: CalendarDays, label: t("Busiest month"), value: monthText(r.busiestMonth.month), sub: plural(r.busiestMonth.count, "{n} flight", "{n} flights") });
  if (!rows.length) return <p className="text-sm text-muted-foreground">{t("Nothing to show yet.")}</p>;
  return <ul className="-mx-2 flex flex-col">{rows.map((x) => {
    const body = <>
      <x.icon className="size-4 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col"><span className="text-sm">{x.label}</span>{x.sub && <span className="truncate text-xs text-muted-foreground" translate="no">{x.sub}</span>}</span>
      <span className="shrink-0 text-sm font-medium tabular-nums whitespace-nowrap">{x.value}</span>
    </>;
    return <li key={x.label}>{x.id
      ? <button type="button" onClick={() => go(`flight/${x.id}`)} className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-accent">{body}</button>
      : <div className="flex items-center gap-3 px-2 py-2">{body}</div>}</li>;
  })}</ul>;
}
