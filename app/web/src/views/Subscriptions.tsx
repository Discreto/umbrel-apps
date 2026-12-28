import type { SavingTip, SubscriptionItem } from "@finances/shared";
import { ArrowLeftRight, BellRing, CalendarClock, ChevronDown, Lightbulb, Link2, Plus, Scissors, Search, TrendingUp, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Avatar, Field, FormPanel, PageHeader, Section, Stat } from "@/components/finance";
import { SubCalendar } from "@/components/subscriptions/calendar";
import { cycleLabel, groupLabel, methodLabel, priceLabel, whenLabel, type ScreenData } from "@/components/subscriptions/common";
import { SubDetail } from "@/components/subscriptions/detail";
import { SubForm } from "@/components/subscriptions/form";
import { SubStats } from "@/components/subscriptions/stats";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { api } from "@/lib/api";
import { useData } from "@/lib/data";
import { centsToInput, dateLabel, euroInput, money } from "@/lib/format";
import { plural, t } from "@/lib/i18n";
import { useToast } from "@/lib/toast";
import { cn } from "@/lib/utils";

type Tab = "list" | "calendar" | "stats";
const TABS: [Tab, string][] = [["list", "List"], ["calendar", "Calendar"], ["stats", "Statistics"]];
const SORTS = { price: "Most expensive first", next: "Next payment first", name: "By name", group: "By category" } as const;
type Sort = keyof typeof SORTS;
const ALL = "\u0000all";
// remembered while the app is open
let lastTab: Tab = "list", lastSort: Sort = "price";
const amber = "border-amber-500/40 text-amber-600 dark:text-amber-400";

