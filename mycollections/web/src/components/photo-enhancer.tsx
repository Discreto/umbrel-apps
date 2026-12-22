/**
 * "Enhance photo" (1.10.0): the item is cut out of its photo on the Umbrel (a small AI model, nothing leaves it),
 * its light evened out, and set on a background. Auto picks a colour that contrasts with the item; the swatches,
 * any colour, or transparent (PNG) can be chosen instead, and "No cut-out" keeps the photo's own background.
 * The photo keeps its own size and framing (1.20.4); "Crop to the item" zooms in on the item as before.
 * The preview is made on the Umbrel; Apply adds the result next to the original, which stays as it was.
 * "Fix the cut-out" (1.20.9): when the model took away part of the item, a brush keeps it (or removes leftover
 * background), and "Keep more" makes the parts the model was unsure of solid. Opened from Edit photo since 1.20.9.
 * 1.22.0: "With Google" lets the owner's Gemini outline the item first (the photo is sent to Google, as the enhancer
 * says); a tap keeps or removes a whole area of one colour; the brush starts bigger; the preview zooms in to 3×.
 */
import { Brush, Eraser, Loader2, MousePointerClick, Undo2, Wand2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, ApiError, request } from "@/lib/api";
import { photoUrl } from "@/lib/collections";
import { t } from "@/lib/i18n";
import { notify } from "@/lib/toast";

/** The owner's palette, then transparent; "off" keeps the background. */
const SWATCHES: [string, string, string][] = [
  ["auto", "Auto", ""], ["offwhite", "Off-white", "#F8FAFC"], ["softgrey", "Soft grey", "#E2E8F0"],
  ["darkslate", "Dark slate", "#1E293B"], ["matteblack", "Matte black", "#0F172A"],
];
const CHECKER = "repeating-conic-gradient(#cbd5e1 0% 25%, #f8fafc 0% 50%) 50% / 16px 16px";
type Stroke = { mode: "keep" | "remove"; r: number; pts: [number, number][]; fill?: boolean };
type Frame = { x: number; y: number; w: number; h: number };
const WHOLE: Frame = { x: 0, y: 0, w: 1, h: 1 };
const MAX_POINTS = 3000;
const r4 = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 10000) / 10000;
const keep = (k: string, v?: string) => { try { if (v === undefined) return localStorage.getItem(k) ?? ""; localStorage.setItem(k, v); } catch { /* not kept */ } return v ?? ""; };
const errorText = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : t("Something went wrong."));

