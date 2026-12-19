/**
 * Edit one item photo, like MyGallery's editor: turn it in 90° steps, drag the crop frame (or its corners),
 * optionally held to a shape (1:1, 4:3, 3:2, 16:9), and set brightness, contrast and saturation. The preview is
 * made here from the untouched original; Save sends only *what* to do, and the Umbrel makes the photo from the
 * original (photos/edit.ts), so editing again never loses quality and "Undo edits" brings the original back.
 */
import { Crop, Loader2, RotateCcw, RotateCw, Undo2, Wand2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, ApiError } from "@/lib/api";
import { photoUrl } from "@/lib/collections";
import { t } from "@/lib/i18n";
import { notify } from "@/lib/toast";

type Rect = { x: number; y: number; w: number; h: number }; // 0-1, in the turned picture
type Turn = 0 | 90 | 180 | 270;
type Edit = { rotate: Turn; crop: Rect | null; brightness: number; contrast: number; saturation: number };
const FULL: Rect = { x: 0, y: 0, w: 1, h: 1 };
const RATIOS: [string, number | null][] = [["Free", null], ["1:1", 1], ["4:3", 4 / 3], ["3:2", 3 / 2], ["16:9", 16 / 9]];
const LEVELS = [["brightness", "Brightness"], ["contrast", "Contrast"], ["saturation", "Saturation"]] as const;
const errorText = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : t("Something went wrong."));

/** The original turned by `deg` into a canvas of at most `maxPixels` (the preview only). */
function turned(img: HTMLImageElement, deg: number, maxPixels = 2_000_000) {
  const side = deg % 180 !== 0;
  let w = side ? img.naturalHeight : img.naturalWidth, h = side ? img.naturalWidth : img.naturalHeight;
  const k = Math.min(1, Math.sqrt(maxPixels / (w * h)));
  w = Math.round(w * k); h = Math.round(h * k);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d")!;
  g.translate(w / 2, h / 2); g.rotate((deg * Math.PI) / 180);
  const dw = side ? h : w, dh = side ? w : h;
  g.drawImage(img, -dw / 2, -dh / 2, dw, dh);
  return c;
}

