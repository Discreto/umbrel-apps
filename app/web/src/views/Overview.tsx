import type { Summary, TransactionView } from "@finances/shared";
import type { ChartConfiguration } from "chart.js";
import { ArrowLeftRight, ArrowRight, Check, CircleCheck, House, Loader2, TriangleAlert, Upload } from "lucide-react";
import iconUrl from "../assets/icon.svg";
import { ShowExampleButton } from "@/components/example";
import { useEffect, useMemo, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Avatar, Badge, BarList, CategoryChip, ChartCanvas, DeltaPill, Field, Flag, GRID, PageHeader, POSITIVE, PointsPill, Section, Stat, amountClass, euroLabel, euroTick, financeChartPalette, signClass, useChartTheme } from "@/components/finance";
import { api, qs } from "@/lib/api";
import { useData } from "@/lib/data";
import { dateLabel, euroInput, money, moneySigned, monthLabel, pct } from "@/lib/format";
import { monthsShort } from "@/lib/format";
import { monthShort } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { cn } from "@/lib/utils";
import { CashFlowSection } from "@/components/cashflow";
import { GoalsSection } from "@/components/goals";
import { HoldingsSection } from "@/components/holdings";
import { NetWorthSection } from "@/components/networth";
import { TagSection } from "@/components/tags";
import { MonthView } from "./month";

// remembered while the app is open
let period = "12m";
let mode: "month" | "overview" | "compare" = "month";
let compareYears: string[] | null = null;
let sameMonths = true;

