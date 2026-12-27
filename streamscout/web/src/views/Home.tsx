/** Home: where you are, new in cinemas, your watch list, new seasons & sequels of what you watched, then today's
 *  picks: one movie and one series per subscription, based on your tastes (new picks per service on request). */
import { Bookmark, CalendarClock, Clapperboard, Eye, Film, Heart, Loader2, RefreshCw, Sparkles, ThumbsDown, Tv, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { EmptyState, Loading, Notice, PageHeader, Section } from "@/components/kit/blocks";
import { Cover, Hero, HeroCell } from "@/components/kit/cover";
import { Flag } from "@/components/kit/flag";
import { SearchSelect } from "@/components/kit/multi-select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RatingBadges, reloadLists, ServiceLogo, TitleActions, TmdbCredit, useLists, type Ratings } from "@/components/stream";
import { TastesForm } from "@/components/tastes";
import { api, safeSrc, TEST_PAGE } from "@/lib/api";
import { countryName, countryOptions, dateLabel } from "@/lib/countries";
import { useData } from "@/lib/data";
import { dateText, locale, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";
import { Connect, openInSearch } from "./Search";

interface Rec { type: "movie" | "tv"; id: string; name: string; year: string; overview: string; poster: string | null; rating: number | null; genres: number[]; genreNames: string[]; service: string }
interface ServicePicks { name: string; logo?: string | null; missing?: boolean; movie: Rec | null; tv: Rec | null; region?: string | null; vpn?: boolean | null }
interface HomeData { needsSetup?: boolean; day?: string; homeCountry?: string; services: ServicePicks[] }
interface ListItem { type: "movie" | "tv"; id: string; name: string; poster: string | null; year: string }
interface Returning extends ListItem { date: string; season: number | null; episode: number | null; reason: "out" | "soon"; after?: string }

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

/** Where you are now: picks, cinemas and "home" in Search follow it. */
function WhereYouAre() {
  const { settings, save } = useData();
  return <div className="flex flex-wrap items-center gap-2 text-sm">
    <span className="text-muted-foreground">You're in</span>
    <SearchSelect id="home-country" size="sm" className="w-56" options={countryOptions()} value={[settings.homeCountry]} searchPlaceholder="Find a country…"
      onChange={async (v) => { const cc = v[v.length - 1]; if (!cc || cc === settings.homeCountry) return; try { await save({ homeCountry: cc }); notify(`Now showing what streams in ${countryName(cc)}`); } catch (e) { notify((e as Error).message, true); } }} />
  </div>;
}

function Picks() {
  const { settings } = useData();
  const { go } = useNav();
  const [data, setData] = useState<HomeData | null>(null);
  const [error, setError] = useState("");
  const [libTick, setLibTick] = useState(0);
  const load = useCallback(async () => {
    setError("");
    try { setData(await api<HomeData>("api/home")); } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load, settings.homeCountry]);
  const changed = useCallback(() => { setLibTick((n) => n + 1); void load(); }, [load]);
  const services = data?.services ?? [];
  const today = dateText(new Date().toISOString().slice(0, 10), false);

  const pick = services.flatMap((s) => [s.movie, s.tv].filter((r): r is Rec => !!r).map((rec) => ({ s, rec })))[0];
  return <>
    {pick ? <div className="mb-6"><TodaysPick {...pick} /></div> : !data && !error && <div className="mb-6 min-h-[340px] animate-pulse rounded-[28px] bg-muted sm:min-h-[380px]" />}
    <PageHeader under={!!pick} title="For you today" description={<>{today}. {t("A movie and a series on each of your subscriptions, streaming in")} <span className="inline-flex items-center gap-1.5 whitespace-nowrap align-middle"><Flag code={settings.homeCountry} name={countryName(settings.homeCountry)} />{countryName(settings.homeCountry)}</span>.</>}
      action={<div className="flex flex-wrap items-center gap-2"><WhereYouAre /><Button variant="outline" onClick={() => go("settings")}><Sparkles />Your tastes</Button></div>} />
    <div className="flex flex-col gap-4">
      {TEST_PAGE && <Notice>Recommendations need a real TMDB key; demo data has none.</Notice>}
      <NewInCinemas />
      <WatchList tick={libTick} onChanged={changed} />
      <NewSeasons tick={libTick} />
      {error && <Notice tone="error" action={<Button size="sm" variant="outline" onClick={() => void load()}><RefreshCw />Try again</Button>}>{error}</Notice>}
      {!data && !error && <Section title="Finding something for you…"><Loading text="Looking through your subscriptions." /></Section>}
      {data && !services.length && <Section title="No subscriptions yet"><EmptyState icon={Clapperboard} title="Pick your streaming services" action={<Button onClick={() => go("settings")}>Open Settings</Button>}>Add the services you pay for in Settings, and StreamScout picks from them every day.</EmptyState></Section>}
      {services.map((s) => <ServiceSection key={s.name} s={s} onChanged={changed} onReplace={(n) => setData((d) => d && { ...d, services: d.services.map((x) => (x.name === s.name ? n : x)) })} />)}
    </div>
    <TmdbCredit />
  </>;
}

/** The first of today's picks, large, behind its own poster. */
function TodaysPick({ s, rec }: { s: ServicePicks; rec: Rec }) {
  const { go } = useNav();
  const poster = safeSrc(rec.poster);
  return <Hero cover={<Cover src={poster} blur seed={rec.name} icon={Clapperboard} />} label={t("Today's pick")}
    kicker={<><ServiceLogo name={s.name} logo={s.logo} /><span className="truncate" translate="no">{s.name}</span></>}
    title={rec.name} translateTitle={false} onOpen={() => { openInSearch(rec.type, rec.id, rec.name); go("search"); }}
    note={rec.overview && <p className="line-clamp-2 max-w-2xl">{rec.overview}</p>}
    aside={poster && <img src={poster} alt="" className="h-52 rounded-xl object-cover shadow-xl" />}>
    <HeroCell label={t("Kind")} value={t(rec.type === "movie" ? "Movie" : "Series")} />
    <HeroCell label={t("Year")} value={rec.year || "–"} />
    <HeroCell label="TMDB" value={rec.rating ? new Intl.NumberFormat(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(rec.rating) : "–"} />
  </Hero>;
}

function ServiceSection({ s, onChanged, onReplace }: { s: ServicePicks; onChanged: () => void; onReplace: (s: ServicePicks) => void }) {
  const { settings } = useData();
  const [busy, setBusy] = useState(false);
  const regenerate = async () => {
    setBusy(true);
    try { const r = await api<{ service: ServicePicks | null }>("api/home/regenerate", { method: "POST", body: { service: s.name } }); if (r.service) onReplace(r.service); }
    catch (e) { notify((e as Error).message, true); } finally { setBusy(false); }
  };
  return <Section title={<span className="flex flex-wrap items-center gap-2.5"><ServiceLogo name={s.name} logo={s.logo} size="lg" />{s.name}
      {s.region && <Badge className="bg-amber-500/15 font-normal whitespace-nowrap text-amber-700 dark:text-amber-400">{t("VPN needed")}</Badge>}</span>}
    description={s.missing ? `${s.name} isn't available in ${countryName(settings.homeCountry)} according to TMDB, or has another name there.`
      : s.region ? <span className="inline-flex flex-wrap items-center gap-1.5">{t("Not offered in {x}. These picks stream in", { x: countryName(settings.homeCountry) })}
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><Flag code={s.region} name={countryName(s.region)} /><span>{countryName(s.region)}{s.vpn === false ? "" : "."}</span></span>
        {s.vpn === false && t("(your VPN doesn't reach it).")}</span> : undefined}
    action={!s.missing && <Button size="sm" variant="outline" disabled={busy} onClick={() => void regenerate()}>{busy ? <Loader2 className="animate-spin" /> : <RefreshCw />}New picks</Button>}>
    {!s.missing && <div className="grid gap-4 md:grid-cols-2">
      <PickCard kind="Movie" rec={s.movie} onChanged={onChanged} />
      <PickCard kind="Series" rec={s.tv} onChanged={onChanged} />
    </div>}
  </Section>;
}

function useRatings(type: string | undefined, id: string | undefined, name: string | undefined) {
  const { settings } = useData();
  const [ratings, setRatings] = useState<Ratings | null>(null);
  useEffect(() => {
    if (!type || !id || !(settings.hasOmdbKey || settings.hasMdblistKey)) return;
    api<{ ratings: Ratings | null }>(`api/extras/${type}/${id}?name=${encodeURIComponent(name ?? "")}`).then((r) => setRatings(r.ratings), () => {});
  }, [type, id, settings.hasOmdbKey, settings.hasMdblistKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return ratings;
}

function PickCard({ kind, rec, onChanged }: { kind: "Movie" | "Series"; rec: Rec | null; onChanged: () => void }) {
  const { go } = useNav();
  const ratings = useRatings(rec?.type, rec?.id, rec?.name);
  const [busy, setBusy] = useState("");
  const Icon = kind === "Movie" ? Film : Tv;
  if (!rec) return <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
    <Icon className="size-5" />{kind === "Movie" ? "No movie matches your tastes on this service right now." : "No series matches your tastes on this service right now."}</div>;
  const send = async (feedback: "dislike" | "like", text: string) => {
    setBusy(feedback);
    try { await api("api/feedback", { method: "POST", body: { type: rec.type, id: rec.id, kind: feedback, name: rec.name, genres: rec.genres, poster: rec.poster ?? "", year: rec.year } }); notify(text); onChanged(); }
    catch (e) { notify((e as Error).message, true); } finally { setBusy(""); }
  };
  const poster = safeSrc(rec.poster);
  return <div className="flex gap-4 rounded-lg border p-3">
    {poster ? <img src={poster} alt="" loading="lazy" className="h-36 w-24 shrink-0 rounded-md object-cover shadow-border-xs" /> : <div className="flex h-36 w-24 shrink-0 items-center justify-center rounded-md bg-muted"><Icon className="size-6 text-muted-foreground" /></div>}
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2"><Badge variant="secondary"><Icon />{kind}</Badge>{rec.year && <span className="text-xs text-muted-foreground">{rec.year}</span>}</div>
      <div className="leading-snug font-medium" translate="no">{rec.name}</div>
      <RatingBadges ratings={ratings} tmdb={rec.rating} tmdbUrl={`https://www.themoviedb.org/${rec.type}/${rec.id}`} />
      {rec.genreNames.length > 0 && <div className="text-xs text-muted-foreground">{rec.genreNames.join(" · ")}</div>}
      {rec.overview && <p className="line-clamp-3 text-sm text-muted-foreground">{rec.overview}</p>}
      <div className="mt-auto flex flex-wrap gap-1 pt-1">
        <Button size="sm" variant="outline" onClick={() => { openInSearch(rec.type, rec.id, rec.name); go("search"); }}><Eye />Where to watch</Button>
        <TitleActions t={rec} onChanged={onChanged} />
        <Button size="sm" variant="ghost" disabled={busy !== ""} title="Not for me" onClick={() => void send("dislike", `Fewer titles like “${rec.name}”`)}>{busy === "dislike" ? <Loader2 className="animate-spin" /> : <ThumbsDown />}Not for me</Button>
        <Button size="sm" variant="ghost" disabled={busy !== ""} title="More like this" onClick={() => void send("like", `More like “${rec.name}” from now on`)}>{busy === "like" ? <Loader2 className="animate-spin" /> : <Heart />}More like this</Button>
      </div>
    </div>
  </div>;
}

/** A row of posters that scrolls sideways, used by the cinema, watch list and new seasons sections. */
function PosterRow({ children }: { children: React.ReactNode }) {
  return <div className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-2">{children}</div>;
}
function Poster({ item, sub, onOpen, action }: { item: ListItem; sub?: React.ReactNode; onOpen: () => void; action?: React.ReactNode }) {
  const src = safeSrc(item.poster);
  return <div className="group relative flex w-32 shrink-0 snap-start flex-col gap-1.5">
    <button type="button" onClick={onOpen} className="flex flex-col gap-1.5 text-left">
      {src ? <img src={src} alt="" loading="lazy" className="aspect-[2/3] w-32 rounded-lg object-cover shadow-border-xs transition-transform group-hover:scale-[1.02]" />
        : <div className="flex aspect-[2/3] w-32 items-center justify-center rounded-lg bg-muted">{item.type === "movie" ? <Film className="size-6 text-muted-foreground" /> : <Tv className="size-6 text-muted-foreground" />}</div>}
      <span className="line-clamp-2 min-h-[2.5em] text-sm leading-tight font-medium" translate="no">{item.name}</span>
    </button>
    {sub && <span className="text-xs text-muted-foreground">{sub}</span>}
    {action && <span className="absolute top-1.5 right-1.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">{action}</span>}
  </div>;
}

/** Titles you saved to watch later. */
function WatchList({ tick, onChanged }: { tick: number; onChanged: () => void }) {
  const { go } = useNav();
  const [list, setList] = useState<ListItem[] | null>(null);
  useEffect(() => { api<{ watchlist: ListItem[] }>("api/library").then((r) => setList(r.watchlist), () => setList([])); }, [tick]);
  if (!list || !list.length) return null;
  return <Section title={<span className="flex items-center gap-2"><Bookmark className="size-4" />Your watch list</span>} description="Titles you saved for later. Tap one to see where it streams."
    action={<Button size="sm" variant="ghost" onClick={() => go("watchlist")}>See all</Button>}>
    <PosterRow>{list.map((t) => <Poster key={t.type + t.id} item={t} sub={<>{t.type === "movie" ? "Movie" : "Series"}{t.year ? ` · ${t.year}` : ""}</>}
      onOpen={() => { openInSearch(t.type, t.id, t.name); go("search"); }}
      action={<Button size="icon" variant="secondary" className="size-7" title="Remove from the watch list" aria-label="Remove from the watch list" onClick={async () => {
        try { await api(`api/watchlist/${t.type}/${t.id}`, { method: "DELETE" }); notify("Removed from your watch list"); void reloadLists(); onChanged(); } catch (e) { notify((e as Error).message, true); }
      }}><X /></Button>} />)}</PosterRow>
  </Section>;
}

/** New seasons of series you watched, and sequels of movies you watched, in two rows. A season you've seen
 *  can be marked so (it comes back when a later episode or season does); a sequel can be marked as watched. */
function NewSeasons({ tick }: { tick: number }) {
  const { go } = useNav();
  const lists = useLists();
  const [items, setItems] = useState<Returning[] | null>(null);
  const [busy, setBusy] = useState("");
  const load = useCallback(() => api<{ items: Returning[] }>("api/returning").then((r) => setItems(r.items), () => setItems([])), []);
  useEffect(() => { void load(); }, [tick, load]);
  if (!items) return null;
  // sequels you've marked as watched leave the row straight away (the lists are shared across the app)
  const series = items.filter((x) => x.type === "tv");
  const sequels = items.filter((x) => x.type === "movie" && !lists?.watched.has(`movie:${x.id}`));
  if (!series.length && !sequels.length) return null;
  const open = (x: Returning) => { openInSearch(x.type, x.id, x.name); go("search"); };
  const seen = async (x: Returning) => {
    setBusy(x.id);
    try { await api("api/returning/seen", { method: "POST", body: { id: Number(x.id), date: x.date } }); setItems((cur) => (cur ?? []).filter((y) => !(y.type === "tv" && y.id === x.id))); notify(`“${x.name}” marked as seen`); }
    catch (e) { notify((e as Error).message, true); } finally { setBusy(""); }
  };
  const when = (x: Returning) => x.reason === "soon" ? `from ${dateLabel(x.date)}` : `out ${dateLabel(x.date)}`;
  return <Section title={<span className="flex items-center gap-2"><CalendarClock className="size-4" />New seasons &amp; sequels</span>}
    description="New episodes of series you watched, and the next movie of a story you watched. Mark what you've already seen to take it off." contentClassName="flex flex-col gap-5">
    {series.length > 0 && <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2 text-sm font-medium"><Tv className="size-4 text-muted-foreground" />Series</div>
      <PosterRow>{series.map((x) => <Poster key={"tv" + x.id} item={x} onOpen={() => open(x)}
        sub={<span className="flex flex-col items-start gap-1">{x.season ? `Season ${x.season}` : "New episodes"} · {when(x)}
          <Button size="sm" variant="ghost" className="-ml-2 h-7 px-2" disabled={busy === x.id} onClick={() => void seen(x)}
            title="Seen it: hide until a later episode or season"><Eye />Seen</Button></span>} />)}</PosterRow>
    </div>}
    {sequels.length > 0 && <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2 text-sm font-medium"><Film className="size-4 text-muted-foreground" />Movies</div>
      <PosterRow>{sequels.map((x) => <Poster key={"movie" + x.id} item={x} onOpen={() => open(x)}
        sub={<span className="flex flex-col gap-1">{x.reason === "soon" ? `From ${dateLabel(x.date)}` : `Out ${dateLabel(x.date)}`}{x.after ? ` · after “${x.after}”` : ""}
          <span className="-ml-2 flex items-center"><TitleActions compact t={{ type: "movie", id: x.id, name: x.name, poster: x.poster, year: x.year }} /></span></span>} />)}</PosterRow>
    </div>}
  </Section>;
}

/** Rotten Tomatoes and IMDb (with your OMDb / MDBList key) plus TMDB, under a cinema poster. */
function CinemaRatings({ id, name, tmdb }: { id: string; name: string; tmdb: number | null }) {
  const ratings = useRatings("movie", id, name);
  return <RatingBadges ratings={ratings} tmdb={tmdb} tmdbUrl={`https://www.themoviedb.org/movie/${id}`} stacked />;
}

interface CinemaMovie { id: string; name: string; year: string; poster: string | null; rating: number | null; since: string | null; overview: string }

/** Movies that came out in cinemas in your home country in the last six weeks. Tap one to see where it streams. */
function NewInCinemas() {
  const { settings } = useData();
  const { go } = useNav();
  const [data, setData] = useState<{ country: string; movies: CinemaMovie[] } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { setData(null); api<{ country: string; movies: CinemaMovie[] }>("api/cinema").then(setData, () => setFailed(true)); }, [settings.homeCountry]);
  const lists = useLists();
  // films you've marked as watched leave the list (straight away: the lists are shared across the app)
  const shown = (data?.movies ?? []).filter((m) => !lists?.watched.has(`movie:${m.id}`));
  if (failed || (data && !data.movies.length)) return null;
  return <Section title={<span className="flex flex-wrap items-center gap-2"><Clapperboard className="size-4" /><span>New in cinemas in</span><span className="inline-flex items-center gap-2 whitespace-nowrap"><Flag code={settings.homeCountry} name={countryName(settings.homeCountry)} /><span>{countryName(settings.homeCountry)}</span></span></span>}
    description="Released in cinemas in the last six weeks, newest first (release dates from TMDB; check your local cinema for showtimes). Mark a film as watched to take it off this list, or add it to your watch list.">
    {!data ? <Loading text="Looking up cinema releases…" />
      : !shown.length ? <p className="text-sm text-muted-foreground">You've seen everything that's new in cinemas. Films you mark as watched leave this list.</p>
      : <PosterRow>{shown.map((m) => <Poster key={m.id} item={{ type: "movie", id: m.id, name: m.name, poster: m.poster, year: m.year }}
        sub={<span className="flex flex-col gap-1">{m.since ? `since ${dateText(m.since, false)}` : m.year}<CinemaRatings id={m.id} name={m.name} tmdb={m.rating} />
          <span className="-ml-2 flex items-center"><TitleActions compact t={{ type: "movie", id: m.id, name: m.name, poster: m.poster, year: m.year }} /></span></span>}
        onOpen={() => { openInSearch("movie", m.id, m.name); go("search"); }} />)}</PosterRow>}
  </Section>;
}
