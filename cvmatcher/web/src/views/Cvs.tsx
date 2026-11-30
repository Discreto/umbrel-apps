/** Your CVs: an overview (every CV with its best match, and the 10 best matches) and the list to
 *  upload, rename and delete CVs. Every opportunity, and the job feed, checks all of them. */
import { Check, Download, ExternalLink, Eye, FileText, Loader2, Pencil, Trophy, Upload, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ConfirmButton, EmptyState, ErrorText, Loading, PageHeader, Section, tableBox, tableHead } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ScoreBadge } from "@/components/cv";
import { CvDialog, MiniStat, RequirementBar, ScoreRing } from "@/components/cv-view";
import { SOURCE_NAMES } from "./Feed";
import { cn } from "@/lib/utils";
import { jobsChanged } from "@/components/jobs-sidebar";
import { api, errorText, uploadCv } from "@/lib/api";
import { dayLabel } from "@/lib/format";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";

interface Match {
  kind: "job" | "feed"; id: string; jobId: string; title: string; company: string; location: string; url: string; source: string;
  cvId: string; cvLabel: string; score: number; confidence: number; summary: string; met: number; partly: number; weak: number; none: number; total: number;
}
interface OverviewCv { id: string; label: string; fileName: string; fileType: string; createdAt: number; language: string; words: number; jobsChecked: number; feedMatches: number; best: Match | null }
interface Overview { cvs: OverviewCv[]; top: Match[]; minScore: number; minConfidence: number }
const safeUrl = (u: string) => { try { return new URL(u).protocol === "https:" ? u : undefined; } catch { return undefined; } };
const edge = (score: number | null) => (score === null ? "border-t-border" : score >= 70 ? "border-t-positive" : score >= 45 ? "border-t-amber-400" : "border-t-negative");
const cardCls = (score: number | null) => cn("flex flex-col overflow-hidden rounded-xl border border-t-4 bg-card", edge(score));

function CvCard({ cv, onView }: { cv: OverviewCv; onView: () => void }) {
  const { go } = useNav();
  const b = cv.best;
  return <div className={cardCls(b?.score ?? null)}>
    <div className="flex flex-col items-center gap-2 px-4 pt-5 pb-4 text-center">
      <ScoreRing score={b?.score ?? null} label="best match" />
      <div className="text-lg font-semibold">{cv.label}</div>
      <div className="text-xs text-muted-foreground">{[cv.language && `${cv.language} CV`, cv.fileName].filter(Boolean).join(" · ")}</div>
    </div>
    <div className="flex flex-1 flex-col gap-3 border-t px-4 py-4 text-sm">
      {b ? <>
        <p><span className="text-muted-foreground">Best match: </span><span className="font-medium">{b.title}</span>{b.company && <span className="text-muted-foreground"> · {b.company}</span>}
          <span className="text-muted-foreground"> ({b.met} of {b.total} requirements met)</span></p>
        <RequirementBar {...b} />
      </> : <p className="text-muted-foreground">Not matched yet. Check it against an opportunity, or let the job feed look for jobs.</p>}
      <div className="mt-auto flex gap-2 pt-1">
        <Button size="sm" variant="outline" className="flex-1" onClick={onView}><Eye />View CV</Button>
        {b && <Button size="sm" variant="outline" className="flex-1" onClick={() => go(b.kind === "job" ? `assessment/${b.id}` : "feed")}>Best match</Button>}
      </div>
    </div>
    <div className="flex divide-x border-t py-3">
      <MiniStat value={cv.jobsChecked} label="opportunities checked" />
      <MiniStat value={cv.feedMatches} label="job feed matches" />
      <MiniStat value={cv.words} label="words" />
    </div>
  </div>;
}

