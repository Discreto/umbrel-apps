/** Search: find a series or movie, then every season, home country first, otherwise every country that
 *  streams it, and whether your VPN goes there. Filters sit right above the table. */
import { Flag } from "@/components/kit/flag";
import { ChevronRight, Clapperboard, ExternalLink, KeyRound, Loader2, Search as SearchIcon, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { myKeysUrl } from "@/components/kit/apis";
import { CheckRow, EmptyState, ErrorText, Field, Loading, Notice, PageHeader, Section, tableBox, tableHead } from "@/components/kit/blocks";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Country, englishOk, Providers, RatingBadges, TitleActions, TmdbCredit, type EnglishFilter, type Provider, type Ratings } from "@/components/stream";
import { t } from "@/lib/i18n";
import { AlertButton } from "@/components/alerts";
import { SearchSelect } from "@/components/kit/multi-select";
import { api, safeSrc, TEST_PAGE } from "@/lib/api";
import { countryName, countryOptions, dateLabel } from "@/lib/countries";
import { useAuth } from "@/lib/auth";
import { useData } from "@/lib/data";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

interface Result { id: string; type: "tv" | "movie"; name: string; year?: string; overview?: string; poster?: string | null }
interface Elsewhere { country: string; providers: Provider[]; mine: boolean }
interface Season { season: number | null; airDate?: string; status: "home" | "elsewhere" | "unaired" | "nowhere"; home?: { country: string; providers: Provider[] }; elsewhere?: Elsewhere[] }
interface Report {
  id?: string; name: string; year?: string; type: "tv" | "movie"; poster?: string | null; status?: string | null; nextEpisode?: { season: number; date: string } | null; homeCountry: string;
  warning?: string; seasons: Season[]; ratings?: Ratings | null; englishChecked?: boolean; extraWarnings?: string[]; homeAny?: boolean;
  cinema?: { status: "now" | "soon"; date: string; country: string } | null;
}

/** Kept while you move between screens (in memory only). */
const memory: { query: string; results: Result[] | null; report: Report | null; countries: string; onlyMine: boolean; english: EnglishFilter; pending: { type: string; id: string; name: string } | null } =
  { query: "", results: null, report: null, countries: "vpn", onlyMine: false, english: "any", pending: null };

/** Opens a title's where-to-watch report the next time Search is shown (used by Home). */
export function openInSearch(type: string, id: string, name: string) { memory.pending = { type, id, name }; memory.query = name; memory.results = null; memory.report = null; }

export default function Search() {
  const { settings } = useData();
  if (!settings.hasTmdbKey) return <Connect />;
  return <Finder />;
}

