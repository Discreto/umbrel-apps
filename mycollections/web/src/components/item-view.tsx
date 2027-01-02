/**
 * An item as you open it: its photos and the details you filled in, topic by topic, read-only. Edit opens the
 * form (item-dialog.tsx); nothing here changes the item.
 * 1.23.0, like MyGallery's photo viewer: full screen, only the photo (zoom with pinch, double-tap or the wheel), back
 * at the top left and Info and Edit at the top right. Info opens the details beside the photo (below it on a phone).
 * Swipe or the arrow keys go to the next item of the list you opened it from; I shows or hides Info.
 */
import { areaName } from "@/lib/areas";
import { PlaceText } from "@/lib/countries";
import { ArrowLeft, ChevronLeft, ChevronRight, ExternalLink, Heart, Info, Package, Pencil, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ZoomPhoto } from "@/components/zoom-photo";
import { Report } from "@/components/report";
import { CONDITION, GROUPS, HOW, OLD_RARITY, RARITY, SPEC_FIELDS, euros, labelOf, photoUrl, safeUrl, type Collection, type FieldDef, type Item, type SpecKey } from "@/lib/collections";
import { t, translateShown, useLang } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** One detail: its label, its value, and whether the value is the owner's own text (not translated, kept as typed). */
type Row = { label: string; value: ReactNode; raw?: boolean; wide?: boolean };

const wide = () => typeof window !== "undefined" && window.matchMedia?.("(min-width: 1024px)").matches;

export function ItemView({ item, list, onMove, collections, fields, onEdit, onClose }:
  { item: Item; list?: Item[]; onMove?: (i: Item) => void; collections: Collection[]; fields?: FieldDef[]; onEdit: () => void; onClose: () => void }) {
  const [photo, setPhoto] = useState(0);
  // Info starts open on a wide screen, where it sits beside the photo; on a phone the photo comes first
  const [info, setInfo] = useState(wide);
  const items = list?.some((x) => x.id === item.id) ? list : [item];
  const at = items.findIndex((x) => x.id === item.id);
  const go = (d: number) => { const n = items[at + d]; if (n && onMove) { setPhoto(0); onMove(n); } };
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input, textarea, select, [contenteditable]")) return;
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
      if (e.key === "i" || e.key === "I") setInfo((x) => !x);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  });
  const src = item.photos[Math.min(photo, item.photos.length - 1)];
  const round = "rounded-full text-white hover:bg-white/15 hover:text-white";

  return <Dialog open onOpenChange={(o) => !o && onClose()}>
    <DialogContent showCloseButton={false} className="top-0 left-0 flex h-[100dvh] max-h-none w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 bg-black p-0 shadow-none sm:max-w-none lg:flex-row"
      onOpenAutoFocus={(e) => e.preventDefault()}>
      <DialogTitle className="sr-only" translate="no">{item.name}</DialogTitle>
      <DialogDescription className="sr-only">{items.length > 1 ? t("Item {n} of {m}", { n: at + 1, m: items.length }) : item.collectionName ?? ""}</DialogDescription>
      <div className="relative flex min-h-0 flex-1 flex-col bg-black">
        <div className="relative min-h-0 flex-1">
          {src ? <ZoomPhoto key={src} src={photoUrl(src)} alt={item.name} onSwipe={items.length > 1 ? go : undefined} />
            : <div className="flex size-full flex-col items-center justify-center gap-2 text-sm text-white/70"><Package className="size-8" />{t("No photos yet")}</div>}
          {at > 0 && <Button size="icon" variant="ghost" className={cn("absolute top-1/2 left-3 hidden -translate-y-1/2 bg-black/30 sm:flex", round)} title={t("Previous")} aria-label={t("Previous")} onClick={() => go(-1)}><ChevronLeft /></Button>}
          {at < items.length - 1 && <Button size="icon" variant="ghost" className={cn("absolute top-1/2 right-3 hidden -translate-y-1/2 bg-black/30 sm:flex", round)} title={t("Next")} aria-label={t("Next")} onClick={() => go(1)}><ChevronRight /></Button>}
          <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-2 bg-gradient-to-b from-black/60 to-transparent px-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-6">
            <Button size="icon" variant="ghost" className={cn("pointer-events-auto", round)} title={t("Close")} aria-label={t("Close")} onClick={onClose}><ArrowLeft /></Button>
            {!info && <span className="min-w-0 flex-1 truncate text-sm font-medium text-white" translate="no">{item.name}</span>}
            <div className="pointer-events-auto flex shrink-0 gap-1">
              <Button size="icon" variant="ghost" className={cn(round, info && "bg-white/20")} aria-pressed={info} title={t("Info")} aria-label={t("Info")} onClick={() => setInfo(!info)}><Info /></Button>
              <Button size="icon" variant="ghost" className={round} title={t("Edit")} aria-label={t("Edit")} onClick={onEdit}><Pencil /></Button>
            </div>
          </div>
          {items.length > 1 && <span className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/50 px-2.5 py-0.5 text-xs text-white tabular-nums">{at + 1} / {items.length}</span>}
        </div>
        {item.photos.length > 1 && <div className="flex shrink-0 justify-center gap-1.5 overflow-x-auto px-4 py-2">{item.photos.map((p, n) => <button key={p} type="button" onClick={() => setPhoto(n)}
          aria-label={t("Photo {n} of {m}", { n: n + 1, m: item.photos.length })} aria-pressed={p === src}
          className={cn("size-11 shrink-0 overflow-hidden rounded-md ring-2", p === src ? "ring-white" : "opacity-60 ring-transparent hover:opacity-100")}><img src={photoUrl(p)} alt="" className="size-full object-cover" loading="lazy" /></button>)}</div>}
      </div>
      {info && <aside className="relative flex max-h-[55dvh] w-full shrink-0 flex-col overflow-y-auto rounded-t-2xl bg-card pb-[max(1rem,env(safe-area-inset-bottom))] lg:max-h-none lg:w-96 lg:rounded-none" aria-label={t("Info")}>
        <ItemDetails key={item.id} item={item} collections={collections} fields={fields} onClose={() => setInfo(false)} />
      </aside>}
    </DialogContent>
  </Dialog>;
}

