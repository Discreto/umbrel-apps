/** One flight: both airports with terminal, gate, check-in and belt, the times, the route, what changed, and your notes. */
import { Bell, BellOff, CalendarPlus, Check, Clock, Loader2, Mail, Pencil, Plane, RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { EditFlight } from "@/components/edit-flight";
import { EmailSource } from "@/components/email-source";
import { ItemExpenses } from "@/components/expenses";
import { Side, StatusPill } from "@/components/flight-bits";
import { MoveToTrip } from "@/components/trip-bits";
import { ConfirmButton, ErrorText, Field, FormGrid, Loading, Notice, PageHeader, Section } from "@/components/kit/blocks";
import { Flag } from "@/components/kit/flag";
import { RouteMap } from "@/components/route-map";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api, errorText } from "@/lib/api";
import { useCrumbs } from "@/lib/crumbs";
import { clock, dayAt, duration, flightsChanged, when, type Flight, type FlightEvent, type Place } from "@/lib/flights";
import { fmtDate } from "@/lib/format";
import { locale, regionName, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";
import { tripName, type Trip } from "@/lib/trips";

function eventText(e: FlightEvent, f: Flight): string {
  const d = e.detail;
  switch (e.kind) {
    case "delay": return Number(d.minutes) > 0 ? t("Delayed {n} min: leaves {x}", { n: Number(d.minutes), x: clock(Number(d.time), f.dep.offset) }) : t("Back on time: leaves {x}", { x: clock(Number(d.time), f.dep.offset) });
    case "status": return d.to === "Diverted" ? t("Diverted") : t("Cancelled");
    case "gate": return d.from ? t("Gate changed from {a} to {b}", { a: String(d.from), b: String(d.to) }) : t("Gate {x}", { x: String(d.to) });
    case "terminal": return t("Terminal changed from {a} to {b}", { a: String(d.from), b: String(d.to) });
    case "baggage": return t("Baggage on belt {x}", { x: String(d.belt) });
    case "departed": return t("Departed at {x}", { x: clock(Number(d.time), f.dep.offset) });
    case "arrived": return t("Landed at {x}", { x: clock(Number(d.time), f.arr.offset) });
    case "reminder": return t("Day-before reminder sent");
    default: return e.kind;
  }
}

const icsStamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
/** Google Calendar's "new event" page with this flight filled in (nothing is sent until you save it there). */
function googleEventUrl(f: Flight): string {
  const dep = when(f.dep), arr = when(f.arr);
  const day = f.date.replace(/-/g, "");
  const dates = dep ? `${icsStamp(dep)}/${icsStamp(arr && arr > dep ? arr : dep)}`
    : `${day}/${new Date(Date.parse(`${f.date}T00:00:00Z`) + 86400e3).toISOString().slice(0, 10).replace(/-/g, "")}`;
  const side = (p: Place, k: "dep" | "arr") => [`${k === "dep" ? t("Departure") : t("Arrival")}: ${p.iata} ${clock(when(p), p.offset)}`, p.terminal && `${t("Terminal")} ${p.terminal}`, p.gate && `${t("Gate")} ${p.gate}`].filter(Boolean).join(", ");
  const q = new URLSearchParams({
    action: "TEMPLATE",
    text: `✈ ${f.number} ${f.dep.city || f.dep.iata} → ${f.arr.city || f.arr.iata}`,
    dates,
    details: [[f.airline, f.number].filter(Boolean).join(" "), side(f.dep, "dep"), side(f.arr, "arr")].join("\n"),
    location: f.dep.name ? `${f.dep.name}${f.dep.iata ? ` (${f.dep.iata})` : ""}` : f.dep.iata,
  });
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}

function Airport({ p, kind }: { p: Place; kind: "dep" | "arr" }) {
  const rows: [string, string][] = [
    [t("Terminal"), p.terminal], [t("Gate"), p.gate],
    ...(kind === "dep" ? [[t("Check-in"), p.checkIn ?? ""] as [string, string]] : [[t("Baggage belt"), p.baggage ?? ""] as [string, string]]),
  ];
  return <div className="flex flex-col gap-3">
    <div className="text-xs font-medium text-muted-foreground uppercase">{kind === "dep" ? t("Departure") : t("Arrival")}</div>
    <Side p={p} big />
    <div className="text-sm text-muted-foreground"><span translate="no">{p.name}</span>{p.country && <> · <Flag code={p.country} name={regionName(p.country)} size="sm" className="inline-block align-[-2px]" /> {regionName(p.country)}</>}</div>
    <dl className="grid grid-cols-3 gap-2">{rows.map(([k, v]) => <div key={k} className="rounded-lg bg-container-inset px-2.5 py-2">
      <dt className="text-xs text-muted-foreground">{k}</dt><dd className="text-lg font-medium" translate="no">{v || "–"}</dd></div>)}</dl>
    <div className="text-xs text-muted-foreground">{t("Scheduled {x}", { x: `${dayAt(p.scheduled, p.offset)} ${clock(p.scheduled, p.offset)}` })}
      {p.actual ? ` · ${kind === "dep" ? t("took off {x}", { x: clock(p.actual, p.offset) }) : t("landed {x}", { x: clock(p.actual, p.offset) })}` : ""}</div>
  </div>;
}

export default function FlightView({ id }: { id: string }) {
  const { go } = useNav();
  const [f, setF] = useState<Flight | null>(null);
  const [notes, setNotes] = useState({ seat: "", bookingRef: "", note: "" });
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [editing, setEditing] = useState(false), [source, setSource] = useState(false);
  const show = (x: Flight) => { setF(x); setNotes({ seat: x.seat, bookingRef: x.bookingRef, note: x.note }); };
  useEffect(() => { api<{ flight: Flight }>("GET", `/api/flights/${encodeURIComponent(id)}`).then((r) => show(r.flight), () => go("flights")); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [trip, setTrip] = useState<Trip | undefined>();
  useCrumbs(f ? [...(trip ? [{ label: <span translate={trip.name ? undefined : "no"}>{tripName(trip)}</span>, onClick: () => go(`trip/${trip.id}`) }] : f.over ? [{ label: t("Past flights"), onClick: () => go("past") }] : []), { label: <span translate="no">{f.number}</span> }] : undefined, [f?.id, f?.over, trip?.id, trip?.name]);
  if (!f) return <Loading />;

  const refresh = async () => {
    setBusy(true); setError("");
    try { const r = await api<{ changes: number; flight: Flight }>("POST", `/api/flights/${encodeURIComponent(f.id)}/refresh`); show(r.flight); notify(r.changes ? t("Updated") : t("No changes")); flightsChanged(); }
    catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  const patch = async (body: Record<string, unknown>) => {
    try { show((await api<{ flight: Flight }>("PATCH", `/api/flights/${encodeURIComponent(f.id)}`, body)).flight); notify(t("Saved")); } catch (e) { notify(errorText(e), true); }
  };
  const dep = when(f.dep), arr = when(f.arr);
  return <>
    <PageHeader title={<span className="flex flex-wrap items-center gap-3"><span translate="no">{f.number}</span><StatusPill f={f} className="text-sm" /></span>}
      description={<span translate="no">{[f.airline, dayAt(f.dep.scheduled, f.dep.offset, true), f.aircraft].filter(Boolean).join(" · ")}</span>}
      action={<div className="flex flex-wrap gap-2 sm:justify-end">
        <Button variant="outline" asChild><a href={googleEventUrl(f)} target="_blank" rel="noopener noreferrer"><CalendarPlus />{t("Add to Google Calendar")}</a></Button>
        <Button variant="outline" aria-pressed={f.notify} onClick={() => void patch({ notify: !f.notify })} title={f.notify ? t("Notifications on") : t("Notifications off")}
          className={f.notify ? "border-positive/40 bg-positive/10 text-positive hover:bg-positive/15 hover:text-positive" : "text-muted-foreground"}>{f.notify ? <Bell /> : <BellOff />}{f.notify ? t("Notifications on") : t("Notifications off")}</Button>
        {f.source !== "manual" && <Button variant="outline" disabled={busy} onClick={() => void refresh()}>{busy ? <Loader2 className="animate-spin" /> : <RefreshCw />}{t("Check now")}</Button>}
      </div>} />
    <ErrorText msg={error || f.lastError} />
    <div className="flex flex-col gap-4">
      {f.needsConfirm && <Notice tone="warn" title={t("Confirm details")}>
        <p>{t("This flight came from an e-mail and AeroDataBox couldn't confirm it. Check the date, airports and times.")}</p>
        <div className="mt-2.5 flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setEditing(true)}><Pencil />{t("Edit flight")}</Button>
          <Button size="sm" variant="outline" onClick={() => void patch({ confirmed: true }).then(flightsChanged)}><Check />{t("Details are right")}</Button>
        </div>
      </Notice>}
      <Card><CardContent>
        <div className="grid gap-6 md:grid-cols-[1fr_auto_1fr] md:items-start">
          <Airport p={f.dep} kind="dep" />
          <div className="flex flex-row items-center justify-center gap-2 text-sm text-muted-foreground md:flex-col md:pt-10">
            <Plane className="size-5" />{dep && arr && <span className="whitespace-nowrap">{duration(arr - dep)}</span>}
            {f.distanceKm && <span className="whitespace-nowrap">{f.distanceKm.toLocaleString(locale())} km</span>}
          </div>
          <Airport p={f.arr} kind="arr" />
        </div>
        <div className="mt-5"><RouteMap f={f} /></div>
      </CardContent></Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={<><Clock className="size-4" />{t("What changed")}</>} description={f.source === "manual" ? t("Added by hand: not checked for changes.") : f.checkedAt ? t("Last checked {x}", { x: fmtDate(f.checkedAt) }) + (f.nextCheck ? ` · ${t("next check {x}", { x: fmtDate(f.nextCheck) })}` : "") : t("Not checked yet.")}>
          {f.events?.length ? <ol className="flex flex-col gap-2.5">{f.events.map((e, i) => <li key={i} className="flex gap-3 text-sm">
            <span className="w-28 shrink-0 text-xs text-muted-foreground tabular-nums">{fmtDate(e.at)}</span><span>{eventText(e, f)}</span></li>)}</ol>
            : <p className="text-sm text-muted-foreground">{t("Nothing yet. Delays, gate changes and cancellations show here.")}</p>}
        </Section>
        <Section title={t("Your details")} contentClassName="flex flex-col gap-3">
          <FormGrid className="sm:grid-cols-2 lg:grid-cols-2">
            <Field label={t("Seat")}><Input value={notes.seat} onChange={(e) => setNotes({ ...notes, seat: e.target.value })} maxLength={10} /></Field>
            <Field label={t("Booking reference")}><Input value={notes.bookingRef} onChange={(e) => setNotes({ ...notes, bookingRef: e.target.value })} maxLength={20} spellCheck={false} /></Field>
            <Field label={t("Notes")} className="sm:col-span-2"><Textarea rows={3} value={notes.note} onChange={(e) => setNotes({ ...notes, note: e.target.value })} maxLength={1000} /></Field>
          </FormGrid>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => void patch({ seat: notes.seat.trim(), bookingRef: notes.bookingRef.trim(), note: notes.note.trim() })}>{t("Save")}</Button>
              <Button variant="outline" onClick={() => setEditing(true)}><Pencil />{t("Edit flight")}</Button>
              {f.sourceEmail && <Button variant="outline" onClick={() => setSource(true)}><Mail />{t("Source e-mail")}</Button>}
            </div>
            <ConfirmButton confirmText={t("Delete this flight?")} onConfirm={async () => {
              try { await api("DELETE", `/api/flights/${encodeURIComponent(f.id)}`); notify(t("Flight deleted")); flightsChanged(); go(trip ? `trip/${trip.id}` : f.over ? "past" : "flights"); } catch (e) { notify(errorText(e), true); }
            }}><Trash2 />{t("Delete flight")}</ConfirmButton>
          </div>
        </Section>
        {f.tripId && <ItemExpenses type="flights" id={f.id} tripId={f.tripId} kind="flight" />}
        <MoveToTrip type="flights" id={f.id} tripId={f.tripId} onTrip={setTrip}
          onMoved={() => void api<{ flight: Flight }>("GET", `/api/flights/${encodeURIComponent(f.id)}`).then((r) => show(r.flight))} />
      </div>
    </div>
    {source && f.sourceEmail && <EmailSource id={f.sourceEmail} onClose={() => setSource(false)} />}
    {editing && <EditFlight flight={f} onClose={() => setEditing(false)} onSaved={(x) => { show(x); setEditing(false); }} />}
  </>;
}
