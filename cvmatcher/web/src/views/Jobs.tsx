/** Selected jobs: jobs you moved here from the job feed or added yourself, as cards with the best CV for
 *  each (like the overview), a form to add one, and a reminder when the AI isn't set up yet. */
import { BriefcaseBusiness, ExternalLink, KeyRound, Plus } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { EmptyState, ErrorText, Loading, Notice, PageHeader, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MiniStat, RequirementBar, ScoreRing, scoreCard } from "@/components/cv-view";
import { jobsChanged, type JobItem } from "@/components/jobs-sidebar";
import { api, errorText } from "@/lib/api";
import { dayLabel } from "@/lib/format";
import { useNav } from "@/lib/router";
import { useAuth } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { outcomeLabel } from "@/lib/outcomes";
import { cn } from "@/lib/utils";
import { SOURCE_NAMES } from "./Feed";

const PAGE = 48;
/** Columns only: the rows come from the cards (subgrid); mb-4 on each card makes the space between rows. */
export const CARD_GRID = "grid gap-x-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4";
const safeUrl = (u: string) => { try { return new URL(u).protocol === "https:" ? u : undefined; } catch { return undefined; } };

/**
 * One card. The cards share their grid's rows (CSS subgrid), so the score, title, the "met" line, where it's
 * from, the summary, the bar, the posting button and the figures line up across a row whatever the text length.
 */
export const CARD_ROWS = "row-span-9 grid grid-rows-subgrid gap-0 mb-4";
export function JobCard({ j, archived = false }: { j: JobItem; archived?: boolean }) {
  const { go } = useNav();
  const b = j.best, url = safeUrl(j.url);
  return <div className={cn(scoreCard(b?.score ?? null), CARD_ROWS)}>
    <div className="flex justify-center px-4 pt-5"><ScoreRing score={b?.score ?? null} label={b ? "match" : "not checked"} /></div>
    <button type="button" className="line-clamp-2 self-center px-4 pt-2 text-center text-lg leading-snug font-semibold hover:underline" onClick={() => go(`job/${j.id}`)}>{j.title}</button>
    <div className="px-4 pt-1 pb-4 text-center text-xs text-muted-foreground">{b ? `${b.met} of ${b.total} requirements met · ${b.cvLabel}` : j.criteriaCount ? `${j.criteriaCount} criteria, no CV checked yet` : "No criteria yet"}</div>
    <div className="border-t px-4 pt-4 text-xs text-muted-foreground">{archived
      ? <>{t(outcomeLabel(j.outcome ?? ""))}{j.appliedAt ? ` · ${t("applied {x}", { x: dayLabel(j.appliedAt) })}` : ""}</>
      : <>{[j.company, j.location].filter(Boolean).join(" · ") || "Added by you"}{j.appliedAt ? <span className="ml-1.5 rounded-full bg-positive/10 px-2 py-0.5 text-positive">{t("Applied")}</span> : null}</>}</div>
    <div className="px-4 pt-3 text-sm">{b?.summary ? <p className="line-clamp-5 leading-relaxed">{b.summary}</p>
      : <p className="text-muted-foreground">{j.criteriaCount ? "Open it and press Assess all CVs to see how your CVs meet it." : "Open it to add the criteria your CVs are checked against."}</p>}</div>
    <div className="px-4 pt-3">{b && <RequirementBar {...b} />}</div>
    <div className="px-4 pt-3 pb-4">{url
      ? <Button size="sm" variant="outline" className="w-full" asChild><a href={url} target="_blank" rel="noopener noreferrer">Open posting<ExternalLink /></a></Button>
      : <div className="flex h-8 items-center justify-center text-xs text-muted-foreground">{t("No link to the posting")}</div>}</div>
    <div className="flex divide-x border-t py-3">
      <MiniStat value={b ? `${b.confidence}%` : "–"} label="AI confidence" />
      <MiniStat value={j.candidateCount} label="CVs checked" />
      <MiniStat value={j.fromFeed ? SOURCE_NAMES[j.source] ?? (j.source || "Job feed") : "You"} label={j.fromFeed ? "from the job feed" : `added ${dayLabel(j.updatedAt)}`} />
    </div>
    <div className="px-4 pb-4"><Button className="w-full" variant="secondary" onClick={() => go(b ? `assessment/${b.assessmentId}` : `job/${j.id}`)}>{b ? "View details" : "Open"}</Button></div>
  </div>;
}

