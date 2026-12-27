/**
 * An item's photos full screen: the one you tapped first, then the others with the arrows, the arrow keys
 * or a swipe. Esc or ✕ closes it. A dialog of its own, so it also works on top of the item dialog.
 * 1.22.0: zoom in to look closely: pinch, double-tap (or double-click), the mouse wheel or the + and − buttons; drag
 * to move around while zoomed in. A swipe changes photo only at the photo's own size. 1.23.0: the zoom lives in
 * zoom-photo.tsx, shared with the item viewer.
 */
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { MAX_ZOOM, ZoomPhoto, type ZoomHandle } from "@/components/zoom-photo";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { photoUrl } from "@/lib/collections";
import { t } from "@/lib/i18n";

export function PhotoViewer({ photos, start, title, onClose }: { photos: string[]; start: number; title: string; onClose: () => void }) {
  const [i, setI] = useState(Math.min(Math.max(0, start), photos.length - 1));
  const [scale, setScale] = useState(1);
  const zoom = useRef<ZoomHandle>(null);
  const go = (by: number) => { setScale(1); setI((n) => (n + by + photos.length) % photos.length); };
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.key === "ArrowLeft") go(-1); if (e.key === "ArrowRight") go(1); };
    window.addEventListener("keydown", on); return () => window.removeEventListener("keydown", on);
  }, [photos.length]);
  if (!photos.length) return null;
  const many = photos.length > 1;

  return <Dialog open onOpenChange={(o) => !o && onClose()}>
    <DialogContent showCloseButton={false} className="top-0 left-0 flex h-dvh max-h-none w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none bg-black p-0 shadow-none sm:max-w-none">
      <DialogTitle className="sr-only">{title}</DialogTitle>
      <DialogDescription className="sr-only">{t("Photo {n} of {m}", { n: i + 1, m: photos.length })}</DialogDescription>
      <div className="flex shrink-0 items-center justify-between gap-3 px-4 py-3 text-white">
        <span className="min-w-0 truncate text-sm font-medium" translate="no">{title}</span>
        <span className="flex items-center gap-1">{many && <span className="mr-2 text-sm tabular-nums opacity-80">{i + 1} / {photos.length}</span>}
          <Button size="icon" variant="ghost" className="text-white hover:bg-white/15 hover:text-white" disabled={scale <= 1} onClick={() => zoom.current?.zoomBy(1 / 1.6)} title={t("Zoom out")} aria-label={t("Zoom out")}><ZoomOut /></Button>
          <Button size="icon" variant="ghost" className="text-white hover:bg-white/15 hover:text-white" disabled={scale >= MAX_ZOOM} onClick={() => zoom.current?.zoomBy(1.6)} title={t("Zoom in")} aria-label={t("Zoom in")}><ZoomIn /></Button>
          <Button size="icon" variant="ghost" className="text-white hover:bg-white/15 hover:text-white" onClick={onClose} title={t("Close")} aria-label={t("Close")}><X /></Button></span>
      </div>
      <div className="relative min-h-0 flex-1">
        <ZoomPhoto ref={zoom} key={photos[i]} src={photoUrl(photos[i]!)} onSwipe={many ? go : undefined} onScale={setScale} />
        {many && scale === 1 && <>
          <Button size="icon" variant="secondary" className="absolute top-1/2 left-3 size-10 -translate-y-1/2 rounded-full bg-white/80 hover:bg-white" onClick={() => go(-1)} title={t("Previous")} aria-label={t("Previous")}><ChevronLeft /></Button>
          <Button size="icon" variant="secondary" className="absolute top-1/2 right-3 size-10 -translate-y-1/2 rounded-full bg-white/80 hover:bg-white" onClick={() => go(1)} title={t("Next")} aria-label={t("Next")}><ChevronRight /></Button>
        </>}
      </div>
      {many && <div className="flex shrink-0 justify-center gap-1.5 overflow-x-auto px-4 py-3">{photos.map((p, n) => <button key={p} type="button" onClick={() => { setScale(1); setI(n); }} aria-label={t("Photo {n} of {m}", { n: n + 1, m: photos.length })}
        className={`size-12 shrink-0 overflow-hidden rounded-md ring-2 ${n === i ? "ring-white" : "opacity-60 ring-transparent hover:opacity-100"}`}><img src={photoUrl(p)} alt="" className="size-full object-cover" loading="lazy" /></button>)}</div>}
    </DialogContent>
  </Dialog>;
}