const periodRange = (p: string) => (p === "all" ? { start: "1900-01-01", end: "2999-12-31" } : /^\d{4}$/.test(p) ? { start: `${p}-01-01`, end: `${p}-12-31` } : {});
const endOfMonth = (ym: string) => `${ym}-${String(new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0).getDate()).padStart(2, "0")}`;
const shiftYm = (ym: string, k: number) => { const t = +ym.slice(0, 4) * 12 + +ym.slice(5, 7) - 1 + k; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`; };

/** The period before the selected one, same length; for an unfinished year, the same months of the year before. */
function previousRange(p: string, s: Summary) {
  if (p === "all" || !s.months.length) return null;
  const first = s.months[0], last = s.months[s.months.length - 1];
  if (/^\d{4}$/.test(p)) return { start: `${+p - 1}-01-01`, end: endOfMonth(`${+p - 1}-${last.slice(5, 7)}`) };
  return { start: `${shiftYm(first, -s.months.length)}-01`, end: endOfMonth(shiftYm(first, -1)) };
}

/** Pill-shaped period / year selector. */
function Chips({ items, isOn, onPick }: { items: [string, string][]; isOn: (k: string) => boolean; onPick: (k: string) => void }) {
  return <div className="chips segmented mb-2">{items.map(([k, v]) =>
    <button key={k} aria-pressed={isOn(k)} onClick={() => onPick(k)}>{v}</button>)}</div>;
}

export default function Overview() {
  const { settings } = useData();
  const [years, setYears] = useState<string[] | null>(null);
  const [, force] = useState(0);
  const rerender = () => force((n) => n + 1);
  useEffect(() => { api<string[]>("/years").then(setYears); }, []);
  if (!years) return null;
  if (!settings.transaction_count) return <Welcome />;
  return (
    <>
      <PageHeader title={settings.household_name && settings.household_name !== "Us" ? `Welcome back, ${settings.household_name}` : "Welcome back"}
        description={mode === "compare" ? "Your years side by side" : mode === "month" ? "What went out this month, and how it compares" : "Here's what's happening with your finances"} action={
        <Tabs value={mode} onValueChange={(v) => { mode = v as typeof mode; rerender(); }}>
          <TabsList><TabsTrigger value="month">Month</TabsTrigger><TabsTrigger value="overview">Overview</TabsTrigger><TabsTrigger value="compare">Compare years</TabsTrigger></TabsList>
        </Tabs>} />
      {mode === "compare" ? <Compare years={years} /> : mode === "month" ? <MonthView /> : <Period years={years} />}
    </>
  );
}

/** First launch: a short setup wizard. Nothing to configure on the server, no files to edit. */
function Welcome() {
  const { settings, countries, reload } = useData();
  const { go } = useNav();
  const [step, setStep] = useState(0);
  const [about, setAbout] = useState({ household: settings.household_name && settings.household_name !== "Us" ? settings.household_name : "", home: settings.home_country || "NL", pv: "" });
  const [files, setFiles] = useState<{ name: string; text: string; ok: boolean }[]>([]);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const added = files.some((f) => f.ok);
  const saveAbout = async () => {
    await api("/settings", { method: "PUT", json: { household_name: about.household.trim() || "Us", home_country: about.home, ...(about.pv.trim() ? { property_value_cents: euroInput(about.pv) } : {}) } });
    await reload(); setStep(1);
  };
  const upload = async (list: File[]) => {
    setBusy(true);
    for (const file of list) {
      const form = new FormData(); form.append("file", file); form.append("account", "");
      try {
        const r = await api("/import", { method: "POST", body: form });
        setFiles((f) => [...f, r.needsMapping ? { name: file.name, ok: false, text: "Columns not recognised: open Upload to pick them" } : { name: file.name, ok: true, text: `${r.bank} · ${r.added} transactions · ${dateLabel(r.from)} – ${dateLabel(r.to)}` }]);
      } catch (e) { setFiles((f) => [...f, { name: file.name, ok: false, text: (e as Error).message }]); }
    }
    setBusy(false);
  };
  const steps = ["About you", "Bank files", "Done"];
  return <div className="wizard mx-auto max-w-2xl py-4 md:py-10">
    <div className="mb-8 flex flex-col items-center text-center">
      <img src={iconUrl} alt="" className="mb-4 size-16 rounded-2xl shadow-lg" />
      <h1 className="text-3xl font-medium tracking-tight">Welcome to MyFinances</h1>
      <p className="mt-2 max-w-md text-muted-foreground">Your bank exports, spending, holidays and mortgage in one private place. Everything stays on your Umbrel.</p>
    </div>
    <ol className="mb-6 flex items-center justify-center gap-2 text-sm">{steps.map((label, i) => <li key={label} className="flex items-center gap-2">
      <span className={cn("flex size-6 items-center justify-center rounded-full text-xs font-medium ring-1", i < step ? "bg-primary text-primary-foreground ring-primary" : i === step ? "ring-primary text-primary" : "text-muted-foreground ring-border")}>{i < step ? <Check className="size-3.5" /> : i + 1}</span>
      <span className={cn("hidden sm:inline", i === step ? "font-medium" : "text-muted-foreground")}>{label}</span>
      {i < steps.length - 1 && <span className="mx-1 h-px w-6 bg-border sm:w-10" />}</li>)}</ol>
    <Card className="gap-5 bg-card/80 shadow-lg backdrop-blur-md">
      {step === 0 && <CardContent className="flex flex-col gap-5">
        <div><div className="font-medium">Make it yours</div><p className="text-sm text-muted-foreground">You can change all of this later in Settings.</p></div>
        <div className="grid gap-4 sm:grid-cols-2 [&_[data-slot=native-select-wrapper]]:w-full">
          <Field label="Household name"><Input type="text" placeholder="e.g. The Jansens" value={about.household} onChange={(e) => setAbout({ ...about, household: e.target.value })} /></Field>
          <Field label="Home country"><NativeSelect value={about.home} onChange={(e) => setAbout({ ...about, home: e.target.value })}>
            {countries.map((c) => <NativeSelectOption key={c.code} value={c.code}>{c.name}</NativeSelectOption>)}</NativeSelect></Field>
          <Field label="Home value (€, optional)" className="sm:col-span-2"><Input type="text" inputMode="decimal" placeholder="For net worth and loan-to-value, e.g. 450.000" value={about.pv} onChange={(e) => setAbout({ ...about, pv: e.target.value })} /></Field>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4"><div className="flex items-center gap-2 text-sm text-muted-foreground"><ShowExampleButton /><span className="hidden sm:inline">with made-up data</span></div><Button onClick={saveAbout}>Continue<ArrowRight /></Button></div>
      </CardContent>}
      {step === 1 && <CardContent className="flex flex-col gap-5">
        <div><div className="font-medium">Add your first bank export</div><p className="text-sm text-muted-foreground">CAMT.053 (XML) or CSV from ING, Rabobank, ABN AMRO, Revolut and most other banks. Several files at once is fine.</p></div>
        <label className={cn("flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors hover:bg-accent/40", over && "border-primary bg-primary/5")}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); upload([...e.dataTransfer.files]); }}>
          {busy ? <Loader2 className="size-7 animate-spin text-muted-foreground" /> : <Upload className="size-7 text-muted-foreground" />}
          <span className="font-medium">{busy ? "Reading…" : "Choose files or drop them here"}</span>
          <input type="file" multiple hidden accept=".xml,.csv,.txt,.tab,.053,text/csv,text/xml,application/xml" onChange={(e) => { upload([...(e.target.files || [])]); e.target.value = ""; }} />
        </label>
        {files.length > 0 && <ul className="flex flex-col divide-y rounded-lg border text-sm">{files.map((f, i) => <li key={i} className="flex items-start gap-2.5 px-3 py-2.5">
          {f.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0 text-positive" /> : <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-500" />}<div><div className="font-medium">{f.name}</div><div className="text-muted-foreground">{f.text}</div></div></li>)}</ul>}
        <div className="flex flex-wrap items-center justify-between gap-2"><Button variant="ghost" onClick={() => setStep(0)}>Back</Button>
          <div className="flex gap-2"><Button variant="ghost" onClick={() => go("upload")}>More upload options</Button><Button disabled={!added || busy} onClick={() => setStep(2)}>Continue<ArrowRight /></Button></div></div>
      </CardContent>}
      {step === 2 && <CardContent className="flex flex-col items-center gap-4 py-4 text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-primary/15 text-primary"><Check className="size-6" /></span>
        <div><div className="text-lg font-medium">You're all set</div><p className="text-sm text-muted-foreground">Your spending is categorised. Teach it with one-click rules, add holidays, subscriptions and your mortgage whenever you like.</p></div>
        <div className="flex flex-wrap justify-center gap-2"><Button variant="outline" onClick={async () => { await reload(); go("mortgage"); }}><House />Add mortgage</Button><Button onClick={async () => { await reload(); go("overview"); }}>Open dashboard<ArrowRight /></Button></div>
      </CardContent>}
    </Card>
    <p className="mt-4 text-center text-xs text-muted-foreground">Protected by your Umbrel login. Nothing is sent anywhere.</p>
  </div>;
}

function Period({ years }: { years: string[] }) {
  const { settings, catByName } = useData();
  const { go } = useNav();
  const ct = useChartTheme();
  const [p, setP] = useState(period === "12m" || period === "all" || years.includes(period) ? period : "12m");
  const [data, setData] = useState<{ s: Summary; prev: Summary | null; nw: any } | null>(null);
  useEffect(() => {
    period = p;
    (async () => {
      const [s, nw] = await Promise.all([api<Summary>(`/summary?${qs(periodRange(p))}`), api("/networth")]);
      const pr = previousRange(p, s);
      setData({ s, nw, prev: pr ? await api<Summary>(`/summary?${qs(pr)}`) : null });
    })();
  }, [p]);
  if (!data) return null;
  const { s, prev, nw } = data;
  const nMonths = Math.max(s.months.length, 1);
  const savingsRate = s.incomeCents > 0 ? (s.netCents / s.incomeCents) * 100 : 0;
  const cashFlow = Math.round(s.netCents / nMonths);
  const last = s.months.length - 1;
  const lastFlow = last >= 0 ? s.monthIncomeCents[last] - s.monthSeries.reduce((a, ser) => a + ser.values[last], 0) : 0;
  const chips: [string, string][] = [["12m", "Last 12 months"], ...years.map((y) => [y, y] as [string, string]), ["all", "All time"]];
  const toTx = (params: Record<string, string>) => go("transactions", params);
  return (
    <div className="flex flex-col gap-4">
      <div>
        <Chips items={chips} isOn={(k) => k === p} onPick={setP} />
        <div className="text-sm text-muted-foreground">{dateLabel(s.start)} – {dateLabel(s.end)}
          {prev && prev.count > 0 && <> · changes {p === "12m" ? "vs the 12 months before" : `vs same months of ${+p - 1}`}</>}</div>
      </div>
      <div className="kpis grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat dark label="Net worth" value={money(nw.netWorthCents, true)} hint={<>
          {nw.accounts.length > 0 && <>accounts {money(nw.cashCents, true)}{nw.propertyValueCents ? ` · home ${money(nw.propertyValueCents, true)}` : ""}{nw.mortgageBalanceCents ? ` − mortgage ${money(nw.mortgageBalanceCents, true)}` : ""}</>}
          {nw.missing.length > 0 && <div><a className="font-medium text-white underline-offset-4 hover:underline" href="#settings" onClick={(e) => { e.preventDefault(); go("settings"); }}>
            Add balance for {nw.missing.length} account{nw.missing.length > 1 ? "s" : ""}</a></div>}
        </>} />
        <Stat label="Monthly cash flow" valueClass={signClass(cashFlow)} value={moneySigned(cashFlow, true)}
          badge={prev && <DeltaPill now={cashFlow} before={Math.round(prev.netCents / Math.max(prev.months.length, 1))} />}
          hint={<>Average · last month <span className={cn("font-medium", signClass(lastFlow))}>{moneySigned(lastFlow, true)}</span></>} />
        <Stat label="Savings rate" valueClass={savingsRate >= 0 ? "" : "text-negative"} value={s.incomeCents ? pct(savingsRate) : "–"}
          badge={prev && prev.incomeCents > 0 && <PointsPill now={savingsRate} before={(prev.netCents / prev.incomeCents) * 100} />}
          hint={<><span className="font-medium text-positive">{money(s.incomeCents, true)}</span> in · saved <span className={cn("font-medium", signClass(s.netCents))}>{money(s.netCents, true)}</span></>} />
        <Stat label="Total expenses" value={money(s.spendCents, true)} badge={prev && <DeltaPill now={s.spendCents} before={prev.spendCents} invert />}
          hint={`${money(Math.round(s.spendCents / nMonths), true)} per month · ${nMonths} months`} />
      </div>
      {s.transfersCents > 0 && <Alert><ArrowLeftRight /><AlertDescription><span><span className="privacy-sensitive inline-block">{money(s.transfersCents, true)}</span> moved between your own accounts isn't counted as income or expenses.</span></AlertDescription></Alert>}
      {s.uncategorized > 0 && <Alert className="flex items-center border-amber-500/40 [&>svg]:text-amber-500"><TriangleAlert />
        <AlertDescription className="flex-1 text-foreground"><span><b>{s.uncategorized}</b> transactions in this period have no category yet.</span></AlertDescription>
        <Button size="sm" variant="outline" className="ml-auto" onClick={() => toTx({ category: "none" })}>Categorize</Button></Alert>}
      <NetWorthSection period={p} />
      <HoldingsSection />
      <GoalsSection />
      <CashFlowSection start={s.start} end={s.end} onPick={toTx} />
      <BreakdownAndLedger s={s} />
      <TagSection start={s.start} end={s.end} onOpen={(id) => toTx({ tag: String(id) })} />
      <Section title="Spending per month" description="Stacked by category, with income as a line"><MonthChart s={s} /></Section>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="By category" description={s.byCategory.some((c) => c.children.length) ? "Open a category with › to see its split" : undefined}>
          {s.byCategory.length ? <BarList totalCents={s.spendCents} items={s.byCategory.map((c) => ({
            key: c.name, amountCents: c.amountCents, color: c.color, label: <><Badge color={c.color} icon={c.icon} size={26} /><span>{c.name}</span></>,
            onClick: () => toTx({ category: c.id === null ? "none" : String(c.id) }),
            children: c.children.map((k) => ({ key: k.name, amountCents: k.amountCents, color: k.color, label: <><Badge color={k.color} icon={k.icon} size={22} /><span>{k.name}</span></>, onClick: () => toTx({ category: String(k.id) }) })),
          }))} /> : <p className="text-sm text-muted-foreground">No spending in this period.</p>}
        </Section>
        <Section title="By country" description="From card payments abroad and the holidays you add">
          {s.byCountry.length ? <BarList totalCents={s.spendCents} items={s.byCountry.map((c) => ({
            key: c.code, amountCents: c.amountCents, color: c.code === settings.home_country ? ct.muted : financeChartPalette[0],
            label: <><Flag code={c.code} /><span>{c.name}{c.code === settings.home_country && <span className="ml-1 text-xs font-normal text-muted-foreground">home</span>}</span></>, onClick: () => toTx({ country: c.code }),
          }))} /> : <p className="text-sm text-muted-foreground">No spending in this period.</p>}
        </Section>
      </div>
      {Object.entries(s.subSeries).map(([parent, series]) => {
        const top = s.byCategory.find((c) => c.name === parent)!;
        return <Section key={parent} title={<><Badge color={catByName(parent)?.color || top.color} icon={top.icon} size={26} /> {parent} split</>}
          action={<span className="text-sm text-muted-foreground tabular-nums">{money(top.amountCents, true)} · {money(Math.round(top.amountCents / nMonths), true)}/month</span>}>
          <div className="grid items-center gap-6 lg:grid-cols-[minmax(240px,1fr)_2fr]">
            <div className="-mx-2 flex flex-col">{top.children.map((c) => <button key={c.name} className="flex items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-accent/60" onClick={() => toTx({ category: String(c.id) })}>
              <Badge color={c.color} icon={c.icon} size={32} /><div className="min-w-0 flex-1"><div className="text-sm font-medium">{c.name}</div>
                <div className="text-xs text-muted-foreground">{pct((c.amountCents / top.amountCents) * 100)} · {money(Math.round(c.amountCents / nMonths))}/month</div></div>
              <div className="privacy-sensitive text-sm font-medium tabular-nums">{money(c.amountCents, true)}</div></button>)}</div>
            <ChartCanvas config={stacked(s.months, series, false)} />
          </div>
        </Section>;
      })}
    </div>
  );
}

function stacked(months: string[], series: { name: string; color: string; values: number[] }[], legend: boolean, income?: number[]): ChartConfiguration {
  return {
    type: "bar",
    data: { labels: months.map(monthLabel), datasets: [
      ...series.map((ser) => ({ label: ser.name, data: ser.values, backgroundColor: ser.color, stack: "spend", borderRadius: 3, maxBarThickness: 36 })),
      ...(income ? [{ label: "Income", data: income, type: "line" as const, borderColor: POSITIVE, backgroundColor: POSITIVE, pointRadius: 0, pointHoverRadius: 4, tension: 0.35, borderWidth: 2 }] : []),
    ] as any },
    options: { maintainAspectRatio: false, interaction: { mode: "index", intersect: false },
      scales: { x: { stacked: true, grid: { display: false }, border: { display: false } }, y: { stacked: true, ticks: { callback: euroTick, maxTicksLimit: 6 }, grid: { color: GRID }, border: { display: false } } },
      plugins: { legend: { display: legend, position: "bottom" }, tooltip: { filter: (i) => Number(i.raw) > 0, callbacks: { label: euroLabel } } } },
  };
}
function MonthChart({ s }: { s: Summary }) {
  const config = useMemo(() => stacked(s.months, s.monthSeries, window.innerWidth > 700, s.monthIncomeCents), [s]);
  return <ChartCanvas config={config} height={300} />;
}

/** Spending by category (ring chart) next to a searchable, filterable list of recent transactions. */
function BreakdownAndLedger({ s }: { s: Summary }) {
  const { sortedCategories } = useData();
  const { go } = useNav();
  const ct = useChartTheme();
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [rows, setRows] = useState<{ items: TransactionView[]; total: number; sumCents: number } | null>(null);
  useEffect(() => { const t = setTimeout(() => setQuery(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  useEffect(() => { api(`/transactions?${qs({ start: s.start, end: s.end, limit: 12, q: query, category })}`).then(setRows); }, [s, query, category]);
  const top = s.byCategory.slice(0, 8);
  const rest = s.byCategory.slice(8).reduce((a, c) => a + c.amountCents, 0);
  const donut = rest ? [...top, { id: -1, name: "Other categories", color: "#71717b", icon: "circle-help", amountCents: rest, children: [] }] : top;
  const pick = (id: number | null) => { if (id === -1) return; const k = id === null ? "none" : String(id); setCategory((c) => (c === k ? "" : k)); };
  const config = useMemo<ChartConfiguration>(() => ({
    type: "doughnut",
    data: { labels: donut.map((c) => c.name), datasets: [{ data: donut.map((c) => c.amountCents), backgroundColor: donut.map((c) => c.color), borderColor: ct.card, borderWidth: 3, hoverOffset: 6, borderRadius: 4 }] },
    options: { maintainAspectRatio: false, cutout: "74%", plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => ` ${c.label}: ${money(Number(c.raw))} (${pct((Number(c.raw) / s.spendCents) * 100)})` } } },
      onClick: (_e, els) => { if (els.length) pick(donut[els[0].index].id); } },
  }), [s, ct]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(320px,2fr)_3fr]">
      <Section title="Spending by category" description="Tap a category to filter the list">
        {s.byCategory.length ? <>
          <div className="relative mx-auto max-w-[240px]"><ChartCanvas config={config} height={210} />
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"><span className="privacy-sensitive text-2xl font-medium tabular-nums">{money(s.spendCents, true)}</span><span className="text-xs text-muted-foreground">spent</span></div></div>
          <div className="legend -mx-2 mt-4 flex flex-col">{donut.map((c) => {
            const on = category === (c.id === null ? "none" : String(c.id));
            return <button key={c.name} aria-pressed={on} onClick={() => pick(c.id)}
              className={cn("grid grid-cols-[auto_1fr_auto_3.5rem] items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/60", on && "bg-accent")}>
              <Badge color={c.color} icon={c.icon} size={26} /><span className="truncate font-medium">{c.name}</span><span className="privacy-sensitive tabular-nums">{money(c.amountCents, true)}</span>
              <span className="text-right text-xs text-muted-foreground tabular-nums">{pct((c.amountCents / s.spendCents) * 100)}</span></button>;
          })}</div>
        </> : <p className="text-sm text-muted-foreground">No spending in this period.</p>}
      </Section>
      <Section title="Recent transactions" contentClassName="flex flex-col gap-3"
        action={<Button variant="ghost" size="sm" onClick={() => go("transactions", { ...(category ? { category } : {}), ...(query ? { q: query } : {}) })}>See all <ArrowRight /></Button>}>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input type="search" placeholder="Search merchant or description…" value={q} onChange={(e) => setQ(e.target.value)} className="sm:flex-[2]" />
          <div className="sm:flex-1 [&>div]:w-full"><NativeSelect value={category} onChange={(e) => setCategory(e.target.value)}>
            <NativeSelectOption value="">All categories</NativeSelectOption><NativeSelectOption value="none">Uncategorized</NativeSelectOption>
            {sortedCategories().map((c) => <NativeSelectOption key={c.id} value={c.id}>{c.parentId ? "   › " : ""}{c.name}</NativeSelectOption>)}
          </NativeSelect></div>
        </div>
        <div className="overflow-hidden rounded-lg border"><Table>
          <TableHeader className="bg-container-inset"><TableRow><TableHead className="w-16">Date</TableHead><TableHead>Merchant</TableHead><TableHead className="hidden md:table-cell xl:hidden 2xl:table-cell">Category</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader>
          <TableBody>{rows && (rows.items.length ? rows.items.map((t) => <TableRow key={t.id}>
            <TableCell className="text-muted-foreground">{+t.date.slice(8, 10)} {monthShort(+t.date.slice(5, 7) - 1)}</TableCell>
            <TableCell><div className="flex min-w-0 items-center gap-3"><Avatar name={t.merchant || t.counterparty} categoryId={t.categoryId} domain={t.logoDomain} />
              <span className="max-w-[16rem] truncate font-medium">{t.merchant || t.counterparty || "—"}</span></div></TableCell>
            <TableCell className="hidden md:table-cell xl:hidden 2xl:table-cell"><CategoryChip id={t.categoryId} transfer={!!t.transferId} /></TableCell>
            <TableCell className={cn("privacy-sensitive text-right font-medium tabular-nums", amountClass(t.amountCents, !!t.transferId))}>{moneySigned(t.amountCents)}</TableCell></TableRow>)
            : <TableRow><TableCell colSpan={4} className="h-20 text-center text-muted-foreground">No transactions match.</TableCell></TableRow>)}</TableBody>
        </Table></div>
        {rows && <div className="text-xs text-muted-foreground">{rows.total > rows.items.length ? `Showing ${rows.items.length} of ${rows.total}` : `${rows.total} transaction${rows.total === 1 ? "" : "s"}`} · net {money(rows.sumCents)}</div>}
      </Section>
    </div>
  );
}

// ---------------------------------------------------------------- compare years
const YEAR_COLORS = [...financeChartPalette, "#9f9fa9", "#ec4899"];

function Compare({ years }: { years: string[] }) {
  const [sel, setSel] = useState<string[]>(() => (compareYears && compareYears.every((y) => years.includes(y)) ? compareYears : years.slice(0, 3)));
  const [same, setSame] = useState(sameMonths);
  const [sums, setSums] = useState<{ sums: Summary[]; partial: boolean; lastMonth: number } | null>(null);
  const sorted = [...sel].sort();
  useEffect(() => {
    compareYears = sel; sameMonths = same;
    (async () => {
      let res = await Promise.all(sorted.map((y) => api<Summary>(`/summary?${qs({ start: `${y}-01-01`, end: `${y}-12-31` })}`)));
      const latest = res[res.length - 1];
      const lastMonth = latest.months.length ? +latest.months[latest.months.length - 1].slice(5, 7) : 12;
      if (lastMonth < 12 && same) res = await Promise.all(sorted.map((y) => api<Summary>(`/summary?${qs({ start: `${y}-01-01`, end: endOfMonth(`${y}-${String(lastMonth).padStart(2, "0")}`) })}`)));
      setSums({ sums: res, partial: lastMonth < 12, lastMonth });
    })();
  }, [sel.join(), same]); // eslint-disable-line react-hooks/exhaustive-deps
  if (years.length < 2) return <Card><Empty><EmptyHeader><EmptyTitle>Only one year so far</EmptyTitle>
    <EmptyDescription>Upload bank files from another year to compare years side by side.</EmptyDescription></EmptyHeader></Empty></Card>;
  const toggle = (y: string) => setSel((s) => (s.includes(y) ? (s.length > 1 ? s.filter((x) => x !== y) : s) : [...s, y]));
  if (!sums) return null;
  const S = sums.sums, n = (s: Summary) => Math.max(s.months.length, 1);
  const lastTwo = S.length >= 2 ? [S[S.length - 1], S[S.length - 2]] : null;
  const num = "text-right tabular-nums";
  const metric = (label: string, f: (s: Summary) => number, invert = false, fmt: (v: number) => string = (v) => money(Math.round(v), true)) => (
    <TableRow><TableCell className="font-medium">{label}</TableCell>{S.map((s, i) => <TableCell key={i} className={num}>{fmt(f(s))}</TableCell>)}
      <TableCell className="text-right">{lastTwo && <DeltaPill now={f(lastTwo[0])} before={f(lastTwo[1])} invert={invert} />}</TableCell></TableRow>);
  type Row = { name: string; color: string; icon: string; values: number[]; kids: Map<string, Row> };
  const tops = new Map<string, Row>();
  S.forEach((s, yi) => s.byCategory.forEach((c) => {
    const t = tops.get(c.name) || { name: c.name, color: c.color, icon: c.icon, values: S.map(() => 0), kids: new Map() };
    t.values[yi] = c.amountCents;
    c.children.forEach((k) => { const kk = t.kids.get(k.name) || { name: k.name, color: k.color, icon: k.icon, values: S.map(() => 0), kids: new Map() }; kk.values[yi] = k.amountCents; t.kids.set(k.name, kk); });
    tops.set(c.name, t);
  }));
  const byLatest = (a: Row, b: Row) => b.values[b.values.length - 1] - a.values[a.values.length - 1];
  const rows = [...tops.values()].sort(byLatest);
  const catRow = (c: Row, sub = false) => <TableRow key={(sub ? "k-" : "") + c.name} className={sub ? "text-muted-foreground" : ""}>
    <TableCell><span className={cn("flex items-center gap-2.5", sub ? "pl-8" : "font-medium text-foreground")}><Badge color={c.color} icon={c.icon} size={sub ? 22 : 26} />{c.name}</span></TableCell>
    {c.values.map((v, i) => <TableCell key={i} className={num}>{v ? money(v, true) : <span className="text-muted-foreground">–</span>}</TableCell>)}
    <TableCell className="text-right">{c.values.length >= 2 && <DeltaPill now={c.values[c.values.length - 1]} before={c.values[c.values.length - 2]} invert />}</TableCell></TableRow>;
  const monthCfg: ChartConfiguration = {
    type: "line",
    data: { labels: monthsShort(), datasets: S.map((s, i) => {
      const byMonth = new Map(s.months.map((m, mi) => [+m.slice(5, 7), s.monthSeries.reduce((a, ser) => a + ser.values[mi], 0)]));
      return { label: sorted[i], data: monthsShort().map((_, mi) => byMonth.get(mi + 1) ?? null), borderColor: YEAR_COLORS[i % YEAR_COLORS.length], backgroundColor: YEAR_COLORS[i % YEAR_COLORS.length],
        tension: 0.35, pointRadius: 0, pointHoverRadius: 4, borderWidth: i === S.length - 1 ? 3 : 2 };
    }) },
    options: { maintainAspectRatio: false, interaction: { mode: "index", intersect: false }, scales: { y: { beginAtZero: true, ticks: { callback: euroTick, maxTicksLimit: 6 }, grid: { color: GRID }, border: { display: false } }, x: { grid: { display: false }, border: { display: false } } },
      plugins: { legend: { position: "bottom" }, tooltip: { callbacks: { label: euroLabel } } } },
  };
  const top8 = rows.slice(0, 8);
  const catCfg: ChartConfiguration = {
    type: "bar",
    data: { labels: top8.map((c) => c.name), datasets: sorted.map((y, i) => ({ label: y, data: top8.map((c) => c.values[i]), backgroundColor: YEAR_COLORS[i % YEAR_COLORS.length], borderRadius: 4, maxBarThickness: 18 })) },
    options: { maintainAspectRatio: false, indexAxis: "y", interaction: { mode: "index", intersect: false }, scales: { x: { ticks: { callback: euroTick, maxTicksLimit: 6 }, grid: { color: GRID }, border: { display: false } }, y: { grid: { display: false }, border: { display: false } } },
      plugins: { legend: { position: "bottom" }, tooltip: { callbacks: { label: euroLabel } } } },
  };
  return (
    <div className="flex flex-col gap-4">
      <div>
        <Chips items={[...years].reverse().map((y) => [y, y] as [string, string])} isOn={(y) => sel.includes(y)} onPick={toggle} />
        {sums.partial && <label className="flex items-center gap-2 text-sm text-muted-foreground"><Checkbox checked={same} onCheckedChange={(v) => setSame(v === true)} />
          Compare January–{monthShort(sums.lastMonth - 1)} only ({sorted[sorted.length - 1]} isn't complete yet)</label>}
      </div>
      <Section title="Totals"><div className="privacy-sensitive overflow-x-auto rounded-lg border"><Table>
        <TableHeader className="bg-container-inset"><TableRow><TableHead />{sorted.map((y, i) => <TableHead key={y} className="text-right"><span className="mr-1.5 inline-block size-2 rounded-[2px]" style={{ background: YEAR_COLORS[i % YEAR_COLORS.length] }} />{y}</TableHead>)}<TableHead className="text-right">Change</TableHead></TableRow></TableHeader>
        <TableBody>
          {metric("Income", (s) => s.incomeCents)}{metric("Spending", (s) => s.spendCents, true)}{metric("Saved", (s) => s.netCents)}
          {metric("Savings rate", (s) => (s.incomeCents ? (s.netCents / s.incomeCents) * 100 : 0), false, pct)}
          {metric("Avg. spend / month", (s) => s.spendCents / n(s), true)}
        </TableBody></Table></div></Section>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Spending per month"><ChartCanvas config={monthCfg} height={300} /></Section>
        <Section title="Biggest categories"><ChartCanvas config={catCfg} height={300} /></Section>
      </div>
      <Section title="Per category" description="Change compares the last two selected years. Green means you spent less.">
        <div className="privacy-sensitive overflow-x-auto rounded-lg border"><Table>
          <TableHeader className="bg-container-inset"><TableRow><TableHead>Category</TableHead>{sorted.map((y) => <TableHead key={y} className="text-right">{y}</TableHead>)}<TableHead className="text-right">Change</TableHead></TableRow></TableHeader>
          <TableBody>{rows.map((t) => [catRow(t), ...[...t.kids.values()].sort(byLatest).map((k) => catRow(k, true))])}</TableBody>
        </Table></div></Section>
    </div>
  );
}
