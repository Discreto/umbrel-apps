/** Add a flight: by number and date (looked up at AeroDataBox), from a booking PDF or e-mail text, or by hand. */
import { FileText, Loader2, Plane, Search } from "lucide-react";
import { useRef, useState } from "react";
import { ErrorText, Field, FormGrid, FormPanel } from "@/components/kit/blocks";
import { Flag } from "@/components/kit/flag";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api, errorText, request } from "@/lib/api";
import { clock, dayAt, flightsChanged, type Flight, type Leg } from "@/lib/flights";
import { regionName, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";

type Tab = "number" | "document" | "manual";
const today = () => new Date().toISOString().slice(0, 10);
/** This device's UTC offset on a date, in minutes (a sensible default for flights added by hand). */
const localOffset = (date: string) => -new Date(`${date || today()}T12:00:00`).getTimezoneOffset();

/** tripId: add it to that trip (from a trip's page); without, the flight finds its trip by date and place. */
export function AddFlight({ onClose, keySet, tripId, date }: { onClose: () => void; keySet: boolean; tripId?: string; date?: string }) {
  const { go } = useNav();
  const [tab, setTab] = useState<Tab>(keySet ? "number" : "manual");
  const [f, setF] = useState({ number: "", date: date || today(), seat: "", bookingRef: "" });
  const [legs, setLegs] = useState<Leg[] | null>(null);
  const [busy, setBusy] = useState(""), [error, setError] = useState("");
  const done = (flight: Flight) => { notify(t("Flight added")); flightsChanged(); onClose(); go(`flight/${flight.id}`); };

  const lookup = async (number = f.number, date = f.date) => {
    setError(""); setLegs(null); setBusy("lookup");
    try {
      const r = await api<{ legs: Leg[] }>("POST", "/api/flights/lookup", { number, date });
      setLegs(r.legs);
      if (!r.legs.length) setError(t("AeroDataBox doesn't know this flight on that date. Check the number and date, or add it by hand."));
    } catch (e) { setError(errorText(e)); } finally { setBusy(""); }
  };
  const add = async (leg: Leg) => {
    setError(""); setBusy(`add-${leg.index}`);
    try { done((await api<{ flight: Flight }>("POST", "/api/flights", { number: f.number, date: f.date, from: leg.from.iata || undefined, seat: f.seat.trim(), bookingRef: f.bookingRef.trim(), ...(tripId ? { tripId } : {}) })).flight); }
    catch (e) { setError(errorText(e)); setBusy(""); }
  };

  return <FormPanel title={<><Plane className="size-4" />{t("Add a flight")}</>} onClose={onClose} wide
    footer={<Button variant="ghost" onClick={onClose}>{t("Close")}</Button>}>
    <div className="segmented self-start" role="group" aria-label={t("How")}>
      <button type="button" aria-pressed={tab === "number"} onClick={() => setTab("number")}>{t("By flight number")}</button>
      <button type="button" aria-pressed={tab === "document"} onClick={() => setTab("document")}>{t("From a booking")}</button>
      <button type="button" aria-pressed={tab === "manual"} onClick={() => setTab("manual")}>{t("By hand")}</button>
    </div>

    {tab === "number" && <>
      {!keySet && <p className="text-sm text-muted-foreground">{t("Looking flights up needs your RapidAPI key for AeroDataBox (Settings → Flight data). Without it, add the flight by hand.")}</p>}
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void lookup(); }}>
        <FormGrid>
          <Field label={t("Flight number")}><Input value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} placeholder="KL1693" maxLength={12} autoFocus autoCapitalize="characters" spellCheck={false} /></Field>
          <Field label={t("Date of departure")}><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
          <Field label={t("Seat (optional)")}><Input value={f.seat} onChange={(e) => setF({ ...f, seat: e.target.value })} maxLength={10} placeholder="12A" /></Field>
          <Field label={t("Booking reference (optional)")}><Input value={f.bookingRef} onChange={(e) => setF({ ...f, bookingRef: e.target.value })} maxLength={20} spellCheck={false} /></Field>
        </FormGrid>
        <div><Button type="submit" disabled={!keySet || !f.number.trim() || !f.date || busy !== ""}>{busy === "lookup" ? <Loader2 className="animate-spin" /> : <Search />}{t("Look up")}</Button></div>
      </form>
      {legs && legs.length > 0 && <div className="flex flex-col divide-y rounded-lg border">
        {legs.map((l) => <div key={l.index} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 font-medium">
              <Flag code={l.from.country} name={regionName(l.from.country)} size="sm" /><span translate="no">{l.from.iata}</span>
              <span className="tabular-nums">{clock(l.departs, l.depOffset)}</span><span className="text-muted-foreground">→</span>
              <Flag code={l.to.country} name={regionName(l.to.country)} size="sm" /><span translate="no">{l.to.iata}</span>
              <span className="tabular-nums">{clock(l.arrives, l.arrOffset)}</span>
            </div>
            <div className="truncate text-xs text-muted-foreground"><span translate="no">{[l.from.city || l.from.name, l.to.city || l.to.name].join(" → ")}</span> · {dayAt(l.departs, l.depOffset, true)}{l.airline ? <> · <span translate="no">{l.airline}</span></> : null}</div>
          </div>
          <Button size="sm" disabled={busy !== ""} onClick={() => void add(l)}>{busy === `add-${l.index}` && <Loader2 className="animate-spin" />}{t("Add")}</Button>
        </div>)}
      </div>}
    </>}

    {tab === "document" && <FromDocument keySet={keySet} onPick={(n, d) => { setF({ ...f, number: n, date: d ?? f.date }); setTab("number"); if (d && keySet) void lookup(n, d); }} />}
    {tab === "manual" && <ByHand onDone={done} tripId={tripId} date={date} />}
    <ErrorText msg={error} />
  </FormPanel>;
}

