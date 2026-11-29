/** Search: find a series or movie, then every season, home country first, otherwise every country that
 *  streams it, and whether your VPN goes there. Filters sit right above the table. */
import { Check, ChevronRight, Clapperboard, KeyRound, Loader2, Search as SearchIcon, Sparkles, X } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { CheckRow, EmptyState, ErrorText, Field, Loading, Notice, PageHeader, Section, tableBox, tableHead } from "@/components/kit/blocks";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Country, Providers, RatingBadges, TmdbCredit, type Provider, type Ratings } from "@/components/stream";
import { api, safeSrc, TEST_PAGE } from "@/lib/api";
import { countryName, dateLabel, flag } from "@/lib/countries";
import { useData } from "@/lib/data";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

interface Result { id: string; type: "tv" | "movie"; name: string; year?: string; overview?: string; poster?: string | null }
interface Elsewhere { country: string; providers: Provider[]; mine: boolean }
interface Season { season: number | null; airDate?: string; status: "home" | "elsewhere" | "unaired" | "nowhere"; home?: { country: string; providers: Provider[] }; elsewhere: Elsewhere[] }
interface Report {
  name: string; year?: string; type: "tv" | "movie"; poster?: string | null; status?: string | null; nextEpisode?: { season: number; date: string } | null; homeCountry: string;
  warning?: string; seasons: Season[]; ratings?: Ratings | null; englishChecked?: boolean; extraWarnings?: string[]; homeAny?: boolean;
}

/** Kept while you move between screens (in memory only). */
const memory: { query: string; results: Result[] | null; report: Report | null; countries: string; onlyMine: boolean; pending: { type: string; id: string; name: string } | null } =
  { query: "", results: null, report: null, countries: "vpn", onlyMine: false, pending: null };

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
    try { setReport(await api<Report>(`api/title/${r.type}/${encodeURIComponent(r.id)}`)); } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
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
    <PageHeader title="Search" description={`Every season, home country first. Otherwise every country that streams it, and whether ${vpn ? vpn.name : "a VPN"} can take you there.`} />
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
        : report ? <ReportView report={report} />
        : results ? <ResultList results={results} onOpen={open} />
        : <Section title="Find a series or movie"><EmptyState icon={Clapperboard} title="Type a title above">StreamScout checks {countryName(settings.homeCountry)} first, season by season, then every other country.</EmptyState></Section>}
    </div>
    <TmdbCredit />
  </>;
}

function ResultList({ results, onOpen }: { results: Result[]; onOpen: (r: Result) => void }) {
  if (!results.length) return <Section title="Results"><EmptyState icon={SearchIcon} title="Nothing found">Try another spelling, or the original title.</EmptyState></Section>;
  return <Section title="Results" description={`${results.length} match${results.length === 1 ? "" : "es"}. Pick one to see where it streams.`} contentClassName="-mx-2 flex flex-col">
    {results.map((r) => { const src = safeSrc(r.poster); return <button key={r.type + r.id} type="button" onClick={() => onOpen(r)} className="flex items-center gap-4 rounded-lg px-2 py-2.5 text-left hover:bg-accent/60">
      {src ? <img src={src} alt="" loading="lazy" className="h-16 w-11 shrink-0 rounded-md object-cover shadow-border-xs" /> : <div className="h-16 w-11 shrink-0 rounded-md bg-muted" />}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{r.name}</span>{r.year && <span className="text-sm text-muted-foreground">{r.year}</span>}<Badge variant="secondary">{r.type === "movie" ? "Movie" : "Series"}</Badge></div>
        {r.overview && <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{r.overview}</p>}
      </div>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
    </button>; })}
  </Section>;
}

