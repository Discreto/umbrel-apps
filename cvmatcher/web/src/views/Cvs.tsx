/** Home: your CVs (view, download, rename, delete, add) and the jobs you selected. Every selected job, and
 *  the job feed, checks all of your CVs. */
import { BriefcaseBusiness, Check, Download, Eye, FileText, Loader2, Pencil, Upload, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Cover, Hero, HeroCell } from "@/components/kit/cover";
import { ConfirmButton, ErrorText, Loading, PageHeader, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CvDialog } from "@/components/cv-view";
import { SelectedJobs } from "./Jobs";
import { jobsChanged, type JobItem } from "@/components/jobs-sidebar";
import { api, errorText, uploadCv } from "@/lib/api";
import { dayLabel } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";

interface Cv { id: string; label: string; fileName: string; fileType: string; truncated: boolean; createdAt: number }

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

/** The selected job your CVs fit best. */
function BestMatch({ j }: { j: JobItem }) {
  const { go } = useNav();
  const b = j.best!;
  return <Hero className="mb-6" cover={<Cover hue={215} icon={BriefcaseBusiness} />} label={t("Best match")}
    kicker={<span className="truncate" translate="no">{[j.company, j.location].filter(Boolean).join(" · ")}</span>} title={j.title} translateTitle={false} titleClass="text-3xl sm:text-4xl"
    onOpen={() => go(`assessment/${b.assessmentId}`)}>
    <HeroCell label={t("Match")} value={`${b.score}%`} />
    <HeroCell label={t("Requirements")} value={b.met} unit={t("of {n} met", { n: b.total })} />
    <HeroCell label={t("Best CV")} value={<span translate="no">{b.cvLabel}</span>} className="hidden sm:flex" />
  </Hero>;
}

export default function Cvs() {
  const [best, setBest] = useState<JobItem | null>(null);
  useEffect(() => {
    // the list has the best match first
    const load = () => void api<{ jobs: JobItem[] }>("GET", "/api/jobs?limit=1&offset=0").then((r) => setBest(r.jobs[0]?.best ? r.jobs[0] : null), () => setBest(null));
    load();
    window.addEventListener("jobs-changed", load);
    return () => window.removeEventListener("jobs-changed", load);
  }, []);
  const [viewing, setViewing] = useState("");
  const [list, setList] = useState<Cv[] | null>(null);
  const [label, setLabel] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [adding, setAdding] = useState(false);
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
      setLabel(""); setFile(null); setAdding(false); if (input.current) input.current.value = "";
      await load(); jobsChanged();
      notify(r.truncated ? "CV added. It's very long: only the first part is used." : "CV added. The job feed uses it from its next search.");
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };
  const showForm = adding || (list !== null && !list.length);

  return <>
    {best ? <BestMatch j={best} /> : <PageHeader title="Home" description="Your CVs and the jobs you selected. Upload each CV once: the job feed and every selected job check all of them." />}
    {viewing && <CvDialog cvId={viewing} onClose={() => setViewing("")} />}
    <div className="flex flex-col gap-4">
      <Section title="Your CVs" description="Rename a CV with the pencil. Deleting a CV also deletes its assessments and tips for every job."
        action={list && list.length > 0 && !adding && <Button size="sm" variant="outline" onClick={() => setAdding(true)}><Upload />Add a CV</Button>}>
        <div className="flex flex-col gap-4">
          {list === null ? <Loading /> : list.length > 0 && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{list.map((c) => <div key={c.id} className="flex flex-col gap-3 rounded-xl border bg-card p-4">
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><FileText className="size-5" /></span>
              <div className="min-w-0 flex-1"><Name cv={c} onSaved={load} />
                <div className="truncate text-xs text-muted-foreground">{c.fileName}{c.truncated ? " · long: only the first part is used" : ""}</div>
                <div className="text-xs text-muted-foreground">Uploaded {dayLabel(c.createdAt)}</div></div>
            </div>
            <div className="mt-auto flex flex-wrap items-center gap-2">
              <Button size="sm" onClick={() => setViewing(c.id)}><Eye />View CV</Button>
              <Button size="sm" variant="outline" asChild><a href={`/api/candidates/${c.id}/file`}><Download />File</a></Button>
              <span className="flex-1" />
              <ConfirmButton confirmText="Delete CV and its results?" onConfirm={async () => {
                try { await api("DELETE", `/api/candidates/${c.id}`); await load(); jobsChanged(); notify("CV deleted"); } catch (err) { notify(errorText(err), true); }
              }}>Delete</ConfirmButton>
            </div>
          </div>)}</div>}
          {showForm && <div className="flex flex-col gap-2 rounded-xl border border-dashed p-4">
            <div className="text-sm font-medium">{list?.length ? "Add a CV" : "Start with your CV"}</div>
            <p className="text-xs text-muted-foreground">PDF (with selectable text), Word .docx or .txt, up to 16 MB. Scanned images can't be read. The CV stays on your Umbrel.</p>
            <form className="flex flex-col gap-2 lg:flex-row" onSubmit={upload}>
              <Input ref={input} type="file" className="lg:w-80" accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="CV file" />
              <Input placeholder="Name for this CV, e.g. My CV 2026 (defaults to the file name)" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120} aria-label="Name for the new CV" />
              <Button type="submit" className="shrink-0" disabled={!file || busy}>{busy ? <Loader2 className="animate-spin" /> : <Upload />}{busy ? "Reading CV…" : "Upload CV"}</Button>
              {adding && <Button type="button" variant="ghost" className="shrink-0" onClick={() => setAdding(false)}>Cancel</Button>}
            </form>
            <ErrorText msg={error} />
          </div>}
        </div>
      </Section>
      <SelectedJobs />
    </div>
  </>;
}
