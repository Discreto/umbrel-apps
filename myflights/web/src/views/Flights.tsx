/** Upcoming flights (soonest first) or past ones (newest first), and Add a flight. */
import { History, Plane, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { AddFlight } from "@/components/add-flight";
import { FlightCard } from "@/components/flight-bits";
import { EmptyState, Loading, Notice, PageHeader } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { api, errorText } from "@/lib/api";
import { listFlights, type Flight } from "@/lib/flights";
import { plural, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";

export default function Flights({ past = false }: { past?: boolean }) {
  const { go } = useNav();
  const [list, setList] = useState<Flight[] | null>(null);
  const [keySet, setKeySet] = useState<boolean | null>(null);
  const [adding, setAdding] = useState(() => location.hash.includes("add"));
  const load = () => listFlights(past ? "past" : "upcoming").then(setList, (e) => { notify(errorText(e), true); setList([]); });
  useEffect(() => {
    void load();
    api<{ keySet: boolean }>("GET", "/api/settings/flights").then((s) => setKeySet(s.keySet), () => setKeySet(false));
    window.addEventListener("flights-changed", load);
    return () => window.removeEventListener("flights-changed", load);
  }, [past]); // eslint-disable-line react-hooks/exhaustive-deps

  return <>
    <PageHeader title={t("Flights")} description={list ? plural(list.length, "{n} flight", "{n} flights") : undefined}
      action={<>
        <div className="segmented" role="group" aria-label={t("Flights")}>
          <button type="button" aria-pressed={!past} onClick={() => go("flights")}>{t("Upcoming")}</button>
          <button type="button" aria-pressed={past} onClick={() => go("past")}>{t("Past")}</button>
        </div>
        {!past && <Button onClick={() => setAdding(true)}><Plus />{t("Add a flight")}</Button>}
      </>} />
    {!past && keySet === false && <Notice tone="info" className="mb-4" title={t("Get delays and gate changes automatically")}
      action={<Button size="sm" variant="outline" onClick={() => go("settings")}>{t("Open Settings")}</Button>}>
      {t("Add your free RapidAPI key for AeroDataBox in Settings → Flight data. Then flights are looked up by number and checked for changes.")}</Notice>}
    {!list ? <Loading /> : !list.length ? (past
      ? <EmptyState icon={History} title={t("No past flights yet")}>{t("Flights move here a day after they land.")}</EmptyState>
      : <EmptyState icon={Plane} title={t("No flights planned")} action={<Button onClick={() => setAdding(true)}><Plus />{t("Add a flight")}</Button>}>
        {t("Add a flight by its number, from a booking e-mail or PDF, or by hand.")}</EmptyState>)
      : <div className="grid gap-3 xl:grid-cols-2">{list.map((f) => <FlightCard key={f.id} f={f} />)}</div>}
    {adding && keySet !== null && <AddFlight keySet={keySet} onClose={() => setAdding(false)} />}
  </>;
}
