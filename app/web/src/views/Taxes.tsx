/**
 * Taxes: the Dutch Tax Helper module, with a panel on top that uses the uploaded bank files:
 * 1 January balances for box 3, mortgage interest from the schedule (checked against the bank payments),
 * and the money received per payer (employers, benefits) as a check against the annual statements.
 */
import { TaxModule } from "@myfinances/dutch-tax-module";
import { Banknote, ChevronDown, House, PiggyBank, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { api } from "@/lib/api";
import { dateLabel, money } from "@/lib/format";
import { useNav } from "@/lib/router";
import { useToast } from "@/lib/toast";
import { cn } from "@/lib/utils";

interface Balance { account: string; name: string; kind: string; cents: number | null; how: "before" | "worked back" | "missing"; from: string | null; check: boolean }
interface Insights {
  year: number; years: number[];
  box3: { date: string; accounts: Balance[]; totalCents: number; inReturn: string };
  mortgage: null | { interestCents: number; scheduleMonths: number; bankMonths: number; bankPaidCents: number; schedulePaymentsCents: number; inReturn: string };
  income: { payer: string; totalCents: number; count: number; months: number; regular: boolean; lastDate: string }[];
  taxOffice: { paidCents: number; receivedCents: number };
}
const OPEN_KEY = "finances-tax-bank-open";
const inReturnText = (v: string) => (v === "" || v === undefined ? "not filled in yet" : money(Math.round(Number(v) * 100)));
const sameAsReturn = (v: string, cents: number) => v !== "" && Math.round(Number(v) * 100) === cents;

function Block({ icon, title, children, className }: { icon: React.ReactNode; title: string; children: React.ReactNode; className?: string }) {
  return <div className={cn("flex flex-col gap-3 rounded-xl bg-container-inset p-4", className)}>
    <div className="flex items-center gap-2 text-sm font-medium">{icon}{title}</div>{children}
  </div>;
}

function FromBank({ onApplied }: { onApplied: () => void }) {
  const toast = useToast();
  const { go } = useNav();
  const [year, setYear] = useState<number | null>(null);
  const [d, setD] = useState<Insights | null>(null);
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(OPEN_KEY) !== "0"; } catch { return true; } });
  const load = (y?: number) => api<Insights>(`/insights/tax${y ? `?year=${y}` : ""}`).then((r) => { setD(r); setYear(r.year); });
  useEffect(() => { load(); }, []);
  if (!d || !d.years.length) return null;
  const apply = async (field: "box3_bank" | "mortgage_interest", cents: number, what: string) => {
    try { await api("/insights/tax/apply", { method: "POST", json: { year: d.year, field, cents } }); toast(`${what} for ${d.year} filled in`); await load(d.year); onApplied(); }
    catch (e) { toast((e as Error).message, true); }
  };
  const counted = d.box3.accounts.filter((a) => a.cents !== null && (a.kind === "bank" || a.kind === "savings"));
  const other = d.box3.accounts.filter((a) => !(a.cents !== null && (a.kind === "bank" || a.kind === "savings")));
  const m = d.mortgage;
  const regular = d.income.filter((i) => i.regular), once = d.income.filter((i) => !i.regular);
  return <Card className="tax-from-bank mb-6 gap-4 py-4">
    <Collapsible open={open} onOpenChange={(o) => { setOpen(o); try { localStorage.setItem(OPEN_KEY, o ? "1" : "0"); } catch { /* */ } }}>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <CollapsibleTrigger className="group/fb flex items-center gap-2 text-left">
            <ChevronDown className="size-4 text-muted-foreground transition-transform group-data-[state=closed]/fb:-rotate-90" />
            <div><div className="font-medium">From your bank files</div><div className="text-sm text-muted-foreground">What your uploads show for the tax return. Your annual statements stay the official source.</div></div>
          </CollapsibleTrigger>
          {open && <div className="segmented ml-auto">{d.years.map((y) => <button key={y} aria-pressed={y === year} onClick={() => load(y)}>{y}</button>)}</div>}
        </div>
        <CollapsibleContent>
          <div className="grid gap-3 lg:grid-cols-3">
            <Block icon={<PiggyBank className="size-4 text-[#12b76a]" />} title={`Box 3 · bank balances on 1 January ${d.year}`}>
              <ul className="flex flex-col gap-1.5 text-sm">{counted.map((a) => <li key={a.account} className="flex items-baseline justify-between gap-2">
                <span className="min-w-0"><span className="block truncate">{a.name}</span>
                  <span className={cn("block text-xs", a.check ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground")}>
                    {a.how === "before" ? `balance after ${dateLabel(a.from!)}` : `worked back from ${dateLabel(a.from!)}`}{a.check ? " · check: files may have a gap" : ""}</span></span>
                <span className="privacy-sensitive shrink-0 tabular-nums">{money(a.cents!)}</span></li>)}
                {!counted.length && <li className="text-muted-foreground">No balances for this date in your files.</li>}
              </ul>
              {other.length > 0 && <p className="text-xs text-muted-foreground">Not counted: {other.map((a) => `${a.name}${a.cents === null ? " (no balance in the files, add it yourself)" : a.kind === "investment" ? " (investments go under other assets)" : ""}`).join(", ")}.</p>}
              <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm">
                <span><span className="text-muted-foreground">Total </span><b className="privacy-sensitive tabular-nums">{money(d.box3.totalCents)}</b><span className="block text-xs text-muted-foreground">In your return: <span className="privacy-sensitive">{inReturnText(d.box3.inReturn)}</span></span></span>
                <Button size="sm" variant={sameAsReturn(d.box3.inReturn, d.box3.totalCents) ? "ghost" : "default"} disabled={!counted.length || sameAsReturn(d.box3.inReturn, d.box3.totalCents)}
                  onClick={() => apply("box3_bank", d.box3.totalCents, "Bank balances")}>{sameAsReturn(d.box3.inReturn, d.box3.totalCents) ? "In your return" : "Use in return"}</Button>
              </div>
            </Block>

            <Block icon={<House className="size-4 text-[#1570ef]" />} title={`Mortgage interest paid in ${d.year}`}>
              {m ? <>
                <div className="privacy-sensitive text-2xl font-medium tabular-nums">{money(m.interestCents)}</div>
                <p className="text-sm text-muted-foreground">From your mortgage schedule ({m.scheduleMonths} payments). {m.bankMonths
                  ? <>Your bank files show {m.bankMonths} of them, <span className="privacy-sensitive">{money(m.bankPaidCents, true)}</span> paid against <span className="privacy-sensitive">{money(m.schedulePaymentsCents, true)}</span> due.</>
                  : "No payments for this year in your bank files to check against."}</p>
                <p className="text-xs text-muted-foreground">Your lender's annual statement (jaaroverzicht) is the official figure. With a fiscal partner, split it in the return.</p>
                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm">
                  <span className="text-xs text-muted-foreground">In your return: <span className="privacy-sensitive">{inReturnText(m.inReturn)}</span></span>
                  <Button size="sm" variant={sameAsReturn(m.inReturn, m.interestCents) ? "ghost" : "default"} disabled={sameAsReturn(m.inReturn, m.interestCents) || !m.scheduleMonths}
                    onClick={() => apply("mortgage_interest", m.interestCents, "Mortgage interest")}>{sameAsReturn(m.inReturn, m.interestCents) ? "In your return" : "Use in return"}</Button>
                </div>
              </> : <><p className="text-sm text-muted-foreground">Add your loan on the Mortgage page and the interest per year is worked out from it, checked against the payments in your bank files.</p>
                <div className="mt-auto"><Button size="sm" variant="outline" onClick={() => go("mortgage")}>Go to Mortgage</Button></div></>}
            </Block>

            <Block icon={<Banknote className="size-4 text-[#875bf7]" />} title={`Money received in ${d.year}`}>
              {regular.length > 0 && <ul className="flex flex-col gap-1.5 text-sm">{regular.map((i) => <li key={i.payer} className="flex items-baseline justify-between gap-2">
                <span className="min-w-0"><span className="block truncate">{i.payer}</span><span className="block text-xs text-muted-foreground">{i.months} months · probably salary or a benefit</span></span>
                <span className="privacy-sensitive shrink-0 tabular-nums">{money(i.totalCents)}</span></li>)}</ul>}
              {once.length > 0 && <p className="text-xs text-muted-foreground">Also received: {once.slice(0, 4).map((i) => i.payer).join(", ")}{once.length > 4 ? ` and ${once.length - 4} more` : ""}.</p>}
              {!d.income.length && <p className="text-sm text-muted-foreground">No income found for this year.</p>}
              {(d.taxOffice.paidCents > 0 || d.taxOffice.receivedCents > 0) && <p className="text-xs text-muted-foreground">Belastingdienst: <span className="privacy-sensitive">paid {money(d.taxOffice.paidCents, true)}, received {money(d.taxOffice.receivedCents, true)}</span> this year.</p>}
              <p className="mt-auto flex gap-2 border-t pt-3 text-xs text-muted-foreground"><TriangleAlert className="size-3.5 shrink-0 text-amber-500" />
                These are net amounts, after wage tax and pension. The return needs the gross wage (fiscaal loon) and the wage tax withheld from each payer's jaaropgaaf, so they aren't filled in from here. Check you have a jaaropgaaf for every regular payer.</p>
            </Block>
          </div>
        </CollapsibleContent>
      </CardContent>
    </Collapsible>
  </Card>;
}

export default function Taxes() {
  const [version, setVersion] = useState(0); // remount the module after a figure was filled in, so it shows it
  return <>
    <FromBank onApplied={() => setVersion((v) => v + 1)} />
    <TaxModule key={version} apiBase="/api/tax" />
  </>;
}
