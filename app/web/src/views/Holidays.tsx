import type { Summary, TransactionView, TripTotal } from "@finances/shared";
import { Banknote, ChevronDown, EyeOff, Loader2, Luggage, Plus, Search, Undo2, X } from "lucide-react";
import { FlagStack } from "@/components/kit/flag";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Avatar, BarList, ConfirmButton, Field, Flag, FormGrid, FormPanel, Icon, PageHeader, Section, financeChartPalette } from "@/components/finance";
import { api } from "@/lib/api";
import { useData } from "@/lib/data";
import { dateLabel, dateRange, euroInput, money } from "@/lib/format";
import { useNav } from "@/lib/router";
import { useToast } from "@/lib/toast";

/** A holiday's payments: remove one that doesn't belong (a bill paid while away), or put a removed one back. */
function TripPayments({ trip, onChanged }: { trip: TripTotal; onChanged: () => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  type Extra = { id: number; date: string; description: string; amountCents: number; categoryId: number | null };
  const [list, setList] = useState<{ counted: TransactionView[]; removed: TransactionView[]; extras: Extra[] } | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(0);
  const load = () => api<{ counted: TransactionView[]; removed: TransactionView[]; extras: Extra[] }>(`/trips/${trip.id}/transactions`).then(setList, (e) => toast((e as Error).message, true));
  const { catById } = useData();
  useEffect(() => { if (open) void load(); }, [open, trip.totalCents, trip.count]);
  const act = async (t: TransactionView, action: "remove" | "restore") => {
    setBusy(t.id);
    try { await api(`/trips/${trip.id}/transactions/${t.id}/${action}`, { method: "POST" }); toast(action === "remove" ? "Left out of this holiday" : "Back in this holiday"); onChanged(); }
    catch (e) { toast((e as Error).message, true); } finally { setBusy(0); }
  };
  const row = (t: TransactionView, action: "remove" | "restore") => <div key={t.id} className={`trip-tx flex items-center gap-3 py-2 ${action === "restore" ? "text-muted-foreground" : ""}`}>
    <Avatar name={t.counterparty || t.description} categoryId={t.categoryId} domain={t.logoDomain} />
    <div className="min-w-0 flex-1"><div className={`truncate text-sm font-medium ${action === "restore" ? "line-through" : ""}`}>{t.counterparty || t.description || "Payment"}</div>
      <div className="truncate text-xs text-muted-foreground">{dateLabel(t.date)}{t.category ? ` · ${t.category}` : ""}</div></div>
    <span className="privacy-sensitive text-sm tabular-nums">{money(-t.amountCents)}</span>
    {action === "remove"
      ? <Button size="icon" variant="ghost" className="size-7 text-muted-foreground hover:text-destructive" disabled={busy === t.id} title="Leave out of this holiday" aria-label={`Leave ${t.counterparty || "this payment"} out of this holiday`} onClick={() => act(t, "remove")}>{busy === t.id ? <Loader2 className="animate-spin" /> : <X />}</Button>
      : <Button size="sm" variant="ghost" className="h-7" disabled={busy === t.id} onClick={() => act(t, "restore")}><Undo2 />Put back</Button>}
  </div>;
  return <div className="trip-payments border-t pt-2">
    <div className="flex items-center justify-between gap-2">
      <Button size="sm" variant="ghost" className="-ml-2" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronDown className={`transition-transform ${open ? "rotate-180" : ""}`} />{trip.count === 1 ? "1 payment" : `${trip.count} payments`}</Button>
      <Button size="sm" variant="ghost" className="-mr-2" onClick={() => { setAdding(true); setOpen(true); }}><Plus />Add expense</Button>
    </div>
    {adding && <AddExpense trip={trip} onClose={() => setAdding(false)} onAdded={() => { onChanged(); void load(); }} />}
    {open && (!list ? <div className="py-2 text-sm text-muted-foreground"><Loader2 className="inline size-4 animate-spin" /></div> : <>
      {list.extras.length > 0 && <div className="flex flex-col divide-y">{list.extras.map((e) => <div key={`x${e.id}`} className="trip-extra flex items-center gap-3 py-2">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"><Banknote className="size-4" /></span>
        <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium" translate="no">{e.description}</div>
          <div className="truncate text-xs text-muted-foreground">{dateLabel(e.date)} · Added by hand{e.categoryId ? ` · ${catById(e.categoryId)?.name ?? ""}` : ""}</div></div>
        <span className="privacy-sensitive text-sm tabular-nums">{money(e.amountCents)}</span>
        <Button size="icon" variant="ghost" className="size-7 text-muted-foreground hover:text-destructive" title="Delete" aria-label="Delete" onClick={async () => {
          try { await api(`/trips/${trip.id}/extras/${e.id}`, { method: "DELETE" }); toast("Expense deleted"); onChanged(); void load(); } catch (err) { toast((err as Error).message, true); }
        }}><X /></Button></div>)}</div>}
      {list.counted.length ? <div className="flex max-h-80 flex-col divide-y overflow-auto">{list.counted.map((t) => row(t, "remove"))}</div>
        : <p className="py-2 text-sm text-muted-foreground">No payments count towards this holiday.</p>}
      {list.removed.length > 0 && <div className="mt-2 rounded-md bg-muted/40 px-3 py-1">
        <div className="pt-1 text-xs font-medium text-muted-foreground">Left out ({list.removed.length})</div>
        <div className="flex flex-col divide-y">{list.removed.map((t) => row(t, "restore"))}</div></div>}
    </>)}
  </div>;
}

/** Add to a holiday: a payment from the bank files outside its dates (e.g. the flights), or cash. */
function AddExpense({ trip, onClose, onAdded }: { trip: TripTotal; onClose: () => void; onAdded: () => void }) {
  const toast = useToast();
  const { categories } = useData();
  const [tab, setTab] = useState<"bank" | "cash">("bank");
  const [q, setQ] = useState("");
  const [found, setFound] = useState<TransactionView[] | null>(null);
  const [f, setF] = useState({ description: "", date: trip.startDate, amount: "", categoryId: "" });
  useEffect(() => {
    if (tab !== "bank") return;
    const id = setTimeout(() => {
      const p = new URLSearchParams({ direction: "out", limit: "40", ...(q.trim() ? { q: q.trim() } : { start: addDays(trip.startDate, -120), end: addDays(trip.endDate, 30) }) });
      api<{ items: TransactionView[] }>(`/transactions?${p}`).then((r) => setFound(r.items.filter((t) => t.effTripId !== trip.id)), () => setFound([]));
    }, 250);
    return () => clearTimeout(id);
  }, [q, tab]);
  const link = async (t: TransactionView) => {
    try { await api(`/transactions/${t.id}`, { method: "PATCH", json: { tripId: trip.id } }); toast("Added to the holiday"); setFound((l) => l?.filter((x) => x.id !== t.id) ?? null); onAdded(); }
    catch (e) { toast((e as Error).message, true); }
  };
  const saveCash = async () => {
    const cents = euroInput(f.amount);
    if (!f.description.trim() || !f.date || cents === null || cents <= 0) return toast("Fill in what it was, the date and the amount", true);
    try { await api(`/trips/${trip.id}/extras`, { method: "POST", json: { description: f.description, date: f.date, amountCents: cents, categoryId: f.categoryId ? Number(f.categoryId) : null } }); toast("Expense added"); onAdded(); onClose(); }
    catch (e) { toast((e as Error).message, true); }
  };
  return <Dialog open onOpenChange={(o) => !o && onClose()}>
    <DialogContent className="gap-4 sm:max-w-xl" onOpenAutoFocus={(e) => e.preventDefault()}>
      <DialogHeader><DialogTitle>Add an expense</DialogTitle>
        <DialogDescription>A payment from your bank files outside the holiday's dates (like the flights), or something paid in cash.</DialogDescription></DialogHeader>
      <div className="segmented" role="group" aria-label="Kind of expense">
        <button type="button" aria-pressed={tab === "bank"} onClick={() => setTab("bank")}>From your bank files</button>
        <button type="button" aria-pressed={tab === "cash"} onClick={() => setTab("cash")}>Cash or other</button>
      </div>
      {tab === "bank" ? <div className="flex flex-col gap-2">
        <div className="relative"><Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search, e.g. KLM or Booking" autoFocus /></div>
        {!q.trim() && <p className="text-xs text-muted-foreground">Payments from four months before to a month after the holiday. Search to find older ones.</p>}
        <div className="flex max-h-80 flex-col divide-y overflow-auto">
          {found === null ? <Loader2 className="mx-auto my-4 size-4 animate-spin text-muted-foreground" />
            : !found.length ? <p className="py-4 text-center text-sm text-muted-foreground">Nothing found.</p>
            : found.map((t) => <div key={t.id} className="flex items-center gap-3 py-2">
              <Avatar name={t.counterparty || t.description} categoryId={t.categoryId} domain={t.logoDomain} />
              <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium" translate="no">{t.counterparty || t.description || "Payment"}</div>
                <div className="truncate text-xs text-muted-foreground">{dateLabel(t.date)}{t.category ? ` · ${t.category}` : ""}</div></div>
              <span className="privacy-sensitive text-sm tabular-nums">{money(-t.amountCents)}</span>
              <Button size="sm" variant="outline" onClick={() => link(t)}><Plus />Add</Button></div>)}
        </div>
      </div> : <div className="flex flex-col gap-4">
        <FormGrid>
          <Field label="What was it?" className="sm:col-span-2"><Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="e.g. Dinner at the beach (cash)" maxLength={120} autoFocus /></Field>
          <Field label="Date"><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
          <Field label="Amount (€)"><Input type="text" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder="45,00" /></Field>
          <Field label="Category (optional)" className="sm:col-span-2"><NativeSelect value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>
            <NativeSelectOption value="">None</NativeSelectOption>{categories.filter((c) => c.kind === "expense").map((c) => <NativeSelectOption key={c.id} value={String(c.id)}>{c.name}</NativeSelectOption>)}</NativeSelect></Field>
        </FormGrid>
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={saveCash}>Add expense</Button></div>
      </div>}
    </DialogContent>
  </Dialog>;
}
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

interface Suggestion { key: string; name: string; country: string; startDate: string; endDate: string; count: number; spentCents: number; countries: { code: string; count: number }[] }

export default function Holidays() {
  const { catByName, countries, settings, reload } = useData();
  const { go } = useNav();
  const toast = useToast();
  const [data, setData] = useState<{ trips: TripTotal[]; sugg: Suggestion[]; all: Summary } | null>(null);
  const [form, setForm] = useState<Partial<TripTotal> | null>(null);
  const load = async () => {
    const [trips, sugg, all] = await Promise.all([api("/trips"), api("/trips/suggestions"), api("/summary?start=1900-01-01&end=2999-12-31")]);
    setData({ trips, sugg, all });
  };
  useEffect(() => { load(); }, []);
  if (!data) return null;
  const ignored = (() => { try { const v = JSON.parse(settings.ignored_countries || "[]"); return Array.isArray(v) ? (v as string[]) : []; } catch { return []; } })();
  const abroad = data.all.byCountry.filter((c) => c.code !== settings.home_country && !ignored.includes(c.code));
  const nameOf: Record<string, string> = Object.fromEntries(countries.map((c) => [c.code, c.name]));
  const setIgnored = async (code: string, on: boolean) => {
    try { await api("/countries/ignored", { method: "PUT", json: { code, ignored: on } }); toast(on ? "Country hidden from this list and from suggestions" : "Country shown again"); await reload(); load(); }
    catch (e) { toast((e as Error).message, true); }
  };
  const catColor = (n: string) => catByName(n)?.color || "#71717b";
  const save = async () => {
    const f = form!;
    if (!f.name || !f.startDate || !f.endDate) return toast("Name and dates are required", true);
    try {
      await api(f.id ? `/trips/${f.id}` : "/trips", { method: f.id ? "PUT" : "POST", json: { name: f.name, country: f.country || "", startDate: f.startDate, endDate: f.endDate } });
      toast("Holiday saved"); setForm(null); await reload(); load();
    } catch (e) { toast((e as Error).message, true); }
  };
  return (
    <>
      <PageHeader title="Holidays & countries" action={<Button onClick={() => setForm({ name: "", country: "", startDate: "", endDate: "" })}><Plus />Add holiday</Button>}
        description="A holiday is a date range. Spending in those dates counts towards it (fixed costs like your mortgage are left out). Flights or hotels booked earlier can be linked from the transaction." />
      <div className="flex flex-col gap-4">
        {form && <FormPanel title={form.id ? "Edit holiday" : "New holiday"} onClose={() => setForm(null)}
          footer={<><Button variant="ghost" onClick={() => setForm(null)}>Cancel</Button><Button onClick={save}>Save</Button></>}>
          <FormGrid>
            <Field label="Name" className="sm:col-span-2"><Input type="text" value={form.name || ""} placeholder="e.g. Lisbon summer" onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="From"><Input type="date" value={form.startDate || ""} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></Field>
            <Field label="To"><Input type="date" value={form.endDate || ""} onChange={(e) => setForm({ ...form, endDate: e.target.value })} /></Field>
            <Field label="Country" className="sm:col-span-2"><NativeSelect value={form.country || ""} onChange={(e) => setForm({ ...form, country: e.target.value })}>
              <NativeSelectOption value="">Several / not set</NativeSelectOption>{countries.map((c) => <NativeSelectOption key={c.code} value={c.code}>{c.name}</NativeSelectOption>)}</NativeSelect></Field>
          </FormGrid>
        </FormPanel>}
        {data.sugg.length > 0 && <Section title="Found in your bank data" description="Card payments abroad close together. Add them as holidays with one tap.">
          <div className="flex flex-col divide-y">{data.sugg.map((s, i) => <div key={i} className="sugg flex items-center gap-3 py-3 first:pt-0 last:pb-0"><span className="flex w-11 shrink-0 justify-center"><FlagStack codes={s.countries.map((c) => c.code)} names={nameOf} /></span>
            <div className="min-w-0 flex-1"><div className="font-medium">{s.name}</div><div className="flex flex-wrap items-center gap-x-1 text-sm text-muted-foreground"><span className="whitespace-nowrap">{dateRange(s.startDate, s.endDate)}</span> · <span className="whitespace-nowrap">{s.count} payments</span> · <span className="privacy-sensitive whitespace-nowrap">{money(s.spentCents)}</span>
              {s.countries.length > 1 && <span> · {s.countries.map((c) => nameOf[c.code] ?? c.code).join(", ")}</span>}</div></div>
            <Button size="sm" variant="outline" onClick={async () => { await api("/trips", { method: "POST", json: { name: s.name, country: s.country, startDate: s.startDate, endDate: s.endDate } }); toast("Holiday added"); await reload(); load(); }}><Plus />Add</Button>
            <Button size="icon" variant="ghost" className="size-8 text-muted-foreground" title="Not a holiday" aria-label="Not a holiday" onClick={async () => {
              try { await api("/trips/suggestions/dismiss", { method: "POST", json: { key: s.key } }); toast("Suggestion removed"); load(); } catch (e) { toast((e as Error).message, true); }
            }}><X /></Button></div>)}</div>
        </Section>}
        {data.trips.length ? <div className="grid gap-4 lg:grid-cols-2">{data.trips.map((t) => <Card key={t.id} className="trip gap-4"><CardContent className="flex flex-col gap-4">
          <div className="flex items-start gap-4">
            {t.countries.length ? <span className="flex w-16 shrink-0 justify-center"><FlagStack codes={t.countries} names={nameOf} size="xl" /></span> : <span className="flex size-10 items-center justify-center rounded-md bg-muted"><Luggage className="size-5 text-muted-foreground" /></span>}
            <div className="min-w-0 flex-1"><div className="trip-title text-lg leading-tight font-medium">{t.name}</div>
              <div className="text-sm text-muted-foreground"><span className="whitespace-nowrap">{dateRange(t.startDate, t.endDate)}</span> · <span className="whitespace-nowrap">{t.days} days</span>
                {t.countries.length ? <> · <span>{t.countries.map((c) => nameOf[c] ?? c).join(", ")}</span></> : null}</div></div>
            <div className="trip-total privacy-sensitive text-right"><div className="text-lg font-medium tabular-nums">{money(t.totalCents, true)}</div><div className="text-xs text-muted-foreground tabular-nums">{money(t.perDayCents, true)}/day</div></div>
          </div>
          {t.totalCents > 0 && <div className="space-y-2">
            <div className="trip-cats flex h-2 gap-0.5 overflow-hidden rounded-full">{t.byCategory.map((c) => <div key={c.name} title={c.name} className="h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${(c.amountCents / t.totalCents) * 100}%`, background: catColor(c.name) }} />)}</div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">{t.byCategory.slice(0, 5).map((c) => <span key={c.name} className="inline-flex items-center gap-1.5">
              <span style={{ color: catColor(c.name) }} className="inline-flex"><Icon name={catByName(c.name)?.icon || "circle-help"} size={13} /></span>{c.name} <span className="privacy-sensitive tabular-nums text-foreground">{money(c.amountCents, true)}</span></span>)}</div>
          </div>}
          <TripPayments trip={t} onChanged={load} />
          <div className="flex flex-wrap gap-1 border-t pt-3">
            <Button size="sm" variant="outline" onClick={() => go("transactions", { trip: String(t.id) })}>Transactions</Button>
            <Button size="sm" variant="ghost" onClick={() => setForm(t)}>Edit</Button>
            <ConfirmButton confirmText="Sure?" onConfirm={async () => { await api(`/trips/${t.id}`, { method: "DELETE" }); toast("Holiday deleted"); await reload(); load(); }}>Delete</ConfirmButton>
          </div>
        </CardContent></Card>)}</div>
          : <Card><Empty><EmptyHeader><EmptyMedia variant="icon"><Luggage /></EmptyMedia><EmptyTitle>No holidays yet</EmptyTitle>
            <EmptyDescription>Add one, or upload bank files with card payments abroad and I'll suggest them.</EmptyDescription></EmptyHeader></Empty></Card>}
        <Section title="All-time spending abroad">
          {abroad.length ? <BarList totalCents={abroad.reduce((a, c) => a + c.amountCents, 0)} items={abroad.map((c) => ({
            key: c.code, amountCents: c.amountCents, color: financeChartPalette[0], label: <><Flag code={c.code} /><span>{c.name}</span></>, onClick: () => go("transactions", { country: c.code }),
            action: <Button size="icon" variant="ghost" className="size-8 text-muted-foreground" title={`Ignore ${c.name}`} aria-label={`Ignore ${c.name}`} onClick={() => setIgnored(c.code, true)}><EyeOff /></Button>,
          }))} /> : <p className="text-sm text-muted-foreground">Nothing abroad yet.</p>}
          {ignored.length > 0 && <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3 text-sm text-muted-foreground"><span>Ignored:</span>
            {ignored.map((code) => <Button key={code} size="sm" variant="outline" className="h-7" title="Show again" onClick={() => setIgnored(code, false)}><Flag code={code} />{nameOf[code] ?? code}<Undo2 /></Button>)}</div>}
        </Section>
      </div>
    </>
  );
}
