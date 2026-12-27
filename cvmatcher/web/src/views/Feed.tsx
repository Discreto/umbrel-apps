/** Job feed: every posting fetched from the job sites with how each CV scored on it, filterable by search
 *  word and sortable by the best CV score; any posting can be moved to your selected jobs. */
import { BookmarkCheck, BookmarkPlus, Loader2, Radar, RefreshCw, Settings2, Square } from "lucide-react";
import { AiCountdown } from "@/components/kit/ai-countdown";
import { Progress } from "@/components/ui/progress";
import { useCallback, useEffect, useState } from "react";
import { EmptyState, Loading, Notice, PageHeader, Section, Stat } from "@/components/kit/blocks";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScoreBadge } from "@/components/cv";
import { api, errorText } from "@/lib/api";
import { dayLabel } from "@/lib/format";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";
import { jobsChanged } from "@/components/jobs-sidebar";
import { useAuth } from "@/lib/auth";
import { t } from "@/lib/i18n";

export interface JobSettings { sources: Record<"fantastic" | "arbeitnow" | "remotive", boolean>; keywords: string; location: string; countries: string[]; dailyBudget: number; perCv: number; auto: boolean; fantasticMaxJobs: number; fantasticBoards: boolean; fantasticKeySet: boolean; minScore: number; minConfidence: number; timeZone: string }
interface FeedData {
  ai: { provider: "anthropic" | "ollama"; model: string } | null;
  settings: JobSettings; running: boolean; aiUsedToday: number; timeZone: string; terms: string[];
  progress: { phase: "fetching" | "scoring"; done: number; total: number; current: string; startedAt: number; stopping: boolean; elapsed?: number; expected?: number | null } | null;
  lastRun: { at: number; finishedAt: number | null; terms: string[]; fetched: number; newPostings: number; scored: number; shown: number; budgetLeft: number; errors: string[] } | null;
  groups: unknown[];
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
  const { isAdmin } = useAuth();
  const [data, setData] = useState<FeedData | null>(null);
  const [error, setError] = useState("");
  const [sort, setSort] = useState<"newest" | "score">(() => { try { return localStorage.getItem("cvmatcher.feedSort") === "newest" ? "newest" : "score"; } catch { return "score"; } });
  const sortBy = (v: "newest" | "score") => { setSort(v); try { localStorage.setItem("cvmatcher.feedSort", v); } catch { /* not kept */ } };
  const [term, setTerm] = useState("");
  const [place, setPlace] = useState(() => { try { return localStorage.getItem("cvmatcher.feedPlace") ?? ""; } catch { return ""; } });
  const placeBy = (v: string) => { setPlace(v); try { localStorage.setItem("cvmatcher.feedPlace", v); } catch { /* not kept */ } };
  const [stopping, setStopping] = useState(false);
  const stop = async () => { setStopping(true); try { await api("POST", "/api/jobfeed/stop"); notify("Stopping after the posting being scored now. Matches found so far are kept."); await load(); } catch (e) { notify(errorText(e), true); } finally { setStopping(false); } };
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
  const best = (p: FeedData["postings"][number]) => (p.scores.length ? Math.max(...p.scores.map((x) => x.score)) : -1);
  // places to filter on: each posting's country or city (the last part of "City, Region, Country"), and Remote
  const placeOf = (loc: string) => { const l = loc.trim(); if (!l) return ""; if (/remote/i.test(l)) return "Remote"; const parts = l.split(",").map((x) => x.trim()).filter(Boolean); return parts[parts.length - 1] ?? ""; };
  const places = [...new Set(data.postings.map((p) => placeOf(p.location)).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const pl = places.includes(place) ? place : ""; // a place from an older search that's gone shows everything
  const postings = data.postings.filter((p) => fits(p.terms) && (!pl || placeOf(p.location) === pl || (pl !== "Remote" && p.location.toLowerCase().includes(pl.toLowerCase()))));
  if (sort === "score") postings.sort((a, b) => best(b) - best(a) || (b.postedAt ?? b.fetchedAt) - (a.postedAt ?? a.fetchedAt));
  const scored = postings.filter((p) => p.scores.length);

  return <>
    <PageHeader title="Job feed" description="Postings from the job sites, with how well each of your CVs fits. Add the ones you like to your selected jobs."
      action={<>
        {isAdmin && <Button variant="outline" onClick={() => go("settings")}><Settings2 />Feed settings</Button>}
        {data.running
          ? <Button variant="destructive" onClick={() => void stop()} disabled={stopping || !!data.progress?.stopping}><Square />{data.progress?.stopping ? "Stopping…" : "Stop"}</Button>
          : <Button onClick={() => void run()}><RefreshCw />Look for new jobs</Button>}
      </>} />
    <div className="flex flex-col gap-4">
      <Notice tone={data.ai ? undefined : "warn"}>{data.ai?.provider === "ollama"
        ? <>Each likely fit is scored against the CV by {data.ai.model}, running on your Umbrel with Ollama: nothing is sent outside your network. On a CPU each posting takes several minutes.</>
        : data.ai ? <>Each likely fit is scored against the CV by Claude ({data.ai.model}) with your Anthropic key: the CV text (contact details masked) and the posting are sent to Anthropic.</>
        : isAdmin ? <>No AI is set up yet: choose Claude or a local model with Ollama in Settings → AI provider to score postings.</>
        : <>No AI is set up yet. Ask an admin to choose one in Settings.</>}{" "}
        At most {data.settings.dailyBudget} AI check{data.settings.dailyBudget === 1 ? "" : "s"} a day ({data.aiUsedToday} used today).
        {data.settings.auto && <>{" "}{t("New jobs are fetched and scored once a night, between 00:00 and 06:00 ({tz}), so the AI is free for your other apps during the day.", { tz: data.timeZone })}</>}</Notice>
      {data.running && data.progress && <Section title={data.progress.phase === "fetching" ? "Fetching new postings…" : `Scoring ${Math.min(data.progress.done + 1, data.progress.total)} of ${data.progress.total}`}
        description={data.progress.phase === "fetching" ? "Asking the job sites. The AI starts as soon as the postings are in." : "Each match shows below as soon as it's scored; you don't have to wait for the end."}
        action={<Loader2 className="size-4 animate-spin text-muted-foreground" />} contentClassName="flex flex-col gap-2">
        {data.progress.phase === "scoring" ? <AiCountdown elapsed={data.progress.elapsed ?? 0} expected={data.progress.expected} />
          : <Progress value={5} className="h-2" />}
        {data.progress.current && <p className="truncate text-sm text-muted-foreground">Now: <span className="text-foreground">{data.progress.current}</span></p>}
      </Section>}
      {l && l.errors.length > 0 && !data.running && <Notice tone="warn" title="Last run">{l.errors.join(" ")}</Notice>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 [&>*:last-child]:max-sm:col-span-2">
        <Stat label="Postings" value={postings.length} hint={`${scored.length} scored against your CVs${term ? ` for “${term}”` : ""}`} />
        <Stat label="Last run" value={l?.finishedAt ? dayLabel(l.finishedAt) : data.running ? "Running" : "Never"} valueClass="text-xl @[250px]/card:text-xl"
          hint={l ? `${l.newPostings} new postings, ${l.scored} scored` : "Press Look for new jobs"} />
        <Stat label="Sources" value={sources} valueClass="text-base leading-snug @[250px]/card:text-base" hint={l?.terms.length ? `Searching: ${l.terms.join(", ")}` : data.settings.auto ? "Checked every day" : "Checked when you ask"} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <NativeSelect value={sort} onChange={(e) => sortBy(e.target.value === "score" ? "score" : "newest")} aria-label="Order postings">
          <NativeSelectOption value="newest">Newest first</NativeSelectOption>
          <NativeSelectOption value="score">Best match first</NativeSelectOption>
        </NativeSelect>
        {places.length > 1 && <NativeSelect value={pl} onChange={(e) => placeBy(e.target.value)} aria-label="Filter by location">
          <NativeSelectOption value="">All locations</NativeSelectOption>
          {places.map((x) => <NativeSelectOption key={x} value={x}>{x}</NativeSelectOption>)}
        </NativeSelect>}
        {data.terms.length > 0 && <NativeSelect value={term} onChange={(e) => setTerm(e.target.value)} aria-label="Filter by search word">
          <NativeSelectOption value="">All search words</NativeSelectOption>
          {data.terms.map((t) => <NativeSelectOption key={t} value={t}>{t}</NativeSelectOption>)}
        </NativeSelect>}
      </div>
      <AllPostings data={data} postings={postings} onChange={load} onRun={run} />
    </div>
  </>;
}

/** Every posting from the last 14 days, with each CV's score, or why it wasn't scored. */
function AllPostings({ data, postings, onChange, onRun }: { data: FeedData; postings: FeedData["postings"]; onChange: () => Promise<void>; onRun: () => Promise<void> }) {
  const { minScore, minConfidence } = data.settings;
  if (!postings.length) return <Section title="All postings"><EmptyState icon={Radar} title="No postings here" action={<Button onClick={() => void onRun()} disabled={data.running}><RefreshCw />Look for new jobs</Button>}>Press Look for new jobs, or pick another search word. Searches use the search words in the feed settings (or your selected jobs' titles when there are none).</EmptyState></Section>;
  const why = (sc: { score: number; confidence: number }) => sc.score < minScore ? `score below ${minScore}` : `AI confidence below ${minConfidence}%`;
  return <Section title="All postings" description={`Everything fetched in the last 14 days. Only the most promising postings per CV are scored by the AI (up to ${data.settings.perCv} per CV per run, ${data.settings.dailyBudget} a day); "match" means ${minScore}+ with ${minConfidence}%+ AI confidence (your top 10 on the CVs overview uses the same rule).`}>
    <div className="flex flex-col divide-y rounded-lg border">{postings.map((p) => { const url = safeUrl(p.url); return <div key={p.postingId} className="flex flex-wrap items-start gap-3 px-3 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="font-medium">{url ? <a href={url} target="_blank" rel="noopener noreferrer" className="hover:underline">{p.title}</a> : p.title}</div>
        <div className="text-sm text-muted-foreground">{[p.company, p.location].filter(Boolean).join(" · ")}</div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"><Badge variant="secondary">{SOURCE_NAMES[p.source] ?? p.source}</Badge>{p.postedAt ? <span>posted {dayLabel(p.postedAt)}</span> : <span>found {dayLabel(p.fetchedAt)}</span>}</div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-1.5 text-xs">{p.scores.length
        ? p.scores.map((sc) => <span key={sc.candidateId} className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5" title={`${sc.label}: score ${sc.score}, AI confidence ${sc.confidence}%${sc.shown ? "" : ` (below your minimum: ${why(sc)})`}`}>
          <span className="max-w-32 truncate">{sc.label}</span><ScoreBadge score={sc.score} className="min-w-0 px-1.5 text-xs" /><span className="text-muted-foreground">{sc.confidence}%</span>{sc.shown && <Badge className="bg-positive/10 text-positive">match</Badge>}</span>)
        : <span className="text-muted-foreground">Not scored (not among the best fits for a CV)</span>}
        <SelectButton postingId={p.postingId} selectedJobId={p.selectedJobId} onDone={onChange} /></div>
    </div>; })}</div>
  </Section>;
}
