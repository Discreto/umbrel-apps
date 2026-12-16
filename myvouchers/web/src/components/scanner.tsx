/** Scan a voucher's barcode or QR code: live with the camera (needs the https address, e.g. the Public address),
 *  or from a photo (works everywhere, also on http). Reading happens in the browser with zxing (WebAssembly,
 *  bundled with the app): the picture never leaves the phone or computer. Loaded only when the scanner opens. */
import { Camera, ImageUp, Loader2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";

type Reader = typeof import("zxing-wasm/reader");
let reader: Promise<Reader> | null = null;
/** zxing, with its .wasm served by the app itself (never a CDN). */
function loadReader(): Promise<Reader> {
  reader ??= Promise.all([import("zxing-wasm/reader"), import("zxing-wasm/reader/zxing_reader.wasm?url")]).then(([z, wasm]) => {
    z.prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? wasm.default : prefix + path) } });
    return z;
  });
  return reader;
}
const OPTIONS = { tryHarder: true, maxNumberOfSymbols: 1 } as const;
/** The barcode type to keep, if the app can draw it again (server: CODE_FORMATS). */
const DRAWABLE: Record<string, string> = { QRCode: "QRCode", QRCodeModel2: "QRCode", Code128: "Code128", EAN13: "EAN13", EAN8: "EAN8", UPCA: "UPCA", UPCE: "UPCE",
  Code39: "Code39", Code39Std: "Code39", Code93: "Code93", Codabar: "Codabar", ITF: "ITF", PDF417: "PDF417", Aztec: "AztecCode", AztecCode: "AztecCode", DataMatrix: "DataMatrix" };
export const drawable = (format: string) => DRAWABLE[format] ?? "";

/** onResult gets the code, its barcode type (when it can be drawn again) and, when read from a photo, that photo. */
export function Scanner({ onResult, onClose }: { onResult: (text: string, format: string, photo?: File) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<"starting" | "live" | "nocamera" | "reading">("starting");
  const [error, setError] = useState("");
  const done = useRef(false);

  useEffect(() => {
    let stream: MediaStream | null = null, timer = 0, stopped = false;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const tick = async () => {
      const v = video.current;
      if (stopped || done.current || !v || !ctx) return;
      if (v.readyState >= 2 && v.videoWidth) {
        const scale = Math.min(1, 1280 / v.videoWidth);
        canvas.width = Math.round(v.videoWidth * scale); canvas.height = Math.round(v.videoHeight * scale);
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
        try {
          const z = await loadReader();
          const [hit] = await z.readBarcodes(ctx.getImageData(0, 0, canvas.width, canvas.height), OPTIONS);
          if (hit?.isValid && hit.text && !stopped && !done.current) { done.current = true; onResult(hit.text, drawable(hit.format)); return; }
        } catch { /* a frame that can't be read: try the next one */ }
      }
      timer = window.setTimeout(() => void tick(), 250);
    };
    void (async () => {
      void loadReader().catch(() => setError(t("The scanner couldn't start. Reload the page and try again.")));
      if (!navigator.mediaDevices?.getUserMedia) { setState("nocamera"); return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
        if (stopped) { stream.getTracks().forEach((tr) => tr.stop()); return; }
        if (video.current) { video.current.srcObject = stream; await video.current.play().catch(() => undefined); }
        setState("live");
        void tick();
      } catch { setState("nocamera"); }
    })();
    return () => { stopped = true; clearTimeout(timer); stream?.getTracks().forEach((tr) => tr.stop()); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const fromPhoto = async (f: File | undefined) => {
    if (!f) return;
    setError(""); const before = state; setState("reading");
    try {
      if (f.size > 25_000_000) throw new Error("big");
      const z = await loadReader();
      const [hit] = await z.readBarcodes(f, OPTIONS);
      if (hit?.isValid && hit.text) { done.current = true; onResult(hit.text, drawable(hit.format), f); return; }
      setError(t("No barcode or QR code found in this photo. Try a sharper photo, closer to the code."));
    } catch { setError(t("This photo can't be read. Try another one.")); }
    setState(before);
    if (file.current) file.current.value = "";
  };

  return <div className="flex flex-col gap-3 rounded-xl border bg-muted/40 p-3">
    <div className="flex items-center justify-between gap-2">
      <div className="text-sm font-medium">{t("Scan the voucher's barcode or QR code")}</div>
      <Button variant="ghost" size="icon" className="size-8" onClick={onClose} aria-label={t("Close")}><X /></Button>
    </div>
    {state !== "nocamera" && <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg bg-black sm:aspect-video">
      <video ref={video} className="size-full object-cover" playsInline muted />
      {state === "live" && <div aria-hidden className="pointer-events-none absolute inset-x-[12%] inset-y-[22%] rounded-lg border-2 border-white/80 shadow-[0_0_0_9999px_rgb(0_0_0/0.25)]" />}
      {(state === "starting" || state === "reading") && <div className="absolute inset-0 flex items-center justify-center text-white"><Loader2 className="size-6 animate-spin" /></div>}
    </div>}
    <p className="text-sm text-muted-foreground">{state === "nocamera"
      ? t("The camera can't be used here (it needs the https address, and your permission). Take or choose a photo of the code instead.")
      : t("Hold the code inside the frame. The picture stays on this device.")}</p>
    {error && <p className="text-sm text-negative">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <input ref={file} type="file" accept="image/*" className="hidden" onChange={(e) => void fromPhoto(e.target.files?.[0])} />
      <Button variant="outline" size="sm" onClick={() => file.current?.click()} disabled={state === "reading"}>
        {state === "nocamera" ? <Camera /> : <ImageUp />}{t(state === "nocamera" ? "Take or choose a photo" : "Use a photo instead")}</Button>
    </div>
  </div>;
}
