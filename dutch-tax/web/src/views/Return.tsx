import { Briefcase, Building2, ChevronDown, ClipboardCheck, ExternalLink, FileUp, HandCoins, Home, Landmark, PiggyBank, Receipt, Users, type LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Separator } from "@/components/ui/separator";
import { Chips, MoneyField, OutcomeScale, PageHeader } from "@/components/tax";
import { useData } from "@/lib/data";
import { useNav } from "@/lib/router";
import { BD, COMPS, COMP_LABELS, DOCS, INCOME, STATUSES, YEARS, calc as box3Calc, compSum, eur, incomeCalc, incomeSources, num, openYear, pct, thisYear, yearState, type Person, type YearRecord } from "@tax/shared";
import { cn } from "@/lib/utils";

type SectionId = "work" | "business" | "home" | "deductions" | "box2" | "box3" | "paid" | "checklist";
const ALL: SectionId[] = ["work", "business", "home", "deductions", "box2", "box3", "paid", "checklist"];

// One collapsible part of the return: icon, title, a one-line summary and its amount when closed.
function Part({ id, icon: Icon, title, summary, amount, amountLabel, open, onOpen, children }: {
  id: SectionId; icon: LucideIcon; title: string; summary: string; amount?: string; amountLabel?: string;
  open: boolean; onOpen: (o: boolean) => void; children: ReactNode;
}) {
  return (
    <Collapsible open={open} onOpenChange={onOpen} id={`part-${id}`} className={cn("bg-card shadow-border-xs scroll-mt-24 rounded-xl transition-shadow", open && "shadow-md")}>
      <CollapsibleTrigger className="hover:bg-accent/40 flex w-full items-center gap-3 rounded-xl px-4 py-3.5 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
        <span className="bg-container-inset flex size-9 shrink-0 items-center justify-center rounded-lg"><Icon className="text-muted-foreground size-[18px]" /></span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{title}</span>
          <span className="text-muted-foreground block truncate text-sm">{summary}</span>
        </span>
        {amount && <span className="hidden text-right sm:block"><span className="block privacy-sensitive tabular-nums text-sm">{amount}</span>{amountLabel && <span className="text-muted-foreground block text-xs">{amountLabel}</span>}</span>}
        <ChevronDown className={cn("text-muted-foreground size-4 shrink-0 transition-transform", !open && "-rotate-90")} />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="grid gap-4 border-t px-4 pt-4 pb-5 sm:grid-cols-2">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}
function BoxHeading({ n, title, tax, sub }: { n: string; title: string; tax?: string; sub?: string }) {
  return (
    <div className="flex items-end justify-between gap-3 px-1 pt-2">
      <div className="flex items-center gap-2"><Badge variant="outline" className="bg-card">{n}</Badge><h2 className="text-base font-medium">{title}</h2></div>
      {tax && <div className="text-muted-foreground text-sm">{sub ?? "Tax"} <span className="text-foreground privacy-sensitive tabular-nums">{tax}</span></div>}
    </div>
  );
}
const joinBits = (bits: (string | false | null | undefined)[], empty: string) => { const b = bits.filter(Boolean) as string[]; return b.length ? b.join(" · ") : empty; };

export default function Return() {
  const store = useData();
  const { go, params } = useNav();
  const focus = params.part as SectionId | undefined;
  const y = store.cur, inc = store.recIncome(y), b3 = store.rec(y), st = yearState(y);
  const c = incomeCalc(y, inc, b3), r = INCOME[y], c3 = box3Calc(y, b3);
  const [who, setWho] = useState<"me" | "partner">("me");
  const w = b3.partner ? who : "me";
  const p = inc[w], pc = w === "me" ? c.me : (c.pa ?? c.me);
  const [open, setOpen] = useState<Record<SectionId, boolean>>(() => ({ work: true, business: false, home: false, deductions: false, box2: false, box3: false, paid: false, checklist: false }));
  useEffect(() => {
    if (!focus) return;
    setOpen((o) => ({ ...o, [focus]: true }));
    setTimeout(() => document.getElementById(`part-${focus}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }, [focus, y]);
  const toggle = (id: SectionId) => (o: boolean) => setOpen((x) => ({ ...x, [id]: o }));
  const allOpen = ALL.every((k) => open[k]);
  const set = (k: keyof Person) => (v: string) => store.setPerson(y, w, { [k]: v } as Partial<Person>);
  const setB = (k: keyof Person) => (v: boolean) => store.setPerson(y, w, { [k]: v } as Partial<Person>);
  const set3 = (k: keyof YearRecord) => (v: string) => store.setRec(y, { [k]: v } as Partial<YearRecord>);
  const setComp = (k: (typeof COMPS)[number]) => (v: string) => store.setRec(y, (old) => { const n = { ...old, c: { ...old.c, [k]: v } }; const s = compSum(n); return { ...n, act: s === null ? "" : String(s) }; });
  const fid = (k: string) => `${w}-${k}`;
  const has = (v: string) => num(v) !== null;

  // Outcome text
  const big = c.out === "over" ? eur(c.refund) : c.out === "under" ? eur(c.owed) : c.out === "ok" ? "Accurate" : "";
  const verdict = c.out === "none" ? `Enter your ${y} figures to start. Open a part below and fill in what applies to you.`
    : c.out === "nocompare" ? `Estimated tax after credits: ${eur(c.due)}. Enter the total from your assessment under “Paid and assessed” to see whether it was right.`
    : c.out === "over" ? (openYear(y) ? `Your assessment is ${eur(c.refund)} higher than this estimate. Check the parts below against your assessment and correct the return for ${y} by 31 December ${y + 5}.` : `Your assessment is ${eur(c.refund)} higher, but ${y} can no longer be corrected.`)
    : c.out === "under" ? `Your assessment is ${eur(c.owed)} lower than this estimate. Check whether everything was declared; correcting it yourself avoids an additional assessment.`
    : "Your assessment matches this estimate, within €10.";
  const box3Line = !c3.known ? "" : c3.hasA && c3.taxA! < c3.taxF ? `Your actual return gives less box 3 tax (${eur(c3.taxA!)} instead of ${eur(c3.taxF)}). ${openYear(y) ? `Report it with the Opgaaf werkelijk rendement for ${y}.` : y >= thisYear() ? "Report it when you file." : ""}` : "";

  const rows: [string, number, boolean?][] = [
    ["Wages, benefits, other work", pc.wageEtc],
    ...(pc.profit ? [["Taxable profit", Math.round(pc.taxableProfit)]] as [string, number][] : []),
    ...(pc.ewfAmt || pc.interest ? [["Own home", pc.homeSaldo]] as [string, number][] : []),
    ...(pc.personal ? [["Personal deductions", -pc.personal]] as [string, number][] : []),
    ["Taxable income box 1", pc.box1, true],
    ["Box 1 tax", pc.tax1 + pc.tariefsaanpassing],
    ["Box 2 tax", pc.tax2],
    [c.partner ? "Box 3 tax (your half)" : "Box 3 tax", pc.box3Tax],
    ["Tax before credits", pc.grossTax, true],
    ["Tax credits", -pc.credits],
    ["Tax after credits", pc.due, true],
    ["Withheld and prepaid", -(pc.withheld + pc.prepaid)],
    [pc.settle >= 0 ? "Expected to pay" : "Expected to receive", Math.abs(pc.settle), true],
  ];
  const credits = [["General tax credit", pc.ahkAmt], ["Labour tax credit", pc.akAmt], ["Child credit (IACK)", pc.iackAmt]].filter(([, v]) => v) as [string, number][];

  return (
    <div className="grid grid-cols-1 gap-0">
      <PageHeader title={<>Tax return <span className="text-primary">{y}</span></>} description={<>All three boxes in one place, in the order of the return. <span className={cn(st.tone === "warning" && "font-medium text-negative")}>{st.txt}.</span></>}
        action={<Chips label="Tax year" items={YEARS.map((v) => [v, String(v)] as [number, string])} value={y} onPick={(v) => store.setCur(v)} className="max-w-full overflow-x-auto" />} />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <div className="grid min-w-0 grid-cols-1 gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-3"><Switch id="hh-partner" checked={b3.partner} onCheckedChange={(v) => store.setRec(y, { partner: v })} /><Label htmlFor="hh-partner"><Users className="size-4" />Tax partner</Label></div>
            {b3.partner && <Tabs value={w} onValueChange={(v) => setWho(v as "me" | "partner")}><TabsList><TabsTrigger value="me">My figures</TabsTrigger><TabsTrigger value="partner">Partner's figures</TabsTrigger></TabsList></Tabs>}
            <div className="ml-auto flex gap-1">
              <Button variant="ghost" size="sm" onClick={() => setOpen(Object.fromEntries(ALL.map((k) => [k, !allOpen])) as Record<SectionId, boolean>)}>{allOpen ? "Collapse all" : "Expand all"}</Button>
              <Button variant="outline" size="sm" onClick={() => go("documents")}><FileUp />Upload</Button>
            </div>
          </div>

          <BoxHeading n="Box 1" title="Work and home" tax={eur(pc.tax1 + pc.tariefsaanpassing)} />
          <Part id="work" icon={Briefcase} title="Work and benefits" open={open.work} onOpen={toggle("work")}
            summary={joinBits([has(p.wage) && `Wages ${eur(n(p.wage))}`, has(p.benefits) && `Benefits ${eur(n(p.benefits))}`, has(p.wageTax) && `withheld ${eur(n(p.wageTax))}`, p.child && "child credit"], "Salary, benefits, pension and wage tax withheld")}
            amount={pc.wageEtc ? eur(pc.wageEtc) : undefined} amountLabel="income">
            <MoneyField id={fid("wage")} label="Wages (fiscaal loon)" value={p.wage} onChange={set("wage")} min={0} hint="From your annual salary statement (jaaropgaaf)." />
            <MoneyField id={fid("benefits")} label="Benefits and pension" value={p.benefits} onChange={set("benefits")} min={0} />
            <MoneyField id={fid("other")} label="Other work (freelance, not a business)" value={p.other} onChange={set("other")} />
            <MoneyField id={fid("wageTax")} label="Wage tax withheld (loonheffing)" value={p.wageTax} onChange={set("wageTax")} min={0} />
            <div className="flex items-center gap-3 sm:col-span-2"><Switch id={fid("child")} checked={p.child} onCheckedChange={setB("child")} /><Label htmlFor={fid("child")}>A child younger than 12 lived with you in {y} (child credit)</Label></div>
          </Part>

          <Part id="business" icon={Building2} title="Self-employed (ZZP)" open={open.business} onOpen={toggle("business")}
            summary={pc.profit ? `Profit ${eur(pc.profit)} · taxable ${eur(Math.round(pc.taxableProfit))}` : "Profit from your own business"}
            amount={pc.profit ? eur(Math.round(pc.taxableProfit)) : undefined} amountLabel="taxable">
            <MoneyField id={fid("profit")} label="Profit before deductions" value={p.profit} onChange={set("profit")} hint="Can be negative." />
            <div className="grid content-start gap-3">
              <div className="flex items-center gap-3"><Switch id={fid("hours")} checked={p.hours} onCheckedChange={setB("hours")} /><Label htmlFor={fid("hours")}>I meet the hours criterion (1,225 hours)</Label></div>
              <div className="flex items-center gap-3"><Switch id={fid("starter")} checked={p.starter} onCheckedChange={setB("starter")} /><Label htmlFor={fid("starter")}>I qualify for the starters deduction</Label></div>
            </div>
            {pc.profit !== 0 && <p className="text-muted-foreground text-xs sm:col-span-2">Self-employed deduction {eur(pc.ondAftrek)} · SME profit exemption {pct(r.mkb)} = {eur(pc.mkb)}</p>}
          </Part>

          <Part id="home" icon={Home} title="Own home" open={open.home} onOpen={toggle("home")}
            summary={has(p.woz) || has(p.interest) ? joinBits([has(p.woz) && `WOZ ${eur(n(p.woz))}`, has(p.interest) && `interest ${eur(n(p.interest))}`, pc.hillen > 0 && "Hillen deduction"], "") : "WOZ value and mortgage interest of your main home"}
            amount={pc.ewfAmt || pc.interest ? eur(pc.homeSaldo) : undefined} amountLabel={pc.homeSaldo < 0 ? "deduction" : "added"}>
            <MoneyField id={fid("woz")} label={`WOZ value for ${y}`} value={p.woz} onChange={set("woz")} min={0} hint={`The WOZ decision from early ${y}, value date 1 January ${y - 1}.`} />
            <div className="grid content-start gap-1.5"><Label htmlFor={fid("share")}>Your ownership share</Label>
              <div className="relative"><input id={fid("share")} type="number" min={0} max={100} className="border-input dark:bg-input/30 num h-9 w-full rounded-lg border bg-transparent px-3 pr-8 text-base shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 md:text-sm" value={p.share} onChange={(e) => set("share")(e.target.value)} /><span className="text-muted-foreground pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm">%</span></div></div>
            <MoneyField id={fid("interest")} label="Mortgage interest and costs paid" value={p.interest} onChange={set("interest")} min={0} hint="Your share, from the annual mortgage statement." />
            {(pc.ewfAmt > 0 || pc.interest > 0) && <p className="text-muted-foreground self-end text-xs">Eigenwoningforfait {eur(pc.ewfAmt)}{pc.hillen ? ` · Hillen deduction ${eur(pc.hillen)}` : ""}</p>}
          </Part>

          <Part id="deductions" icon={HandCoins} title="Deductions" open={open.deductions} onOpen={toggle("deductions")}
            summary={pc.personal ? joinBits([pc.gifts > 0 && `gifts ${eur(pc.gifts)}`, pc.medical > 0 && `medical ${eur(pc.medical)}`, pc.alimony > 0 && `alimony ${eur(pc.alimony)}`], "") : "Gifts, medical costs, alimony, annuity premiums"}
            amount={pc.personal ? eur(-pc.personal) : undefined} amountLabel="deductible">
            <MoneyField id={fid("gifts")} label="Gifts to charities (ANBI)" value={p.gifts} onChange={set("gifts")} min={0} hint={pc.gifts ? `Deductible: ${eur(pc.gifts)} (above ${eur(pc.gThr)})` : "Above 1% of income, at least €60; at most 10%."} />
            <MoneyField id={fid("medical")} label="Specific medical costs" value={p.medical} onChange={set("medical")} min={0} hint={pc.medical ? `Deductible: ${eur(pc.medical)} (threshold ${eur(pc.medThr)})` : "Only costs not reimbursed by your insurer."} />
            <MoneyField id={fid("alimony")} label="Partner alimony paid" value={p.alimony} onChange={set("alimony")} min={0} />
            <MoneyField id={fid("annuity")} label="Annuity premiums (lijfrente)" value={p.annuity} onChange={set("annuity")} min={0} hint="Only the deductible part within your annual margin." />
            {pc.tariefsaanpassing > 0 && <p className="text-muted-foreground text-xs sm:col-span-2">Your income reaches the top bracket, so deductions only give {pct(r.limit)}: {eur(pc.tariefsaanpassing)} is added back.</p>}
          </Part>

          <BoxHeading n="Box 2" title="Substantial interest" tax={eur(pc.tax2)} />
          <Part id="box2" icon={Landmark} title="Income from a company you own 5% or more of" open={open.box2} onOpen={toggle("box2")}
            summary={has(p.box2) ? `Income ${eur(n(p.box2))}` : "Dividend or sale gain from your own company"} amount={pc.tax2 ? eur(pc.tax2) : undefined} amountLabel="tax">
            <MoneyField id={fid("box2")} label="Income from a substantial interest" value={p.box2} onChange={set("box2")} />
            <p className="text-muted-foreground self-end text-xs">Rates {y}: {r.box2.map(([u, rt]) => `${pct(rt)}${u === Infinity ? "" : ` up to ${eur(u)}`}`).join(", then ")}.</p>
          </Part>

          <BoxHeading n="Box 3" title="Savings and investments" tax={c3.known ? eur(c3.correct ?? 0) : "—"} sub={c.partner ? "Tax (household)" : "Tax"} />
          <Part id="box3" icon={PiggyBank} title="Savings, investments and debts" open={open.box3} onOpen={toggle("box3")}
            summary={c3.known ? joinBits([`assets ${eur(c3.bank + c3.other)}`, c3.hasA ? `actual return ${eur(c3.a!)}` : "no actual return entered", c3.hasA && c3.taxA! < c3.taxF && "actual return is lower"], "") : `Balances on 1 January ${y}${c.partner ? " (combined)" : ""}`}
            amount={c3.known ? eur(c3.correct ?? 0) : undefined} amountLabel="lowest tax">
            <MoneyField id="b3-bank" label="Bank and savings" value={b3.bank} onChange={set3("bank")} min={0} hint={c.partner ? "Combined with your partner." : undefined} />
            <MoneyField id="b3-other" label="Investments and other assets" value={b3.other} onChange={set3("other")} min={0} hint="Shares, funds, crypto, a second home, money lent out." />
            <MoneyField id="b3-debt" label="Box 3 debts" value={b3.debt} onChange={set3("debt")} min={0} hint="Not your mortgage on your main home." />
            <MoneyField id="b3-act" label="Actual return for the year" value={b3.act} onChange={set3("act")} hint="Interest, dividends, rent and price changes (also unrealised), minus costs. Can be negative." />
            <details className="rounded-lg border sm:col-span-2">
              <summary className="cursor-pointer px-3 py-2.5 text-sm font-medium">Build the actual return from parts</summary>
              <div className="grid gap-4 px-3 pb-3 sm:grid-cols-2">
                {COMPS.map((k) => <MoneyField key={k} id={`c_${k}`} label={COMP_LABELS[k]} value={b3.c[k] ?? ""} onChange={setComp(k)} />)}
                <p className="text-muted-foreground text-xs sm:col-span-2">Value change = value on 31 December − value on 1 January − deposits + withdrawals.</p>
              </div>
            </details>
            <div className="bg-container-inset grid gap-1.5 rounded-lg p-3 text-sm sm:col-span-2">
              <div className="flex justify-between gap-3"><span className="text-muted-foreground">Tax on assumed return</span><span className="privacy-sensitive tabular-nums">{c3.known ? eur(c3.taxF) : "—"}</span></div>
              <div className="flex justify-between gap-3"><span className="text-muted-foreground">Tax on actual return (no allowance)</span><span className="privacy-sensitive tabular-nums">{c3.hasA ? eur(c3.taxA!) : "—"}</span></div>
              <div className="flex justify-between gap-3 font-medium"><span>Lowest, used in this return</span><span className="privacy-sensitive tabular-nums">{c3.known ? eur(c3.correct ?? 0) : "—"}</span></div>
              {box3Line && <p className="text-positive mt-1 text-sm">{box3Line}</p>}
            </div>
            <MoneyField id="b3-paid" label="Box 3 tax on your assessment (optional)" value={b3.paid} onChange={set3("paid")} min={0} hint="Only to check the box 3 part on its own." />
            <p className="text-muted-foreground self-end text-xs">
              <a className="inline-flex items-center gap-1 underline underline-offset-4" href={c3.p.src} target="_blank" rel="noreferrer">Box 3 rates {y}<ExternalLink className="size-3" /></a>
              {" · "}<a className="inline-flex items-center gap-1 underline underline-offset-4" href={BD + "nl/box-3/content/veelgestelde-vragen-opgaaf-werkelijk-rendement"} target="_blank" rel="noreferrer">Actual return rules<ExternalLink className="size-3" /></a>
            </p>
          </Part>

          <BoxHeading n="Result" title="Paid and assessed" />
          <Part id="paid" icon={Receipt} title="Prepaid, withheld and your assessment" open={open.paid} onOpen={toggle("paid")}
            summary={joinBits([has(p.prepaid) && `provisional ${eur(n(p.prepaid))}`, has(p.divTax) && `dividend tax ${eur(n(p.divTax))}`, has(p.assessed) && `assessment ${eur(n(p.assessed))}`], "Enter the tax from your assessment to compare")}
            amount={has(p.assessed) ? eur(n(p.assessed)) : undefined} amountLabel="assessed">
            <MoneyField id={fid("assessed")} label="Tax after credits on your assessment" value={p.assessed} onChange={set("assessed")} min={0} hint="Total income tax and national insurance after tax credits, before wage tax withheld." />
            <MoneyField id={fid("prepaid")} label="Provisional assessment paid" value={p.prepaid} onChange={set("prepaid")} hint="Negative if you received monthly payments." />
            <MoneyField id={fid("divTax")} label="Dutch dividend tax withheld" value={p.divTax} onChange={set("divTax")} min={0} />
          </Part>

          <Part id="checklist" icon={ClipboardCheck} title={`Checklist and notes for ${y}`} open={open.checklist} onOpen={toggle("checklist")}
            summary={`${b3.docs.length} of ${DOCS.length} documents · ${b3.status}`}>
            <ul className="grid gap-3">
              {DOCS.map((d, i) => (
                <li key={d} className="flex items-start gap-3"><Checkbox id={`d${i}`} className="mt-0.5" checked={b3.docs.includes(i)} onCheckedChange={(v) => store.setRec(y, (o) => ({ ...o, docs: v ? [...new Set([...o.docs, i])] : o.docs.filter((x) => x !== i) }))} /><Label htmlFor={`d${i}`} className="leading-snug font-normal">{d}</Label></li>
              ))}
            </ul>
            <div className="grid content-start gap-4">
              <div className="grid gap-1.5"><Label htmlFor="status">Status</Label>
                <select id="status" className="border-input dark:bg-input/30 h-9 rounded-lg border bg-transparent px-3 text-sm shadow-xs" value={b3.status} onChange={(e) => store.setRec(y, { status: e.target.value })}>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select></div>
              <div className="grid gap-1.5"><Label htmlFor="notes">Notes</Label><Textarea id="notes" rows={4} placeholder="Reference numbers, what you changed…" value={b3.notes} onChange={(e) => store.setRec(y, { notes: e.target.value })} /></div>
            </div>
          </Part>
        </div>

        <a href="#return-result" onClick={(e) => { e.preventDefault(); document.getElementById("return-result")?.scrollIntoView({ behavior: "smooth" }); }}
          className="bg-card/95 shadow-border-xs fixed inset-x-3 bottom-[calc(76px+env(safe-area-inset-bottom))] z-20 flex items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-sm backdrop-blur-md lg:hidden">
          <span className="text-muted-foreground">{y}</span>
          <span className={cn("font-medium", c.out === "over" && "text-positive", c.out === "under" && "text-negative")}>{c.out === "over" ? `Paid ${eur(c.refund)} too much` : c.out === "under" ? `Paid ${eur(c.owed)} too little` : c.out === "ok" ? "Accurate" : c.known ? `${c.settle >= 0 ? "Pay" : "Get back"} ${eur(Math.abs(c.settle))}` : "Enter figures"}</span>
          <span className="text-muted-foreground text-xs underline underline-offset-4">Result</span>
        </a>

        <Card id="return-result" className="scroll-mt-24 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto" aria-live="polite">
          <CardHeader><CardTitle>{c.partner ? `Household result ${y}` : `Result ${y}`}</CardTitle><CardDescription>Estimate of the whole return, compared with your assessment.</CardDescription>
            {c.partner && <CardAction><Badge variant="outline">{w === "me" ? "Breakdown: you" : "Breakdown: partner"}</Badge></CardAction>}</CardHeader>
          <CardContent className="grid gap-4">
            <OutcomeScale c={c} />
            {big && <div className={cn("privacy-sensitive tabular-nums text-5xl font-medium tracking-tight", c.out === "over" && "text-positive", c.out === "under" && "text-negative")}>{big}</div>}
            <p className="text-sm">{verdict}</p>
            <div className="bg-container-inset grid grid-cols-3 gap-2 rounded-lg p-3 text-sm">
              {[["Box 1", c.people.reduce((s, x) => s + x.tax1 + x.tariefsaanpassing, 0)], ["Box 2", c.people.reduce((s, x) => s + x.tax2, 0)], ["Box 3", c.box3TaxTotal]].map(([l, v]) => (
                <button key={l as string} type="button" className="hover:bg-accent rounded-md p-1.5 text-left" onClick={() => { const id: SectionId = l === "Box 1" ? "work" : l === "Box 2" ? "box2" : "box3"; setOpen((o) => ({ ...o, [id]: true })); document.getElementById(`part-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>
                  <div className="text-muted-foreground text-xs">{l}</div><div className="privacy-sensitive tabular-nums">{eur(v as number)}</div>
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div><div className="text-muted-foreground text-xs">Estimated tax</div><div className="privacy-sensitive tabular-nums text-base">{c.known ? eur(c.due) : "—"}</div></div>
              <div><div className="text-muted-foreground text-xs">On assessment</div><div className="privacy-sensitive tabular-nums text-base">{c.assessed !== null ? eur(c.assessed) : "—"}</div></div>
              <div className="col-span-2"><div className="text-muted-foreground text-xs">{c.settle >= 0 ? "Expected to pay" : "Expected to get back"}</div><div className="privacy-sensitive tabular-nums text-base">{c.known ? eur(Math.abs(c.settle)) : "—"}</div></div>
            </div>
            <Separator />
            <dl className="grid text-sm">
              {rows.map(([k, v, t]) => <div key={k} className={cn("flex justify-between gap-3 border-b border-dashed py-1.5 last:border-0", t && "font-medium")}><dt>{k}</dt><dd className="privacy-sensitive tabular-nums whitespace-nowrap">{v < 0 ? "− " + eur(-v) : eur(v)}</dd></div>)}
            </dl>
            {credits.length > 0 && <p className="text-muted-foreground -mt-2 text-xs">Credits: {credits.map(([k, v]) => `${k.toLowerCase()} ${eur(v)}`).join(", ")}.</p>}
            <details className="text-muted-foreground text-xs">
              <summary className="cursor-pointer">Rates for {y} and sources</summary>
              <p className="mt-2">Box 1: {r.box1.map(([u, rt]) => `${pct(rt)}${u === Infinity ? "" : ` up to ${eur(u)}`}`).join(", ")}. Deductions limited to {pct(r.limit)} in the top bracket.</p>
              <ul className="mt-2 grid gap-1">{[...incomeSources(y), [`Box 3 rates ${y}`, c3.p.src] as [string, string]].map(([t, u]) => <li key={t}><a href={u} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline underline-offset-4">{t}<ExternalLink className="size-3" /></a></li>)}</ul>
            </details>
            <p className="text-muted-foreground text-xs">For people below the AOW age who lived in the Netherlands all year. Not included: the 30% ruling, allowances, losses from earlier years and rare deductions. Estimate, not tax advice.</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
const n = (v: string) => num(v) ?? 0;
