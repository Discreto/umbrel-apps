/** Job feed: postings from job sites that match one of your CVs from your minimum score and
 *  confidence, listed per CV (a posting can show up under several CVs), filterable by search word. */
import { BookmarkCheck, BookmarkPlus, ChevronDown, ExternalLink, Loader2, Radar, RefreshCw, Settings2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { EmptyState, Loading, Notice, PageHeader, Section, Stat } from "@/components/kit/blocks";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Rating, ScoreBadge } from "@/components/cv";
import { api, errorText } from "@/lib/api";
import { dayLabel } from "@/lib/format";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";
import { jobsChanged } from "@/components/jobs-sidebar";

export interface JobSettings { sources: Record<"fantastic" | "arbeitnow" | "remotive", boolean>; keywords: string; location: string; countries: string[]; dailyBudget: number; perCv: number; auto: boolean; fantasticMaxJobs: number; fantasticBoards: boolean; fantasticKeySet: boolean; minScore: number; minConfidence: number }
interface Match { postingId: string; source: string; title: string; company: string; location: string; url: string; postedAt: number | null; score: number; confidence: number; summary: string; concerns: string[]; terms: string[]; selectedJobId: string | null; requirements: { text: string; rating: number; ratingLabel: string; mustHave: boolean; quotes: string[] }[] }
interface FeedData {
  ai: { provider: "anthropic" | "ollama"; model: string } | null;
  settings: JobSettings; running: boolean; aiUsedToday: number; terms: string[];
  lastRun: { at: number; finishedAt: number | null; terms: string[]; fetched: number; newPostings: number; scored: number; shown: number; budgetLeft: number; errors: string[] } | null;
  groups: { candidate: { id: string; label: string; fileName: string }; matches: Match[] }[];
  postings: { postingId: string; source: string; title: string; company: string; location: string; url: string; postedAt: number | null; fetchedAt: number; terms: string[]; selectedJobId: string | null;
    scores: { candidateId: string; label: string; score: number; confidence: number; shown: boolean }[] }[];
}
export const SOURCE_NAMES: Record<string, string> = { fantastic: "fantastic.jobs", arbeitnow: "Arbeitnow", remotive: "Remotive", adzuna: "Adzuna", jooble: "Jooble" }; // last two: postings fetched before 1.6
const safeUrl = (u: string) => { try { return new URL(u).protocol === "https:" ? u : undefined; } catch { return undefined; } };

/** "Add to selected jobs": the posting becomes a selected job (its text, its requirements, the best CV's score); once there, a link to it. */
function SelectButton({ postingId, selectedJobId, onDone }: { postingId: string; selectedJobId: string | null; onDone: () => Promise<void> }) {
  const { go } = useNav();
  const [busy, setBusy] = useState(false);
  if (selectedJobId) return <Button size="sm" variant="ghost" onClick={() => go(`job/${selectedJobId}`)}><BookmarkCheck className="text-positive" />In selected jobs</Button>;
  const add = async () => {
    setBusy(true);
    try {
      await api<{ id: string; existed: boolean }>("POST", "/api/jobs/from-posting", { postingId });
      jobsChanged(); notify("Added to your selected jobs. Every CV can be checked against it there."); await onDone();
    } catch (e) { notify(errorText(e), true); } finally { setBusy(false); }
  };
  return <Button size="sm" variant="outline" disabled={busy} onClick={() => void add()}>{busy ? <Loader2 className="animate-spin" /> : <BookmarkPlus />}Add to selected jobs</Button>;
}

