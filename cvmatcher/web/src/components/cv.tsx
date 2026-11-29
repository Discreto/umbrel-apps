/** CV Matcher building blocks on top of the shared kit: score and status badges, rating dots and the
 *  CV text with the AI's quotes highlighted. */
import { useMemo } from "react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export const DECISION_LABELS: Record<string, string> = {
  advance: "Advance to next round",
  hold: "On hold",
  needs_info: "Needs more information",
  reject: "Do not advance",
};

/** 0–100 score as a coloured pill: green from 70, amber from 45, red below. */
export function ScoreBadge({ score, className }: { score: number; className?: string }) {
  const tone = score >= 70 ? "bg-positive/10 text-positive" : score >= 45 ? "bg-amber-500/10 text-amber-600 dark:text-amber-400" : "bg-negative/10 text-negative";
  return <span className={cn("inline-flex min-w-9 items-center justify-center rounded-full px-2 py-0.5 text-sm font-medium tabular-nums", tone, className)}>{score}</span>;
}

export function StatusBadge({ status }: { status: "ai_draft" | "signed_off" }) {
  // assessments are a check for yourself; only older ones that were signed off show a badge
  return status === "signed_off" ? <Badge className="bg-positive/10 text-positive">Signed off</Badge> : null;
}

export function ConfidenceBadge({ label }: { label: string }) {
  return <Badge variant={label === "High" ? "secondary" : "outline"} className={cn(label === "Low" && "border-amber-500/40 text-amber-600 dark:text-amber-400")}>{label}</Badge>;
}

/** 0–4 as four dots. */
export function Rating({ value }: { value: number }) {
  return <span className="inline-flex items-center gap-1" aria-label={`${value} out of 4`}>
    {[1, 2, 3, 4].map((n) => <span key={n} className={cn("size-2.5 rounded-full", n <= value ? "bg-primary" : "bg-muted")} />)}
  </span>;
}

export interface Evidence { quote: string; verified: boolean; start?: number; end?: number; approximate?: boolean }

/** The CV as plain text with <mark> spans; no HTML from the CV is ever interpreted (A05-3). */
export function CvText({ text, criteria }: { text: string; criteria: { evidence: Evidence[] }[] }) {
  const parts = useMemo(() => {
    const spans: { start: number; end: number; id: string }[] = [];
    criteria.forEach((c, ci) => c.evidence.forEach((e, qi) => {
      if (e.verified && e.start !== undefined && e.end !== undefined) spans.push({ start: e.start, end: e.end, id: `q-${ci}-${qi}` });
    }));
    spans.sort((x, y) => x.start - y.start);
    const out: { text: string; ids?: string[] }[] = [];
    let pos = 0, i = 0;
    while (i < spans.length) {
      const s = spans[i]!;
      let end = s.end;
      const ids = [s.id];
      let j = i + 1;
      while (j < spans.length && spans[j]!.start <= end) { end = Math.max(end, spans[j]!.end); ids.push(spans[j]!.id); j++; }
      const start = Math.max(s.start, pos);
      if (start > pos) out.push({ text: text.slice(pos, start) });
      if (end > start) out.push({ text: text.slice(start, end), ids });
      pos = Math.max(pos, end);
      i = j;
    }
    out.push({ text: text.slice(pos) });
    return out;
  }, [text, criteria]);
  return <div className="cv-text max-h-[70vh] overflow-y-auto rounded-lg bg-container-inset p-4 text-sm leading-relaxed whitespace-pre-wrap">
    {parts.map((p, k) => p.ids
      ? <mark key={k} id={p.ids[0]} className="evidence">{p.ids.slice(1).map((extra) => <span key={extra} id={extra} />)}{p.text}</mark>
      : <span key={k}>{p.text}</span>)}
  </div>;
}

/** Scrolls the CV text to a quote and flashes it. */
export function showQuote(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  const mark = el.closest("mark") ?? el;
  mark.classList.add("flash");
  setTimeout(() => mark.classList.remove("flash"), 1500);
}