function FromDocument({ keySet, onPick }: { keySet: boolean; onPick: (number: string, date: string | null) => void }) {
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ number: string; date: string | null }[] | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const read = async (body: { pdf?: File; text?: string }) => {
    setBusy(true); setError(""); setFound(null);
    try {
      const res = body.pdf
        ? await request("POST", "/api/flights/extract", undefined, { headers: { "content-type": "application/pdf" }, rawBody: body.pdf })
        : await request("POST", "/api/flights/extract", { text: body.text });
      const r = (await res.json()) as { flights: { number: string; date: string | null }[] };
      setFound(r.flights);
      if (!r.flights.length) setError(t("No flight numbers were found. Add the flight by its number instead."));
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); if (file.current) file.current.value = ""; }
  };
  return <div className="flex flex-col gap-3">
    <p className="text-sm text-muted-foreground">{t("Upload the booking confirmation or boarding pass (PDF), or paste the text of the e-mail. The flights found are suggestions: pick the ones to add.")}</p>
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" disabled={busy} onClick={() => file.current?.click()}>{busy ? <Loader2 className="animate-spin" /> : <FileText />}{t("Choose a PDF")}</Button>
      <input ref={file} type="file" accept="application/pdf" className="hidden" onChange={(e) => { const pdf = e.target.files?.[0]; if (pdf) void read({ pdf }); }} />
    </div>
    <Textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} maxLength={60_000} placeholder={t("…or paste the e-mail text here")} />
    <div><Button variant="secondary" disabled={busy || !text.trim()} onClick={() => void read({ text })}>{t("Find flights")}</Button></div>
    {found && found.length > 0 && <div className="flex flex-col divide-y rounded-lg border">
      {found.map((x) => <div key={`${x.number}-${x.date}`} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
        <span><span className="font-medium" translate="no">{x.number}</span>{x.date && <span className="text-muted-foreground"> · {dayAt(Date.parse(`${x.date}T12:00:00Z`), 0, true)}</span>}</span>
        <Button size="sm" variant="outline" onClick={() => onPick(x.number, x.date)}>{keySet ? t("Look up") : t("Use")}</Button>
      </div>)}
    </div>}
    <ErrorText msg={error} />
  </div>;
}

function ByHand({ onDone, tripId, date }: { onDone: (f: Flight) => void; tripId?: string; date?: string }) {
  const [f, setF] = useState({ number: "", date: date || today(), from: "", to: "", departs: "", arrives: "", nextDay: false, airline: "", seat: "", depOffset: "", arrOffset: "" });
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const offset = (v: string) => (v.trim() === "" ? localOffset(f.date) : Math.round(Number(v.replace(",", ".")) * 60));
  const save = async () => {
    setBusy(true); setError("");
    try {
      const r = await api<{ flight: Flight }>("POST", "/api/flights/manual", { number: f.number, date: f.date, from: f.from.trim(), to: f.to.trim(), departs: f.departs, arrives: f.arrives,
        arrivesNextDay: f.nextDay, depOffset: offset(f.depOffset), arrOffset: offset(f.arrOffset), airline: f.airline.trim(), seat: f.seat.trim(), ...(tripId ? { tripId } : {}) });
      onDone(r.flight);
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  return <div className="flex flex-col gap-3">
    <p className="text-sm text-muted-foreground">{t("Flights added by hand aren't checked for delays. Times are local at each airport.")}</p>
    <FormGrid>
      <Field label={t("Flight number")}><Input value={f.number} onChange={set("number")} placeholder="TP1351" maxLength={12} spellCheck={false} /></Field>
      <Field label={t("Date of departure")}><Input type="date" value={f.date} onChange={set("date")} /></Field>
      <Field label={t("From (airport code)")}><Input value={f.from} onChange={set("from")} placeholder="LIS" maxLength={3} spellCheck={false} /></Field>
      <Field label={t("To (airport code)")}><Input value={f.to} onChange={set("to")} placeholder="AMS" maxLength={3} spellCheck={false} /></Field>
      <Field label={t("Departs")}><Input type="time" value={f.departs} onChange={set("departs")} /></Field>
      <Field label={t("Arrives")}><Input type="time" value={f.arrives} onChange={set("arrives")} /></Field>
      <Field label={t("UTC offset at departure (hours)")} hint={t("Empty: this device's")}><Input inputMode="decimal" value={f.depOffset} onChange={set("depOffset")} placeholder="+1" /></Field>
      <Field label={t("UTC offset at arrival (hours)")} hint={t("Empty: this device's")}><Input inputMode="decimal" value={f.arrOffset} onChange={set("arrOffset")} placeholder="+2" /></Field>
      <Field label={t("Airline (optional)")}><Input value={f.airline} onChange={set("airline")} maxLength={80} /></Field>
      <Field label={t("Seat (optional)")}><Input value={f.seat} onChange={set("seat")} maxLength={10} /></Field>
    </FormGrid>
    <label className="flex items-center gap-2 text-sm"><Checkbox checked={f.nextDay} onCheckedChange={(v) => setF({ ...f, nextDay: v === true })} />{t("Arrives the next day")}</label>
    <div><Button disabled={busy || !f.number || !f.from || !f.to || !f.departs || !f.arrives} onClick={() => void save()}>{busy && <Loader2 className="animate-spin" />}{t("Add flight")}</Button></div>
    <ErrorText msg={error} />
  </div>;
}
