/** Photos and PDFs of a voucher: thumbnails and a full-screen view to show at a till. Adding and removing them is
 *  in the voucher's Edit form. They are stored encrypted on the Umbrel (server/src/vouchers/files.ts). */
import { Download, FileText, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { download, errorText } from "@/lib/api";
import { t } from "@/lib/i18n";
import { notify } from "@/lib/toast";
import { fileUrl, isImage, type VoucherFile } from "@/lib/vouchers";

export const FILE_ACCEPT = "image/jpeg,image/png,image/webp,image/gif,image/*,application/pdf";
const kb = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);

/** A small square: the photo, or a PDF icon with its name. */
export function FileTile({ src, pdf, name, onOpen, onRemove }: { src?: string; pdf?: boolean; name: string; onOpen?: () => void; onRemove?: () => void }) {
  return <div className="group relative size-24 shrink-0 overflow-hidden rounded-lg border bg-muted/40">
    <button type="button" onClick={onOpen} className="flex size-full items-center justify-center" title={name}>
      {pdf ? <span className="flex flex-col items-center gap-1 px-1.5 text-center"><FileText className="size-7 text-muted-foreground" /><span className="line-clamp-2 text-[11px] break-all text-muted-foreground">{name || "PDF"}</span></span>
        : <img src={src} alt={name} loading="lazy" className="size-full object-cover" />}
    </button>
    {onRemove && <button type="button" onClick={onRemove} aria-label={t("Remove")} title={t("Remove")}
      className="absolute top-1 right-1 flex size-6 items-center justify-center rounded-full bg-black/60 text-white"><X className="size-3.5" /></button>}
  </div>;
}

export function VoucherFiles({ voucherId, files }: { voucherId: string; files: VoucherFile[] }) {
  const [open, setOpen] = useState<VoucherFile | null>(null);
  const openFile = (f: VoucherFile) => (isImage(f) ? setOpen(f) : void download(fileUrl(voucherId, f.id), f.name || "voucher.pdf").catch((e) => notify(errorText(e), true)));

  return <div className="flex flex-col gap-3">
    {files.length ? <div className="flex flex-wrap gap-2">
      {files.map((f) => <FileTile key={f.id} src={isImage(f) ? fileUrl(voucherId, f.id) : undefined} pdf={!isImage(f)} name={f.name} onOpen={() => openFile(f)} />)}
    </div> : <p className="text-sm text-muted-foreground">{t("No photos or files yet. Add a photo of the card, its QR code or the e-mail with the voucher with Edit.")}</p>}
    {open && <Dialog open onOpenChange={(o) => { if (!o) setOpen(null); }}>
      <DialogContent className="sm:max-w-3xl">
        <DialogTitle className="truncate pr-8">{open.name || t("Photo")}</DialogTitle>
        <DialogDescription>{kb(open.size)}</DialogDescription>
        <img src={fileUrl(voucherId, open.id)} alt={open.name} className="max-h-[70svh] w-full rounded-lg bg-white object-contain" />
        <div className="flex justify-end">
          <Button variant="outline" size="sm" onClick={() => void download(`${fileUrl(voucherId, open.id)}?download=1`, open.name || "voucher.jpg").catch((e) => notify(errorText(e), true))}><Download />{t("Download")}</Button>
        </div>
      </DialogContent>
    </Dialog>}
  </div>;
}
