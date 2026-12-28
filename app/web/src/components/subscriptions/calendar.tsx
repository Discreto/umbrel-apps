/** The payments of one month: a calendar, and the same payments as a list. */
import { paymentsBetween, type SubscriptionItem } from "@finances/shared";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { Avatar, Section } from "@/components/finance";
import { Button } from "@/components/ui/button";
import { useData } from "@/lib/data";
import { dateLabel, dayShort, money } from "@/lib/format";
import { monthText, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { ScreenData } from "./common";

const shift = (ym: string, k: number) => { const n = +ym.slice(0, 4) * 12 + +ym.slice(5, 7) - 1 + k; return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`; };

export function SubCalendar({ data, onOpen }: { data: ScreenData; onOpen: (i: SubscriptionItem) => void }) {
  const { catByName } = useData();
  const now = data.today.slice(0, 7);
  const [month, setMonth] = useState(now);
  const [y, m] = [+month.slice(0, 4), +month.slice(5, 7)];
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate(), lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7; // weeks start on Monday
  const day = (d: number) => `${month}-${String(d).padStart(2, "0")}`;
  const dues = paymentsBetween(data.items, day(1), day(days), data.today, data.household);
  const total = dues.reduce((a, d) => a + d.amountCents, 0), left = dues.filter((d) => !d.paid && d.date >= data.today).reduce((a, d) => a + d.amountCents, 0);
  const icon = (i: SubscriptionItem, small = false) => <Avatar small={small} name={i.name} categoryId={i.categoryId ?? catByName("Subscriptions")?.id ?? null} domain={i.logoDomain} />;
  return <Section title={<><CalendarDays className="size-4" />{monthText(month)}</>} contentClassName="flex flex-col gap-4"
    description={<span className="privacy-sensitive">{left ? t("{x} in all, {y} still to pay", { x: money(total), y: money(left) }) : t("{x} in all", { x: money(total) })}</span>}
    action={<>{month !== now && <Button variant="ghost" size="sm" onClick={() => setMonth(now)}>{t("This month")}</Button>}
      <Button variant="outline" size="icon" className="size-8" aria-label={t("Month before")} onClick={() => setMonth(shift(month, -1))}><ChevronLeft /></Button>
      <Button variant="outline" size="icon" className="size-8" aria-label={t("Next month")} onClick={() => setMonth(shift(month, 1))}><ChevronRight /></Button></>}>
    <div className="grid grid-cols-7 overflow-hidden rounded-xl border text-sm [&>*]:border-r [&>*]:border-b [&>*:nth-child(7n)]:border-r-0">
      {[1, 2, 3, 4, 5, 6, 0].map((d) => <div key={d} className="bg-container-inset py-1.5 text-center text-xs font-medium text-muted-foreground">{dayShort(d)}</div>)}
      {Array.from({ length: Math.ceil((lead + days) / 7) * 7 }, (_, k) => {
        const n = k - lead + 1;
        if (n < 1 || n > days) return <div key={k} className="min-h-14 bg-muted/30 lg:min-h-24" />;
        const list = dues.filter((d) => d.date === day(n));
        return <div key={k} className="flex min-h-14 min-w-0 flex-col gap-1 p-1 lg:min-h-24 lg:p-1.5">
          <span className={cn("flex size-6 items-center justify-center rounded-full text-xs tabular-nums", day(n) === data.today ? "bg-primary font-semibold text-primary-foreground" : "text-muted-foreground")}>{n}</span>
          <div className="flex flex-wrap gap-0.5 lg:flex-col lg:gap-1">{list.slice(0, 3).map((d, j) => <button key={j} type="button" onClick={() => onOpen(d.item)} title={`${d.item.name} · ${money(d.amountCents)}`} translate="no"
            className={cn("flex min-w-0 items-center gap-1.5 rounded-md text-left text-xs hover:bg-accent lg:w-full lg:px-1 lg:py-0.5", d.paid && "opacity-60")}>
            {icon(d.item, true)}<span className="hidden min-w-0 flex-1 truncate font-medium lg:block">{d.item.name}</span></button>)}
            {list.length > 3 && <span className="px-1 text-xs text-muted-foreground">+{list.length - 3}</span>}</div>
        </div>;
      })}
    </div>
    {dues.length ? <div className="-mx-2 flex flex-col">{dues.map((d, j) => <button key={j} type="button" onClick={() => onOpen(d.item)} className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-accent/50">
      {icon(d.item)}<div className="min-w-0 flex-1"><div className="truncate text-sm font-medium" translate="no">{d.item.name}</div>
        <div className="text-xs text-muted-foreground">{dateLabel(d.date)}{d.paid ? ` · ${t("paid")}` : d.date < data.today ? ` · ${t("not in your bank files yet")}` : ""}</div></div>
      <div className="privacy-sensitive text-sm font-medium tabular-nums">{money(d.amountCents)}</div></button>)}</div>
      : <p className="text-sm text-muted-foreground">{t("No payments this month.")}</p>}
  </Section>;
}