export default function Subscriptions() {
  const { catByName } = useData();
  const toast = useToast();
  const [data, setData] = useState<ScreenData | null>(null);
  const [tab, setTabState] = useState<Tab>(lastTab);
  const [open, setOpen] = useState<SubscriptionItem | null>(null);
  const [edit, setEdit] = useState<Partial<SubscriptionItem> | null>(null);
  const [budget, setBudget] = useState<string | null>(null);
  const [f, setF] = useState({ q: "", group: ALL, method: ALL, sort: lastSort });
  const load = () => api<ScreenData>("/subscriptions").then(setData, (e) => toast(t((e as Error).message), true));
  useEffect(() => { void load(); }, []);
  if (!data) return null;
  const setTab = (v: Tab) => { lastTab = v; setTabState(v); };
  const reload = () => { setEdit(null); setOpen(null); setBudget(null); void load(); };
  const post = async (path: string, json: object, msg?: string) => { try { await api(path, { method: "POST", json }); if (msg) toast(msg); void load(); } catch (e) { toast(t((e as Error).message), true); } };
  const { totals, stats } = data;
  const subCat = catByName("Subscriptions")?.id ?? null;
  const byRef = (id: number | null, key: string) => data.items.find((i) => (id !== null ? i.id === id : i.key === key)) ?? null;

  const shown = data.items.filter((i) => (!f.q.trim() || `${i.name} ${i.notes}`.toLowerCase().includes(f.q.trim().toLowerCase())) && (f.group === ALL || i.group === f.group) && (f.method === ALL || i.paymentMethod === f.method));
  const order: Record<Sort, (a: SubscriptionItem, b: SubscriptionItem) => number> = {
    price: (a, b) => b.monthlyCents - a.monthlyCents, next: (a, b) => (a.nextDate ?? "9").localeCompare(b.nextDate ?? "9"), name: (a, b) => a.name.localeCompare(b.name),
    group: (a, b) => (a.group ? 0 : 1) - (b.group ? 0 : 1) || groupLabel(a.group).localeCompare(groupLabel(b.group)) || b.monthlyCents - a.monthlyCents };
  shown.sort((a, b) => Number(b.counts) - Number(a.counts) || order[f.sort](a, b));
  const running = shown.filter((i) => !i.hidden && !i.ended), subs = running.filter((i) => i.section === "subscriptions"), bills = running.filter((i) => i.section === "bills");
  const cancelled = shown.filter((i) => !i.hidden && i.ended), hidden = shown.filter((i) => i.hidden);
  const groups = [...new Set(data.items.map((i) => i.group))].sort((a, b) => groupLabel(a).localeCompare(groupLabel(b))), methods = [...new Set(data.items.map((i) => i.paymentMethod))].sort();
  const filtering = !!f.q.trim() || f.group !== ALL || f.method !== ALL;

  const row = (i: SubscriptionItem) => <button key={`${i.id}-${i.key}`} onClick={() => setOpen(i)}
    className={cn("sub-row flex w-full items-center gap-3 rounded-md px-2 py-2.5 text-left hover:bg-accent/50", !i.counts && "opacity-55")}>
    <Avatar name={i.name} categoryId={i.categoryId ?? subCat} domain={i.logoDomain} />
    <div className="min-w-0 flex-1"><div className="sub-name flex flex-wrap items-center gap-1.5 text-sm font-medium"><span translate="no">{i.name}</span>
      {i.origin === "manual" && i.source === "bank" && <Badge variant="outline" title={t("Your subscription, linked to its payments in your bank data")}><Link2 />{t("linked")}</Badge>}
      {i.shared && <Badge variant="secondary"><ArrowLeftRight />{i.payerThisYear ? t("Shared · {x} pays {y}", { x: i.payerThisYear, y: data.year }) : t("Shared")}</Badge>}
      {i.priceChangeCents > 0 && !i.ownPrice && <Badge variant="outline" className={amber}><TrendingUp />{money(i.priceChangeCents)}</Badge>}
      {!i.active && !i.ended && i.source === "bank" && <Badge variant="outline">{t("stopped?")}</Badge>}
      {!i.autoRenew && !i.ended && <Badge variant="outline">{t("renew it yourself")}</Badge>}
      {i.cancelNow && <Badge variant="outline" className={amber}><Scissors />{t("cancel it")}</Badge>}
      {i.remindNow && <Badge variant="outline" className={amber}><BellRing />{whenLabel(i.daysUntil ?? 0)}</Badge>}</div>
      <div className="mt-0.5 truncate text-xs text-muted-foreground">{priceLabel(i.priceCents, i.currency)} / {cycleLabel(i.period, i.intervalCount)}
        {i.ended ? (i.endedOn ? ` · ${t("cancelled {x}", { x: dateLabel(i.endedOn) })}` : "") : i.nextDate ? ` · ${t("next {x}", { x: dateLabel(i.nextDate) })}` : i.payDay ? ` · ${i.payDay}` : i.lastDate ? ` · ${t("last {x}", { x: dateLabel(i.lastDate) })}` : ""}
        {i.group && i.section === "subscriptions" ? ` · ${groupLabel(i.group)}` : ""}{i.notes ? ` · ${i.notes}` : ""}</div></div>
    <div className="sub-amt privacy-sensitive text-right"><div className="text-sm font-medium tabular-nums">{i.noRate ? "–" : money(i.monthlyCents)}</div><div className="text-xs text-muted-foreground">{t("/month")}</div></div>
  </button>;
  const folded = (label: string, list: SubscriptionItem[]) => list.length > 0 && <Card className="py-4"><CardContent><Collapsible className="group/hid">
    <CollapsibleTrigger className="flex w-full items-center justify-between text-sm font-medium">{t(label, { n: list.length })}<ChevronDown className="size-4 transition-transform group-data-[state=open]/hid:rotate-180" /></CollapsibleTrigger>
    <CollapsibleContent className="-mx-2 mt-2 flex flex-col">{list.map(row)}</CollapsibleContent></Collapsible></CardContent></Card>;

  const spent = totals.subscriptionsMonthlyCents as number, over = data.budgetCents !== null ? spent - data.budgetCents : 0;
  const saveBudget = async () => {
    const cents = euroInput(budget ?? "");
    try { await api("/settings", { method: "PUT", json: { subscriptions_budget_cents: cents } }); toast(t("Saved")); reload(); } catch (e) { toast(t((e as Error).message), true); }
  };
  const tip = (x: SavingTip) => x.kind === "still_charged" ? t("{x} is cancelled, but {y} was still taken on {z}.", { x: x.name, y: money(x.amountCents), z: dateLabel(x.date) })
    : x.kind === "same_kind" ? t("{n} at once in {x}: {y}, together {z} a month.", { n: x.names.length, x: groupLabel(x.group), y: x.names.join(", "), z: money(x.monthlyCents) })
    : t("{x} went from {y} to {z}: {w} more a year.", { x: x.name, y: money(x.fromCents), z: money(x.toCents), w: money(x.yearlyCents) });
  const openTip = (x: SavingTip) => (x.kind === "same_kind" ? setF({ ...f, q: "", method: ALL, group: x.group }) : setOpen(byRef(x.id, x.key)));

  return <>
    <PageHeader title={t("Subscriptions")} action={<Button onClick={() => setEdit({ period: "monthly", source: "manual" })}><Plus />{t("Add")}</Button>}
      description={t("Found automatically from repeating payments in your bank data. Add the ones you pay elsewhere or share with others.")} />
    <div className="flex flex-col gap-4">
      {data.linkSuggestions.map((l) => <div key={`${l.subscriptionId}-${l.bankKey}`} className="flex flex-wrap items-center gap-3 rounded-xl border border-primary/30 bg-primary/[0.04] px-4 py-3 text-sm">
        <Link2 className="size-4 shrink-0 text-primary" />
        <div className="min-w-0 flex-1"><div className="font-medium">{t("Are these payments your {x} subscription?", { x: l.name })}</div>
          <div className="privacy-sensitive text-muted-foreground"><span translate="no">“{l.bankName}”</span>: {money(l.bankAmountCents)} / {cycleLabel(l.period)} · {plural(l.count, "{n} payment", "{n} payments")}{l.lastDate ? `, ${t("last {x}", { x: dateLabel(l.lastDate) })}` : ""}{l.amountClose ? "" : ` · ${t("a different amount than you entered")}`}</div></div>
        <Button size="sm" onClick={() => void post(`/subscriptions/${l.subscriptionId}/link`, { key: l.bankKey }, t("Linked: {x} now follows its bank payments", { x: l.name }))}>{t("Yes, the same")}</Button>
        <Button size="sm" variant="ghost" onClick={() => void post(`/subscriptions/${l.subscriptionId}/dismiss-link`, { key: l.bankKey })}>{t("No")}</Button>
      </div>)}
      {open && <SubDetail item={open} data={data} onClose={() => setOpen(null)} onEdit={(i) => { setOpen(null); setEdit(i); }} onSaved={reload} />}
      {edit && <SubForm item={edit} data={data} onClose={() => setEdit(null)} onSaved={reload} />}
      {budget !== null && <FormPanel title={t("Budget for subscriptions")} description={t("What you want to spend on them per month, on average. Fixed bills such as energy don't count.")} onClose={() => setBudget(null)}
        footer={<>{data.budgetCents !== null && <Button variant="ghost" className="mr-auto" onClick={async () => { try { await api("/settings", { method: "PUT", json: { subscriptions_budget_cents: null } }); reload(); } catch (e) { toast(t((e as Error).message), true); } }}>{t("No budget")}</Button>}
          <Button variant="ghost" onClick={() => setBudget(null)}>{t("Cancel")}</Button><Button onClick={() => void saveBudget()}>{t("Save")}</Button></>}>
        <Field label={t("Per month (€)")}><Input type="text" inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="75" /></Field></FormPanel>}

      <div className="stats grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label={t("Per month")} value={money(spent)} valueClass={over > 0 ? "text-negative" : ""}
          badge={<button type="button" className="block text-xs leading-5 font-medium underline-offset-2 hover:underline" onClick={() => setBudget(centsToInput(data.budgetCents))}>{data.budgetCents === null ? t("Set a budget") : t("Budget")}</button>}
          hint={data.budgetCents !== null ? <span className="flex flex-col gap-1.5"><span className="h-1.5 overflow-hidden rounded-full bg-muted"><span className={cn("block h-full rounded-full", over > 0 ? "bg-negative" : "bg-positive")} style={{ width: `${Math.min(100, (spent / data.budgetCents) * 100)}%` }} /></span>
            {over > 0 ? t("{x} over your budget of {y}", { x: money(over), y: money(data.budgetCents) }) : t("{x} left of {y}", { x: money(-over), y: money(data.budgetCents) })}</span>
            : totals.sharedByOthers.length ? t("{n1} active · {n2} paid by others in {x}", { n1: totals.subscriptionsCount, n2: totals.sharedByOthers.length, x: data.year }) : t("{n} active", { n: totals.subscriptionsCount })} />
        <Stat label={t("Per year")} value={money(totals.subscriptionsYearlyCents, true)} hint={t("What you pay yourself")} />
        <Stat label={t("Still due this month")} value={money(stats.dueThisMonthCents)} hint={t("Subscriptions only")} />
        <Stat label={t("Fixed bills / month")} value={money(totals.billsMonthlyCents, true)} hint={t("{n} recurring: mortgage, utilities, insurance…", { n: totals.billsCount })} />
      </div>

      <div className="segmented self-start" role="tablist" aria-label={t("Subscriptions")}>{TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{t(label)}</button>)}</div>

      {tab === "calendar" && <SubCalendar data={data} onOpen={setOpen} />}
      {tab === "stats" && <SubStats data={data} onFilter={(x) => { setF({ ...f, q: "", group: x.group ?? ALL, method: x.method ?? ALL }); setTab("list"); }} />}
      {tab === "list" && <>
        {data.tips.length > 0 && !filtering && <Section title={<><Lightbulb className="size-4" />{t("Worth a look")}</>} description={t("Worked out on your Umbrel from your own payments.")}>
          <div className="-mx-2 flex flex-col">{data.tips.map((x, n) => <button key={n} type="button" onClick={() => openTip(x)} className="privacy-sensitive w-full rounded-md px-2 py-2 text-left text-sm hover:bg-accent/50">{tip(x)}</button>)}</div></Section>}
        {totals.upcoming.length > 0 && !filtering && <Section title={<><CalendarClock className="size-4" />{t("Coming up")}</>} description={t("Payments in the next 31 days. Set a reminder on a subscription to see it on every screen when it's due.")}>
          <div className="-mx-2 flex flex-col">{totals.upcoming.slice(0, 6).map((u: { id: number | null; key: string; name: string; nextDate: string; daysUntil: number; amountCents: number; logoDomain: string | null; categoryId: number | null }) =>
            <button key={`${u.id}-${u.key}-${u.name}`} onClick={() => setOpen(byRef(u.id, u.key))} className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-accent/50">
              <Avatar name={u.name} categoryId={u.categoryId ?? subCat} domain={u.logoDomain} />
              <div className="min-w-0 flex-1"><div className="text-sm font-medium" translate="no">{u.name}</div><div className="text-xs text-muted-foreground">{dateLabel(u.nextDate)} · {whenLabel(u.daysUntil)}</div></div>
              <div className="privacy-sensitive text-sm font-medium tabular-nums">{money(u.amountCents)}</div>
            </button>)}</div>
          {totals.upcoming.length > 6 && <Button variant="ghost" size="sm" className="mt-1 -ml-2" onClick={() => setTab("calendar")}>{t("See the whole month")}</Button>}
        </Section>}
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-[minmax(0,1fr)_repeat(3,13rem)] [&_[data-slot=native-select-wrapper]]:w-full">
          <div className="relative col-span-2 lg:col-span-1"><Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder={t("Search subscriptions")} aria-label={t("Search subscriptions")} className="pl-9" /></div>
          <NativeSelect value={f.group} onChange={(e) => setF({ ...f, group: e.target.value })} aria-label={t("Category")}><NativeSelectOption value={ALL}>{t("Every category")}</NativeSelectOption>{groups.map((g) => <NativeSelectOption key={g} value={g}>{groupLabel(g)}</NativeSelectOption>)}</NativeSelect>
          <NativeSelect value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })} aria-label={t("Payment method")}><NativeSelectOption value={ALL}>{t("Every payment method")}</NativeSelectOption>{methods.map((g) => <NativeSelectOption key={g} value={g}>{methodLabel(g)}</NativeSelectOption>)}</NativeSelect>
          <span className="col-span-2 flex gap-2 lg:col-span-1"><NativeSelect value={f.sort} onChange={(e) => { lastSort = e.target.value as Sort; setF({ ...f, sort: lastSort }); }} aria-label={t("Order")}>{Object.entries(SORTS).map(([k, v]) => <NativeSelectOption key={k} value={k}>{t(v)}</NativeSelectOption>)}</NativeSelect>
            {filtering && <Button variant="ghost" size="icon" className="shrink-0" aria-label={t("Clear the filters")} title={t("Clear the filters")} onClick={() => setF({ ...f, q: "", group: ALL, method: ALL })}><X /></Button>}</span>
        </div>
        {(subs.length > 0 || !filtering) && <Section title={t("Subscriptions")} description={t("Tap one to see its payments and price over time, edit it, or mark it as cancelled.")}><div className="-mx-2 flex flex-col">{subs.map(row)}</div></Section>}
        {bills.length > 0 && <Section title={t("Fixed bills")}><div className="-mx-2 flex flex-col">{bills.map(row)}</div></Section>}
        {filtering && !shown.length && <p className="py-6 text-center text-sm text-muted-foreground">{t("Nothing found.")}</p>}
        {folded("Cancelled ({n})", cancelled)}{folded("Hidden ({n})", hidden)}
      </>}
    </div>
  </>;
}
