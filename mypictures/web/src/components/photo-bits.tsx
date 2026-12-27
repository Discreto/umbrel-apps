/** Shared photo pieces: the month-grouped grid, the full-size viewer, and the year chips. */
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Download, Film, Heart, Info, Pencil, Play, X, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { locale, monthText, t } from "@/lib/i18n";
import { clockOf } from "@/lib/photos";
import { cn } from "@/lib/utils";

export interface GridPhoto { id: string; takenAt: number | null; uploadedAt?: number; caption?: string; kind?: "photo" | "video"; duration?: number | null; hasThumb?: boolean; favourite?: boolean }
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

/** The day a photo was taken, for its group's heading: "Sat 24 Dec" / "sáb., 24 de dez." (camera time, kept in UTC). */
const dayText = (ms: number) => {
  const d = new Date(ms), o = { timeZone: "UTC" } as const;
  const wd = d.toLocaleDateString(locale(), { ...o, weekday: "short" }), mon = d.toLocaleDateString(locale(), { ...o, month: "short" }).replace(/\.$/, "");
  return locale() === "pt-PT" ? `${wd} ${d.getUTCDate()} de ${mon}` : `${wd} ${d.getUTCDate()} ${mon}`;
};
const dayKey = (p: GridPhoto) => new Date(whenOf(p)).toISOString().slice(0, 10);

/** The width of an element, kept up to date. */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/**
 * Justified rows: each photo keeps its shape, every full row fills the width at about `target` px high; the last
 * row keeps the target height. Shapes are capped (very wide or tall photos would make rows unusable).
 */
function justify<P extends GridPhoto & { width?: number | null; height?: number | null }>(list: P[], width: number, target: number, gap: number) {
  const ratio = (p: P) => (p.width && p.height ? Math.min(3, Math.max(1 / 3, p.width / p.height)) : 1);
  const rows: { items: { p: P; w: number }[]; h: number }[] = [];
  let row: P[] = [], sum = 0;
  const flush = (last: boolean) => {
    if (!row.length) return;
    const free = width - gap * (row.length - 1);
    const h = last ? Math.min(target, free / sum) : free / sum;
    rows.push({ h, items: row.map((p) => ({ p, w: ratio(p) * h })) });
    row = []; sum = 0;
  };
  for (const p of list) {
    row.push(p); sum += ratio(p);
    if (sum * target + gap * (row.length - 1) >= width) flush(false);
  }
  flush(true);
  return rows;
}

/**
 * The timeline: photos in their own shapes in justified rows, by month and then by day, with a date scrubber on the
 * right to jump through months. In select mode a click toggles; otherwise it opens the photo.
 */