export default function Jobs() {
  const { go } = useNav();
  return <>
    <PageHeader title="Selected jobs" description="Jobs you moved here from the job feed, or found yourself. Every CV in Your CVs is checked against each, with quotes from the CV."
      action={<Button variant="outline" onClick={() => go("feed")}>Go to the job feed</Button>} />
    <SelectedJobs />
  </>;
}

/** The selected jobs as cards (best CV for each), with a form to add one: on Home. */
export function SelectedJobs() {
  const { go } = useNav();
  const { isAdmin } = useAuth();
  const [jobs, setJobs] = useState<JobItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const [aiReady, setAiReady] = useState(true);
  useEffect(() => { api<{ jobs: JobItem[]; total: number }>("GET", `/api/jobs?limit=${PAGE}&offset=${offset}`).then((r) => { setJobs(r.jobs); setTotal(r.total); }, (e) => setError(errorText(e))); }, [offset]);
  useEffect(() => { api<{ aiKeySet: boolean; provider: string; ollamaModel: string | null }>("GET", "/api/settings").then((s) => setAiReady(s.provider === "ollama" ? !!s.ollamaModel : s.aiKeySet), () => {}); }, []);

  const create = async (e: FormEvent) => {
    e.preventDefault(); setError("");
    try { const r = await api<{ id: string }>("POST", "/api/jobs", { title }); jobsChanged(); go(`job/${r.id}`); }
    catch (err) { setError(errorText(err)); }
  };

  return <>
    <div className="flex flex-col gap-4">
      {!aiReady && <Notice tone="warn" title="AI isn't set up yet" action={isAdmin ? <Button size="sm" variant="outline" onClick={() => go("settings")}><KeyRound />Set up AI</Button> : undefined}>
        {isAdmin ? "Choose an AI provider in Settings to run assessments: an Anthropic API key, or a local model with Ollama. You can add jobs and CVs already."
          : "Ask an admin to choose an AI provider in Settings to run assessments. You can add jobs and CVs already."}</Notice>}
      <Section title={total ? `${total} selected job${total === 1 ? "" : "s"}` : "Selected jobs"} description="Best match first. Each card shows your best CV for that job; archived jobs are in the Archive tab.">
        {jobs === null ? <Loading />
          : !jobs.length ? <EmptyState icon={BriefcaseBusiness} title="No selected jobs yet" action={<Button onClick={() => go("feed")}>Go to the job feed</Button>}>Press "Add to selected jobs" on a posting in the job feed, or add a job you found yourself below.</EmptyState>
          : <div className={CARD_GRID}>{jobs.map((j) => <JobCard key={j.id} j={j} />)}</div>}
        {total > PAGE && <div className="mt-4 flex items-center justify-end gap-2 text-sm">
          <Button variant="outline" size="sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Previous</Button>
          <span className="text-muted-foreground">{offset + 1}–{Math.min(offset + PAGE, total)} of {total}</span>
          <Button variant="outline" size="sm" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>Next</Button>
        </div>}
      </Section>
      <Section title="Add a job you found yourself" description="Start with the title; paste the posting and set the criteria on the next screen.">
        <form className="flex flex-col gap-2 sm:flex-row" onSubmit={create}>
          <Input placeholder="e.g. Senior Backend Developer" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} aria-label="Job title" />
          <Button type="submit" className="shrink-0"><Plus />Add job</Button>
        </form>
        <ErrorText msg={error} />
      </Section>
    </div>
  </>;
}