function MatchCard({ m, rank, onView }: { m: Match; rank: number; onView: () => void }) {
  const { go } = useNav();
  const url = m.kind === "feed" ? safeUrl(m.url) : undefined;
  return <div className={cardCls(m.score)}>
    <div className="relative flex flex-col items-center gap-2 px-4 pt-5 pb-4 text-center">
      <span className="absolute top-3 left-3 rounded-full bg-muted px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">#{rank}</span>
      <ScoreRing score={m.score} label="match score" />
      <div className="line-clamp-2 text-lg font-semibold">{m.title}</div>
      <div className="text-xs text-muted-foreground">{m.met} of {m.total} requirements met</div>
    </div>
    <div className="flex flex-1 flex-col gap-3 border-t px-4 py-4 text-sm">
      <div className="text-xs text-muted-foreground">{[m.company, m.location].filter(Boolean).join(" · ") || "Your opportunity"} · CV: {m.cvLabel}</div>
      {m.summary && <p className="line-clamp-5 leading-relaxed">{m.summary}</p>}
      <RequirementBar {...m} />
      <div className="mt-auto flex gap-2 pt-1">
        <Button size="sm" variant="outline" className="flex-1" onClick={onView}><Eye />View CV</Button>
        {url ? <Button size="sm" variant="outline" className="flex-1" asChild><a href={url} target="_blank" rel="noopener noreferrer">Posting<ExternalLink /></a></Button>
          : m.kind === "job" && <Button size="sm" variant="outline" className="flex-1" onClick={() => go(`improve/${m.jobId}/${m.cvId}`)}>Improve</Button>}
      </div>
    </div>
    <div className="flex divide-x border-t py-3">
      <MiniStat value={`${m.confidence}%`} label="AI confidence" />
      <MiniStat value={`${m.met} of ${m.total}`} label="requirements met" />
      <MiniStat value={m.kind === "feed" ? SOURCE_NAMES[m.source] ?? m.source : "Yours"} label={m.kind === "feed" ? "job feed" : "opportunity"} />
    </div>
    <div className="px-4 pb-4"><Button className="w-full" variant="secondary" onClick={() => go(m.kind === "job" ? `assessment/${m.id}` : "feed")}>View details</Button></div>
  </div>;
}

function OverviewTab({ onView, onManage }: { onView: (id: string) => void; onManage: () => void }) {
  const [d, setD] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api<Overview>("GET", "/api/overview").then(setD, (e) => setError(errorText(e))); }, []);
  if (error) return <ErrorText msg={error} />;
  if (!d) return <Loading />;
  if (!d.cvs.length) return <Section title="No CVs yet"><EmptyState icon={FileText} title="Start with your CV" action={<Button onClick={onManage}><Upload />Upload a CV</Button>}>Upload your CV once. Then the job feed looks for jobs and you can check it against other opportunities.</EmptyState></Section>;
  return <div className="flex flex-col gap-4">
    <Section title="Your CVs" description="Each CV with its best match so far.">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{d.cvs.map((c) => <CvCard key={c.id} cv={c} onView={() => onView(c.id)} />)}</div>
    </Section>
    <Section title="Top 10 matches" description={`The best matches over your other opportunities and the job feed (job feed matches from ${d.minScore} with ${d.minConfidence}%+ confidence).`}>
      {d.top.length ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">{d.top.map((m, i) => <MatchCard key={`${m.kind}-${m.id}-${m.cvId}`} m={m} rank={i + 1} onView={() => onView(m.cvId)} />)}</div>
        : <EmptyState icon={Trophy} title="No matches yet">Look for jobs in the job feed, or check your CVs against an opportunity.</EmptyState>}
    </Section>
  </div>;
}

interface Cv { id: string; label: string; fileName: string; fileType: string; truncated: boolean; createdAt: number; jobsAssessed: number; best: { score: number; jobId: string; jobTitle: string } | null }

function Name({ cv, onSaved }: { cv: Cv; onSaved: () => Promise<void> }) {
  const [edit, setEdit] = useState(false);
  const [value, setValue] = useState(cv.label);
  const save = async () => {
    try { await api("PATCH", `/api/candidates/${cv.id}`, { label: value.trim() }); setEdit(false); await onSaved(); } catch (e) { notify(errorText(e), true); }
  };
  if (!edit) return <div className="flex items-center gap-1"><span className="font-medium">{cv.label}</span>
    <Button size="icon" variant="ghost" className="size-7 text-muted-foreground" aria-label="Rename" onClick={() => setEdit(true)}><Pencil /></Button></div>;
  return <div className="flex items-center gap-1">
    <Input className="h-8" value={value} onChange={(e) => setValue(e.target.value)} maxLength={120} aria-label="CV name" autoFocus
      onKeyDown={(e) => { if (e.key === "Enter") void save(); if (e.key === "Escape") setEdit(false); }} />
    <Button size="icon" variant="ghost" className="size-7" aria-label="Save name" disabled={!value.trim()} onClick={() => void save()}><Check /></Button>
    <Button size="icon" variant="ghost" className="size-7" aria-label="Cancel" onClick={() => { setValue(cv.label); setEdit(false); }}><X /></Button>
  </div>;
}

