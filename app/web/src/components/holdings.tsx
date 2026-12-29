/** Investments on the Overview: the funds, shares and coins you own, what they're worth and what they earned. Prices are typed by you. */
import { HOLDING_KINDS, gainPercent, holdingValue, parseScaled, scaledText, type AccountInfo, type HoldingKind, type HoldingView, type HoldingsOverview } from "@finances/shared";
import { ChartCandlestick, Plus, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Field, FormGrid, Section, financeChartPalette, signClass } from "@/components/finance";
import { ConfirmButton, FormPanel } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { api } from "@/lib/api";
import { centsToInput, dateLabel, euroInput, money, moneySigned, pct } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useToast } from "@/lib/toast";
import { cn } from "@/lib/utils";

const KINDS: Record<HoldingKind, { one: string; many: string; color: string }> = {
  fund: { one: "Fund or ETF", many: "Funds and ETFs", color: financeChartPalette[0] }, share: { one: "Share", many: "Shares", color: financeChartPalette[1] },
  bond: { one: "Bond", many: "Bonds", color: financeChartPalette[2] }, crypto: { one: "Crypto", many: "Crypto", color: financeChartPalette[3] },
  cash: { one: "Uninvested cash", many: "Uninvested cash", color: financeChartPalette[5] }, other: { one: "Something else", many: "Something else", color: "#94a3b8" },
};
/** "1.234,5" for quantities and prices. */
const grouped = (s: string) => { const [i, f] = s.split(","); return i.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + (f ? `,${f}` : ""); };
const priceText = (e4: number) => `€\u00a0${grouped(scaledText(e4, 4, 2))}`;
/** A price as people type euros here: "1.234" is a thousand and something, "104,25" has cents. */
const parsePrice = (s: string) => parseScaled(/^\s*\d{1,3}(\.\d{3})+\s*$/.test(s) ? s.replace(/\./g, "") : s, 4);

function Gain({ gain, cost, className }: { gain: number; cost: number; className?: string }) {
  const p = gainPercent(gain, cost);
  return <span className={cn("privacy-sensitive whitespace-nowrap tabular-nums", signClass(gain), className)}>{moneySigned(gain, true)}{p !== null && ` · ${p > 0 ? "+" : ""}${pct(p)}`}</span>;
}

export function HoldingsSection() {
  const [d, setD] = useState<HoldingsOverview | null>(null);
  const [edit, setEdit] = useState<HoldingView | "new" | "prices" | null>(null);
  const load = useCallback(() => { api<HoldingsOverview>("/holdings").then(setD, () => {}); }, []);
  useEffect(() => { load(); window.addEventListener("accounts-changed", load); return () => window.removeEventListener("accounts-changed", load); }, [load]);
  if (!d) return null;
  // also reloads this section, net worth and the accounts panel
  const saved = () => { setEdit(null); window.dispatchEvent(new Event("accounts-changed")); };
  const priced = d.items.some((i) => i.kind !== "cash");
  return <Section title={<><ChartCandlestick className="size-4" />{t("Investments")}</>}
    description={d.items.length ? undefined : t("List the funds, shares and crypto you own, and see what they're worth and what they earned.")}
    action={<>{priced && <Button size="sm" variant="outline" onClick={() => setEdit("prices")}><RefreshCw /><span className="max-sm:sr-only">{t("Update prices")}</span></Button>}
      <Button size="sm" variant="outline" onClick={() => setEdit("new")}><Plus />{t("Add")}</Button></>}>
    {d.items.length > 0 && <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm"><b className="privacy-sensitive text-xl font-semibold tabular-nums">{money(d.valueCents)}</b>
        {d.costCents > 0 && <span className="text-muted-foreground"><Gain gain={d.gainCents} cost={d.costCents} className="font-medium" /> {d.partial ? t("where you entered what you paid") : t("since you bought them")}</span>}</div>
      {d.byKind.length > 1 && <div className="flex flex-col gap-2">
        <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">{d.byKind.map((k) => <span key={k.kind} className="min-w-1" style={{ flexGrow: k.valueCents, flexBasis: 0, background: KINDS[k.kind].color }} />)}</div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">{d.byKind.map((k) => <span key={k.kind} className="flex items-center gap-1.5 whitespace-nowrap"><span className="size-2 rounded-full" style={{ background: KINDS[k.kind].color }} />{t(KINDS[k.kind].many)} <span className="tabular-nums">{pct((k.valueCents / d.valueCents) * 100)}</span></span>)}</div>
      </div>}
      <div className="-mx-2 flex flex-col">{d.items.map((i) => <button key={i.id} type="button" onClick={() => setEdit(i)} className="holding-row flex items-center gap-3 rounded-md px-2 py-2.5 text-left transition-colors hover:bg-accent/60">
        <span className="h-8 w-1 shrink-0 rounded-full" style={{ background: KINDS[i.kind].color }} />
        <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium" translate="no">{i.name}{i.ticker && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{i.ticker}</span>}</span>
          <span className="block truncate text-xs text-muted-foreground">{i.kind === "cash" ? t("Uninvested cash") : <><span className="privacy-sensitive tabular-nums">{grouped(scaledText(i.quantityE8, 8))} × {priceText(i.priceE4)}</span> · {dateLabel(i.priceDate)}</>}<span className="max-sm:hidden" translate="no"> · {i.accountName}</span></span></span>
        <span className="shrink-0 text-right"><span className="privacy-sensitive block text-sm font-medium tabular-nums">{money(i.valueCents)}</span>{i.gainCents !== null && <Gain gain={i.gainCents} cost={i.costCents!} className="text-xs" />}</span>
      </button>)}</div>
    </div>}
    {edit === "prices" ? <PricesForm items={d.items.filter((i) => i.kind !== "cash")} onClose={() => setEdit(null)} onSaved={saved} />
      : edit && <HoldingForm holding={edit === "new" ? null : edit} used={d.items.map((i) => i.account)} onClose={() => setEdit(null)} onSaved={saved} />}
  </Section>;
}