export function PhotoGrid<P extends GridPhoto & { width?: number | null; height?: number | null }>({ photos, src, selected, onToggle, onOpen, label }:
  { photos: P[]; src: (p: P) => string; selected?: Set<string>; onToggle?: (p: P, range: boolean) => void; onOpen: (index: number) => void; label?: (p: P) => ReactNode }) {
  const index = new Map(photos.map((p, i) => [p.id, i]));
  const selecting = !!selected && selected.size > 0;
  const [box, width] = useWidth<HTMLDivElement>();
  const phone = width > 0 && width < 640;
  const target = phone ? 110 : width < 1100 ? 180 : 220, gap = 4;
  const months = groups(photos);
  return <div className="flex gap-2">
    <div ref={box} className="flex min-w-0 flex-1 flex-col gap-6">
      {width > 0 && months.map(([month, list]) => {
        const days = new Map<string, P[]>();
        for (const p of list) days.set(dayKey(p), [...(days.get(dayKey(p)) ?? []), p]);
        return <section key={month} id={`m-${month}`} className="flex scroll-mt-20 flex-col gap-3">
          <h2 className="flex items-center gap-2 text-base font-medium">{monthText(month)}<span className="text-sm font-normal text-muted-foreground tabular-nums">{list.length}</span></h2>
          {[...days.entries()].map(([day, dayList]) => <div key={day} className="flex flex-col gap-1.5">
            <h3 className="text-xs font-medium text-muted-foreground">{dayText(whenOf(dayList[0]!))}</h3>
            <div className="flex flex-col" style={{ gap }}>
              {justify(dayList, width, target, gap).map((r, ri) => <div key={ri} className="flex" style={{ gap, height: r.h }}>
                {r.items.map(({ p, w }) => {
                  const on = !!selected?.has(p.id);
                  const note = label?.(p);
                  return <div key={p.id} className={cn("group relative shrink-0 overflow-hidden bg-muted transition-[padding]", on && "bg-primary/15 p-2")} style={{ width: w }}>
                    <button type="button" className="block size-full" aria-label={p.caption || t("Open photo")}
                      onClick={(e) => (selecting && onToggle ? onToggle(p, e.shiftKey) : onOpen(index.get(p.id)!))}>
                      {p.kind === "video" && p.hasThumb === false
                        ? <span className={cn("flex size-full items-center justify-center bg-neutral-800 text-white/70", on && "rounded-md")}><Film className="size-8" /></span>
                        : <img src={src(p)} alt="" loading="lazy" decoding="async" className={cn("size-full object-cover", on && "rounded-md")} />}
                    </button>
                    {/* a soft shade at the top so the select circle shows on light photos */}
                    {onToggle && <span className={cn("pointer-events-none absolute inset-x-0 top-0 h-12 bg-gradient-to-b from-black/40 to-transparent opacity-0 transition-opacity group-hover:opacity-100", selecting && "opacity-100")} />}
                    {p.kind === "video" && <span className="pointer-events-none absolute top-1.5 right-1.5 inline-flex items-center gap-1 rounded-full bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white tabular-nums">
                      {clockOf(p.duration ?? null)}<Play className="size-3 fill-current" /></span>}
                    {p.favourite && <Heart aria-label={t("Favourite")} className={cn("pointer-events-none absolute right-1.5 size-4 fill-white text-white drop-shadow", p.kind === "video" ? "top-8" : "top-1.5")} />}
                    {note && <span className="pointer-events-none absolute inset-x-0 bottom-0 flex min-w-0 items-end bg-gradient-to-t from-black/60 to-transparent px-1.5 pt-4 pb-1 text-[11px] leading-4 text-white">{note}</span>}
                    {onToggle && <button type="button" aria-pressed={on} aria-label={on ? t("Unselect") : t("Select")} onClick={(e) => onToggle(p, e.shiftKey)}
                      className={cn("absolute top-1.5 left-1.5 flex size-6 items-center justify-center rounded-full border-2 border-white/90 shadow transition-opacity",
                        on ? "bg-primary text-primary-foreground opacity-100" : "bg-black/20 opacity-0 group-hover:opacity-100 focus-visible:opacity-100", selecting && "opacity-100")}>
                      {on && <Check className="size-3.5" />}</button>}
                  </div>;
                })}
              </div>)}
            </div>
          </div>)}
        </section>;
      })}
    </div>
    {months.length > 1 && <Scrubber months={months.map(([m, l]) => [m, l.length])} />}
  </div>;
}

/**
 * The date scrubber on the right edge: years marked along it, each month a share of its height by how many photos it
 * has. Point, tap or drag to jump to a month; the month under the pointer shows beside it.
 */