export default function Cvs() {
  const { go } = useNav();
  const [tab, setTab] = useState<"overview" | "manage">("overview");
  const [viewing, setViewing] = useState("");
  const [list, setList] = useState<Cv[] | null>(null);
  const [label, setLabel] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const load = () => api<{ cvs: Cv[] }>("GET", "/api/candidates").then((r) => setList(r.cvs), (e) => setError(errorText(e)));
  useEffect(() => { void load(); }, []);

  const upload = async (e: FormEvent) => {
    e.preventDefault(); if (!file) return;
    setBusy(true); setError("");
    try {
      const r = await uploadCv(file, label.trim() || file.name.replace(/\.[^.]+$/, ""));
      setLabel(""); setFile(null); if (input.current) input.current.value = "";
      await load(); jobsChanged();
      notify(r.truncated ? "CV added. It's very long: only the first part is used." : "CV added. The job feed uses it from its next search.");
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };

  return <>
    <PageHeader title="Your CVs" description="Upload each CV once. The job feed and every other opportunity you add check all your CVs." />
    {viewing && <CvDialog cvId={viewing} onClose={() => setViewing("")} />}
    <div className="segmented mb-4" role="tablist">
      <button type="button" aria-pressed={tab === "overview"} onClick={() => setTab("overview")}>Overview</button>
      <button type="button" aria-pressed={tab === "manage"} onClick={() => setTab("manage")}>Manage CVs{list ? ` (${list.length})` : ""}</button>
    </div>
    {tab === "overview" ? <OverviewTab key={list?.length ?? 0} onView={setViewing} onManage={() => setTab("manage")} /> : <div className="flex flex-col gap-4">
      <Section title="Add a CV" description="PDF (with selectable text), Word .docx or .txt, up to 16 MB. Scanned images can't be read. The CV stays on your Umbrel.">
        <form className="flex flex-col gap-2 lg:flex-row" onSubmit={upload}>
          <Input ref={input} type="file" className="lg:w-80" accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="CV file" />
          <Input placeholder="Name for this CV, e.g. My CV 2026 (defaults to the file name)" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120} aria-label="Name for the new CV" />
          <Button type="submit" className="shrink-0" disabled={!file || busy}>{busy ? <Loader2 className="animate-spin" /> : <Upload />}{busy ? "Reading CV…" : "Upload CV"}</Button>
        </form>
        <ErrorText msg={error} />
      </Section>

      <Section title="CVs" description="Rename a CV with the pencil. Deleting a CV also deletes its assessments and tips for every job.">
        {list === null ? <Loading />
          : !list.length ? <EmptyState icon={FileText} title="No CVs yet">Upload your CV above. Then let the job feed find jobs, or add other opportunities.</EmptyState>
          : <div className={tableBox}><Table>
            <TableHeader className={tableHead}><TableRow><TableHead>CV</TableHead><TableHead>Best match</TableHead><TableHead>Uploaded</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>{list.map((c) => <TableRow key={c.id}>
              <TableCell><Name cv={c} onSaved={load} /><div className="text-xs text-muted-foreground">{c.fileName}{c.truncated ? " · long: only the first part is used" : ""}</div></TableCell>
              <TableCell>{c.best
                ? <a href={`#job/${c.best.jobId}`} onClick={(e) => { e.preventDefault(); go(`job/${c.best!.jobId}`); }} className="flex items-center gap-2 hover:underline">
                  <ScoreBadge score={c.best.score} /><span className="text-xs text-muted-foreground">{c.best.jobTitle}{c.jobsAssessed > 1 ? ` · ${c.jobsAssessed} jobs checked` : ""}</span></a>
                : <span className="text-muted-foreground">Not checked against an opportunity yet</span>}</TableCell>
              <TableCell className="text-muted-foreground">{dayLabel(c.createdAt)}</TableCell>
              <TableCell><div className="flex items-center justify-end gap-1">
                <Button size="sm" variant="outline" onClick={() => setViewing(c.id)}><Eye />View</Button>
                <Button size="sm" variant="ghost" asChild><a href={`/api/candidates/${c.id}/file`}><Download />File</a></Button>
                <ConfirmButton confirmText="Delete CV and its results?" onConfirm={async () => {
                  try { await api("DELETE", `/api/candidates/${c.id}`); await load(); jobsChanged(); notify("CV deleted"); } catch (err) { notify(errorText(err), true); }
                }}>Delete</ConfirmButton>
              </div></TableCell>
            </TableRow>)}</TableBody>
          </Table></div>}
      </Section>
    </div>}
  </>;
}
