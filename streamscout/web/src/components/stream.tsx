/** StreamScout building blocks on top of the shared kit: provider logos, country cells, TMDB credit. */
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { safeHref, safeSrc } from "@/lib/api";
import { countryName, flag } from "@/lib/countries";
import { cn } from "@/lib/utils";

export interface Provider { name: string; logo: string | null; link?: string | null; type: string; mine: boolean; english?: { audio: boolean; subs: boolean } | null }

export function initials(name: string) {
  const words = String(name || "?").replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/).filter(Boolean);
  return ((words[0] || "?")[0]! + (words.length > 1 ? words[1]![0]! : (words[0] || "")[1] || "")).toUpperCase();
}

function Logo({ p }: { p: Provider }) {
  const [failed, setFailed] = useState(false);
  const label = p.name + (p.type !== "flatrate" ? ` (${p.type})` : "") + (p.mine ? " · yours" : "");
  const src = safeSrc(p.logo);
  const inner = src && !failed
    ? <img src={src} alt={p.name} title={label} loading="lazy" onError={() => setFailed(true)} className={cn("size-8 rounded-lg object-cover shadow-border-xs", p.mine && "ring-2 ring-primary ring-offset-2 ring-offset-card")} />
    : <Badge variant={p.mine ? "default" : "outline"} title={label}>{p.name}</Badge>;
  const href = safeHref(p.link);
  return href ? <a href={href} target="_blank" rel="noopener noreferrer">{inner}</a> : inner;
}
export const Providers = ({ list }: { list: Provider[] }) => <div className="flex flex-col gap-2">{list.map((p) =>
  <div key={p.name + p.type} className="flex flex-wrap items-center gap-2"><Logo p={p} /><EnglishBadges english={p.english} /></div>)}</div>;

export const Country = ({ cc }: { cc: string }) => <span className="inline-flex items-center gap-2 whitespace-nowrap"><span aria-hidden>{flag(cc)}</span>{countryName(cc)}<span className="text-xs text-muted-foreground">{cc}</span></span>;

export const TmdbCredit = () => <p className="mt-8 text-center text-xs text-muted-foreground">
  This product uses the <a className="underline-offset-4 hover:underline" href="https://www.themoviedb.org" target="_blank" rel="noopener noreferrer">TMDB</a> API but is not endorsed or certified by TMDB.
  Streaming data by <a className="underline-offset-4 hover:underline" href="https://www.justwatch.com" target="_blank" rel="noopener noreferrer">JustWatch</a>.
</p>;

export interface Ratings { rottenTomatoes: number | null; rtUrl: string; imdb: number | null; imdbUrl: string }

/** Rotten Tomatoes score (opens Rotten Tomatoes; shown as a link even when OMDb has no score) and IMDb rating, as small pills. */
export function RatingBadges({ ratings, className }: { ratings: Ratings | null | undefined; className?: string }) {
  if (!ratings) return null;
  const rt = ratings.rottenTomatoes;
  const fresh = (rt ?? 0) >= 60;
  return <span className={cn("inline-flex flex-wrap items-center gap-1.5", className)}>
    <a href={safeHref(ratings.rtUrl)} target="_blank" rel="noopener noreferrer" title={rt === null ? "No Rotten Tomatoes score in OMDb: open Rotten Tomatoes" : "Open on Rotten Tomatoes"}
      className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums hover:underline",
        rt === null ? "bg-muted text-muted-foreground" : fresh ? "bg-negative/10 text-negative" : "bg-positive/10 text-positive")}>
      <span aria-hidden>{rt === null || fresh ? "🍅" : "🟢"}</span>{rt === null ? "Rotten Tomatoes" : `${rt}%`}<span className="sr-only"> on Rotten Tomatoes</span></a>
    {ratings.imdb !== null && <a href={safeHref(ratings.imdbUrl)} target="_blank" rel="noopener noreferrer" title="Open on IMDb"
      className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-600 tabular-nums hover:underline dark:text-amber-400">IMDb {ratings.imdb.toFixed(1)}</a>}
  </span>;
}

/** English audio / subtitles for one service in one country (from the Streaming Availability API). */
export function EnglishBadges({ english }: { english: { audio: boolean; subs: boolean } | null | undefined }) {
  if (!english) return null;
  return <span className="inline-flex flex-wrap gap-1">
    <Badge variant={english.audio ? "secondary" : "outline"} className={cn(!english.audio && "text-muted-foreground line-through")} title={english.audio ? "English audio" : "No English audio"}>EN audio</Badge>
    <Badge variant={english.subs ? "secondary" : "outline"} className={cn(!english.subs && "text-muted-foreground line-through")} title={english.subs ? "English subtitles" : "No English subtitles"}>EN subs</Badge>
  </span>;
}
