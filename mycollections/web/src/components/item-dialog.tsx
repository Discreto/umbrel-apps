/** Open an item (read-only, item-view.tsx), then Edit; or add one: photos (the first is the cover), the details,
 *  and "Suggest from the photo" by the AI. */
import { Check, ChevronLeft, ChevronRight, Crop, ExternalLink, ImagePlus, Loader2, Sparkles, Star, Trash2, TriangleAlert, X } from "lucide-react";
import { AiCountdown } from "@/components/kit/ai-countdown";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ConfirmButton, ErrorText, Field, FormGrid } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { api, ApiError } from "@/lib/api";
import { PhotoEditor } from "@/components/photo-editor";
import { PhotoEnhancer } from "@/components/photo-enhancer";
import { PhotoViewer } from "@/components/photo-viewer";
import { ItemView } from "@/components/item-view";
import { RetrySearch } from "@/components/retry-search";
import { GoogleAnswer, GoogleBlocked } from "@/components/google-refusal";
import { Report } from "@/components/report";
import { AreaField } from "@/components/area-field";
import { areaValue } from "@/lib/areas";
import { KINDS, kindOf } from "@/lib/kinds";
import { CountryField } from "@/components/country-field";
import { catalogueCode, catalogueName } from "@/lib/catalogue";
import { CONDITION, CONDITION_HELP, GROUPS, HOW, OLD_RARITY, RARITY, RARITY_HELP, SPEC_FIELDS, specInPortuguese, seriesKey, type SeriesInfo, type SpecKey, centsFrom, centsText, euros, labelOf, photoUrl, safeUrl, uploadPhoto, type Collection, type FieldDef, type Item, type Rating, type Suggestion } from "@/lib/collections";
import { currentLang, t, translateShown, useLang } from "@/lib/i18n";
import { num } from "@/lib/format";
import { notify } from "@/lib/toast";

/** What the research is doing now (research/pipeline.ts on the server). */
const STAGES: Record<string, string> = { looking: "Looking at the photos…", confirming: "Check what the AI read, then search.", searching: "Searching the web…", comparing: "Comparing the pictures…", reading: "Reading and checking the sources…", writing: "Writing the descriptions…" };
/** The run's progress from the server: model calls done of the total, and the page being read. */
type AiStep = { done: number; total: number; page?: number; pages?: number };
/** "Reading and checking page 3 of 8… (step 4 of 10)": what the AI does now, and how far it is. */
function stageText(stage: string, step?: AiStep): string {
  const what = stage === "reading" && step?.page && step.pages ? t("Reading and checking page {x} of {n}…", { x: step.page, n: step.pages }) : t(STAGES[stage] ?? "");
  return step && step.total > 0 ? `${what} ${t("(step {x} of {n})", { x: Math.min(step.done + 1, step.total), n: step.total })}` : what;
}
const errorText = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : t("Something went wrong."));

type ItemDialogProps = { item: Item | null; collectionId: string; collections: Collection[]; fields?: FieldDef[]; wishlist?: boolean; /** a new item's first details (1.28.0): the empty place it fills in a series */ start?: Partial<Pick<Item, "maker" | "series" | "seriesNo" | "country" | "category" | "area">>; /** its collection's series with details (1.30.0) */ series?: SeriesInfo[]; onClose: () => void; onSaved: () => void };

/**
 * An item opens read-only (its photos and details); Edit shows the form. A new item goes straight to the form.
 * 1.23.0: `list` is what the item was opened from, in order, so the viewer can go to the next one.
 */
export function ItemDialog(props: ItemDialogProps & { list?: Item[] }) {
  const [editing, setEditing] = useState(!props.item);
  const [item, setItem] = useState(props.item);
  if (item && !editing) return <ItemView item={item} list={props.list} onMove={setItem} collections={props.collections} fields={props.fields} onEdit={() => setEditing(true)} onClose={props.onClose} />;
  return <ItemForm {...props} item={item} collectionId={item?.collectionId ?? props.collectionId} />;
}

