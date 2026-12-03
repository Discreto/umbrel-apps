/** StreamScout building blocks on top of the shared kit: provider logos, country cells, TMDB credit. */
import { Flag } from "@/components/kit/flag";
import { useEffect, useState, type ReactNode } from "react";
import { BookmarkCheck, BookmarkPlus, Captions, CaptionsOff, CircleCheck, Eye, Loader2, Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { notify } from "@/lib/toast";
import { t } from "@/lib/i18n";
import { Badge } from "@/components/ui/badge";
import { api, safeHref, safeSrc } from "@/lib/api";
import { countryName } from "@/lib/countries";
import { useData } from "@/lib/data";
import { cn } from "@/lib/utils";

export interface Provider { name: string; logo: string | null; link?: string | null; type: string; mine: boolean; english?: { audio: boolean; subs: boolean } | null }

export function initials(name: string) {
  const words = String(name || "?").replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/).filter(Boolean);
  return ((words[0] || "?")[0]! + (words.length > 1 ? words[1]![0]! : (words[0] || "")[1] || "")).toUpperCase();
}

/**
 * A streaming service's logo, the same everywhere: TMDB's logo (looked up by name when the caller has none),
 * else its initials on a tile of the same size. size: "sm" 20px (lists), "md" 28px (results), "lg" 36px (headings).
 */
export function ServiceLogo({ name, logo, size = "md", mine = false, title, className }: { name: string; logo?: string | null; size?: "sm" | "md" | "lg"; mine?: boolean; title?: string; className?: string }) {
  const { logoFor } = useData();
  const [failed, setFailed] = useState(false);
  const src = safeSrc(logo || logoFor(name));
  const box = cn("inline-flex shrink-0 items-center justify-center overflow-hidden rounded-md shadow-border-xs", size === "sm" ? "size-5 text-[8px]" : size === "lg" ? "size-9 rounded-lg text-xs" : "size-7 text-[10px]",
    mine && "ring-2 ring-primary ring-offset-1 ring-offset-card", className);
  return src && !failed
    ? <img src={src} alt={name} title={title ?? name} loading="lazy" onError={() => setFailed(true)} className={cn(box, "object-cover")} />
    : <span className={cn(box, "bg-muted font-semibold text-muted-foreground")} title={title ?? name} role="img" aria-label={name}>{initials(name)}</span>;
}

function Logo({ p }: { p: Provider }) {
  const label = p.name + (p.type !== "flatrate" ? ` (${p.type})` : "") + (p.mine ? " · yours" : "");
  const inner = <ServiceLogo name={p.name} logo={p.logo} mine={p.mine} title={label} />;
  const href = safeHref(p.link);
  return href ? <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex">{inner}</a> : inner;
}
/** Many logos on one line: small tiles that wrap; English audio and subtitles show as two small icons under each service. */
export const Providers = ({ list, reserve = false }: { list: Provider[]; reserve?: boolean }) => <div className="flex flex-wrap items-start gap-2">{list.map((p) =>
  <span key={p.name + p.type} className="inline-flex flex-col items-center gap-1"><Logo p={p} />
    {/* reserve: English was looked up for this title, so a service without an answer keeps the same height */}
    {p.english ? <EnglishBadges english={p.english} /> : reserve ? <span className="h-3.5" aria-hidden /> : null}</span>)}</div>;

export const Country = ({ cc }: { cc: string }) => <span className="inline-flex items-center gap-2 whitespace-nowrap"><Flag code={cc} name={countryName(cc)} />{countryName(cc)}</span>;

export const TmdbCredit = () => <p className="mt-8 text-center text-xs text-muted-foreground">
  This product uses the <a className="underline-offset-4 hover:underline" href="https://www.themoviedb.org" target="_blank" rel="noopener noreferrer">TMDB</a> API but is not endorsed or certified by TMDB.
  Streaming data by <a className="underline-offset-4 hover:underline" href="https://www.justwatch.com" target="_blank" rel="noopener noreferrer">JustWatch</a>.
</p>;

