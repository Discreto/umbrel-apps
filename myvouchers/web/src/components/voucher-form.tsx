/** Add or edit a voucher: who it's from, what it's worth, until when, its code and PIN, where to use it, and
 *  (optionally) a page or feed of that organisation's offers to watch. */
import { Loader2, Pencil, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { ErrorText, Field, FormGrid, FormPanel } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { api, errorText } from "@/lib/api";
import { t } from "@/lib/i18n";
import { notify } from "@/lib/toast";
import { KNOWN, moneyInput, parseMoney, vouchersChanged, type Voucher } from "@/lib/vouchers";

const CURRENCIES = ["EUR", "GBP", "USD", "CHF", "DKK", "SEK", "NOK", "PLN", "CZK", "BRL"];

export function VoucherForm({ voucher, onClose, onSaved }: { voucher?: Voucher; onClose: () => void; onSaved: (v: Voucher) => void }) {
  const [f, setF] = useState({
    organisation: voucher?.organisation ?? "", title: voucher?.title ?? "", website: voucher?.website ?? "", currency: voucher?.currency ?? "EUR",
    amount: moneyInput(voucher?.amount ?? null), balance: voucher && voucher.balance !== voucher.amount ? moneyInput(voucher.balance) : "",
    expiresOn: voucher?.expiresOn ?? "", code: "", pin: "", note: voucher?.note ?? "", remind: voucher?.remind ?? true,
    offersUrl: voucher?.offersUrl ?? "", offersKeywords: voucher?.offersKeywords ?? "",
  });
  const [loaded, setLoaded] = useState(!voucher || (!voucher.hasCode && !voucher.hasPin));
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  // editing: the code and PIN are fetched (only now) so they can be corrected
  useEffect(() => {
    if (loaded || !voucher) return;
    api<{ code: string; pin: string }>("POST", `/api/vouchers/${encodeURIComponent(voucher.id)}/reveal`)
      .then((r) => { setF((x) => ({ ...x, code: r.code, pin: r.pin })); setLoaded(true); }, (e) => setError(errorText(e)));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const pickOrg = (name: string) => {
    const known = KNOWN.find((k) => k.name.toLowerCase() === name.trim().toLowerCase());
    setF({ ...f, organisation: name, website: known && !f.website ? known.website : f.website });
  };
  const save = async () => {
    setError("");
    const amount = parseMoney(f.amount), balance = parseMoney(f.balance);
    if (Number.isNaN(amount) || Number.isNaN(balance)) return setError(t("Enter amounts like 25 or 12,50."));
    const body = {
      organisation: f.organisation.trim(), title: f.title.trim(), website: f.website.trim(), currency: f.currency,
      amount, balance: balance ?? amount, expiresOn: f.expiresOn || null, note: f.note.trim(), remind: f.remind,
      offersUrl: f.offersUrl.trim(), offersKeywords: f.offersKeywords.trim(), code: f.code.trim(), pin: f.pin.trim(),
    };
    setBusy(true);
    try {
      const r = voucher ? await api<{ voucher: Voucher }>("PUT", `/api/vouchers/${encodeURIComponent(voucher.id)}`, body)
        : await api<{ voucher: Voucher }>("POST", "/api/vouchers", body);
      notify(t(voucher ? "Saved" : "Voucher added")); vouchersChanged(); onSaved(r.voucher);
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  return <FormPanel wide title={voucher ? <><Pencil className="size-4" />{t("Edit voucher")}</> : <><Plus className="size-4" />{t("Add a voucher")}</>} onClose={onClose}
    description={t("The code and PIN are stored encrypted on your Umbrel and only shown when you ask for them.")}
    footer={<>
      <Button variant="ghost" onClick={onClose}>{t("Cancel")}</Button>
      <Button disabled={busy || !loaded || !f.organisation.trim()} onClick={() => void save()}>{busy && <Loader2 className="animate-spin" />}{t(voucher ? "Save" : "Add voucher")}</Button>
    </>}>
    <FormGrid>
      <Field label={t("Organisation")} hint={t("Pick one from the list or type any name.")}>
        <Input value={f.organisation} onChange={(e) => pickOrg(e.target.value)} list="known-organisations" maxLength={100} autoFocus={!voucher} translate="no" />
        <datalist id="known-organisations">{KNOWN.map((k) => <option key={k.name} value={k.name} />)}</datalist></Field>
      <Field label={t("Description (optional)")}><Input value={f.title} onChange={set("title")} maxLength={120} placeholder={t("e.g. Gift card, Travel voucher")} /></Field>
      <Field label={t("Amount")} hint={t("Leave empty for a voucher without an amount (e.g. a night away).")}>
        <div className="flex gap-2"><Input className="min-w-0 flex-1 tabular-nums" inputMode="decimal" value={f.amount} onChange={set("amount")} maxLength={12} placeholder="25,00" />
          <div className="w-24 shrink-0"><NativeSelect value={f.currency} onChange={set("currency")} aria-label={t("Currency")}>
            {[...new Set([f.currency, ...CURRENCIES])].map((c) => <option key={c} value={c}>{c}</option>)}</NativeSelect></div></div></Field>
      <Field label={t("Balance left (optional)")} hint={t("When part of it has been used.")}><Input className="tabular-nums" inputMode="decimal" value={f.balance} onChange={set("balance")} maxLength={12} placeholder={f.amount || "—"} /></Field>
      <Field label={t("Voucher code")}><Input value={f.code} onChange={set("code")} maxLength={200} autoComplete="off" spellCheck={false} className="font-mono" translate="no" disabled={!loaded} /></Field>
      <Field label={t("PIN (if it has one)")}><Input value={f.pin} onChange={set("pin")} maxLength={50} autoComplete="off" spellCheck={false} className="font-mono" translate="no" disabled={!loaded} /></Field>
      <Field label={t("Expiry date")} hint={t("Leave empty when it doesn't expire.")}><Input type="date" value={f.expiresOn} onChange={set("expiresOn")} max="2100-12-31" /></Field>
      <Field label={t("Website")} hint={t("Where you use the voucher, check its balance or get it again.")}>
        <Input type="url" value={f.website} onChange={set("website")} maxLength={500} placeholder="https://" spellCheck={false} /></Field>
    </FormGrid>
    <Field label={t("Note (optional)")}><Textarea value={f.note} onChange={set("note")} maxLength={2000} rows={2} placeholder={t("e.g. a present from Ana; only in Dutch shops")} /></Field>
    <label className="flex items-center gap-2 text-sm"><Checkbox checked={f.remind} onCheckedChange={(v) => setF({ ...f, remind: v === true })} />{t("Remind me before it expires")}</label>
    <div className="flex flex-col gap-3 border-t pt-4">
      <div><div className="text-sm font-medium">{t("Offers to use it on (optional)")}</div>
        <p className="text-sm text-muted-foreground">{t("Paste the address of the organisation's offers page or, better, its news feed (RSS). MyVouchers looks at it once a day from your Umbrel and tells you what's new. Nothing about you or the voucher is sent.")}</p></div>
      <FormGrid className="lg:grid-cols-2">
        <Field label={t("Offers page or feed")}><Input type="url" value={f.offersUrl} onChange={set("offersUrl")} maxLength={500} placeholder="https://" spellCheck={false} /></Field>
        <Field label={t("Only offers mentioning")} hint={t("Words separated by commas; empty for everything new.")}><Input value={f.offersKeywords} onChange={set("offersKeywords")} maxLength={300} placeholder={t("e.g. sofa, concert, Lisbon")} /></Field>
      </FormGrid>
    </div>
    <ErrorText msg={error} />
  </FormPanel>;
}
