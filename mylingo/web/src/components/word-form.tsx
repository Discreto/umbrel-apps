/** A saved word: add, change or delete it. */
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { ConfirmButton, ErrorText, Field, FormPanel } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { t } from "@/lib/i18n";
import { said, type Word } from "@/lib/practice";

export function WordForm({ word: w, language, onClose, onSaved }: { word?: Word; /** in the chosen language */ language: string; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ word: w?.word ?? "", meaning: w?.meaning ?? "", example: w?.example ?? "" });
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); setError(""); try { await fn(); onSaved(); } catch (e) { setError(said(e)); setBusy(false); } };
  return <FormPanel title={w ? t("Edit word") : t("Add a word")} onClose={onClose} footer={<>
    {w && <ConfirmButton size="default" className="mr-auto" disabled={busy} onConfirm={() => void run(() => api("DELETE", `/api/words/${w.id}`))}>{t("Delete")}</ConfirmButton>}
    <Button type="button" variant="ghost" onClick={onClose}>{t("Cancel")}</Button>
    <Button type="submit" form="word-form" disabled={busy}>{busy && <Loader2 className="animate-spin" />}{t("Save")}</Button></>}>
    <form id="word-form" className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void run(() => api(w ? "PUT" : "POST", w ? `/api/words/${w.id}` : "/api/words", f)); }}>
      <Field label={t("Word or expression in {x}", { x: language })}><Input value={f.word} maxLength={80} required autoFocus onChange={(e) => setF({ ...f, word: e.target.value })} /></Field>
      <Field label={t("Meaning")}><Input value={f.meaning} maxLength={200} required onChange={(e) => setF({ ...f, meaning: e.target.value })} /></Field>
      <Field label={t("Example (optional)")}><Input value={f.example} maxLength={300} onChange={(e) => setF({ ...f, example: e.target.value })} /></Field>
      <ErrorText msg={error} />
    </form>
  </FormPanel>;
}
