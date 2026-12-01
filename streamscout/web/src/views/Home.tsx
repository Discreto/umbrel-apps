/** Home: today's picks, one movie and one series per subscription in your home country, based on your
 *  tastes. New picks every day. Mark a title as watched, not for you, or ask for more like it. */
import { Flag } from "@/components/kit/flag";
import { Check, Clapperboard, Eye, Film, Heart, Loader2, RefreshCw, Sparkles, ThumbsDown, Tv } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { EmptyState, Loading, Notice, PageHeader, Section } from "@/components/kit/blocks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RatingBadges, TmdbCredit, type Ratings } from "@/components/stream";
import { TastesForm } from "@/components/tastes";
import { api, safeSrc, TEST_PAGE } from "@/lib/api";
import { countryName } from "@/lib/countries";
import { useData } from "@/lib/data";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";
import { Connect, openInSearch } from "./Search";

interface Rec { type: "movie" | "tv"; id: string; name: string; year: string; overview: string; poster: string | null; rating: number | null; genres: number[]; genreNames: string[]; service: string }
interface HomeData { needsSetup?: boolean; day?: string; homeCountry?: string; services: { name: string; logo?: string | null; missing?: boolean; movie: Rec | null; tv: Rec | null }[] }

export default function Home() {
  const { settings } = useData();
  if (!settings.hasTmdbKey) return <Connect />;
  if (!settings.recOnboarded) return <Onboarding />;
  return <Picks />;
}

function Onboarding() {
  return <>
    <PageHeader title="Welcome to StreamScout" description="Tell StreamScout what you like. Every day it suggests a movie and a series on each of your streaming services." />
    <Section title={<><Sparkles className="size-4" />What do you like to watch?</>} description="You can change this any time in Settings.">
      <TastesForm submitLabel="Show my recommendations" />
    </Section>
    <TmdbCredit />
  </>;
}

function Picks() {
  const { settings } = useData();
  const { go } = useNav();
  const [data, setData] = useState<HomeData | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setError("");
    try { setData(await api<HomeData>("api/home")); } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const services = data?.services ?? [];
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

  return <>
    <PageHeader title="For you today" description={<>{today}. A movie and a series on each of your subscriptions, streaming in <span className="inline-flex items-center gap-1.5 whitespace-nowrap align-middle"><Flag code={settings.homeCountry} name={countryName(settings.homeCountry)} />{countryName(settings.homeCountry)}</span>.</>}
      action={<Button variant="outline" onClick={() => go("settings")}><Sparkles />Your tastes</Button>} />
    <div className="flex flex-col gap-4">
      {TEST_PAGE && <Notice>Recommendations need a real TMDB key; demo data has none.</Notice>}
      <NewInCinemas />
      {error && <Notice tone="error" action={<Button size="sm" variant="outline" onClick={() => void load()}><RefreshCw />Try again</Button>}>{error}</Notice>}
      {!data && !error && <Section title="Finding something for you…"><Loading text="Looking through your subscriptions." /></Section>}
      {data && !services.length && <Section title="No subscriptions yet"><EmptyState icon={Clapperboard} title="Pick your streaming services" action={<Button onClick={() => go("settings")}>Open Settings</Button>}>Add the services you pay for in Settings, and StreamScout picks from them every day.</EmptyState></Section>}
      {services.map((s) => <Section key={s.name} title={<span className="flex items-center gap-2">{s.logo && safeSrc(s.logo) && <img src={safeSrc(s.logo)} alt="" className="size-6 rounded-md" />}{s.name}</span>}
        description={s.missing ? `${s.name} isn't available in ${countryName(settings.homeCountry)} according to TMDB, or has another name there.` : undefined}>
        {!s.missing && <div className="grid gap-4 md:grid-cols-2">
          <PickCard kind="Movie" rec={s.movie} onChanged={load} />
          <PickCard kind="Series" rec={s.tv} onChanged={load} />
        </div>}
      </Section>)}
    </div>
    <TmdbCredit />
  </>;
}

