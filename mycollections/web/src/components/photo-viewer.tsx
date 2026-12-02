/**
 * An item's photos full screen: the one you tapped first, then the others with the arrows, the arrow keys
 * or a swipe. Esc or ✕ closes it. A dialog of its own, so it also works on top of the item dialog.
 */
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { photoUrl } from "@/lib/collections";
import { t } from "@/lib/i18n";

export function PhotoViewer({ photos, start, title, onClose }: { photos: string[]; start: number; title: string; onClose: () => void }) {
  const [i, setI] = useState(Math.min(Math.max(0, start), photos.length - 1));
  const touch = useRef<number | null>(null);
  const go = (by: number) => setI((n) => (n + by + photos.length) % photos.length);
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.key === "ArrowLeft") go(-1); if (e.key === "ArrowRight") go(1); };
    window.addEventListener("keydown", on); return () => window.removeEventListener("keydown", on);
  }, [photos.length]);
  if (!photos.length) return null;
  const many = photos.length > 1;
  return <Dialog open onOpenChange={(o) => !o && onClose()}>
    <DialogContent showCloseButton={false} className="top-0 left-0 flex h-dvh max-h-none w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none bg-black p-0 shadow-none sm:max-w-none"
      onPointerDown={(e) => { touch.current = e.clientX; }} onPointerUp={(e) => { if (touch.current !== null && many && Math.abs(e.clientX - touch.current) > 50) go(e.clientX < touch.current ? 1 : -1); touch.current = null; }}>
      <DialogTitle className="sr-only">{title}</DialogTitle>
      <DialogDescription className="sr-only">{t("Photo {n} of {m}", { n: i + 1, m: photos.length })}</DialogDescription>
      <div className="flex shrink-0 items-center justify-between gap-3 px-4 py-3 text-white">
        <span className="min-w-0 truncate text-sm font-medium" translate="no">{title}</span>
        <span className="flex items-center gap-3">{many && <span className="text-sm tabular-nums opacity-80">{i + 1} / {photos.length}</span>}
          <Button size="icon" variant="ghost" className="text-white hover:bg-white/15 hover:text-white" onClick={onClose} title={t("Close")} aria-label={t("Close")}><X /></Button></span>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center">
        <img key={photos[i]} src={photoUrl(photos[i]!)} alt="" className="max-h-full max-w-full object-contain select-none" draggable={false} />
        {many && <>
          <Button size="icon" variant="secondary" className="absolute left-3 size-10 rounded-full bg-white/80 hover:bg-white" onClick={() => go(-1)} title={t("Previous")} aria-label={t("Previous")}><ChevronLeft /></Button>
          <Button size="icon" variant="secondary" className="absolute right-3 size-10 rounded-full bg-white/80 hover:bg-white" onClick={() => go(1)} title={t("Next")} aria-label={t("Next")}><ChevronRight /></Button>
        </>}
      </div>
      {many && <div className="flex shrink-0 justify-center gap-1.5 overflow-x-auto px-4 py-3">{photos.map((p, n) => <button key={p} type="button" onClick={() => setI(n)} aria-label={t("Photo {n} of {m}", { n: n + 1, m: photos.length })}
        className={`size-12 shrink-0 overflow-hidden rounded-md ring-2 ${n === i ? "ring-white" : "opacity-60 ring-transparent hover:opacity-100"}`}><img src={photoUrl(p)} alt="" className="size-full object-cover" loading="lazy" /></button>)}</div>}
    </DialogContent>
  </Dialog>;
}
