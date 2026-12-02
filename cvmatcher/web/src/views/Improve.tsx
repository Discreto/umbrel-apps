/** Help for your own CV against one job: keyword check (instant, no AI), CV tips and interview preparation (AI). */
import { Check, Loader2, MessageSquareText, Sparkles, Square, X } from "lucide-react";
import { AiCountdown } from "@/components/kit/ai-countdown";
import { useEffect, useRef, useState } from "react";
import { Loading, Notice, PageHeader, Section, Stat } from "@/components/kit/blocks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScoreBadge } from "@/components/cv";
import { ApiError, api, errorText } from "@/lib/api";
import { useCrumbs } from "@/lib/crumbs";
import { fmtDate } from "@/lib/format";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

type Kind = "tips" | "interview";
interface Tip { requirement: string; kind: "reword" | "add_if_true" | "shorten" | "general"; advice: string; current: string; currentFound: boolean; suggested: string }
interface Tips { summary: string; tips: Tip[] }
interface Prep { questions: { question: string; why: string; talkingPoints: string[] }[]; askThem: string[] }
interface Stored<T> { createdAt: number; model: string; result: T }
interface RunState { status: "none" | "queued" | "running" | "done" | "failed"; error?: string | null; seconds?: number; position?: number; expected?: number | null }
interface Data {
  candidate: { id: string; label: string; fileName: string };
  job: { id: string; title: string };
  keywords: { terms: { term: string; inCv: boolean; inRequirements: boolean }[]; coverage: number; checks: { ok: boolean; label: string; detail: string }[]; words: number };
  latest: { id: string; aiScore: number } | null;
  insights: { tips: Stored<Tips> | null; interview: Stored<Prep> | null };
  status: Record<Kind, RunState>;
  busy: { what: string; label: string; cvId: string; jobId: string; queued: number } | null;
  expected: Record<Kind, number | null>;
}
const KIND_LABEL: Record<Tip["kind"], string> = { reword: "Reword", add_if_true: "Add, only if true", shorten: "Shorten", general: "General" };

