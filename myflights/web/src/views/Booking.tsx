/** One booking that isn't a flight: when and where it starts and ends, its code and notes, its trip, reminders. */
import { Bell, BellOff, Check, ExternalLink, Mail, Pencil, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { BookingForm } from "@/components/booking-form";
import { ItemExpenses } from "@/components/expenses";
import { EmailSource } from "@/components/email-source";
import { ConfirmButton, Field, FormGrid, Loading, Notice, PageHeader, Section } from "@/components/kit/blocks";
import { Flag } from "@/components/kit/flag";
import { KindIcon, MoveToTrip } from "@/components/trip-bits";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { api, errorText } from "@/lib/api";
import { useCrumbs } from "@/lib/crumbs";
import { clock, flightsChanged } from "@/lib/flights";
import { regionName, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";
import { dayHeading, KIND, localDay, moves, tripName, zoneLabel, type Booking, type Moment, type Trip } from "@/lib/trips";

/** OpenStreetMap's search for a place (opened only when the person clicks). */
const mapUrl = (m: Moment) => `https://www.openstreetmap.org/search?query=${encodeURIComponent([m.place, m.address, m.city, m.country && regionName(m.country)].filter(Boolean).join(", "))}`;

function Side({ label, m, title }: { label: string; m: Moment; title?: string }) {
  const where = [m.place, m.address, m.city].filter(Boolean);
  return <div className="flex min-w-0 flex-col gap-1.5">
    <div className="text-xs font-medium text-muted-foreground uppercase">{label}</div>
    <div className="text-3xl font-medium tabular-nums">{clock(m.at, m.offset)}</div>
    <div className="text-sm">{dayHeading(localDay(m.at, m.offset), true)} <span className="text-muted-foreground">· {m.tz.replace(/_/g, " ")} ({zoneLabel(m.tz, new Date(m.at))})</span></div>
    {(where.length > 0 || title) && <div className="flex items-start gap-1.5 text-sm text-muted-foreground">
      {m.country && <Flag code={m.country} name={regionName(m.country)} size="sm" className="mt-1" />}
      <span translate="no">{where.length ? where.join(", ") : title}</span>
    </div>}
    {(where.length > 0 || title) && <a className="flex items-center gap-1 text-sm underline underline-offset-2" href={mapUrl(where.length ? m : { ...m, place: title ?? "" })} target="_blank" rel="noopener noreferrer"><ExternalLink className="size-3.5" />{t("Show on map")}</a>}
  </div>;
}

export default function BookingView({ id }: { id: string }) {
  const { go } = useNav();
  const [b, setB] = useState<Booking | null>(null);
  const [trip, setTrip] = useState<Trip | undefined>();
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState(false), [source, setSource] = useState(false);
  const show = (x: Booking) => { setB(x); setNote(x.note); };
  const load = () => api<{ booking: Booking }>("GET", `/api/bookings/${encodeURIComponent(id)}`).then((r) => show(r.booking), () => go("trips"));
  useEffect(() => { void load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useCrumbs(b ? [...(trip ? [{ label: <span translate={trip.name ? undefined : "no"}>{tripName(trip)}</span>, onClick: () => go(`trip/${trip.id}`) }] : []), { label: <span translate="no">{b.title}</span> }] : undefined, [b?.id, b?.title, trip?.id, trip?.name]);
  if (!b) return <Loading />;

  const m = KIND[b.kind];
  const patch = async (body: Record<string, unknown>) => {
    try { show((await api<{ booking: Booking }>("PATCH", `/api/bookings/${encodeURIComponent(b.id)}`, body)).booking); notify(t("Saved")); flightsChanged(); } catch (e) { notify(errorText(e), true); }
  };
  return <>
    <PageHeader title={<span className="flex flex-wrap items-center gap-3"><KindIcon kind={b.kind} className="size-9" /><span translate="no">{b.title}</span></span>}
      description={<>{t(m.label)}{b.provider ? <> · <span translate="no">{b.provider}</span></> : null}</>}
      action={<div className="flex flex-wrap gap-2 sm:justify-end">
        <Button variant="outline" aria-pressed={b.notify} onClick={() => void patch({ notify: !b.notify })} title={b.notify ? t("Reminder on") : t("Reminder off")}
          className={b.notify ? "border-positive/40 bg-positive/10 text-positive hover:bg-positive/15 hover:text-positive" : "text-muted-foreground"}>{b.notify ? <Bell /> : <BellOff />}{b.notify ? t("Reminder on") : t("Reminder off")}</Button>
        <Button variant="outline" onClick={() => setEditing(true)}><Pencil />{t("Edit")}</Button>
      </div>} />
    <div className="flex flex-col gap-4">
      {b.needsConfirm && <Notice tone="warn" title={t("Confirm details")}>
        <p>{t("This booking was read from an e-mail and its date, time or time zone was a guess. Check them.")}</p>
        <div className="mt-2.5 flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setEditing(true)}><Pencil />{t("Edit")}</Button>
          <Button size="sm" variant="outline" onClick={() => void patch({ confirmed: true })}><Check />{t("Details are right")}</Button>
        </div>
      </Notice>}
      <Card><CardContent>
        <div className="grid gap-6 md:grid-cols-2">
          <Side label={t(m.start)} m={b.start} title={moves(b.kind) ? undefined : b.title} />
          {b.end && <Side label={t(m.end)} m={b.end} />}
        </div>
      </CardContent></Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={t("Booking")} contentClassName="flex flex-col gap-3">
          <dl className="grid grid-cols-2 gap-2">
            {([[t("Confirmation code"), b.ref], [t(m.details), b.details]] as [string, string][]).map(([k, v]) => <div key={k} className="rounded-lg bg-container-inset px-2.5 py-2">
              <dt className="text-xs text-muted-foreground">{k}</dt><dd className="truncate text-base font-medium" translate="no">{v || "–"}</dd></div>)}
          </dl>
          <FormGrid className="sm:grid-cols-1 lg:grid-cols-1">
            <Field label={t("Notes")}><Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} /></Field>
          </FormGrid>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" disabled={note.trim() === b.note} onClick={() => void patch({ note: note.trim() })}>{t("Save")}</Button>
              {b.sourceEmail && <Button variant="outline" onClick={() => setSource(true)}><Mail />{t("Source e-mail")}</Button>}
            </div>
            <ConfirmButton confirmText={t("Delete this booking?")} onConfirm={async () => {
              try { await api("DELETE", `/api/bookings/${encodeURIComponent(b.id)}`); notify(t("Booking deleted")); flightsChanged(); go("trips"); } catch (e) { notify(errorText(e), true); }
            }}><Trash2 />{t("Delete booking")}</ConfirmButton>
          </div>
        </Section>
        {b.tripId && <ItemExpenses type="bookings" id={b.id} tripId={b.tripId} kind={b.kind} />}
        <MoveToTrip type="bookings" id={b.id} tripId={b.tripId} onMoved={() => void load()} onTrip={setTrip} />
      </div>
    </div>
    {source && b.sourceEmail && <EmailSource id={b.sourceEmail} onClose={() => setSource(false)} />}
    {editing && <BookingForm booking={b} onClose={() => setEditing(false)} onSaved={(x) => { show(x); setEditing(false); }} />}
  </>;
}
