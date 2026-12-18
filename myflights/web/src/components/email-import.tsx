/** Settings → General → Import from e-mail: the address to forward bookings to, the addresses you forward from
 *  (only those are accepted, and they add flights to your own account) and what your recent e-mails added. */
import { Copy, Mail, Plus, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { ErrorText, Field, Notice, Section, tableBox, tableHead } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, errorText } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { EmailSource } from "@/components/email-source";
import { useNav } from "@/lib/router";
import { KIND, type Kind } from "@/lib/trips";
import { t } from "@/lib/i18n";
import { notify } from "@/lib/toast";

interface Imported { id: string; number: string; date: string; from: string; to: string }
interface ImportedBooking { id: string; kind: Kind; title: string; date: string }
interface Import { id: string; receivedAt: number; subject: string; status: string; via: string; hasSource: boolean; flights: Imported[]; bookings?: ImportedBooking[] }
interface Status { enabled: boolean; address: string | null; ai: boolean; senders: string[]; imports: Import[] }

const RESULT: Record<string, string> = {
  reading: "Reading…",
  added: "Added",
  already_added: "Already in MyTrips",
  none_found: "No flights or bookings found",
  not_confirmed: "Not confirmed at AeroDataBox",
  no_key: "No AeroDataBox key",
  failed: "Couldn't be read",
};

export function EmailImportSettings() {
  const { go } = useNav();
  const [s, setS] = useState<Status | null>(null);
  const [address, setAddress] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const load = () => api<Status>("GET", "/api/email-import").then(setS, () => {});
  useEffect(() => { void load(); }, []);
  // while an e-mail is being read, look again every 10 seconds
  useEffect(() => {
    if (!s?.imports.some((i) => i.status === "reading")) return;
    const id = setInterval(() => void load(), 10_000);
    return () => clearInterval(id);
  }, [s]);
  if (!s) return null;

  const add = async (e: FormEvent) => {
    e.preventDefault(); setError(""); setBusy(true);
    try { setS(await api<Status>("POST", "/api/email-import/senders", { address: address.trim() })); setAddress(""); notify(t("Saved")); }
    catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };
  const remove = async (a: string) => { try { setS(await api<Status>("DELETE", "/api/email-import/senders", { address: a })); } catch (err) { notify(errorText(err), true); } };
  const copy = async () => { try { await navigator.clipboard.writeText(s.address ?? ""); notify(t("Copied")); } catch { notify(t("Select the address and copy it"), true); } };

  return <Section title={<><Mail className="size-4" />Import from e-mail</>} contentClassName="flex flex-col gap-4"
    description="Forward a booking confirmation (flight, hotel, car, train…) and MyTrips adds it for you, then sends you a notification. Only e-mails from the addresses you list here are accepted, and what's in them goes to your account.">
    {!s.enabled ? <Notice tone="info">{t("E-mail import isn't set up on this server yet.")}</Notice> : <>
      {s.address && <Field label="Forward to">
        <div className="flex flex-wrap gap-2">
          <Input readOnly value={s.address} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 font-mono text-sm" translate="no" aria-label={t("Forward to")} />
          <Button type="button" variant="outline" onClick={() => void copy()}><Copy />{t("Copy")}</Button>
        </div>
      </Field>}
      <Field label="Your addresses" hint="The addresses you forward from. A Gmail filter can forward airline e-mails here automatically.">
        <div className="flex flex-col gap-2">
          {s.senders.length > 0 && <ul className="flex flex-wrap gap-2">
            {s.senders.map((a) => <li key={a} className="flex items-center gap-1 rounded-md border py-1 pl-2.5 pr-1 text-sm" translate="no">{a}
              <Button type="button" variant="ghost" size="icon" className="size-6" aria-label={t("Remove {x}", { x: a })} onClick={() => void remove(a)}><X /></Button></li>)}
          </ul>}
          {s.senders.length < 5 && <form className="flex flex-wrap gap-2" onSubmit={add}>
            <Input type="email" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="name@gmail.com" autoComplete="email" maxLength={254} className="min-w-0 flex-1" />
            <Button type="submit" variant="outline" disabled={busy || !address.trim()}><Plus />{t("Add")}</Button>
          </form>}
          <ErrorText msg={error} />
        </div>
      </Field>
      <p className="text-xs text-muted-foreground">{s.ai ? t("When the usual rules can't tell the flights apart, the local AI on your Umbrel (Ollama) reads the e-mail. Flights are checked at AeroDataBox; a past flight it doesn't know is added as the e-mail tells it. Attachments that are read: PDF, calendar (.ics), Apple Wallet, Word, HTML and attached e-mails.") : t("Flights are checked at AeroDataBox; a past flight it doesn't know is added as the e-mail tells it. Attachments that are read: PDF, calendar (.ics), Apple Wallet, Word, HTML and attached e-mails.")}</p>
      {s.imports.length > 0 && <div className={tableBox}>
        <Table>
          <TableHeader className={tableHead}><TableRow><TableHead>{t("Received")}</TableHead><TableHead>{t("Subject")}</TableHead><TableHead>{t("Result")}</TableHead></TableRow></TableHeader>
          <TableBody>{s.imports.map((i) => <TableRow key={i.id}>
            <TableCell className="whitespace-nowrap tabular-nums">{fmtDate(i.receivedAt)}</TableCell>
            <TableCell className="max-w-64 truncate" title={i.subject}>{i.hasSource
              ? <button type="button" className="max-w-full truncate text-left underline underline-offset-2" onClick={() => setOpen(i.id)}>{i.subject || t("(no subject)")}</button>
              : i.subject || "—"}</TableCell>
            <TableCell>{i.flights.length || i.bookings?.length ? <span className="flex flex-wrap gap-x-3 gap-y-1">
              {i.flights.map((f) => <button key={f.id} type="button" className="whitespace-nowrap underline underline-offset-2" onClick={() => go(`flight/${f.id}`)} translate="no">{f.number} {f.from}→{f.to}</button>)}
              {(i.bookings ?? []).map((b) => { const I = KIND[b.kind]?.icon; return <button key={b.id} type="button" className="flex max-w-48 items-center gap-1 underline underline-offset-2" onClick={() => go(`booking/${b.id}`)} translate="no">{I && <I className="size-3.5 shrink-0" />}<span className="truncate">{b.title}</span></button>; })}</span>
              : <span className="text-muted-foreground">{t(RESULT[i.status] ?? i.status)}</span>}</TableCell>
          </TableRow>)}</TableBody>
        </Table>
      </div>}
    </>}
    {open && <EmailSource id={open} onClose={() => setOpen(null)} />}
  </Section>;
}