const NEW = "new:";
function HoldingForm({ holding: h, used, onClose, onSaved }: { holding: HoldingView | null; /** accounts that already have holdings */ used: string[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [accounts, setAccounts] = useState<AccountInfo[] | null>(null);
  const [f, setF] = useState({ name: h?.name ?? "", ticker: h?.ticker ?? "", kind: (h?.kind ?? "fund") as HoldingKind, account: h?.account ?? "", newAccount: "", quantity: h ? scaledText(h.quantityE8, 8) : "", price: h && h.kind !== "cash" ? scaledText(h.priceE4, 4, 2) : "", cost: centsToInput(h?.costCents) });
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<AccountInfo[]>("/accounts").then(setAccounts, () => {}); }, []);
  if (!accounts) return null;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((v) => ({ ...v, [k]: e.target.value }));
  const options = accounts.filter((a) => a.kind === "investment"), account = f.account || options[0]?.account || NEW, chosen = options.find((a) => a.account === account);
  const cash = f.kind === "cash", quantityE8 = parseScaled(f.quantity, 8), priceE4 = cash ? 10_000 : parsePrice(f.price);
  const worth = quantityE8 !== null && priceE4 !== null ? holdingValue(quantityE8, priceE4) : null;
  // this account's typed balance is about to be replaced by the sum of its holdings
  const replaces = !h && chosen && !used.includes(chosen.account) && chosen.balanceCents ? chosen.balanceCents : null;
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try { await fn(); toast(done); onSaved(); } catch (e) { toast(t((e as Error).message), true); setBusy(false); }
  };
  const save = () => {
    const costCents = cash ? null : euroInput(f.cost), name = f.newAccount.trim();
    if (!quantityE8) return toast(t(cash ? "Enter an amount like 250 or 250,00" : "Enter how many you own, like 12,5"), true);
    if (priceE4 === null) return toast(t("Enter a price like 104,25"), true);
    if (!cash && f.cost.trim() && costCents === null) return toast(t("Enter an amount like 250 or 250,00"), true);
    if (account === NEW && !name) return toast(t("Give the account a name"), true);
    if (account === NEW && accounts.some((a) => [a.account, a.name].some((x) => x.toLowerCase() === name.toLowerCase()) && a.kind !== "investment")) return toast(t("You already have an account with that name"), true);
    void run(async () => {
      if (account === NEW) await api("/accounts", { method: "PUT", json: { account: name, name, kind: "investment" } });
      await api(h ? `/holdings/${h.id}` : "/holdings", { method: h ? "PUT" : "POST", json: { name: f.name, ticker: f.ticker, kind: f.kind, account: account === NEW ? name : account, quantityE8, priceE4, costCents } });
    }, t("Holding saved"));
  };
  return <FormPanel title={h ? t("Edit holding") : t("New holding")} onClose={onClose}
    footer={<>{h && <span className="mr-auto"><ConfirmButton size="default" confirmText="Sure?" onConfirm={() => void run(async () => {
      const r = await api<{ last: boolean }>(`/holdings/${h.id}`, { method: "DELETE" });
      if (r.last) toast(t("{x} keeps its last balance. You can change it in Settings.", { x: h.accountName }));
    }, t("Holding deleted"))}>{t("Delete")}</ConfirmButton></span>}
      <Button variant="ghost" onClick={onClose}>{t("Cancel")}</Button><Button disabled={busy || !f.name.trim()} onClick={save}>{t("Save")}</Button></>}>
    <FormGrid>
      <Field label={t("Name")}><Input type="text" maxLength={80} value={f.name} onChange={set("name")} placeholder={t("e.g. World index fund")} /></Field>
      <Field label={t("Type")}><NativeSelect value={f.kind} onChange={set("kind")}>{HOLDING_KINDS.map((k) => <NativeSelectOption key={k} value={k}>{t(KINDS[k].one)}</NativeSelectOption>)}</NativeSelect></Field>
      <Field label={t(cash ? "Amount (€)" : "How many")}><Input type="text" inputMode="decimal" value={f.quantity} onChange={set("quantity")} placeholder={cash ? "250" : "12,5"} /></Field>
      {!cash && <Field label={t("Price each (€)")}><Input type="text" inputMode="decimal" value={f.price} onChange={set("price")} placeholder="104,25" /></Field>}
      {!cash && <Field label={t("Paid in total (€, optional)")} hint={t("With costs, to see what it earned.")}><Input type="text" inputMode="decimal" value={f.cost} onChange={set("cost")} placeholder="1000" /></Field>}
      {!cash && <Field label={t("Symbol (optional)")}><Input type="text" maxLength={20} value={f.ticker} onChange={set("ticker")} placeholder={t("e.g. VWCE")} /></Field>}
      <Field label={t("Account")}><NativeSelect value={account} onChange={set("account")}>{options.map((a) => <NativeSelectOption key={a.account} value={a.account} translate="no">{a.name || a.account}</NativeSelectOption>)}<NativeSelectOption value={NEW}>{t("A new account")}</NativeSelectOption></NativeSelect></Field>
      {account === NEW && <Field label={t("Name of the account")}><Input type="text" maxLength={60} value={f.newAccount} onChange={set("newAccount")} placeholder={t("e.g. DEGIRO")} /></Field>}
    </FormGrid>
    {worth !== null && worth > 0 && <p className="text-sm">{t("Worth")} <b className="privacy-sensitive tabular-nums">{money(worth)}</b></p>}
    {replaces !== null && <p className="text-xs text-muted-foreground">{t("From now on the balance of {x} is the sum of its holdings, instead of the {y} it has now. Add them all, and any uninvested cash, to make it right.", { x: chosen!.name || chosen!.account, y: money(replaces) })}</p>}
  </FormPanel>;
}

