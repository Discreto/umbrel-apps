/** Add or edit a subscription. */
import { SUBSCRIPTION_CATALOG, linkScore, type Period, type SubscriptionItem } from "@finances/shared";
import { Link2 } from "lucide-react";
import { useState } from "react";
import { Field, FormGrid, FormPanel } from "@/components/finance";
import { SearchSelect, type Option } from "@/components/kit/multi-select";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { centsToInput, dateLabel, euroInput, money } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useToast } from "@/lib/toast";
import { PERIOD_IDS, cycleLabel, groupLabel, payload, unitLabel, type ScreenData } from "./common";

const REMIND: [string, string][] = [["", "No reminder"], ["0", "On the day"], ["1", "1 day before"], ["2", "2 days before"], ["3", "3 days before"], ["7", "A week before"], ["14", "2 weeks before"]];
const CATALOG_GROUPS = [...new Set(SUBSCRIPTION_CATALOG.map((e) => e.category))];
const NEW = "\u0000new";

export function SubForm({ item, data, onClose, onSaved }: { item: Partial<SubscriptionItem>; data: ScreenData; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const { household, years, year: thisYear } = data;
  const bank = item.source === "bank";
  const before = item.payers || {};
  const [payers, setPayers] = useState<Record<string, string>>({ ...before });
  const [f, setF] = useState({ name: item.name || "", amount: centsToInput(item.priceCents), currency: item.currency || "EUR", period: item.period || "monthly" as Period, notes: item.notes || "",
    shared: !!item.shared, ended: !!item.ended, hidden: !!item.hidden, catalogId: item.catalogId || "", interval: String(item.intervalCount || 1), startDate: item.startDate || "",
    remind: item.remindDays === null || item.remindDays === undefined ? "" : String(item.remindDays), group: item.ownGroup || "", newGroup: "", method: item.ownPaymentMethod || "",
    url: item.url || "", autoRenew: item.autoRenew !== false, cancelBy: item.cancelBy || "", replacedBy: item.replacedBy ? String(item.replacedBy) : "" });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const check = (k: "shared" | "ended" | "hidden" | "autoRenew", label: string) => <label className="flex items-center gap-2 text-sm"><Checkbox checked={f[k]} onCheckedChange={(v) => setF({ ...f, [k]: v === true })} />{t(label)}</label>;

  const catalogOptions: Option[] = [{ value: "", label: t("Custom (type a name)"), hint: "" }, ...SUBSCRIPTION_CATALOG.map((e) => ({ value: e.id, label: e.name, hint: t(e.category) }))];
  const groups = [...new Set([...CATALOG_GROUPS, ...data.items.map((i) => i.group).filter(Boolean)])].sort((a, b) => groupLabel(a).localeCompare(groupLabel(b)));
  // what it is grouped under when you choose nothing
  const autoGroup = SUBSCRIPTION_CATALOG.find((e) => e.id === f.catalogId)?.category || item.autoGroup || "";
  const methods = [...new Set(data.items.map((i) => i.paymentMethod).filter(Boolean))].sort();
  const names = [...new Set([household, ...data.items.flatMap((i) => Object.values(i.payers))])];
  const others = data.items.filter((i) => i.id !== null && i.id !== item.id && i.counts);
  const interval = Number(f.interval) || 1;

  const save = async () => {
    const priceCents = euroInput(f.amount);
    if (!f.name.trim()) return toast(t("Give it a name"), true);
    if (!bank && priceCents === null) return toast(t("Fill in the price"), true);
    // a price you didn't touch keeps following the bank payments
    const follows = bank && (priceCents === null || (!item.ownPrice && priceCents === item.priceCents && f.currency === "EUR"));
    try {
      const { id } = await api<{ id: number }>("/subscriptions", { method: "PUT", json: payload(item, {
        name: f.name, amountCents: follows ? null : priceCents, currency: f.currency, period: f.period, intervalCount: interval, notes: f.notes, shared: f.shared, ended: f.ended, hidden: bank ? f.hidden : false,
        catalogId: f.catalogId, startDate: f.startDate, remindDays: f.remind === "" ? null : Number(f.remind), category: f.group === NEW ? f.newGroup.trim() : f.group, paymentMethod: f.method, url: f.url,
        autoRenew: f.autoRenew, cancelBy: f.cancelBy, replacedBy: f.ended && f.replacedBy ? Number(f.replacedBy) : null }) });
      // who pays which year belongs to this subscription only: saved with it, only the years that changed
      if (f.shared) for (const y of years) {
        const v = (payers[String(y)] || "").trim();
        if (v !== (item.id ? before[String(y)] || "" : "")) await api(`/subscriptions/${id}/payers`, { method: "PUT", json: { year: y, payer: v } });
      }
      toast(t("Saved")); onSaved();
    } catch (e) { toast(t((e as Error).message), true); }
  };

  return <FormPanel title={item.id || item.key ? <span translate="no">{item.name}</span> : t("Add a subscription")} onClose={onClose}
    description={bank ? t("Found in your bank data: {n} payments since {x}, {y} in the last 12 months.", { n: item.count ?? 0, x: dateLabel(item.firstDate), y: money(item.paidLast12mCents || 0) }) : undefined}
    footer={<>{item.id && item.origin === "manual" && <Button variant="ghost" className="mr-auto text-destructive hover:text-destructive" onClick={async () => { await api(`/subscriptions/${item.id}`, { method: "DELETE" }); toast(t("Deleted")); onSaved(); }}>{t("Delete")}</Button>}
      <Button variant="ghost" onClick={onClose}>{t("Cancel")}</Button><Button onClick={() => void save()}>{t("Save")}</Button></>}>
    <FormGrid>
      <Field label={t("Service")}><SearchSelect options={catalogOptions} value={[f.catalogId]} searchPlaceholder={t("Find a service…")}
        onChange={([id = ""]) => { const e = SUBSCRIPTION_CATALOG.find((x) => x.id === id); setF({ ...f, catalogId: id, name: e ? e.name : f.name }); }} /></Field>
      <Field label={t("Name")}><Input type="text" value={f.name} onChange={set("name")} placeholder={t("e.g. Spotify")} /></Field>
      <Field label={t("Price")} hint={f.currency !== "EUR" ? t("Counted in euros at the European Central Bank's daily rate.") : undefined}><div className="flex gap-2">
        <Input type="text" inputMode="decimal" value={f.amount} onChange={set("amount")} placeholder="13,99" className="min-w-0 flex-1" aria-label={t("Price")} />
        {data.currencies.length > 1 && <span className="w-24 shrink-0" translate="no"><NativeSelect value={f.currency} onChange={set("currency")} aria-label={t("Currency")}>{data.currencies.map((c) => <NativeSelectOption key={c} value={c}>{c}</NativeSelectOption>)}</NativeSelect></span>}
      </div></Field>
      <Field label={t("Billing cycle")}><div className="flex gap-2">
        <Input type="number" min={1} max={f.period === "daily" ? 365 : 36} value={f.interval} onChange={set("interval")} className="w-20 shrink-0" aria-label={t("Every how many")} />
        <NativeSelect value={f.period} onChange={set("period")} aria-label={t("Period")}>{PERIOD_IDS.map((k) => <NativeSelectOption key={k} value={k}>{unitLabel(k, interval)}</NativeSelectOption>)}</NativeSelect>
      </div></Field>
      <Field label={t("Date of the first payment")} hint={t("The next payments are counted from this date.")}><Input type="date" value={f.startDate} onChange={set("startDate")} /></Field>
      <Field label={t("Remind me")}><NativeSelect value={f.remind} onChange={set("remind")}>{REMIND.map(([v, l]) => <NativeSelectOption key={v} value={v}>{t(l)}</NativeSelectOption>)}</NativeSelect></Field>
      <Field label={t("Category")}><NativeSelect value={f.group} onChange={set("group")}>
        <NativeSelectOption value="">{autoGroup ? t("Automatic: {x}", { x: groupLabel(autoGroup) }) : t("No category")}</NativeSelectOption>
        {groups.map((g) => <NativeSelectOption key={g} value={g}>{groupLabel(g)}</NativeSelectOption>)}
        <NativeSelectOption value={NEW}>{t("New category…")}</NativeSelectOption></NativeSelect>
        {f.group === NEW && <Input type="text" value={f.newGroup} onChange={set("newGroup")} maxLength={60} placeholder={t("Name of the category")} aria-label={t("Name of the category")} />}</Field>
      <Field label={t("Payment method")}><Input type="text" translate="no" list="methods" value={f.method} onChange={set("method")} maxLength={60} placeholder={item.paymentMethod || t("e.g. Visa card")} /></Field>
      <Field label={t("Website")} hint={t("Where you change or cancel it.")}><Input type="text" inputMode="url" value={f.url} onChange={set("url")} maxLength={300} placeholder="netflix.com/account" spellCheck={false} /></Field>
      <Field label={t("Remind me to cancel on")} hint={t("For a free trial, or before a yearly renewal.")}><Input type="date" value={f.cancelBy} onChange={set("cancelBy")} /></Field>
      <Field label={t("Notes")} className="sm:col-span-2"><Input type="text" value={f.notes} onChange={set("notes")} placeholder={t("e.g. family plan")} /></Field>
    </FormGrid>
    <datalist id="methods">{methods.map((m) => <option key={m} value={m} />)}</datalist>
    <div className="flex flex-wrap gap-x-6 gap-y-3">
      {check("autoRenew", "Renews by itself")}{check("shared", "Shared, we take turns paying")}{check("ended", "Cancelled")}{bank && check("hidden", "Not a subscription (hide)")}
    </div>
    {f.ended && others.length > 0 && <FormGrid><Field label={t("Replaced by")} hint={t("Its price is taken off what you save.")}><NativeSelect value={f.replacedBy} onChange={set("replacedBy")}>
      <NativeSelectOption value="">{t("Nothing")}</NativeSelectOption>{others.map((o) => <NativeSelectOption key={o.id} value={String(o.id)}>{o.name}</NativeSelectOption>)}</NativeSelect></Field></FormGrid>}
    {f.shared && <div className="flex flex-col gap-2">
      <div><div className="text-sm font-medium">{t("Who pays which year")}</div>
        <p className="text-xs text-muted-foreground">{t("Type a name; “{x}” (or empty) means you pay. Change your name in Settings.", { x: household })}</p></div>
      <div className="overflow-hidden rounded-lg border"><Table>
        <TableHeader className="bg-container-inset"><TableRow><TableHead className="w-24">{t("Year")}</TableHead><TableHead>{t("Pays")}</TableHead></TableRow></TableHeader>
        <TableBody>{years.map((y) => <TableRow key={y} className={y === thisYear ? "bg-muted/40" : ""}><TableCell className="font-medium">{y}</TableCell>
          <TableCell><Input type="text" className="h-8" list="payers" maxLength={60} value={payers[String(y)] || ""} placeholder={household}
            onChange={(e) => setPayers({ ...payers, [String(y)]: e.target.value })} aria-label={t("Who pays in {x}", { x: y })} /></TableCell></TableRow>)}</TableBody>
      </Table></div>
      <datalist id="payers">{names.map((n) => <option key={n} value={n} />)}</datalist>
    </div>}
    {item.id && item.origin === "manual" && <LinkPayments item={item as SubscriptionItem} bankItems={data.items.filter((i) => i.source === "bank" && i.origin === "bank" && !!i.key)} onChanged={onSaved} />}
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
    <div className="flex items-center gap-2 text-sm font-medium"><Link2 className="size-4" />{t("Payments in your bank data")}</div>
    {item.source === "bank"
      ? <div className="flex flex-wrap items-center gap-2 text-sm"><span className="min-w-0 flex-1 text-muted-foreground">{t("Linked: amounts and dates come from your bank payments ({n} so far, last on {x}). Your name, sharing and reminder stay.", { n: item.count, x: dateLabel(item.lastDate) })}</span>
        <Button size="sm" variant="outline" onClick={() => void call("unlink", {}, t("Unlinked"))}>{t("Unlink")}</Button></div>
      : ranked.length === 0 ? <p className="text-sm text-muted-foreground">{t("No repeating payments found in your bank data yet. When one looks like this subscription, you'll be asked whether it's the same.")}</p>
      : <div className="flex flex-wrap items-center gap-2">
        <NativeSelect value={key} onChange={(e) => setKey(e.target.value)} className="min-w-64 flex-1" aria-label={t("Bank payments")}>
          <NativeSelectOption value="">{t("Choose the payments…")}</NativeSelectOption>
          {ranked.map((b) => <NativeSelectOption key={b.key} value={b.key}>{b.name} · {money(b.amountCents)} / {cycleLabel(b.period, b.intervalCount)} · {b.count}×{linkScore(item, b) > 0 ? ` · ${t("looks alike")}` : ""}</NativeSelectOption>)}
        </NativeSelect>
        <Button size="sm" variant="outline" disabled={!key} onClick={() => void call("link", { key }, t("Linked to the bank payments"))}>{t("Link")}</Button></div>}
  </div>;
}
