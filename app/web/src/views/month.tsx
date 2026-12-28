/** One month at a glance: what went out, compared with the month before, the biggest categories and
 *  payments, and payments that look like money moving between your own accounts. */
import type { MonthBudgets, MonthReport, TransferSuggestion } from "@finances/shared";
import { ArrowLeftRight, Wallet, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { BudgetSection } from "@/components/budgets";
import { CashFlowSection } from "@/components/cashflow";
import { Avatar, BarList, DeltaPill, Section } from "@/components/finance";
import { Cover, Hero, HeroCell } from "@/components/kit/cover";
import { api, qs } from "@/lib/api";
import { useData } from "@/lib/data";
import { dateLabel, money, moneySigned, monthLong } from "@/lib/format";
import { useNav } from "@/lib/router";
import { useToast } from "@/lib/toast";

type Data = MonthReport & { budgets: MonthBudgets; through: string | null; transferSuggestions: TransferSuggestion[]; ownNames: string[] };
const endOfMonth = (ym: string) => `${ym}-${String(new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0).getDate()).padStart(2, "0")}`;
let remembered = ""; // the month you picked, while the app is open

export function MonthView() {
  const { go } = useNav();
  const { reload } = useData();
  const toast = useToast();
  const [month, setMonth] = useState(remembered);
  const [d, setD] = useState<Data | null>(null);
  const [version, setVersion] = useState(0);
  const load = async () => setVersion((v) => v + 1);
  useEffect(() => {
    remembered = month;
    api<Data>(`/month?${qs(month ? { month } : {})}`).then((r) => { setD(r); if (!month) setMonth(r.month); }, () => {});
  }, [month, version]);
  if (!d) return null;
  const change = d.spendCents - d.prevSpendCents;
  const toTx = (params: Record<string, string>) => go("transactions", { month: d.month, ...params });

  const yesMine = async (sg: TransferSuggestion) => {
    try {
      if (sg.counterIban) await api("/accounts", { method: "PUT", json: { account: sg.counterIban, name: sg.name, kind: "savings" } });
      else await api("/settings", { method: "PUT", json: { own_names: [...d.ownNames, sg.name] } });
      toast(`${sg.name}: now counted as a transfer between your accounts`); window.dispatchEvent(new Event("accounts-changed")); await reload(); await load();
    } catch (e) { toast((e as Error).message, true); }
  };
  const notMine = async (sg: TransferSuggestion) => {
    try { await api("/transfers/dismiss", { method: "POST", json: { key: sg.key } }); await load(); } catch (e) { toast((e as Error).message, true); }
  };

  return <div className="flex flex-col gap-4">
    <div className="flex flex-wrap items-end gap-3">
      <NativeSelect value={d.month} onChange={(e) => setMonth(e.target.value)} aria-label="Month" className="w-56">
        {d.months.map((m) => <NativeSelectOption key={m} value={m}>{monthLong(m)}</NativeSelectOption>)}
      </NativeSelect>
      <span className="pb-2 text-sm text-muted-foreground">compared with {monthLong(d.previous)}</span>
    </div>

    <Hero cover={<Cover hue={155} icon={Wallet} />} label={monthLong(d.month)} kicker={<>Spent this month<span className="rounded-full bg-white dark:bg-neutral-900"><DeltaPill now={d.spendCents} before={d.prevSpendCents} invert /></span></>}
      title={<span className="privacy-sensitive tabular-nums">{money(d.spendCents, true)}</span>} onOpen={() => toTx({})}
      note={d.prevSpendCents ? <span className="privacy-sensitive">{change > 0 ? "+" : "−"}{money(Math.abs(change), true)} vs {money(d.prevSpendCents, true)} in {monthLong(d.previous)}</span> : "No spending the month before"}>
      <HeroCell label="Income" value={money(d.incomeCents, true)} />
      <HeroCell label="Left over" value={moneySigned(d.netCents, true)} />
      <HeroCell label="Income before" value={money(d.prevIncomeCents, true)} unit={monthLong(d.previous)} className="hidden sm:flex" />
    </Hero>

    {d.transfersCents > 0 && <Alert><ArrowLeftRight /><AlertDescription><span><span className="privacy-sensitive">{money(d.transfersCents, true)}</span> moved between your own accounts this month. It's not counted as income or spending.</span></AlertDescription></Alert>}

    {d.transferSuggestions.length > 0 && <Section title={<><ArrowLeftRight className="size-4" />Between your own accounts?</>}
      description="These look like money moving between your own accounts, but they're counted as spending or income now. Confirm the ones that are yours: everything to and from them then counts as a transfer.">
      <div className="-mx-2 flex flex-col">{d.transferSuggestions.map((sg) => <div key={sg.key} className="flex flex-wrap items-center gap-3 rounded-md px-2 py-2.5">
        <div className="min-w-0 flex-1"><div className="text-sm font-medium">{sg.name}</div>
          <div className="privacy-sensitive text-xs text-muted-foreground">{sg.counterIban ? `${sg.counterIban} · ` : ""}{money(sg.outCents, true)} sent{sg.inCents ? ` · ${money(sg.inCents, true)} received` : ""} · {sg.count} payments{sg.reason === "both_ways" ? " · money goes both ways" : " · round amounts"}</div></div>
        <Button size="sm" variant="outline" onClick={() => void yesMine(sg)}>Yes, my account</Button>
        <Button size="sm" variant="ghost" onClick={() => void notMine(sg)}>No</Button>
      </div>)}</div>
    </Section>}

    {d.uncategorized > 0 && <Alert className="flex items-center border-amber-500/40 [&>svg]:text-amber-500"><TriangleAlert />
      <AlertDescription className="flex-1 text-foreground"><span><b>{d.uncategorized}</b> transactions this month have no category yet.</span></AlertDescription>
      <Button size="sm" variant="outline" className="ml-auto" onClick={() => toTx({ category: "none" })}>Categorize</Button></Alert>}

    <BudgetSection data={d.budgets} through={d.through} onOpen={(id) => toTx({ category: String(id) })} onSaved={() => void load()} />

    <CashFlowSection start={`${d.month}-01`} end={endOfMonth(d.month)} onPick={toTx} />

    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Section title="Biggest costs" description={`Where the money went in ${monthLong(d.month)}, and the change since ${monthLong(d.previous)}`}>
        {d.categories.length ? <BarList totalCents={d.spendCents} items={d.categories.map((c) => ({
          key: c.name, amountCents: c.amountCents, color: c.color, onClick: c.id ? () => toTx({ category: String(c.id) }) : undefined,
          label: <span className="flex items-center gap-2">{c.name}{c.prevCents > 0 && <DeltaPill now={c.amountCents} before={c.prevCents} invert />}{!c.prevCents && <span className="text-xs text-muted-foreground">new</span>}</span>,
        }))} /> : <p className="text-sm text-muted-foreground">No spending this month.</p>}
      </Section>
      <Section title="Biggest payments" description="The largest single payments this month">
        {d.payments.length ? <div className="-mx-2 flex flex-col">{d.payments.map((p) => <button key={p.id} type="button" onClick={() => toTx({ q: p.name })}
          className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-accent/50">
          <Avatar name={p.name} categoryId={p.categoryId} domain={p.logoDomain} />
          <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{p.name}</div><div className="text-xs text-muted-foreground">{dateLabel(p.date)}</div></div>
          <div className="privacy-sensitive text-sm font-medium tabular-nums">{money(p.amountCents)}</div>
        </button>)}</div> : <p className="text-sm text-muted-foreground">No payments this month.</p>}
      </Section>
    </div>
  </div>;
}
