/** Selected jobs sidebar (next to the rail, like MyFinances' accounts sidebar): your number of CVs on top,
 *  then every selected job with your best CV's score (coloured) and where it came from. Opens as a drawer on a phone. */
import { BriefcaseBusiness, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useNav } from "@/lib/router";
import { cn } from "@/lib/utils";
import { ScoreBadge } from "@/components/cv";

export interface JobItem {
  id: string; title: string; updatedAt: number; criteriaCount: number; candidateCount: number; source: string; company: string; location: string; url: string; fromFeed: boolean;
  appliedAt?: number | null; archivedAt?: number | null; outcome?: string;
  best: { assessmentId: string; cvId: string; cvLabel: string; score: number; confidence: number; summary: string; met: number; partly: number; weak: number; none: number; total: number } | null;
}

/** Lists of jobs change from several screens; they fire this event and the sidebar reloads. */
export const jobsChanged = () => window.dispatchEvent(new Event("jobs-changed"));

export function JobsSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { view, id, go, nonce } = useNav();
  const [jobs, setJobs] = useState<JobItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [changed, setChanged] = useState(0);
  useEffect(() => { const on = () => setChanged((n) => n + 1); window.addEventListener("jobs-changed", on); return () => window.removeEventListener("jobs-changed", on); }, []);
  const [cvs, setCvs] = useState(0);
  useEffect(() => {
    api<{ jobs: JobItem[]; total: number }>("GET", "/api/jobs?limit=100&offset=0").then((r) => { setJobs(r.jobs); setTotal(r.total); }).catch(() => setJobs([]));
    api<{ cvs: unknown[] }>("GET", "/api/candidates").then((r) => setCvs(r.cvs.length)).catch(() => setCvs(0));
  }, [nonce, changed]);
  if (!jobs) return null;
  const open = (path: string) => () => { go(path); onNavigate?.(); };
  return <div className="jobs-sidebar flex flex-col gap-4">
    <div className="px-1">
      <button onClick={open("cvs")} className="text-left"><div className="text-sm text-muted-foreground">Your CVs</div>
      <div className="text-2xl font-medium tabular-nums">{cvs}</div></button>
    </div>
    <button onClick={open("jobs")} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-muted-foreground hover:bg-secondary/60 hover:text-foreground"><Plus className="size-4" />Add a job</button>
    <div className="flex flex-col">
      <div className="flex items-center gap-1.5 px-2 py-1.5 text-sm font-medium text-muted-foreground">Selected jobs<span className="ml-auto tabular-nums">{total}</span></div>
      <div className="mt-1 flex flex-col">
        {jobs.map((j) => <button key={j.id} onClick={open(`job/${j.id}`)} aria-current={view === "job" && id === j.id ? "page" : undefined}
          className={cn("flex items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-secondary/60", view === "job" && id === j.id && "bg-secondary/60")}>
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_oklab,#1570ef_12%,transparent)] text-[#1570ef]"><BriefcaseBusiness className="size-4" /></span>
          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{j.title}</span>
            <span className="block truncate text-xs text-muted-foreground">{j.fromFeed ? "From the job feed" : "Added by you"}</span></span>
          {j.best ? <ScoreBadge score={j.best.score} className="shrink-0" /> : <span className="shrink-0 text-xs text-muted-foreground" title="No CV checked against this job yet">–</span>}
        </button>)}
        {!jobs.length && <p className="px-2 text-sm text-muted-foreground">None yet. Add a job from the job feed, or one you found yourself.</p>}
      </div>
    </div>
  </div>;
}
