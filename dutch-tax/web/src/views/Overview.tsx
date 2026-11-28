import { ArrowRight, CalendarClock, Check, ChevronDown, CircleCheck, Hourglass, Loader2, PiggyBank, ReceiptText, TriangleAlert, Upload, Users } from "lucide-react";
import { useState } from "react";
import { RATES, SOURCES, YEARS, calc, daysLeft, eur, incomeCalc, openYear, pct, yearState } from "@tax/shared";
import iconUrl from "../assets/icon.svg";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Field, OutcomePill, PageHeader, Section, Stat } from "@/components/tax";
import { uploadFile } from "@/lib/api";
import { useData } from "@/lib/data";
import { useEmbedded } from "@/lib/embed";
import { useNav } from "@/lib/router";
import { useToast } from "@/lib/toast";
import { cn } from "@/lib/utils";

export default function Overview() {
  const d = useData();
  const embedded = useEmbedded();
  if (!d.onboarded && !d.example && !embedded) return <Welcome />;
  return <Dashboard />;
}

/** First launch: a short setup wizard, the same shape as My Finances'. Nothing to configure on the server. */
function Welcome() {
  const d = useData();
  const { go } = useNav();
  const toast = useToast();
  const [step, setStep] = useState(0);
  const [name, setName] = useState(d.name);
  const [partner, setPartner] = useState(d.rec(d.cur).partner);
  const [files, setFiles] = useState<{ name: string; ok: boolean; text: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const saveAbout = () => { for (const y of YEARS) d.setRec(y, { partner }); d.setName(name.trim()); setStep(1); };
  const upload = async (list: File[]) => {
    setBusy(true);
    for (const f of list) {
      try { const e = await uploadFile(f); d.setFiles((x) => [e, ...x]); setFiles((x) => [...x, { name: f.name, ok: true, text: "Stored. Add its figures under Documents." }]); }
      catch (e) { setFiles((x) => [...x, { name: f.name, ok: false, text: (e as Error).message }]); }
    }
    setBusy(false);
    if (list.length) toast(`${list.length} document${list.length > 1 ? "s" : ""} stored`);
  };
  const steps = ["About you", "Documents", "Done"];
  return <div className="wizard mx-auto max-w-2xl py-4 md:py-10">
    <div className="mb-8 flex flex-col items-center text-center">
      <img src={iconUrl} alt="" className="mb-4 size-16 rounded-2xl shadow-lg" />
      <h1 className="text-3xl font-medium tracking-tight">Welcome to Dutch Tax Helper</h1>
      <p className="mt-2 max-w-md text-muted-foreground">Check whether you paid the right income tax for 2021–2026, and correct earlier years before their deadline. Everything stays on your Umbrel.</p>
    </div>
    <ol className="mb-6 flex items-center justify-center gap-2 text-sm">{steps.map((label, i) => <li key={label} className="flex items-center gap-2">
      <span className={cn("flex size-6 items-center justify-center rounded-full text-xs font-medium ring-1", i < step ? "bg-primary text-primary-foreground ring-primary" : i === step ? "text-primary ring-primary" : "text-muted-foreground ring-border")}>{i < step ? <Check className="size-3.5" /> : i + 1}</span>
      <span className={cn("hidden sm:inline", i === step ? "font-medium" : "text-muted-foreground")}>{label}</span>
      {i < steps.length - 1 && <span className="mx-1 h-px w-6 bg-border sm:w-10" />}</li>)}</ol>
    <Card className="gap-5 bg-card/80 shadow-lg backdrop-blur-md">
      {step === 0 && <CardContent className="flex flex-col gap-5">
        <div><div className="font-medium">Make it yours</div><p className="text-sm text-muted-foreground">You can change this later in Settings.</p></div>
        <Field label="Your name"><Input type="text" placeholder="e.g. Alexandre" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <div className="flex items-center gap-3"><Switch id="w-partner" checked={partner} onCheckedChange={setPartner} /><Label htmlFor="w-partner"><Users className="size-4" />I have a tax partner (fiscaal partner)</Label></div>
        <div className="flex justify-end"><Button onClick={saveAbout}>Continue<ArrowRight /></Button></div>
      </CardContent>}
      {step === 1 && <CardContent className="flex flex-col gap-5">
        <div><div className="font-medium">Add your first documents</div><p className="text-sm text-muted-foreground">Salary statements, bank and investment annual statements, mortgage statements, WOZ decisions or assessments. You can also skip this and type figures in.</p></div>
        <label className={cn("flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors hover:bg-accent/40", over && "border-primary bg-primary/5")}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); upload([...e.dataTransfer.files]); }}>
          {busy ? <Loader2 className="size-7 animate-spin text-muted-foreground" /> : <Upload className="size-7 text-muted-foreground" />}
          <span className="font-medium">{busy ? "Storing…" : "Choose files or drop them here"}</span>
          <input type="file" multiple hidden accept=".pdf,.csv,.txt,image/png,image/jpeg,image/webp" onChange={(e) => { upload([...(e.target.files || [])]); e.target.value = ""; }} />
        </label>
        {files.length > 0 && <ul className="flex flex-col divide-y rounded-lg border text-sm">{files.map((f, i) => <li key={i} className="flex items-start gap-2.5 px-3 py-2.5">
          {f.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0 text-positive" /> : <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-500" />}<div><div className="font-medium">{f.name}</div><div className="text-muted-foreground">{f.text}</div></div></li>)}</ul>}
        <div className="flex flex-wrap items-center justify-between gap-2"><Button variant="ghost" onClick={() => setStep(0)}>Back</Button>
          <div className="flex gap-2"><Button variant="ghost" onClick={() => setStep(2)}>Skip</Button><Button disabled={busy} onClick={() => setStep(2)}>Continue<ArrowRight /></Button></div></div>
      </CardContent>}
      {step === 2 && <CardContent className="flex flex-col items-center gap-4 py-4 text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-primary/15 text-primary"><Check className="size-6" /></span>
        <div><div className="text-lg font-medium">You're all set</div><p className="text-sm text-muted-foreground">Open a tax year and fill in what applies to you. {daysLeft(2021) > 0 && `Tax year 2021 can be corrected for ${daysLeft(2021)} more days.`}</p></div>
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="outline" onClick={() => { d.finishOnboarding(name.trim()); d.showExample(true); go("overview"); }}><PiggyBank />Show me an example</Button>
          <Button onClick={() => { d.finishOnboarding(name.trim()); go("return"); }}>Open tax return {d.cur}<ArrowRight /></Button>
        </div>
      </CardContent>}
    </Card>
    <p className="mt-4 text-center text-xs text-muted-foreground">Protected by your Umbrel login. Nothing is sent anywhere unless you add an API key for reading documents.</p>
  </div>;
}

