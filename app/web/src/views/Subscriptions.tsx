import { SUBSCRIPTION_CATALOG, linkScore, type LinkSuggestion, type SubscriptionItem } from "@finances/shared";
import { ArrowLeftRight, BellRing, CalendarClock, ChevronDown, Link2, Plus, TrendingUp } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Avatar, Field, FormGrid, FormPanel, PageHeader, Section, Stat } from "@/components/finance";
import { SearchSelect, type Option } from "@/components/kit/multi-select";
import { api } from "@/lib/api";
import { useData } from "@/lib/data";
import { centsToInput, dateLabel, euroInput, money } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { cn } from "@/lib/utils";

const PERIOD_LABEL: Record<string, string> = { weekly: "week", monthly: "month", quarterly: "quarter", yearly: "year" };
const PERIOD_PLURAL: Record<string, string> = { weekly: "weeks", monthly: "months", quarterly: "quarters", yearly: "years" };
/** "month", "2 months", "quarter"… */
export const cycleLabel = (period: string, n = 1) => (n > 1 ? `${n} ${PERIOD_PLURAL[period]}` : PERIOD_LABEL[period]);
const REMIND: [string, string][] = [["", "No reminder"], ["0", "On the day"], ["1", "1 day before"], ["2", "2 days before"], ["3", "3 days before"], ["7", "A week before"], ["14", "2 weeks before"]];
export const whenLabel = (days: number) => (days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`);
interface Data { items: SubscriptionItem[]; household: string; year: number; years: number[]; totals: Record<string, any>; linkSuggestions: LinkSuggestion[] }

export default function Subscriptions() {
  const { catByName } = useData();
  const toast = useToast();
  const [data, setData] = useState<Data | null>(null);
  const [edit, setEdit] = useState<Partial<SubscriptionItem> | null>(null);
  const load = () => api<Data>("/subscriptions").then(setData);
  useEffect(() => { load(); }, []);
  if (!data) return null;
  const t = data.totals;
  const visible = data.items.filter((i) => !i.hidden);
  const shared = data.items.filter((i) => i.shared && !i.hidden && i.id);
  const hidden = data.items.filter((i) => i.hidden);
  const subCat = catByName("Subscriptions");
  const row = (i: SubscriptionItem) => <button key={`${i.id}-${i.key}`} onClick={() => setEdit(i)}
    className={cn("sub-row flex w-full items-center gap-3 rounded-md px-2 py-2.5 text-left hover:bg-accent/50", !i.counts && "opacity-55")}>
    <Avatar name={i.name} categoryId={i.categoryId ?? subCat?.id ?? null} domain={i.logoDomain} />
    <div className="min-w-0 flex-1"><div className="sub-name flex flex-wrap items-center gap-1.5 text-sm font-medium">{i.name}
      {i.origin === "manual" && i.source === "bank" && <Badge variant="outline" title="Your subscription, linked to its payments in your bank data"><Link2 />linked</Badge>}
      {i.shared && <Badge variant="secondary"><ArrowLeftRight />Shared{i.payerThisYear ? ` · ${i.payerThisYear} pays ${data.year}` : ""}</Badge>}
      {i.priceChangeCents > 0 && <Badge variant="outline" className="border-amber-500/40 text-amber-600 dark:text-amber-400"><TrendingUp />{money(i.priceChangeCents)}</Badge>}
      {!i.active && !i.ended && i.source === "bank" && <Badge variant="outline">stopped?</Badge>}{i.ended && <Badge variant="outline">ended</Badge>}
      {i.remindNow && <Badge variant="outline" className="border-amber-500/40 text-amber-600 dark:text-amber-400"><BellRing />{whenLabel(i.daysUntil ?? 0)}</Badge>}</div>
      <div className="mt-0.5 truncate text-xs text-muted-foreground">{money(i.amountCents)} / {cycleLabel(i.period, i.intervalCount)}{i.nextDate ? ` · next ${dateLabel(i.nextDate)}` : i.payDay ? ` · ${i.payDay}` : ""}
        {i.source === "manual" ? " · added by you" : i.lastDate ? ` · last ${dateLabel(i.lastDate)}` : ""}{i.notes ? ` · ${i.notes}` : ""}</div></div>
    <div className="sub-amt privacy-sensitive text-right"><div className="text-sm font-medium tabular-nums">{money(i.monthlyCents)}</div><div className="text-xs text-muted-foreground">/month</div></div>
  </button>;
  return (
    <>
      <PageHeader title="Subscriptions" action={<Button onClick={() => setEdit({ period: "monthly", source: "manual" })}><Plus />Add</Button>}
        description="Found automatically from repeating payments in your bank data. Add the ones you pay elsewhere or share with others." />
      <div className="flex flex-col gap-4">
        {data.linkSuggestions.map((l) => <div key={`${l.subscriptionId}-${l.bankKey}`} className="flex flex-wrap items-center gap-3 rounded-xl border border-primary/30 bg-primary/[0.04] px-4 py-3 text-sm">
          <Link2 className="size-4 shrink-0 text-primary" />
          <div className="min-w-0 flex-1"><div className="font-medium">Are these payments your {l.name} subscription?</div>
            <div className="privacy-sensitive text-muted-foreground">“{l.bankName}” in your bank data: {money(l.bankAmountCents)} / {cycleLabel(l.period)} · {l.count} payment{l.count === 1 ? "" : "s"}{l.lastDate ? `, last ${dateLabel(l.lastDate)}` : ""}{l.amountClose ? "" : " · a different amount than you entered"}</div></div>
          <Button size="sm" onClick={async () => {
            try { await api(`/subscriptions/${l.subscriptionId}/link`, { method: "POST", json: { key: l.bankKey } }); toast(`Linked: ${l.name} now follows its bank payments`); load(); } catch (e) { toast((e as Error).message, true); }
          }}>Yes, the same</Button>
          <Button size="sm" variant="ghost" onClick={async () => {
            try { await api(`/subscriptions/${l.subscriptionId}/dismiss-link`, { method: "POST", json: { key: l.bankKey } }); load(); } catch (e) { toast((e as Error).message, true); }
          }}>No</Button>
        </div>)}
        {edit && <SubForm item={edit} household={data.household} years={data.years} thisYear={data.year}
          bankItems={data.items.filter((i) => i.source === "bank" && i.origin === "bank" && !!i.key)}
          names={[...new Set([data.household, ...shared.flatMap((i) => Object.values(i.payers))])]}
          onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
        <div className="stats grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Subscriptions / month" value={money(t.subscriptionsMonthlyCents)} hint={`${t.subscriptionsCount} active${t.sharedByOthers.length ? ` · ${t.sharedByOthers.length} paid by others in ${data.year}` : ""}`} />
          <Stat label="Subscriptions / year" value={money(t.subscriptionsYearlyCents, true)} hint="What you pay yourself" />
          <Stat label="Fixed bills / month" value={money(t.billsMonthlyCents, true)} hint={`${t.billsCount} recurring: mortgage, utilities, insurance…`} />
          <Stat label="Price increases" valueClass={t.priceIncreases.length ? "text-negative" : ""} value={t.priceIncreases.length} hint={t.priceIncreases.length ? t.priceIncreases.slice(0, 3).join(", ") : "None recently"} />
        </div>
        {t.upcoming.length > 0 && <Section title={<><CalendarClock className="size-4" />Coming up</>} description="Payments in the next 31 days. Set a reminder on a subscription to see it on every screen when it's due.">
          <div className="-mx-2 flex flex-col">{t.upcoming.map((u: { id: number | null; key: string; name: string; nextDate: string; daysUntil: number; amountCents: number; logoDomain: string | null; categoryId: number | null }) =>
            <button key={`${u.id}-${u.key}-${u.name}`} onClick={() => setEdit(data.items.find((i) => i.id === u.id && i.key === u.key && i.name === u.name) || null)}
              className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-accent/50">
              <Avatar name={u.name} categoryId={u.categoryId ?? subCat?.id ?? null} domain={u.logoDomain} />
              <div className="min-w-0 flex-1"><div className="text-sm font-medium">{u.name}</div><div className="text-xs text-muted-foreground">{dateLabel(u.nextDate)} · {whenLabel(u.daysUntil)}</div></div>
              <div className="privacy-sensitive text-sm font-medium tabular-nums">{money(u.amountCents)}</div>
            </button>)}</div>
        </Section>}
        <Section title="Subscriptions" description="Tap one to edit its schedule and reminder, mark it as shared and set who pays each year, or hide it if it isn't a subscription.">
          <div className="-mx-2 flex flex-col">{visible.filter((i) => i.section === "subscriptions").map(row)}</div></Section>
        <Section title="Fixed bills"><div className="-mx-2 flex flex-col">{visible.filter((i) => i.section === "bills").map(row)}</div></Section>
        {hidden.length > 0 && <Card className="py-4"><CardContent><Collapsible className="group/hid">
          <CollapsibleTrigger className="flex w-full items-center justify-between text-sm font-medium">Hidden ({hidden.length})<ChevronDown className="size-4 transition-transform group-data-[state=open]/hid:rotate-180" /></CollapsibleTrigger>
          <CollapsibleContent className="-mx-2 mt-2 flex flex-col">{hidden.map(row)}</CollapsibleContent></Collapsible></CardContent></Card>}
      </div>
    </>
  );
}

const CATALOG_OPTIONS: Option[] = [{ value: "", label: "Custom (type a name)", hint: "" },
  ...SUBSCRIPTION_CATALOG.map((e) => ({ value: e.id, label: e.name, hint: e.category }))];

function SubForm({ item, household, years, thisYear, names, bankItems, onClose, onSaved }: {
  item: Partial<SubscriptionItem>; household: string; years: number[]; thisYear: number; names: string[]; bankItems: SubscriptionItem[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const before = item.payers || {};
  const [payers, setPayers] = useState<Record<string, string>>({ ...before });
  const [f, setF] = useState({ name: item.name || "", amount: centsToInput(item.amountCents), period: item.period || "monthly", payDay: item.payDay || "",
    notes: item.notes || "", shared: !!item.shared, ended: !!item.ended, hidden: !!item.hidden, catalogId: item.catalogId || "",
    interval: String(item.intervalCount || 1), startDate: item.startDate || "", remind: item.remindDays === null || item.remindDays === undefined ? "" : String(item.remindDays) });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const check = (k: "shared" | "ended" | "hidden", label: string) => <label className="flex items-center gap-2 text-sm"><Checkbox checked={f[k]} onCheckedChange={(v) => setF({ ...f, [k]: v === true })} />{label}</label>;
  const save = async () => {
    const amountCents = euroInput(f.amount);
    if (!f.name.trim()) return toast("Give it a name", true);
    if (item.source === "manual" && amountCents === null) return toast("Fill in the price", true);
    try {
      const { id } = await api<{ id: number }>("/subscriptions", { method: "PUT", json: { id: item.id || null, key: item.key || null, name: f.name, amountCents, period: f.period, payDay: f.payDay,
        notes: f.notes, shared: f.shared, ended: f.ended, hidden: item.source === "bank" ? f.hidden : false,
        catalogId: f.catalogId, intervalCount: Number(f.interval) || 1, startDate: f.startDate, remindDays: f.remind === "" ? null : Number(f.remind) } });
      // who pays which year belongs to this subscription only: saved with it, only the years that changed
      if (f.shared) for (const y of years) {
        const v = (payers[String(y)] || "").trim();
        if (v !== (before[String(y)] || "")) await api(`/subscriptions/${id}/payers`, { method: "PUT", json: { year: y, payer: v } });
      }
      toast("Saved"); onSaved();
    } catch (e) { toast((e as Error).message, true); }
  };
  return <FormPanel title={item.id || item.key ? item.name : "Add a subscription"} onClose={onClose}
    description={item.source === "bank" ? `Found in your bank data: ${item.count} payments since ${dateLabel(item.firstDate)}, ${money(item.paidLast12mCents || 0)} in the last 12 months.` : undefined}
    footer={<>{item.id && item.origin === "manual" && <Button variant="ghost" className="mr-auto text-destructive hover:text-destructive" onClick={async () => { await api(`/subscriptions/${item.id}`, { method: "DELETE" }); toast("Deleted"); onSaved(); }}>Delete</Button>}
      <Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save}>Save</Button></>}>
    <FormGrid>
      <Field label="Service" className="sm:col-span-2"><SearchSelect options={CATALOG_OPTIONS} value={[f.catalogId]} searchPlaceholder="Find a service…"
        onChange={([id = ""]) => { const e = SUBSCRIPTION_CATALOG.find((x) => x.id === id); setF({ ...f, catalogId: id, name: e ? e.name : f.name }); }} /></Field>
      <Field label="Name"><Input type="text" value={f.name} onChange={set("name")} placeholder="e.g. Spotify" /></Field>
      <Field label="Price (€)"><Input type="text" inputMode="decimal" value={f.amount} onChange={set("amount")} placeholder="13,99" /></Field>
      <Field label="Billing cycle"><div className="flex gap-2">
        <Input type="number" min={1} max={36} value={f.interval} onChange={set("interval")} className="w-20" aria-label="Every how many" />
        <NativeSelect value={f.period} onChange={set("period")} aria-label="Period">{Object.keys(PERIOD_LABEL).map((k) => <NativeSelectOption key={k} value={k}>{Number(f.interval) > 1 ? PERIOD_PLURAL[k] : PERIOD_LABEL[k]}</NativeSelectOption>)}</NativeSelect>
      </div></Field>
      <Field label="First payment" hint="The next payments are counted from this date."><Input type="date" value={f.startDate} onChange={set("startDate")} /></Field>
      <Field label="Remind me"><NativeSelect value={f.remind} onChange={set("remind")}>{REMIND.map(([v, l]) => <NativeSelectOption key={v} value={v}>{l}</NativeSelectOption>)}</NativeSelect></Field>
      <Field label="Notes"><Input type="text" value={f.notes} onChange={set("notes")} placeholder="e.g. family plan" /></Field>
    </FormGrid>
    <div className="flex flex-wrap gap-x-6 gap-y-3">
      {check("shared", "Shared, we take turns paying")}{check("ended", "Cancelled")}{item.source === "bank" && check("hidden", "Not a subscription (hide)")}
    </div>
    {f.shared && <div className="flex flex-col gap-2">
      <div><div className="text-sm font-medium">Who pays which year</div>
        <p className="text-xs text-muted-foreground">Type a name; “{household}” (or empty) means you pay. Change your name in Settings.</p></div>
      <div className="overflow-hidden rounded-lg border"><Table>
        <TableHeader className="bg-container-inset"><TableRow><TableHead className="w-24">Year</TableHead><TableHead>Pays</TableHead></TableRow></TableHeader>
        <TableBody>{years.map((y) => <TableRow key={y} className={y === thisYear ? "bg-muted/40" : ""}><TableCell className="font-medium">{y}</TableCell>
          <TableCell><Input type="text" className="h-8" list="payers" maxLength={60} value={payers[String(y)] || ""} placeholder={household}
            onChange={(e) => setPayers({ ...payers, [String(y)]: e.target.value })} aria-label={`Who pays in ${y}`} /></TableCell></TableRow>)}</TableBody>
      </Table></div>
      <datalist id="payers">{names.map((n) => <option key={n} value={n} />)}</datalist>
    </div>}
    {item.id && item.origin === "manual" && <LinkPayments item={item as SubscriptionItem} bankItems={bankItems} onChanged={onSaved} />}
  </FormPanel>;
}

/** Your own subscription and its payments in the bank data: link them by hand, or unlink. */
function LinkPayments({ item, bankItems, onChanged }: { item: SubscriptionItem; bankItems: SubscriptionItem[]; onChanged: () => void }) {
  const toast = useToast();
  const ranked = [...bankItems].sort((a, b) => linkScore(item, b) - linkScore(item, a) || a.name.localeCompare(b.name));
  const [key, setKey] = useState(ranked[0] && linkScore(item, ranked[0]) > 0 ? ranked[0].key : "");
  const call = async (path: string, json: object, msg: string) => {
    try { await api(`/subscriptions/${item.id}/${path}`, { method: "POST", json }); toast(msg); onChanged(); } catch (e) { toast((e as Error).message, true); }
  };
  return <div className="flex flex-col gap-2 rounded-lg border p-3">
    <div className="flex items-center gap-2 text-sm font-medium"><Link2 className="size-4" />Payments in your bank data</div>
    {item.source === "bank"
      ? <div className="flex flex-wrap items-center gap-2 text-sm"><span className="min-w-0 flex-1 text-muted-foreground">Linked: amounts and dates come from {item.count} payment{item.count === 1 ? "" : "s"}{item.lastDate ? `, last on ${dateLabel(item.lastDate)}` : ""}. Your name, sharing and reminder stay.</span>
        <Button size="sm" variant="outline" onClick={() => void call("unlink", {}, "Unlinked")}>Unlink</Button></div>
      : ranked.length === 0 ? <p className="text-sm text-muted-foreground">No repeating payments found in your bank data yet. When one looks like this subscription, you'll be asked whether it's the same.</p>
      : <div className="flex flex-wrap items-center gap-2">
        <NativeSelect value={key} onChange={(e) => setKey(e.target.value)} className="min-w-64 flex-1" aria-label="Bank payments">
          <NativeSelectOption value="">Choose the payments…</NativeSelectOption>
          {ranked.map((b) => <NativeSelectOption key={b.key} value={b.key}>{b.name} · {money(b.amountCents)} / {cycleLabel(b.period, b.intervalCount)} · {b.count}×{linkScore(item, b) > 0 ? " · looks alike" : ""}</NativeSelectOption>)}
        </NativeSelect>
        <Button size="sm" variant="outline" disabled={!key} onClick={() => void call("link", { key }, "Linked to the bank payments")}>Link</Button></div>}
  </div>;
}
