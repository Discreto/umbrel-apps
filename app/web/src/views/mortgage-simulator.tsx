/** Mortgage what-if: try higher or lower one-off (or yearly) extra repayments and a renegotiated rate,
 *  and see what you would still pay and when the mortgage is repaid. Worked out in the browser with the
 *  same maths as the schedule (shared/mortgage.ts); nothing is saved. */
import { FoldSection } from "@/components/fold";
import { simulateMortgage, type MortgageOverview, type MortgageScenario, type SimulationResult } from "@finances/shared";
import type { ChartConfiguration } from "chart.js";
import { Plus, RotateCcw, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BLUE, ChartCanvas, Field, FormGrid, GRID, euroLabel, euroTick } from "@/components/finance";
import { bpInput, bpToInput, dateLabel, euroInput, money, monthLong } from "@/lib/format";
import { monthsShort } from "@/lib/format";
import { cn } from "@/lib/utils";

const monthsToText = (n: number) => { const y = Math.floor(n / 12), m = n % 12; return [y ? `${y} year${y > 1 ? "s" : ""}` : "", m ? `${m} month${m > 1 ? "s" : ""}` : ""].filter(Boolean).join(" and ") || "0 months"; };
const num = "text-right tabular-nums";
/** 1000 → "10%", 1250 → "12.5%" */
export const pctLabel = (bp: number) => `${+(bp / 100).toFixed(2)}%`;
type Outcome = SimulationResult["plan"];
const at = (list: Outcome["years"], y: string) => list.find((x) => x.year === y);

interface Form {
  oneOffs: { date: string; amount: string }[];
  yearlyAmount: string; yearlyMonth: string; yearlyFrom: string; yearlyTo: string; monthlyAmount: string; monthlyFrom: string;
  keepPlanned: boolean; rateDate: string; rate: string; extraMode: "" | "term" | "payment"; target: string; respectLimit: boolean;
}