function Dashboard() {
  const d = useData();
  const { go } = useNav();
  const [b3Open, setB3Open] = useState(false);
  const irows = YEARS.map((y) => ({ y, c: incomeCalc(y, d.recIncome(y), d.rec(y)) }));
  const brows = YEARS.map((y) => ({ y, c: calc(y, d.rec(y)) }));
  const open = (r: { y: number }) => openYear(r.y);
  const over = irows.filter(open).reduce((s, r) => s + r.c.refund, 0);
  const under = irows.filter(open).reduce((s, r) => s + r.c.owed, 0);
  const box3Save = brows.filter(open).reduce((s, r) => s + (r.c.hasA && r.c.taxA! < r.c.taxF ? r.c.taxF - r.c.taxA! : 0), 0);
  const overYears = irows.filter((r) => open(r) && r.c.out === "over").length;
  const soonest = YEARS.filter(openYear)[0];
  const openYearRet = (y: number, part?: string) => { d.setCur(y); go("return", part ? { part } : {}); };
  const embedded = useEmbedded();
  const needs = irows.filter((r) => open(r) && r.c.known && r.c.assessed === null).map((r) => r.y);

  return <>
    <PageHeader title={embedded ? "Taxes" : d.name ? `Welcome back, ${d.name}` : "Welcome back"} description="Here's where your income tax stands, year by year" />
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Stat label="Paid too much" value={<span className={cn(over > 0 && "text-positive")}>{eur(over)}</span>} hint={overYears ? `in ${overYears} year${overYears > 1 ? "s" : ""} you can still correct` : "in the years you can still correct"} />
      <Stat label="Paid too little" value={<span className={cn(under > 0 && "text-negative")}>{eur(under)}</span>} hint={under ? "check what was declared" : "nothing found"} />
      <Stat label="Box 3 with actual return" value={eur(box3Save)} hint="less box 3 tax by reporting your actual return" />
      <Stat label="Next deadline" value={soonest ? `31 Dec ${soonest + 5}` : "–"} valueClass="!blur-none" hint={soonest ? `tax year ${soonest} · ${daysLeft(soonest)} days left` : "no open years"} />
    </div>
    {soonest && daysLeft(soonest) < 120 && <button onClick={() => openYearRet(soonest)} className="mt-4 flex w-full items-center gap-3 rounded-xl bg-card px-4 py-3 text-left text-sm shadow-border-xs hover:bg-accent/40">
      <Hourglass className="size-4 shrink-0 text-negative" /><span>Tax year {soonest} can only be corrected until 31 December {soonest + 5}: <b className="font-medium">{daysLeft(soonest)} days left</b>.</span><ArrowRight className="ml-auto size-4 text-muted-foreground" />
    </button>}
    {needs.length > 0 && <div className="mt-3 flex items-center gap-3 rounded-xl bg-card px-4 py-3 text-sm text-muted-foreground shadow-border-xs">
      <CalendarClock className="size-4 shrink-0" />Add the tax from your assessment for {needs.join(", ")} to see whether it was right.
    </div>}

    <div className="mt-6 flex flex-col gap-4">
      <Section title={<><ReceiptText className="size-4 text-muted-foreground" />Did you pay the right income tax?</>} description="Your whole return per year: estimated tax after credits compared with the tax on your assessment. Within €10 counts as accurate.">
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader className="bg-container-inset"><TableRow><TableHead>Year</TableHead><TableHead className="hidden text-right sm:table-cell">Estimated tax</TableHead><TableHead className="hidden text-right sm:table-cell">On assessment</TableHead><TableHead className="hidden text-right md:table-cell">Pay / get back</TableHead><TableHead>Outcome</TableHead><TableHead className="hidden lg:table-cell">Deadline</TableHead></TableRow></TableHeader>
            <TableBody>{irows.map(({ y, c }) => { const st = yearState(y); return (
              <TableRow key={y} tabIndex={0} className="cursor-pointer" data-state={y === d.cur ? "selected" : undefined} onClick={() => openYearRet(y)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openYearRet(y); } }}>
                <TableCell className="font-medium">{y}</TableCell>
                <TableCell className="privacy-sensitive hidden text-right tabular-nums sm:table-cell">{c.known ? eur(c.due) : "–"}</TableCell>
                <TableCell className="privacy-sensitive hidden text-right tabular-nums sm:table-cell">{c.assessed !== null ? eur(c.assessed) : "–"}</TableCell>
                <TableCell className={cn("privacy-sensitive hidden text-right tabular-nums md:table-cell", c.known && c.settle < 0 && "text-positive")}>{c.known ? `${c.settle >= 0 ? "pay" : "get back"} ${eur(Math.abs(c.settle))}` : "–"}</TableCell>
                <TableCell><OutcomePill c={c} /></TableCell>
                <TableCell className={cn("hidden text-sm lg:table-cell", st.tone === "warning" ? "font-medium text-negative" : "text-muted-foreground")}>{st.txt}</TableCell>
              </TableRow>); })}</TableBody>
          </Table>
        </div>
      </Section>

      <Section title={<button type="button" aria-expanded={b3Open} onClick={() => setB3Open(!b3Open)} className="flex items-center gap-2 text-left"><ChevronDown className={cn("size-4 text-muted-foreground transition-transform", !b3Open && "-rotate-90")} />Box 3 per year</button>}
        description="Tax on the assumed return compared with tax on your actual return. Click a year to open its return at box 3."
        action={<span className={cn("privacy-sensitive text-sm font-medium tabular-nums", box3Save > 0 && "text-positive")}>{eur(box3Save)}</span>} contentClassName={b3Open ? "" : "hidden"}>
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader className="bg-container-inset"><TableRow><TableHead>Year</TableHead><TableHead className="text-right">Assumed return</TableHead><TableHead className="text-right">Actual return</TableHead><TableHead className="hidden text-right sm:table-cell">Lowest</TableHead><TableHead>Outcome</TableHead></TableRow></TableHeader>
            <TableBody>{brows.map(({ y, c }) => (
              <TableRow key={y} className="cursor-pointer" onClick={() => openYearRet(y, "box3")}>
                <TableCell className="font-medium">{y}</TableCell>
                <TableCell className="privacy-sensitive text-right tabular-nums">{c.known ? eur(c.taxF) : "–"}</TableCell>
                <TableCell className="privacy-sensitive text-right tabular-nums">{c.hasA ? eur(c.taxA!) : "–"}</TableCell>
                <TableCell className="privacy-sensitive hidden text-right tabular-nums sm:table-cell">{c.known ? eur(c.correct ?? 0) : "–"}</TableCell>
                <TableCell><OutcomePill c={c} /></TableCell>
              </TableRow>))}</TableBody>
          </Table>
        </div>
      </Section>

      <Section title="Box 3 figures used, by year" description="Every number comes from the Belastingdienst page linked in its row. Income tax rates are listed per year on the tax return.">
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader className="bg-container-inset"><TableRow><TableHead>Year</TableHead><TableHead className="text-right">Savings</TableHead><TableHead className="text-right">Other assets</TableHead><TableHead className="text-right">Debts</TableHead><TableHead className="text-right">Allowance p.p.</TableHead><TableHead className="text-right">Rate</TableHead><TableHead>Source</TableHead></TableRow></TableHeader>
            <TableBody>{YEARS.map((y) => { const q = RATES[y]; return <TableRow key={y}>
              <TableCell className="font-medium">{y}{q.prov && <span className="ml-2 text-xs text-muted-foreground">provisional</span>}</TableCell>
              <TableCell className="text-right tabular-nums">{pct(q.b)}</TableCell><TableCell className="text-right tabular-nums">{pct(q.o)}</TableCell><TableCell className="text-right tabular-nums">{pct(q.d)}</TableCell>
              <TableCell className="text-right tabular-nums">{eur(q.hvv)}</TableCell><TableCell className="text-right tabular-nums">{Math.round(q.t * 100)}%</TableCell>
              <TableCell><a className="underline underline-offset-4" href={q.src} target="_blank" rel="noreferrer">Belastingdienst</a></TableCell></TableRow>; })}</TableBody>
          </Table>
        </div>
        <ul className="mt-4 grid gap-1 text-sm text-muted-foreground sm:grid-cols-2">{SOURCES.map(([t, u]) => <li key={u}><a className="underline underline-offset-4 hover:text-foreground" href={u} target="_blank" rel="noreferrer">{t}</a></li>)}</ul>
      </Section>
    </div>
  </>;
}