function Scrubber({ months }: { months: [string, number][] }) {
  const bar = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ y: number; month: string } | null>(null);
  const total = months.reduce((a, [, n]) => a + n, 0);
  // where each month starts along the bar, 0..1 (a month gets at least a sliver)
  const weights = months.map(([, n]) => Math.max(n, total / 200));
  const sumW = weights.reduce((a, b) => a + b, 0);
  const starts: number[] = [];
  weights.reduce((acc, w) => { starts.push(acc / sumW); return acc + w; }, 0);
  const monthAt = (clientY: number) => {
    const r = bar.current!.getBoundingClientRect();
    const f = Math.min(0.9999, Math.max(0, (clientY - r.top) / r.height));
    let i = 0;
    while (i + 1 < starts.length && starts[i + 1]! <= f) i++;
    return { y: clientY - r.top, month: months[i]![0] };
  };
  const jump = (clientY: number) => { const h = monthAt(clientY); setHover(h); document.getElementById(`m-${h.month}`)?.scrollIntoView({ block: "start" }); };
  const years = months.map(([m], i) => ({ y: m.slice(0, 4), at: starts[i]! })).filter((x, i, a) => i === 0 || a[i - 1]!.y !== x.y);
  // a column beside the photos; the bar inside stays in view while the page scrolls
  return <div className="w-8 shrink-0"><div ref={bar} role="slider" aria-label={t("Jump to a date")} aria-valuemin={0} aria-valuemax={months.length - 1} tabIndex={0}
    className="sticky top-[calc(5rem+env(safe-area-inset-top))] h-[calc(100dvh-11.5rem-env(safe-area-inset-bottom)-env(safe-area-inset-top))] cursor-ns-resize touch-none select-none lg:top-4 lg:h-[calc(100dvh-7rem)]"
    onPointerMove={(e) => { if (e.buttons) jump(e.clientY); else if (e.pointerType === "mouse") setHover(monthAt(e.clientY)); }}
    onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); jump(e.clientY); }}
    onPointerUp={(e) => { if (e.pointerType !== "mouse") setTimeout(() => setHover(null), 800); }}
    onPointerLeave={() => setHover(null)}>
    <span className="absolute inset-y-0 right-3.5 w-px bg-border" />
    {months.map(([m], i) => <span key={m} className="absolute right-3 size-[3px] rounded-full bg-muted-foreground/50" style={{ top: `${starts[i]! * 100}%` }} />)}
    {years.map((x) => <span key={x.y} className="absolute right-0 -translate-y-1/2 rounded bg-background px-0.5 text-[10px] leading-none font-medium text-muted-foreground tabular-nums" style={{ top: `${x.at * 100}%` }}>{x.y}</span>)}
    {hover && <span className="pointer-events-none absolute right-9 z-10 -translate-y-1/2 rounded-md bg-popover px-2 py-1 text-xs font-medium whitespace-nowrap shadow-md" style={{ top: hover.y }}>{monthText(hover.month)}</span>}
  </div></div>;
}

/**
 * Full screen, only the photo or video (like a phone's gallery): back, and in the top corner Info and Edit (your own),
 * which open the details beside it (below it on a phone), and Download. Swipe or arrow keys for the next one; I for Info.
 */
