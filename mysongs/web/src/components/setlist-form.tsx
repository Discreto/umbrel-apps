/** A setlist's name, date and note. */
import { Copy, Loader2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ConfirmButton, ErrorText, Field, FormGrid, FormPanel } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { errorText } from "@/lib/api";
import { removeDownload } from "@/lib/downloads";
import { t } from "@/lib/i18n";
import { addSetlist, deleteSetlist, itemsInput, saveSetlist, type Setlist } from "@/lib/songs";

export function SetlistForm({ setlist, onClose, onSaved, onDeleted }: { setlist?: Setlist; onClose: () => void; onSaved: (l: Setlist) => void; onDeleted?: () => void }) {
  const [f, setF] = useState({ name: setlist?.name ?? "", date: setlist?.date ?? "", note: setlist?.note ?? "" });
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const run = async (fn: () => Promise<void>) => { setBusy(true); setError(""); try { await fn(); } catch (e) { setError(errorText(e)); setBusy(false); } };
  const input = { name: f.name, date: f.date || null, note: f.note, items: setlist ? itemsInput(setlist.items) : [] };
  return <FormPanel title={setlist ? t("Edit setlist") : t("New setlist")} onClose={onClose} footer={<>
    {setlist && <ConfirmButton size="default" className="mr-auto" disabled={busy} onConfirm={() => void run(async () => { await deleteSetlist(setlist.id); await removeDownload(setlist.id).catch(() => undefined); onDeleted?.(); })}>{t("Delete setlist")}</ConfirmButton>}
    <Button type="button" variant="ghost" onClick={onClose}>{t("Cancel")}</Button>
    <Button type="submit" form="setlist-form" disabled={busy}>{busy && <Loader2 className="animate-spin" />}{t("Save")}</Button></>}>
    <form id="setlist-form" className="flex flex-col gap-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (!f.name.trim()) return setError(t("Enter a name.")); void run(async () => onSaved(setlist ? await saveSetlist(setlist.id, input) : await addSetlist(input))); }}>
      <FormGrid><Field label={t("Name")}><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={120} autoFocus={!setlist} /></Field>
        <Field label={t("Date (optional)")}><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field></FormGrid>
      <Field label={t("Note")}><Textarea rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={2000} /></Field>
      {setlist && <div><Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void run(async () => onSaved(await addSetlist({ ...input, name: `${f.name.slice(0, 110)} (2)`, date: null })))}><Copy />{t("Make a copy")}</Button></div>}
      <ErrorText msg={error} />
    </form>
  </FormPanel>;
}
