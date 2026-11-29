/** One AI draft: score, confidence, flags, each criterion with its quotes next to the highlighted CV,
 *  and, for older assessments, the decision that was signed off. */
import { Download, FileCheck2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Loading, Notice, PageHeader, Section, Stat } from "@/components/kit/blocks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfidenceBadge, CvText, DECISION_LABELS, Rating, ScoreBadge, showQuote, StatusBadge, type Evidence } from "@/components/cv";
import { api, errorText } from "@/lib/api";
import { notify } from "@/lib/toast";
import { useCrumbs } from "@/lib/crumbs";
import { fmtDate } from "@/lib/format";
import { useNav } from "@/lib/router";
import { cn } from "@/lib/utils";

interface CriterionResult {
  id: string; text: string; weight: number; mustHave: boolean; rating: number; ratingLabel: string; aiRating: number; confidence: number;
  evidence: Evidence[]; rationale: string; unsupportedClaimRemoved: boolean; missingFromAi: boolean; setByYou?: boolean;
}
const RATING_NAMES = ["Not shown", "Weak", "Partly", "Meets", "Exceeds"];

/** Your own rating for one requirement, when the AI missed or misjudged it. */
function YourRating({ assessmentId, c, onSaved }: { assessmentId: string; c: CriterionResult; onSaved: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const set = async (rating: number) => {
    if (rating === c.rating) return;
    setBusy(true);
    try { await api("PUT", `/api/assessments/${assessmentId}/ratings`, { ratings: { [c.id]: rating } }); await onSaved(); } catch (e) { notify(errorText(e), true); } finally { setBusy(false); }
  };
  return <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
    <span className="mr-1 text-muted-foreground">Your rating:</span>
    {RATING_NAMES.map((n, v) => <button key={v} type="button" disabled={busy} onClick={() => void set(v)} aria-pressed={c.rating === v}
      className={cn("rounded-md border px-2 py-1 transition-colors disabled:opacity-50", c.rating === v ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent")}>{v} {n}</button>)}
  </div>;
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
      description={<>How this CV meets the requirements of {a.job.title}. Checked {fmtDate(a.createdAt)} with {a.model}.</>}
      action={<Button variant="outline" asChild><a href={`/api/candidates/${a.candidate.id}/file`}><Download />Original CV</a></Button>} />
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 md:grid-cols-3">
        <Stat label="Match score" value={<span className="flex items-baseline gap-2"><ScoreBadge score={a.aiScore} className="text-xl" /><span className="text-base text-muted-foreground">/ 100</span></span>}
          hint="Weighted average of the ratings below. Ratings without evidence found in the CV count as 0." />
        <Stat label="AI confidence" value={<span className="flex items-center gap-2">{a.aiConfidence}%<ConfidenceBadge label={a.confidenceLabel} /></span>}
          hint={<>How sure the draft is, not how good the candidate is: {pct(b.aiSelfReported)} own certainty × {pct(b.evidenceVerified)} quotes found ({r.quotesVerified}/{r.quotesClaimed}) × {pct(b.textQuality)} text readable{b.injectionCap ? ", capped at 30% because of a possible manipulation attempt" : ""}.</>} />
        <Stat label="Requirements met" value={<span className="flex items-baseline gap-2">{r.criteria.filter((c) => c.rating >= 3).length}<span className="text-base text-muted-foreground">of {r.criteria.length}</span></span>}
          hint={(() => { const must = r.criteria.filter((c) => c.mustHave); const ok = must.filter((c) => c.rating >= 3).length;
            return must.length ? `Must-haves: ${ok} of ${must.length} clearly shown. Partly met: ${r.criteria.filter((c) => c.rating === 2).length}.` : `Partly met: ${r.criteria.filter((c) => c.rating === 2).length}. Rating 3 or 4 counts as met.`; })()} />
      </div>

      {r.flags.length > 0 && <Notice tone="warn" title="Worth checking"><ul className="ml-4 list-disc">{r.flags.map((f, i) => <li key={i}>{f.message}</li>)}</ul></Notice>}

      <Section title="AI summary" description="A draft; it may be wrong.">
        <p className="text-sm leading-relaxed whitespace-pre-wrap">{r.summary || "–"}</p>
        {r.concerns.length > 0 && <div className="mt-4"><div className="mb-1 text-sm font-medium">Things to check</div>
          <ul className="ml-5 list-disc space-y-1 text-sm marker:text-primary">{r.concerns.map((c, i) => <li key={i}>{c}</li>)}</ul></div>}
      </Section>

      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Section title="Requirements and evidence" description="Tap a quote to find it in the CV. If the AI missed something, set your own rating: the score is worked out again." contentClassName="flex flex-col gap-3">
          {r.criteria.map((c, ci) => <div key={c.id} className="rounded-lg border p-3">
            <div className="flex flex-wrap items-start gap-2">
              <span className="min-w-0 flex-1 text-sm font-medium">{c.text}</span>
              {c.mustHave && <Badge variant="secondary">Must-have</Badge>}
              <span className="text-xs text-muted-foreground">weight {c.weight}</span>
            </div>
            <div className="mt-2 flex items-center gap-2 text-sm"><Rating value={c.rating} /><span>{c.ratingLabel}</span>
              {c.setByYou ? <Badge variant="secondary">set by you · AI said {c.aiRating}/4</Badge> : <span className="text-xs text-muted-foreground">· confidence {pct(c.confidence)}</span>}</div>
            {c.unsupportedClaimRemoved && <Notice tone="warn" className="mt-2">The AI rated this {c.aiRating}/4 but none of its quotes are in the CV, so the rating was set to 0.</Notice>}
            {c.missingFromAi && <Notice tone="warn" className="mt-2">The AI skipped this criterion. Assess it yourself.</Notice>}
            {c.evidence.length > 0 && <ul className="mt-2 flex flex-col gap-1.5">{c.evidence.map((e, qi) => <li key={qi} className="text-sm">
              {e.verified
                ? <button type="button" className="text-left hover:underline" onClick={() => showQuote(`q-${ci}-${qi}`)}>“{e.quote}”</button>
                : <span className="text-muted-foreground line-through">“{e.quote}”</span>}
              <span className={cn("ml-1 text-xs", e.verified ? "text-positive" : "text-negative")}>{!e.verified ? "not in CV, ignored" : e.approximate ? "close match in CV" : "found in CV"}</span>
            </li>)}</ul>}
            {c.rationale && <p className="mt-2 text-xs text-muted-foreground whitespace-pre-wrap">{c.rationale}</p>}
            {a.status === "ai_draft" && <YourRating assessmentId={a.id} c={c} onSaved={load} />}
          </div>)}
        </Section>
        <Section title="CV text" description={<>Quotes the AI relied on are highlighted. Read from {a.candidate.fileName}.</>} className="xl:sticky xl:top-20">
          <CvText text={a.candidate.cvText} criteria={r.criteria} />
        </Section>
      </div>

      {a.status === "signed_off" && <Decision a={a} />}
    </div>
  </>;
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