export interface Ratings { rottenTomatoes: number | null; rtAudience?: number | null; rtUrl: string; imdb: number | null; imdbUrl: string; sources?: string[] }

/** IMDb's mark: black "IMDb" on its yellow, so the score is recognisable at a glance. */
export const ImdbLogo = ({ className }: { className?: string }) => <svg viewBox="0 0 64 32" role="img" aria-label="IMDb" className={cn("h-4 w-8 shrink-0", className)}>
  <rect width="64" height="32" rx="4" fill="#F5C518" />
  <text x="32" y="22.5" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontWeight="900" fontSize="17" letterSpacing="-0.5" fill="#000">IMDb</text>
</svg>;
/** Rotten Tomatoes' marks, drawn to read at 16 px: a red tomato with green leaves (fresh, 60% or more), a green
 *  splat (rotten) and a striped popcorn bucket (the audience score). */
const Tomato = ({ rotten }: { rotten: boolean }) => rotten
  ? <svg viewBox="0 0 24 24" aria-hidden className="size-4 shrink-0"><path fill="#0AC855" d="M12 1.8l1.7 4.4 4-2.6-1 4.6 4.8.1-3.7 3.2 3.9 2.8-4.8.7 1.5 4.6-4.2-2.5L12 21.6l-2.2-4.5-4.2 2.5 1.5-4.6-4.8-.7 3.9-2.8-3.7-3.2 4.8-.1-1-4.6 4 2.6Z" /></svg>
  : <svg viewBox="0 0 24 24" aria-hidden className="size-4 shrink-0"><ellipse cx="12" cy="14.2" rx="9.4" ry="8.3" fill="#FA320A" /><path fill="#00912D" d="M12 8.4c-1.3-1.5-3.6-2.3-6.2-1.7 1.6.3 2.9 1 3.7 2-1.6-.1-3 .4-3.9 1.3 2-.3 4.2 0 6.4.9 2.2-.9 4.4-1.2 6.4-.9-.9-.9-2.3-1.4-3.9-1.3.8-1 2.1-1.7 3.7-2-2.6-.6-4.9.2-6.2 1.7Z" /><path fill="#00912D" d="M11.3 3.2h1.4l-.2 5.4h-1Z" /></svg>;
const Popcorn = () => <svg viewBox="0 0 24 24" aria-hidden className="size-4 shrink-0">
  <circle cx="8" cy="7.6" r="3" fill="#FFD34E" /><circle cx="12" cy="5.6" r="3.3" fill="#FFE07A" /><circle cx="16" cy="7.6" r="3" fill="#FFD34E" />
  <path fill="#FA320A" d="M4.6 9.2h14.8l-2 13H6.6Z" /><path fill="#fff" d="M8.4 9.2h1.9l.5 13H9.3Zm5.3 0h1.9l-1.4 13h-1Z" /></svg>;
const pill = "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums hover:underline";

/** TMDB's mark (its blue-green gradient), next to TMDB's user score. */
export const TmdbLogo = ({ className }: { className?: string }) => <svg viewBox="0 0 64 32" role="img" aria-label="TMDB" className={cn("h-4 w-8 shrink-0", className)}>
  <defs><linearGradient id="tmdb-g" x1="0" x2="1"><stop offset="0" stopColor="#90CEA1" /><stop offset=".56" stopColor="#3CBEC9" /><stop offset="1" stopColor="#00B3E5" /></linearGradient></defs>
  <rect width="64" height="32" rx="4" fill="#0D253F" />
  <text x="32" y="22" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontWeight="900" fontSize="16" fill="url(#tmdb-g)">TMDB</text>
</svg>;

/**
 * Every score with its own logo, the same on every screen: TMDB (users), Rotten Tomatoes critics (and audience)
 * opening the title's Rotten Tomatoes page, and IMDb opening IMDb. A missing score shows "–".
 */
