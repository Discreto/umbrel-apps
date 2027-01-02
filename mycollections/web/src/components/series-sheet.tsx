/**
 * A series as a collector's catalogue shows it (1.28.0): its details on top, then its items framed and in number order, the
 * ones you miss as empty places. Pressing an item opens it; pressing an empty place adds that one.
 */
import { ImageOff, ImagePlus, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { ErrorText, Field, FormGrid } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import { euros, logoFrom, photoUrl, type Item, type SeriesInfo } from "@/lib/collections";
import { locale, plural, t } from "@/lib/i18n";
import { KINDS, type Kind, type SeriesDetail } from "@/lib/kinds";
import { seriesMonth, seriesSheet, type SheetPlace } from "@/lib/sheet";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

/** The strip of details under the header, in order; the kind of collection says which ones its series have (kinds.ts). */
const DETAILS = [["weight", "Weight"], ["closure", "Seal"], ["printer", "Printer"], ["packer", "Packer"]] as const;
const FRAME = "border-2 border-foreground/70";
/** "2007-06" → "Jun 2007", "jun. 2007": short, so the three facts fit beside each other on a phone. */
const shortMonth = (ym: string) => { const d = new Date(`${ym}-15T12:00:00Z`); return `${d.toLocaleDateString(locale(), { month: "short", timeZone: "UTC" })} ${ym.slice(0, 4)}`; };
const initials = (s: string) => s.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
const Logo = ({ src, maker, className }: { src: string; maker: string; className?: string }) => src.startsWith("data:image/jpeg;base64,")
  ? <span className={cn("flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white ring-1 ring-border", className)}><img src={src} alt="" className="size-full object-contain" /></span>
  : <span className={cn("flex shrink-0 items-center justify-center rounded-lg bg-muted text-xl font-semibold text-muted-foreground", className)} aria-hidden="true" translate="no">{initials(maker)}</span>;

export function SeriesSheet({ name, maker, items, valueCents, info, kind, whole, onOpen, onAdd, onEdit }: { name: string; maker: string; items: Item[]; valueCents: number | null; info?: SeriesInfo; kind: Kind; whole: boolean;
  onOpen: (i: Item, list: Item[]) => void; onAdd: (no: number | null) => void; onEdit: () => void }) {
  const total = info?.total ?? null, numbered = info?.numbered ?? KINDS[kind].numbered, sheet = seriesSheet(items, total, whole, numbered);
  const inOrder = sheet.places.flatMap((p) => (p.item ? [p.item] : []));
  const month = info ? seriesMonth(info.date) : null;
  const facts = [whole && total && sheet.have <= total ? t("{n} of {m}", { n: sheet.have, m: total }) : plural(items.length, "{n} item", "{n} items"), info?.size, month ? shortMonth(month) : info?.date].filter((x): x is string => !!x);
  const details = DETAILS.flatMap(([k, label]) => (info?.[k] ? [[label, info[k]] as const] : []));
  return <div className="flex flex-col gap-2">
    <section className={cn("overflow-hidden rounded-xl bg-card", FRAME)} aria-label={name}>
      <div className="flex items-stretch gap-3 p-2.5">
        <Logo src={info?.logo ?? ""} maker={maker || name} className="size-16 sm:size-20" />
        <div className="flex min-w-0 flex-1 flex-col justify-center">
          <div className="flex min-w-0 items-start gap-1"><h2 className="line-clamp-2 min-w-0 flex-1 text-lg leading-tight font-semibold break-words sm:text-xl" translate="no">{name}</h2>
            <Button size="icon" variant="ghost" className="-my-1 size-7 shrink-0" onClick={onEdit} title={t("Series details")} aria-label={t("Series details")}><Pencil /></Button></div>
          <p className="mt-1 flex items-baseline justify-between gap-2 border-t border-foreground/40 pt-1 text-sm" style={info?.colour ? { borderColor: info.colour } : undefined}>
            <span className="min-w-0 truncate text-muted-foreground" translate="no">{maker}</span>{info?.ref && <span className="max-w-[60%] shrink-0 truncate font-semibold tabular-nums" translate="no">{info.ref}</span>}</p>
        </div>
        <Facts list={facts} className="hidden shrink-0 flex-col justify-center gap-1 sm:flex" />
      </div>
      <Facts list={facts} className="grid auto-cols-fr grid-flow-col gap-1.5 px-2.5 pb-2.5 sm:hidden" />
      {details.length > 0 && <dl className={cn("grid grid-cols-2 gap-x-4 gap-y-0.5 px-3 py-1.5 text-xs text-white sm:flex sm:justify-between", !info?.colour && "bg-neutral-700")} style={info?.colour ? { background: info.colour } : undefined}>
        {details.map(([k, v]) => <div key={k} className="flex min-w-0 gap-1"><dt className="font-semibold whitespace-nowrap">{t(k)}:</dt><dd className="truncate" translate="no" title={v}>{v}</dd></div>)}</dl>}
    </section>
    {whole && total && sheet.unnumbered > 0 ? <Hint>{plural(sheet.unnumbered, "{n} item has no number in the series yet. Edit it to add the number, and the ones you miss show here.", "{n} items have no number in the series yet. Edit them to add the number, and the ones you miss show here.")}</Hint>
      : whole && numbered && !total ? <Hint>{t("Add how many items the series has, under Series details, to see the ones you miss.")}</Hint> : null}
    {numbered ? <Frames places={sheet.places} onOpen={(i) => onOpen(i, inOrder)} onAdd={onAdd} /> : <ItemCards items={inOrder} onOpen={(i) => onOpen(i, inOrder)} onAdd={whole ? () => onAdd(null) : undefined} />}
    {valueCents !== null && <p className="text-right text-xs text-muted-foreground tabular-nums">{t("worth about {x}", { x: euros(valueCents) })}</p>}
  </div>;
}
/**
 * Items without an order (1.30.1): larger pictures, whole, two beside each other on a phone, with the name and `sub` below.
 * A lanyard is long and thin, so it needs more room than a sugar packet. `onAdd` gives a last empty place.
 */
export function ItemCards({ items, onOpen, onAdd, sub }: { items: Item[]; onOpen: (i: Item) => void; onAdd?: () => void; sub?: (i: Item) => string }) {
  return <ul className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(12rem,1fr))]">
    {items.map((i) => <li key={i.id} className="min-w-0"><button type="button" onClick={() => onOpen(i)} title={i.name} className="group flex w-full min-w-0 flex-col gap-1.5 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <span className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg bg-muted ring-1 ring-border">{i.photos[0] ? <img src={photoUrl(i.photos[0])} alt="" loading="lazy" className="size-full object-contain transition-transform duration-300 group-hover:scale-[1.03]" />
        : <ImageOff className="size-8 text-muted-foreground" />}</span>
      <span className="line-clamp-2 text-sm font-medium break-words" translate="no">{i.name}</span>
      {sub?.(i) && <span className="-mt-1 truncate text-xs text-muted-foreground" translate="no">{sub(i)}</span>}</button></li>)}
    {onAdd && <li><button type="button" onClick={onAdd} title={t("Add an item")} aria-label={t("Add an item")} className="flex aspect-square w-full items-center justify-center rounded-lg border-2 border-dashed border-foreground/25 text-muted-foreground outline-none hover:border-foreground/50 focus-visible:ring-2 focus-visible:ring-ring"><Plus className="size-6 opacity-60" /></button></li>}
  </ul>;
}
/** Items framed like a catalogue's pictures, with their number (if they have one) and name; the ones missing are empty places. */
function Frames({ places, onOpen, onAdd }: { places: SheetPlace<Item>[]; onOpen: (i: Item) => void; onAdd: (no: number) => void }) {
  const empty = (no: number) => { const label = t("Add number {n}", { n: no }); return <button type="button" onClick={() => onAdd(no)} title={label} aria-label={label}
    className="w-full border-2 border-dashed border-foreground/25 p-[3px] text-muted-foreground outline-none hover:border-foreground/50 focus-visible:ring-2 focus-visible:ring-ring"><span className="flex aspect-[4/5] w-full items-center justify-center border border-transparent"><Plus className="size-5 opacity-60" /></span></button>; };
  return <section className={cn("rounded-xl bg-card p-2.5 sm:p-4", FRAME)}>
      <ol className="grid grid-cols-3 gap-x-2.5 gap-y-2 sm:grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] sm:gap-x-4">
        {places.map(({ no, item }) => <li key={item?.id ?? `no-${no}`} className="flex min-w-0 flex-col items-center gap-0.5">
          {item ? <button type="button" onClick={() => onOpen(item)} title={item.name} className={cn("w-full bg-white p-[3px] outline-none focus-visible:ring-2 focus-visible:ring-ring", FRAME)}>
              <span className="flex aspect-[4/5] w-full items-center justify-center overflow-hidden border border-neutral-300">{item.photos[0] ? <img src={photoUrl(item.photos[0])} alt={item.name} loading="lazy" className="size-full object-contain" />
                : <span className="line-clamp-4 px-1 text-xs break-words text-neutral-600" translate="no">{item.name}</span>}</span></button>
            : empty(no!)}
          {no !== null && <span className={cn("text-xs tabular-nums", item ? "font-semibold" : "text-muted-foreground")} translate="no">{String(no).padStart(2, "0")}</span>}
          {item && <span className="w-full truncate text-center text-[11px] leading-tight text-muted-foreground" translate="no" title={item.name}>{item.name}</span>}
        </li>)}
      </ol>
    </section>;
}
const Hint = ({ children }: { children: ReactNode }) => <p className="px-1 text-xs text-muted-foreground">{children}</p>;
const Facts = ({ list, className }: { list: string[]; className?: string }) => <ul className={cn("text-center text-sm", className)}>
  {list.map((x) => <li key={x} className="min-w-0 rounded-md border border-foreground/50 px-2 py-0.5 tabular-nums" translate="no" title={x}><span className="block truncate">{x}</span></li>)}</ul>;

