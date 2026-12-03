/** Archive: jobs you closed, with how they ended (Got the job, Not successful…), last archived first. Open one to bring it back. */
import { Archive as ArchiveIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { EmptyState, ErrorText, Loading, PageHeader, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { type JobItem } from "@/components/jobs-sidebar";
import { api, errorText } from "@/lib/api";
import { t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { CARD_GRID, JobCard } from "./Jobs";

const PAGE = 48;

export default function Archive() {
  const { go } = useNav();
  const [jobs, setJobs] = useState<JobItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState("");
  useEffect(() => { api<{ jobs: JobItem[]; total: number }>("GET", `/api/jobs?archived=1&limit=${PAGE}&offset=${offset}`).then((r) => { setJobs(r.jobs); setTotal(r.total); }, (e) => setError(errorText(e))); }, [offset]);
  return <>
    <PageHeader title="Archive" description="Jobs you archived, with how they ended. Open one and press Bring back to put it on Home again." />
    <ErrorText msg={error} />
    <Section title={total === 1 ? t("1 archived job") : total ? t("{n} archived jobs", { n: total }) : "Archived jobs"}>
      {jobs === null ? <Loading />
        : !jobs.length ? <EmptyState icon={ArchiveIcon} title="Nothing archived yet" action={<Button variant="outline" onClick={() => go("cvs")}>Go to Home</Button>}>Open a selected job and use Archive in its Application box when it's done: got the job, not successful, didn't apply…</EmptyState>
        : <div className={CARD_GRID}>{jobs.map((j) => <JobCard key={j.id} j={j} archived />)}</div>}
      {total > PAGE && <div className="mt-4 flex items-center justify-end gap-2 text-sm">
        <Button variant="outline" size="sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Previous</Button>
        <span className="text-muted-foreground">{offset + 1}–{Math.min(offset + PAGE, total)} of {total}</span>
        <Button variant="outline" size="sm" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>Next</Button>
      </div>}
    </Section>
  </>;
}