export default function Feed() {
  const { go } = useNav();
  const [data, setData] = useState<FeedData | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"matches" | "all">("matches");
  const [term, setTerm] = useState("");
  const load = useCallback(async () => { try { setData(await api<FeedData>("GET", "/api/jobfeed")); setError(""); } catch (e) { setError(errorText(e)); } }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (!data?.running) return; const t = setInterval(() => void load(), 3000); return () => clearInterval(t); }, [data?.running, load]);
  const run = async () => {
    try { await api("POST", "/api/jobfeed/run"); notify("Looking for new jobs. This can take a few minutes."); await load(); }
    catch (e) { notify(errorText(e), true); }
  };
  if (error && !data) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading />;
  const l = data.lastRun;
  const sources = Object.entries(data.settings.sources).filter(([, on]) => on).map(([k]) => SOURCE_NAMES[k]).join(", ") || "none";
  const { minScore, minConfidence } = data.settings;
  const fits = (terms: string[]) => !term || terms.includes(term);
  const groups = data.groups.map((g) => ({ ...g, matches: g.matches.filter((m) => fits(m.terms)) })).filter((g) => g.matches.length);
  const postings = data.postings.filter((p) => fits(p.terms));
  const total = groups.reduce((a, g) => a + g.matches.length, 0);

  return <>
    <PageHeader title="Job feed" description={`New postings from job sites that match one of your CVs with a score of ${minScore} or more and ${minConfidence}% AI confidence or more (change both in Settings → Job feed).`}
      action={<>
        <Button variant="outline" onClick={() => go("settings")}><Settings2 />Feed settings</Button>
        <Button onClick={() => void run()} disabled={data.running}>{data.running ? <Loader2 className="animate-spin" /> : <RefreshCw />}{data.running ? "Looking…" : "Look for new jobs"}</Button>
      </>} />
    <div className="flex flex-col gap-4">
      <Notice tone={data.ai ? undefined : "warn"}>{data.ai?.provider === "ollama"
        ? <>Each likely fit is scored against the CV by {data.ai.model}, running on your Umbrel with Ollama: nothing is sent outside your network. On a CPU each posting takes several minutes.</>
        : data.ai ? <>Each likely fit is scored against the CV by Claude ({data.ai.model}) with your Anthropic key: the CV text (contact details masked) and the posting are sent to Anthropic.</>
        : <>No AI is set up yet: choose Claude or a local model with Ollama in Settings → AI provider to score postings.</>}{" "}
        At most {data.settings.dailyBudget} AI check{data.settings.dailyBudget === 1 ? "" : "s"} a day ({data.aiUsedToday} used today).</Notice>
      {l && l.errors.length > 0 && <Notice tone="warn" title="Last run">{l.errors.join(" ")}</Notice>}
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Matches" value={total} hint={`across ${groups.length} CV${groups.length === 1 ? "" : "s"}${term ? ` for “${term}”` : ""}`} />
        <Stat label="Last run" value={l?.finishedAt ? dayLabel(l.finishedAt) : data.running ? "Running" : "Never"} valueClass="text-xl @[250px]/card:text-xl"
          hint={l ? `${l.newPostings} new postings, ${l.scored} scored` : "Press Look for new jobs"} />
        <Stat label="Sources" value={sources} valueClass="text-base leading-snug @[250px]/card:text-base" hint={l?.terms.length ? `Searching: ${l.terms.join(", ")}` : data.settings.auto ? "Checked every day" : "Checked when you ask"} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div className="segmented" role="tablist">
          <button type="button" aria-pressed={tab === "matches"} onClick={() => setTab("matches")}>Matches ({total})</button>
          <button type="button" aria-pressed={tab === "all"} onClick={() => setTab("all")}>All postings ({postings.length})</button>
        </div>
        {data.terms.length > 0 && <NativeSelect value={term} onChange={(e) => setTerm(e.target.value)} aria-label="Filter by search word">
          <NativeSelectOption value="">All search words</NativeSelectOption>
          {data.terms.map((t) => <NativeSelectOption key={t} value={t}>{t}</NativeSelectOption>)}
        </NativeSelect>}
      </div>
      {tab === "all" && <AllPostings data={data} postings={postings} onChange={load} />}
      {tab === "matches" && !groups.length && <Section title={term ? `No matches for “${term}”` : "No matches yet"}><EmptyState icon={Radar} title={term ? "Try another search word, or All search words" : l ? `Nothing reached ${minScore}+ with ${minConfidence}%+ confidence yet` : "Look for jobs that fit your CVs"}
        action={<Button onClick={() => void run()} disabled={data.running}><RefreshCw />Look for new jobs</Button>}>
        Searches use the search words in the feed settings (or your jobs' titles when there are none). Only fits from your minimum score and confidence show up here; see every posting, and why it isn't a match, under All postings.</EmptyState></Section>}
      {tab === "matches" && groups.map((g) => <Section key={g.candidate.id} title={g.candidate.label} description={`${g.candidate.fileName ? `${g.candidate.fileName} · ` : ""}${g.matches.length} match${g.matches.length === 1 ? "" : "es"}`}>
        <div className="flex flex-col gap-3">{g.matches.map((m) => <MatchRow key={m.postingId} m={m} onChange={load} />)}</div>
      </Section>)}
    </div>
  </>;
}