function PickCard({ kind, rec, onChanged }: { kind: "Movie" | "Series"; rec: Rec | null; onChanged: () => Promise<void> }) {
  const { settings } = useData();
  const { go } = useNav();
  const [ratings, setRatings] = useState<Ratings | null>(null);
  const [busy, setBusy] = useState("");
  useEffect(() => {
    if (!rec || !(settings.hasOmdbKey || settings.hasMdblistKey)) return;
    api<{ ratings: Ratings | null }>(`api/extras/${rec.type}/${rec.id}?name=${encodeURIComponent(rec.name)}`).then((r) => setRatings(r.ratings), () => {});
  }, [rec?.type, rec?.id, settings.hasOmdbKey, settings.hasMdblistKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const Icon = kind === "Movie" ? Film : Tv;
  if (!rec) return <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
    <Icon className="size-5" />No {kind.toLowerCase()} matches your tastes on this service right now.</div>;
  const send = async (feedback: "watched" | "dislike" | "like", text: string) => {
    setBusy(feedback);
    try { await api("api/feedback", { method: "POST", body: { type: rec.type, id: rec.id, kind: feedback, name: rec.name, genres: rec.genres } }); notify(text); await onChanged(); }
    catch (e) { notify((e as Error).message, true); } finally { setBusy(""); }
  };
  const poster = safeSrc(rec.poster);
  return <div className="flex gap-4 rounded-lg border p-3">
    {poster ? <img src={poster} alt="" loading="lazy" className="h-36 w-24 shrink-0 rounded-md object-cover shadow-border-xs" /> : <div className="flex h-36 w-24 shrink-0 items-center justify-center rounded-md bg-muted"><Icon className="size-6 text-muted-foreground" /></div>}
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2"><Badge variant="secondary"><Icon />{kind}</Badge>{rec.year && <span className="text-xs text-muted-foreground">{rec.year}</span>}</div>
      <div className="leading-snug font-medium">{rec.name}</div>
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        {rec.rating !== null && <span className="rounded-full bg-muted px-2 py-0.5 tabular-nums">TMDB {rec.rating.toFixed(1)}</span>}
        <RatingBadges ratings={ratings} />
        {rec.genreNames.length > 0 && <span>{rec.genreNames.join(" · ")}</span>}
      </div>
      {rec.overview && <p className="line-clamp-3 text-sm text-muted-foreground">{rec.overview}</p>}
      <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
        <Button size="sm" variant="outline" onClick={() => { openInSearch(rec.type, rec.id, rec.name); go("search"); }}><Eye />Where to watch</Button>
        <Button size="sm" variant="ghost" disabled={busy !== ""} onClick={() => void send("watched", `Marked “${rec.name}” as watched`)}>{busy === "watched" ? <Loader2 className="animate-spin" /> : <Check />}Watched</Button>
        <Button size="sm" variant="ghost" disabled={busy !== ""} onClick={() => void send("dislike", `Fewer titles like “${rec.name}”`)}>{busy === "dislike" ? <Loader2 className="animate-spin" /> : <ThumbsDown />}Not for me</Button>
        <Button size="sm" variant="ghost" disabled={busy !== ""} onClick={() => void send("like", `More like “${rec.name}” from now on`)}>{busy === "like" ? <Loader2 className="animate-spin" /> : <Heart />}More like this</Button>
      </div>
    </div>
  </div>;
}

interface CinemaMovie { id: string; name: string; year: string; poster: string | null; rating: number | null; since: string | null; overview: string }

/** Movies that came out in cinemas in your home country in the last six weeks. Tap one to see where it streams. */
function NewInCinemas() {
  const { settings } = useData();
  const { go } = useNav();
  const [data, setData] = useState<{ country: string; movies: CinemaMovie[] } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { api<{ country: string; movies: CinemaMovie[] }>("api/cinema").then(setData, () => setFailed(true)); }, [settings.homeCountry]);
  if (failed || (data && !data.movies.length)) return null;
  const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return <Section title={<span className="flex items-center gap-2"><Clapperboard className="size-4" />New in cinemas in <Flag code={settings.homeCountry} name={countryName(settings.homeCountry)} />{countryName(settings.homeCountry)}</span>}
    description="Released in cinemas in the last six weeks, newest first (release dates from TMDB; check your local cinema for showtimes).">
    {!data ? <Loading text="Looking up cinema releases…" />
      : <div className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-2">{data.movies.map((m) => {
        const src = safeSrc(m.poster);
        return <button key={m.id} type="button" title={m.overview} onClick={() => { openInSearch("movie", m.id, m.name); go("search"); }}
          className="group flex w-32 shrink-0 snap-start flex-col gap-1.5 text-left">
          {src ? <img src={src} alt="" loading="lazy" className="aspect-[2/3] w-32 rounded-lg object-cover shadow-border-xs transition-transform group-hover:scale-[1.02]" />
            : <div className="flex aspect-[2/3] w-32 items-center justify-center rounded-lg bg-muted"><Film className="size-6 text-muted-foreground" /></div>}
          <span className="line-clamp-2 text-sm font-medium leading-tight">{m.name}</span>
          <span className="text-xs text-muted-foreground">{m.since ? `since ${day(m.since)}` : m.year}{m.rating !== null ? ` · ★ ${m.rating.toFixed(1)}` : ""}</span>
        </button>;
      })}</div>}
  </Section>;
}