/** `onEnhance` (1.20.9): "Enhance photo" lives here, with the other changes to one photo; `enhanceOff` says why it can't run now. */
export function PhotoEditor({ photoId, onClose, onSaved, onEnhance, enhanceOff }: { photoId: string; onClose: () => void; onSaved: (newId: string, photos: string[]) => void; onEnhance?: () => void; enhanceOff?: string }) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [edited, setEdited] = useState(false);
  const [rotate, setRotate] = useState<Turn>(0);
  const [crop, setCrop] = useState<Rect>(FULL);
  const [ratio, setRatio] = useState<number | null>(null);
  const [levels, setLevels] = useState({ brightness: 100, contrast: 100, saturation: 100 });
  const [busy, setBusy] = useState("");
  const [preview, setPreview] = useState("");
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ mode: string; x: number; y: number; start: Rect } | null>(null);

  // what was done last time (to carry on from there), then the untouched original
  useEffect(() => {
    let live = true;
    api<{ edited: boolean; edit: Edit | null }>("GET", `${photoUrl(photoId)}/edit`).then((r) => {
      if (!live) return;
      setEdited(r.edited);
      if (r.edit) { setRotate(r.edit.rotate); setCrop(r.edit.crop ?? FULL); setLevels({ brightness: r.edit.brightness, contrast: r.edit.contrast, saturation: r.edit.saturation }); }
      const i = new Image();
      i.onload = () => { if (live) setImg(i); };
      i.onerror = () => notify(t("This photo can't be read."), true);
      i.src = `${photoUrl(photoId)}?original=1`;
    }).catch((e) => notify(errorText(e), true));
    return () => { live = false; };
  }, [photoId]);
  useEffect(() => { if (img) setPreview(turned(img, rotate).toDataURL("image/jpeg", 0.85)); }, [img, rotate]);

  const side = rotate % 180 !== 0;
  const W = img ? (side ? img.naturalHeight : img.naturalWidth) : 1, H = img ? (side ? img.naturalWidth : img.naturalHeight) : 1;
  /** Keep a rectangle inside the picture and, with a shape chosen, at that shape. */
  const fit = (r: Rect, anchor: "tl" | "tr" | "bl" | "br" | "move" = "br"): Rect => {
    let { x, y, w, h } = r;
    w = Math.max(0.05, Math.min(1, w)); h = Math.max(0.05, Math.min(1, h));
    if (ratio) { const want = (ratio * H) / W; if (w / h > want) w = h * want; else h = w / want; if (w > 1) { w = 1; h = w / want; } if (h > 1) { h = 1; w = h * want; } }
    if (anchor === "tl") { x = r.x + r.w - w; y = r.y + r.h - h; } else if (anchor === "tr") { y = r.y + r.h - h; } else if (anchor === "bl") { x = r.x + r.w - w; }
    x = Math.max(0, Math.min(1 - w, x)); y = Math.max(0, Math.min(1 - h, y));
    return { x, y, w, h };
  };
  const turn = (by: 90 | -90) => { setRotate((r) => (((r + by + 360) % 360) as Turn)); setCrop(FULL); setRatio(null); };
  const pickRatio = (v: number | null) => {
    setRatio(v);
    if (!v) return;
    const want = (v * H) / W;
    const w = want <= 1 ? want : 1, h = want <= 1 ? 1 : 1 / want;
    setCrop({ x: (1 - w) / 2, y: (1 - h) / 2, w, h });
  };
  const onDown = (mode: string) => (e: React.PointerEvent) => {
    e.stopPropagation(); e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { mode, x: e.clientX, y: e.clientY, start: crop };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current, box = stage.current?.getBoundingClientRect();
    if (!d || !box) return;
    const dx = (e.clientX - d.x) / box.width, dy = (e.clientY - d.y) / box.height, s = d.start;
    if (d.mode === "move") setCrop(fit({ ...s, x: s.x + dx, y: s.y + dy }, "move"));
    if (d.mode === "br") setCrop(fit({ ...s, w: s.w + dx, h: s.h + dy }, "br"));
    if (d.mode === "tl") setCrop(fit({ x: s.x + dx, y: s.y + dy, w: s.w - dx, h: s.h - dy }, "tl"));
    if (d.mode === "tr") setCrop(fit({ ...s, y: s.y + dy, w: s.w + dx, h: s.h - dy }, "tr"));
    if (d.mode === "bl") setCrop(fit({ ...s, x: s.x + dx, w: s.w - dx, h: s.h + dy }, "bl"));
  };
  const reset = () => { setCrop(FULL); setRatio(null); setRotate(0); setLevels({ brightness: 100, contrast: 100, saturation: 100 }); };

  const done = (r: { id: string; photos: string[] }, message: string) => { notify(t(message)); onSaved(r.id, r.photos); onClose(); };
  const save = async () => {
    setBusy("save");
    try {
      const whole = crop.w > 0.999 && crop.h > 0.999;
      const edit: Edit = { rotate, crop: whole ? null : crop, ...levels };
      done(await api<{ id: string; photos: string[] }>("POST", `${photoUrl(photoId)}/edit`, edit), "Saved");
    } catch (e) { notify(errorText(e), true); } finally { setBusy(""); }
  };
  const undo = async () => {
    setBusy("undo");
    try { done(await api<{ id: string; photos: string[] }>("DELETE", `${photoUrl(photoId)}/edit`), "Back to the original"); }
    catch (e) { notify(errorText(e), true); } finally { setBusy(""); }
  };

  const pct = (v: number) => `${v * 100}%`;
  const handle = "absolute size-4 rounded-full border-2 border-white bg-primary shadow";
  const filter = `brightness(${levels.brightness}%) contrast(${levels.contrast}%) saturate(${levels.saturation}%)`;
  return <Dialog open onOpenChange={(o) => !o && busy === "" && onClose()}>
    <DialogContent className="flex max-h-[94vh] flex-col gap-3 overflow-y-auto sm:max-w-4xl" onOpenAutoFocus={(e) => e.preventDefault()}>
      <DialogHeader><DialogTitle className="flex items-center gap-2"><Crop className="size-4" />{t("Edit photo")}</DialogTitle>
        <DialogDescription>{t("Your original stays as it is: you can undo this any time.")}</DialogDescription></DialogHeader>
      <div className="flex shrink-0 items-center justify-center rounded-lg bg-black p-3">
        {!preview ? <Loader2 className="size-6 animate-spin text-white/70" />
          : <div ref={stage} className="relative touch-none select-none" style={{ aspectRatio: `${W} / ${H}`, width: `min(100%, calc(min(56vh, 640px) * ${W / H}))` }}
            onPointerMove={onMove} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
            <img src={preview} alt="" draggable={false} className="pointer-events-none size-full" style={{ filter }} />
            {/* darken outside the crop */}
            <div className="pointer-events-none absolute inset-0 bg-black/55" style={{ clipPath: `polygon(0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${pct(crop.x)} ${pct(crop.y)}, ${pct(crop.x)} ${pct(crop.y + crop.h)}, ${pct(crop.x + crop.w)} ${pct(crop.y + crop.h)}, ${pct(crop.x + crop.w)} ${pct(crop.y)}, ${pct(crop.x)} ${pct(crop.y)})` }} />
            <div className="absolute cursor-move border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,.4)]" style={{ left: pct(crop.x), top: pct(crop.y), width: pct(crop.w), height: pct(crop.h) }} onPointerDown={onDown("move")}>
              <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">{Array.from({ length: 9 }).map((_, i) => <span key={i} className="border border-white/25" />)}</div>
              <span className={`${handle} -top-2 -left-2 cursor-nwse-resize`} onPointerDown={onDown("tl")} />
              <span className={`${handle} -top-2 -right-2 cursor-nesw-resize`} onPointerDown={onDown("tr")} />
              <span className={`${handle} -bottom-2 -left-2 cursor-nesw-resize`} onPointerDown={onDown("bl")} />
              <span className={`${handle} -right-2 -bottom-2 cursor-nwse-resize`} onPointerDown={onDown("br")} />
            </div>
          </div>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={() => turn(-90)} disabled={!img}><RotateCcw />{t("Left")}</Button>
        <Button variant="outline" size="sm" onClick={() => turn(90)} disabled={!img}><RotateCw />{t("Right")}</Button>
        <div className="segmented" role="group" aria-label={t("Shape")}>{RATIOS.map(([l, v]) => <button key={l} type="button" aria-pressed={ratio === v} onClick={() => pickRatio(v)}>{t(l)}</button>)}</div>
        <Button variant="ghost" size="sm" onClick={reset} disabled={!img}>{t("Reset")}</Button>
        {onEnhance && <Button variant="outline" size="sm" className="ml-auto" disabled={busy !== "" || !!enhanceOff} title={enhanceOff || t("Cut the item out and set it on a new background, as a copy next to this photo.")} onClick={onEnhance}><Wand2 />{t("Enhance photo")}</Button>}
      </div>
      <div className="grid gap-x-5 gap-y-2 sm:grid-cols-3">
        {LEVELS.map(([k, label]) => <label key={k} className="flex flex-col gap-1 text-sm">
          <span className="flex justify-between gap-2"><span className="whitespace-nowrap">{t(label)}</span>
            <span className="text-muted-foreground tabular-nums">{levels[k] > 100 ? "+" : ""}{levels[k] - 100}</span></span>
          <input type="range" min={50} max={150} step={1} value={levels[k]} disabled={!img} className="w-full accent-primary"
            onChange={(e) => setLevels((x) => ({ ...x, [k]: Number(e.target.value) }))} onDoubleClick={() => setLevels((x) => ({ ...x, [k]: 100 }))} />
        </label>)}
      </div>
      <DialogFooter className="flex-row flex-wrap items-center gap-2 sm:justify-between">
        <span>{edited && <Button variant="ghost" disabled={busy !== ""} onClick={() => void undo()}>{busy === "undo" ? <Loader2 className="animate-spin" /> : <Undo2 />}{t("Undo edits")}</Button>}</span>
        <span className="ml-auto flex gap-2"><Button variant="ghost" onClick={onClose} disabled={busy !== ""}>{t("Cancel")}</Button>
          <Button disabled={!img || busy !== ""} onClick={() => void save()}>{busy === "save" && <Loader2 className="animate-spin" />}{t("Save")}</Button></span>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
