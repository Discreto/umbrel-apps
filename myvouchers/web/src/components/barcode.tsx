/** The voucher's code as a QR code or barcode, big and on white, to show at a till: the type it was scanned
 *  from, or one made from a typed code (QR code or Code 128). Drawn in the browser with zxing (bundled WebAssembly, loaded only when opened). */
import { Barcode, Loader2, QrCode } from "lucide-react";
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { t } from "@/lib/i18n";

type Writer = typeof import("zxing-wasm/writer");
let writer: Promise<Writer> | null = null;
function loadWriter(): Promise<Writer> {
  writer ??= Promise.all([import("zxing-wasm/writer"), import("zxing-wasm/writer/zxing_writer.wasm?url")]).then(([z, wasm]) => {
    z.prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? wasm.default : prefix + path) } });
    return z;
  });
  return writer;
}
export const isMatrix = (format: string) => ["QRCode", "AztecCode", "DataMatrix", "PDF417"].includes(format);

/** What to draw: the scanned type when there is one, otherwise a QR code or a Code 128 barcode of the typed code. */
export function formatsFor(scanned: string) {
  return { qr: isMatrix(scanned) ? scanned : "QRCode", bar: scanned && !isMatrix(scanned) ? scanned : "Code128" };
}

export function BarcodeDialog({ code, scanned, kind: start, title, onClose }: { code: string; scanned: string; kind: "qr" | "bar"; title: string; onClose: () => void }) {
  const [kind, setKind] = useState(start);
  const format = formatsFor(scanned)[kind];
  const [src, setSrc] = useState(""), [failed, setFailed] = useState(false);
  useEffect(() => {
    let url = "", alive = true;
    setSrc(""); setFailed(false);
    loadWriter()
      .then((z) => z.writeBarcode(code, { format: format as never, scale: isMatrix(format) ? 10 : 4, withQuietZones: true }))
      .then((r) => { if (!alive) return; if (!r.image || r.error) { setFailed(true); return; } url = URL.createObjectURL(r.image); setSrc(url); })
      .catch(() => alive && setFailed(true));
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [code, format]);
  return <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
    <DialogContent className="bg-white text-neutral-900 sm:max-w-xl">
      <DialogTitle className="pr-8" translate="no">{title}</DialogTitle>
      <DialogDescription className="text-neutral-600">{t("Turn your screen brightness up and hold it to the scanner.")}</DialogDescription>
      <div className="flex min-h-48 items-center justify-center">
        {src ? <img src={src} alt={t("Barcode of the voucher code")} className={isMatrix(format) ? "aspect-square w-full max-w-80 [image-rendering:pixelated]" : "h-40 w-full object-contain [image-rendering:pixelated]"} />
          : failed ? <p className="text-sm">{t(kind === "bar" ? "This code can't be drawn as a barcode. Try the QR code." : "This code can't be drawn as a QR code. Show the code or a photo instead.")}</p>
          : <Loader2 className="size-6 animate-spin text-neutral-500" />}
      </div>
      <code className="text-center font-mono text-lg tracking-wider break-all" translate="no">{code}</code>
      <div className="flex justify-center gap-2">
        {(["qr", "bar"] as const).map((k) => <button key={k} type="button" onClick={() => setKind(k)} aria-pressed={kind === k}
          className={kind === k ? "inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white" : "inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-medium text-neutral-700"}>
          {k === "qr" ? <QrCode className="size-4" /> : <Barcode className="size-4" />}{t(k === "qr" ? "QR code" : "Barcode")}</button>)}
      </div>
    </DialogContent>
  </Dialog>;
}
