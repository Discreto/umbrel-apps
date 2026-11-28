/** One AI draft: score, confidence, flags, each criterion with its quotes next to the highlighted CV,
 *  and the human sign-off (or the signed-off decision). */
import { Download, FileCheck2, Loader2, TriangleAlert } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { CheckRow, ErrorText, Field, Loading, Notice, PageHeader, Section, Stat } from "@/components/kit/blocks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { ConfidenceBadge, CvText, DECISION_LABELS, Rating, ScoreBadge, showQuote, StatusBadge, type Evidence } from "@/components/cv";
import { api, errorText } from "@/lib/api";
import { useCrumbs } from "@/lib/crumbs";
import { fmtDate } from "@/lib/format";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

interface CriterionResult {
  id: string; text: string; weight: number; mustHave: boolean; rating: number; ratingLabel: string; aiRating: number; confidence: number;
  evidence: Evidence[]; rationale: string; unsupportedClaimRemoved: boolean; missingFromAi: boolean;
}
interface Detail {
  id: string; createdAt: number; aiScore: number; aiConfidence: number; confidenceLabel: string; status: "ai_draft" | "signed_off";
  finalScore: number | null; decision: string | null; reviewedBy: string | null; reviewedAt: number | null; reviewNotes: string | null; overrideReason: string | null; model: string;
  result: {
    criteria: CriterionResult[]; summary: string; concerns: string[]; flags: { code: string; message: string }[];
    confidenceBreakdown: { aiSelfReported: number; evidenceVerified: number; textQuality: number; injectionCap: boolean };
    quotesClaimed: number; quotesVerified: number;
  };
  candidate: { id: string; label: string; cvText: string; fileName: string };
  job: { id: string; title: string };
}
const pct = (n: number) => `${Math.round(n * 100)}%`;