function ItemForm({ item, collectionId, collections, fields, wishlist = false, start, series, onClose, onSaved }: ItemDialogProps) {
  const [id, setId] = useState(item?.id ?? "");
  const [photos, setPhotos] = useState<string[]>(item?.photos ?? []);
  const [f, setF] = useState({
    name: item?.name ?? "", description: item?.description ?? "", category: (item ?? start)?.category ?? "", area: (item ?? start)?.area ?? "", quantity: String(item?.quantity ?? 1), acquiredOn: item?.acquiredOn ?? "",
    how: item?.how ?? "", price: centsText(item?.priceCents ?? null), condition: item?.condition ?? "", keptAt: item?.keptAt ?? "", notes: item?.notes ?? "",
    wishlist: item?.wishlist ?? wishlist, collectionId: item?.collectionId ?? collectionId,
    rarity: item?.rarity ?? "", value: centsText(item?.valueCents ?? null),
    year: item?.year ?? "", maker: (item ?? start)?.maker ?? "", series: (item ?? start)?.series ?? "", seriesNo: String((item ?? start)?.seriesNo ?? ""), catalogueRef: item?.catalogueRef ?? "", catalogueUrl: item?.catalogueUrl ?? "",
    country: (item ?? start)?.country ?? "",
  });
  const [specs, setSpecs] = useState<Partial<Record<SpecKey, string>>>(item?.specs ?? {});
  // what the owner tells the AI first (1.8.0): kept while the window is open
  // the collection's own fields: only sent when known here (the wishlist doesn't know them, and must not wipe them)
  const [extra, setExtra] = useState<Record<string, string>>(item?.extra ?? {});
  const [aiReport, setAiReport] = useState(item?.aiReport ?? "");
  const lang = useLang();
  const [viewing, setViewing] = useState<number | null>(null);
  const [busy, setBusy] = useState(""), [error, setError] = useState(""), [aiError, setAiError] = useState("");
  const [suggestion, setSuggestion] = useState<{ s: Suggestion; model: string; provider: string } | null>(null);
  // 1.25.0: until when Google asked not to be searched (null: it can be), for Retry search
  const [pausedUntil, setPausedUntil] = useState<number | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const set = (k: keyof typeof f) => (v: string | boolean) => setF((x) => ({ ...x, [k]: v }));

  // what this kind of item has (1.30.0), and whether its series has an order
  const kind = kindOf(collections.find((c) => c.id === f.collectionId), f.category);
  const numbered = !!f.seriesNo || !!start?.seriesNo || (series?.find((x) => x.series === seriesKey(f.series) && x.maker === seriesKey(f.maker))?.numbered ?? KINDS[kind].numbered);

  const body = () => {
    const price = centsFrom(f.price);
    if (price === "bad") throw new Error(t("Enter the price like 12,50, or leave it empty."));
    const value = centsFrom(f.value);
    if (value === "bad") throw new Error(t("Enter the value like 12,50, or leave it empty."));
    const qty = /^\d{1,6}$/.test(f.quantity.trim()) ? Number(f.quantity.trim()) : NaN;
    if (!(qty >= 1 && qty <= 100_000)) throw new Error(t("Enter how many you have, from 1 to 100,000."));
    if (f.catalogueUrl.trim() && !safeUrl(f.catalogueUrl.trim())) throw new Error(t("Enter the catalogue link as a web address that starts with https://, or leave it empty."));
    return { name: f.name.trim(), description: f.description.trim(), category: f.category.trim(), area: areaValue(f.area, t), quantity: qty, acquiredOn: f.acquiredOn.trim(),
      how: f.how, priceCents: price, condition: f.condition, keptAt: f.keptAt.trim(), notes: f.notes.trim(), wishlist: f.wishlist, rarity: f.rarity, valueCents: value, aiReport,
      year: f.year.trim(), maker: f.maker.trim(), series: f.series.trim(), seriesNo: Number(f.seriesNo) || null, catalogueRef: f.catalogueRef.trim(), catalogueUrl: f.catalogueUrl.trim(),
      country: f.country.trim(), specs: Object.fromEntries(Object.entries(specs).filter(([, v]) => v?.trim()).map(([k, v]) => [k, v!.trim()])),
      ...(fields ? { extra: Object.fromEntries(Object.entries(extra).filter(([k, v]) => fields.some((x) => x.id === k) && v.trim()).map(([k, v]) => [k, v.trim()])) } : {}) };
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
  const [aiWait, setAiWait] = useState<{ elapsed: number; expected: number | null; stage?: string; ahead?: number; shared?: { ahead: number; apps: string[] }; step?: AiStep } | null>(null);
  /** "Confirm what the AI read" (1.11.0): the reading to check before the search, and the run waiting for it */
  const [reading, setReading] = useState<{ job: string; category: string; country: string; inscriptions: string; sending: boolean } | null>(null);
  const sendReading = async (fixed: boolean) => {
    if (!reading) return;
    setReading({ ...reading, sending: true });
    const body = fixed ? { reading: { category: reading.category.trim(), country: reading.country.trim(), inscriptions: reading.inscriptions.split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 12) } } : { reading: null };
    try { await api("POST", `/api/describe-jobs/${encodeURIComponent(reading.job)}/reading`, body); setReading(null); }
    catch (e) { setReading((r) => (r ? { ...r, sending: false } : r)); notify(errorText(e), true); }
  };
  const suggest = async () => {
    if (!photos[0]) return;
    setError(""); setAiError(""); setBusy("ai"); setSuggestion(null);
    try {
      // the AI works in the background (a local model can take minutes); ask how it's going every few seconds
      const { job, expected, ahead } = await api<{ job: string; expected: number | null; ahead?: number }>("POST", `/api/photos/${encodeURIComponent(photos[0])}/describe`,
        { lang: currentLang() === "pt-PT" ? "pt" : "en", known: { category: f.category.trim(), country: f.country.trim(), year: f.year.trim() } });
      setAiWait({ elapsed: 0, expected, stage: ahead ? "queued" : "", ahead: ahead ?? 0 });
      let drops = 0;
      for (let i = 0; i < 1800; i++) {      // up to 2 hours: the server keeps a running job for 3
        await new Promise((ok) => setTimeout(ok, i < 5 ? 2000 : 4000));
        let r: { status: string; stage?: string; reading?: { category: string; country: string; inscriptions: string[] }; ahead?: number; shared?: { ahead: number; apps: string[] }; suggestion?: Suggestion; model?: string; provider?: string; error?: string; seconds?: number; expected?: number | null; step?: AiStep };
        // the AI keeps working on the Umbrel when the connection drops for a moment (tunnel, Wi-Fi, a phone
        // locking): keep asking for up to 2 minutes of drops instead of giving up on the first one
        try { r = await api("GET", `/api/describe-jobs/${encodeURIComponent(job)}`); drops = 0; }
        catch (e) {
          const passing = e instanceof ApiError && (e.code === "offline" || e.status === 502 || e.status === 503 || e.status === 504);
          if (passing && ++drops < 30) continue;
          throw e;
        }
        if (r.status === "running" && r.stage === "confirming" && r.reading) {
          const got = r.reading;
          setReading((was) => (was?.job === job ? was : { job, category: got.category, country: got.country, inscriptions: got.inscriptions.join("\n"), sending: false }));
        } else setReading((was) => (was?.job === job ? null : was));
        if (r.status === "running") setAiWait({ elapsed: r.seconds ?? 0, expected: r.expected ?? expected, stage: r.stage ?? "", ahead: r.ahead ?? 0, shared: r.shared, step: r.step });
        if (r.status === "done" && r.suggestion) { setSuggestion({ s: r.suggestion, model: r.model ?? "", provider: r.provider ?? "" }); return; }
        if (r.status === "failed") throw new Error(r.error || t("The AI couldn't describe the photo."));
      }
      throw new Error(t("The AI took too long. Try a smaller vision model in Settings → AI."));
    }
    // shown where you look (a toast over the window) as well as next to the Suggest button
    catch (e) { setAiError(errorText(e)); notify(errorText(e), true); } finally { setBusy(""); setAiWait(null); setReading(null); }
  };
  /** "Enhance photo" (1.10.0): opened from Edit photo since 1.20.9, for that photo; the result is added right after it. */
  const [enhancing, setEnhancing] = useState("");
  /** A new order for the photos (the first is the cover): shown at once, put back if the server refuses it. */
  const reorder = async (order: string[]) => {
    const before = photos;
    setPhotos(order); setError("");
    try { const r = await api<{ photos: string[] }>("PUT", `/api/items/${encodeURIComponent(id)}/photos-order`, { ids: order }); setPhotos(r.photos); onSaved(); }
    catch (e) { setPhotos(before); setError(errorText(e)); }
  };
  const moveTo = (pid: string, to: number) => {
    const rest = photos.filter((x) => x !== pid);
    const at = Math.max(0, Math.min(rest.length, to));
    if (photos.indexOf(pid) === at) return;
    void reorder([...rest.slice(0, at), pid, ...rest.slice(at)]);
  };
  const [removing, setRemoving] = useState("");
  const [editing, setEditing] = useState("");
  const [dragging, setDragging] = useState("");
  const removePhoto = async (pid: string) => {
    // a first click asks, the second removes (the photo file is deleted for good)
    if (removing !== pid) { setRemoving(pid); return; }
    setRemoving("");
    try { await api("DELETE", `/api/photos/${encodeURIComponent(pid)}`); setPhotos((p) => p.filter((x) => x !== pid)); onSaved(); } catch (e) { setError(errorText(e)); }
  };

  return <Dialog open onOpenChange={(o) => !o && onClose()}>
    {/* columns that can shrink (grid-cols-1, min-w-0): one long text, such as a catalogue link, must never make the window wider than the phone */}
    <DialogContent className="max-h-[92vh] grid-cols-1 gap-4 overflow-x-hidden overflow-y-auto sm:max-w-3xl" onOpenAutoFocus={(e) => e.preventDefault()}>
      <DialogHeader><DialogTitle>{item ? t("Edit item") : f.wishlist ? t("Add to the wishlist") : t("Add an item")}</DialogTitle>
        <DialogDescription>{t("Start with a photo: the AI can then suggest the details.")}</DialogDescription></DialogHeader>
      <div className="grid grid-cols-1 gap-5 md:grid-cols-[240px_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-3">
          <div className="mx-auto grid w-full max-w-60 grid-cols-3 gap-2 sm:max-w-none">
            {photos.map((p, n) => <div key={p} draggable={photos.length > 1} onDragStart={(e) => { setDragging(p); e.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => setDragging("")}
              onDragOver={(e) => { if (dragging && dragging !== p) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); if (dragging && dragging !== p) moveTo(dragging, n); setDragging(""); }}
              className={`group relative overflow-hidden rounded-lg border bg-muted ${n === 0 ? "col-span-3 aspect-square" : "aspect-square"} ${dragging === p ? "opacity-40" : ""} ${dragging && dragging !== p ? "ring-2 ring-primary/30" : ""}`}>
              <button type="button" className="size-full cursor-zoom-in" onClick={() => setViewing(n)} title={t("View photo")} aria-label={t("View photo")}>
                <img src={photoUrl(p)} alt="" className={`pointer-events-none size-full ${n === 0 ? "object-contain" : "object-cover"}`} loading="lazy" draggable={false} /></button>
              <div className="pointer-events-none absolute inset-1 flex flex-col justify-between opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
                <div className="flex justify-between gap-1">
                  <span>{n > 0 && <Button size="icon" variant="secondary" className={`pointer-events-auto ${n === 0 ? "size-6" : "size-5 [&_svg]:size-3"}`} title={t("Make it the cover")} aria-label={t("Make it the cover")} onClick={() => moveTo(p, 0)}><Star /></Button>}</span>
                  <span className={`flex ${n === 0 ? "gap-1" : "gap-0.5"}`}><Button size="icon" variant="secondary" className={`pointer-events-auto ${n === 0 ? "size-6" : "size-5 [&_svg]:size-3"}`} title={t("Edit photo")} aria-label={t("Edit photo")} disabled={busy !== ""} onClick={() => setEditing(p)}><Crop /></Button>
                  <Button size="icon" variant={removing === p ? "destructive" : "secondary"} className={`pointer-events-auto ${n === 0 ? "size-6" : "size-5 [&_svg]:size-3"}`} title={removing === p ? t("Click again to remove") : t("Remove photo")} aria-label={removing === p ? t("Click again to remove") : t("Remove photo")}
                    onClick={() => void removePhoto(p)} onBlur={() => setRemoving((x) => (x === p ? "" : x))}>{removing === p ? <Check /> : <X />}</Button></span>
                </div>
                {photos.length > 1 && <div className="flex justify-between gap-1">
                  <span>{n > 0 && <Button size="icon" variant="secondary" className={`pointer-events-auto ${n === 0 ? "size-6" : "size-5 [&_svg]:size-3"}`} title={t("Move earlier")} aria-label={t("Move earlier")} onClick={() => moveTo(p, n - 1)}><ChevronLeft /></Button>}</span>
                  <span>{n < photos.length - 1 && <Button size="icon" variant="secondary" className={`pointer-events-auto ${n === 0 ? "size-6" : "size-5 [&_svg]:size-3"}`} title={t("Move later")} aria-label={t("Move later")} onClick={() => moveTo(p, n + 1)}><ChevronRight /></Button>}</span>
                </div>}
              </div>
            </div>)}
            {photos.length < 12 && <button type="button" onClick={() => file.current?.click()} disabled={busy !== ""}
              className={`flex flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-sm text-muted-foreground hover:bg-accent/50 ${photos.length ? "aspect-square" : "col-span-3 aspect-square"}`}>
              {busy === "photo" ? <Loader2 className="size-5 animate-spin" /> : <ImagePlus className="size-5" />}{photos.length ? t("Add") : t("Add photos")}</button>}
          </div>
          {photos.length > 1 && <p className="text-xs text-muted-foreground">{t("Drag a photo, or use its arrows, to change the order. The first is the cover.")}</p>}
          <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={(e) => void addPhotos(e.target.files)} />
          <Button variant="outline" disabled={!photos.length || busy !== ""} onClick={() => void suggest()}><Sparkles />{t("Suggest from the photo")}</Button>
          <GoogleLeft tick={busy === "ai" ? -1 : suggestion ? 1 : 0} onPaused={setPausedUntil} />
          {busy === "ai" && aiWait && <>{aiWait.stage === "queued" && (aiWait.ahead ?? 0) > 0
              ? <p className="text-xs text-muted-foreground">{aiWait.ahead === 1 ? t("Waiting in line: 1 photo is ahead of yours.") : t("Waiting in line: {n} photos are ahead of yours.", { n: aiWait.ahead ?? 0 })}</p>
              : aiWait.shared && aiWait.shared.ahead > 0
              // this photo's turn here, but Ollama is busy with requests from the shared AI Queue (other apps)
              ? <p className="text-xs text-muted-foreground">{aiWait.shared.ahead === 1 ? t("Waiting for Ollama: 1 request is ahead of yours ({apps}).", { apps: aiWait.shared.apps.join(", ") }) : t("Waiting for Ollama: {n} requests are ahead of yours ({apps}).", { n: aiWait.shared.ahead, apps: aiWait.shared.apps.join(", ") })}</p>
              : STAGES[aiWait.stage ?? ""] && <p className="text-xs text-muted-foreground">{stageText(aiWait.stage ?? "", aiWait.step)}</p>}
            {reading && <div className="flex flex-col gap-2 rounded-lg border bg-container-inset/60 p-2.5 [&>label]:grid-cols-1">
              <Field label={t("Category")}><Input value={reading.category} maxLength={80} onChange={(e) => setReading({ ...reading, category: e.target.value })} /></Field>
              <Field label={t("Country or region")}><CountryField value={reading.country} onChange={(v) => setReading({ ...reading, country: v })} /></Field>
              <Field label={t("Inscriptions (one per line)")}><Textarea rows={3} className="min-h-0 resize-none" translate="no" value={reading.inscriptions} onChange={(e) => setReading({ ...reading, inscriptions: e.target.value })} /></Field>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={reading.sending} onClick={() => void sendReading(true)}>{reading.sending && <Loader2 className="animate-spin" />}{t("Search with this")}</Button>
                <Button size="sm" variant="ghost" disabled={reading.sending} onClick={() => void sendReading(false)}>{t("Use as read")}</Button>
              </div>
            </div>}
            {aiWait.elapsed > Math.max(300, (aiWait.expected ?? 0) * 1.5) && <p className="text-xs text-muted-foreground">{t("Ollama answers one app at a time, so this takes longer while another app is using it. It keeps working if you close this window, and Suggest from the photo rejoins it.")}</p>}<AiCountdown elapsed={aiWait.elapsed} expected={aiWait.expected} /></>}
            {aiError && <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-2.5 text-sm text-destructive"><TriangleAlert className="mt-0.5 size-4 shrink-0" /><span>{aiError}</span></div>}
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          {/* the details topic by topic, each under its heading (the same topics as the list's columns) */}
          <Group title={t(GROUPS[0]!.title)}>
            <Field label={t("Name")} className="sm:col-span-2"><Input value={f.name} onChange={(e) => set("name")(e.target.value)} maxLength={120} placeholder={t("e.g. Lisbon 2025")} autoFocus={!item} /></Field>
            <Field label={t("Category")}><Input value={f.category} onChange={(e) => set("category")(e.target.value)} placeholder={t("e.g. Lanyard")} maxLength={60} /></Field>
            {(KINDS[kind].area || f.area) && <Field label={t("Area")}><AreaField value={f.area} onChange={set("area")} /></Field>}
            <Field label={t("Quantity")}><Input inputMode="numeric" value={f.quantity} onChange={(e) => set("quantity")(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="1" /></Field>
          </Group>
          <Group title={t(GROUPS[1]!.title)}>
            <Field label={t("Country or region")}><CountryField value={f.country} onChange={set("country")} /></Field>
            <Field label={t("Year or period")}><Input value={f.year} onChange={(e) => set("year")(e.target.value)} maxLength={30} placeholder={t("e.g. 1998 or c. 1990s")} /></Field>
            <Field label={t("Maker or issuer")}><Input value={f.maker} onChange={(e) => set("maker")(e.target.value)} maxLength={120} placeholder={t("e.g. Vista Alegre")} /></Field>
            <Field label={t("Series or edition")}><Input value={f.series} onChange={(e) => set("series")(e.target.value)} maxLength={120} placeholder={t("e.g. Expo 98 official")} /></Field>
            {numbered && <Field label={t("Number in the series")}><Input inputMode="numeric" value={f.seriesNo} onChange={(e) => set("seriesNo")(e.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 4))} placeholder={t("e.g. {x}", { x: "3" })} /></Field>}
            {/* one field for the catalogue (1.8.0): its code, and pasting the page's address keeps the link and reads the code from it */}
            <Field label={t("Catalogue ID / link")} className={numbered ? undefined : "sm:col-span-2"} hint={f.catalogueUrl.trim() ? <span className="flex min-w-0 items-center gap-1"><span className="truncate" translate="no" title={f.catalogueUrl}>{f.catalogueUrl}</span>
                <button type="button" className="shrink-0 rounded p-0.5 hover:bg-accent" title={t("Remove the link")} aria-label={t("Remove the link")} onClick={(e) => { e.preventDefault(); set("catalogueUrl")(""); }}><X className="size-3" /></button></span> : undefined}><div className="flex gap-2">
              <Input value={f.catalogueRef} maxLength={500} placeholder={t("e.g. Colnect 123456, or paste the catalogue page's address")}
                onChange={(e) => { const v = e.target.value; if (/^https?:\/\//i.test(v.trim())) setF((x) => ({ ...x, catalogueUrl: v.trim(), catalogueRef: catalogueCode(v.trim()) || catalogueName(v.trim()) || x.catalogueRef })); else set("catalogueRef")(v.slice(0, 80)); }} />
              {safeUrl(f.catalogueUrl.trim()) && <Button asChild size="icon" variant="outline" className="shrink-0" title={t("Open the catalogue page")}>
                <a href={safeUrl(f.catalogueUrl.trim())!} target="_blank" rel="noopener noreferrer nofollow" aria-label={t("Open the catalogue page")}><ExternalLink /></a></Button>}</div></Field>
          </Group>
          {(() => {
            // the specifications for this kind of collection, plus any the item already has
            const keys = [...new Set([...KINDS[kind].specs, ...(Object.keys(specs) as SpecKey[]).filter((k) => specs[k]?.trim())])];
            return keys.length ? <Group title={t("Specifications")} three={keys.length === 3}>
              {keys.map((k) => <Field key={k} label={t(SPEC_FIELDS[k].label)}><Input value={specs[k] ?? ""} maxLength={80} placeholder={t(SPEC_FIELDS[k].placeholder)} onChange={(e) => setSpecs((x) => ({ ...x, [k]: e.target.value }))} /></Field>)}
            </Group> : null;
          })()}
          <Group title={t(GROUPS[2]!.title)} three>
            <Field label={t("Condition")} hint={CONDITION_HELP[f.condition] ? t(CONDITION_HELP[f.condition]!) : undefined}><NativeSelect value={f.condition} onChange={(e) => set("condition")(e.target.value)}>{CONDITION.map(([v, l]) => <NativeSelectOption key={v} value={v} title={CONDITION_HELP[v] ? t(CONDITION_HELP[v]) : undefined}>{t(l)}</NativeSelectOption>)}</NativeSelect></Field>
            <Field label={t("Rarity")} hint={RARITY_HELP[f.rarity] ? t(RARITY_HELP[f.rarity]!) : undefined}><NativeSelect value={f.rarity} onChange={(e) => set("rarity")(e.target.value)}>{[...RARITY, ...OLD_RARITY.filter(([v]) => v === f.rarity)].map(([v, l]) => <NativeSelectOption key={v} value={v} title={RARITY_HELP[v] ? t(RARITY_HELP[v]) : undefined}>{t(l)}</NativeSelectOption>)}</NativeSelect></Field>
            <Field label={t("Estimated value (€)")}><Input inputMode="decimal" value={f.value} onChange={(e) => set("value")(e.target.value)} placeholder="10,00" /></Field>
          </Group>
          <Group title={t(GROUPS[3]!.title)} three>
            <Field label={t("Got it")}><Input value={f.acquiredOn} onChange={(e) => set("acquiredOn")(e.target.value)} placeholder="2025-08" maxLength={10} title={t("Year, month (2025-08) or date")} /></Field>
            <Field label={t("How")}><NativeSelect value={f.how} onChange={(e) => set("how")(e.target.value)}>{HOW.map(([v, l]) => <NativeSelectOption key={v} value={v}>{t(l)}</NativeSelectOption>)}</NativeSelect></Field>
            <Field label={t("Price (€)")}><Input inputMode="decimal" value={f.price} onChange={(e) => set("price")(e.target.value)} placeholder="6,00" /></Field>
          </Group>
          {!!fields?.length && <Group title={t(GROUPS[4]!.title)}>
            {fields.map((fd) => <Field key={fd.id} label={<span translate="no">{fd.name}</span>}><Input value={extra[fd.id] ?? ""} maxLength={200} onChange={(e) => setExtra((x) => ({ ...x, [fd.id]: e.target.value }))} /></Field>)}
          </Group>}
          <Group title={t(GROUPS[5]!.title)}>
            <Field label={t("Kept where")}><Input value={f.keptAt} onChange={(e) => set("keptAt")(e.target.value)} maxLength={120} placeholder={t("e.g. Board 2")} /></Field>
            <Field label={t("Collection")}><NativeSelect value={f.collectionId} onChange={(e) => set("collectionId")(e.target.value)}>{collections.map((c) => <NativeSelectOption key={c.id} value={c.id} translate="no">{c.name}</NativeSelectOption>)}</NativeSelect></Field>
            <Field label={t("Notes")} className="sm:col-span-2"><Textarea rows={2} value={f.notes} onChange={(e) => set("notes")(e.target.value)} maxLength={2000} /></Field>
          </Group>
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={f.wishlist} onCheckedChange={(v) => set("wishlist")(v === true)} />{t("On my wishlist (I don't have it yet)")}</label>
          <ErrorText msg={error} />
        </div>
      </div>
      {suggestion && <SuggestionCard s={suggestion.s} by={suggestion.provider === "ollama" ? t("By {x}, on your Umbrel", { x: suggestion.model }) : suggestion.provider === "gemini" ? t("By {x} (Google Gemini)", { x: suggestion.model }) : t("By {x} (Anthropic)", { x: suggestion.model })}
        onUse={() => {
          const s = suggestion.s;
          const mid = s.valueAvgCents ?? (s.valueLowCents !== null && s.valueHighCents !== null ? Math.round((s.valueLowCents + s.valueHighCents) / 2) : null);
          // the collection's own fields with these names get the suggestion too (older collections made their own "Country", "Year"…)
          const own = (re: RegExp) => fields?.find((x) => re.test(x.name.trim()));
          const into: [RegExp, string][] = [[/^(country|country of origin|pa[ií]s|pa[ií]s de origem)$/i, s.country], [/^(place|city|local|cidade|localidade)$/i, s.place],
            [/^(year|ano|period|per[ií]odo)$/i, s.year], [/^(maker|manufacturer|issuer|fabricante|emissor)$/i, s.maker], [/^(series|edition|s[eé]rie|edi[cç][aã]o)$/i, s.series]];
          for (const [re, v] of into) { const fd = own(re); if (fd && v?.trim()) setExtra((x) => ({ ...x, [fd.id]: v.trim().slice(0, 200) })); }
          // 1.21.0: every field the AI found replaces what's there; a field it left empty keeps yours,
          // Notes are never touched, and nothing is saved until you press Save
          const got = (v: string | null | undefined) => (v ?? "").trim();
          setF((x) => ({ ...x, name: got(s.name) ? got(s.name).slice(0, 120) : x.name,
            rarity: got(s.rarity) || x.rarity, value: mid !== null ? centsText(mid) : x.value,
            category: got(s.category) ? (got(s.category)[0]!.toUpperCase() + got(s.category).slice(1)).slice(0, 60) : x.category,
            country: got(s.country) ? got(s.country).slice(0, 60) : x.country,
            condition: CONDITION.some(([v]) => v && v === s.condition) ? s.condition : x.condition,
            year: got(s.year) ? got(s.year).slice(0, 30) : x.year, maker: got(s.maker) ? got(s.maker).slice(0, 120) : x.maker,
            series: got(s.series) ? got(s.series).slice(0, 120) : x.series,
            catalogueRef: got(s.catalogueRef) ? got(s.catalogueRef).slice(0, 80) : x.catalogueRef,
            catalogueUrl: safeUrl(got(s.catalogueUrl)) ? got(s.catalogueUrl) : got(s.catalogueRef) ? "" : x.catalogueUrl }));
          // the specifications this kind of item has (1.19.1), from the photo, in the form's language
          const kinds = KINDS[kindOf(collections.find((c) => c.id === f.collectionId), got(s.category) || f.category)].specs;
          const fromPhoto: Partial<Record<SpecKey, string>> = { material: s.specs?.material, colours: s.specs?.colours, hardware: s.specs?.hardware, attachment: s.specs?.attachment };
          setSpecs((x) => { const y = { ...x }; for (const k of kinds) { const v = fromPhoto[k]?.trim(); if (v) y[k] = (lang === "pt-PT" ? specInPortuguese(v) : v).slice(0, 80); } return y; });
          if (s.report) setAiReport(s.report);
          setSuggestion(null);
          notify(t("Replaced with what the AI found: check the details, then Save."));
        }} onAgain={() => void suggest()} onClose={() => setSuggestion(null)} />}
      {/* a kept report from a search Google paused: one tap to search again (1.25.0) */}
      {aiReport.includes("**Google Search through Gemini:** paused until") && !suggestion && busy !== "ai" && photos.length > 0 && <RetrySearch until={pausedUntil} onRetry={() => void suggest()} disabled={busy !== ""} />}
      {aiReport && !suggestion && <details className="group rounded-lg border p-3">
        <summary className="cursor-pointer text-sm font-medium select-none">{t("AI report")}</summary>
        <div className="mt-3 max-h-96 overflow-y-auto pr-1"><Report text={aiReport} pt={lang === "pt-PT"} dictionary={translateShown} /></div>
        <Button size="sm" variant="ghost" className="mt-2 text-muted-foreground" onClick={() => setAiReport("")}>{t("Remove the report")}</Button>
      </details>}
      {enhancing && <PhotoEnhancer photoId={enhancing} onClose={() => setEnhancing("")} onSaved={(list) => { setPhotos(list); onSaved(); }} />}
      {editing && <PhotoEditor photoId={editing} onClose={() => setEditing("")} onSaved={(_id, list) => { setPhotos(list); onSaved(); }}
        onEnhance={() => { setEnhancing(editing); setEditing(""); }} enhanceOff={photos.length >= 12 ? t("An item has at most 12 photos. Remove one first.") : ""} />}
      {viewing !== null && <PhotoViewer photos={photos} start={viewing} title={f.name || t("Photos")} onClose={() => setViewing(null)} />}
      <DialogFooter className="flex-row flex-wrap items-center gap-2 sm:justify-between">
        <span>{id && <ConfirmButton confirmText={t("Delete this item?")} onConfirm={async () => { try { await api("DELETE", `/api/items/${encodeURIComponent(id)}`); notify(t("Item deleted")); onSaved(); onClose(); } catch (e) { setError(errorText(e)); } }}><Trash2 />{t("Delete")}</ConfirmButton>}</span>
        <span className="flex gap-2"><Button variant="ghost" onClick={onClose}>{t("Cancel")}</Button><Button disabled={busy !== ""} onClick={() => void save()}>{busy === "save" && <Loader2 className="animate-spin" />}{t("Save")}</Button></span>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

/** What a similar item's picture shows beside your photo (1.27.0). */
const MATCH: Record<string, [string, string]> = {
  same: ["Same item", "bg-positive/15 text-positive"], alike: ["Looks the same", "bg-amber-500/15 text-amber-700 dark:text-amber-400"],
  variant: ["Another design", "bg-muted text-muted-foreground"], different: ["Another thing", "bg-muted text-muted-foreground"],
};
const LEVELS: Record<string, [string, string]> = {
  high: ["High", "bg-positive/15 text-positive"], medium: ["Medium", "bg-amber-500/15 text-amber-700 dark:text-amber-400"],
  low: ["Low", "bg-orange-500/15 text-orange-700 dark:text-orange-400"], unverified: ["Unverified", "bg-muted text-muted-foreground"],
};

/** What the AI found: the key facts, three confidence ratings, both descriptions and the whole report; "Use it" fills the form (nothing is saved until Save). */
/** Google searches left (1.21.0): Google has no API for what's left, so this is the app's own count, shown
 *  next to Suggest from the photo while Gemini searches Google. Read again after each suggestion. */
function GoogleLeft({ tick, onPaused }: { tick: number; onPaused: (until: number | null) => void }) {
  const [u, setU] = useState<{ day: number; month: number } | null>(null);
  useEffect(() => {
    if (tick < 0) return;
    let live = true;
    api<{ provider: string; googleSearch: boolean; googlePausedUntil?: number | null; geminiUsage?: { left: { day: number; month: number } } }>("GET", "/api/settings/ai")
      .then((a) => { if (!live) return; onPaused(a.googlePausedUntil ?? null); setU(a.provider === "gemini" && a.googleSearch && a.geminiUsage ? a.geminiUsage.left : null); })
      .catch(() => { if (live) setU(null); });
    return () => { live = false; };
  }, [tick, onPaused]);
  if (!u) return null;
  return <p className="text-xs text-muted-foreground">{t("Google searches left (an estimate, counted by this app): {d} today, {m} this month.", { d: num(u.day), m: num(u.month) })}{" "}
    <a href="https://aistudio.google.com/usage?timeRange=last-28-days&tab=rate-limit" target="_blank" rel="noopener noreferrer" className="whitespace-nowrap text-primary underline underline-offset-2">{t("Check in Google AI Studio")}</a></p>;
}

function SuggestionCard({ s, by, onUse, onAgain, onClose }: { s: Suggestion; by: string; onUse: () => void; onAgain: () => void; onClose: () => void }) {
  const lang = useLang();
  const sp = (v: string | undefined) => (v ? (lang === "pt-PT" ? specInPortuguese(v) : v) : "");
  // what was found, topic by topic, each with the websites it came from
  const from = (k: keyof Suggestion["from"]) => { const h = s.from?.[k] ?? []; return h.length ? (h[0] === "photo" ? t("printed on the item") : h[0] === "collection" ? t("as in this collection") : h.join(", ")) : ""; };
  const value = s.valueLowCents !== null && s.valueHighCents !== null ? (s.valueLowCents === s.valueHighCents ? euros(s.valueLowCents)
    : s.valueAvgCents != null ? t("{x} on average ({y} – {z})", { x: euros(s.valueAvgCents), y: euros(s.valueLowCents), z: euros(s.valueHighCents) }) : `${euros(s.valueLowCents)} – ${euros(s.valueHighCents)}`) : "";
  // after a web search, a detail no page about this item gives is "Unknown", never a guess (1.9.0)
  const unknown = s.research?.searched ? <span className="text-muted-foreground">{t("Unknown")}</span> : "";
  const groups: [string, [string, ReactNode, string, boolean][]][] = [
    [GROUPS[0]!.title, [[t("Category"), s.category, "", true], [t("Material / finish"), sp(s.specs?.material), s.specs?.material ? t("shown on the item") : "", false], [t("Colours"), sp(s.specs?.colours), s.specs?.colours ? t("shown on the item") : "", false]]],
    [GROUPS[1]!.title, [[t("Year or period"), s.year || unknown, from("year"), true], [t("Maker or issuer"), s.maker || unknown, from("maker"), true], [t("Series or edition"), s.series || unknown, from("series"), true],
      [t("Catalogue reference"), !s.catalogueRef ? unknown : (safeUrl(s.catalogueUrl) ? <a href={safeUrl(s.catalogueUrl)!} target="_blank" rel="noopener noreferrer nofollow" className="text-primary underline underline-offset-2">{s.catalogueRef}</a> : s.catalogueRef), from("catalogue"), true],
      [t("Country"), s.country, s.country ? t("shown on the item") : "", true], [t("Place"), s.place, s.place ? t("shown on the item") : "", true]]],
    [GROUPS[2]!.title, [[t("Condition"), s.condition ? t(labelOf(CONDITION, s.condition) || s.condition) : "", "", false], [t("Rarity"), s.rarity ? t(labelOf(RARITY, s.rarity) || s.rarity) : unknown, from("rarity"), false],
      [t("Estimated value"), value || unknown, from("value"), true]]],
  ];
  const shown = groups.map(([g, rows]) => [g, rows.filter(([, v]) => !!v)] as const).filter(([, rows]) => rows.length);
  const r = s.research;
  const blocked = r?.refusal?.kind === "blocked" && r.retryAt === undefined ? r.refusal : null;
  const ratings: [string, Rating][] = r ? [[t("Visual identification"), r.visual], [t("Historical verification"), r.historical], ...(r.provenance.level === "unverified" ? [] : [[t("Object provenance"), r.provenance] as [string, Rating]])] : [];
  return <div className="flex flex-col gap-3 rounded-lg bg-gradient-to-br from-violet-500/10 to-blue-500/10 p-4 text-sm ring-1 ring-violet-500/20">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0"><p className="font-medium" translate="no">{s.name || t("Not identified")}</p><p className="text-xs text-muted-foreground">{by} · {r?.searched ? t("{n} sources, {m} facts verified", { n: r.sources, m: r.verified }) : t("Not checked on the web")}</p>
        {r?.geminiLeft && <p className="text-xs text-muted-foreground">{t("Google searches left: {d} of {cd} today, {m} of {cm} this month (counted here)", { d: num(r.geminiLeft.day), cd: num(r.geminiLeft.capDay), m: num(r.geminiLeft.month), cm: num(r.geminiLeft.capMonth) })}{r.geminiLeft.refused ? ` · ${t("{n} refused by Google today", { n: num(r.geminiLeft.refused) })}` : ""}</p>}</div>
      <Button size="icon" variant="ghost" className="size-7 shrink-0" onClick={onClose} title={t("Close")} aria-label={t("Close")}><X /></Button>
    </div>
    {shown.length > 0 && <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1 text-xs">
      {shown.map(([g, rows], n) => <div key={g} className="contents">
        <dt className={`col-span-2 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase ${n ? "mt-2" : ""}`}>{t(g)}</dt>
        {rows.map(([k, v, src, raw]) => <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt>
          <dd className="min-w-0 break-words"><span translate={raw ? "no" : undefined}>{v}</span>{src && <span className="ml-1.5 text-muted-foreground" translate="no">· {src}</span>}</dd></div>)}
      </div>)}
    </dl>}
    {blocked && <GoogleBlocked r={blocked} onRetry={onAgain} />}
    {r?.retryAt !== undefined && <><RetrySearch until={r.retryAt} onRetry={onAgain} />{r.refusal && <GoogleAnswer r={r.refusal} />}</>}
    {ratings.length > 0 && <div className="grid gap-2 sm:grid-cols-3">{ratings.map(([label, x]) => { // not checked because Google was paused isn't "Unverified": the search can still be done (1.25.0)
      const [word, cls] = r?.retryAt !== undefined && x.level === "unverified" ? ["Search paused", "bg-amber-500/15 text-amber-700 dark:text-amber-400"] : blocked && x.level === "unverified" ? ["Search blocked", "bg-red-500/15 text-red-700 dark:text-red-400"] : LEVELS[x.level] ?? LEVELS.unverified!;
      return <div key={label} className="flex flex-col gap-1 rounded-md bg-card/60 p-2.5">
        <span className="text-xs whitespace-nowrap text-muted-foreground">{label}</span>
        <span className={`self-start rounded px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap ${cls}`}>{t(word)}</span>
        <p className="text-xs leading-snug">{x.parts ? x.parts.map((p) => t(p.k, p.v)).join(" ") : x.why}</p></div>; })}</div>}
    {s.similar?.length > 0 && <div className="flex flex-col gap-1 text-xs"><p className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{t("Similar items found")}</p>
      <ul className="flex flex-col gap-1.5">{s.similar.map((x) => { const href = safeUrl(x.url), m = x.match ? MATCH[x.match] : undefined; return href && <li key={href} className="flex min-w-0 items-center gap-2.5">
        {s.similar.some((y) => y.thumb) && (x.thumb?.startsWith("data:image/jpeg;base64,") ? <img src={x.thumb} alt="" className="size-12 shrink-0 rounded-md bg-card object-contain" /> : <span className="size-12 shrink-0 rounded-md bg-card/60" />)}
        <span className="flex min-w-0 flex-col items-start gap-0.5"><a href={href} target="_blank" rel="noopener noreferrer nofollow" className="max-w-full truncate text-primary underline underline-offset-2" translate="no">{x.title}</a>
          <span className="flex max-w-full items-center gap-1.5 text-muted-foreground">{m && <span className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap ${m[1]}`}>{t(m[0])}</span>}<span className="truncate" translate="no">{new URL(href).hostname.replace(/^www\./, "")}</span></span></span></li>; })}</ul></div>}
    {s.report && <details className="rounded-md bg-card/60 p-3"><summary className="cursor-pointer text-xs font-medium select-none">{t("Full report, with verified facts and sources")}</summary>
      <div className="mt-2 max-h-96 overflow-y-auto pr-1" translate="no"><Report text={s.report} pt={lang === "pt-PT"} dictionary={translateShown} /></div></details>}
    <div className="flex flex-wrap gap-2"><Button size="sm" onClick={onUse}>{t("Use it")}</Button><Button size="sm" variant="outline" onClick={onAgain}>{t("Try again")}</Button></div>
  </div>;
}

/** One topic of the item form under its heading: a short label with a line to the right, then its fields side by side. */
function Group({ title, three = false, children }: { title: string; three?: boolean; children: ReactNode }) {
  return <section className="flex flex-col gap-3" aria-label={title}>
    <h3 className="flex items-center gap-3 text-[11px] font-semibold tracking-wide whitespace-nowrap text-muted-foreground uppercase">{title}<span className="h-px flex-1 bg-border" /></h3>
    <FormGrid className={`grid-cols-1 [&>label]:min-w-0 [&>label]:grid-cols-1 ${three ? "sm:grid-cols-3 lg:grid-cols-3" : "sm:grid-cols-2 lg:grid-cols-2"}`}>{children}</FormGrid>
  </section>;
}
