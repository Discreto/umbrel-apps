/** Net worth over time on the Overview, and the form for balances and home values from before you used the app. */
import type { AccountInfo, NetWorthHistory, NetWorthMonth, Valuation } from "@finances/shared";
import type { ChartConfiguration } from "chart.js";
import { ChartLine, History, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ChartCanvas, Field, FormGrid, GRID, Section, euroTick, financeChartPalette, signClass } from "@/components/finance";
import { FormPanel } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { api } from "@/lib/api";
import { useData } from "@/lib/data";
import { dateLabel, euroInput, money, moneySigned, monthLabel, monthLong } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useToast } from "@/lib/toast";
import { cn } from "@/lib/utils";

type Data = NetWorthHistory & { valuations: Valuation[] };

/** The months of the period chosen on the Overview, with the one before it to compare with. */
function inPeriod(months: NetWorthMonth[], period: string) {
  if (period === "all") return months;
  if (period === "12m") return months.slice(-13);
  return months.filter((m) => m.month >= `${+period - 1}-12` && m.month <= `${period}-12`);
}

export function NetWorthSection({ period }: { period: string }) {
  const { settings } = useData();
  const [data, setData] = useState<Data | null>(null);
  const [edit, setEdit] = useState(false);
  const load = useCallback(() => { api<Data>("/networth/history").then(setData, () => {}); }, []);
  useEffect(() => { load(); window.addEventListener("accounts-changed", load); return () => window.removeEventListener("accounts-changed", load); }, [load, settings.transaction_count, settings.property_value_cents]);
  const months = useMemo(() => (data ? inPeriod(data.months, period) : []), [data, period]);
  const config = useMemo<ChartConfiguration>(() => {
    const color = financeChartPalette[0], rows = (m: NetWorthMonth) => [[t("Cash and savings"), m.cashCents], [t("Investments"), m.investmentsCents], [t("Your home"), m.homeCents], [t("Mortgage"), -m.mortgageCents]] as [string, number][];
    return {
      type: "line",
      data: { labels: months.map((m) => monthLabel(m.month)), datasets: [{ data: months.map((m) => m.netWorthCents), borderColor: color, borderWidth: 2, tension: 0.25, pointRadius: months.length < 3 ? 4 : 0, pointHoverRadius: 5, pointBackgroundColor: color }] },
      options: { maintainAspectRatio: false, interaction: { mode: "index", intersect: false },
        scales: { x: { grid: { display: false }, border: { display: false }, ticks: { maxRotation: 0, autoSkipPadding: 16 } }, y: { ticks: { callback: euroTick, maxTicksLimit: 6 }, grid: { color: GRID }, border: { display: false } } },
        plugins: { legend: { display: false }, tooltip: { displayColors: false, callbacks: { label: (c) => `${t("Net worth")}: ${money(Number(c.raw), true)}`, afterBody: (c) => rows(months[c[0].dataIndex]).filter(([, v]) => v).map(([l, v]) => `${l}: ${money(v, true)}`) } } } },
    };
  }, [months]);
  if (!data) return null;
  const first = months[0], last = months.at(-1), change = first && last ? last.netWorthCents - first.netWorthCents : 0;
  return <Section title={<><ChartLine className="size-4 shrink-0" />{t("Net worth over time")}</>}
    description={months.length > 1 ? <><span className={cn("privacy-sensitive font-medium tabular-nums", signClass(change))}>{moneySigned(change, true)}</span> {t("since {x}", { x: monthLong(first.month) })}</> : undefined}
    action={<Button size="sm" variant="outline" onClick={() => setEdit(true)}><History /><span className="max-sm:sr-only">{t("Earlier values")}</span></Button>}>
    {months.length > 1 ? <ChartCanvas config={config} height={260} /> : <p className="text-sm text-muted-foreground">{t("Nothing to compare in this period yet. Every month adds a point, and you can add earlier values yourself.")}</p>}
    {data.assumed.length > 0 && months.length > 1 && <p className="mt-3 text-xs text-muted-foreground">{t("Not known earlier, so shown at the first known value:")} {data.assumed.map((a, i) => <span key={a.account ?? ""}>{i > 0 && ", "}{a.account === null ? t("Your home") : <span translate="no">{a.name}</span>} ({t("until {x}", { x: dateLabel(a.since) })})</span>)}. {t("Add earlier values to make the line right.")}</p>}
    {edit && <ValuesForm valuations={data.valuations} hasHome={!!Number(settings.property_value_cents || 0)} onClose={() => setEdit(false)} onChanged={load} />}
  </Section>;
}

