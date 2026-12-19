/**
 * "Enhance photo" (1.10.0): the item is cut out of its photo on the Umbrel (a small AI model, nothing leaves it),
 * its light evened out, and set on a background. Auto picks a colour that contrasts with the item; the swatches,
 * any colour, or transparent (PNG) can be chosen instead, and "No cut-out" keeps the photo's own background.
 * The photo keeps its own size and framing (1.20.4); "Crop to the item" zooms in on the item as before.
 * The preview is made on the Umbrel; Apply adds the result next to the original, which stays as it was.
 */
import { Loader2, Wand2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, ApiError } from "@/lib/api";
import { photoUrl } from "@/lib/collections";
import { t } from "@/lib/i18n";
import { notify } from "@/lib/toast";

/** The owner's palette, then transparent; "off" keeps the background. */
const SWATCHES: [string, string, string][] = [
  ["auto", "Auto", ""], ["offwhite", "Off-white", "#F8FAFC"], ["softgrey", "Soft grey", "#E2E8F0"],
  ["darkslate", "Dark slate", "#1E293B"], ["matteblack", "Matte black", "#0F172A"],
];
const CHECKER = "repeating-conic-gradient(#cbd5e1 0% 25%, #f8fafc 0% 50%) 50% / 16px 16px";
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

  // the preview, made on the Umbrel: the first one cuts the item out (a few seconds), then only the background changes
  useEffect(() => {
    // "No cut-out" is made only on Apply: the preview is the photo itself
    if (bg === "off") { setPreview(photoUrl(photoId)); setLoading(false); setError(""); return; }
    let live = true, url = "";
    setLoading(true); setError("");
    void (async () => {
      try {
        for (let i = 0; i < 20; i++) {
          const r = await fetch(`${photoUrl(photoId)}/enhance-preview?${new URLSearchParams({ bg, brightness: String(shown.brightness), contrast: String(shown.contrast), sharpness: String(shown.sharpness), crop: crop ? "1" : "0" })}`, { credentials: "same-origin" });
          if (r.status === 429) { await new Promise((ok) => setTimeout(ok, 1500)); continue; }   // another photo is being cut out
          if (!r.ok) { const j = (await r.json().catch(() => ({}))) as { error?: { message?: string } }; throw new Error(j.error?.message ?? t("This photo couldn't be enhanced.")); }
          const blob = await r.blob();
          if (!live) return;
          if (bg === "auto") setAuto(r.headers.get("X-Background") ?? "");
          url = URL.createObjectURL(blob);
          setPreview(url);
          return;
        }
        throw new Error(t("Another photo is being enhanced. Try again in a moment."));
      } catch (e) { if (live) setError(errorText(e)); } finally { if (live) setLoading(false); }
    })();
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [photoId, bg, shown, crop]);

  const apply = async () => {
    setBusy(true);
    try {
      const r = await api<{ photos: string[] }>("POST", `${photoUrl(photoId)}/enhance`, { background: bg, crop, ...(bg !== "off" && touched ? { adjust: adj } : {}) });
      onSaved(r.photos);
      notify(t("Enhanced copy added next to the original. Make it the cover with the star if you prefer it."));
      onClose();
    } catch (e) { notify(errorText(e), true); } finally { setBusy(false); }
  };

  const swatch = (key: string, label: string, colour: string, style?: React.CSSProperties) =>
    <button key={key} type="button" aria-pressed={bg === key} onClick={() => setBg(key)} disabled={busy}
      className="flex shrink-0 flex-col items-center gap-1 text-xs whitespace-nowrap text-muted-foreground aria-pressed:text-foreground">
      <span className={`size-9 rounded-full border shadow-sm ${bg === key ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : ""}`} style={style ?? { background: colour }} />{t(label)}</button>;

  return <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
    <DialogContent className="flex max-h-[94vh] flex-col gap-3 overflow-y-auto sm:max-w-3xl" onOpenAutoFocus={(e) => e.preventDefault()}>
      <DialogHeader><DialogTitle className="flex items-center gap-2"><Wand2 className="size-4" />{t("Enhance photo")}</DialogTitle>
        <DialogDescription>{t("The item is cut out on your Umbrel and set on a new background. Your original stays as it is.")}</DialogDescription></DialogHeader>
      <div className="relative flex h-[min(56vh,520px)] shrink-0 items-center justify-center overflow-hidden rounded-lg border" style={{ background: bg === "transparent" ? CHECKER : "var(--muted)" }}>
        {preview && !error && <img src={preview} alt="" className={`max-h-full max-w-full object-contain transition-opacity ${loading ? "opacity-40" : ""}`} />}
        {loading && <span className="absolute flex items-center gap-2 rounded-md bg-background/90 px-3 py-1.5 text-sm shadow-sm"><Loader2 className="size-4 animate-spin" />{t("Cutting out the item…")}</span>}
        {error && <p className="max-w-sm px-4 text-center text-sm text-destructive">{error}</p>}
      </div>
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
        <Button variant="ghost" disabled={busy || (bg === "auto" && !touched && !crop)} onClick={() => { setBg("auto"); setCrop(false); setAdj({ brightness: 0, contrast: 0, sharpness: 0 }); }}>{t("Reset")}</Button>
        <span className="ml-auto flex gap-2"><Button variant="ghost" onClick={onClose} disabled={busy}>{t("Cancel")}</Button>
          <Button disabled={busy || (bg !== "off" && (loading || !!error))} onClick={() => void apply()}>{busy && <Loader2 className="animate-spin" />}{t("Apply")}</Button></span>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
