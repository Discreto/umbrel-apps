/** Expenses: the list with its totals (on a trip, a flight and a booking) and the form to add or edit one. */
import { Check, Loader2, Mail, Plus, Receipt, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { EmailSource } from "@/components/email-source";
import { ConfirmButton, ErrorText, Field, FormGrid, FormPanel, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { api, errorText } from "@/lib/api";
import { amountText, CATEGORIES, CATEGORY, categoryOf, currencies, itemExpenses, money, parseAmount, totals, type Category, type Expense, type On } from "@/lib/expenses";
import { flightsChanged } from "@/lib/flights";
import { dateText, t } from "@/lib/i18n";
import { notify } from "@/lib/toast";
import { getTrip, type Kind, type TripItem } from "@/lib/trips";

const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };

function ExpenseForm({ expense: e, on: on0, tripId, kind, currency, onClose, onSaved }:
  { expense?: Expense; on: On; tripId: string; kind?: Kind | "flight"; currency: string; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState(() => ({
    amount: e ? amountText(e) : "", currency: e?.currency ?? currency, category: e?.category ?? (kind ? categoryOf(kind) : "food") as Category,
    description: e?.description ?? "", date: e?.date ?? today(), note: e?.note ?? "",
  }));
  const [on, setOn] = useState<On>(e ? (e.flightId ? { type: "flight", id: e.flightId } : e.bookingId ? { type: "booking", id: e.bookingId } : { type: "trip", id: e.tripId }) : on0);
  const [items, setItems] = useState<TripItem[]>([]);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [source, setSource] = useState(false);
  useEffect(() => { getTrip(tripId).then((r) => setItems(r.items), () => setItems([])); }, [tripId]);
  const set = (k: keyof typeof f) => (ev: { target: { value: string } }) => setF({ ...f, [k]: ev.target.value });

  const save = async () => {
    const amount = parseAmount(f.amount, f.currency);
    if (amount === null) { setError(t("Enter an amount like 42.50.")); return; }
    setBusy(true); setError("");
    const body = { on, amount, currency: f.currency, category: f.category, description: f.description.trim(), date: f.date, note: f.note.trim() };
    try {
      await (e ? api("PUT", `/api/expenses/${encodeURIComponent(e.id)}`, body) : api("POST", "/api/expenses", body));
      notify(e ? t("Saved") : t("Expense added")); flightsChanged(); onSaved();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };
  const remove = async () => {
    try { await api("DELETE", `/api/expenses/${encodeURIComponent(e!.id)}`); notify(t("Expense deleted")); flightsChanged(); onSaved(); } catch (err) { setError(errorText(err)); }
  };
  const forItems = items.map((i) => (i.type === "flight"
    ? { value: `flight:${i.flight.id}`, label: `${i.flight.number} ${i.flight.dep.iata || "?"} → ${i.flight.arr.iata || "?"}` }
    : { value: `booking:${i.booking.id}`, label: i.booking.title }));

  return <><FormPanel title={<><Receipt className="size-4" />{e ? t("Edit expense") : t("Add an expense")}</>} onClose={onClose}
    footer={<>
      {e && <ConfirmButton size="default" className="mr-auto" confirmText={t("Delete this expense?")} onConfirm={() => void remove()}><Trash2 />{t("Delete")}</ConfirmButton>}
      <Button disabled={busy || !f.amount.trim() || !f.date} onClick={() => void save()}>{busy && <Loader2 className="animate-spin" />}{e ? t("Save") : t("Add")}</Button>
      <Button variant="ghost" onClick={onClose}>{t("Cancel")}</Button>
    </>}>
    <FormGrid>
      <Field label={t("Amount")}><Input inputMode="decimal" value={f.amount} onChange={set("amount")} maxLength={16} autoFocus className="tabular-nums" /></Field>
      <Field label={t("Currency")}><NativeSelect value={f.currency} onChange={set("currency")} translate="no">
        {[...new Set([f.currency, ...currencies()])].map((c) => <option key={c} value={c}>{c}</option>)}</NativeSelect></Field>
      <Field label={t("Category")}><NativeSelect value={f.category} onChange={set("category")}>
        {CATEGORIES.map((c) => <option key={c} value={c}>{t(CATEGORY[c].label)}</option>)}</NativeSelect></Field>
      <Field label={t("Paid on")}><Input type="date" value={f.date} onChange={set("date")} /></Field>
      <Field label={t("Description")}><Input value={f.description} onChange={set("description")} maxLength={120} /></Field>
      <Field label={t("For")}><NativeSelect value={on.type === "trip" ? "trip" : `${on.type}:${on.id}`} onChange={(ev) => { const [type, id] = ev.target.value.split(":"); setOn(id ? { type: type as On["type"], id } : { type: "trip", id: tripId }); }}>
        <option value="trip">{t("The whole trip")}</option>
        {forItems.map((o) => <option key={o.value} value={o.value} translate="no">{o.label}</option>)}</NativeSelect></Field>
      <Field label={t("Notes")} className="sm:col-span-2"><Textarea rows={2} value={f.note} onChange={set("note")} maxLength={1000} /></Field>
    </FormGrid>
    {e?.sourceEmail && <div><Button variant="outline" size="sm" onClick={() => setSource(true)}><Mail />{t("Source e-mail")}</Button></div>}
    <ErrorText msg={error} />
  </FormPanel>
  {source && e?.sourceEmail && <EmailSource id={e.sourceEmail} onClose={() => setSource(false)} />}</>;
}

/** The expenses in a card: one row each, with the total per currency next to Add. */
export function Expenses({ list, on, tripId, kind, currency, onChanged }:
  { list: Expense[]; on: On; tripId: string; kind?: Kind | "flight"; currency: string; onChanged: () => void }) {
  const [open, setOpen] = useState<Expense | "new" | null>(null);
  const sum = totals(list);
  const confirm = async (e: Expense) => {
    try { await api("PATCH", `/api/expenses/${encodeURIComponent(e.id)}`, { confirmed: true }); notify(t("Saved")); flightsChanged(); onChanged(); } catch (err) { notify(errorText(err), true); }
  };
  return <Section title={<><Receipt className="size-4" />{t("Expenses")}</>} contentClassName="flex flex-col gap-1"
    action={<Button size="sm" variant="outline" onClick={() => setOpen("new")}><Plus />{t("Add expense")}</Button>}>
    {!list.length && <p className="text-sm text-muted-foreground">{on.type === "trip" ? t("Nothing yet. Add what you spend, or forward a booking e-mail: its total is added for you.") : t("Nothing yet. Add what this cost.")}</p>}
    {list.map((e) => {
      const c = CATEGORY[e.category], I = c.icon;
      return <div key={e.id} className="-mx-2 flex flex-wrap items-center justify-end gap-x-2 rounded-lg hover:bg-accent">
        <button type="button" onClick={() => setOpen(e)} className="flex min-w-0 flex-1 basis-60 items-center gap-3 px-2 py-2 text-left">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"><I className="size-4" /></span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium" translate={e.description ? "no" : undefined}>{e.description || t(c.label)}</span>
            <span className="flex items-center gap-1.5 text-sm text-muted-foreground"><span className="truncate">{dateText(e.date)}{e.description ? ` · ${t(c.label)}` : ""}</span>
              {e.source === "email" && <Mail className="size-3.5 shrink-0" aria-label={t("From an e-mail")} />}</span>
          </span>
          <span className="privacy-sensitive shrink-0 font-medium tabular-nums" translate="no">{money(e)}</span>
        </button>
        {e.needsConfirm && <Button size="sm" variant="outline" className="mr-2 mb-2 border-amber-500/40 text-amber-700 sm:mb-0 dark:text-amber-400" onClick={() => void confirm(e)}><Check />{t("Amount is right")}</Button>}
      </div>;
    })}
    {sum.length > 0 && <div className="mt-2 flex items-start justify-between gap-3 border-t pt-3 font-medium">
      <span>{t("Total")}</span>
      <span className="privacy-sensitive flex flex-col items-end tabular-nums" translate="no">{sum.map((m) => <span key={m.currency}>{money(m)}</span>)}</span>
    </div>}
    {open && <ExpenseForm expense={open === "new" ? undefined : open} on={on} tripId={tripId} kind={kind} currency={currency} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); onChanged(); }} />}
  </Section>;
}

/** A flight's or booking's own expenses, and the one read from its e-mail (for the whole reservation). */
export function ItemExpenses({ type, id, tripId, kind }: { type: "flights" | "bookings"; id: string; tripId: string; kind: Kind | "flight" }) {
  const [d, setD] = useState<{ expenses: Expense[]; currency: string } | null>(null);
  const load = () => itemExpenses(type, id).then(setD, (e) => notify(errorText(e), true));
  useEffect(() => { void load(); }, [type, id, tripId]); // eslint-disable-line react-hooks/exhaustive-deps
  return d && <Expenses list={d.expenses} on={{ type: type === "flights" ? "flight" : "booking", id }} tripId={tripId} kind={kind} currency={d.currency} onChanged={() => void load()} />;
}