export default function Assessment({ id }: { id: string }) {
  const { go } = useNav();
  const [a, setA] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const load = () => api<Detail>("GET", `/api/assessments/${id}`).then(setA, (e) => setError(errorText(e)));
  useEffect(() => { void load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useCrumbs(a ? [{ label: a.job.title, onClick: () => go(`job/${a.job.id}`) }, { label: a.candidate.label }] : [{ label: "Assessment" }], [a?.id]);

  if (error && !a) return <Notice tone="error">{error}</Notice>;
  if (!a) return <Loading />;
  const r = a.result, b = r.confidenceBreakdown;

  return <>
    <PageHeader title={<span className="flex flex-wrap items-center gap-3">{a.candidate.label}<StatusBadge status={a.status} /></span>}
      description={<>AI draft made {fmtDate(a.createdAt)} with {a.model}, for {a.job.title}.</>}
      action={<Button variant="outline" asChild><a href={`/api/candidates/${a.candidate.id}/file`}><Download />Original CV</a></Button>} />
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 md:grid-cols-3">
        <Stat label="AI draft score" value={<span className="flex items-baseline gap-2"><ScoreBadge score={a.aiScore} className="text-xl" /><span className="text-base text-muted-foreground">/ 100</span></span>}
          hint="Weighted average of the ratings below. Ratings without evidence found in the CV count as 0." />
        <Stat label="AI confidence" value={<span className="flex items-center gap-2">{a.aiConfidence}%<ConfidenceBadge label={a.confidenceLabel} /></span>}
          hint={<>How sure the draft is, not how good the candidate is: {pct(b.aiSelfReported)} own certainty × {pct(b.evidenceVerified)} quotes found ({r.quotesVerified}/{r.quotesClaimed}) × {pct(b.textQuality)} text readable{b.injectionCap ? ", capped at 30% because of a possible manipulation attempt" : ""}.</>} />
        <Stat label="Your decision" value={a.status === "signed_off" ? (DECISION_LABELS[a.decision ?? ""] ?? a.decision) : "Not yet"} valueClass="text-xl @[250px]/card:text-xl"
          hint={a.status === "signed_off" ? <>Final score {a.finalScore}, by {a.reviewedBy}</> : "Read the CV and the evidence, then sign off below."} />
      </div>

      {r.flags.length > 0 && <Notice tone="warn" title="Check these before deciding"><ul className="ml-4 list-disc">{r.flags.map((f, i) => <li key={i}>{f.message}</li>)}</ul></Notice>}

      <Section title="AI summary" description="A draft; it may be wrong.">
        <p className="text-sm leading-relaxed whitespace-pre-wrap">{r.summary || "–"}</p>
        {r.concerns.length > 0 && <div className="mt-4"><div className="mb-1 text-sm font-medium">Things to check</div>
          <ul className="ml-5 list-disc space-y-1 text-sm marker:text-primary">{r.concerns.map((c, i) => <li key={i}>{c}</li>)}</ul></div>}
      </Section>

      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Section title="Criteria and evidence" description="Tap a quote to find it in the CV." contentClassName="flex flex-col gap-3">
          {r.criteria.map((c, ci) => <div key={c.id} className="rounded-lg border p-3">
            <div className="flex flex-wrap items-start gap-2">
              <span className="min-w-0 flex-1 text-sm font-medium">{c.text}</span>
              {c.mustHave && <Badge variant="secondary">Must-have</Badge>}
              <span className="text-xs text-muted-foreground">weight {c.weight}</span>
            </div>
            <div className="mt-2 flex items-center gap-2 text-sm"><Rating value={c.rating} /><span>{c.ratingLabel}</span><span className="text-xs text-muted-foreground">· confidence {pct(c.confidence)}</span></div>
            {c.unsupportedClaimRemoved && <Notice tone="warn" className="mt-2">The AI rated this {c.aiRating}/4 but none of its quotes are in the CV, so the rating was set to 0.</Notice>}
            {c.missingFromAi && <Notice tone="warn" className="mt-2">The AI skipped this criterion. Assess it yourself.</Notice>}
            {c.evidence.length > 0 && <ul className="mt-2 flex flex-col gap-1.5">{c.evidence.map((e, qi) => <li key={qi} className="text-sm">
              {e.verified
                ? <button type="button" className="text-left hover:underline" onClick={() => showQuote(`q-${ci}-${qi}`)}>“{e.quote}”</button>
                : <span className="text-muted-foreground line-through">“{e.quote}”</span>}
              <span className={cn("ml-1 text-xs", e.verified ? "text-positive" : "text-negative")}>{e.verified ? "found in CV" : "not in CV, ignored"}</span>
            </li>)}</ul>}
            {c.rationale && <p className="mt-2 text-xs text-muted-foreground whitespace-pre-wrap">{c.rationale}</p>}
          </div>)}
        </Section>
        <Section title="CV text" description={<>Quotes the AI relied on are highlighted. Read from {a.candidate.fileName}.</>} className="xl:sticky xl:top-20">
          <CvText text={a.candidate.cvText} criteria={r.criteria} />
        </Section>
      </div>

      {a.status === "ai_draft" ? <SignOff a={a} onDone={load} /> : <Decision a={a} />}
    </div>
  </>;
}

function SignOff({ a, onDone }: { a: Detail; onDone: () => Promise<void> }) {
  const [decision, setDecision] = useState("");
  const [finalScore, setFinalScore] = useState(a.aiScore);
  const [overrideReason, setOverrideReason] = useState("");
  const [notes, setNotes] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const [injectionChecked, setInjectionChecked] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const injection = a.result.confidenceBreakdown.injectionCap;
  const changed = finalScore !== a.aiScore;
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError("");
    try {
      await api("POST", `/api/assessments/${a.id}/sign-off`, { decision, finalScore, overrideReason, notes, confirmReviewed: reviewed, confirmInjectionChecked: injectionChecked });
      notify("Decision signed off"); await onDone();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };
  return <Section title={<><FileCheck2 className="size-4" />Your decision</>} description="The AI draft is a starting point. You decide, and your name is recorded with the decision.">
    <form className="signoff flex flex-col gap-5" onSubmit={submit}>
      <div className="grid gap-2"><div className="text-sm font-medium">Decision</div>
        <RadioGroup value={decision} onValueChange={setDecision} className="grid gap-2 sm:grid-cols-2" required>
          {Object.entries(DECISION_LABELS).map(([k, v]) => <Label key={k} htmlFor={`d-${k}`}
            className={cn("flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 font-normal hover:bg-accent/50", decision === k && "border-primary bg-primary/[0.04]")}>
            <RadioGroupItem id={`d-${k}`} value={k} />{v}</Label>)}
        </RadioGroup>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Final score (0–100)" hint={`AI draft: ${a.aiScore}`}>
          <Input type="number" min={0} max={100} value={finalScore} onChange={(e) => setFinalScore(Math.max(0, Math.min(100, Number(e.target.value) || 0)))} className="w-32" /></Field>
        {changed && <Field label="Why do you change the score?" hint="Required, kept with the record.">
          <Textarea rows={2} value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} minLength={10} maxLength={1000} required /></Field>}
      </div>
      <Field label="Notes (optional)"><Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={4000} /></Field>
      {injection && <CheckRow className="rounded-lg border border-amber-500/30 bg-amber-500/[0.06] p-3" label={<span className="flex gap-2"><TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />This CV may contain text aimed at the AI. I have read the CV myself and my decision does not rely on the AI draft.</span>}>
        <Checkbox checked={injectionChecked} onCheckedChange={(v) => setInjectionChecked(v === true)} /></CheckRow>}
      <CheckRow label="I have read the CV and checked the evidence. I take responsibility for this decision."><Checkbox checked={reviewed} onCheckedChange={(v) => setReviewed(v === true)} /></CheckRow>
      <ErrorText msg={error} />
      <div className="flex justify-end"><Button type="submit" disabled={busy || !reviewed || !decision || (injection && !injectionChecked)}>{busy ? <Loader2 className="animate-spin" /> : <FileCheck2 />}Sign off decision</Button></div>
    </form>
  </Section>;
}

function Decision({ a }: { a: Detail }) {
  return <Section title={<><FileCheck2 className="size-4" />Your decision</>} description={`Signed off by ${a.reviewedBy} on ${fmtDate(a.reviewedAt)}. This record can't be changed; run a new assessment if needed.`}>
    <div className="flex flex-col gap-3 text-sm">
      <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{DECISION_LABELS[a.decision ?? ""] ?? a.decision}</span><span className="text-muted-foreground">· final score</span><ScoreBadge score={a.finalScore ?? 0} />
        {a.finalScore !== a.aiScore && <span className="text-muted-foreground">(AI draft was {a.aiScore})</span>}</div>
      {a.overrideReason && <div><div className="text-xs font-medium text-muted-foreground">Reason for changing the score</div><p className="whitespace-pre-wrap">{a.overrideReason}</p></div>}
      {a.reviewNotes && <div><div className="text-xs font-medium text-muted-foreground">Notes</div><p className="whitespace-pre-wrap">{a.reviewNotes}</p></div>}
    </div>
  </Section>;
}
