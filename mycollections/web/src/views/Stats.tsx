/** How the collections add up: items and spending per collection and per year, and how you got them. */
import { useEffect, useState } from "react";
import { Loading, PageHeader, Section, Stat } from "@/components/kit/blocks";
import { api } from "@/lib/api";
import { euros } from "@/lib/collections";
import { t } from "@/lib/i18n";

interface Stats { owned: number; wished: number; spentCents: number; photos: number; perCollection: { id: string; name: string; owned: number; spentCents: number }[]; perYear: { year: string; owned: number; spentCents: number }[]; how: { how: string; n: number }[] }

function Bars({ rows }: { rows: { key: string; label: string; value: number; extra?: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return <div className="flex flex-col gap-2.5">{rows.map((r) => <div key={r.key} className="grid grid-cols-[minmax(6rem,12rem)_1fr_auto] items-center gap-3 text-sm">
    <span className="truncate" translate="no">{r.label}</span>
    <span className="h-2 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-amber-500" style={{ width: `${(r.value / max) * 100}%` }} /></span>
    <span className="text-right tabular-nums">{r.value}{r.extra ? <span className="ml-2 text-muted-foreground">{r.extra}</span> : null}</span>
  </div>)}</div>;
}

export default function StatsView() {
  const [s, setS] = useState<Stats | null>(null);
  useEffect(() => { api<Stats>("GET", "/api/stats").then(setS, () => {}); }, []);
  if (!s) return <Loading />;
  const how = (h: string) => (h ? t(h[0]!.toUpperCase() + h.slice(1)) : t("Not set"));
  return <>
    <PageHeader title={t("Statistics")} description={t("How your collections add up.")} />
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Stat dark label={t("Items")} value={s.owned} /><Stat label={t("On the wishlist")} value={s.wished} />
        <Stat label={t("Spent")} value={euros(s.spentCents) || "€ 0"} /><Stat label={t("Photos")} value={s.photos} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={t("Per collection")}><Bars rows={s.perCollection.map((c) => ({ key: c.id, label: c.name, value: c.owned, extra: c.spentCents ? euros(c.spentCents) : "" }))} /></Section>
        <Section title={t("How you got them")}><Bars rows={s.how.map((h) => ({ key: h.how || "-", label: how(h.how), value: h.n }))} /></Section>
      </div>
      {s.perYear.length > 0 && <Section title={t("Per year")} description={t("By the date you got each item.")}><Bars rows={s.perYear.map((y) => ({ key: y.year, label: y.year, value: y.owned, extra: y.spentCents ? euros(y.spentCents) : "" }))} /></Section>}
    </div>
  </>;
}