export function PhotoEnhancer({ photoId, onClose, onSaved }: { photoId: string; onClose: () => void; onSaved: (photos: string[]) => void }) {
  const [bg, setBg] = useState("auto");
  const [custom, setCustom] = useState("#E2E8F0");
  const [preview, setPreview] = useState(""), [auto, setAuto] = useState("");
  const [loading, setLoading] = useState(true), [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [crop, setCrop] = useState(false);
  // the owner's touch (1.11.0): brightness, contrast, sharpness; the preview follows a moment after the slider stops
  const [adj, setAdj] = useState({ brightness: 0, contrast: 0, sharpness: 0 }), [shown, setShown] = useState(adj);
  useEffect(() => { const k = setTimeout(() => setShown(adj), 250); return () => clearTimeout(k); }, [adj]);
  const touched = adj.brightness !== 0 || adj.contrast !== 0 || adj.sharpness !== 0;
  // fix the cut-out (1.20.9): strokes in the whole photo's terms (0–1), so they stay put when "Crop to the item" changes the view
  const [tool, setTool] = useState<"" | "keep" | "remove">(""), [size, setSize] = useState(0.035), [tap, setTap] = useState(false);
  const [zoom, setZoom] = useState(1);
  // who finds the item (1.22.0): this Umbrel alone, or Google's outline (offered when a Gemini key is saved)
  const [google, setGoogle] = useState<{ offered: boolean; on: boolean } | null>(null);
  const [by, setBy] = useState<{ by: string; note: string }>({ by: "", note: "" });
  useEffect(() => {
    let live = true;
    api<{ provider: string; geminiKeySet?: boolean }>("GET", "/api/settings/ai").then((a) => {
      if (!live) return;
      const saved = keep("mycollections.cutwith");
      setGoogle({ offered: !!a.geminiKeySet, on: !!a.geminiKeySet && (saved ? saved === "google" : a.provider === "gemini") });
    }, () => { if (live) setGoogle({ offered: false, on: false }); });
    return () => { live = false; };
  }, []);
  const cutWith = google?.on ? "google" : "local";
  // while fixing (1.22.0, as in PicsArt): the cut-out on see-through, over the original photo shown faintly, so what
  // was taken away can be seen and painted back
  const ghost = !!tool && bg !== "off";
  const [strokes, setStrokes] = useState<Stroke[]>([]), [drawing, setDrawing] = useState<Stroke | null>(null);
  const [keepMore, setKeepMore] = useState(0), [shownKeep, setShownKeep] = useState(0);
  useEffect(() => { const k = setTimeout(() => setShownKeep(keepMore), 250); return () => clearTimeout(k); }, [keepMore]);
  const [frame, setFrame] = useState<Frame>(WHOLE), [natural, setNatural] = useState({ w: 1, h: 1 });
  const imgRef = useRef<HTMLImageElement>(null);
  const fixed = keepMore > 0 || strokes.length > 0;
  const points = strokes.reduce((n, x) => n + x.pts.length, 0);

  // the preview, made on the Umbrel: the first one cuts the item out (a few seconds), then only the background changes
  useEffect(() => {
    // "No cut-out" is made only on Apply: the preview is the photo itself
    if (bg === "off") { setPreview(photoUrl(photoId)); setLoading(false); setError(""); return; }
    if (!google) return;
    let live = true, url = "";
    setLoading(true); setError("");
    void (async () => {
      try {
        for (let i = 0; i < 20; i++) {
          const r = await request("POST", `${photoUrl(photoId)}/enhance-preview`, { bg: ghost ? "transparent" : bg, ...shown, crop, touch: { keepMore: shownKeep, strokes }, with: cutWith });
          if (r.status === 429) { await new Promise((ok) => setTimeout(ok, 1500)); continue; }   // another photo is being cut out
          if (!r.ok) { const j = (await r.json().catch(() => ({}))) as { message?: string }; throw new Error(j.message ? t(j.message) : t("This photo couldn't be enhanced.")); }
          const blob = await r.blob();
          if (!live) return;
          if (bg === "auto" && !ghost) setAuto(r.headers.get("X-Background") ?? "");
          let note = ""; try { note = decodeURIComponent(r.headers.get("X-Cutout-Note") ?? ""); } catch { /* unreadable */ }
          setBy({ by: r.headers.get("X-Cutout") ?? "", note });
          const f = (r.headers.get("X-Frame") ?? "").split(",").map(Number);
          setFrame(f.length === 4 && f.every((v) => Number.isFinite(v)) && f[2]! > 0 && f[3]! > 0 ? { x: f[0]!, y: f[1]!, w: f[2]!, h: f[3]! } : WHOLE);
          url = URL.createObjectURL(blob);
          setPreview(url);
          return;
        }
        throw new Error(t("Another photo is being enhanced. Try again in a moment."));
      } catch (e) { if (live) setError(errorText(e)); } finally { if (live) setLoading(false); }
    })();
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [photoId, bg, shown, crop, shownKeep, strokes, google, cutWith, ghost]);

  const apply = async () => {
    setBusy(true);
    try {
      const r = await api<{ photos: string[] }>("POST", `${photoUrl(photoId)}/enhance`, { background: bg, crop, ...(bg !== "off" ? { with: cutWith } : {}), ...(bg !== "off" && touched ? { adjust: adj } : {}), ...(bg !== "off" && fixed ? { touch: { keepMore, strokes } } : {}) });
      onSaved(r.photos);
      notify(t("Enhanced copy added next to the original. Make it the cover with the star if you prefer it."));
      onClose();
    } catch (e) { notify(errorText(e), true); } finally { setBusy(false); }
  };

  // the brush: a point on the preview, in the whole photo's terms; its radius as a fraction of the photo's longer side
  const aspect = (natural.w / natural.h) * (frame.h / frame.w);                 // the whole photo's width / height
  const longPerW = Math.max(1, 1 / aspect);
  const at = (e: React.PointerEvent): [number, number] | null => {
    const b = imgRef.current?.getBoundingClientRect();
    if (!b || !b.width || !b.height) return null;
    return [r4(frame.x + ((e.clientX - b.left) / b.width) * frame.w), r4(frame.y + ((e.clientY - b.top) / b.height) * frame.h)];
  };
  const down = (e: React.PointerEvent) => {
    if (!tool || busy || points >= MAX_POINTS || strokes.length >= 60) return;
    const p = at(e); if (!p) return;
    e.preventDefault();
    // a tap keeps (or removes) the whole area of about that colour
    if (tap) { setStrokes((x) => [...x, { mode: tool, r: size, pts: [p], fill: true }]); return; }
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrawing({ mode: tool, r: size, pts: [p] });
  };
  const move = (e: React.PointerEvent) => {
    if (!drawing) return;
    const p = at(e), last = drawing.pts.at(-1)!;
    // a point every third of the brush's radius: smooth enough, and the request stays small
    if (!p || Math.hypot((p[0] - last[0]) * aspect, p[1] - last[1]) < (drawing.r * longPerW * aspect) / 3 || points + drawing.pts.length >= MAX_POINTS || drawing.pts.length >= 600) return;
    setDrawing({ ...drawing, pts: [...drawing.pts, p] });
  };
  const up = () => { if (drawing) setStrokes((x) => [...x, drawing]); setDrawing(null); };
  const view = (p: [number, number]) => `${((p[0] - frame.x) / frame.w).toFixed(4)},${((p[1] - frame.y) / frame.h).toFixed(4)}`;
  const shownWidth = imgRef.current?.getBoundingClientRect().width ?? 0;
  const strokeLine = (x: Stroke, k: number) => x.fill ? <polyline key={k} points={[x.pts[0]!, x.pts[0]!].map(view).join(" ")} fill="none" vectorEffect="non-scaling-stroke"
    stroke={x.mode === "keep" ? "rgb(34 197 94 / 0.9)" : "rgb(239 68 68 / 0.9)"} strokeWidth={10} strokeLinecap="round" /> : <polyline key={k} points={(x.pts.length === 1 ? [x.pts[0]!, x.pts[0]!] : x.pts).map(view).join(" ")} fill="none" vectorEffect="non-scaling-stroke"
    stroke={x.mode === "keep" ? "rgb(34 197 94 / 0.45)" : "rgb(239 68 68 / 0.45)"} strokeWidth={Math.max(2, (x.r * 2 * longPerW * shownWidth) / frame.w)} strokeLinecap="round" strokeLinejoin="round" />;

  const swatch = (key: string, label: string, colour: string, style?: React.CSSProperties) =>
    <button key={key} type="button" aria-pressed={bg === key} onClick={() => setBg(key)} disabled={busy}
      className="flex shrink-0 flex-col items-center gap-1 text-xs whitespace-nowrap text-muted-foreground aria-pressed:text-foreground">
      <span className={`size-9 rounded-full border shadow-sm ${bg === key ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : ""}`} style={style ?? { background: colour }} />{t(label)}</button>;

  return <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
    <DialogContent className="flex max-h-[94vh] flex-col gap-3 overflow-y-auto sm:max-w-3xl" onOpenAutoFocus={(e) => e.preventDefault()}>
      <DialogHeader><DialogTitle className="flex items-center gap-2"><Wand2 className="size-4" />{t("Enhance photo")}</DialogTitle>
        <DialogDescription>{t(cutWith === "google" ? "Google finds the item, it is cut out on your Umbrel and set on a new background. Your original stays as it is." : "The item is cut out on your Umbrel and set on a new background. Your original stays as it is.")}</DialogDescription></DialogHeader>
      {google?.offered && bg !== "off" && <div className="flex flex-col gap-1.5">
        <div className="segmented flex w-full flex-nowrap sm:w-fit" role="group" aria-label={t("Find the item")}>
          <button type="button" className="flex-1 whitespace-nowrap" aria-pressed={!google.on} disabled={busy} onClick={() => { setGoogle({ ...google, on: false }); keep("mycollections.cutwith", "local"); }}>{t("On this Umbrel")}</button>
          <button type="button" className="flex-1 whitespace-nowrap" aria-pressed={google.on} disabled={busy} onClick={() => { setGoogle({ ...google, on: true }); keep("mycollections.cutwith", "google"); }}>{t("With Google")}</button>
        </div>
        {google.on && <p className="text-xs text-muted-foreground">{t("This photo is sent to Google with your Gemini key, to find the item. Only its outline comes back; the photo's pixels stay as they are.")}</p>}
        {google.on && !loading && by.by === "local" && by.note && <p className="text-xs text-amber-700 dark:text-amber-400">{t("Cut out on this Umbrel instead: {x}", { x: t(by.note) })}</p>}
      </div>}
      <div className="relative shrink-0">
      <div className={`flex h-[min(56vh,520px)] items-center-safe justify-center-safe rounded-lg border ${zoom > 1 ? "overflow-auto" : "overflow-hidden"}`} style={{ background: bg === "transparent" || ghost ? CHECKER : "var(--muted)" }}>
        {preview && !error && <div className={`relative overflow-hidden ${zoom > 1 ? "shrink-0" : "max-h-full max-w-full"}`}>
          {ghost && <img src={photoUrl(photoId)} alt="" aria-hidden draggable={false} className="pointer-events-none absolute max-w-none opacity-35 select-none"
            style={{ width: `${100 / frame.w}%`, height: `${100 / frame.h}%`, left: `${(-frame.x / frame.w) * 100}%`, top: `${(-frame.y / frame.h) * 100}%` }} />}
          <img ref={imgRef} src={preview} alt="" draggable={false} onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth || 1, h: e.currentTarget.naturalHeight || 1 })}
            style={zoom > 1 ? { height: `calc(${zoom} * min(56vh, 520px) - 2px)`, maxHeight: "none", maxWidth: "none" } : undefined}
            className={`relative block max-h-[min(56vh,520px)] max-w-full select-none transition-opacity ${loading ? "opacity-40" : ""} ${tool && bg !== "off" ? "cursor-crosshair touch-none" : ""}`}
            onPointerDown={bg !== "off" ? down : undefined} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
          {tool && bg !== "off" && <svg className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden>
            {[...strokes, ...(drawing ? [drawing] : [])].map(strokeLine)}</svg>}
        </div>}
        {error && <p className="max-w-sm px-4 text-center text-sm text-destructive">{error}</p>}
      </div>
        {loading && <span className="pointer-events-none absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-md bg-background/90 px-3 py-1.5 text-sm whitespace-nowrap shadow-sm"><Loader2 className="size-4 animate-spin" />{t(cutWith === "google" && !by.by ? "Asking Google to find the item…" : "Cutting out the item…")}</span>}
        {bg !== "off" && preview && !error && <div className="segmented absolute right-2 bottom-2 bg-background/90 shadow-sm" role="group" aria-label={t("Zoom")}>
          {[1, 2, 3].map((z) => <button key={z} type="button" aria-pressed={zoom === z} onClick={() => setZoom(z)} className="tabular-nums">{z}×</button>)}</div>}
      </div>
      {bg !== "off" && <div className="flex flex-col gap-2 rounded-lg border p-3">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium whitespace-nowrap">{t("Fix the cut-out")}</span>
          <span className="ml-auto flex gap-1">
            <Button variant="ghost" size="sm" disabled={busy || !strokes.length} onClick={() => setStrokes((x) => x.slice(0, -1))} title={t("Undo stroke")} aria-label={t("Undo stroke")}><Undo2 /><span className="hidden sm:inline">{t("Undo stroke")}</span></Button>
            <Button variant="ghost" size="sm" disabled={busy || !fixed} onClick={() => { setStrokes([]); setKeepMore(0); }}>{t("Clear")}</Button>
          </span>
        </div>
        <div className="segmented flex w-full flex-nowrap sm:w-fit" role="group" aria-label={t("Brush")}>
          <button type="button" className="min-w-0 flex-1 px-2 whitespace-nowrap" aria-pressed={tool === ""} onClick={() => setTool("")}>{t("No brush")}</button>
          <button type="button" className="inline-flex min-w-0 flex-1 items-center justify-center gap-1 px-2 whitespace-nowrap" aria-pressed={tool === "keep"} onClick={() => setTool("keep")} disabled={!!error}><Brush className="size-3.5 shrink-0" />{t("Restore")}</button>
          <button type="button" className="inline-flex min-w-0 flex-1 items-center justify-center gap-1 px-2 whitespace-nowrap" aria-pressed={tool === "remove"} onClick={() => setTool("remove")} disabled={!!error}><Eraser className="size-3.5 shrink-0" />{t("Erase")}</button>
        </div>
        {tool && <div className="segmented flex w-full flex-nowrap sm:w-fit" role="group" aria-label={t("How")}>
          <button type="button" className="inline-flex flex-1 items-center justify-center gap-1 whitespace-nowrap" aria-pressed={!tap} onClick={() => setTap(false)}><Brush className="size-3.5 shrink-0" />{t("Paint")}</button>
          <button type="button" className="inline-flex flex-1 items-center justify-center gap-1 whitespace-nowrap" aria-pressed={tap} onClick={() => setTap(true)}><MousePointerClick className="size-3.5 shrink-0" />{t("Tap an area")}</button>
        </div>}
        <p className="text-xs text-muted-foreground">{t(tap && tool ? "Tap a part of the item the cut-out took away (with Restore) or leftover background (with Erase): the whole area of that colour changes." : "Paint with Restore over parts of the item the cut-out took away (shown faintly), or with Erase over background it left.")}
          {zoom > 1 && tool ? " " + t("To move around while zoomed in, choose No brush.") : ""}</p>
        <div className="grid gap-x-5 gap-y-2 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm"><span className="whitespace-nowrap">{t("Brush size")}</span>
            <input type="range" min={0.005} max={0.08} step={0.001} value={size} disabled={busy} className="w-full accent-primary" onChange={(e) => setSize(Number(e.target.value))} /></label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="flex justify-between gap-2"><span className="whitespace-nowrap">{t("Keep more")}</span><span className="text-muted-foreground tabular-nums">{keepMore}</span></span>
            <input type="range" min={0} max={100} step={1} value={keepMore} disabled={busy || !!error} className="w-full accent-primary"
              onChange={(e) => setKeepMore(Number(e.target.value))} onDoubleClick={() => setKeepMore(0)} /></label>
        </div>
      </div>}
      <div className="flex flex-wrap items-start gap-x-4 gap-y-3 px-1 pt-1">
        {SWATCHES.map(([k, l, c]) => swatch(k, l, c, k === "auto" ? { background: auto ? `linear-gradient(135deg, ${auto} 50%, var(--background) 50%)` : "conic-gradient(#F8FAFC 0 33%, #E2E8F0 0 66%, #1E293B 0)" } : undefined))}
        {swatch("transparent", "Transparent", "", { background: CHECKER })}
        <label className="flex shrink-0 flex-col items-center gap-1 text-xs whitespace-nowrap text-muted-foreground">
          <span className={`relative size-9 overflow-hidden rounded-full border shadow-sm ${bg.startsWith("#") ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : ""}`} style={{ background: custom }}>
            <input type="color" value={custom} disabled={busy} aria-label={t("Your colour")} className="absolute inset-0 size-full cursor-pointer opacity-0"
              onChange={(e) => { setCustom(e.target.value.toUpperCase()); setBg(e.target.value.toUpperCase()); }} /></span>{t("Your colour")}</label>
        <span className="hidden h-12 w-px self-center bg-border sm:block" />
        {swatch("off", "No cut-out", "", { background: "linear-gradient(135deg, var(--muted) 45%, var(--border) 45% 55%, var(--muted) 55%)" })}
      </div>
      {bg !== "off" && <div className="grid gap-x-5 gap-y-2 px-1 sm:grid-cols-3">
        {([["brightness", "Brightness", -50, 50], ["contrast", "Contrast", -50, 50], ["sharpness", "Sharpness", 0, 100]] as const).map(([k, label, lo, hi]) => <label key={k} className="flex flex-col gap-1 text-sm">
          <span className="flex justify-between gap-2"><span className="whitespace-nowrap">{t(label)}</span>
            <span className="text-muted-foreground tabular-nums">{adj[k] > 0 && k !== "sharpness" ? "+" : ""}{adj[k]}</span></span>
          <input type="range" min={lo} max={hi} step={1} value={adj[k]} disabled={busy || !!error} className="w-full accent-primary"
            onChange={(e) => setAdj((x) => ({ ...x, [k]: Number(e.target.value) }))} onDoubleClick={() => setAdj((x) => ({ ...x, [k]: 0 }))} />
        </label>)}
      </div>}
      {bg === "off" && <p className="text-sm text-muted-foreground">{t(crop ? "Straightens, crops and evens out the light, keeping the photo's own background." : "Straightens and evens out the light, keeping the photo's own background and size.")}</p>}
      <label className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-1 text-sm">
        <span className="flex items-center gap-2 whitespace-nowrap"><input type="checkbox" checked={crop} disabled={busy} onChange={(e) => setCrop(e.target.checked)} className="size-4 accent-primary" />
        {t("Crop to the item")}</span><span className="text-muted-foreground">{t("(zooms in; off keeps the photo's size)")}</span></label>
      <DialogFooter className="flex-row flex-wrap items-center gap-2 sm:justify-between">
        <Button variant="ghost" disabled={busy || (bg === "auto" && !touched && !crop && !fixed)} onClick={() => { setBg("auto"); setCrop(false); setAdj({ brightness: 0, contrast: 0, sharpness: 0 }); setStrokes([]); setKeepMore(0); setTool(""); setTap(false); setZoom(1); }}>{t("Reset")}</Button>
        <span className="ml-auto flex gap-2"><Button variant="ghost" onClick={onClose} disabled={busy}>{t("Cancel")}</Button>
          <Button disabled={busy || (bg !== "off" && (loading || !!error))} onClick={() => void apply()}>{busy && <Loader2 className="animate-spin" />}{t("Apply")}</Button></span>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
