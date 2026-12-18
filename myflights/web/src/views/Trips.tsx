/** Trips: upcoming ones (soonest first) or past ones (newest first), and Add (a flight or any other booking). */
import { History, Luggage } from "lucide-react";
import { useEffect, useState } from "react";
import { AddFlight } from "@/components/add-flight";
import { BookingForm } from "@/components/booking-form";
import { AddMenu, TripCard } from "@/components/trip-bits";
import { EmptyState, Loading, PageHeader } from "@/components/kit/blocks";
import { api, errorText } from "@/lib/api";
import { plural, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";
import { listTrips, type Kind, type Trip } from "@/lib/trips";

export default function Trips({ past = false }: { past?: boolean }) {
  const { go } = useNav();
  const [list, setList] = useState<Trip[] | null>(null);
  const [keySet, setKeySet] = useState<boolean | null>(null);
  const [adding, setAdding] = useState<Kind | "flight" | null>(null);
  const load = () => listTrips(past ? "past" : "upcoming").then(setList, (e) => { notify(errorText(e), true); setList([]); });
  useEffect(() => {
    void load();
    api<{ keySet: boolean }>("GET", "/api/settings/flights").then((s) => setKeySet(s.keySet), () => setKeySet(false));
    window.addEventListener("flights-changed", load);
    return () => window.removeEventListener("flights-changed", load);
  }, [past]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = <AddMenu onFlight={() => setAdding("flight")} onBooking={(k) => setAdding(k)} />;
  return <>
    <PageHeader title={t("Trips")} description={list ? plural(list.length, past ? "{n} past trip" : "{n} trip planned", past ? "{n} past trips" : "{n} trips planned") : undefined}
      action={<>
        <div className="segmented" role="group" aria-label={t("Trips")}>
          <button type="button" aria-pressed={!past} onClick={() => go("trips")}>{t("Planned")}</button>
          <button type="button" aria-pressed={past} onClick={() => go("past-trips")}>{t("Past")}</button>
        </div>
        {add}
      </>} />
    {!list ? <Loading /> : !list.length ? (past
      ? <EmptyState icon={History} title={t("No past trips yet")}>{t("Trips move here a day after they end.")}</EmptyState>
      : <EmptyState icon={Luggage} title={t("No trips planned")} action={add}>
        {t("Add a flight, hotel, car, train or anything else you booked, or forward the booking e-mail. Bookings close in time and place become one trip.")}</EmptyState>)
      : <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">{list.map((trip) => <TripCard key={trip.id} trip={trip} />)}</div>}
    {adding === "flight" && keySet !== null && <AddFlight keySet={keySet} onClose={() => setAdding(null)} />}
    {adding && adding !== "flight" && <BookingForm kind={adding} onClose={() => setAdding(null)} onSaved={(b) => { setAdding(null); go(`booking/${b.id}`); }} />}
  </>;
}
