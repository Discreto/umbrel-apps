/**
 * An item as you open it: its photos and the details you filled in, topic by topic, read-only. Edit opens the
 * form (item-dialog.tsx); nothing here changes the item.
 */
import { PlaceText } from "@/lib/countries";
import { ExternalLink, Heart, Package, Pencil } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PhotoViewer } from "@/components/photo-viewer";
import { Report } from "@/components/report";
import { CONDITION, GROUPS, HOW, OLD_RARITY, RARITY, SPEC_FIELDS, euros, labelOf, photoUrl, safeUrl, type Collection, type FieldDef, type Item, type SpecKey } from "@/lib/collections";
import { t, translateShown, useLang } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** One detail: its label, its value, and whether the value is the owner's own text (not translated, kept as typed). */
type Row = { label: string; value: ReactNode; raw?: boolean; wide?: boolean };

export function ItemView({ item, collections, fields, onEdit, onClose }:
  { item: Item; collections: Collection[]; fields?: FieldDef[]; onEdit: () => void; onClose: () => void }) {
  const lang = useLang();
  const [viewing, setViewing] = useState<number | null>(null);
  const link = safeUrl(item.catalogueUrl);
  const collection = collections.find((c) => c.id === item.collectionId)?.name ?? item.collectionName ?? "";
  const specs = (Object.entries(item.specs ?? {}) as [SpecKey, string][]).filter(([k, v]) => SPEC_FIELDS[k] && v?.trim());
  const groups: [string, Row[]][] = [
    [GROUPS[0]!.title, [
      { label: t("Category"), value: item.category, raw: true },
      { label: t("Quantity"), value: item.quantity > 1 ? String(item.quantity) : "" },
      { label: t("Description"), value: item.description, raw: true, wide: true },
    ]],
    [GROUPS[1]!.title, [
      { label: t("Country or region"), value: item.country ? <PlaceText value={item.country} /> : "", raw: true },
      { label: t("Year or period"), value: item.year, raw: true },
      { label: t("Maker or issuer"), value: item.maker, raw: true },
      { label: t("Series or edition"), value: item.series, raw: true },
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

  return <Dialog open onOpenChange={(o) => !o && onClose()}>
    <DialogContent className="max-h-[92vh] gap-4 overflow-y-auto sm:max-w-3xl" onOpenAutoFocus={(e) => e.preventDefault()}>
      <DialogHeader><DialogTitle className="pr-8" translate="no">{item.name}</DialogTitle>
        <DialogDescription className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {item.wishlist && <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs whitespace-nowrap"><Heart className="size-3" />{t("On my wishlist")}</span>}
          <span translate="no">{collection}</span></DialogDescription></DialogHeader>
      <div className="grid gap-5 md:grid-cols-[240px_1fr]">
        <div className="mx-auto grid w-full max-w-60 grid-cols-3 content-start gap-2 sm:max-w-none">
          {item.photos.length ? item.photos.map((p, n) => <button key={p} type="button" onClick={() => setViewing(n)} title={t("View photo")} aria-label={t("View photo")}
            className={cn("cursor-zoom-in overflow-hidden rounded-lg border bg-muted", n === 0 ? "col-span-3 aspect-square" : "aspect-square")}>
            <img src={photoUrl(p)} alt="" className="size-full object-cover" loading="lazy" draggable={false} /></button>)
            : <div className="col-span-3 flex aspect-square flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-sm text-muted-foreground"><Package className="size-6" />{t("No photos yet")}</div>}
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          {shown.length ? shown.map(([g, rows]) => <section key={g} className="flex flex-col gap-2.5" aria-label={t(g)}>
            <h3 className="flex items-center gap-3 text-[11px] font-semibold tracking-wide whitespace-nowrap text-muted-foreground uppercase">{t(g)}<span className="h-px flex-1 bg-border" /></h3>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
              {rows.map((r) => <div key={r.label} className={cn("flex min-w-0 flex-col gap-0.5", r.wide && "col-span-2")}>
                <dt className="text-xs text-muted-foreground" translate={r.raw && g === GROUPS[4]!.title ? "no" : undefined}>{r.label}</dt>
                <dd className={cn("min-w-0 break-words", r.wide && "whitespace-pre-line")} translate={r.raw ? "no" : undefined}>{r.value}</dd></div>)}
            </dl>
          </section>) : <p className="text-sm text-muted-foreground">{t("No details yet. Add them with Edit.")}</p>}
        </div>
      </div>
      {item.aiReport && <details className="group rounded-lg border p-3">
        <summary className="cursor-pointer text-sm font-medium select-none">{t("AI report")}</summary>
        <div className="mt-3 max-h-96 overflow-y-auto pr-1"><Report text={item.aiReport} pt={lang === "pt-PT"} dictionary={translateShown} /></div>
      </details>}
      {viewing !== null && <PhotoViewer photos={item.photos} start={viewing} title={item.name} onClose={() => setViewing(null)} />}
      <DialogFooter className="flex-row justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>{t("Close")}</Button><Button onClick={onEdit}><Pencil />{t("Edit")}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