function ReportView({ report: r }: { report: Report }) {
  const { settings, vpns, vpn, save } = useData();
  const [countries, setCountries] = useState(memory.countries);
  const [onlyMine, setOnlyMine] = useState(memory.onlyMine);
  useEffect(() => { memory.countries = countries; memory.onlyMine = onlyMine; }, [countries, onlyMine]);
  // If your home country streams any season, other countries aren't listed at all.
  const homeOnly = Boolean(r.homeAny);
  // Dropdown choices come from this title's own data, so every option gives at least one row.
  const elsewhere = r.seasons.filter((s) => s.status === "elsewhere").flatMap((s) => s.elsewhere);
  const seenCc = [...new Set(elsewhere.map((x) => x.country))].sort((a, b) => countryName(a).localeCompare(countryName(b)));
  const cc = /^[A-Z]{2}$/.test(countries) && !seenCc.includes(countries) ? "vpn" : countries;

  const rows = useMemo(() => r.seasons.map((s) => {
    const label = s.season === null ? "Movie" : s.season === 0 ? "Specials" : `Season ${s.season}`;
    if (s.status !== "elsewhere") return { s, label, list: [] as (Elsewhere & { vpn: boolean })[] };
    let list = s.elsewhere.map((x) => ({ ...x, vpn: Boolean(vpn?.covers(x.country)) }))
      .sort((a, b) => Number(b.mine) - Number(a.mine) || Number(b.vpn) - Number(a.vpn) || a.country.localeCompare(b.country));
    if (cc === "vpn" && vpn) list = list.filter((x) => x.vpn);
    else if (/^[A-Z]{2}$/.test(cc)) list = list.filter((x) => x.country === cc);
    if (onlyMine) list = list.map((x) => ({ ...x, providers: x.providers.filter((p) => p.mine) })).filter((x) => x.providers.length);
    return { s, label, list };
  }), [r, vpn, cc, onlyMine]);

  const poster = safeSrc(r.poster);

  return <>
    <Card className="gap-0 py-5"><CardContent className="flex gap-4">
      {poster && <img src={poster} alt="" className="h-28 w-20 shrink-0 rounded-md object-cover shadow-border-xs" />}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2 text-base font-medium">{r.name}{r.year && <span className="font-normal text-muted-foreground">{r.year}</span>}</div>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"><Badge variant="secondary">{r.type === "movie" ? "Movie" : "Series"}</Badge>{r.status}{r.nextEpisode && <> · Next: season {r.nextEpisode.season}, {dateLabel(r.nextEpisode.date)}</>}</div>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {r.ratings ? <RatingBadges ratings={r.ratings} /> : !settings.hasOmdbKey ? <span>Add an OMDb key in Settings to see Rotten Tomatoes and IMDb scores.</span> : <span>OMDb has no scores for this title.</span>}
          {r.ratings && r.ratings.rottenTomatoes === null && <span className="text-xs">OMDb has no Rotten Tomatoes score for this title; tap to look it up.</span>}
          {!settings.hasSaKey && <span>Add a Streaming Availability key in Settings to see English audio and subtitles.</span>}
        </div>
      </div>
    </CardContent></Card>
    {r.warning && <Notice tone="warn">{r.warning}</Notice>}
    {r.extraWarnings && r.extraWarnings.length > 0 && <Notice tone="warn">{r.extraWarnings.join(" ")}</Notice>}
    <Section title="Where to watch" description={homeOnly
      ? <>{flag(r.homeCountry)} {countryName(r.homeCountry)} streams this, so other countries aren't listed.</>
      : <>Home country: {flag(r.homeCountry)} {countryName(r.homeCountry)}. Your subscriptions are outlined and listed first.</>}>
      <div className="mb-4 flex flex-wrap items-end gap-4">
        {!homeOnly && <div className="grid flex-1 gap-4 sm:grid-cols-2">
        <Field label="VPN"><NativeSelect value={settings.vpnProvider} onChange={async (e) => {
          try { const s = await save({ vpnProvider: e.target.value }); notify(`VPN set to ${s.vpnProvider === "none" ? "none" : (vpns.vpns.find((v) => v.id === s.vpnProvider)?.name ?? "My VPN")}`); }
          catch (err) { notify((err as Error).message, true); }
        }}>
          {vpns.vpns.map((v) => <NativeSelectOption key={v.id} value={v.id}>{v.name}</NativeSelectOption>)}
          {vpns.special.map((v) => <NativeSelectOption key={v.id} value={v.id}>{v.name}</NativeSelectOption>)}
        </NativeSelect></Field>
        <Field label="Country"><NativeSelect value={cc} onChange={(e) => setCountries(e.target.value)}>
          <NativeSelectOption value="vpn">{vpn ? `Countries ${vpn.name} covers` : "Countries my VPN covers"}</NativeSelectOption>
          <NativeSelectOption value="all">All countries</NativeSelectOption>
          {seenCc.map((c) => <NativeSelectOption key={c} value={c}>{flag(c)} {countryName(c)}</NativeSelectOption>)}
        </NativeSelect></Field>
        </div>}
        <CheckRow label="Only my subscriptions" className="pb-2"><Checkbox checked={onlyMine} onCheckedChange={(v) => setOnlyMine(v === true)} /></CheckRow>
      </div>
      <div className={tableBox}><Table>
        <TableHeader className={tableHead}><TableRow><TableHead>{r.type === "movie" ? "Type" : "Season"}</TableHead><TableHead>Platform</TableHead><TableHead>Country</TableHead><TableHead>{vpn ? vpn.name : "VPN"}</TableHead></TableRow></TableHeader>
        <TableBody>{rows.flatMap(({ s, label, list }, si) => {
          const first = cn("align-top", si > 0 && "border-t-2");
          const plain = (text: string) => [<TableRow key={label}><TableCell className={cn(first, "font-medium")}>{label}</TableCell><TableCell colSpan={3} className="text-muted-foreground">{text}</TableCell></TableRow>];
          if (s.status === "home" && s.home) {
            const shown = onlyMine ? s.home.providers.filter((p) => p.mine) : s.home.providers;
            if (!shown.length) return plain(`In ${countryName(r.homeCountry)}, but not on your subscriptions.`);
            return [<TableRow key={label} className="bg-positive/[0.04]">
            <TableCell className={cn(first, "font-medium")}>{label}</TableCell><TableCell><Providers list={shown} /></TableCell>
            <TableCell><Country cc={s.home.country} /></TableCell><TableCell><Badge className="bg-positive/10 text-positive">Home · no VPN needed</Badge></TableCell></TableRow>];
          }
          if (homeOnly && (s.status === "elsewhere" || s.status === "nowhere")) return plain(`Not streaming in ${countryName(r.homeCountry)}.`);
          if (s.status === "unaired") return plain(s.season === null ? "Not released yet" : `Not aired yet${s.airDate ? ` (${dateLabel(s.airDate)})` : ""}`);
          if (s.status === "nowhere") return plain("Not on any subscription service right now");
          if (!list.length) return plain(`Not in ${countryName(r.homeCountry)}. ${s.elsewhere.length} other countr${s.elsewhere.length === 1 ? "y" : "ies"}, none matching your filters.`);
          return list.map((x, i) => <TableRow key={label + x.country}>
            <TableCell className={cn(i === 0 && first, "font-medium", i > 0 && "text-transparent")}>{label}</TableCell>
            <TableCell><Providers list={x.providers} /></TableCell><TableCell><Country cc={x.country} /></TableCell>
            <TableCell>{!vpn ? <span className="text-muted-foreground">–</span>
              : x.vpn ? <Badge variant="secondary"><Check />{x.mine ? "Covered · yours" : "Covered"}</Badge>
              : <Badge variant="outline" className="text-muted-foreground"><X />Not covered</Badge>}</TableCell>
          </TableRow>);
        })}</TableBody>
      </Table></div>
    </Section>
  </>;
}

/** First step after creating the account: connect TMDB (the data source). */
export function Connect() {
  const { save, reload } = useData();
  const [key, setKey] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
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
