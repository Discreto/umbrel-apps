/** Statistics: cost per month (paid and expected), and where the monthly total goes. */
import type { ChartConfiguration } from "chart.js";
import { ChartColumn, CreditCard, Tags, Users } from "lucide-react";
import { useMemo } from "react";
import { BLUE, BarList, ChartCanvas, GRID, Section, Stat, euroLabel, euroTick } from "@/components/finance";
import { money, monthLabel } from "@/lib/format";
import { plural, t } from "@/lib/i18n";
import { groupLabel, methodLabel, type ScreenData } from "./common";

export function SubStats({ data, onFilter }: { data: ScreenData; onFilter: (f: { group?: string; method?: string }) => void }) {
  const s = data.stats;
  const config = useMemo<ChartConfiguration>(() => {
    const bar = { stack: "all", borderRadius: 4, borderSkipped: "start" as const, maxBarThickness: 24 };
    return {
      type: "bar",
      data: { labels: s.months.map((m) => monthLabel(m.month)), datasets: [
        { ...bar, label: t("Paid"), data: s.months.map((m) => m.paidCents), backgroundColor: BLUE },
        { ...bar, label: t("Expected"), data: s.months.map((m) => m.expectedCents), backgroundColor: `${BLUE}59` },
      ] },
      options: { maintainAspectRatio: false, interaction: { mode: "index", intersect: false },
        scales: { x: { stacked: true, ticks: { maxRotation: 0, autoSkipPadding: 12 }, grid: { display: false }, border: { display: false } }, y: { stacked: true, ticks: { callback: euroTick, maxTicksLimit: 6 }, grid: { color: GRID }, border: { display: false } } },
        plugins: { legend: { position: "bottom" }, tooltip: { filter: (i) => Number(i.raw) > 0, callbacks: { label: euroLabel } } } },
    };
  }, [s]);
  const total = (list: { monthlyCents: number }[]) => list.reduce((a, x) => a + x.monthlyCents, 0);
  const count = (n: number) => <span className="text-xs font-normal text-muted-foreground">{plural(n, "{n} subscription", "{n} subscriptions")}</span>;
  return <div className="flex flex-col gap-4">
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Stat label={t("Next 12 months")} value={money(s.next12mCents, true)} hint={t("What you'll pay at today's prices")} />
      <Stat label={t("Average")} value={money(s.averageCents)} hint={t("Per subscription, per month")} />
      <Stat label={t("Most expensive")} value={s.mostExpensive ? money(s.mostExpensive.monthlyCents) : "–"} hint={s.mostExpensive ? <><span translate="no">{s.mostExpensive.name}</span>, {t("per month")}</> : t("No subscriptions yet")} />
      <Stat label={t("Saved by cancelling")} value={money(s.savedMonthlyCents)} hint={s.cancelledCount ? plural(s.cancelledCount, "Per month, from the one you cancelled", "Per month, from the {n} you cancelled") : t("Per month. Mark what you cancel to see it here.")} />
    </div>
    <Section title={<><ChartColumn className="size-4" />{t("Cost per month")}</>} description={t("Your own share: years someone else pays are left out. Yearly payments show in the month they're due.")}><ChartCanvas config={config} height={280} /></Section>
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Section title={<><Tags className="size-4" />{t("By category")}</>} description={t("Per month. Tap one to see its subscriptions.")}>
        <BarList totalCents={total(s.byGroup)} items={s.byGroup.map((g) => ({ key: g.name, amountCents: g.monthlyCents, color: BLUE, label: <span>{groupLabel(g.name)} {count(g.count)}</span>, onClick: () => onFilter({ group: g.name }) }))} /></Section>
      <div className="flex flex-col gap-4">
        <Section title={<><CreditCard className="size-4" />{t("By payment method")}</>}>
          <BarList totalCents={total(s.byMethod)} items={s.byMethod.map((g) => ({ key: g.name, amountCents: g.monthlyCents, color: BLUE, label: <span><span translate="no">{methodLabel(g.name)}</span> {count(g.count)}</span>, onClick: () => onFilter({ method: g.name }) }))} /></Section>
        {s.byPayer.length > 1 && <Section title={<><Users className="size-4" />{t("Who pays this year")}</>}>
          <BarList totalCents={total(s.byPayer)} items={s.byPayer.map((g) => ({ key: g.name, amountCents: g.monthlyCents, color: BLUE, label: <span><span translate="no">{g.name}</span> {count(g.count)}</span> }))} /></Section>}
      </div>
    </div>
  </div>;
}
