/** Your CVs: upload each CV once. Every job, and the job feed, checks it against all of them. */
import { Check, Download, FileText, Loader2, Pencil, Upload, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ConfirmButton, EmptyState, ErrorText, Loading, PageHeader, Section, tableBox, tableHead } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ScoreBadge } from "@/components/cv";
import { jobsChanged } from "@/components/jobs-sidebar";
import { api, errorText, uploadCv } from "@/lib/api";
import { dayLabel } from "@/lib/format";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";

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
      notify(r.truncated ? "CV added. It's very long: only the first part is used." : "CV added. Open a job to check it against that job.");
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };

  return <>
    <PageHeader title="Your CVs" description="Upload each CV once. Every job you add, and the job feed, checks it against all your CVs." />
    <div className="flex flex-col gap-4">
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
          : !list.length ? <EmptyState icon={FileText} title="No CVs yet">Upload your CV above. Then add jobs, or let the job feed find them.</EmptyState>
          : <div className={tableBox}><Table>
            <TableHeader className={tableHead}><TableRow><TableHead>CV</TableHead><TableHead>Best match</TableHead><TableHead>Uploaded</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>{list.map((c) => <TableRow key={c.id}>
              <TableCell><Name cv={c} onSaved={load} /><div className="text-xs text-muted-foreground">{c.fileName}{c.truncated ? " · long: only the first part is used" : ""}</div></TableCell>
              <TableCell>{c.best
                ? <a href={`#job/${c.best.jobId}`} onClick={(e) => { e.preventDefault(); go(`job/${c.best!.jobId}`); }} className="flex items-center gap-2 hover:underline">
                  <ScoreBadge score={c.best.score} /><span className="text-xs text-muted-foreground">{c.best.jobTitle}{c.jobsAssessed > 1 ? ` · ${c.jobsAssessed} jobs checked` : ""}</span></a>
                : <span className="text-muted-foreground">Not checked against a job yet</span>}</TableCell>
              <TableCell className="text-muted-foreground">{dayLabel(c.createdAt)}</TableCell>
              <TableCell><div className="flex items-center justify-end gap-1">
                <Button size="sm" variant="ghost" asChild><a href={`/api/candidates/${c.id}/file`}><Download />File</a></Button>
                <ConfirmButton confirmText="Delete CV and its results?" onConfirm={async () => {
                  try { await api("DELETE", `/api/candidates/${c.id}`); await load(); jobsChanged(); notify("CV deleted"); } catch (err) { notify(errorText(err), true); }
                }}>Delete</ConfirmButton>
              </div></TableCell>
            </TableRow>)}</TableBody>
          </Table></div>}
      </Section>
    </div>
  </>;
}