function MatchRow({ m, onChange }: { m: Match; onChange: () => Promise<void> }) {
  const url = safeUrl(m.url);
  return <Collapsible className="group/m rounded-lg border">
    <div className="flex flex-wrap items-start gap-3 p-3">
      <ScoreBadge score={m.score} className="mt-0.5 text-base" />
      <div className="min-w-0 flex-1">
        <div className="font-medium">{m.title}</div>
        <div className="text-sm text-muted-foreground">{[m.company, m.location].filter(Boolean).join(" · ")}</div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <Badge variant="secondary">{SOURCE_NAMES[m.source] ?? m.source}</Badge><span>confidence {m.confidence}%</span>{m.postedAt && <span>· posted {dayLabel(m.postedAt)}</span>}
          {m.terms.map((t) => <Badge key={t} variant="outline">{t}</Badge>)}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <SelectButton postingId={m.postingId} selectedJobId={m.selectedJobId} onDone={onChange} />
        {url && <Button size="sm" variant="outline" asChild><a href={url} target="_blank" rel="noopener noreferrer">Open posting<ExternalLink /></a></Button>}
        <CollapsibleTrigger asChild><Button size="sm" variant="ghost">Why<ChevronDown className="transition-transform group-data-[state=open]/m:rotate-180" /></Button></CollapsibleTrigger>
      </div>
    </div>
    <CollapsibleContent className="border-t px-3 py-3 text-sm">
      {m.summary && <p className="mb-3 text-muted-foreground">{m.summary}</p>}
      <ul className="flex flex-col gap-2">{m.requirements.map((r, i) => <li key={i}>
        <div className="flex flex-wrap items-center gap-2"><Rating value={r.rating} /><span className="font-medium">{r.text}</span>{r.mustHave && <Badge variant="outline">Must-have</Badge>}<span className="text-xs text-muted-foreground">{r.ratingLabel}</span></div>
        {r.quotes.map((q, k) => <div key={k} className="mt-1 ml-[3.25rem] text-xs text-muted-foreground">“{q}”</div>)}
      </li>)}</ul>
      {m.concerns.length > 0 && <div className="mt-3"><div className="text-xs font-medium">Things to check</div><ul className="ml-4 list-disc text-xs text-muted-foreground">{m.concerns.map((c, i) => <li key={i}>{c}</li>)}</ul></div>}
      <p className="mt-3 text-xs text-muted-foreground">AI draft, with every quote checked against the CV. Check the posting yourself before applying.</p>
    </CollapsibleContent>
  </Collapsible>;
}

/** Every posting from the last 14 days, with each CV's score, or why it wasn't scored. */
function AllPostings({ data, postings, onChange }: { data: FeedData; postings: FeedData["postings"]; onChange: () => Promise<void> }) {
  const { minScore, minConfidence } = data.settings;
  if (!postings.length) return <Section title="All postings"><EmptyState icon={Radar} title="No postings here">Press Look for new jobs, or pick another search word. If nothing comes in, check the job sites and keys in the feed settings.</EmptyState></Section>;
  const why = (sc: { score: number; confidence: number }) => sc.score < minScore ? `score below ${minScore}` : `AI confidence below ${minConfidence}%`;
  return <Section title="All postings" description={`Everything fetched in the last 14 days. Only the most promising postings per CV are scored by the AI (up to ${data.settings.perCv} per CV per run, ${data.settings.dailyBudget} a day); a match needs ${minScore}+ and ${minConfidence}%+ confidence.`}>
    <div className="flex flex-col divide-y rounded-lg border">{postings.map((p) => { const url = safeUrl(p.url); return <div key={p.postingId} className="flex flex-wrap items-start gap-3 px-3 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="font-medium">{url ? <a href={url} target="_blank" rel="noopener noreferrer" className="hover:underline">{p.title}</a> : p.title}</div>
        <div className="text-sm text-muted-foreground">{[p.company, p.location].filter(Boolean).join(" · ")}</div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"><Badge variant="secondary">{SOURCE_NAMES[p.source] ?? p.source}</Badge>{p.postedAt ? <span>posted {dayLabel(p.postedAt)}</span> : <span>found {dayLabel(p.fetchedAt)}</span>}</div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-1.5 text-xs">{p.scores.length
        ? p.scores.map((sc) => <span key={sc.candidateId} className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5" title={`${sc.label}: score ${sc.score}, confidence ${sc.confidence}%${sc.shown ? "" : ` (not in Matches: ${why(sc)})`}`}>
          <span className="max-w-32 truncate">{sc.label}</span><ScoreBadge score={sc.score} className="min-w-0 px-1.5 text-xs" /><span className="text-muted-foreground">{sc.confidence}%</span>{sc.shown ? <Badge className="bg-positive/10 text-positive">match</Badge> : <span className="text-muted-foreground">· {why(sc)}</span>}</span>)
        : <span className="text-muted-foreground">Not scored (not among the best fits for a CV)</span>}
        <SelectButton postingId={p.postingId} selectedJobId={p.selectedJobId} onDone={onChange} /></div>
    </div>; })}</div>
  </Section>;
}
