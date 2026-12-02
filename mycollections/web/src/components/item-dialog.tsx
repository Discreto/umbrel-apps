/** Add or edit an item: photos (the first is the cover), the details, and "Suggest from the photo" by the AI. */
import { ImagePlus, Loader2, Sparkles, Star, Trash2, X } from "lucide-react";
import { AiCountdown } from "@/components/kit/ai-countdown";
import { useRef, useState } from "react";
import { ConfirmButton, ErrorText, Field, FormGrid } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { api, ApiError } from "@/lib/api";
import { CONDITION, HOW, centsFrom, centsText, photoUrl, uploadPhoto, type Collection, type Item } from "@/lib/collections";
import { currentLang, t } from "@/lib/i18n";
import { notify } from "@/lib/toast";

const errorText = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : t("Something went wrong."));

export function ItemDialog({ item, collectionId, collections, wishlist = false, onClose, onSaved }:
  { item: Item | null; collectionId: string; collections: Collection[]; wishlist?: boolean; onClose: () => void; onSaved: () => void }) {
  const [id, setId] = useState(item?.id ?? "");
  const [photos, setPhotos] = useState<string[]>(item?.photos ?? []);
  const [f, setF] = useState({
    name: item?.name ?? "", description: item?.description ?? "", tags: (item?.tags ?? []).join(", "), acquiredOn: item?.acquiredOn ?? "",
    how: item?.how ?? "", price: centsText(item?.priceCents ?? null), condition: item?.condition ?? "", keptAt: item?.keptAt ?? "", notes: item?.notes ?? "",
    wishlist: item?.wishlist ?? wishlist, collectionId: item?.collectionId ?? collectionId,
  });
  const [busy, setBusy] = useState(""), [error, setError] = useState("");
  const [suggestion, setSuggestion] = useState<{ text: string; model: string; provider: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const set = (k: keyof typeof f) => (v: string | boolean) => setF((x) => ({ ...x, [k]: v }));

  const body = () => {
    const price = centsFrom(f.price);
    if (price === "bad") throw new Error(t("Enter the price like 12,50, or leave it empty."));
    return { name: f.name.trim(), description: f.description.trim(), tags: f.tags.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 20), acquiredOn: f.acquiredOn.trim(),
      how: f.how, priceCents: price, condition: f.condition, keptAt: f.keptAt.trim(), notes: f.notes.trim(), wishlist: f.wishlist };
  };
  /** An item must exist before photos can be added: saves a first version when needed. */
  const ensure = async (): Promise<string> => {
    if (id) return id;
    const b = body();
    if (!b.name) b.name = t("New item");
    const r = await api<{ item: Item }>("POST", `/api/collections/${encodeURIComponent(f.collectionId)}/items`, b);
    setId(r.item.id); setF((x) => ({ ...x, name: b.name }));
    return r.item.id;
  };
  const save = async () => {
    setError(""); setBusy("save");
    try {
      const b = body();
      if (!b.name) throw new Error(t("Give the item a name."));
      if (id) await api("PATCH", `/api/items/${encodeURIComponent(id)}`, { ...b, collectionId: f.collectionId });
      else await api("POST", `/api/collections/${encodeURIComponent(f.collectionId)}/items`, b);
      notify(t("Saved")); onSaved(); onClose();
    } catch (e) { setError(errorText(e)); } finally { setBusy(""); }
  };
  const addPhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(""); setBusy("photo");
    try {
      const itemId = await ensure();
      const added: string[] = [];
      for (const fl of [...files].slice(0, 12 - photos.length)) added.push(await uploadPhoto(itemId, fl));
      setPhotos((p) => [...p, ...added]);
      onSaved();
    } catch (e) { setError(errorText(e)); } finally { setBusy(""); if (file.current) file.current.value = ""; }
  };
  const [aiWait, setAiWait] = useState<{ elapsed: number; expected: number | null } | null>(null);
  const suggest = async () => {
    if (!photos[0]) return;
    setError(""); setBusy("ai"); setSuggestion(null);
    try {
      // the AI works in the background (a local model can take minutes); ask how it's going every few seconds
      const { job, expected } = await api<{ job: string; expected: number | null }>("POST", `/api/photos/${encodeURIComponent(photos[0])}/describe`, { lang: currentLang() === "pt-PT" ? "pt" : "en" });
      setAiWait({ elapsed: 0, expected });
      for (let i = 0; i < 300; i++) {
        await new Promise((ok) => setTimeout(ok, i < 5 ? 2000 : 4000));
        const r = await api<{ status: string; text?: string; model?: string; provider?: string; error?: string; seconds?: number; expected?: number | null }>("GET", `/api/describe-jobs/${encodeURIComponent(job)}`);
        if (r.status === "running") setAiWait({ elapsed: r.seconds ?? 0, expected: r.expected ?? expected });
        if (r.status === "done") { setSuggestion({ text: r.text ?? "", model: r.model ?? "", provider: r.provider ?? "" }); return; }
        if (r.status === "failed") throw new Error(r.error || t("The AI couldn't describe the photo."));
      }
      throw new Error(t("The AI took too long. Try a smaller vision model in Settings → AI."));
    }
    catch (e) { setError(errorText(e)); } finally { setBusy(""); setAiWait(null); }
  };
  const makeCover = async (pid: string) => {
    const order = [pid, ...photos.filter((x) => x !== pid)];
    try { const r = await api<{ photos: string[] }>("PUT", `/api/items/${encodeURIComponent(id)}/photos-order`, { ids: order }); setPhotos(r.photos); onSaved(); } catch (e) { setError(errorText(e)); }
  };
  const removePhoto = async (pid: string) => {
    try { await api("DELETE", `/api/photos/${encodeURIComponent(pid)}`); setPhotos((p) => p.filter((x) => x !== pid)); onSaved(); } catch (e) { setError(errorText(e)); }
  };

  return <Dialog open onOpenChange={(o) => !o && onClose()}>
    <DialogContent className="max-h-[92vh] gap-4 overflow-y-auto sm:max-w-3xl" onOpenAutoFocus={(e) => e.preventDefault()}>
      <DialogHeader><DialogTitle>{item ? t("Edit item") : f.wishlist ? t("Add to the wishlist") : t("Add an item")}</DialogTitle>
        <DialogDescription>{t("Start with a photo: the AI can then suggest the description.")}</DialogDescription></DialogHeader>
      <div className="grid gap-5 md:grid-cols-[240px_1fr]">
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-3 gap-2">
            {photos.map((p, n) => <div key={p} className={`group relative overflow-hidden rounded-lg border bg-muted ${n === 0 ? "col-span-3 aspect-square" : "aspect-square"}`}>
              <img src={photoUrl(p)} alt="" className="size-full object-cover" loading="lazy" />
              <div className="absolute inset-x-1 top-1 flex justify-end gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                {n > 0 && <Button size="icon" variant="secondary" className="size-7" title={t("Make it the cover")} aria-label={t("Make it the cover")} onClick={() => void makeCover(p)}><Star /></Button>}
                <Button size="icon" variant="secondary" className="size-7" title={t("Remove photo")} aria-label={t("Remove photo")} onClick={() => void removePhoto(p)}><X /></Button>
              </div>
            </div>)}
            {photos.length < 12 && <button type="button" onClick={() => file.current?.click()} disabled={busy !== ""}
              className={`flex flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-sm text-muted-foreground hover:bg-accent/50 ${photos.length ? "aspect-square" : "col-span-3 aspect-square"}`}>
              {busy === "photo" ? <Loader2 className="size-5 animate-spin" /> : <ImagePlus className="size-5" />}{photos.length ? t("Add") : t("Add photos")}</button>}
          </div>
          <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={(e) => void addPhotos(e.target.files)} />
          <Button variant="outline" disabled={!photos.length || busy !== ""} onClick={() => void suggest()}><Sparkles />{t("Suggest from the photo")}</Button>
          {busy === "ai" && aiWait && <AiCountdown elapsed={aiWait.elapsed} expected={aiWait.expected} />}
          {suggestion && <div className="rounded-lg bg-gradient-to-br from-violet-500/10 to-blue-500/10 p-3 text-sm ring-1 ring-violet-500/20">
            <p className="whitespace-pre-wrap">{suggestion.text}</p>
            <p className="mt-1 text-xs text-muted-foreground">{suggestion.provider === "ollama" ? t("By {x}, on your Umbrel", { x: suggestion.model }) : t("By {x} (Anthropic)", { x: suggestion.model })}</p>
            <div className="mt-2 flex gap-2"><Button size="sm" onClick={() => { set("description")(suggestion.text); setSuggestion(null); }}>{t("Use it")}</Button>
              <Button size="sm" variant="outline" onClick={() => void suggest()}>{t("Try again")}</Button></div>
          </div>}
        </div>
        <div className="flex flex-col gap-3">
          <FormGrid className="sm:grid-cols-2 lg:grid-cols-2">
            <Field label={t("Name")} className="sm:col-span-2"><Input value={f.name} onChange={(e) => set("name")(e.target.value)} maxLength={120} placeholder={t("e.g. Lisbon 2025")} autoFocus={!item} /></Field>
            <Field label={t("Description")} className="sm:col-span-2"><Textarea rows={4} value={f.description} onChange={(e) => set("description")(e.target.value)} maxLength={2000} /></Field>
            <Field label={t("Tags")} hint={t("Separated by commas")} className="sm:col-span-2"><Input value={f.tags} onChange={(e) => set("tags")(e.target.value)} placeholder={t("e.g. Souvenir, Portugal")} maxLength={900} /></Field>
            <Field label={t("Got it")} hint={t("Year, month (2025-08) or date")}><Input value={f.acquiredOn} onChange={(e) => set("acquiredOn")(e.target.value)} placeholder="2025-08" maxLength={10} /></Field>
            <Field label={t("How")}><NativeSelect value={f.how} onChange={(e) => set("how")(e.target.value)}>{HOW.map(([v, l]) => <NativeSelectOption key={v} value={v}>{t(l)}</NativeSelectOption>)}</NativeSelect></Field>
            <Field label={t("Price (€)")}><Input inputMode="decimal" value={f.price} onChange={(e) => set("price")(e.target.value)} placeholder="6,00" /></Field>
            <Field label={t("Condition")}><NativeSelect value={f.condition} onChange={(e) => set("condition")(e.target.value)}>{CONDITION.map(([v, l]) => <NativeSelectOption key={v} value={v}>{t(l)}</NativeSelectOption>)}</NativeSelect></Field>
            <Field label={t("Kept where")}><Input value={f.keptAt} onChange={(e) => set("keptAt")(e.target.value)} maxLength={120} placeholder={t("e.g. Board 2")} /></Field>
            <Field label={t("Collection")}><NativeSelect value={f.collectionId} onChange={(e) => set("collectionId")(e.target.value)}>{collections.map((c) => <NativeSelectOption key={c.id} value={c.id}>{c.name}</NativeSelectOption>)}</NativeSelect></Field>
            <Field label={t("Notes")} className="sm:col-span-2"><Textarea rows={2} value={f.notes} onChange={(e) => set("notes")(e.target.value)} maxLength={2000} /></Field>
          </FormGrid>
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={f.wishlist} onCheckedChange={(v) => set("wishlist")(v === true)} />{t("On my wishlist (I don't have it yet)")}</label>
          <ErrorText msg={error} />
        </div>
      </div>
      <DialogFooter className="flex-row flex-wrap items-center gap-2 sm:justify-between">
        <span>{id && <ConfirmButton confirmText={t("Delete this item?")} onConfirm={async () => { try { await api("DELETE", `/api/items/${encodeURIComponent(id)}`); notify(t("Item deleted")); onSaved(); onClose(); } catch (e) { setError(errorText(e)); } }}><Trash2 />{t("Delete")}</ConfirmButton>}</span>
        <span className="flex gap-2"><Button variant="ghost" onClick={onClose}>{t("Cancel")}</Button><Button disabled={busy !== ""} onClick={() => void save()}>{busy === "save" && <Loader2 className="animate-spin" />}{t("Save")}</Button></span>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
