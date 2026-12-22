/**
 * An item's photos full screen: the one you tapped first, then the others with the arrows, the arrow keys
 * or a swipe. Esc or ✕ closes it. A dialog of its own, so it also works on top of the item dialog.
 * 1.22.0: zoom in to look closely: pinch, double-tap (or double-click), the mouse wheel or the + and − buttons; drag
 * to move around while zoomed in. A swipe changes photo only at the photo's own size.
 */
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { photoUrl } from "@/lib/collections";
import { t } from "@/lib/i18n";

const MAX = 6;
type View = { s: number; x: number; y: number };
const ONE: View = { s: 1, x: 0, y: 0 };

export function PhotoViewer({ photos, start, title, onClose }: { photos: string[]; start: number; title: string; onClose: () => void }) {
  const [i, setI] = useState(Math.min(Math.max(0, start), photos.length - 1));
  const [v, setV] = useState<View>(ONE);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ startX: number; dist: number; view: View; mid: { x: number; y: number }; moved: boolean } | null>(null);
  const lastTap = useRef(0);
  const area = useRef<HTMLDivElement>(null);
  const go = (by: number) => { setV(ONE); setI((n) => (n + by + photos.length) % photos.length); };
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.key === "ArrowLeft") go(-1); if (e.key === "ArrowRight") go(1); };
    window.addEventListener("keydown", on); return () => window.removeEventListener("keydown", on);
  }, [photos.length]);
  if (!photos.length) return null;
  const many = photos.length > 1;

  /** Zoom to `s` around a point of the screen (the photo's centre when none), keeping that point where it is. */
  const zoomTo = (s: number, at?: { x: number; y: number }, from: View = v) => {
    const n = Math.min(MAX, Math.max(1, s));
    if (n === 1) return setV(ONE);
    const b = area.current?.getBoundingClientRect();
    const cx = at && b ? at.x - (b.left + b.width / 2) : 0, cy = at && b ? at.y - (b.top + b.height / 2) : 0;
    const k = n / from.s;
    setV({ s: n, x: cx - (cx - from.x) * k, y: cy - (cy - from.y) * k });
  };
  const pts = () => [...pointers.current.values()];
  const down = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("button")) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const p = pts();
    const mid = p.length > 1 ? { x: (p[0]!.x + p[1]!.x) / 2, y: (p[0]!.y + p[1]!.y) / 2 } : p[0]!;
    gesture.current = { startX: e.clientX, dist: p.length > 1 ? Math.hypot(p[0]!.x - p[1]!.x, p[0]!.y - p[1]!.y) : 0, view: v, mid, moved: false };
  };
  const move = (e: React.PointerEvent) => {
    const g = gesture.current;
    if (!g || !pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = pts();
    if (p.length > 1 && g.dist) { g.moved = true; zoomTo(g.view.s * (Math.hypot(p[0]!.x - p[1]!.x, p[0]!.y - p[1]!.y) / g.dist), g.mid, g.view); return; }
    if (Math.hypot(e.clientX - g.mid.x, e.clientY - g.mid.y) > 6) g.moved = true;
    if (g.view.s > 1) setV({ ...g.view, x: g.view.x + e.clientX - g.mid.x, y: g.view.y + e.clientY - g.mid.y });
  };
  const up = (e: React.PointerEvent) => {
    const g = gesture.current;
    pointers.current.delete(e.pointerId);
    if (!g) return;
    if (pointers.current.size) { const p = pts()[0]!; gesture.current = { ...g, dist: 0, view: v, mid: p }; return; }
    gesture.current = null;
    // a swipe at the photo's own size changes photo; a double-tap zooms in (or back out)
    if (v.s === 1 && many && Math.abs(e.clientX - g.startX) > 50) { go(e.clientX < g.startX ? 1 : -1); return; }
    if (!g.moved) {
      const now = Date.now();
      if (now - lastTap.current < 300) { zoomTo(v.s > 1 ? 1 : 2.5, { x: e.clientX, y: e.clientY }); lastTap.current = 0; } else lastTap.current = now;
    }
  };

  return <Dialog open onOpenChange={(o) => !o && onClose()}>
    <DialogContent showCloseButton={false} className="top-0 left-0 flex h-dvh max-h-none w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none bg-black p-0 shadow-none sm:max-w-none">
      <DialogTitle className="sr-only">{title}</DialogTitle>
      <DialogDescription className="sr-only">{t("Photo {n} of {m}", { n: i + 1, m: photos.length })}</DialogDescription>
      <div className="flex shrink-0 items-center justify-between gap-3 px-4 py-3 text-white">
        <span className="min-w-0 truncate text-sm font-medium" translate="no">{title}</span>
        <span className="flex items-center gap-1">{many && <span className="mr-2 text-sm tabular-nums opacity-80">{i + 1} / {photos.length}</span>}
          <Button size="icon" variant="ghost" className="text-white hover:bg-white/15 hover:text-white" disabled={v.s <= 1} onClick={() => zoomTo(v.s / 1.6)} title={t("Zoom out")} aria-label={t("Zoom out")}><ZoomOut /></Button>
          <Button size="icon" variant="ghost" className="text-white hover:bg-white/15 hover:text-white" disabled={v.s >= MAX} onClick={() => zoomTo(v.s * 1.6)} title={t("Zoom in")} aria-label={t("Zoom in")}><ZoomIn /></Button>
          <Button size="icon" variant="ghost" className="text-white hover:bg-white/15 hover:text-white" onClick={onClose} title={t("Close")} aria-label={t("Close")}><X /></Button></span>
      </div>
      <div ref={area} className={`relative flex min-h-0 flex-1 touch-none items-center justify-center overflow-hidden ${v.s > 1 ? "cursor-grab" : "cursor-zoom-in"}`}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onWheel={(e) => zoomTo(v.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15), { x: e.clientX, y: e.clientY })}>
        <img key={photos[i]} src={photoUrl(photos[i]!)} alt="" className="max-h-full max-w-full object-contain select-none" draggable={false}
          style={{ transform: `translate(${v.x}px, ${v.y}px) scale(${v.s})`, transition: gesture.current ? "none" : "transform 120ms ease-out" }} />
        {many && v.s === 1 && <>
          <Button size="icon" variant="secondary" className="absolute left-3 size-10 rounded-full bg-white/80 hover:bg-white" onClick={() => go(-1)} title={t("Previous")} aria-label={t("Previous")}><ChevronLeft /></Button>
          <Button size="icon" variant="secondary" className="absolute right-3 size-10 rounded-full bg-white/80 hover:bg-white" onClick={() => go(1)} title={t("Next")} aria-label={t("Next")}><ChevronRight /></Button>
        </>}
      </div>
      {many && <div className="flex shrink-0 justify-center gap-1.5 overflow-x-auto px-4 py-3">{photos.map((p, n) => <button key={p} type="button" onClick={() => { setV(ONE); setI(n); }} aria-label={t("Photo {n} of {m}", { n: n + 1, m: photos.length })}
        className={`size-12 shrink-0 overflow-hidden rounded-md ring-2 ${n === i ? "ring-white" : "opacity-60 ring-transparent hover:opacity-100"}`}><img src={photoUrl(p)} alt="" className="size-full object-cover" loading="lazy" /></button>)}</div>}
    </DialogContent>
  </Dialog>;
}