/** The series' own details: what a catalogue says of it, and the maker's logo. */
export function SeriesDialog({ collectionId, name, maker, info, kind, onClose, onSaved }: { collectionId: string; name: string; maker: string; info?: SeriesInfo; kind: Kind; onClose: () => void; onSaved: (name: string, maker: string) => void }) {
  const k = KINDS[kind];
  const [f, setF] = useState({ name, maker, total: info?.total ? String(info.total) : "", ref: info?.ref ?? "", size: info?.size ?? "", date: info?.date ?? "", weight: info?.weight ?? "", closure: info?.closure ?? "", printer: info?.printer ?? "", packer: info?.packer ?? "" });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const [numbered, setNumbered] = useState(info?.numbered ?? k.numbered);
  // the details this kind of series has, and any it already has a value for
  const has = (x: SeriesDetail) => k.series.includes(x) || !!info?.[x];
  // undefined = keep the logo it has, null = remove it
  const [logo, setLogo] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const shown = logo === undefined ? info?.logo ?? "" : logo ? `data:image/jpeg;base64,${logo}` : "";
  const fail = (e: unknown) => setError(e instanceof ApiError || e instanceof Error ? t(e.message) : t("Something went wrong."));
  const save = async () => {
    setError(""); setBusy(true);
    try {
      const { total, name: newName, maker: newMaker, ...texts } = f;
      if (!newName.trim()) throw new Error("Give the series a name.");
      const rename = newName.trim() !== name || newMaker.trim() !== maker ? { series: newName.trim(), maker: newMaker.trim() } : undefined;
      await api("PUT", `/api/collections/${encodeURIComponent(collectionId)}/series`, { maker, series: name, ...(rename ? { rename } : {}), numbered: numbered === k.numbered ? null : numbered, total: total ? Number(total) : null, ...Object.fromEntries(Object.entries(texts).map(([k, v]) => [k, v.trim()])), ...(logo !== undefined ? { logo } : {}) });
      notify(t("Saved")); onSaved(newName.trim(), newMaker.trim()); onClose();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return <Dialog open onOpenChange={(o) => !o && onClose()}>
    <DialogContent className="max-h-[90vh] gap-4 overflow-y-auto sm:max-w-lg" onOpenAutoFocus={(e) => e.preventDefault()}>
      <DialogHeader><DialogTitle>{t("Series details")}</DialogTitle><DialogDescription translate="no">{[name, maker].filter(Boolean).join(" · ")}</DialogDescription></DialogHeader>
      <div className="flex items-center gap-3"><Logo src={shown} maker={maker || name} className="size-16" />
        <div className="flex gap-1.5"><Button type="button" variant="outline" size="sm" onClick={() => file.current?.click()}><ImagePlus />{shown ? t("Change logo") : t("Add a logo")}</Button>
          {shown && <Button type="button" variant="ghost" size="icon" className="size-8" onClick={() => setLogo(null)} title={t("Remove the logo")} aria-label={t("Remove the logo")}><Trash2 /></Button>}</div>
        <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ""; if (x) { setError(""); logoFrom(x).then(setLogo, fail); } }} /></div>
      <form id="series-form" onSubmit={(e) => { e.preventDefault(); void save(); }}><FormGrid className="grid-cols-2 sm:grid-cols-2 lg:grid-cols-2 [&>label]:min-w-0">
        <Field label={t("Series name")} className="col-span-2"><Input value={f.name} onChange={set("name")} maxLength={120} required /></Field>
        <Field label={t("Maker or issuer")} className="col-span-2"><Input value={f.maker} onChange={set("maker")} maxLength={120} /></Field>
        <label className="col-span-2 flex items-center gap-2 text-sm"><Checkbox checked={numbered} onCheckedChange={(v) => setNumbered(v === true)} />{t("Its items are numbered")}</label>
        <Field label={t("Items in the series")}><Input inputMode="numeric" value={f.total} onChange={(e) => set("total")({ target: { value: e.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 4) } })} placeholder={t("e.g. {x}", { x: "18" })} /></Field>
        {has("ref") && <Field label={t("Series reference")}><Input value={f.ref} onChange={set("ref")} maxLength={60} placeholder={t("e.g. {x}", { x: "S.2007.24" })} /></Field>}
        {has("size") && <Field label={t(k.size)}><Input value={f.size} onChange={set("size")} maxLength={40} placeholder={t("e.g. {x}", { x: k.sizeHint })} /></Field>}
        <Field label={t("Series date")}><Input value={f.date} onChange={set("date")} maxLength={30} placeholder="06/2007" /></Field>
        {DETAILS.filter(([x]) => has(x)).map(([x, label]) => <Field key={x} label={t(label)}><Input value={f[x]} onChange={set(x)} maxLength={x === "weight" ? 40 : 60} /></Field>)}
      </FormGrid></form>
      <ErrorText msg={error} />
      <DialogFooter><Button variant="ghost" onClick={onClose}>{t("Cancel")}</Button><Button type="submit" form="series-form" disabled={busy}>{busy && <Loader2 className="animate-spin" />}{t("Save")}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