export function RatingBadges({ ratings, tmdb, tmdbUrl, className, stacked = false }: { ratings?: Ratings | null; tmdb?: number | null; tmdbUrl?: string; className?: string; stacked?: boolean }) {
  if (!ratings && tmdb === undefined && !stacked) return null;
  // stacked (under a poster): one score per line, always the same four in the same order, so cards line up
  const show = Boolean(ratings) || stacked;
  // in a stack every icon gets the logos' width, so the numbers line up; a missing score's icon is greyed
  const slot = (icon: ReactNode, missing = false) => <span className={cn("inline-flex shrink-0 justify-center", stacked && "w-8", missing && "opacity-40 grayscale")}>{icon}</span>;
  const rt = ratings ? ratings.rottenTomatoes : null, aud = ratings?.rtAudience ?? null;
  const rtHref = ratings ? safeHref(ratings.rtUrl) : undefined;
  const Pill = ({ href, title, children }: { href?: string; title: string; children: ReactNode }) => href
    ? <a href={href} target="_blank" rel="noopener noreferrer" title={title} className={cn(pill, "bg-muted text-foreground")}>{children}</a>
    : <span title={title} className={cn(pill, "bg-muted text-foreground hover:no-underline")}>{children}</span>;
  return <span className={cn(stacked ? "flex flex-col items-start gap-1" : "inline-flex flex-wrap items-center gap-1.5", className)}>
    {tmdb !== undefined && <Pill href={tmdbUrl ? safeHref(tmdbUrl) : undefined} title="TMDB user score"><TmdbLogo />{tmdb === null ? "–" : tmdb.toFixed(1)}</Pill>}
    {show && <Pill href={rtHref} title={rt === null ? "No Rotten Tomatoes score" : "Tomatometer (critics) on Rotten Tomatoes"}>
      {slot(<Tomato rotten={rt !== null && rt < 60} />, rt === null)}{rt === null ? "–" : `${rt}%`}<span className="sr-only"> Tomatometer on Rotten Tomatoes</span></Pill>}
    {show && <Pill href={rtHref} title={aud === null ? "No Rotten Tomatoes audience score" : "Popcornmeter (audience) on Rotten Tomatoes"}>{slot(<Popcorn />, aud === null)}{aud === null ? "–" : `${aud}%`}<span className="sr-only"> audience score on Rotten Tomatoes</span></Pill>}
    {show && <Pill href={ratings ? safeHref(ratings.imdbUrl) : undefined} title="IMDb rating"><ImdbLogo />{!ratings || ratings.imdb === null ? "–" : <>{ratings.imdb.toFixed(1)}<span className="text-muted-foreground">/10</span></>}</Pill>}
  </span>;
}

export interface TitleRef { type: "movie" | "tv"; id: string; name: string; poster?: string | null; year?: string; genres?: number[] }

/** Which titles are on your lists, shared by every screen and refreshed when a list changes. */
let lists: { watched: Set<string>; watchlist: Set<string> } | null = null;
let loading: Promise<void> | null = null;
const subscribers = new Set<() => void>();
const keyOf = (t: { type: string; id: string }) => `${t.type}:${t.id}`;
export function reloadLists(): Promise<void> {
  loading = api<{ watched: { type: string; id: string }[]; watchlist: { type: string; id: string }[] }>("api/library").then((r) => {
    lists = { watched: new Set(r.watched.map(keyOf)), watchlist: new Set(r.watchlist.map(keyOf)) };
    subscribers.forEach((f) => f());
  }, () => undefined);
  return loading;
}
export function useLists() {
  const [, tick] = useState(0);
  useEffect(() => {
    const f = () => tick((n) => n + 1);
    subscribers.add(f);
    if (!lists && !loading) void reloadLists();
    return () => { subscribers.delete(f); };
  }, []);
  return lists;
}

/**
 * "Watched" and "Watch list" for one title, the same on Home, Search and the lists. Each button shows
 * whether the title is already there (filled, coloured) and takes it off again when pressed. Marking a
 * title on your watch list as watched moves it to Watched.
 */