export default function Improve({ id: jobId, id2: cvId }: { id: string; id2: string }) {
  const { go } = useNav();
  const [d, setD] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<Kind | "">("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = async () => {
    try {
      const next = await api<Data>("GET", `/api/jobs/${jobId}/candidates/${cvId}/improve`);
      setD(next);
      const running = (["tips", "interview"] as Kind[]).find((k) => next.status[k].status === "running" || next.status[k].status === "queued");
      setBusy(running ?? "");
      if (timer.current) clearTimeout(timer.current);
      if (running) timer.current = setTimeout(() => void load(), 5000);
      for (const k of ["tips", "interview"] as Kind[]) if (next.status[k].status === "failed" && next.status[k].error) setError(next.status[k].error!);
    } catch (e) {
      // a short connection drop while the AI works: try again quietly instead of stopping the updates
      if (e instanceof ApiError && (e.code === "offline" || e.status === 502 || e.status === 503 || e.status === 504)) { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => void load(), 5000); return; }
      setError(errorText(e));
    }
  };
  useEffect(() => { void load(); return () => { if (timer.current) clearTimeout(timer.current); }; }, [jobId, cvId]);
  useCrumbs(d ? [{ label: d.job.title, onClick: () => go(`job/${d.job.id}`) }, { label: `Improve: ${d.candidate.label}` }] : [{ label: "Improve" }], [d?.candidate.id]);

  const run = async (kind: Kind) => {
    setBusy(kind); setError("");
    try {
      await api("POST", `/api/jobs/${jobId}/candidates/${cvId}/improve/${kind}`, {});
      await load();
    } catch (e) { setBusy(""); notify(errorText(e), true); }
  };

  if (!d) return error ? <Notice tone="error">{error}</Notice> : <Loading />;
  const k = d.keywords;
  const missing = k.terms.filter((t) => !t.inCv);
  const elsewhere = d.busy && !busy ? d.busy : null;
  const button = (kind: Kind, label: string, again: string) => {
    const st = d.status[kind];
    const has = !!d.insights[kind];
    const waiting = st.status === "queued" || st.status === "running";
    const asking = busy === kind && !waiting; // a cloud model answers straight away: count down while the request is open
    return <span className="inline-flex gap-1"><Button variant="outline" disabled={waiting || asking} onClick={() => void run(kind)}>
      {waiting || asking ? <Loader2 className="animate-spin" /> : <Sparkles />}
      {st.status === "running" ? <AiCountdown compact elapsed={st.seconds ?? 0} expected={st.expected} /> : st.status === "queued" ? `Waiting in line (${st.position ?? 1})`
        : asking ? <AiCountdown compact expected={d.expected?.[kind]} /> : has ? again : label}
    </Button>
    {waiting && <Button variant="ghost" className="text-destructive hover:text-destructive" title="Stop" onClick={async () => {
      try { await api("POST", `/api/jobs/${d.job.id}/work/stop`, { kind, cvId: d.candidate.id }); notify("Stopped"); await load(); } catch (e) { notify(errorText(e), true); }
    }}><Square />Stop</Button>}</span>;
  };

  return <>
    <PageHeader title={`Improve ${d.candidate.label}`}
      description={<>Make this CV fit {d.job.title} better. The keyword check is instant; tips and interview preparation use the AI and only ever reword what is really in your CV.</>}
      action={d.latest ? <Button variant="outline" onClick={() => go(`assessment/${d.latest!.id}`)}>Match <ScoreBadge score={d.latest.aiScore} /></Button> : undefined} />
    <div className="flex flex-col gap-4">
      {error && <Notice tone="error">{error}</Notice>}
      {elsewhere && <Notice>The AI is busy with {elsewhere.what === "feed" ? "the job feed" : `"${elsewhere.label}"`}. What you start here waits in line and runs after it.</Notice>}
      {busy && <Notice>The AI is working on this or it's waiting in line. With a local model on a CPU it takes several minutes; you can leave this page and come back.</Notice>}

      <div className="grid gap-4 md:grid-cols-3">
        <Stat label="Keywords in your CV" value={`${k.coverage}%`} hint={`${k.terms.length - missing.length} of the job's ${k.terms.length} most important terms appear in your CV.`} />
        <Stat label="Missing terms" value={missing.length} hint="Add them where they're true for you, in the job's own words." />
        <Stat label="CV length" value={`${k.words} words`} hint="Counted from the text read from your file." />
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Section title="Keyword check" description="The job's most important terms (requirements count most) and whether your CV uses them. Screening software often looks for the exact words.">
          <div className="flex flex-wrap gap-1.5">
            {k.terms.map((t) => <span key={t.term} className={cn("inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs",
              t.inCv ? "border-positive/40 text-positive" : "border-negative/40 text-negative")}>
              {t.inCv ? <Check className="size-3" /> : <X className="size-3" />}{t.term}{t.inRequirements && <span className="text-muted-foreground">· req</span>}
            </span>)}
            {!k.terms.length && <span className="text-sm text-muted-foreground">Add a job posting or requirements to see keywords.</span>}
          </div>
        </Section>
        <Section title="CV basics" description="Simple checks on the CV itself.">
          <ul className="flex flex-col gap-2 text-sm">{k.checks.map((c) => <li key={c.label} className="flex gap-2">
            {c.ok ? <Check className="mt-0.5 size-4 shrink-0 text-positive" /> : <X className="mt-0.5 size-4 shrink-0 text-negative" />}
            <span><span className="font-medium">{c.label}.</span> <span className="text-muted-foreground">{c.detail}</span></span>
          </li>)}</ul>
        </Section>
      </div>

      <Section title="CV tips" description={d.insights.tips ? <>AI suggestions from {fmtDate(d.insights.tips.createdAt)} with {d.insights.tips.model}. Check every suggestion: only use what is true.</> : "Concrete rewording for this job, based only on what your CV already says."}
        action={button("tips", "Get CV tips", "Get new tips")}>
        {d.insights.tips ? <div className="flex flex-col gap-3">
          {d.insights.tips.result.summary && <p className="text-sm leading-relaxed whitespace-pre-wrap">{d.insights.tips.result.summary}</p>}
          {d.insights.tips.result.tips.map((t, i) => <div key={i} className="rounded-lg border p-3 text-sm">
            <div className="flex flex-wrap items-start gap-2">
              <span className="min-w-0 flex-1 font-medium">{t.requirement || "General"}</span>
              <Badge variant={t.kind === "add_if_true" ? "outline" : "secondary"}>{KIND_LABEL[t.kind]}</Badge>
            </div>
            <p className="mt-1.5 whitespace-pre-wrap">{t.advice}</p>
            {t.currentFound && t.current && <div className="mt-2 rounded-md bg-muted/50 p-2 text-xs"><span className="text-muted-foreground">Now: </span>“{t.current}”</div>}
            {t.suggested && <div className="mt-2 rounded-md border border-primary/30 p-2 text-xs"><span className="text-muted-foreground">{t.kind === "add_if_true" ? "Could add, if true: " : "Suggested: "}</span>{t.suggested}</div>}
          </div>)}
          {!d.insights.tips.result.tips.length && <p className="text-sm text-muted-foreground">The AI had no tips.</p>}
        </div> : <p className="text-sm text-muted-foreground">No tips yet.{d.latest ? " Tips focus on the requirements the last match check found weak." : " Tip: run Assess first, then tips focus on the weak requirements."}</p>}
      </Section>

      <Section title="Interview preparation" description={d.insights.interview ? <>From {fmtDate(d.insights.interview.createdAt)} with {d.insights.interview.model}.</> : "Likely questions for this job, why they'd ask them, and what from your CV to bring up."}
        action={button("interview", "Prepare interview", "Prepare again")}>
        {d.insights.interview ? <div className="flex flex-col gap-3">
          {d.insights.interview.result.questions.map((q, i) => <div key={i} className="rounded-lg border p-3 text-sm">
            <div className="flex gap-2 font-medium"><MessageSquareText className="mt-0.5 size-4 shrink-0 text-primary" />{q.question}</div>
            {q.why && <p className="mt-1 text-xs text-muted-foreground">{q.why}</p>}
            {q.talkingPoints.length > 0 && <ul className="mt-2 ml-5 list-disc space-y-1 marker:text-primary">{q.talkingPoints.map((p, j) => <li key={j}>{p}</li>)}</ul>}
          </div>)}
          {d.insights.interview.result.askThem.length > 0 && <div><div className="mb-1 text-sm font-medium">Questions you can ask them</div>
            <ul className="ml-5 list-disc space-y-1 text-sm marker:text-primary">{d.insights.interview.result.askThem.map((q, i) => <li key={i}>{q}</li>)}</ul></div>}
        </div> : <p className="text-sm text-muted-foreground">Not prepared yet.</p>}
      </Section>
    </div>
  </>;
}
