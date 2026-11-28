import type { SubscriptionItem } from "@finances/shared";
import { ArrowLeftRight, ChevronDown, Plus, TrendingUp } from "lucide-react";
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
import { api } from "@/lib/api";
import { useData } from "@/lib/data";
import { centsToInput, dateLabel, euroInput, money } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { cn } from "@/lib/utils";

const PERIOD_LABEL: Record<string, string> = { weekly: "week", monthly: "month", quarterly: "quarter", yearly: "year" };
interface Data { items: SubscriptionItem[]; household: string; year: number; years: number[]; totals: Record<string, any> }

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
      {i.shared && <Badge variant="secondary"><ArrowLeftRight />Shared{i.payerThisYear ? ` · ${i.payerThisYear} pays ${data.year}` : ""}</Badge>}
      {i.priceChangeCents > 0 && <Badge variant="outline" className="border-amber-500/40 text-amber-600 dark:text-amber-400"><TrendingUp />{money(i.priceChangeCents)}</Badge>}
      {!i.active && !i.ended && i.source === "bank" && <Badge variant="outline">stopped?</Badge>}{i.ended && <Badge variant="outline">ended</Badge>}</div>
      <div className="mt-0.5 truncate text-xs text-muted-foreground">{money(i.amountCents)} / {PERIOD_LABEL[i.period]}{i.nextDate ? ` · next ${dateLabel(i.nextDate)}` : i.payDay ? ` · ${i.payDay}` : ""}
        {i.source === "manual" ? " · added by you" : i.lastDate ? ` · last ${dateLabel(i.lastDate)}` : ""}{i.notes ? ` · ${i.notes}` : ""}</div></div>
    <div className="sub-amt privacy-sensitive text-right"><div className="text-sm font-medium tabular-nums">{money(i.monthlyCents)}</div><div className="text-xs text-muted-foreground">/month</div></div>
  </button>;
  return (
    <>
      <PageHeader title="Subscriptions" action={<Button onClick={() => setEdit({ period: "monthly", source: "manual" })}><Plus />Add</Button>}
        description="Found automatically from repeating payments in your bank data. Add the ones you pay elsewhere or share with others." />
      <div className="flex flex-col gap-4">
        {edit && <SubForm item={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
        <div className="stats grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Subscriptions / month" value={money(t.subscriptionsMonthlyCents)} hint={`${t.subscriptionsCount} active${t.sharedByOthers.length ? ` · ${t.sharedByOthers.length} paid by others in ${data.year}` : ""}`} />
          <Stat label="Subscriptions / year" value={money(t.subscriptionsYearlyCents, true)} hint="What you pay yourself" />
          <Stat label="Fixed bills / month" value={money(t.billsMonthlyCents, true)} hint={`${t.billsCount} recurring: mortgage, utilities, insurance…`} />
          <Stat label="Price increases" valueClass={t.priceIncreases.length ? "text-negative" : ""} value={t.priceIncreases.length} hint={t.priceIncreases.length ? t.priceIncreases.slice(0, 3).join(", ") : "None recently"} />
        </div>
        <Section title="Subscriptions" description="Tap one to edit, mark it as shared, or hide it if it isn't a subscription.">
          <div className="-mx-2 flex flex-col">{visible.filter((i) => i.section === "subscriptions").map(row)}</div></Section>
        {shared.length > 0 && <Section title="Who pays which year" description={<>For subscriptions you share. Type a name; “{data.household}” (or empty) means you pay. Change your name in Settings.</>}>
          <div className="overflow-x-auto rounded-lg border"><Table className="rotation">
            <TableHeader className="bg-container-inset"><TableRow><TableHead>Year</TableHead>{shared.map((i) => <TableHead key={i.id}>{i.name}</TableHead>)}</TableRow></TableHeader>
            <TableBody>{data.years.map((y) => <TableRow key={y} className={y === data.year ? "bg-muted/40" : ""}><TableCell className="font-medium">{y}</TableCell>
              {shared.map((i) => <TableCell key={i.id}><Input type="text" className="h-8 min-w-28" list="payers" defaultValue={i.payers[String(y)] || ""} placeholder="—"
                onBlur={async (e) => {
                  if (e.target.value === (i.payers[String(y)] || "")) return;
                  await api(`/subscriptions/${i.id}/payers`, { method: "PUT", json: { year: y, payer: e.target.value } });
                  toast("Saved");
                  if (y === data.year) load();
                }} /></TableCell>)}</TableRow>)}</TableBody>
          </Table></div>
          <datalist id="payers">{[...new Set([data.household, ...shared.flatMap((i) => Object.values(i.payers))])].map((n) => <option key={n} value={n} />)}</datalist>
        </Section>}
        <Section title="Fixed bills"><div className="-mx-2 flex flex-col">{visible.filter((i) => i.section === "bills").map(row)}</div></Section>
        {hidden.length > 0 && <Card className="py-4"><CardContent><Collapsible className="group/hid">
          <CollapsibleTrigger className="flex w-full items-center justify-between text-sm font-medium">Hidden ({hidden.length})<ChevronDown className="size-4 transition-transform group-data-[state=open]/hid:rotate-180" /></CollapsibleTrigger>
          <CollapsibleContent className="-mx-2 mt-2 flex flex-col">{hidden.map(row)}</CollapsibleContent></Collapsible></CardContent></Card>}
      </div>
    </>
  );
}

function SubForm({ item, onClose, onSaved }: { item: Partial<SubscriptionItem>; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ name: item.name || "", amount: centsToInput(item.amountCents), period: item.period || "monthly", payDay: item.payDay || "",
    notes: item.notes || "", shared: !!item.shared, ended: !!item.ended, hidden: !!item.hidden });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const check = (k: "shared" | "ended" | "hidden", label: string) => <label className="flex items-center gap-2 text-sm"><Checkbox checked={f[k]} onCheckedChange={(v) => setF({ ...f, [k]: v === true })} />{label}</label>;
  const save = async () => {
    const amountCents = euroInput(f.amount);
    if (!f.name.trim()) return toast("Give it a name", true);
    if (item.source === "manual" && amountCents === null) return toast("Fill in the price", true);
    try {
      await api("/subscriptions", { method: "PUT", json: { id: item.id || null, key: item.key || null, name: f.name, amountCents, period: f.period, payDay: f.payDay,
        notes: f.notes, shared: f.shared, ended: f.ended, hidden: item.source === "bank" ? f.hidden : false } });
      toast("Saved"); onSaved();
    } catch (e) { toast((e as Error).message, true); }
  };
  return <FormPanel title={item.id || item.key ? item.name : "Add a subscription"} onClose={onClose}
    description={item.source === "bank" ? `Found in your bank data: ${item.count} payments since ${dateLabel(item.firstDate)}, ${money(item.paidLast12mCents || 0)} in the last 12 months.` : undefined}
    footer={<>{item.id && item.source === "manual" && <Button variant="ghost" className="mr-auto text-destructive hover:text-destructive" onClick={async () => { await api(`/subscriptions/${item.id}`, { method: "DELETE" }); toast("Deleted"); onSaved(); }}>Delete</Button>}
      <Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save}>Save</Button></>}>
    <FormGrid>
      <Field label="Name"><Input type="text" value={f.name} onChange={set("name")} placeholder="e.g. Spotify" /></Field>
      <Field label="Price (€)"><Input type="text" inputMode="decimal" value={f.amount} onChange={set("amount")} placeholder="13,99" /></Field>
      <Field label="Every"><NativeSelect value={f.period} onChange={set("period")}>{Object.entries(PERIOD_LABEL).map(([k, v]) => <NativeSelectOption key={k} value={k}>{v}</NativeSelectOption>)}</NativeSelect></Field>
      <Field label="Payment day"><Input type="text" value={f.payDay} onChange={set("payDay")} placeholder="e.g. 6th of each month" /></Field>
      <Field label="Notes" className="sm:col-span-2"><Input type="text" value={f.notes} onChange={set("notes")} placeholder="e.g. paid yearly" /></Field>
    </FormGrid>
    <div className="flex flex-wrap gap-x-6 gap-y-3">
      {check("shared", "Shared, we take turns paying")}{check("ended", "Cancelled")}{item.source === "bank" && check("hidden", "Not a subscription (hide)")}
    </div>
  </FormPanel>;
}
