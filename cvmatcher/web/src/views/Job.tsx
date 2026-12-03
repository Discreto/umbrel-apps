/** One job: title, posting and weighted criteria (with AI suggestions), then its CVs and their drafts. */
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, ExternalLink, Send, Eye, FileText, Lightbulb, Loader2, Plus, Save, Sparkles, Square, Trash2, Upload, X } from "lucide-react";
import { AiCountdown } from "@/components/kit/ai-countdown";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { CheckRow, ConfirmButton, EmptyState, ErrorText, Field, Loading, Notice, PageHeader, Section, tableBox, tableHead } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { ScoreBadge } from "@/components/cv";
import { CvDialog } from "@/components/cv-view";
import { SearchSelect } from "@/components/kit/multi-select";
import { jobsChanged } from "@/components/jobs-sidebar";
import { ApiError, api, errorText, uploadCv, uploadRequirements } from "@/lib/api";
import { useCrumbs } from "@/lib/crumbs";
import { dayLabel } from "@/lib/format";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";
import { t } from "@/lib/i18n";
import { OUTCOMES, outcomeLabel, type Outcome } from "@/lib/outcomes";

interface Criterion { id?: string; text: string; weight: number; mustHave: boolean }
interface JobData { id: string; title: string; postingText: string; criteria: Criterion[]; source?: string; company?: string; location?: string; url?: string; fromFeed?: boolean;
  appliedAt?: number | null; archivedAt?: number | null; outcome?: string }
interface Latest { id: string; createdAt: number; aiScore: number; aiConfidence: number; confidenceLabel: string; flagCount: number }
interface Candidate { id: string; label: string; fileName: string; createdAt: number; latest: Latest | null }

/** Did you apply, and archiving the job with how it ended (it then leaves Home for the Archive tab). */
function Application({ job, onChange }: { job: JobData; onChange: (p: Partial<JobData>) => void }) {
  const [outcome, setOutcome] = useState<Outcome>(job.appliedAt ? "rejected" : "not_applied");
  const set = async (body: { applied?: boolean; outcome?: Outcome | null }, done: string) => {
    try { const r = await api<{ appliedAt: number | null; archivedAt: number | null; outcome: string }>("PATCH", `/api/jobs/${job.id}/status`, body); onChange(r); notify(done); }
    catch (e) { notify(errorText(e), true); }
  };
  if (job.archivedAt) return <Notice title={t("Archived: {x}", { x: t(outcomeLabel(job.outcome ?? "")) })}
    action={<Button size="sm" variant="outline" onClick={() => void set({ outcome: null }, "Back on Home")}><ArchiveRestore />Bring back</Button>}>
    {job.appliedAt ? t("You applied on {x}.", { x: dayLabel(job.appliedAt) }) : t("You didn't mark it as applied.")} {t("Archived on {x}.", { x: dayLabel(job.archivedAt) })}</Notice>;
  return <Section title={<><Send className="size-4" />Application</>} contentClassName="flex flex-wrap items-center gap-x-6 gap-y-3">
    <label className="flex items-center gap-2 text-sm whitespace-nowrap"><Checkbox checked={!!job.appliedAt} onCheckedChange={(v) => void set({ applied: v === true }, v === true ? "Marked as applied" : "No longer marked as applied")} />
      {job.appliedAt ? t("I applied · {x}", { x: dayLabel(job.appliedAt) }) : t("I applied")}</label>
    <div className="ml-auto flex items-center gap-2">
      <NativeSelect value={outcome} onChange={(e) => setOutcome(e.target.value as Outcome)} aria-label={t("How it ended")}>
        {OUTCOMES.map((o) => <NativeSelectOption key={o.key} value={o.key}>{t(o.label)}</NativeSelectOption>)}</NativeSelect>
      <Button variant="outline" onClick={() => void set({ outcome }, "Archived")}><Archive />Archive</Button>
    </div>
  </Section>;
}

