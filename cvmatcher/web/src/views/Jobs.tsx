/** Other opportunities: jobs you found yourself, a form to add one, and a reminder when the AI isn't set up yet. */
import { BriefcaseBusiness, ChevronRight, KeyRound, Plus } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { EmptyState, ErrorText, Loading, Notice, PageHeader, Section, Stat, tableBox, tableHead } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { jobsChanged, type JobItem } from "@/components/jobs-sidebar";
import { api, errorText } from "@/lib/api";
import { dayLabel } from "@/lib/format";
import { useNav } from "@/lib/router";

const PAGE = 50;

export default function Jobs() {
  const { go } = useNav();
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
  const cvs = jobs?.reduce((a, j) => a + j.candidateCount, 0) ?? 0;

  return <>
    <PageHeader title="Other opportunities" description="Jobs you found yourself, not through the job feed. Paste the posting or upload its requirements; every CV in Your CVs is checked against it, with quotes from the CV." />
    <div className="flex flex-col gap-4">
      {!aiReady && <Notice tone="warn" title="AI isn't set up yet" action={<Button size="sm" variant="outline" onClick={() => go("settings")}><KeyRound />Set up AI</Button>}>
        Choose an AI provider in Settings to run assessments: an Anthropic API key, or a local model with Ollama. You can add opportunities and CVs already.</Notice>}
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Jobs" value={total} hint="each with its own requirements" />
        <Stat label="CV checks" value={cvs} hint="CVs checked across all opportunities" />
        <Stat label="Criteria" value={jobs?.reduce((a, j) => a + j.criteriaCount, 0) ?? 0} hint="that CVs are checked against" />
      </div>
      <Section title="New opportunity" description="Start with the title; paste the posting and set the criteria on the next screen.">
        <form className="flex flex-col gap-2 sm:flex-row" onSubmit={create}>
          <Input placeholder="e.g. Senior Backend Developer" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} aria-label="Job title" />
          <Button type="submit" className="shrink-0"><Plus />Add opportunity</Button>
        </form>
        <ErrorText msg={error} />
      </Section>
      <Section title="All opportunities" description={total ? `${total} opportunit${total === 1 ? "y" : "ies"}, most recently changed first.` : undefined}>
        {jobs === null ? <Loading />
          : !jobs.length ? <EmptyState icon={BriefcaseBusiness} title="No opportunities yet">Add one above, paste the job posting and set the criteria your CVs are checked against.</EmptyState>
          : <div className={tableBox}><Table>
            <TableHeader className={tableHead}><TableRow><TableHead>Job</TableHead><TableHead className="text-right">Criteria</TableHead><TableHead className="text-right">CVs checked</TableHead><TableHead>Updated</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>{jobs.map((j) => <TableRow key={j.id} className="cursor-pointer" onClick={() => go(`job/${j.id}`)}>
              <TableCell className="font-medium"><a href={`#job/${j.id}`} onClick={(e) => { e.preventDefault(); go(`job/${j.id}`); }}>{j.title}</a></TableCell>
              <TableCell className="text-right tabular-nums">{j.criteriaCount}</TableCell>
              <TableCell className="text-right tabular-nums">{j.candidateCount}</TableCell>
              <TableCell className="text-muted-foreground">{dayLabel(j.updatedAt)}</TableCell>
              <TableCell className="w-8 text-right"><ChevronRight className="inline size-4 text-muted-foreground" /></TableCell>
            </TableRow>)}</TableBody>
          </Table></div>}
        {total > PAGE && <div className="mt-4 flex items-center justify-end gap-2 text-sm">
          <Button variant="outline" size="sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Previous</Button>
          <span className="text-muted-foreground">{offset + 1}–{Math.min(offset + PAGE, total)} of {total}</span>
          <Button variant="outline" size="sm" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>Next</Button>
        </div>}
      </Section>
    </div>
  </>;
}