function PricesForm({ items, onClose, onSaved }: { items: HoldingView[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [text, setText] = useState<Record<number, string>>(() => Object.fromEntries(items.map((i) => [i.id, scaledText(i.priceE4, 4, 2)])));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const prices: Record<string, number> = {};
    for (const i of items) {
      const v = parsePrice(text[i.id]);
      if (v === null) return toast(t("{x}: enter a price like 104,25", { x: i.name }), true);
      prices[i.id] = v;
    }
    setBusy(true);
    try { await api("/holdings/prices", { method: "PUT", json: { prices } }); toast(t("Prices saved")); onSaved(); } catch (e) { toast(t((e as Error).message), true); setBusy(false); }
  };
  return <FormPanel title={t("Update prices")} description={t("Type today's prices from your bank or broker. Each update adds a point to net worth over time.")} onClose={onClose}
    footer={<><Button variant="ghost" onClick={onClose}>{t("Cancel")}</Button><Button disabled={busy} onClick={() => void save()}>{t("Save")}</Button></>}>
    <div className="flex max-h-[55vh] w-0 min-w-full flex-col divide-y overflow-y-auto pr-1">{items.map((i) => <label key={i.id} className="flex items-center gap-3 py-2">
      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium" translate="no">{i.name}</span><span className="block truncate text-xs text-muted-foreground">{parsePrice(text[i.id]) !== null && <><span className="privacy-sensitive tabular-nums">{money(holdingValue(i.quantityE8, parsePrice(text[i.id])!), true)}</span> · </>}{t("price from {x}", { x: dateLabel(i.priceDate) })}</span></span>
      <Input type="text" inputMode="decimal" className="w-28 shrink-0 text-right tabular-nums" value={text[i.id]} onFocus={(e) => e.target.select()} onChange={(e) => setText((v) => ({ ...v, [i.id]: e.target.value }))} />
    </label>)}</div>
  </FormPanel>;
}