export function MortgageSimulator({ m, onSettings }: { m: MortgageOverview; onSettings: () => void }) {
  const nextYear = String(+m.today.slice(0, 4) + 1);
  const empty: Form = { oneOffs: [{ date: `${nextYear}-01-01`, amount: "" }], yearlyAmount: "", yearlyMonth: "12", yearlyFrom: m.today.slice(0, 4), yearlyTo: "", monthlyAmount: "", monthlyFrom: m.today,
    keepPlanned: true, rateDate: "", rate: "", extraMode: "", target: "auto", respectLimit: true };
  const [f, setF] = useState<Form>(empty);
  const t = m.totals as Record<string, any>;
  const limitCents = Number(t.extraLimitCents) || 0, planned = Number(t.plannedExtrasCents) || 0;

  const scenario: MortgageScenario = useMemo(() => {
    const yearlyCents = euroInput(f.yearlyAmount) ?? 0, rateBp = bpInput(f.rate);
    return {
      oneOffs: f.oneOffs.map((o) => ({ date: o.date, amountCents: euroInput(o.amount) ?? 0 })).filter((o) => /^\d{4}-\d{2}-\d{2}$/.test(o.date) && o.amountCents > 0),
      yearly: yearlyCents > 0 && /^\d{4}$/.test(f.yearlyFrom) ? { amountCents: yearlyCents, month: +f.yearlyMonth, fromYear: +f.yearlyFrom, toYear: /^\d{4}$/.test(f.yearlyTo) ? +f.yearlyTo : null } : null,
      monthly: (euroInput(f.monthlyAmount) ?? 0) > 0 && /^\d{4}-\d{2}$/.test(f.monthlyFrom) ? { amountCents: euroInput(f.monthlyAmount) ?? 0, from: f.monthlyFrom } : null,
      keepPlanned: f.keepPlanned,
      rate: /^\d{4}-\d{2}-\d{2}$/.test(f.rateDate) && rateBp !== null && rateBp >= 0 && rateBp <= 5000 ? { date: f.rateDate, rateBp } : null,
      extraMode: f.extraMode || null,
      target: f.target === "auto" ? "auto" : Number(f.target),
      respectLimit: f.respectLimit,
    };
  }, [f]);
  const r: SimulationResult = useMemo(() => simulateMortgage(m.parts, m.parts.flatMap((p) => p.events), `${m.today}-01`, scenario, Number(t.extraLimitBp) || 0), [m, scenario, t.extraLimitBp]);
  const changed = scenario.oneOffs.length > 0 || !!scenario.yearly || !!scenario.monthly || !scenario.keepPlanned || !!scenario.rate || !!scenario.extraMode;
  const set = (patch: Partial<Form>) => setF({ ...f, ...patch });
  const setOneOff = (i: number, patch: Partial<Form["oneOffs"][number]>) => set({ oneOffs: f.oneOffs.map((o, k) => (k === i ? { ...o, ...patch } : o)) });

  const cfg: ChartConfiguration = useMemo(() => {
    const years = [...new Set([...r.plan.years, ...r.scenario.years].map((y) => y.year))].sort().filter((y) => y >= m.today.slice(0, 4));
    return {
    type: "line",
    data: { labels: years, datasets: [
      { label: "What if", data: years.map((y) => at(r.scenario.years, y)?.balanceCents ?? 0), borderColor: BLUE, backgroundColor: "rgba(59, 130, 246, 0.14)", fill: true, pointRadius: 0, tension: 0.2, borderWidth: 2 },
      { label: "Your plan", data: years.map((y) => at(r.plan.years, y)?.balanceCents ?? 0), borderColor: "#71717b", pointRadius: 0, tension: 0.2, borderWidth: 2, borderDash: [3, 3] },
    ] },
    options: { maintainAspectRatio: false, interaction: { mode: "index", intersect: false }, plugins: { legend: { position: "bottom" }, tooltip: { callbacks: { label: euroLabel } } },
      scales: { y: { beginAtZero: true, ticks: { callback: euroTick }, grid: { color: GRID }, border: { display: false } }, x: { grid: { display: false }, border: { display: false }, ticks: { maxTicksLimit: 8 } } } },
    };
  }, [r, m.today]);

  const inAYear = (o: Outcome) => at(o.years, nextYear)?.paymentCents ?? 0;
  const rows: [string, (o: Outcome) => string, string][] = [
    ["Mortgage-free", (o) => monthLong(o.endMonth), r.monthsSooner > 0 ? `${monthsToText(r.monthsSooner)} sooner` : r.monthsSooner < 0 ? `${monthsToText(-r.monthsSooner)} later` : "same month"],
    ["Payments left", (o) => String(o.monthsLeft), ""],
    ["Interest still to pay", (o) => money(o.interestCents, true), r.interestSavedCents ? `${r.interestSavedCents > 0 ? "saves" : "costs"} ${money(Math.abs(r.interestSavedCents), true)}` : ""],
    ...(m.parts.some((p) => p.taxReliefBp > 0) ? [["Interest after tax relief", (o: Outcome) => money(o.interestNetCents, true),
      r.interestSavedNetCents ? `${r.interestSavedNetCents > 0 ? "saves" : "costs"} ${money(Math.abs(r.interestSavedNetCents), true)}` : ""] as [string, (o: Outcome) => string, string]] : []),
    ["Extra repayments from now on", (o) => money(o.extrasCents, true), ""],
    ["Everything still to pay", (o) => money(o.paidCents, true), ""],
    ["Monthly payment now", (o) => money(o.monthlyNowCents), ""],
    [`Monthly payment in ${nextYear} (average)`, (o) => money(inAYear(o)), ""],
  ];
  const capped = r.extras.filter((e) => e.appliedCents < e.requestedCents);
  const over = r.scenario.extraYears.filter((y) => y.overCents > 0);

  return <FoldSection id="what-if" title="What if…" description="Try higher or lower extra repayments, or a new rate, and see when you'd be mortgage-free and what you'd still pay. Nothing here is saved or changes your plan."
    action={changed && <Button size="sm" variant="ghost" onClick={() => setF(empty)}><RotateCcw />Start over</Button>} contentClassName="flex flex-col gap-5">
    <div className="flex flex-col gap-2">
      <div className="text-sm font-medium">One-off extra repayments</div>
      {f.oneOffs.map((o, i) => <div key={i} className="flex flex-wrap items-end gap-2">
        <Field label="Date" className="w-44"><Input type="date" value={o.date} min={`${m.today}-01`} onChange={(e) => setOneOff(i, { date: e.target.value })} /></Field>
        <Field label="Amount (€)" className="w-44"><Input type="text" inputMode="decimal" value={o.amount} placeholder="10.000" onChange={(e) => setOneOff(i, { amount: e.target.value })} /></Field>
        <Button size="icon" variant="ghost" aria-label="Remove" onClick={() => set({ oneOffs: f.oneOffs.filter((_, k) => k !== i) })}><X /></Button>
      </div>)}
      <div><Button size="sm" variant="outline" onClick={() => set({ oneOffs: [...f.oneOffs, { date: f.oneOffs.at(-1)?.date ? `${+f.oneOffs.at(-1)!.date.slice(0, 4) + 1}${f.oneOffs.at(-1)!.date.slice(4)}` : `${nextYear}-01-01`, amount: f.oneOffs.at(-1)?.amount ?? "" }] })}><Plus />One-off</Button></div>
    </div>
    <FormGrid className="lg:grid-cols-4">
      <Field label="Every month (€)"><Input type="text" inputMode="decimal" value={f.monthlyAmount} placeholder="e.g. 200" onChange={(e) => set({ monthlyAmount: e.target.value })} /></Field>
      <Field label="Starting"><Input type="month" value={f.monthlyFrom} min={m.today} onChange={(e) => set({ monthlyFrom: e.target.value })} /></Field>
      <div className="hidden lg:block" /><div className="hidden lg:block" />
      <Field label="Every year (€)"><Input type="text" inputMode="decimal" value={f.yearlyAmount} placeholder="e.g. 5.000" onChange={(e) => set({ yearlyAmount: e.target.value })} /></Field>
      <Field label="In"><NativeSelect value={f.yearlyMonth} onChange={(e) => set({ yearlyMonth: e.target.value })}>{monthsShort().map((n, i) => <NativeSelectOption key={n} value={String(i + 1)}>{n}</NativeSelectOption>)}</NativeSelect></Field>
      <Field label="From year"><Input type="number" value={f.yearlyFrom} onChange={(e) => set({ yearlyFrom: e.target.value })} /></Field>
      <Field label="Until year"><Input type="number" value={f.yearlyTo} placeholder="until it's repaid" onChange={(e) => set({ yearlyTo: e.target.value })} /></Field>
      <Field label="New rate (%)" hint="What if the rate becomes this"><Input type="text" inputMode="decimal" value={f.rate} placeholder={bpToInput(Math.max(...m.parts.map((p) => p.currentRateBp)))} onChange={(e) => set({ rate: e.target.value })} /></Field>
      <Field label="From (all loan parts)"><Input type="date" value={f.rateDate} min={`${m.today}-01`} onChange={(e) => set({ rateDate: e.target.value })} /></Field>
      <Field label="Extra repayments…"><NativeSelect value={f.extraMode} onChange={(e) => set({ extraMode: e.target.value as Form["extraMode"] })}>
        <NativeSelectOption value="">as set on each loan part</NativeSelectOption><NativeSelectOption value="term">shorten the term</NativeSelectOption><NativeSelectOption value="payment">lower the payment</NativeSelectOption></NativeSelect></Field>
      {m.parts.length > 1 && <Field label="Pay off"><NativeSelect value={f.target} onChange={(e) => set({ target: e.target.value })}>
        <NativeSelectOption value="auto">highest rate first</NativeSelectOption>{m.parts.map((p) => <NativeSelectOption key={p.id} value={String(p.id)}>{p.name}</NativeSelectOption>)}</NativeSelect></Field>}
    </FormGrid>
    <div className="flex flex-col gap-2 text-sm">
      {planned > 0 && <label className="flex items-center gap-2"><Checkbox checked={f.keepPlanned} onCheckedChange={(v) => set({ keepPlanned: v === true })} />
        Keep the extra repayments you already entered for the future ({money(planned, true)})</label>}
      <label className="flex items-center gap-2"><Checkbox checked={f.respectLimit} onCheckedChange={(v) => set({ respectLimit: v === true })} />
        {limitCents ? <>Stay within the penalty-free limit of {money(limitCents, true)} a year ({pctLabel(Number(t.extraLimitBp))} of what you borrowed)</> : "Stay within the penalty-free limit (no limit set)"}</label>
      <button type="button" className="w-fit text-xs text-muted-foreground underline-offset-2 hover:underline" onClick={onSettings}>Change the limit in Settings</button>
    </div>

    {capped.length > 0 && <Alert><AlertDescription className="text-foreground"><ul className="list-disc pl-4">{capped.map((e) => <li key={e.date}>{dateLabel(e.date)}: {money(e.appliedCents, true)} instead of {money(e.requestedCents, true)}{" "}
      {e.reason === "limit" ? "(the rest would go over the yearly limit)" : "(that's all that was left to repay)"}</li>)}</ul></AlertDescription></Alert>}
    {over.length > 0 && <Alert className="border-amber-500/40"><AlertDescription className="text-foreground">Over the penalty-free limit in {over.map((y) => `${y.year} (${money(y.overCents, true)} too much)`).join(", ")}. Your bank may charge a fee (boete) on that part.</AlertDescription></Alert>}

    <div className="privacy-sensitive overflow-x-auto rounded-lg border"><Table className="text-sm">
      <TableHeader><TableRow><TableHead>From {monthLong(m.today)} on</TableHead><TableHead className={num}>Your plan</TableHead><TableHead className={num}>What if</TableHead><TableHead className={num}>Difference</TableHead></TableRow></TableHeader>
      <TableBody>{rows.map(([label, v, d]) => <TableRow key={label}><TableCell className="text-muted-foreground">{label}</TableCell><TableCell className={num}>{v(r.plan)}</TableCell>
        <TableCell className={cn(num, "font-medium")}>{v(r.scenario)}</TableCell>
        <TableCell className={cn(num, /sooner|saves/.test(d) ? "text-positive" : /later|costs/.test(d) ? "text-negative" : "text-muted-foreground")}>{d}</TableCell></TableRow>)}</TableBody>
    </Table></div>
    <ChartCanvas config={cfg} />
  </FoldSection>;
}