export function Viewer<P extends GridPhoto>({ photos, start, src, downloadHref, onClose, canEdit, onFavourite, children }:
  { photos: P[]; start: number; src: (p: P) => string; downloadHref?: (p: P) => string | null; onClose: () => void; canEdit?: (p: P) => boolean;
    /** a heart in the corner: mark or unmark the photo as a favourite */
    onFavourite?: (p: P, on: boolean) => void;
    children?: (p: P, mode: "info" | "edit", setMode: (m: "info" | "edit") => void) => ReactNode }) {
  const [i, setI] = useState(start);
  const [panel, setPanel] = useState<"info" | "edit" | null>(null);
  const p = photos[Math.min(i, photos.length - 1)];
  const go = (d: number) => setI((x) => Math.min(photos.length - 1, Math.max(0, x + d)));
  // a new photo opens without Edit (Info stays open if it was)
  useEffect(() => { setPanel((m) => (m === "edit" ? "info" : m)); }, [i]);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input, textarea, select")) return;
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
      if ((e.key === "i" || e.key === "I") && children) setPanel((m) => (m ? null : "info"));
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [photos.length]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!p) return null;
  const dl = downloadHref?.(p);
  const round = "rounded-full text-white hover:bg-white/15 hover:text-white";
  const toggle = (m: "info" | "edit") => setPanel((cur) => (cur === m ? null : m));
  return <Dialog open onOpenChange={(o) => !o && onClose()}>
    <DialogContent showCloseButton={false} className="flex h-[100dvh] max-h-none w-screen max-w-none flex-col gap-0 overflow-hidden rounded-none border-0 bg-black p-0 shadow-none sm:max-w-none lg:flex-row"
      onOpenAutoFocus={(e) => e.preventDefault()}>
      <DialogTitle className="sr-only">{p.caption || t("Photo")}</DialogTitle>
      <DialogDescription className="sr-only">{photoDate(whenOf(p))}</DialogDescription>
      <div className="relative flex min-h-0 flex-1 items-center justify-center bg-black">
        {p.kind === "video"
          ? <video key={p.id} src={src(p)} controls autoPlay playsInline preload="metadata" className="max-h-full max-w-full" />
          : <ZoomImage key={p.id} src={src(p)} alt={p.caption ?? ""} onSwipe={go} />}
        {i > 0 && <Button size="icon" variant="ghost" className={cn("absolute left-3 hidden bg-black/30 sm:flex", round)} aria-label={t("Previous")} onClick={() => go(-1)}><ChevronLeft /></Button>}
        {i < photos.length - 1 && <Button size="icon" variant="ghost" className={cn("absolute right-3 hidden bg-black/30 sm:flex", round)} aria-label={t("Next")} onClick={() => go(1)}><ChevronRight /></Button>}
        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-black/60 to-transparent px-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-6">
          <Button size="icon" variant="ghost" className={cn("pointer-events-auto", round)} aria-label={t("Close")} title={t("Close")} onClick={onClose}><ArrowLeft /></Button>
          <div className="pointer-events-auto flex gap-1">
            {onFavourite && <Button size="icon" variant="ghost" className={round} aria-pressed={!!p.favourite} aria-label={p.favourite ? t("Remove from favourites") : t("Add to favourites")}
              title={p.favourite ? t("Remove from favourites") : t("Add to favourites")} onClick={() => onFavourite(p, !p.favourite)}><Heart className={cn(p.favourite && "fill-current")} /></Button>}
            {children && <Button size="icon" variant="ghost" className={cn(round, panel === "info" && "bg-white/20")} aria-pressed={panel === "info"} aria-label={t("Info")} title={t("Info")} onClick={() => toggle("info")}><Info /></Button>}
            {children && canEdit?.(p) && <Button size="icon" variant="ghost" className={cn(round, panel === "edit" && "bg-white/20")} aria-pressed={panel === "edit"} aria-label={t("Edit")} title={t("Edit")} onClick={() => toggle("edit")}><Pencil /></Button>}
            {dl && <Button size="icon" variant="ghost" className={round} asChild><a href={dl} download aria-label={t("Download")} title={t("Download")}><Download /></a></Button>}
          </div>
        </div>
        <span className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/50 px-2.5 py-0.5 text-xs text-white tabular-nums">{i + 1} / {photos.length}</span>
      </div>
      {children && panel && <aside className="relative flex max-h-[55dvh] w-full shrink-0 flex-col gap-4 overflow-y-auto rounded-t-2xl bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))] lg:max-h-none lg:w-96 lg:rounded-none">
        {panel === "info" && <div className="-mb-2 flex items-center justify-between gap-2">
          <span className="text-sm font-medium">{t("Info")}</span>
          <Button size="icon" variant="ghost" className="size-8" aria-label={t("Close")} onClick={() => setPanel(null)}><X /></Button>
        </div>}
        <div key={`${p.id}-${panel}`} className="flex flex-col gap-4">{children(p, panel, setPanel)}</div>
      </aside>}
    </DialogContent>
  </Dialog>;
}

/**
 * A photo you can zoom into: mouse wheel or pinch to zoom (up to 8×), double-click or double-tap to jump
 * between fit and 3×, drag to move around while zoomed, and + / − / fit buttons.
 */
