/** Score ring, the met/partly/missing bar and the CV pop-up (the CV's text, read in the app; the file
 *  itself is only ever a download). */
import { Download, ExternalLink, Loader2, Printer } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, errorText } from "@/lib/api";
import { cn } from "@/lib/utils";
import { PdfPages } from "@/components/pdf-pages";

/** Same colours as ScoreBadge: green from 70, amber from 45, red below. */
export const scoreTone = (score: number) => (score >= 70 ? "text-positive" : score >= 45 ? "text-amber-500 dark:text-amber-400" : "text-negative");

export function ScoreRing({ score, size = 112, label = "match" }: { score: number | null; size?: number; label?: string }) {
  const r = 44, c = 2 * Math.PI * r, value = Math.max(0, Math.min(100, score ?? 0));
  return <div className={cn("relative shrink-0", score === null ? "text-muted-foreground" : scoreTone(value))} style={{ width: size, height: size }}>
    <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden="true">
      <circle cx="50" cy="50" r={r} fill="none" stroke="currentColor" strokeOpacity={0.15} strokeWidth="7" />
      {score !== null && <circle cx="50" cy="50" r={r} fill="none" stroke="currentColor" strokeWidth="7" strokeLinecap="round" strokeDasharray={`${(value / 100) * c} ${c}`} />}
    </svg>
    <div className="absolute inset-0 flex flex-col items-center justify-center">
      <span className="text-2xl font-semibold tabular-nums">{score === null ? "–" : `${value}%`}</span>
      <span className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">{label}</span>
    </div>
  </div>;
}

/** Requirements met (3-4), partly (2), weak (1) and without evidence (0), as one bar with a legend. */
export function RequirementBar({ met, partly, weak, none, total }: { met: number; partly: number; weak: number; none: number; total: number }) {
  if (!total) return null;
  const seg = (n: number, cls: string) => n > 0 && <span className={cls} style={{ width: `${(100 * n) / total}%` }} />;
  const item = (n: number, cls: string, text: string) => <span className="inline-flex items-center gap-1.5"><span className={cn("size-2.5 rounded-sm", cls)} /><span className="font-medium tabular-nums">{n}</span>{text}</span>;
  return <div className="flex flex-col gap-2">
    <div className="flex h-2 overflow-hidden rounded-full bg-muted">
      {seg(met, "bg-positive")}{seg(partly, "bg-amber-400")}{seg(weak, "bg-negative/70")}
    </div>
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
      {item(met, "bg-positive", "Met")}{item(partly, "bg-amber-400", "Partly")}{item(weak, "bg-negative/70", "Weak")}{item(none, "bg-muted-foreground/30", "No evidence")}
    </div>
  </div>;
}

/** Card frame with a coloured top edge for the score (none yet: neutral). */
export const scoreCard = (score: number | null) => cn("flex flex-col overflow-hidden rounded-xl border border-t-4 bg-card",
  score === null ? "border-t-border" : score >= 70 ? "border-t-positive" : score >= 45 ? "border-t-amber-400" : "border-t-negative");

/** Small figure with a caption, for the stats row at the bottom of a card. */
export function MiniStat({ value, label }: { value: ReactNode; label: string }) {
  return <div className="flex min-w-0 flex-1 flex-col items-center px-2 text-center">
    <span className="truncate text-sm font-semibold tabular-nums">{value}</span>
    <span className="text-[11px] leading-tight text-muted-foreground">{label}</span>
  </div>;
}

/** "View CV": the CV's text in a pop-up, with the original file as a download. */
export function CvDialog({ cvId, onClose }: { cvId: string; onClose: () => void }) {
  type Cv = { label: string; fileName: string; fileType: string; text: string; truncated: boolean };
  const [cv, setCv] = useState<Cv | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"pdf" | "text">("pdf");
  useEffect(() => { api<Cv>("GET", `/api/candidates/${cvId}/text`).then((c) => { setCv(c); if (c.fileType !== "pdf") setTab("text"); }, (e) => setError(errorText(e))); }, [cvId]);
  const isPdf = cv?.fileType === "pdf";
  return <Dialog open onOpenChange={(o) => !o && onClose()}>
    <DialogContent className="flex h-[90vh] max-h-[90vh] flex-col gap-4 sm:max-w-4xl">
      <DialogHeader>
        <DialogTitle>{cv?.label ?? "CV"}</DialogTitle>
        <DialogDescription>{!cv ? "Loading…" : isPdf
          ? (cv.truncated ? "Your PDF as it is. The AI reads its text; it's long, so only the first part is used." : "Your PDF as it is. The AI reads its text, shown under the other tab.")
          : <>Text read from {cv.fileName}{cv.truncated ? "; it's long, so only the first part is used" : ""}. Print it or save it as a PDF; download the file for the original layout.</>}</DialogDescription>
      </DialogHeader>
      {isPdf && <div className="segmented self-start" role="group" aria-label="Show">
        <button type="button" aria-pressed={tab === "pdf"} onClick={() => setTab("pdf")}>PDF</button>
        <button type="button" aria-pressed={tab === "text"} onClick={() => setTab("text")}>Text the AI reads</button>
      </div>}
      <div className="min-h-0 flex-1 overflow-hidden rounded-lg border">
        {error ? <p className="p-4 text-sm text-negative">{error}</p>
          : !cv ? <Loader2 className="mx-auto mt-6 animate-spin text-muted-foreground" />
          : isPdf && tab === "pdf" ? <PdfPages url={`/api/candidates/${cvId}/view`} title={cv.label} />
          : <div className="print-area h-full overflow-y-auto bg-white p-8 text-black dark:bg-white">
            <h1 className="mb-4 text-xl font-semibold" translate="no">{cv.label}</h1>
            <p className="text-sm leading-relaxed whitespace-pre-wrap" translate="no">{cv.text}</p>
          </div>}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        {cv && (!isPdf || tab === "text") && <Button variant="outline" onClick={() => window.print()}><Printer />Print or save as PDF</Button>}
        {isPdf && tab === "pdf" && <Button variant="outline" asChild><a href={`/api/candidates/${cvId}/view`} target="_blank" rel="noopener noreferrer"><ExternalLink />Open in a new tab</a></Button>}
        <Button variant="outline" asChild><a href={`/api/candidates/${cvId}/file`}><Download />Download original</a></Button>
      </div>
    </DialogContent>
  </Dialog>;
}