function Finder() {
  const { settings, vpn } = useData();
  const [q, setQ] = useState(memory.query);
  const [results, setResults] = useState(memory.results);
  const [report, setReport] = useState(memory.report);
  const [busy, setBusy] = useState<"" | "search" | "title">("");
  const [error, setError] = useState("");
  useEffect(() => { Object.assign(memory, { results, report }); }, [results, report]);
  useEffect(() => { const p = memory.pending; if (p) { memory.pending = null; void open({ type: p.type as Result["type"], id: p.id, name: p.name }); } }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const open = async (r: Result) => {
    setBusy("title"); setError(""); setResults(null);
    try { setReport({ ...(await api<Report>(`api/title/${r.type}/${encodeURIComponent(r.id)}`)), id: r.id }); } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  };
  const search = async (e: FormEvent) => {
    e.preventDefault();
    const text = q.trim(); if (!text) return;
    memory.query = text; setReport(null); setError(""); setBusy("search");
    try {
      const r = await api<{ results: Result[] }>("api/search?q=" + encodeURIComponent(text));
      if (r.results.length === 1) { setBusy(""); return open(r.results[0]!); }
      setResults(r.results);
    } catch (e) { setError((e as Error).message); } finally { setBusy((b) => (b === "search" ? "" : b)); }
  };

  return <>
    <PageHeader title="Search" description={`Every season, home country first. Otherwise the countries ${vpn ? vpn.name : "a VPN"} can take you to.`} />
    <div className="flex flex-col gap-4">
      {TEST_PAGE && settings.demo && <Notice title="Demo data">The titles and where they stream are made up. Try “lighthouse”, “circuit”, “atlas” or “kitchen”. Add a real TMDB key in Settings for real data.</Notice>}
      <form role="search" onSubmit={search} className="flex gap-2">
        <div className="relative flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a series or movie…" aria-label="Search" autoComplete="off" autoFocus className="pl-9" maxLength={100} />
        </div>
        <Button type="submit" disabled={busy !== ""}>{busy === "search" ? <Loader2 className="animate-spin" /> : <SearchIcon />}Search</Button>
      </form>
      <ErrorText msg={error} />
      {busy === "title" ? <Section title="Checking every country…"><Loading text="This takes a few seconds the first time." /></Section>
        : report ? <ReportView report={report} onReopen={() => report.id && void open({ type: report.type, id: report.id, name: report.name })} />
        : results ? <ResultList results={results} onOpen={open} />
        : <Section title="Find a series or movie"><EmptyState icon={Clapperboard} title="Type a title above">StreamScout checks {countryName(settings.homeCountry)} first, season by season, then every other country.</EmptyState></Section>}
    </div>
    <TmdbCredit />
  </>;
}

function ResultList({ results, onOpen }: { results: Result[]; onOpen: (r: Result) => void }) {
  if (!results.length) return <Section title="Results"><EmptyState icon={SearchIcon} title="Nothing found">Try another spelling, or the original title.</EmptyState></Section>;
  return <Section title="Results" description={`${results.length} match${results.length === 1 ? "" : "es"}. Pick one to see where it streams.`} contentClassName="-mx-2 flex flex-col">
    {results.map((r) => { const src = safeSrc(r.poster); return <div key={r.type + r.id} className="flex items-center gap-2 rounded-lg px-2 py-2.5 hover:bg-accent/60">
      <button type="button" onClick={() => onOpen(r)} className="flex min-w-0 flex-1 items-center gap-4 text-left">
        {src ? <img src={src} alt="" loading="lazy" className="h-16 w-11 shrink-0 rounded-md object-cover shadow-border-xs" /> : <div className="h-16 w-11 shrink-0 rounded-md bg-muted" />}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><span className="font-medium" translate="no">{r.name}</span>{r.year && <span className="text-sm text-muted-foreground">{r.year}</span>}<Badge variant="secondary">{r.type === "movie" ? "Movie" : "Series"}</Badge></div>
          {r.overview && <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{r.overview}</p>}
        </div>
      </button>
      <span className="flex shrink-0 items-center"><TitleActions t={{ type: r.type, id: r.id, name: r.name, poster: r.poster, year: r.year }} compact /></span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
    </div>; })}
  </Section>;
}

function ReportView({ report: r, onReopen }: { report: Report; onReopen: () => void }) {
  const { settings, vpns, vpn, save } = useData();
  const [countries, setCountries] = useState(memory.countries);
  const [onlyMine, setOnlyMine] = useState(memory.onlyMine);
  const [english, setEnglish] = useState<EnglishFilter>(memory.english);
  useEffect(() => { memory.countries = countries; memory.onlyMine = onlyMine; memory.english = english; }, [countries, onlyMine, english]);
  // English audio/subtitles come from the Streaming Availability key; without it the filter has nothing to go on
  const eng: EnglishFilter = settings.hasSaKey && r.englishChecked ? english : "any";
  const reserve = Boolean(r.englishChecked);
  const keep = (p: Provider) => (!onlyMine || p.mine) && englishOk(p, eng);
  // A season your home country streams shows that (plus your subscriptions abroad); every other season lists the countries your VPN reaches.
  const elsewhere = r.seasons.filter((s) => s.status === "elsewhere" || s.status === "home").flatMap((s) => s.elsewhere ?? []);
  const reach = (c: string) => Boolean(vpn?.covers(c));
  // Dropdown choices come from this title's own data, so every option gives at least one row.
  const seenCc = [...new Set(elsewhere.map((x) => x.country))].sort((a, b) => countryName(a).localeCompare(countryName(b)));
  const choices = vpn && countries !== "all" ? seenCc.filter(reach) : seenCc;
  let cc = countries;
  if (/^[A-Z]{2}$/.test(cc) && !seenCc.includes(cc)) cc = "vpn";
  if (cc === "vpn" && !vpn) cc = "all";

  const rows = useMemo(() => r.seasons.map((s) => {
    const label = s.season === null ? "Movie" : s.season === 0 ? "Specials" : `Season ${s.season}`;
    // a season streaming at home also lists your subscriptions that have it only abroad (any VPN country choice)
    if (s.status === "home") {
      let extra = (s.elsewhere ?? []).map((x) => ({ ...x, vpn: Boolean(vpn?.covers(x.country)) }));
      if (/^[A-Z]{2}$/.test(cc)) extra = extra.filter((x) => x.country === cc);
      return { s, label, list: extra.map((x) => ({ ...x, providers: x.providers.filter(keep) })).filter((x) => x.providers.length) };
    }
    if (s.status !== "elsewhere") return { s, label, list: [] as (Elsewhere & { vpn: boolean })[] };
    let list = (s.elsewhere ?? []).map((x) => ({ ...x, vpn: Boolean(vpn?.covers(x.country)) }))
      .sort((a, b) => Number(b.mine) - Number(a.mine) || Number(b.vpn) - Number(a.vpn) || a.country.localeCompare(b.country));
    if (cc === "vpn") list = list.filter((x) => x.vpn);
    else if (/^[A-Z]{2}$/.test(cc)) list = list.filter((x) => x.country === cc);
    if (onlyMine || eng !== "any") list = list.map((x) => ({ ...x, providers: x.providers.filter(keep) })).filter((x) => x.providers.length);
    return { s, label, list };
  }), [r, vpn, cc, onlyMine, eng]);

  const poster = safeSrc(r.poster);
  // "Tell me when it streams": a movie that streams nowhere yet; for a series, the first season that doesn't
  // stream anywhere yet, or else the next one
  const streams = (s: Season) => s.status === "home" || s.status === "elsewhere";
  const waiting = r.seasons.filter((s) => s.season !== 0).find((s) => !streams(s));
  const lastSeason = Math.max(0, ...r.seasons.map((s) => s.season ?? 0), r.nextEpisode?.season ?? 0);
  // a series that has ended or was cancelled gets no new seasons: no bell
  const finished = r.type === "tv" && /^(ended|canceled|cancelled)$/i.test(r.status ?? "");
  const alertFor = finished ? null : r.type === "movie"
    ? (waiting ? { season: null, label: t("Tell me when it streams") } : null)
    : waiting && waiting.season !== null ? { season: waiting.season, label: t("Tell me when season {n} streams", { n: waiting.season }) }
    : lastSeason < 199 ? { season: lastSeason + 1, label: t("Tell me when season {n} streams", { n: lastSeason + 1 }) } : null;
  const scoreHint = !settings.hasMdblistKey && !settings.hasOmdbKey ? "Add an MDBList key in Settings to see Rotten Tomatoes and IMDb scores."
    : r.ratings && r.ratings.rottenTomatoes === null ? (settings.hasMdblistKey ? "No Rotten Tomatoes score found; tap to look it up." : "OMDb has no Rotten Tomatoes score for this title. An MDBList key (Settings) finds many more.")
    : !r.ratings ? "No scores found for this title." : "";

  return <>
    <Card className="gap-0 py-5"><CardContent className="flex gap-4">
      {poster && <img src={poster} alt="" className="h-28 w-20 shrink-0 rounded-md object-cover shadow-border-xs" />}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex flex-wrap items-center gap-2 text-base font-medium"><span translate="no">{r.name}</span>{r.year && <span className="font-normal text-muted-foreground">{r.year}</span>}</div>
          {r.id && <span className="flex flex-wrap gap-1"><TitleActions t={{ type: r.type, id: r.id, name: r.name, poster: r.poster, year: r.year }} />
            {!TEST_PAGE && alertFor && <AlertButton type={r.type} id={r.id} season={alertFor.season} name={r.name} label={alertFor.label} />}</span>}</div>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"><Badge variant="secondary">{r.type === "movie" ? "Movie" : "Series"}</Badge>{r.status}{r.nextEpisode && <> · Next: season {r.nextEpisode.season}, {dateLabel(r.nextEpisode.date)}</>}</div>
        {r.cinema && <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge className={r.cinema.status === "now" ? "bg-positive/10 text-positive" : "bg-primary/10 text-primary"}><Clapperboard />{r.cinema.status === "now" ? "In cinemas" : "Coming to cinemas"}</Badge>
          <span className="text-muted-foreground"><Flag code={r.cinema.country} name={countryName(r.cinema.country)} className="mr-1.5 align-[-2px]" />{countryName(r.cinema.country)}, {r.cinema.status === "now" ? "since" : "from"} {dateLabel(r.cinema.date)} (release date from TMDB; check your local cinema for showtimes)</span>
        </div>}
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <RatingBadges ratings={r.ratings} />
          {scoreHint && <span className="text-xs">{scoreHint}</span>}
          {!settings.hasSaKey && <span className="text-xs">Add a Streaming Availability key in Settings to see English audio and subtitles.</span>}
        </div>
      </div>
    </CardContent></Card>
    {r.warning && <Notice tone="warn">{r.warning}</Notice>}
    {r.extraWarnings && r.extraWarnings.length > 0 && <Notice tone="warn">{r.extraWarnings.join(" ")}</Notice>}
    <Section title="Where to watch" description={<>Seasons <Flag code={r.homeCountry} name={countryName(r.homeCountry)} className="mx-0.5 align-[-2px]" /> {countryName(r.homeCountry)} streams show those services, plus your subscriptions that have it only abroad. For the others: the countries {vpn ? vpn.name : "a VPN"} can take you to. Your subscriptions are outlined and listed first.</>}>
      <div className="mb-4 flex flex-col gap-3">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="You're in"><SearchSelect id="sr-home" options={countryOptions()} value={[settings.homeCountry]} searchPlaceholder="Find a country…" onChange={async (v) => {
            const cc = v[v.length - 1]; if (!cc || cc === settings.homeCountry) return;
            try { await save({ homeCountry: cc }); notify(`Home country: ${countryName(cc)}`); onReopen(); } catch (err) { notify((err as Error).message, true); }
          }} /></Field>
          <Field label="My VPN"><NativeSelect value={settings.vpnProvider} onChange={async (e) => {
            try { const s = await save({ vpnProvider: e.target.value }); if (s.vpnProvider !== "none" && countries === "all") setCountries("vpn"); notify(`VPN set to ${s.vpnProvider === "none" ? "none" : (vpns.vpns.find((v) => v.id === s.vpnProvider)?.name ?? "My VPN")}`); }
            catch (err) { notify((err as Error).message, true); }
          }}>
            {vpns.vpns.map((v) => <NativeSelectOption key={v.id} value={v.id}>{v.name}</NativeSelectOption>)}
            {vpns.special.map((v) => <NativeSelectOption key={v.id} value={v.id}>{v.name}</NativeSelectOption>)}
          </NativeSelect></Field>
          <Field label="Countries"><NativeSelect value={cc} onChange={(e) => setCountries(e.target.value)}>
            {vpn && <NativeSelectOption value="vpn">{t("Every country {x} reaches", { x: vpn.name })}</NativeSelectOption>}
            <NativeSelectOption value="all">{vpn ? t("All countries, also without the VPN") : t("All countries")}</NativeSelectOption>
            {choices.map((c) => <NativeSelectOption key={c} value={c}>{vpn && !reach(c) ? t("{x} (not on {y})", { x: countryName(c), y: vpn.name }) : countryName(c)}</NativeSelectOption>)}
          </NativeSelect></Field>
          <Field label="English"><NativeSelect value={eng} disabled={!settings.hasSaKey || !r.englishChecked} onChange={(e) => setEnglish(e.target.value as EnglishFilter)}
            title={!settings.hasSaKey ? t("Add a Streaming Availability key in Settings to see English audio and subtitles.") : undefined}>
            <NativeSelectOption value="any">Any audio and subtitles</NativeSelectOption>
            <NativeSelectOption value="either">English audio or subtitles</NativeSelectOption>
            <NativeSelectOption value="audio">English audio</NativeSelectOption>
            <NativeSelectOption value="subs">English subtitles</NativeSelectOption>
          </NativeSelect></Field>
        </div>
        <CheckRow label="Only my subscriptions"><Checkbox checked={onlyMine} onCheckedChange={(v) => setOnlyMine(v === true)} /></CheckRow>
      </div>
      {settings.vpnProvider === "custom" && <div className="mb-4 max-w-xl"><Field label="Countries in my VPN">
        <SearchSelect id="sr-vpn-custom" multiple options={countryOptions()} value={settings.customVpnCountries} searchPlaceholder="Find a country…"
          onChange={async (v) => { try { await save({ customVpnCountries: v }); } catch (err) { notify((err as Error).message, true); } }}
          summary={(c) => (c.length ? `${c.length} countr${c.length === 1 ? "y" : "ies"}: ${c.slice(0, 6).map(countryName).join(", ")}${c.length > 6 ? " …" : ""}` : "Pick the countries your VPN has servers in")} /></Field></div>}
      <div className={tableBox}><Table>
        <TableHeader className={tableHead}><TableRow><TableHead>{r.type === "movie" ? "Type" : "Season"}</TableHead><TableHead>Platform</TableHead><TableHead>Country</TableHead></TableRow></TableHeader>
        <TableBody>{rows.flatMap(({ s, label, list }, si) => {
          const first = cn("align-top", si > 0 && "border-t-2");
          const plain = (text: string) => [<TableRow key={label}><TableCell className={cn(first, "font-medium")}>{label}</TableCell><TableCell colSpan={2} className="text-muted-foreground">{text}</TableCell></TableRow>];
          // countries with exactly the same services (and English) share one row, listed under each other;
          // withLabel false: rows under a home row (your subscriptions abroad), the season is named already
          const groupRows = (withLabel: boolean) => {
            const groups: { key: string; providers: Provider[]; vpn: boolean; countries: string[] }[] = [];
            for (const x of list) {
              const key = `${x.vpn}|` + x.providers.map((p) => `${p.name}/${p.type}/${p.english ? `${+p.english.audio}${+p.english.subs}` : "-"}`).join(",");
              const g = groups.find((y) => y.key === key);
              if (g) g.countries.push(x.country); else groups.push({ key, providers: x.providers, vpn: x.vpn, countries: [x.country] });
            }
            return groups.map((g, i) => <TableRow key={label + g.countries[0]} className={cn(vpn && !g.vpn && "text-muted-foreground")}>
              <TableCell className={cn(i === 0 && withLabel ? first : "align-top", "font-medium")}>{i === 0 && <div className="flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1">{withLabel && label}
                <Badge className="bg-amber-500/15 font-normal whitespace-nowrap text-amber-700 dark:text-amber-400">{vpn ? t("VPN needed") : t("Not in {x}", { x: countryName(r.homeCountry) })}</Badge></div>}</TableCell>
              <TableCell className="align-top"><Providers list={g.providers} reserve={reserve} /></TableCell>
              <TableCell className="align-top"><div className="flex flex-col">{g.countries.map((c) => <div key={c} className="flex min-h-7 flex-wrap items-center gap-x-2"><Country cc={c} />
                {vpn && !g.vpn && <span className="text-xs">{t("not on {x}", { x: vpn.name })}</span>}</div>)}</div></TableCell>
            </TableRow>);
          };
          if (s.status === "home" && s.home) {
            const shown = s.home.providers.filter(keep);
            if (!shown.length) return [...plain(eng !== "any" && s.home.providers.some((p) => !onlyMine || p.mine)
              ? t("In {x}, but not with the English you picked.", { x: countryName(r.homeCountry) }) : `In ${countryName(r.homeCountry)}, but not on your subscriptions.`), ...groupRows(false)];
            return [<TableRow key={label} className="bg-positive/[0.04]">
            <TableCell className={cn(first, "font-medium")}><div className="flex min-h-7 items-center">{label}</div></TableCell><TableCell className="align-top"><Providers list={shown} reserve={reserve} /></TableCell>
            <TableCell className="align-top"><div className="flex min-h-7 items-center"><Country cc={s.home.country} /></div></TableCell></TableRow>, ...groupRows(false)];
          }
          if (s.status === "unaired") return plain(s.season === null ? "Not released yet" : `Not aired yet${s.airDate ? ` (${dateLabel(s.airDate)})` : ""}`);
          if (s.status === "nowhere") return plain("Not on any subscription service right now");
          const total = s.elsewhere?.length ?? 0;
          if (!list.length) return plain(cc === "vpn" && vpn
            ? `Not in ${countryName(r.homeCountry)}, and none of the ${total} countr${total === 1 ? "y" : "ies"} streaming it ${onlyMine ? "on your subscriptions " : ""}is on ${vpn.name}. Pick "All countries" to see them.`
            : `Not in ${countryName(r.homeCountry)}. ${total} other countr${total === 1 ? "y" : "ies"}, none matching your filters.`);
          return groupRows(true);
        })}</TableBody>
      </Table></div>
    </Section>
  </>;
}

/** First step after creating the account: connect TMDB (the data source). */
export function Connect() {
  const { settings, save, reload } = useData();
  const [key, setKey] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // the key is the same for everyone: only an admin can add it
  if (!useAuth().isAdmin) return <>
    <PageHeader title="Connect TMDB" description="StreamScout gets its streaming data from TMDB (powered by JustWatch)." />
    <Section title={<><KeyRound className="size-4" />Waiting for the TMDB key</>} className="max-w-2xl">
      <p className="text-sm text-muted-foreground">An admin of this app needs to add the TMDB key in Settings first. Once they have, StreamScout works for everyone.</p>
    </Section>
  </>;
  const url = myKeysUrl(settings.myKeys);
  if (settings.myKeys?.managed) return <>
    <PageHeader title="Connect TMDB" description="StreamScout gets its streaming data from TMDB (powered by JustWatch)." />
    <Section title={<><KeyRound className="size-4" />{t("Add your TMDB key in MyKeys")}</>} className="max-w-2xl">
      <p className="text-sm text-muted-foreground">{t("Your keys are in MyKeys. Add the TMDB key there, or confirm the one StreamScout already had, then check again.")}</p>
      <ErrorText msg={error} />
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        {url && <Button variant="outline" asChild><a href={url} target="_blank" rel="noopener noreferrer"><ExternalLink />{t("Open MyKeys")}</a></Button>}
        <Button disabled={busy} onClick={async () => {
          setBusy(true); setError("");
          try { const r = await api<{ apis: { tmdb: { keySet: boolean } } }>("api/settings/apis"); if (r.apis.tmdb.keySet) await reload(); else setError(t("MyKeys has no TMDB key for StreamScout yet.")); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
        }}>{t("Check again")}</Button>
      </div>
    </Section>
    <TmdbCredit />
  </>;
  return <>
    <PageHeader title="Connect TMDB" description="StreamScout gets its streaming data from TMDB (powered by JustWatch)." />
    <Section title={<><KeyRound className="size-4" />Your TMDB key</>} className="max-w-2xl"
      description="Paste your TMDB API Read Access Token or API key, from themoviedb.org → Settings → API. It is stored encrypted and never shown again.">
      <form className="flex flex-col gap-4" onSubmit={async (e) => {
        e.preventDefault(); setError("");
        if (!key.trim()) return setError("Paste your TMDB key first.");
        setBusy(true);
        try { await save({ tmdbKey: key }); } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
      }}>
        <Field label="TMDB token or API key"><Input type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} autoFocus /></Field>
        <ErrorText msg={error} />
        <div className="flex flex-wrap justify-end gap-2">
          {TEST_PAGE && <Button type="button" variant="outline" id="cn-demo" onClick={async () => {
            try { await api("api/demo", { method: "POST", body: {} }); memory.results = null; memory.report = null; await reload(); } catch (err) { setError((err as Error).message); }
          }}><Sparkles />Try demo data (no key)</Button>}
          <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : null}{busy ? "Checking key with TMDB…" : "Save and continue"}</Button>
        </div>
      </form>
    </Section>
    <TmdbCredit />
  </>;
}
