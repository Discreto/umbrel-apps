/** Correct a flight itself: number, date, airports, local times and airline (e.g. an old booking added on the wrong year). */
import { Loader2, Pencil } from "lucide-react";
import { useState } from "react";
import { ErrorText, Field, FormGrid, FormPanel } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { api, errorText } from "@/lib/api";
import { clock, flightsChanged, type Flight } from "@/lib/flights";
import { t } from "@/lib/i18n";
import { notify } from "@/lib/toast";

/** The local calendar day of a moment at an airport (YYYY-MM-DD). */
const localDay = (ms: number | null, offset: number | null) => (ms ? new Date(ms + (offset ?? 0) * 60_000).toISOString().slice(0, 10) : "");
/** This device's UTC offset on a date, in minutes: only used for a new airport that can't be looked up. */
const deviceOffset = (date: string) => -new Date(`${date}T12:00:00`).getTimezoneOffset();

export function EditFlight({ flight, onClose, onSaved }: { flight: Flight; onClose: () => void; onSaved: (f: Flight) => void }) {
  const [f, setF] = useState({
    number: flight.number, date: flight.date, from: flight.dep.iata, to: flight.arr.iata,
    departs: flight.dep.scheduled ? clock(flight.dep.scheduled, flight.dep.offset) : "", arrives: flight.arr.scheduled ? clock(flight.arr.scheduled, flight.arr.offset) : "",
    nextDay: !!flight.arr.scheduled && localDay(flight.arr.scheduled, flight.arr.offset) > localDay(flight.dep.scheduled, flight.dep.offset), airline: flight.airline,
  });
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    setBusy(true); setError("");
    const from = f.from.trim().toUpperCase(), to = f.to.trim().toUpperCase();
    try {
      const r = await api<{ flight: Flight }>("PUT", `/api/flights/${encodeURIComponent(flight.id)}/details`, {
        number: f.number, date: f.date, from, to, departs: f.departs, arrives: f.arrives, arrivesNextDay: f.nextDay, airline: f.airline.trim(),
        ...(from !== flight.dep.iata ? { depOffset: deviceOffset(f.date) } : {}), ...(to !== flight.arr.iata ? { arrOffset: deviceOffset(f.date) } : {}),
      });
      notify(t("Saved")); flightsChanged(); onSaved(r.flight);
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  return <FormPanel title={<><Pencil className="size-4" />{t("Edit flight")}</>} onClose={onClose}
    description={t("Times are local at each airport. If AeroDataBox knows the flight on the new date, its details are filled in and it keeps being checked for changes. If not (for example, a flight from years ago), the times you enter are kept.")}
    footer={<>
      <Button disabled={busy || !f.number || !f.date || !f.from || !f.to || !f.departs || !f.arrives} onClick={() => void save()}>{busy && <Loader2 className="animate-spin" />}{t("Save")}</Button>
      <Button variant="ghost" onClick={onClose}>{t("Cancel")}</Button>
    </>}>
    <FormGrid>
      <Field label={t("Flight number")}><Input value={f.number} onChange={set("number")} maxLength={12} spellCheck={false} autoCapitalize="characters" /></Field>
      <Field label={t("Date of departure")}><Input type="date" value={f.date} onChange={set("date")} /></Field>
      <Field label={t("From (airport code)")}><Input value={f.from} onChange={set("from")} maxLength={3} spellCheck={false} autoCapitalize="characters" /></Field>
      <Field label={t("To (airport code)")}><Input value={f.to} onChange={set("to")} maxLength={3} spellCheck={false} autoCapitalize="characters" /></Field>
      <Field label={t("Departs")}><Input type="time" value={f.departs} onChange={set("departs")} /></Field>
      <Field label={t("Arrives")}><Input type="time" value={f.arrives} onChange={set("arrives")} /></Field>
      <Field label={t("Airline (optional)")} className="sm:col-span-2"><Input value={f.airline} onChange={set("airline")} maxLength={80} /></Field>
    </FormGrid>
    <label className="flex items-center gap-2 text-sm"><Checkbox checked={f.nextDay} onCheckedChange={(v) => setF({ ...f, nextDay: v === true })} />{t("Arrives the next day")}</label>
    <ErrorText msg={error} />
  </FormPanel>;
}
