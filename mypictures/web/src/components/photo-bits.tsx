/** Shared photo pieces: the month-grouped grid, the full-size viewer, and the tag chips. */
import { Check, ChevronLeft, ChevronRight, Download, Film, Play, Tag, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { monthText, t } from "@/lib/i18n";
import { clockOf } from "@/lib/photos";
import { cn } from "@/lib/utils";

export interface GridPhoto { id: string; takenAt: number | null; uploadedAt?: number; caption?: string; kind?: "photo" | "video"; duration?: number | null; hasThumb?: boolean }
const whenOf = (p: GridPhoto) => p.takenAt ?? p.uploadedAt ?? 0;

/** "1 August 2025" (photo dates are kept as the camera's local time, in UTC). */
export const photoDate = (ms: number) => {
  const d = new Date(ms);
  return `${d.getUTCDate()} ${monthText(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`)}`;
};

function groups<P extends GridPhoto>(photos: P[]): [string, P[]][] {
  const m = new Map<string, P[]>();
  for (const p of photos) { const d = new Date(whenOf(p)); const k = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; m.set(k, [...(m.get(k) ?? []), p]); }
  return [...m.entries()];
}

/** Photos by month. In select mode a click toggles; otherwise it opens the photo. */
export function PhotoGrid<P extends GridPhoto>({ photos, src, selected, onToggle, onOpen, badge }:
  { photos: P[]; src: (p: P) => string; selected?: Set<string>; onToggle?: (p: P, range: boolean) => void; onOpen: (index: number) => void; badge?: (p: P) => ReactNode }) {
  const index = new Map(photos.map((p, i) => [p.id, i]));
  const selecting = !!selected && selected.size > 0;
  return <div className="flex flex-col gap-6">
    {groups(photos).map(([month, list]) => <section key={month} className="flex flex-col gap-2">
      <h2 className="flex items-center gap-2 text-sm font-medium">{monthText(month)}<span className="font-normal text-muted-foreground tabular-nums">{list.length}</span></h2>
      <div className="grid grid-cols-3 gap-1 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-8">
        {list.map((p) => {
          const on = !!selected?.has(p.id);
          return <div key={p.id} className="group relative aspect-square overflow-hidden rounded-md bg-muted">
            <button type="button" className="block size-full" aria-label={p.caption || t("Open photo")}
              onClick={(e) => (selecting && onToggle ? onToggle(p, e.shiftKey) : onOpen(index.get(p.id)!))}>
              {p.kind === "video" && p.hasThumb === false
                ? <span className={cn("flex size-full items-center justify-center bg-neutral-800 text-white/70 transition-transform", on && "scale-90 rounded-md")}><Film className="size-8" /></span>
                : <img src={src(p)} alt="" loading="lazy" decoding="async" className={cn("size-full object-cover transition-transform", on && "scale-90 rounded-md")} />}
            </button>
            {p.kind === "video" && <span className="pointer-events-none absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded-full bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white tabular-nums">
              <Play className="size-3 fill-current" />{clockOf(p.duration ?? null)}</span>}
            {onToggle && <button type="button" aria-pressed={on} aria-label={on ? t("Unselect") : t("Select")} onClick={(e) => onToggle(p, e.shiftKey)}
              className={cn("absolute top-1.5 left-1.5 flex size-6 items-center justify-center rounded-full border-2 border-white/90 shadow transition-opacity",
                on ? "bg-primary text-primary-foreground opacity-100" : "bg-black/20 opacity-0 group-hover:opacity-100 focus-visible:opacity-100", selecting && "opacity-100")}>
              {on && <Check className="size-3.5" />}</button>}
            {badge && <div className="pointer-events-none absolute right-1.5 bottom-1.5">{badge(p)}</div>}
          </div>;
        })}
      </div>
    </section>)}
  </div>;
}

/** Full size, with previous/next (arrow keys) and a side area for details. */
export function Viewer<P extends GridPhoto>({ photos, start, src, downloadHref, onClose, children }:
  { photos: P[]; start: number; src: (p: P) => string; downloadHref?: (p: P) => string | null; onClose: () => void; children?: (p: P) => ReactNode }) {
  const [i, setI] = useState(start);
  const p = photos[Math.min(i, photos.length - 1)];
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input, textarea")) return;
      if (e.key === "ArrowRight") setI((x) => Math.min(photos.length - 1, x + 1));
      if (e.key === "ArrowLeft") setI((x) => Math.max(0, x - 1));
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [photos.length]);
  if (!p) return null;
  const dl = downloadHref?.(p);
  return <Dialog open onOpenChange={(o) => !o && onClose()}>
    <DialogContent showCloseButton={false} className="flex h-[94vh] max-w-[96vw] flex-col gap-0 overflow-hidden p-0 sm:max-w-[96vw] lg:flex-row" onOpenAutoFocus={(e) => e.preventDefault()}>
      <DialogTitle className="sr-only">{p.caption || t("Photo")}</DialogTitle>
      <DialogDescription className="sr-only">{photoDate(whenOf(p))}</DialogDescription>
      <div className="relative flex min-h-0 flex-1 items-center justify-center bg-black">
        {p.kind === "video"
          ? <video key={p.id} src={src(p)} controls autoPlay playsInline preload="metadata" className="max-h-full max-w-full" />
          : <img key={p.id} src={src(p)} alt={p.caption ?? ""} className="max-h-full max-w-full object-contain" />}
        {i > 0 && <Button size="icon" variant="secondary" className="absolute left-2 rounded-full opacity-80" aria-label={t("Previous")} onClick={() => setI(i - 1)}><ChevronLeft /></Button>}
        {i < photos.length - 1 && <Button size="icon" variant="secondary" className="absolute right-2 rounded-full opacity-80" aria-label={t("Next")} onClick={() => setI(i + 1)}><ChevronRight /></Button>}
        <div className="absolute top-2 right-2 flex gap-1">
          {dl && <Button size="icon" variant="secondary" className="rounded-full opacity-80" asChild><a href={dl} download aria-label={t("Download")} title={t("Download")}><Download /></a></Button>}
          <Button size="icon" variant="secondary" className="rounded-full opacity-80" aria-label={t("Close")} onClick={onClose}><X /></Button>
        </div>
        <span className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-black/50 px-2.5 py-0.5 text-xs text-white tabular-nums">{i + 1} / {photos.length}</span>
      </div>
      {children && <aside className="flex max-h-[38vh] w-full shrink-0 flex-col gap-4 overflow-y-auto border-t p-4 lg:max-h-none lg:w-80 lg:border-t-0 lg:border-l">{children(p)}</aside>}
    </DialogContent>
  </Dialog>;
}

/** A tag as a chip; year tags look a little different. */
export function TagChip({ tag, count, active, onClick, onRemove }: { tag: string; count?: number; active?: boolean; onClick?: () => void; onRemove?: () => void }) {
  const year = /^\d{4}$/.test(tag);
  return <span className={cn("inline-flex max-w-full items-center gap-1 rounded-full border px-2.5 py-0.5 text-sm whitespace-nowrap",
    active ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent", onClick && "cursor-pointer")}>
    <button type="button" className="inline-flex min-w-0 items-center gap-1" onClick={onClick} disabled={!onClick}>
      {!year && <Tag className="size-3 shrink-0 opacity-60" />}<span className="truncate" translate="no">{tag}</span>
      {count !== undefined && <span className={cn("tabular-nums", active ? "opacity-80" : "text-muted-foreground")}>{count}</span>}
    </button>
    {onRemove && <button type="button" aria-label={t("Remove {x}", { x: tag })} className="-mr-1 rounded-full p-0.5 hover:bg-black/10" onClick={onRemove}><X className="size-3" /></button>}
  </span>;
}
