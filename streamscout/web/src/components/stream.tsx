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

export interface Ratings { rottenTomatoes: number | null; rtAudience?: number | null; rtUrl: string; imdb: number | null; imdbUrl: string; sources?: string[] }

/** IMDb's mark: black "IMDb" on its yellow, so the score is recognisable at a glance. */
export const ImdbLogo = ({ className }: { className?: string }) => <svg viewBox="0 0 64 32" role="img" aria-label="IMDb" className={cn("h-4 w-8 shrink-0", className)}>
  <rect width="64" height="32" rx="4" fill="#F5C518" />
  <text x="32" y="22.5" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontWeight="900" fontSize="17" letterSpacing="-0.5" fill="#000">IMDb</text>
</svg>;
/** Tomato (fresh, 60% or more) or green splat (rotten), as Rotten Tomatoes shows its critics score. */
const Tomato = ({ rotten }: { rotten: boolean }) => rotten
  ? <svg viewBox="0 0 24 24" aria-hidden className="size-4 shrink-0"><path fill="#0AC855" d="M12 3c1.2 2.3 2.6 2.8 4.6 1.6-.4 2.2.4 3.4 2.9 3.6-1.6 1.6-1.7 3 0 4.6-2.4.4-3.1 1.7-2.3 3.9-2.1-1-3.5-.4-4.2 1.9-.9-2.1-2.3-2.7-4.4-1.6.6-2.3-.2-3.6-2.6-3.9 1.7-1.6 1.6-3 0-4.6 2.4-.2 3.2-1.5 2.6-3.6 2 1.1 3.4.5 3.4-1.9Z" /></svg>
  : <svg viewBox="0 0 24 24" aria-hidden className="size-4 shrink-0"><circle cx="12" cy="14" r="8" fill="#FA320A" /><path fill="#00912D" d="M12 6.5c-1.6-2.3-4-2.7-5.5-1.8 1.7.2 3 1 3.6 2.2-1.8-.4-3.4.3-4.1 1.5 2-.5 3.9-.2 6 .9 2.1-1.1 4-1.4 6-.9-.7-1.2-2.3-1.9-4.1-1.5.6-1.2 1.9-2 3.6-2.2C15.9 3.8 13.6 4.2 12 6.5Z" /></svg>;
const pill = "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums hover:underline";

/** Rotten Tomatoes critics (and audience) score, opening Rotten Tomatoes, and the IMDb rating, opening IMDb. */
export function RatingBadges({ ratings, className }: { ratings: Ratings | null | undefined; className?: string }) {
  if (!ratings) return null;
  const rt = ratings.rottenTomatoes, aud = ratings.rtAudience ?? null;
  const rtHref = safeHref(ratings.rtUrl);
  return <span className={cn("inline-flex flex-wrap items-center gap-1.5", className)}>
    <a href={rtHref} target="_blank" rel="noopener noreferrer" title={rt === null ? "No Rotten Tomatoes score found: open Rotten Tomatoes" : "Tomatometer (critics) on Rotten Tomatoes"}
      className={cn(pill, "bg-muted text-foreground", rt === null && "text-muted-foreground")}>
      <Tomato rotten={rt !== null && rt < 60} />{rt === null ? "Rotten Tomatoes" : `${rt}%`}<span className="sr-only"> Tomatometer on Rotten Tomatoes</span></a>
    {aud !== null && <a href={rtHref} target="_blank" rel="noopener noreferrer" title="Popcornmeter (audience) on Rotten Tomatoes" className={cn(pill, "bg-muted text-foreground")}>
      <span aria-hidden>🍿</span>{aud}%<span className="sr-only"> audience score on Rotten Tomatoes</span></a>}
    {ratings.imdb !== null && <a href={safeHref(ratings.imdbUrl)} target="_blank" rel="noopener noreferrer" title="Open on IMDb" className={cn(pill, "bg-muted text-foreground")}>
      <ImdbLogo />{ratings.imdb.toFixed(1)}<span className="text-muted-foreground">/10</span></a>}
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
