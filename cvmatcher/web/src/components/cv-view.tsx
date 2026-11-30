/** Score ring, the met/partly/missing bar and the CV pop-up (the CV's text, read in the app; the file
 *  itself is only ever a download). */
import { Download, Loader2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, errorText } from "@/lib/api";
import { cn } from "@/lib/utils";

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
  const [cv, setCv] = useState<{ label: string; fileName: string; text: string; truncated: boolean } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api<{ label: string; fileName: string; text: string; truncated: boolean }>("GET", `/api/candidates/${cvId}/text`).then(setCv, (e) => setError(errorText(e))); }, [cvId]);
  return <Dialog open onOpenChange={(o) => !o && onClose()}>
    <DialogContent className="flex max-h-[90vh] flex-col gap-4 sm:max-w-3xl">
      <DialogHeader>
        <DialogTitle>{cv?.label ?? "CV"}</DialogTitle>
        <DialogDescription>{cv ? <>Text read from {cv.fileName}{cv.truncated ? "; it's long, so only the first part is used" : ""}. Layout and images aren't shown: download the file for the original.</> : "Loading…"}</DialogDescription>
      </DialogHeader>
      <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border bg-muted/30 p-4">
        {error ? <p className="text-sm text-negative">{error}</p>
          : cv ? <p className="text-sm leading-relaxed whitespace-pre-wrap">{cv.text}</p>
          : <Loader2 className="mx-auto animate-spin text-muted-foreground" />}
      </div>
      <div className="flex justify-end"><Button variant="outline" asChild><a href={`/api/candidates/${cvId}/file`}><Download />Download original</a></Button></div>
    </DialogContent>
  </Dialog>;
}