export function ZoomImage({ src, alt, onSwipe }: { src: string; alt: string; onSwipe?: (direction: 1 | -1) => void }) {
  const [z, setZ] = useState({ s: 1, x: 0, y: 0 });
  const box = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; s: number } | null>(null);
  const drag = useRef<{ x: number; y: number; zx: number; zy: number } | null>(null);
  const lastTap = useRef(0);
  const clamp = (v: { s: number; x: number; y: number }) => {
    const s = Math.min(8, Math.max(1, v.s));
    if (s === 1) return { s, x: 0, y: 0 };
    const r = box.current?.getBoundingClientRect();
    const mx = r ? (r.width * (s - 1)) / 2 : 0, my = r ? (r.height * (s - 1)) / 2 : 0;
    return { s, x: Math.max(-mx, Math.min(mx, v.x)), y: Math.max(-my, Math.min(my, v.y)) };
  };
  /** Zoom by `f` around a point (client coordinates), keeping that point under the finger or cursor. */
  const zoomAt = (f: number, cx?: number, cy?: number) => setZ((v) => {
    const r = box.current?.getBoundingClientRect();
    const s = Math.min(8, Math.max(1, v.s * f));
    if (!r || cx === undefined || cy === undefined) return clamp({ ...v, s });
    const px = cx - (r.left + r.width / 2), py = cy - (r.top + r.height / 2);
    const k = s / v.s;
    return clamp({ s, x: px - (px - v.x) * k, y: py - (py - v.y) * k });
  });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    // wheel needs { passive: false } to keep the page from scrolling
    const on = (e: WheelEvent) => { e.preventDefault(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY); };
    el.addEventListener("wheel", on, { passive: false });
    return () => el.removeEventListener("wheel", on);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const dist = () => { const [a, b] = [...pointers.current.values()]; return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0; };
  return <div ref={box} className="relative flex size-full touch-none items-center justify-center overflow-hidden select-none"
    style={{ cursor: z.s > 1 ? (drag.current ? "grabbing" : "grab") : "zoom-in" }}
    onPointerDown={(e) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.current.size === 2) { pinch.current = { d: dist(), s: z.s }; drag.current = null; }
      else drag.current = { x: e.clientX, y: e.clientY, zx: z.x, zy: z.y };
    }}
    onPointerMove={(e) => {
      if (!pointers.current.has(e.pointerId)) return;
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch.current && pointers.current.size === 2) { const [a, b] = [...pointers.current.values()]; const f = (pinch.current.s * dist() / pinch.current.d) / z.s; zoomAt(f, (a!.x + b!.x) / 2, (a!.y + b!.y) / 2); }
      else if (drag.current && z.s > 1) { const d = drag.current; setZ((v) => clamp({ ...v, x: d.zx + e.clientX - d.x, y: d.zy + e.clientY - d.y })); }
    }}
    onPointerUp={(e) => {
      pointers.current.delete(e.pointerId);
      if (pointers.current.size < 2) pinch.current = null;
      const moved = drag.current && Math.hypot(e.clientX - drag.current.x, e.clientY - drag.current.y) > 6;
      // not zoomed in: a sideways swipe goes to the next or previous one
      if (drag.current && z.s === 1 && onSwipe && !pinch.current) {
        const dx = e.clientX - drag.current.x, dy = e.clientY - drag.current.y;
        if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) onSwipe(dx < 0 ? 1 : -1);
      }
      drag.current = null;
      if (e.pointerType === "touch" && !moved) {
        const now = Date.now();
        if (now - lastTap.current < 300) { if (z.s > 1) setZ({ s: 1, x: 0, y: 0 }); else zoomAt(3, e.clientX, e.clientY); lastTap.current = 0; } else lastTap.current = now;
      }
    }}
    onPointerCancel={(e) => { pointers.current.delete(e.pointerId); pinch.current = null; drag.current = null; }}
    onDoubleClick={(e) => { if (z.s > 1) setZ({ s: 1, x: 0, y: 0 }); else zoomAt(3, e.clientX, e.clientY); }}>
    <img src={src} alt={alt} draggable={false} className="max-h-full max-w-full object-contain will-change-transform"
      style={{ transform: `translate(${z.x}px, ${z.y}px) scale(${z.s})`, transition: drag.current || pinch.current ? "none" : "transform 120ms ease-out" }} />
    <div className="absolute bottom-3 left-3 hidden gap-1 sm:flex" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <Button size="icon" variant="secondary" className="size-8 rounded-full opacity-80" aria-label={t("Zoom out")} disabled={z.s <= 1} onClick={() => zoomAt(1 / 1.6)}><ZoomOut /></Button>
      <Button size="icon" variant="secondary" className="size-8 rounded-full opacity-80" aria-label={t("Zoom in")} disabled={z.s >= 8} onClick={() => zoomAt(1.6)}><ZoomIn /></Button>
      {z.s > 1 && <Button size="sm" variant="secondary" className="h-8 rounded-full opacity-80 tabular-nums" onClick={() => setZ({ s: 1, x: 0, y: 0 })}>{Math.round(z.s * 100)}% · {t("Fit")}</Button>}
    </div>
  </div>;
}

/** A small filter chip (a year), with a count; active when chosen. */
export function Chip({ label, count, active, onClick }: { label: string; count?: number; active?: boolean; onClick?: () => void }) {
  return <button type="button" onClick={onClick} aria-pressed={!!active} className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-sm whitespace-nowrap",
    active ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent")}>
    <span>{label}</span>{count !== undefined && <span className={cn("tabular-nums", active ? "opacity-80" : "text-muted-foreground")}>{count}</span>}
  </button>;
}
