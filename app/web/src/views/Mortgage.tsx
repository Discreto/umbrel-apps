import type { MortgageOverview, MortgagePartSummary } from "@finances/shared";
import { Landmark } from "lucide-react";
import { useData } from "@/lib/data";
import { useNav } from "@/lib/router";
import type { ChartConfiguration } from "chart.js";
import { AlarmClock, Check, ChevronDown, ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AMBER, BLUE, ChartCanvas, ConfirmButton, Field, FormGrid, FormPanel, GRID, PageHeader, POSITIVE, Section, Stat, euroLabel, euroTick } from "@/components/finance";
import { api } from "@/lib/api";
import { bpInput, bpLabel, bpToInput, centsToInput, dateLabel, euroInput, money, monthLong, pct } from "@/lib/format";
import { locale, monthShort } from "@/lib/i18n";
import { useToast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { FoldAllButton, FoldProvider, FoldSection } from "@/components/fold";
import { APP } from "@/app.config";
import { MortgageSimulator, pctLabel } from "./mortgage-simulator";

const TYPE_LABEL: Record<string, string> = { annuity: "Annuity (annuïteit)", linear: "Linear (lineair)", interest_only: "Interest-only (aflossingsvrij)" };
const monthsToText = (n: number) => { const y = Math.floor(n / 12), m = n % 12; return [y ? `${y} year${y > 1 ? "s" : ""}` : "", m ? `${m} month${m > 1 ? "s" : ""}` : ""].filter(Boolean).join(" and "); };
const num = "text-right tabular-nums";

export default function Mortgage() {
  const toast = useToast();
  const [overview, setM] = useState<Overview | null>(null);
  let m = overview;
  const { go } = useNav();
  const { catByName } = useData();
  const seePayments = () => go("transactions", { category: String(catByName("Mortgage")?.id ?? "") });
  const [form, setForm] = useState<Partial<MortgagePartSummary> | null>(null);
  const [extra, setExtra] = useState(false);
  const [openYears, setOpenYears] = useState<Set<string>>(new Set([String(new Date().getFullYear())]));
  // which loan part the page is about: null = all of them together
  const [sel, setSel] = useState<number | null>(() => { try { const v = Number(localStorage.getItem(`${APP.id}.mortgage.part`)); return v > 0 ? v : null; } catch { return null; } });
  const [scoped, setScoped] = useState<Overview | null>(null);
  const pick = (id: number | null) => { setSel(id); try { localStorage.setItem(`${APP.id}.mortgage.part`, id ? String(id) : ""); } catch { /* per-viewer convenience only */ } };
  const load = () => api<Overview>("/mortgage").then((o) => { setM(o); window.dispatchEvent(new Event("accounts-changed")); if (sel && !o.parts.some((p) => p.id === sel)) pick(null); });
  useEffect(() => { load(); }, []);
  // a loan picked in the side panel while this page is open
  useEffect(() => { const on = (e: Event) => pick((e as CustomEvent<number | null>).detail ?? null); window.addEventListener("mortgage-part", on); return () => window.removeEventListener("mortgage-part", on); }, []);
  useEffect(() => {
    setScoped(null);
    if (sel && m?.parts.some((p) => p.id === sel)) api<Overview>(`/mortgage?part=${sel}`).then(setScoped, () => pick(null));
  }, [sel, m]);
  if (!m) return null;
  if (!m.parts.length) return <><PageHeader title="Mortgage" description="Add your mortgage to see what's left, how much interest you'll pay and how extra repayments help." />
    {m.bank && <FoundInBank bank={m.bank} onSee={seePayments} />}
    <PartForm onSaved={load} suggestedName={m.bank?.lender} />
    <p className="mt-3 text-sm text-muted-foreground">Tip: Dutch mortgages often have several loan parts (leningdelen). Add each part separately; they're on your yearly mortgage statement.</p></>;
  const all = m;
  const one = sel ? all.parts.find((p) => p.id === sel) ?? null : null;
  if (one && !scoped) return null;
  if (one && scoped) m = scoped;
  const t = m.totals as Record<string, any>;
  const paidPct = t.originalCents ? (t.repaidCents / t.originalCents) * 100 : 0;
  const hasTax = m.parts.some((p) => p.taxReliefBp > 0);
  const hasBank = m.months.some((r) => r.bankPaidCents !== null);
  const soon = (d: string | null) => !!d && d >= `${m.today}-01` && d <= `${+m.today.slice(0, 4) + 1}${m.today.slice(4)}-31`;
  const byYear = new Map<string, typeof m.months>();
  m.months.forEach((r) => byYear.set(r.month.slice(0, 4), [...(byYear.get(r.month.slice(0, 4)) || []), r]));
  const bankDiff = m.months.reduce((a, r) => a + (r.differenceCents ?? 0), 0);
  const nowYear = m.today.slice(0, 4);
  const limitCents = Number(all.totals.extraLimitCents) || 0;
  const thisYear = all.extraYears.find((y) => y.year === nowYear);
  const overYears = all.extraYears.filter((y) => y.overCents > 0);
  const stacked = !one && m.parts.length > 1;
  const PART_COLOURS = [BLUE, "#7a5af8", "#06aed4", "#ee46bc", "#16b364", "#ef6820"];
  const partBalance = (p: MortgagePartSummary, y: string) => p.balanceByYear[y] ?? (y < p.startDate.slice(0, 4) ? p.principalCents : 0);
  const balanceCfg: ChartConfiguration = {
    type: "line",
    data: { labels: m.years.map((y) => y.year), datasets: stacked ? [
      ...m.parts.map((p, i) => ({ label: p.name, data: m!.years.map((y) => partBalance(p, y.year)), borderColor: PART_COLOURS[i % PART_COLOURS.length], backgroundColor: `${PART_COLOURS[i % PART_COLOURS.length]}33`,
        fill: i === 0 ? "origin" : "-1", stack: "parts", pointRadius: 0, tension: 0.2, borderWidth: 2 }) as any),
    ] : [
      { label: "With your extra repayments", data: m.years.map((y) => y.balanceCents), borderColor: BLUE, backgroundColor: "rgba(59, 130, 246, 0.14)", fill: true, pointRadius: 0, tension: 0.2, borderWidth: 2,
        segment: { borderDash: (ctx: any) => (m.years[ctx.p0DataIndex].year >= nowYear ? [5, 4] : undefined) } } as any,
      ...(t.extrasTotalCents ? [{ label: "Without them", data: m.years.map((y) => y.baseBalanceCents), borderColor: "#71717b", pointRadius: 0, tension: 0.2, borderWidth: 2, borderDash: [3, 3] }] : []),
    ] },
    options: { maintainAspectRatio: false, interaction: { mode: "index", intersect: false }, plugins: { legend: { display: stacked || !!t.extrasTotalCents, position: "bottom" }, tooltip: { callbacks: { label: euroLabel } } },
      scales: { y: { stacked, beginAtZero: true, ticks: { callback: euroTick }, grid: { color: GRID }, border: { display: false } }, x: { grid: { display: false }, border: { display: false }, ticks: { maxTicksLimit: 8 } } } },
  };
  const yearCfg: ChartConfiguration = {
    type: "bar",
    data: { labels: m.years.map((y) => y.year), datasets: [
      { label: "Interest", data: m.years.map((y) => y.interestCents), backgroundColor: AMBER, stack: "a", borderRadius: 2 },
      { label: "Repayment", data: m.years.map((y) => y.principalCents), backgroundColor: BLUE, stack: "a", borderRadius: 2 },
      { label: "Extra", data: m.years.map((y) => y.extraCents), backgroundColor: POSITIVE, stack: "a", borderRadius: 2 },
    ] },
    options: { maintainAspectRatio: false, interaction: { mode: "index", intersect: false }, plugins: { legend: { position: "bottom" }, tooltip: { filter: (i) => Number(i.raw) > 0, callbacks: { label: euroLabel } } },
      scales: { x: { stacked: true, grid: { display: false }, border: { display: false }, ticks: { maxTicksLimit: 8 } }, y: { stacked: true, ticks: { callback: euroTick }, grid: { color: GRID }, border: { display: false } } } },
  };
  const diff = (v: number) => <span className={Math.abs(v) < 50 ? "text-muted-foreground" : v > 0 ? "text-negative" : "text-positive"}>{v > 0 ? "+" : ""}{money(v)}</span>;
  return (
    <FoldProvider storageKey={`${APP.id}.mortgage.folded`}>
      <PageHeader title="Mortgage" action={<div className="flex flex-wrap gap-2"><FoldAllButton /><Button onClick={() => setExtra(true)}><Plus />Extra repayment</Button><Button variant="outline" onClick={() => setForm({})}><Plus />Loan part</Button></div>} />
      <div className="flex flex-col gap-4">
        {all.parts.length > 1 && <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div className="segmented max-w-full" role="group" aria-label="Loan parts">
            <button type="button" aria-pressed={!one} onClick={() => pick(null)}>All loan parts</button>
            {all.parts.map((p) => <button key={p.id} type="button" aria-pressed={one?.id === p.id} onClick={() => pick(p.id)} translate="no">{p.name}</button>)}
          </div></div>}
        {extra && <ExtraForm parts={all.parts} roomCents={(year) => (limitCents ? Math.max(0, limitCents - (all.extraYears.find((y) => y.year === year)?.extraCents ?? 0)) : null)}
          onClose={() => setExtra(false)} onSaved={() => { setExtra(false); load(); }} />}
        {form && <PartForm dialog part={form.id ? form : undefined} onSaved={() => { setForm(null); load(); }} onCancel={() => setForm(null)} />}
        <section className="flex flex-col gap-4" aria-label="Summary">
          <h2 className="text-sm font-medium text-muted-foreground">{one ? <span translate="no">{one.name}</span> : "Summary"}</h2>
          <div className="stats grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Borrowed" value={money(t.originalCents, true)} hint={one ? TYPE_LABEL[one.type] : `${m.parts.length} loan part${m.parts.length > 1 ? "s" : ""}`} />
          <Stat label="Repaid" valueClass="text-positive" value={money(t.repaidCents, true)} hint={t.extrasTotalCents ? `Incl. ${money(t.extrasTotalCents, true)} extra` : pct(paidPct)} />
          <Stat label="Still to repay" value={money(t.balanceCents, true)} hint={one ? `At ${bpLabel(one.currentRateBp)} now` : t.ltvPercent !== null ? `Loan-to-value ${pct(t.ltvPercent)}` : "Add home value in Settings for LTV"} />
          <Stat label={one ? "Paid off" : "Mortgage-free"} value={monthLong(t.endMonth)} hint={t.monthsSaved > 0 ? `${monthsToText(t.monthsSaved)} sooner thanks to extra repayments` : `${Math.max(...m.parts.map((p) => p.monthsLeft))} payments left`} />
          <Stat label="This month (gross)" value={money(t.monthlyPaymentCents)} hint="Interest + repayment" />
          <Stat label="This month (net)" value={money(t.monthlyNetCents)} hint={hasTax ? "After tax relief" : "Set tax relief on the loan part"} />
          <Stat label="Interest" value={money(t.interestTotalCents, true)} hint={`${money(t.interestPaidCents, true)} paid · ${money(t.interestRemainingCents, true)} to come${hasTax ? ` · ${money(t.interestTotalNetCents, true)} after tax` : ""}`} />
          <Stat className="from-positive/10" label="Saved by extra repayments" valueClass="text-positive" value={money(t.interestSavedCents, true)} hint={`${hasTax ? `${money(t.interestSavedNetCents, true)} after tax · ` : ""}less interest than without them`} />
          </div>
          <Section title="Repaid so far" action={<span className="text-lg font-medium tabular-nums">{pct(paidPct)}</span>} contentClassName="space-y-2">
          <Progress value={paidPct} className="h-2.5" />
          <div className="privacy-sensitive flex flex-wrap justify-between gap-2 text-sm text-muted-foreground tabular-nums"><span>{money(t.repaidCents, true)} of {money(t.originalCents, true)}</span>{!one && t.equityCents !== null && <span>Home equity {money(t.equityCents, true)}</span>}</div>
          </Section>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Section title="Balance over time" description={stacked ? "Each loan part stacked; together they're what you still owe" : "Dashed: the months still to come"}><ChartCanvas config={balanceCfg} /></Section>
            <Section title="Interest vs. repayment per year"><ChartCanvas config={yearCfg} /></Section>
          </div>
        </section>
        <FoldSection id="parts" title={one ? "Loan part" : "Loan parts"} description="Interest is worked out per month and rounded to the cent, as banks charge it." contentClassName="flex flex-col gap-4">
          {(one ? all.parts.filter((p) => p.id === one.id) : all.parts).map((p) => <PartCard key={p.id} p={p} soon={soon(p.currentFixedUntil)} onEdit={() => setForm(p)} onChanged={load} toast={toast}
            roomCents={(year) => (limitCents ? Math.max(0, limitCents - (all.extraYears.find((y) => y.year === year)?.extraCents ?? 0)) : null)} />)}</FoldSection>
        {!one && <FoldSection id="limit" title="Penalty-free extra repayments" description={limitCents ? `Up to ${pctLabel(Number(t.extraLimitBp))} of what you borrowed, ${money(limitCents, true)}, per calendar year.` : "No yearly limit set."}
          action={<Button size="sm" variant="outline" onClick={() => go("settings")}>Change the limit</Button>} contentClassName="flex flex-col gap-3">
          {limitCents > 0 && thisYear && <><Progress value={Math.min(100, (thisYear.extraCents / limitCents) * 100)} className="h-2.5" />
            <div className="privacy-sensitive flex flex-wrap justify-between gap-2 text-sm text-muted-foreground tabular-nums"><span>{money(thisYear.extraCents, true)} repaid extra in {nowYear}</span><span>{money(thisYear.leftCents ?? 0, true)} left this year</span></div></>}
          {overYears.length > 0 && <Alert className="border-amber-500/40 [&>svg]:text-amber-500"><AlarmClock /><AlertDescription className="text-foreground">Over the limit in {overYears.map((y) => `${y.year} (${money(y.overCents, true)} too much)`).join(", ")}. Your bank may charge a fee (boete) on that part.</AlertDescription></Alert>}
        </FoldSection>}
        {!one && <MortgageSimulator m={m} onSettings={() => go("settings")} />}
        {!one && hasBank && <FoldSection id="bank" title="Check against your bank" description={<>{m.bank ? `${m.bank.count} payments to ${m.bank.lender} found in your bank files since ${dateLabel(m.bank.first)}, ` : "Payments "}compared with the schedule month by month. The interest per year also goes to Taxes.</>}
          action={<Button size="sm" variant="outline" onClick={seePayments}>See the payments</Button>}>
          <div className="flex flex-wrap gap-10"><div><div className="text-sm text-muted-foreground">Paid according to your bank</div><div className="text-xl font-medium tabular-nums">{money(t.bankPaidTotalCents, true)}</div></div>
            <div><div className="text-sm text-muted-foreground">Difference with the schedule</div><div className={cn("text-xl font-medium tabular-nums", Math.abs(bankDiff) < 100 ? "text-positive" : "text-negative")}>{money(bankDiff)}</div></div></div></FoldSection>}
        <FoldSection id="months" title="Month by month" description={<>Tap a year to open it. ✓ = paid. Gross = interest + repayment{hasTax ? "; net = gross minus tax relief" : ""}.</>}>
          <div className="mort-wrap privacy-sensitive max-h-[70vh] overflow-auto rounded-lg border [&_[data-slot=table-container]]:overflow-visible"><Table className="mort mortgage-table text-[13px]">
            <TableHeader className="sticky top-0 z-10 bg-muted [&_th]:bg-muted"><TableRow><TableHead>Month</TableHead><TableHead className={num}>Extra</TableHead><TableHead className={num}>Debt at start</TableHead><TableHead className={num}>Rate</TableHead><TableHead className={num}>Interest</TableHead><TableHead className={num}>Repayment</TableHead>
              <TableHead className={num}>Repaid total</TableHead><TableHead className={num}>Debt at end</TableHead>{hasTax && <TableHead className={num}>Tax relief</TableHead>}<TableHead className={num}>Gross</TableHead>{hasTax && <TableHead className={num}>Net</TableHead>}
              {hasBank && <><TableHead className={num}>Paid (bank)</TableHead><TableHead className={num}>Difference</TableHead></>}<TableHead>Note</TableHead></TableRow></TableHeader>
            {[...byYear.entries()].map(([y, rows]) => {
              const sum = (k: keyof (typeof rows)[number]) => rows.reduce((a, r) => a + ((r[k] as number) || 0), 0);
              const open = openYears.has(y);
              return <TableBody key={y} className={cn("year", open && "open")}>
                <TableRow className="year-row cursor-pointer bg-muted/30 font-medium" onClick={() => setOpenYears((s) => { const n = new Set(s); n.has(y) ? n.delete(y) : n.add(y); return n; })}>
                  <TableCell><span className="inline-flex items-center gap-1">{open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}<b>{y}</b> <span className="text-xs font-normal text-muted-foreground">{rows.length} mo</span></span></TableCell>
                  <TableCell className={num}>{sum("extraCents") ? money(sum("extraCents"), true) : ""}</TableCell>
                  <TableCell className={num}>{money(rows[0].debtStartCents, true)}</TableCell><TableCell /><TableCell className={num}>{money(sum("interestCents"), true)}</TableCell><TableCell className={num}>{money(sum("principalCents"), true)}</TableCell>
                  <TableCell className={num}>{money(rows[rows.length - 1].repaidCents, true)}</TableCell><TableCell className={num}>{money(rows[rows.length - 1].balanceCents, true)}</TableCell>
                  {hasTax && <TableCell className={num}>{money(sum("reliefCents"), true)}</TableCell>}<TableCell className={num}>{money(sum("paymentCents"), true)}</TableCell>{hasTax && <TableCell className={num}>{money(sum("netCents"), true)}</TableCell>}
                  {hasBank && <><TableCell className={num}>{rows.some((r) => r.bankPaidCents !== null) ? money(sum("bankPaidCents"), true) : ""}</TableCell><TableCell className={num}>{rows.some((r) => r.differenceCents !== null) ? diff(sum("differenceCents")) : ""}</TableCell></>}<TableCell /></TableRow>
                {open && rows.map((r) => <TableRow key={r.month} className={cn("m-row", r.done && "done text-muted-foreground", r.month === m.today && "now bg-accent font-medium text-foreground")}>
                  <TableCell className="pl-8"><span className="inline-flex items-center gap-1">{r.done && <Check className="size-3.5 text-positive" />}{monthShort(+r.month.slice(5, 7) - 1)} <span className="text-xs text-muted-foreground">{+r.date.slice(8, 10) || ""}</span></span></TableCell>
                  <TableCell className={num}>{r.extraCents ? <b className="text-positive">{money(r.extraCents, true)}</b> : ""}</TableCell><TableCell className={num}>{money(r.debtStartCents)}</TableCell><TableCell className={num}>{bpLabel(r.rateBp)}</TableCell>
                  <TableCell className={num}>{money(r.interestCents)}</TableCell><TableCell className={num}>{money(r.principalCents)}</TableCell><TableCell className={num}>{money(r.repaidCents)}</TableCell><TableCell className={num}>{money(r.balanceCents)}</TableCell>
                  {hasTax && <TableCell className={num}>{money(r.reliefCents)}</TableCell>}<TableCell className={num}>{money(r.paymentCents)}</TableCell>{hasTax && <TableCell className={num}>{money(r.netCents)}</TableCell>}
                  {hasBank && <><TableCell className={num}>{r.bankPaidCents !== null ? money(r.bankPaidCents) : ""}</TableCell><TableCell className={num}>{r.differenceCents !== null ? diff(r.differenceCents) : ""}</TableCell></>}
                  <TableCell className="note-cell max-w-56 truncate text-muted-foreground" title={r.note}>{r.note}</TableCell></TableRow>)}
              </TableBody>;
            })}
          </Table></div>
        </FoldSection>
      </div>
    </FoldProvider>
  );
}

/** The first month's interest, as the bank charged it (often a partial month); empty = worked out like any month. */
/**
 * The first payment's rate, as on the bank's statement (it can differ from the loan's rate, e.g. a partial
 * first month). Stored as the first month's interest, worked out from the rate and the amount borrowed.
 */
function FirstInterest({ p, onChanged, toast }: { p: MortgagePartSummary; onChanged: () => void; toast: (m: string, e?: boolean) => void }) {
  const [edit, setEdit] = useState<string | null>(null);
  const rateOf = (cents: number) => (cents * 12 * 100) / p.principalCents;
  const shown = p.firstInterestCents !== null && p.principalCents > 0 ? rateOf(p.firstInterestCents) : null;
  const save = async () => {
    const raw = edit!.trim().replace("%", "").replace(",", ".").trim();
    const rate = raw ? Number(raw) : null;
    if (rate !== null && (!Number.isFinite(rate) || rate < 0 || rate > 25)) return toast("Enter a rate like 4,10, or leave it empty", true);
    const cents = rate === null ? null : Math.round((p.principalCents * rate) / 100 / 12);
    const { id, name, type, principalCents, rateBp, startDate, termMonths, fixedUntil, taxReliefBp, extraMode } = p;
    try {
      await api(`/mortgage/parts/${id}`, { method: "PUT", json: { name, type, principalCents, rateBp, startDate, termMonths, fixedUntil, taxReliefBp, extraMode, firstInterestCents: cents } });
      toast(cents === null ? "First payment uses the loan's rate" : "First payment rate saved"); setEdit(null); onChanged();
    } catch (e) { toast((e as Error).message, true); }
  };
  const rateText = (r: number) => `${r.toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 3 })} %`;
  if (edit !== null) return <div className="first-interest-edit col-span-full flex flex-col gap-1.5">
    <dt className="text-muted-foreground">First payment rate ({dateLabel(p.startDate)})</dt>
    <dd className="flex flex-wrap items-center gap-2">
      <Input type="text" inputMode="decimal" autoFocus value={edit} onChange={(e) => setEdit(e.target.value)} placeholder="e.g. 4,10" className="w-28"
        onKeyDown={(e) => { if (e.key === "Enter") void save(); if (e.key === "Escape") setEdit(null); }} /><span className="text-sm">%</span>
      <Button size="sm" onClick={save}>Save</Button><Button size="sm" variant="ghost" onClick={() => setEdit(null)}>Cancel</Button>
      <span className="text-xs text-muted-foreground">As on your bank statement. Leave empty to use the loan's rate.</span></dd>
  </div>;
  return <div className="first-interest"><dt className="text-muted-foreground">First payment rate</dt>
    <dd className="flex items-center gap-1 font-medium tabular-nums"><span className="privacy-sensitive">{shown !== null ? rateText(shown) : "the loan's rate"}</span>
      <Button size="icon" variant="ghost" className="size-6" title="Change the first payment rate" aria-label="Change the first payment rate"
        onClick={() => setEdit(shown !== null ? shown.toLocaleString(locale(), { maximumFractionDigits: 3 }) : "")}><Pencil className="size-3.5" /></Button></dd></div>;
}

function PartCard({ p, soon, onEdit, onChanged, toast, roomCents }: { p: MortgagePartSummary; soon: boolean; onEdit: () => void; onChanged: () => void; toast: (m: string, e?: boolean) => void; roomCents: (year: string) => number | null }) {
  const [ev, setEv] = useState({ type: "extra", date: "", value: "", note: "", fixedUntil: "" });
  const extraCents = ev.type === "extra" ? euroInput(ev.value) : null;
  const room = ev.type === "extra" && ev.date ? roomCents(ev.date.slice(0, 4)) : null;
  const add = async () => {
    const body: Record<string, unknown> = { partId: p.id, type: ev.type, date: ev.date, note: ev.note };
    if (ev.type === "extra") body.valueCents = extraCents;
    if (ev.type === "rate") { body.rateBp = bpInput(ev.value); body.fixedUntil = ev.fixedUntil || null; }
    if (!ev.date || (ev.type !== "note" && (body.valueCents ?? body.rateBp) == null) || (ev.type === "note" && !ev.note)) return toast("Fill in a date and an amount (or a note)", true);
    try { await api("/mortgage/events", { method: "POST", json: body }); toast("Added"); setEv({ type: ev.type, date: "", value: "", note: "", fixedUntil: "" }); onChanged(); }
    catch (e) { toast((e as Error).message, true); }
  };
  const kv: [string, string][] = [["Interest rate now", bpLabel(p.currentRateBp)], ["This month", money(p.monthlyPaymentCents)], ["Borrowed", money(p.principalCents, true)], ["First payment", dateLabel(p.startDate)],
    ["Ends", monthLong(p.endMonth)], ["Rate fixed until", dateLabel(p.currentFixedUntil)], ["Tax relief", p.taxReliefBp ? `${bpLabel(p.taxReliefBp)} of interest` : "–"], ["Extra repayments", p.extraMode === "payment" ? "lower the payment" : "shorten the term"]];
  return <div className="part rounded-lg border p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex min-w-0 flex-wrap items-center gap-2"><span className="font-medium">{p.name}</span><Badge variant="secondary">{TYPE_LABEL[p.type]}</Badge></div>
      <div className="flex items-center gap-1"><span className="privacy-sensitive mr-2 text-lg font-medium tabular-nums">{money(p.balanceCents)}</span>
        <Button size="sm" variant="ghost" onClick={onEdit}><Pencil />Edit</Button>
        <ConfirmButton confirmText="Delete this loan and its history?" onConfirm={async () => {
          try { await api(`/mortgage/parts/${p.id}`, { method: "DELETE" }); toast(`“${p.name}” deleted`); window.dispatchEvent(new Event("accounts-changed")); onChanged(); } catch (e) { toast((e as Error).message, true); }
        }}><Trash2 />Delete</ConfirmButton></div></div>
    {soon && <Alert className="mt-3 border-amber-500/40 [&>svg]:text-amber-500"><AlarmClock /><AlertDescription className="text-foreground">Fixed rate ends {dateLabel(p.currentFixedUntil)}. Time to compare offers; try them in "What if…" below, then add the new rate here once you've agreed it.</AlertDescription></Alert>}
    {/* the rates at the start first (the loan's rate and the first payment's, which can differ), then the rest */}
    <dl className="kv mt-4 grid grid-cols-2 gap-x-6 gap-y-3 text-sm md:grid-cols-4">
      <div><dt className="text-muted-foreground">Loan rate at the start</dt><dd className="privacy-sensitive font-medium tabular-nums">{bpLabel(p.rateBp)}</dd></div>
      <FirstInterest p={p} onChanged={onChanged} toast={toast} />
      {kv.map(([k, v]) => <div key={k}><dt className="text-muted-foreground">{k}</dt><dd className="privacy-sensitive font-medium tabular-nums">{v}</dd></div>)}</dl>
    {p.events.length > 0 && <div className="events mt-4 flex flex-col divide-y rounded-md border text-sm">{p.events.map((e) => <div key={e.id} className="event flex items-center gap-3 px-3 py-2">
      <span className="w-24 shrink-0 text-muted-foreground tabular-nums">{dateLabel(e.date)}</span>
      <span className="min-w-0 flex-1">{e.type === "extra" ? <>Extra repayment <b className="tabular-nums">{money(e.valueCents)}</b></> : e.type === "rate" ? <>Rate changes to <b>{bpLabel(e.rateBp)}</b>{e.fixedUntil && <>, fixed until {dateLabel(e.fixedUntil)}</>}
        {e.savedCents ? <span className={cn("tabular-nums", e.savedCents > 0 ? "text-positive" : "text-negative")}> · {e.savedCents > 0 ? "saves" : "costs"} {money(Math.abs(e.savedCents), true)} interest</span> : null}</> : "Note"}{e.note && <> · <span className="text-muted-foreground">{e.note}</span></>}</span>
      <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={async () => { await api(`/mortgage/events/${e.id}`, { method: "DELETE" }); onChanged(); }}>Remove</Button></div>)}</div>}
    <Collapsible className="group/ev mt-3">
      <CollapsibleTrigger asChild><Button variant="ghost" size="sm" className="-ml-2">Add extra repayment, renegotiated rate or note<ChevronDown className="transition-transform group-data-[state=open]/ev:rotate-180" /></Button></CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-4 pt-3">
        <FormGrid className={ev.type === "rate" ? "lg:grid-cols-[minmax(15rem,1.6fr)_repeat(4,minmax(0,1fr))_auto]" : "lg:grid-cols-[minmax(15rem,1.6fr)_repeat(3,minmax(0,1fr))_auto]"}>
          <Field label="What"><NativeSelect value={ev.type} onChange={(e) => setEv({ ...ev, type: e.target.value })}>
            <NativeSelectOption value="extra">Extra repayment (€)</NativeSelectOption><NativeSelectOption value="rate">New or renegotiated interest rate (%)</NativeSelectOption><NativeSelectOption value="note">Note only</NativeSelectOption></NativeSelect></Field>
          <Field label={ev.type === "rate" ? "New rate from" : "Date"} hint={ev.type === "rate" ? "Counts from this month on" : undefined}><Input type="date" value={ev.date} onChange={(e) => setEv({ ...ev, date: e.target.value })} /></Field>
          {ev.type !== "note" && <Field label={ev.type === "rate" ? "Rate (%)" : "Amount (€)"}
            hint={room !== null && extraCents !== null && extraCents > room ? <span className="text-negative">{money(extraCents - room, true)} over the {ev.date.slice(0, 4)} limit</span> : room !== null ? `${money(room, true)} penalty-free left in ${ev.date.slice(0, 4)}` : undefined}>
            <Input type="text" inputMode="decimal" value={ev.value} onChange={(e) => setEv({ ...ev, value: e.target.value })} placeholder={ev.type === "rate" ? "1,59" : "10.000"} /></Field>}
          {ev.type === "rate" && <Field label="Fixed until (optional)"><Input type="date" value={ev.fixedUntil} min={ev.date || undefined} onChange={(e) => setEv({ ...ev, fixedUntil: e.target.value })} /></Field>}
          <Field label="Note"><Input type="text" value={ev.note} onChange={(e) => setEv({ ...ev, note: e.target.value })} placeholder="Optional" /></Field>
          <Button variant="secondary" onClick={add}><Plus />Add</Button>
        </FormGrid>

      </CollapsibleContent>
    </Collapsible>
  </div>;
}

type Bank = { count: number; first: string; last: string; lender: string; typicalCents: number; totalCents: number };
type Overview = MortgageOverview & { bank: Bank | null };

/** Before a loan part exists: what the uploaded bank files already show about the mortgage. */
function FoundInBank({ bank, onSee }: { bank: Bank; onSee: () => void }) {
  return <div className="found-in-bank mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-card px-4 py-3 text-sm shadow-border-xs">
    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#1570ef]/12 text-[#1570ef]"><Landmark className="size-4" /></span>
    <div className="min-w-0 flex-1"><div className="font-medium">Found in your bank files: {bank.count} mortgage payments to {bank.lender}</div>
      <div className="privacy-sensitive text-muted-foreground">About {money(bank.typicalCents)} a month, {dateLabel(bank.first)} – {dateLabel(bank.last)}, {money(bank.totalCents, true)} in total. Add the loan below and each payment is checked against the schedule.</div></div>
    <Button size="sm" variant="outline" onClick={onSee}>See the payments</Button>
  </div>;
}

/** Add an extra repayment (aflossing) you made or plan to make, from the top of the page. */
function ExtraForm({ parts, roomCents, onClose, onSaved }: { parts: MortgagePartSummary[]; roomCents: (year: string) => number | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const byRate = [...parts].sort((a, b) => b.currentRateBp - a.currentRateBp);
  const [f, setF] = useState({ partId: String(byRate[0]?.id ?? ""), date: new Date().toISOString().slice(0, 10), amount: "", note: "" });
  const cents = euroInput(f.amount);
  const room = f.date ? roomCents(f.date.slice(0, 4)) : null;
  const save = async () => {
    if (!f.date || cents === null || cents <= 0) return toast("Fill in a date and an amount", true);
    try { await api("/mortgage/events", { method: "POST", json: { partId: Number(f.partId), type: "extra", date: f.date, valueCents: cents, note: f.note } }); toast("Extra repayment added"); onSaved(); }
    catch (e) { toast((e as Error).message, true); }
  };
  return <FormPanel dialog title="Add an extra repayment" onClose={onClose} description="Money you repay on top of the monthly payment, now or planned. It lowers the debt from that month on. Try amounts first in What if… below."
    footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save}>Add</Button></>}>
    <FormGrid>
      {parts.length > 1 && <Field label="Loan part" hint="Usually best on the highest rate (listed first)."><NativeSelect value={f.partId} onChange={(e) => setF({ ...f, partId: e.target.value })}>
        {byRate.map((p) => <NativeSelectOption key={p.id} value={String(p.id)}>{p.name} · {bpLabel(p.currentRateBp)}</NativeSelectOption>)}</NativeSelect></Field>}
      <Field label="Date"><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
      <Field label="Amount (€)" hint={room !== null && cents !== null && cents > room ? <span className="text-negative">{money(cents - room, true)} over the penalty-free limit for {f.date.slice(0, 4)}</span> : room !== null ? `${money(room, true)} penalty-free left in ${f.date.slice(0, 4)}` : undefined}>
        <Input type="text" inputMode="decimal" autoFocus value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder="10.000" /></Field>
      <Field label="Note"><Input type="text" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Optional, e.g. bonus" /></Field>
    </FormGrid>
  </FormPanel>;
}

function PartForm({ part, onSaved, onCancel, dialog = false, suggestedName }: { part?: Partial<MortgagePartSummary>; onSaved: () => void; onCancel?: () => void; dialog?: boolean; suggestedName?: string }) {
  const toast = useToast();
  const [f, setF] = useState({ name: part?.name || (suggestedName ? `${suggestedName} loan part 1` : "Loan part 1"), type: part?.type || "annuity", principal: centsToInput(part?.principalCents), rate: bpToInput(part?.rateBp),
    startDate: part?.startDate || "", termYears: String(part ? (part.termMonths || 360) / 12 : 30), fixedUntil: part?.fixedUntil || "", taxRelief: bpToInput(part?.taxReliefBp ?? 0),
    extraMode: part?.extraMode || "term",
    // shown and entered as a rate; stored as the first month's interest (amount borrowed × rate / 12)
    firstRate: part?.firstInterestCents != null && part.principalCents ? ((part.firstInterestCents * 12 * 100) / part.principalCents).toLocaleString(locale(), { maximumFractionDigits: 3 }) : "" });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    const body = { name: f.name || "Loan part", type: f.type, principalCents: euroInput(f.principal), rateBp: bpInput(f.rate), startDate: f.startDate,
      termMonths: Math.round(Number(f.termYears.replace(",", ".")) * 12), fixedUntil: f.fixedUntil || null, taxReliefBp: bpInput(f.taxRelief) ?? 0,
      extraMode: f.extraMode, firstInterestCents: null as number | null };
    const fr = f.firstRate.trim().replace("%", "").replace(",", ".").trim();
    if (fr) {
      const rate = Number(fr);
      if (!Number.isFinite(rate) || rate < 0 || rate > 25) return toast("Enter the first payment rate like 4,10, or leave it empty", true);
      if (body.principalCents !== null) body.firstInterestCents = Math.round((body.principalCents * rate) / 100 / 12);
    }
    if (body.principalCents === null || body.rateBp === null || !body.startDate || !body.termMonths) return toast("Fill in amount, rate, first payment and term", true);
    try { await api(part?.id ? `/mortgage/parts/${part.id}` : "/mortgage/parts", { method: part?.id ? "PUT" : "POST", json: body }); toast("Loan part saved"); onSaved(); }
    catch (e) { toast((e as Error).message, true); }
  };
  return <FormPanel dialog={dialog} onClose={onCancel} title={part?.id ? "Edit loan part" : "Add a loan part"}
    footer={<>{onCancel && <Button variant="ghost" onClick={onCancel}>Cancel</Button>}<Button onClick={save}>Save</Button></>}>
    <FormGrid>
      <Field label="Name"><Input type="text" value={f.name} onChange={set("name")} /></Field>
      <Field label="Type"><NativeSelect value={f.type} onChange={set("type")}>{Object.entries(TYPE_LABEL).map(([k, v]) => <NativeSelectOption key={k} value={k}>{v}</NativeSelectOption>)}</NativeSelect></Field>
      <Field label="Amount borrowed (€)"><Input type="text" inputMode="decimal" value={f.principal} onChange={set("principal")} placeholder="300.000" /></Field>
      <Field label="Interest rate at the start (%)"><Input type="text" inputMode="decimal" value={f.rate} onChange={set("rate")} placeholder="3,85" /></Field>
      <Field label="First payment date"><Input type="date" value={f.startDate} onChange={set("startDate")} /></Field>
      <Field label="Term (years)"><Input type="number" value={f.termYears} onChange={set("termYears")} /></Field>
      <Field label="Rate fixed until"><Input type="date" value={f.fixedUntil} onChange={set("fixedUntil")} /></Field>
      <Field label="Tax relief (% of interest)"><Input type="text" inputMode="decimal" value={f.taxRelief} onChange={set("taxRelief")} placeholder="e.g. 40" /></Field>
      <Field label="Extra repayments…"><NativeSelect value={f.extraMode} onChange={set("extraMode")}>
        <NativeSelectOption value="term">shorten the term (same payment)</NativeSelectOption><NativeSelectOption value="payment">lower the payment (same end date)</NativeSelectOption></NativeSelect></Field>
      <Field label="First payment rate % (optional)"><Input type="text" inputMode="decimal" value={f.firstRate} onChange={set("firstRate")} placeholder="if it differs from the loan's rate" /></Field>
    </FormGrid>
  </FormPanel>;
}
