/** One job: title, posting and weighted criteria (with AI suggestions), then its CVs and their drafts. */
import { ArrowDown, ArrowUp, FileText, Lightbulb, Loader2, Plus, Save, Sparkles, Trash2, Upload, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { CheckRow, ConfirmButton, EmptyState, ErrorText, Field, Loading, Notice, PageHeader, Section, tableBox, tableHead } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { ScoreBadge } from "@/components/cv";
import { SearchSelect } from "@/components/kit/multi-select";
import { jobsChanged } from "@/components/jobs-sidebar";
import { api, errorText, uploadCv, uploadRequirements } from "@/lib/api";
import { useCrumbs } from "@/lib/crumbs";
import { dayLabel } from "@/lib/format";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";

interface Criterion { id?: string; text: string; weight: number; mustHave: boolean }
interface JobData { id: string; title: string; postingText: string; criteria: Criterion[] }
interface Latest { id: string; aiScore: number; aiConfidence: number; confidenceLabel: string; flagCount: number; status: "ai_draft" | "signed_off"; finalScore: number | null; decision: string | null }
interface Candidate { id: string; label: string; fileName: string; createdAt: number; latest: Latest | null }
interface OtherCv { id: string; label: string; fileName: string; jobTitle: string; createdAt: number }
interface LocalBusy { candidateId: string; jobId: string; label: string; seconds: number }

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
  useCrumbs([{ label: savedTitle || "Job" }], [savedTitle]);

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
        title: job.title, postingText: job.postingText,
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
    <PageHeader title={savedTitle} description="The criteria every CV for this job is checked against, and the CVs themselves."
      action={<>
        <ConfirmButton size="default" confirmText="Delete job and its CVs?" onConfirm={async () => {
          try { await api("DELETE", `/api/jobs/${job.id}`); jobsChanged(); notify("Job deleted"); go("jobs"); } catch (err) { notify(errorText(err), true); }
        }}><Trash2 />Delete job</ConfirmButton>
      </>} />
    <div className="flex flex-col gap-4">
      <form onSubmit={save} className="flex flex-col gap-4">
        <Section title="Job" description="Paste the posting or upload it (PDF, Word or .txt). Its bullet points can become criteria, or the AI can suggest them.">
          <div className="flex flex-col gap-4">
            <Field label="Job title"><Input value={job.title} onChange={(e) => update({ title: e.target.value })} required maxLength={200} /></Field>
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

function Candidates({ jobId, hasCriteria, unsaved, readyToAssess }: { jobId: string; hasCriteria: boolean; unsaved: boolean; readyToAssess: () => Promise<boolean> }) {
  const { go } = useNav();
  const [list, setList] = useState<Candidate[] | null>(null);
  const [label, setLabel] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const [localBusy, setLocalBusy] = useState<LocalBusy | null>(null);
  const [others, setOthers] = useState<OtherCv[]>([]);
  const [pick, setPick] = useState<string[]>([]);
  const loadOthers = () => api<{ cvs: OtherCv[] }>("GET", `/api/jobs/${jobId}/other-cvs`).then((r) => setOthers(r.cvs), () => {});
  useEffect(() => { void loadOthers(); }, [jobId]);
  const addOther = async () => {
    const id = pick[0]; if (!id) return;
    setBusy("copy"); setError("");
    try { await api("POST", `/api/jobs/${jobId}/candidates/from`, { candidateId: id }); setPick([]); await Promise.all([load(), loadOthers()]); jobsChanged(); notify("CV added to this job"); }
    catch (err) { setError(errorText(err)); } finally { setBusy(""); }
  };
  const load = () => api<{ candidates: Candidate[]; localBusy: LocalBusy | null }>("GET", `/api/jobs/${jobId}/candidates?limit=100`).then((r) => {
    setList(r.candidates); setLocalBusy(r.localBusy);
    // back on the page while a local assessment of one of these CVs runs: show it and wait for it again
    if (r.localBusy && r.localBusy.jobId === jobId) void follow(r.localBusy.candidateId, r.localBusy.seconds);
  }, (e) => setError(errorText(e)));
  useEffect(() => { void load(); }, [jobId]); // eslint-disable-line react-hooks/exhaustive-deps

  const upload = async (e: FormEvent) => {
    e.preventDefault(); if (!file) return;
    setBusy("upload"); setError("");
    try {
      await uploadCv(jobId, file, label.trim() || file.name.replace(/\.[^.]+$/, ""));
      setLabel(""); setFile(null); if (fileInput.current) fileInput.current.value = "";
      await load(); jobsChanged(); notify("CV uploaded");
    } catch (err) { setError(errorText(err)); } finally { setBusy(""); }
  };
  const [waited, setWaited] = useState(0);
  const following = useRef("");
  /** A local model (Ollama) works in the background: ask every few seconds until it's done. */
  const follow = async (candidateId: string, seconds = 0) => {
    if (following.current === candidateId) return;
    following.current = candidateId; setBusy(candidateId); setWaited(seconds);
    try {
      for (;;) {
        await new Promise((ok) => setTimeout(ok, 4000));
        if (following.current !== candidateId) return; // left the page
        const st = await api<{ status: string; id: string | null; error: string | null; seconds?: number }>("GET", `/api/candidates/${candidateId}/assess-status`);
        setWaited(st.seconds ?? 0);
        if (st.status === "done" && st.id) { following.current = ""; return go(`assessment/${st.id}`); }
        if (st.status !== "running") { following.current = ""; setError(st.error || "The assessment stopped. Try again."); setBusy(""); setLocalBusy(null); return; }
      }
    } catch (err) { following.current = ""; setError(errorText(err)); setBusy(""); }
  };
  useEffect(() => () => { following.current = ""; }, []);
  const assess = async (c: Candidate) => {
    setError("");
    if (!(await readyToAssess())) return;
    setBusy(c.id); setWaited(0);
    try {
      const r = await api<{ id?: string; pending?: boolean }>("POST", `/api/candidates/${c.id}/assess`);
      if (r.id) return go(`assessment/${r.id}`);
      setLocalBusy({ candidateId: c.id, jobId, label: c.label, seconds: 0 });
      await follow(c.id);
    } catch (err) { setError(errorText(err)); setBusy(""); }
  };
  const elsewhere = localBusy && localBusy.jobId !== jobId ? localBusy : null;

  return <Section title="CVs" description="PDF (with selectable text), Word .docx or .txt, up to 16 MB. Scanned images can't be read.">
    <form className="flex flex-col gap-2 lg:flex-row" onSubmit={upload}>
      <Input ref={fileInput} type="file" className="lg:w-80" accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="CV file" />
      <Input placeholder="Name for this CV, e.g. My CV 2026 (defaults to the file name)" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120} aria-label="CV name" />
      <Button type="submit" className="shrink-0" disabled={!file || busy !== ""}>{busy === "upload" ? <Loader2 className="animate-spin" /> : <Upload />}{busy === "upload" ? "Reading CV…" : "Upload CV"}</Button>
    </form>
    {others.length > 0 && <div className="mt-2 flex flex-col gap-2 lg:flex-row lg:items-center">
      <span className="shrink-0 text-sm text-muted-foreground lg:w-80">Or add a CV from another job:</span>
      <SearchSelect className="flex-1" options={others.map((o) => ({ value: o.id, label: `${o.label} · ${o.jobTitle}`, hint: o.fileName }))} value={pick} onChange={setPick}
        placeholder="Choose a CV…" searchPlaceholder="Find a CV by name or job…" />
      <Button type="button" variant="outline" className="shrink-0" disabled={!pick[0] || busy !== ""} onClick={() => void addOther()}>
        {busy === "copy" ? <Loader2 className="animate-spin" /> : <Plus />}Add to this job</Button>
    </div>}
    <div className="mt-3 flex flex-col gap-3">
      {elsewhere && <Notice>The local model is assessing “{elsewhere.label}” for another job (running {Math.floor(elsewhere.seconds / 60)} min). New assessments can start when it's done.</Notice>}
      {busy && busy !== "upload" && list?.some((c) => c.id === busy) && <Notice>Assessing with the local model. This takes several minutes on a CPU; you can leave this page, and the result opens here when you come back after it's done.</Notice>}
      {unsaved && <Notice tone="warn">You have unsaved changes to this job. Assess saves them first.</Notice>}
      {!hasCriteria && !unsaved && <Notice tone="warn">This job has no criteria yet. Add them above (or use Upload requirements / Suggest criteria and add the ones you want), then Save job.</Notice>}
      <ErrorText msg={error} />
      {list === null ? <Loading />
        : !list.length ? <EmptyState icon={FileText} title="No CVs yet">Upload a CV above; it's read on your Umbrel and only sent to the AI when you press Assess.</EmptyState>
        : <div className={tableBox}><Table>
          <TableHeader className={tableHead}><TableRow><TableHead>CV</TableHead><TableHead>Match</TableHead><TableHead>Uploaded</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>{list.map((c) => <TableRow key={c.id}>
            <TableCell><div className="font-medium">{c.label}</div><div className="text-xs text-muted-foreground">{c.fileName}</div></TableCell>
            <TableCell>{c.latest
              ? <a href={`#assessment/${c.latest.id}`} onClick={(e) => { e.preventDefault(); go(`assessment/${c.latest!.id}`); }} className="flex items-center gap-2 hover:underline">
                <ScoreBadge score={c.latest.aiScore} /><span className="text-xs text-muted-foreground">confidence {c.latest.aiConfidence}% ({c.latest.confidenceLabel}){c.latest.flagCount ? ` · ${c.latest.flagCount} flag${c.latest.flagCount === 1 ? "" : "s"}` : ""}</span></a>
              : <span className="text-muted-foreground">Not assessed</span>}</TableCell>
            <TableCell className="text-muted-foreground">{dayLabel(c.createdAt)}</TableCell>
            <TableCell><div className="flex items-center justify-end gap-1">
              <Button size="sm" variant="outline" disabled={busy !== "" || !!elsewhere} onClick={() => void assess(c)}>
                {busy === c.id ? <Loader2 className="animate-spin" /> : <Sparkles />}{busy === c.id ? (waited > 0 ? `Assessing… ${Math.floor(waited / 60)}:${String(waited % 60).padStart(2, "0")}` : "Assessing…") : c.latest ? "Re-assess" : "Assess"}</Button>
              <Button size="sm" variant="outline" onClick={() => go(`improve/${c.id}`)} title="Keyword check, CV tips and interview preparation"><Lightbulb />Improve</Button>
              <ConfirmButton confirmText="Delete?" onConfirm={async () => {
                try { await api("DELETE", `/api/candidates/${c.id}`); await load(); jobsChanged(); notify("CV deleted"); } catch (err) { notify(errorText(err), true); }
              }}>Delete</ConfirmButton>
            </div></TableCell>
          </TableRow>)}</TableBody>
        </Table></div>}
    </div>
  </Section>;
}
