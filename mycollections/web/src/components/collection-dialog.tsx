/** A collection's name and kind (1.30.0): the kind decides which details its items and series have. */
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { ErrorText, Field } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { api, ApiError } from "@/lib/api";
import type { CollectionInfo } from "@/lib/collections";
import { t } from "@/lib/i18n";
import { KIND_ORDER, KINDS, kindOf } from "@/lib/kinds";
import { notify } from "@/lib/toast";

export function CollectionDialog({ collection, onClose, onSaved }: { collection: CollectionInfo; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(collection.name), [kind, setKind] = useState(collection.kind);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const save = async () => {
    setError(""); setBusy(true);
    try { await api("PATCH", `/api/collections/${encodeURIComponent(collection.id)}`, { name: name.trim(), kind }); notify(t("Saved")); onSaved(); onClose(); }
    catch (e) { setError(e instanceof ApiError ? t(e.message) : t("Something went wrong.")); } finally { setBusy(false); }
  };
  return <Dialog open onOpenChange={(o) => !o && onClose()}>
    <DialogContent className="sm:max-w-md" onOpenAutoFocus={(e) => e.preventDefault()}>
      <DialogHeader><DialogTitle>{t("Edit collection")}</DialogTitle><DialogDescription>{t("The kind decides which details its items and series have. Details you already filled in always stay.")}</DialogDescription></DialogHeader>
      <form id="collection-form" className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Field label={t("Collection name")}><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required /></Field>
        <Field label={t("Kind of collection")}><NativeSelect value={kind} onChange={(e) => setKind(e.target.value)}>
          <NativeSelectOption value="">{t("By its name ({x})", { x: t(KINDS[kindOf({ name })].title) })}</NativeSelectOption>
          {KIND_ORDER.map((k) => <NativeSelectOption key={k} value={k}>{t(KINDS[k].title)}</NativeSelectOption>)}</NativeSelect></Field>
      </form>
      <ErrorText msg={error} />
      <DialogFooter><Button variant="ghost" onClick={onClose}>{t("Cancel")}</Button><Button type="submit" form="collection-form" disabled={busy || !name.trim()}>{busy && <Loader2 className="animate-spin" />}{t("Save")}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