export function TitleActions({ t, onChanged, size = "sm", compact = false }: { t: TitleRef; onChanged?: () => void; size?: "sm" | "default"; compact?: boolean }) {
  const [busy, setBusy] = useState("");
  const l = useLists();
  const watched = !!l?.watched.has(keyOf(t)), listed = !!l?.watchlist.has(keyOf(t));
  const body = { type: t.type, id: t.id, name: t.name, poster: t.poster ?? "", year: t.year ?? "", genres: t.genres ?? [] };
  const run = async (what: string, fn: () => Promise<unknown>, done: string) => {
    setBusy(what);
    try { await fn(); notify(done); await reloadLists(); onChanged?.(); } catch (e) { notify((e as Error).message, true); } finally { setBusy(""); }
  };
  return <>
    {watched
      ? <Button size={size} variant="ghost" disabled={busy !== ""} className="text-positive hover:text-positive" title="Watched · press to undo" aria-pressed
        onClick={() => void run("w", () => api(`api/feedback/${t.type}/${t.id}`, { method: "DELETE" }), `“${t.name}” is no longer marked as watched`)}>
        {busy === "w" ? <Loader2 className="animate-spin" /> : <CircleCheck className="fill-positive/15" />}{compact ? null : "Watched"}</Button>
      : <Button size={size} variant="ghost" disabled={busy !== ""} title={listed ? "Watched it: move from the watch list to Watched" : "Mark as watched"} aria-pressed={false}
        onClick={() => void run("w", () => api("api/feedback", { method: "POST", body: { ...body, kind: "watched" } }), listed ? `“${t.name}” moved to Watched` : `Marked “${t.name}” as watched`)}>
        {busy === "w" ? <Loader2 className="animate-spin" /> : <Eye />}{compact ? null : "Mark watched"}</Button>}
    {!watched && (listed
      ? <Button size={size} variant="ghost" disabled={busy !== ""} className="text-sky-700 hover:text-sky-700 dark:text-sky-400" title="On your watch list · press to remove" aria-pressed
        onClick={() => void run("l", () => api(`api/watchlist/${t.type}/${t.id}`, { method: "DELETE" }), `Removed “${t.name}” from your watch list`)}>
        {busy === "l" ? <Loader2 className="animate-spin" /> : <BookmarkCheck className="fill-sky-500/20" />}{compact ? null : "On watch list"}</Button>
      : <Button size={size} variant="ghost" disabled={busy !== ""} title="Add to your watch list" aria-pressed={false}
        onClick={() => void run("l", () => api("api/watchlist", { method: "POST", body }), `“${t.name}” is on your watch list`)}>
        {busy === "l" ? <Loader2 className="animate-spin" /> : <BookmarkPlus />}{compact ? null : "Watch list"}</Button>)}
  </>;
}

/** English audio / subtitles for one service in one country (from the Streaming Availability API): a speaker and a
 *  captions icon, green when it has them, crossed out and grey when it doesn't. */
export function EnglishBadges({ english }: { english: { audio: boolean; subs: boolean } | null | undefined }) {
  if (!english) return null;
  const on = "text-positive", off = "text-muted-foreground/60";
  return <span className="inline-flex items-center gap-1">
    <span title={t(english.audio ? "English audio" : "No English audio")} aria-label={t(english.audio ? "English audio" : "No English audio")} role="img" className={english.audio ? on : off}>{english.audio ? <Volume2 className="size-3.5" /> : <VolumeX className="size-3.5" />}</span>
    <span title={t(english.subs ? "English subtitles" : "No English subtitles")} aria-label={t(english.subs ? "English subtitles" : "No English subtitles")} role="img" className={english.subs ? on : off}>{english.subs ? <Captions className="size-3.5" /> : <CaptionsOff className="size-3.5" />}</span>
  </span>;
}
/** The English filter on a title's page: which services count. */
export type EnglishFilter = "any" | "audio" | "subs" | "either";
export const englishOk = (p: Provider, f: EnglishFilter) => f === "any" || (!!p.english && (f === "audio" ? p.english.audio : f === "subs" ? p.english.subs : p.english.audio || p.english.subs));
