/** Add or edit a booking that isn't a flight: hotel, car rental, train, bus, ferry, restaurant, activity or other. */
import { Loader2 } from "lucide-react";
import { useMemo, useState } from "react";
import { ErrorText, Field, FormGrid, FormPanel } from "@/components/kit/blocks";
import { FLAG_SVGS } from "@/components/kit/flags";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { api, errorText } from "@/lib/api";
import { flightsChanged } from "@/lib/flights";
import { locale, regionName, t } from "@/lib/i18n";
import { notify } from "@/lib/toast";
import { deviceZone, KIND, KINDS, localDay, moves, zoneLabel, zones, type Booking, type Kind } from "@/lib/trips";
import { cn } from "@/lib/utils";

const today = () => new Date().toISOString().slice(0, 10);
const plusDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);
const clockAt = (ms: number, offset: number | null) => new Date(ms + (offset ?? 0) * 60_000).toISOString().slice(11, 16);

/** The kinds as a row of icon buttons (a new booking only). */
function KindPicker({ value, onChange }: { value: Kind; onChange: (k: Kind) => void }) {
  return <div className="grid grid-cols-4 gap-2 sm:grid-cols-8" role="radiogroup" aria-label={t("Kind of booking")}>
    {KINDS.map((k) => { const I = KIND[k].icon; return <button key={k} type="button" role="radio" aria-checked={value === k} onClick={() => onChange(k)}
      className={cn("flex flex-col items-center gap-1 rounded-lg border px-1 py-2 text-xs font-medium whitespace-nowrap transition-colors", value === k ? "border-primary bg-primary/5 text-foreground" : "border-border text-muted-foreground hover:bg-accent")}>
      <I className="size-4" />{t(KIND[k].short ?? KIND[k].label)}</button>; })}
  </div>;
}

