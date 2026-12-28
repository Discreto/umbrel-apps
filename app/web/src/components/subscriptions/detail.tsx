/** One subscription at a glance: what it costs, when it's paid, how its price changed, and what you can do with it. */
import { nextFromStart, type SubscriptionItem } from "@finances/shared";
import { CopyPlus, ExternalLink, Pencil, RotateCcw, Scissors } from "lucide-react";
import type { ReactNode } from "react";
import { Avatar, FormPanel } from "@/components/finance";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useData } from "@/lib/data";
import { dateLabel, money } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useToast } from "@/lib/toast";
import { cycleLabel, groupLabel, methodLabel, payload, priceLabel, whenLabel, type ScreenData } from "./common";

const Row = ({ label, children }: { label: string; children: ReactNode }) =>
  <div className="flex items-baseline justify-between gap-4 py-2.5"><dt className="shrink-0 text-muted-foreground">{label}</dt><dd className="min-w-0 text-right font-medium break-words">{children}</dd></div>;

/** Each price it had, oldest first: from which payment on, and how much. */
function priceSteps(i: SubscriptionItem) {
  const out: { date: string; amountCents: number }[] = [];
  for (const p of i.payments) if (out.at(-1)?.amountCents !== p.amountCents) out.push(p);
  return out;
}
/** How far the current cycle is, 0-100; null when its dates aren't known. */
function progress(i: SubscriptionItem, today: string): number | null {
  if (!i.nextDate) return null;
  const at = (d: string) => Date.parse(`${d}T00:00:00Z`);
  let last = i.lastDate;
  if (i.startDate) { // the payment before the next one
    last = i.startDate < i.nextDate ? i.startDate : null;
    for (let d = last; d && d < i.nextDate;) { last = d; const after = new Date(at(d) + 86400e3).toISOString().slice(0, 10); d = nextFromStart(i.startDate, i.period, i.intervalCount, after); }
  }
  if (!last || last >= i.nextDate) return null;
  return Math.min(100, Math.max(0, ((at(today) - at(last)) / (at(i.nextDate) - at(last))) * 100));
}

export function SubDetail({ item: i, data, onClose, onEdit, onSaved }: { item: SubscriptionItem; data: ScreenData; onClose: () => void; onEdit: (i: Partial<SubscriptionItem>) => void; onSaved: () => void }) {
  const toast = useToast();
  const { catById, catByName } = useData();
  const steps = priceSteps(i), done = i.counts ? progress(i, data.today) : null, recent = i.payments.slice(-6).reverse();
  const replaced = data.items.find((x) => x.id !== null && x.id === i.replacedBy);
  const setEnded = async (ended: boolean) => {
    try { await api("/subscriptions", { method: "PUT", json: payload(i, { ended, replacedBy: null }) }); toast(ended ? t("Marked as cancelled") : t("Running again")); onSaved(); } catch (e) { toast(t((e as Error).message), true); }
  };
  return <FormPanel onClose={onClose} title={<span className="flex min-w-0 items-center gap-3"><Avatar name={i.name} categoryId={i.categoryId ?? catByName("Subscriptions")?.id ?? null} domain={i.logoDomain} /><span className="min-w-0 truncate" translate="no">{i.name}</span></span>}
    footer={<>
      <Button variant="ghost" className="mr-auto" onClick={() => onEdit({ ...i, id: null, key: "", source: "manual", origin: "manual", ownPrice: true, ended: false, endedOn: "", hidden: false, replacedBy: null, name: t("{x} (copy)", { x: i.name }) })}><CopyPlus /><span className="max-sm:sr-only">{t("Duplicate")}</span></Button>
      {i.ended ? <Button variant="outline" onClick={() => void setEnded(false)}><RotateCcw />{t("Not cancelled")}</Button> : <Button variant="outline" onClick={() => void setEnded(true)}><Scissors />{t("I cancelled it")}</Button>}
      <Button onClick={() => onEdit(i)}><Pencil />{t("Edit")}</Button></>}>
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="privacy-sensitive"><span className="text-3xl font-semibold tracking-tight tabular-nums">{i.noRate ? priceLabel(i.priceCents, i.currency) : money(i.amountCents)}</span> <span className="text-sm text-muted-foreground">/ {cycleLabel(i.period, i.intervalCount)}</span>
        {i.currency !== "EUR" && <div className="mt-1 text-xs text-muted-foreground">{i.noRate ? t("No exchange rate yet, so it isn't in the totals.") : t("{x} at the rate of {y}", { x: priceLabel(i.priceCents, i.currency), y: dateLabel(data.ratesDate) })}</div>}</div>
      {i.url && <Button variant="outline" size="sm" asChild><a href={i.url} target="_blank" rel="noopener noreferrer"><ExternalLink />{t("Open website")}</a></Button>}
    </div>
    {done !== null && <div className="flex flex-col gap-1.5"><div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-foreground/70" style={{ width: `${done}%` }} /></div>
      <div className="text-xs text-muted-foreground">{t("Next payment {x}, {y}", { x: whenLabel(i.daysUntil ?? 0), y: dateLabel(i.nextDate) })}</div></div>}
    <dl className="divide-y rounded-xl border px-4 text-sm">
      {(i.period !== "monthly" || i.intervalCount > 1) && <Row label={t("Per month")}><span className="privacy-sensitive tabular-nums">{money(i.monthlyCents)}</span></Row>}
      <Row label={t("Per year")}><span className="privacy-sensitive tabular-nums">{money(i.yearlyCents)}</span></Row>
      <Row label={t("Category")}>{groupLabel(i.group || (catById(i.categoryId)?.name ?? ""))}</Row>
      <Row label={t("Payment method")}><span translate="no">{methodLabel(i.paymentMethod)}</span></Row>
      <Row label={t("Renews by itself")}>{i.autoRenew ? t("Yes") : t("No, you renew it")}</Row>
      {i.shared && <Row label={t("Who pays in {x}", { x: data.year })}><span translate="no">{i.payerThisYear || data.household}</span></Row>}
      {i.cancelBy && !i.ended && <Row label={t("Reminder to cancel")}>{dateLabel(i.cancelBy)}</Row>}
      {i.ended && <Row label={t("Cancelled")}>{i.endedOn ? dateLabel(i.endedOn) : t("Yes")}</Row>}
      {i.ended && replaced && <Row label={t("Replaced by")}><span translate="no">{replaced.name}</span></Row>}
      {i.notes && <Row label={t("Notes")}><span translate="no">{i.notes}</span></Row>}
    </dl>
    {i.payments.length > 0 && <div className="grid gap-4 text-sm sm:grid-cols-2">
      <div><h3 className="eyebrow mb-1 text-muted-foreground">{t("Last payments")}</h3>
        <ul className="divide-y">{recent.map((p) => <li key={p.date} className="flex justify-between gap-3 py-1.5"><span>{dateLabel(p.date)}</span><span className="privacy-sensitive tabular-nums">{money(p.amountCents)}</span></li>)}</ul></div>
      <div><h3 className="eyebrow mb-1 text-muted-foreground">{t("Price over time")}</h3>
        {steps.length > 1 ? <ul className="divide-y">{steps.slice(-6).reverse().map((p) => <li key={p.date} className="flex justify-between gap-3 py-1.5"><span>{t("since {x}", { x: dateLabel(p.date) })}</span><span className="privacy-sensitive tabular-nums">{money(p.amountCents)}</span></li>)}</ul>
          : <p className="py-1.5 text-muted-foreground">{t("The same since {x}.", { x: dateLabel(i.firstDate) })}</p>}</div>
    </div>}
  </FormPanel>;
}