/** The Info panel: the item's name, where it is kept, and its details topic by topic, read-only. */
function ItemDetails({ item, collections, fields, onClose }: { item: Item; collections: Collection[]; fields?: FieldDef[]; onClose: () => void }) {
  const lang = useLang();
  const link = safeUrl(item.catalogueUrl);
  const collection = collections.find((c) => c.id === item.collectionId)?.name ?? item.collectionName ?? "";
  const specs = (Object.entries(item.specs ?? {}) as [SpecKey, string][]).filter(([k, v]) => SPEC_FIELDS[k] && v?.trim());
  const groups: [string, Row[]][] = [
    [GROUPS[0]!.title, [
      { label: t("Category"), value: item.category, raw: true },
      { label: t("Area"), value: item.area ? areaName(item.area, t) : "", raw: true },
      { label: t("Quantity"), value: item.quantity > 1 ? String(item.quantity) : "" },
    ]],
    [GROUPS[1]!.title, [
      { label: t("Country or region"), value: item.country ? <PlaceText value={item.country} /> : "", raw: true },
      { label: t("Year or period"), value: item.year, raw: true },
      { label: t("Maker or issuer"), value: item.maker, raw: true },
      { label: t("Series or edition"), value: item.series, raw: true },
      { label: t("Number in the series"), value: item.seriesNo ? String(item.seriesNo) : "", raw: true },
      { label: t("Catalogue ID / link"), raw: true, value: item.catalogueRef || link ? <span className="inline-flex min-w-0 items-center gap-1.5">
        {link ? <a href={link} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex min-w-0 items-center gap-1 text-primary underline underline-offset-2">
          <span className="truncate">{item.catalogueRef || new URL(link).hostname.replace(/^www\./, "")}</span><ExternalLink className="size-3.5 shrink-0" /></a> : item.catalogueRef}</span> : "" },
    ]],
    [t("Specifications"), specs.map(([k, v]) => ({ label: t(SPEC_FIELDS[k].label), value: v, raw: true }))],
    [GROUPS[2]!.title, [
      { label: t("Condition"), value: item.condition ? t(labelOf(CONDITION, item.condition) || item.condition) : "" },
      { label: t("Rarity"), value: item.rarity ? t(labelOf([...RARITY, ...OLD_RARITY], item.rarity) || item.rarity) : "" },
      { label: t("Estimated value"), value: euros(item.valueCents) },
    ]],
    [GROUPS[3]!.title, [
      { label: t("Got it"), value: item.acquiredOn },
      { label: t("How"), value: item.how ? t(labelOf(HOW, item.how) || item.how) : "" },
      { label: t("Price"), value: euros(item.priceCents) },
    ]],
    [GROUPS[4]!.title, (fields ?? []).map((f) => ({ label: f.name, value: item.extra?.[f.id] ?? "", raw: true }))],
    [GROUPS[5]!.title, [
      { label: t("Kept where"), value: item.keptAt, raw: true },
      { label: t("Collection"), value: collection, raw: true },
      { label: t("Notes"), value: item.notes, raw: true, wide: true },
    ]],
  ];
  const shown = groups.map(([g, rows]) => [g, rows.filter((r) => r.value !== "" && r.value !== null && r.value !== undefined)] as const).filter(([, rows]) => rows.length);

  return <div className="flex flex-col gap-5 p-4">
    <div className="flex items-start justify-between gap-2">
      <div className="flex min-w-0 flex-col gap-1">
        <h2 className="text-lg leading-snug font-semibold break-words" translate="no">{item.name}</h2>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
          {item.wishlist && <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs whitespace-nowrap"><Heart className="size-3" />{t("On my wishlist")}</span>}
          <span translate="no">{collection}</span></div>
      </div>
      <Button size="icon" variant="ghost" className="-mt-1 -mr-1 size-8 shrink-0" title={t("Close")} aria-label={t("Close")} onClick={onClose}><X /></Button>
    </div>
    {shown.length ? shown.map(([g, rows]) => <section key={g} className="flex flex-col gap-2.5" aria-label={t(g)}>
      <h3 className="flex items-center gap-3 text-[11px] font-semibold tracking-wide whitespace-nowrap text-muted-foreground uppercase">{t(g)}<span className="h-px flex-1 bg-border" /></h3>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
        {rows.map((r) => <div key={r.label} className={cn("flex min-w-0 flex-col gap-0.5", r.wide && "col-span-2")}>
          <dt className="text-xs text-muted-foreground" translate={r.raw && g === GROUPS[4]!.title ? "no" : undefined}>{r.label}</dt>
          <dd className={cn("min-w-0 break-words", r.wide && "whitespace-pre-line")} translate={r.raw ? "no" : undefined}>{r.value}</dd></div>)}
      </dl>
    </section>) : <p className="text-sm text-muted-foreground">{t("No details yet. Add them with Edit.")}</p>}
    {item.aiReport && <details className="group rounded-lg border p-3">
      <summary className="cursor-pointer text-sm font-medium select-none">{t("AI report")}</summary>
      <div className="mt-3"><Report text={item.aiReport} pt={lang === "pt-PT"} dictionary={translateShown} /></div>
    </details>}
  </div>;
}