export function ZoneSelect({ value, onChange, date }: { value: string; onChange: (tz: string) => void; date: string }) {
  const list = useMemo(() => { const z = zones(); return z.includes(value) ? z : [value, ...z]; }, [value]);
  const at = new Date(`${date || today()}T12:00:00Z`);
  return <NativeSelect value={value} onChange={(e) => onChange(e.target.value)}>
    {list.map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")} ({zoneLabel(z, at)})</option>)}
  </NativeSelect>;
}

function CountrySelect({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const list = useMemo(() => Object.keys(FLAG_SVGS).filter((c) => /^[A-Z]{2}$/.test(c)).map((c) => ({ c, n: regionName(c) })).sort((a, b) => a.n.localeCompare(b.n, locale())), []);
  return <NativeSelect value={value} onChange={(e) => onChange(e.target.value)}>
    <option value="">–</option>
    {list.map(({ c, n }) => <option key={c} value={c}>{n}</option>)}
  </NativeSelect>;
}

export function BookingForm({ booking, kind: firstKind = "hotel", tripId, zone, date, onClose, onSaved }:
  { booking?: Booking; kind?: Kind; tripId?: string; zone?: string; date?: string; onClose: () => void; onSaved: (b: Booking) => void }) {
  const b = booking;
  const [kind, setKind] = useState<Kind>(b?.kind ?? firstKind);
  const start0 = date || today();
  const [f, setF] = useState(() => ({
    title: b?.title ?? "", provider: b?.provider ?? "", ref: b?.ref ?? "", details: b?.details ?? "", note: b?.note ?? "",
    startDate: b ? localDay(b.start.at, b.start.offset) : start0, startTime: b ? clockAt(b.start.at, b.start.offset) : KIND[firstKind].times[0],
    place: b?.start.place ?? "", address: b?.start.address ?? "", city: b?.start.city ?? "", country: b?.start.country ?? "",
    endDate: b ? (b.end ? localDay(b.end.at, b.end.offset) : "") : firstKind === "hotel" ? plusDays(start0, 1) : moves(firstKind) ? start0 : "",
    endTime: b?.end ? clockAt(b.end.at, b.end.offset) : KIND[firstKind].times[1],
    endPlace: b?.end?.place ?? "", tz: b?.start.tz ?? zone ?? deviceZone(), endTz: b?.end?.tz ?? b?.start.tz ?? zone ?? deviceZone(),
  }));
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const pickKind = (k: Kind) => {
    setKind(k);
    setF((x) => ({ ...x, startTime: KIND[k].times[0] || x.startTime, endTime: KIND[k].times[1],
      endDate: k === "hotel" ? plusDays(x.startDate, 1) : moves(k) ? x.startDate : "" }));
  };
  const m = KIND[kind], move = moves(kind);

  const save = async () => {
    setBusy(true); setError("");
    const body = {
      kind, title: f.title.trim(), provider: f.provider.trim(), ref: f.ref.trim(), details: f.details.trim(), note: f.note.trim(),
      start: { date: f.startDate, time: f.startTime, tz: f.tz, place: move ? f.place.trim() : "", address: f.address.trim(), city: f.city.trim(), country: f.country },
      end: f.endDate ? { date: f.endDate, time: f.endTime || f.startTime, tz: move ? f.endTz : f.tz, place: move ? f.endPlace.trim() : "" } : null,
    };
    try {
      const r = b ? await api<{ booking: Booking }>("PUT", `/api/bookings/${encodeURIComponent(b.id)}`, body)
        : await api<{ booking: Booking }>("POST", "/api/bookings", { ...body, ...(tripId ? { tripId } : {}) });
      notify(b ? t("Saved") : t("Booking added")); flightsChanged(); onSaved(r.booking);
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };

  const Icon = m.icon;
  return <FormPanel wide title={<><Icon className="size-4" />{b ? t("Edit booking") : t("Add a booking")}</>} onClose={onClose}
    description={t("Times are local, in the time zone you pick.")}
    footer={<>
      <Button disabled={busy || !f.title.trim() || !f.startDate || !f.startTime} onClick={() => void save()}>{busy && <Loader2 className="animate-spin" />}{b ? t("Save") : t("Add")}</Button>
      <Button variant="ghost" onClick={onClose}>{t("Cancel")}</Button>
    </>}>
    {!b && <KindPicker value={kind} onChange={pickKind} />}
    <FormGrid>
      <Field label={t(m.title)}><Input value={f.title} onChange={set("title")} maxLength={120} /></Field>
      <Field label={t("Confirmation code")}><Input value={f.ref} onChange={set("ref")} maxLength={40} spellCheck={false} /></Field>
      {move ? <>
        <Field label={t(m.from!)}><Input value={f.place} onChange={set("place")} maxLength={120} /></Field>
        <Field label={t(m.to!)}><Input value={f.endPlace} onChange={set("endPlace")} maxLength={120} /></Field>
      </> : <>
        <Field label={t("Address")}><Input value={f.address} onChange={set("address")} maxLength={200} /></Field>
        <Field label={t("City")}><Input value={f.city} onChange={set("city")} maxLength={80} /></Field>
        <Field label={t("Country")}><CountrySelect value={f.country} onChange={(country) => setF({ ...f, country })} /></Field>
        <Field label={t("Time zone")}><ZoneSelect value={f.tz} onChange={(tz) => setF({ ...f, tz, endTz: tz })} date={f.startDate} /></Field>
      </>}
      <Field label={t(m.start)}><Input type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value, ...(kind === "hotel" && (!f.endDate || f.endDate <= e.target.value) ? { endDate: plusDays(e.target.value, 1) } : {}) })} /></Field>
      <Field label={t("Time")}><Input type="time" value={f.startTime} onChange={set("startTime")} /></Field>
      <Field label={t(m.end)} hint={kind === "hotel" || move ? undefined : t("Optional")}><Input type="date" value={f.endDate} onChange={set("endDate")} /></Field>
      <Field label={t("Time")}><Input type="time" value={f.endTime} onChange={set("endTime")} disabled={!f.endDate} /></Field>
      {move && <>
        <Field label={t("Time zone")}><ZoneSelect value={f.tz} onChange={(tz) => setF({ ...f, tz, endTz: f.endTz === f.tz ? tz : f.endTz })} date={f.startDate} /></Field>
        <Field label={t("Time zone at arrival")}><ZoneSelect value={f.endTz} onChange={(endTz) => setF({ ...f, endTz })} date={f.endDate || f.startDate} /></Field>
        <Field label={t("City")}><Input value={f.city} onChange={set("city")} maxLength={80} /></Field>
        <Field label={t("Country")}><CountrySelect value={f.country} onChange={(country) => setF({ ...f, country })} /></Field>
      </>}
      <Field label={t(m.details)}><Input value={f.details} onChange={set("details")} maxLength={300} /></Field>
      <Field label={t("Booked with")}><Input value={f.provider} onChange={set("provider")} maxLength={80} placeholder={kind === "hotel" ? "Booking.com" : ""} /></Field>
      <Field label={t("Notes")} className="sm:col-span-2"><Textarea rows={2} value={f.note} onChange={set("note")} maxLength={1000} /></Field>
    </FormGrid>
    <ErrorText msg={error} />
  </FormPanel>;
}