function ValuesForm({ valuations, hasHome, onClose, onChanged }: { valuations: Valuation[]; hasHome: boolean; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const [accounts, setAccounts] = useState<AccountInfo[]>([]);
  const [f, setF] = useState({ what: "", date: "", value: "" });
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<AccountInfo[]>("/accounts").then(setAccounts, () => {}); }, []);
  const shown = accounts.filter((a) => !a.hidden), HOME = "home:";
  const options: [string, string][] = [...(hasHome ? [[HOME, t("Your home")] as [string, string]] : []), ...shown.map((a) => [`account:${a.account}`, a.name || a.account] as [string, string])];
  const what = f.what || options[0]?.[0] || "";
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((v) => ({ ...v, [k]: e.target.value }));
  const nameOf = (v: Valuation) => (v.subject === "home" ? t("Your home") : accounts.find((a) => a.account === v.account)?.name || v.account);
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try { await fn(); toast(done); onChanged(); return true; } catch (e) { toast(t((e as Error).message), true); return false; } finally { setBusy(false); }
  };
  const add = async () => {
    const valueCents = euroInput(f.value);
    if (valueCents === null) return toast(t("Enter an amount like 250 or 250,00"), true);
    if (await run(() => api("/valuations", { method: "POST", json: what === HOME ? { subject: "home", date: f.date, valueCents } : { subject: "account", account: what.slice(8), date: f.date, valueCents } }), t("Value saved"))) setF((v) => ({ ...v, date: "", value: "" }));
  };
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  return <FormPanel title={t("Earlier values")} description={t("What an account or your home was worth on an earlier day. From now on the app keeps every balance you enter in Settings by itself.")} onClose={onClose}
    footer={<Button variant="ghost" onClick={onClose}>{t("Close")}</Button>}>
    {options.length > 0 && <><FormGrid>
      <Field label={t("What")}><NativeSelect value={what} onChange={set("what")}>{options.map(([v, l]) => <NativeSelectOption key={v} value={v} translate="no">{l}</NativeSelectOption>)}</NativeSelect></Field>
      <Field label={t("Day")}><Input type="date" min="1990-01-01" max={yesterday} value={f.date} onChange={set("date")} /></Field>
      <Field label={t("Value (€)")}><Input type="text" inputMode="decimal" value={f.value} onChange={set("value")} placeholder="15000" /></Field>
    </FormGrid><Button className="self-start" disabled={busy || !f.date || !f.value.trim()} onClick={() => void add()}>{t("Add")}</Button></>}
    {valuations.length > 0 && <ul className="max-h-64 divide-y overflow-y-auto text-sm">{valuations.map((v) => <li key={v.id} className="flex items-center gap-3 py-1.5">
      <span className="min-w-0 flex-1 truncate" translate="no">{nameOf(v)}</span><span className="shrink-0 text-muted-foreground">{dateLabel(v.date)}</span><span className="privacy-sensitive shrink-0 tabular-nums">{money(v.valueCents)}</span>
      <Button size="icon" variant="ghost" className="size-8 shrink-0" disabled={busy} aria-label={t("Delete")} onClick={() => void run(() => api(`/valuations/${v.id}`, { method: "DELETE" }), t("Value deleted"))}><X /></Button></li>)}</ul>}
  </FormPanel>;
}