export default function Job({ id }: { id: string }) {
  const { go } = useNav();
  const [job, setJob] = useState<JobData | null>(null);
  const [savedTitle, setSavedTitle] = useState("");
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [suggestions, setSuggestions] = useState<Criterion[] | null>(null);
  const [suggestedBy, setSuggestedBy] = useState<"ai" | "file">("ai");
  const reqFile = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState("");
  useEffect(() => { api<JobData>("GET", `/api/jobs/${id}`).then((j) => { setJob(j); setSavedTitle(j.title); }, (e) => setError(errorText(e))); }, [id]);
  useCrumbs([{ label: "Selected jobs", onClick: () => go("cvs") }, { label: savedTitle || "Selected job" }], [savedTitle]);

  if (error && !job) return <Notice tone="error">{error}</Notice>;
  if (!job) return <Loading />;

  const update = (patch: Partial<JobData>) => { setJob({ ...job, ...patch }); setDirty(true); };
  const setCriterion = (i: number, patch: Partial<Criterion>) => update({ criteria: job.criteria.map((c, k) => (k === i ? { ...c, ...patch } : c)) });
  const move = (i: number, d: number) => { const list = [...job.criteria]; const [c] = list.splice(i, 1); list.splice(i + d, 0, c!); update({ criteria: list }); };
  const short = job.postingText.trim().length < 50;

  /** Saves the job; returns how many criteria it has afterwards, or null when saving failed. */
  const save = async (e?: FormEvent): Promise<number | null> => {
    e?.preventDefault(); setBusy("save"); setError("");
    try {
      const r = await api<{ criteria: Criterion[] }>("PUT", `/api/jobs/${job.id}`, {
        title: job.title, postingText: job.postingText, url: (job.url ?? "").trim(),
        criteria: job.criteria.filter((c) => c.text.trim()).map(({ text, weight, mustHave }) => ({ text, weight, mustHave })),
      });
      setJob({ ...job, criteria: r.criteria }); setSavedTitle(job.title); setDirty(false); jobsChanged();
      notify("Job saved. New assessments use these criteria; earlier ones keep theirs.");
      return r.criteria.length;
    } catch (err) { setError(errorText(err)); return null; } finally { setBusy(""); }
  };
  /** Before an assessment: save unsaved changes, and point to the criteria when there are none. */
  const readyToAssess = async (): Promise<boolean> => {
    const count = dirty ? await save() : job.criteria.filter((c) => c.id).length;
    if (count === null) { document.getElementById("criteria")?.scrollIntoView({ behavior: "smooth" }); return false; }
    if (count === 0) {
      notify("Add at least one criterion and save the job first: the CV is checked against them.", true);
      document.getElementById("criteria")?.scrollIntoView({ behavior: "smooth" });
      return false;
    }
    return true;
  };
  const suggest = async () => {
    setBusy("suggest"); setError("");
    try { const r = await api<{ suggestions: Criterion[] }>("POST", `/api/jobs/${job.id}/suggest-criteria`, { postingText: job.postingText }); setSuggestions(r.suggestions); setSuggestedBy("ai"); }
    catch (err) { setError(errorText(err)); } finally { setBusy(""); }
  };
  const fromFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy("requirements"); setError("");
    try {
      const r = await uploadRequirements(job.id, file);
      update({ postingText: r.text });
      setSuggestions(r.suggestions.length ? r.suggestions : null); setSuggestedBy("file");
      notify(r.suggestions.length ? `Read ${file.name}: ${r.suggestions.length} requirement${r.suggestions.length === 1 ? "" : "s"} found. Check them below.`
        : `Read ${file.name} into the posting. No bullet points found: use Suggest criteria, or add them yourself.`);
    } catch (err) { setError(errorText(err)); } finally { setBusy(""); if (reqFile.current) reqFile.current.value = ""; }
  };

  return <>
    <PageHeader title={savedTitle} description={<>{[job.company, job.location].filter(Boolean).join(" · ") || "A job you added yourself"}{job.fromFeed ? " · from the job feed" : ""}. Its criteria, and how each of your CVs meets them.
        {job.url && job.url.startsWith("https://") && <> <a href={job.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline">Open posting<ExternalLink className="size-3.5" /></a></>}</>}
      action={<>
        <ConfirmButton size="default" confirmText="Remove this job and its results?" onConfirm={async () => {
          try { await api("DELETE", `/api/jobs/${job.id}`); jobsChanged(); notify("Job removed. Your CVs are kept."); go("cvs"); } catch (err) { notify(errorText(err), true); }
        }}><Trash2 />Remove</ConfirmButton>
      </>} />
    <div className="flex flex-col gap-4">
      <Application job={job} onChange={(p) => { setJob({ ...job, ...p }); jobsChanged(); }} />
      <form onSubmit={save} className="flex flex-col gap-4">
        <Section title="Job" description="Paste the posting or upload it (PDF, Word or .txt). Its bullet points can become criteria, or the AI can suggest them.">
          <div className="flex flex-col gap-4">
            <Field label="Job title"><Input value={job.title} onChange={(e) => update({ title: e.target.value })} required maxLength={200} /></Field>
            {!job.fromFeed && <Field label="Link to the posting" hint="Optional. Where you found it, so you can open it from the card."><Input type="url" inputMode="url" value={job.url ?? ""} onChange={(e) => update({ url: e.target.value })} maxLength={1000} placeholder="https://…" /></Field>}
            <Field label="Job posting" hint={short ? "Paste at least a few sentences of the posting to get suggestions." : undefined}>
              <Textarea rows={7} value={job.postingText} onChange={(e) => update({ postingText: e.target.value })} maxLength={30000} className="max-h-96" /></Field>
            <div className="flex flex-wrap gap-2">
              <input ref={reqFile} type="file" className="hidden" accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
                onChange={(e) => void fromFile(e.target.files?.[0])} aria-label="Requirements file" />
              <Button type="button" variant="outline" onClick={() => reqFile.current?.click()} disabled={busy !== ""}>
                {busy === "requirements" ? <Loader2 className="animate-spin" /> : <Upload />}{busy === "requirements" ? "Reading…" : "Upload requirements"}</Button>
              <Button type="button" variant="secondary" onClick={() => void suggest()} disabled={busy !== "" || short}>
              {busy === "suggest" ? <Loader2 className="animate-spin" /> : <Sparkles />}{busy === "suggest" ? "Asking the AI…" : "Suggest criteria from posting"}</Button></div>
            {suggestions && <div className="rounded-xl border border-primary/30 bg-primary/[0.04] p-4">
              <div className="mb-3 flex items-center gap-2 text-sm font-medium">{suggestedBy === "ai" ? <><Sparkles className="size-4" />AI suggestions. Check them before you use them.</>
                : <><FileText className="size-4" />Requirements found in your file. Check the wording, weight and must-haves before you use them.</>}</div>
              <ul className="flex flex-col divide-y rounded-lg border bg-card">{suggestions.map((s, i) => <li key={i} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1">{s.text} <span className="text-muted-foreground">· weight {s.weight}{s.mustHave ? " · must-have" : ""}</span></span>
                <Button type="button" size="sm" variant="outline" onClick={() => update({ criteria: [...job.criteria, s] })}><Plus />Add</Button></li>)}</ul>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button type="button" size="sm" onClick={() => { update({ criteria: suggestions.slice(0, 30) }); setSuggestions(null); }}>Replace my criteria with these</Button>
                <Button type="button" size="sm" variant="outline" onClick={() => { update({ criteria: [...job.criteria, ...suggestions].slice(0, 30) }); setSuggestions(null); }}><Plus />Add all</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setSuggestions(null)}>Close</Button></div>
            </div>}
          </div>
        </Section>

        <div id="criteria" className="scroll-mt-20" />
        <Section title="Criteria" description="Each CV is rated 0–4 per criterion, only on evidence quoted from the CV. Weight sets how much a criterion counts toward the 0–100 score."
          action={<Button type="button" size="sm" variant="outline" onClick={() => update({ criteria: [...job.criteria, { text: "", weight: 3, mustHave: false }] })}><Plus />Add criterion</Button>}>
          {job.criteria.length === 0 ? <p className="text-sm text-muted-foreground">No criteria yet. Add your own or let the AI suggest them from the posting.</p>
            : <ol className="flex flex-col divide-y rounded-lg border">{job.criteria.map((c, i) => <li key={c.id ?? `new-${i}`} className="flex flex-wrap items-center gap-2 px-3 py-2.5 sm:flex-nowrap">
              <span className="w-5 shrink-0 text-sm text-muted-foreground tabular-nums">{i + 1}</span>
              <Input className="h-8 min-w-48 flex-1" value={c.text} onChange={(e) => setCriterion(i, { text: e.target.value })} placeholder="e.g. 5+ years of TypeScript" maxLength={300} aria-label={`Criterion ${i + 1}`} />
              <NativeSelect size="sm" value={c.weight} onChange={(e) => setCriterion(i, { weight: Number(e.target.value) })} aria-label="Weight">
                {[1, 2, 3, 4, 5].map((w) => <NativeSelectOption key={w} value={w}>Weight {w}</NativeSelectOption>)}</NativeSelect>
              <CheckRow label="Must-have" className="shrink-0 whitespace-nowrap"><Checkbox checked={c.mustHave} onCheckedChange={(v) => setCriterion(i, { mustHave: v === true })} /></CheckRow>
              <div className="flex shrink-0 items-center">
                <Button type="button" variant="ghost" size="icon" className="size-8 text-muted-foreground" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp /></Button>
                <Button type="button" variant="ghost" size="icon" className="size-8 text-muted-foreground" aria-label="Move down" disabled={i === job.criteria.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Button>
                <Button type="button" variant="ghost" size="icon" className="size-8 text-muted-foreground hover:text-destructive" aria-label="Remove" onClick={() => update({ criteria: job.criteria.filter((_, k) => k !== i) })}><X /></Button>
              </div>
            </li>)}</ol>}
          <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
            <ErrorText msg={error} />
            {dirty && <span className="text-sm text-muted-foreground">Unsaved changes</span>}
            <Button type="submit" disabled={busy !== "" || !dirty}>{busy === "save" ? <Loader2 className="animate-spin" /> : <Save />}Save job</Button>
          </div>
        </Section>
      </form>

      <Candidates jobId={job.id} hasCriteria={job.criteria.some((c) => c.id)} unsaved={dirty} readyToAssess={readyToAssess} />
    </div>
  </>;
}

interface Work { kind: "assess" | "tips" | "interview"; cvId: string; status: "queued" | "running" | "done" | "failed"; id: string | null; error: string | null; seconds: number; position: number; expected: number | null }
interface Busy { what: "assess" | "tips" | "interview" | "feed"; label: string; jobId: string; cvId: string; queued: number; seconds: number; expected: number | null }
type Expected = Record<"assess" | "tips" | "interview", number | null>;

/** Every CV in your list, checked against this job. Runs in the background wait in line; the list refreshes while they do. */
function Candidates({ jobId, hasCriteria, unsaved, readyToAssess }: { jobId: string; hasCriteria: boolean; unsaved: boolean; readyToAssess: () => Promise<boolean> }) {
  const { go } = useNav();
  const [list, setList] = useState<Candidate[] | null>(null);
  const [work, setWork] = useState<Work[]>([]);
  const [busy, setBusy] = useState<Busy | null>(null);
  const [expected, setExpected] = useState<Expected | null>(null);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seen = useRef(new Set<string>());
  const [viewing, setViewing] = useState("");

  const load = async () => {
    try {
      const r = await api<{ candidates: Candidate[]; work: Work[]; busy: Busy | null; expected: Expected }>("GET", `/api/jobs/${jobId}/candidates`);
      setList(r.candidates); setWork(r.work); setBusy(r.busy); setExpected(r.expected);
      for (const w of r.work) if (w.kind === "assess" && w.status === "failed" && w.error && !seen.current.has(`${w.cvId}:${w.error}`)) { seen.current.add(`${w.cvId}:${w.error}`); setError(w.error); }
      if (timer.current) clearTimeout(timer.current);
      if (r.work.some((w) => w.status === "queued" || w.status === "running")) timer.current = setTimeout(() => void load(), 4000);
    } catch (e) {
      // a short connection drop while the AI works: try again quietly instead of stopping the updates
      if (e instanceof ApiError && (e.code === "offline" || e.status === 502 || e.status === 503 || e.status === 504)) { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => void load(), 4000); return; }
      setError(errorText(e));
    }
  };
  useEffect(() => { void load(); return () => { if (timer.current) clearTimeout(timer.current); }; }, [jobId]);

  const assess = async (c: Candidate) => {
    setError("");
    if (!(await readyToAssess())) return;
    setStarting(c.id);
    try {
      const r = await api<{ id?: string; pending?: boolean }>("POST", `/api/jobs/${jobId}/candidates/${c.id}/assess`);
      if (r.id) return go(`assessment/${r.id}`);
      await load();
    } catch (err) { setError(errorText(err)); } finally { setStarting(""); }
  };
  const assessAll = async (onlyNew: boolean) => {
    setError("");
    if (!(await readyToAssess())) return;
    setStarting("all");
    try {
      const r = await api<{ queued: number }>("POST", `/api/jobs/${jobId}/assess-all`, { onlyNew });
      notify(r.queued ? `${r.queued} CV${r.queued === 1 ? "" : "s"} added to the queue. Results appear here one by one.` : "Nothing to add: those CVs are already checked or waiting.");
      await load();
    } catch (err) { setError(errorText(err)); } finally { setStarting(""); }
  };
  const stateOf = (cvId: string) => work.find((w) => w.kind === "assess" && w.cvId === cvId && (w.status === "queued" || w.status === "running"));
  const notChecked = list?.filter((c) => !c.latest).length ?? 0;

  return <Section title="Your CVs against this job" description={<>Every CV in <a href="#cvs" className="underline" onClick={(e) => { e.preventDefault(); go("cvs"); }}>Your CVs</a> is checked against this job's saved criteria.</>}
    action={list && list.length > 0 ? <div className="flex flex-wrap gap-2">
      {notChecked > 0 && notChecked < list.length && <Button size="sm" variant="outline" disabled={starting !== ""} onClick={() => void assessAll(true)}><Sparkles />Assess the {notChecked} not checked</Button>}
      <Button size="sm" disabled={starting !== ""} onClick={() => void assessAll(false)}>{starting === "all" ? <Loader2 className="animate-spin" /> : <Sparkles />}Assess all CVs</Button>
      {work.some((w) => w.kind === "assess" && (w.status === "queued" || w.status === "running")) && <Button size="sm" variant="outline" className="text-destructive" onClick={async () => {
        try { const x = await api<{ stopped: number }>("POST", `/api/jobs/${jobId}/work/stop-all`); notify(x.stopped ? "Stopped" : "Nothing was running"); await load(); } catch (err) { notify(errorText(err), true); }
      }}><Square />Stop all</Button>}
    </div> : undefined}>
    <div className="flex flex-col gap-3">
      {viewing && <CvDialog cvId={viewing} onClose={() => setViewing("")} />}
      {busy && busy.what === "feed" && <Notice>The job feed is using the AI right now. Your assessments wait until it has finished the posting it's on.</Notice>}
      {busy && busy.what !== "feed" && <Notice><div className="flex flex-col gap-2"><span>{[busy.what === "assess" ? `The AI is assessing “${busy.label}”.` : busy.what === "tips" ? `The AI is writing CV tips for “${busy.label}”.` : `The AI is preparing interview questions for “${busy.label}”.`,
          busy.jobId !== jobId ? "That's for another job." : "", busy.queued ? `${busy.queued} more waiting.` : "", "You can leave this page."].filter(Boolean).map((x, i) => <span key={i}>{i ? " " : ""}{x}</span>)}</span>
        <AiCountdown elapsed={busy.seconds} expected={busy.expected} className="max-w-sm" /></div></Notice>}
      {unsaved && <Notice tone="warn">You have unsaved changes to this job. Assess saves them first.</Notice>}
      {!hasCriteria && !unsaved && <Notice tone="warn">This job has no criteria yet. Add them above (or use Upload requirements / Suggest criteria and add the ones you want), then Save job.</Notice>}
      <ErrorText msg={error} />
      {list === null ? <Loading />
        : !list.length ? <EmptyState icon={FileText} title="No CVs yet" action={<Button onClick={() => go("cvs")}><Upload />Upload a CV</Button>}>Upload your CV once on the CVs page; every job is checked against it.</EmptyState>
        : <div className={tableBox}><Table>
          <TableHeader className={tableHead}><TableRow><TableHead>CV</TableHead><TableHead>Match</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>{list.map((c) => { const st = stateOf(c.id); return <TableRow key={c.id}>
            <TableCell><div className="font-medium">{c.label}</div><div className="text-xs text-muted-foreground">{c.fileName}</div></TableCell>
            <TableCell>{c.latest
              ? <a href={`#assessment/${c.latest.id}`} onClick={(e) => { e.preventDefault(); go(`assessment/${c.latest!.id}`); }} className="flex items-center gap-2 hover:underline">
                <ScoreBadge score={c.latest.aiScore} /><span className="text-xs text-muted-foreground">confidence {c.latest.aiConfidence}% ({c.latest.confidenceLabel}) · {dayLabel(c.latest.createdAt)}</span></a>
              : <span className="text-muted-foreground">Not checked yet</span>}</TableCell>
            <TableCell><div className="flex items-center justify-end gap-1">
              <Button size="sm" variant="outline" disabled={!!st || starting !== ""} onClick={() => void assess(c)}>
                {st || starting === c.id ? <Loader2 className="animate-spin" /> : <Sparkles />}
                {st ? (st.status === "running" ? <AiCountdown compact elapsed={st.seconds} expected={st.expected} /> : `Waiting (${st.position})`)
                  : starting === c.id ? <AiCountdown compact expected={expected?.assess} /> : c.latest ? "Re-assess" : "Assess"}</Button>
              {st && <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" title="Stop this assessment" onClick={async () => {
                try { await api("POST", `/api/jobs/${jobId}/work/stop`, { kind: "assess", cvId: c.id }); notify("Stopped"); await load(); } catch (err) { notify(errorText(err), true); }
              }}><Square />Stop</Button>}
              <Button size="sm" variant="ghost" onClick={() => setViewing(c.id)}><Eye />View CV</Button>
              <Button size="sm" variant="outline" onClick={() => go(`improve/${jobId}/${c.id}`)} title="Keyword check, CV tips and interview preparation"><Lightbulb />Improve</Button>
            </div></TableCell>
          </TableRow>; })}</TableBody>
        </Table></div>}
    </div>
  </Section>;
}
