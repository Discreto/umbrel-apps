/** The voucher's code drawn again as the barcode or QR code it was scanned from, big and on white, to show at a
 *  till. Drawn in the browser with zxing (bundled WebAssembly, loaded only when opened). */
import { Loader2 } from "lucide-react";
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

export function BarcodeDialog({ code, format, title, onClose }: { code: string; format: string; title: string; onClose: () => void }) {
  const [src, setSrc] = useState(""), [failed, setFailed] = useState(false);
  useEffect(() => {
    let url = "", alive = true;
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
          : failed ? <p className="text-sm">{t("This code can't be drawn as a barcode. Show the code or a photo instead.")}</p>
          : <Loader2 className="size-6 animate-spin text-neutral-500" />}
      </div>
      <code className="text-center font-mono text-lg tracking-wider break-all" translate="no">{code}</code>
    </DialogContent>
  </Dialog>;
}
