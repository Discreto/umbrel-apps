import type { Summary, TransactionView, TripTotal } from "@finances/shared";
import { ChevronDown, Loader2, Luggage, Plus, Undo2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Avatar, BarList, ConfirmButton, Field, Flag, FormGrid, FormPanel, Icon, PageHeader, Section, financeChartPalette } from "@/components/finance";
import { api } from "@/lib/api";
import { useData } from "@/lib/data";
import { dateLabel, money } from "@/lib/format";
import { useNav } from "@/lib/router";
import { useToast } from "@/lib/toast";

/** A holiday's payments: remove one that doesn't belong (a bill paid while away), or put a removed one back. */
function TripPayments({ trip, onChanged }: { trip: TripTotal; onChanged: () => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<{ counted: TransactionView[]; removed: TransactionView[] } | null>(null);
  const [busy, setBusy] = useState(0);
  const load = () => api<{ counted: TransactionView[]; removed: TransactionView[] }>(`/trips/${trip.id}/transactions`).then(setList, (e) => toast((e as Error).message, true));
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
    <Button size="sm" variant="ghost" className="-ml-2" aria-expanded={open} onClick={() => setOpen(!open)}>
      <ChevronDown className={`transition-transform ${open ? "rotate-180" : ""}`} />{trip.count} payment{trip.count === 1 ? "" : "s"}</Button>
    {open && (!list ? <div className="py-2 text-sm text-muted-foreground"><Loader2 className="inline size-4 animate-spin" /></div> : <>
      {list.counted.length ? <div className="flex max-h-80 flex-col divide-y overflow-auto">{list.counted.map((t) => row(t, "remove"))}</div>
        : <p className="py-2 text-sm text-muted-foreground">No payments count towards this holiday.</p>}
      {list.removed.length > 0 && <div className="mt-2 rounded-md bg-muted/40 px-3 py-1">
        <div className="pt-1 text-xs font-medium text-muted-foreground">Left out ({list.removed.length})</div>
        <div className="flex flex-col divide-y">{list.removed.map((t) => row(t, "restore"))}</div></div>}
    </>)}
  </div>;
}

interface Suggestion { name: string; country: string; startDate: string; endDate: string; count: number; spentCents: number; countries: { code: string; count: number }[] }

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
  const abroad = data.all.byCountry.filter((c) => c.code !== settings.home_country);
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
          <div className="flex flex-col divide-y">{data.sugg.map((s, i) => <div key={i} className="sugg flex items-center gap-4 py-3 first:pt-0 last:pb-0"><Flag code={s.country} size="big" />
            <div className="min-w-0 flex-1"><div className="font-medium">{s.name}</div><div className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">{dateLabel(s.startDate)} – {dateLabel(s.endDate)} · {s.count} payments · {money(s.spentCents)}
              {s.countries.length > 1 && <> · {s.countries.map((c) => <Flag key={c.code} code={c.code} size="small" />)}</>}</div></div>
            <Button size="sm" variant="outline" onClick={async () => { await api("/trips", { method: "POST", json: { name: s.name, country: s.country, startDate: s.startDate, endDate: s.endDate } }); toast("Holiday added"); await reload(); load(); }}><Plus />Add</Button></div>)}</div>
        </Section>}
        {data.trips.length ? <div className="grid gap-4 lg:grid-cols-2">{data.trips.map((t) => <Card key={t.id} className="trip gap-4"><CardContent className="flex flex-col gap-4">
          <div className="flex items-start gap-4">
            {t.country ? <Flag code={t.country} size="huge" /> : <span className="flex size-10 items-center justify-center rounded-md bg-muted"><Luggage className="size-5 text-muted-foreground" /></span>}
            <div className="min-w-0 flex-1"><div className="trip-title text-lg leading-tight font-medium">{t.name}</div>
              <div className="text-sm text-muted-foreground">{dateLabel(t.startDate)} – {dateLabel(t.endDate)} · {t.days} days{t.countryName ? ` · ${t.countryName}` : ""}</div></div>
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
          }))} /> : <p className="text-sm text-muted-foreground">Nothing abroad yet.</p>}
        </Section>
      </div>
    </>
  );
}
