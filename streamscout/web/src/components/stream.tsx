/** StreamScout building blocks on top of the shared kit: provider logos, country cells, TMDB credit. */
import { Flag } from "@/components/kit/flag";
import { useState, type ReactNode } from "react";
import { BookmarkPlus, Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { notify } from "@/lib/toast";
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
/** Many logos on one line: small tiles that wrap; English audio/subtitles badges sit right after their service. */
export const Providers = ({ list }: { list: Provider[] }) => <div className="flex flex-wrap items-center gap-1.5">{list.map((p) =>
  <span key={p.name + p.type} className="inline-flex items-center gap-1"><Logo p={p} /><EnglishBadges english={p.english} /></span>)}</div>;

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
/** Tomato (fresh, 60% or more) or green splat (rotten), as Rotten Tomatoes shows its critics score. */
const Tomato = ({ rotten }: { rotten: boolean }) => rotten
  ? <svg viewBox="0 0 24 24" aria-hidden className="size-4 shrink-0"><path fill="#0AC855" d="M12 3c1.2 2.3 2.6 2.8 4.6 1.6-.4 2.2.4 3.4 2.9 3.6-1.6 1.6-1.7 3 0 4.6-2.4.4-3.1 1.7-2.3 3.9-2.1-1-3.5-.4-4.2 1.9-.9-2.1-2.3-2.7-4.4-1.6.6-2.3-.2-3.6-2.6-3.9 1.7-1.6 1.6-3 0-4.6 2.4-.2 3.2-1.5 2.6-3.6 2 1.1 3.4.5 3.4-1.9Z" /></svg>
  : <svg viewBox="0 0 24 24" aria-hidden className="size-4 shrink-0"><circle cx="12" cy="14" r="8" fill="#FA320A" /><path fill="#00912D" d="M12 6.5c-1.6-2.3-4-2.7-5.5-1.8 1.7.2 3 1 3.6 2.2-1.8-.4-3.4.3-4.1 1.5 2-.5 3.9-.2 6 .9 2.1-1.1 4-1.4 6-.9-.7-1.2-2.3-1.9-4.1-1.5.6-1.2 1.9-2 3.6-2.2C15.9 3.8 13.6 4.2 12 6.5Z" /></svg>;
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
export function RatingBadges({ ratings, tmdb, tmdbUrl, className }: { ratings?: Ratings | null; tmdb?: number | null; tmdbUrl?: string; className?: string }) {
  if (!ratings && tmdb === undefined) return null;
  const rt = ratings ? ratings.rottenTomatoes : null, aud = ratings?.rtAudience ?? null;
  const rtHref = ratings ? safeHref(ratings.rtUrl) : undefined;
  const Pill = ({ href, title, children }: { href?: string; title: string; children: ReactNode }) => href
    ? <a href={href} target="_blank" rel="noopener noreferrer" title={title} className={cn(pill, "bg-muted text-foreground")}>{children}</a>
    : <span title={title} className={cn(pill, "bg-muted text-foreground hover:no-underline")}>{children}</span>;
  return <span className={cn("inline-flex flex-wrap items-center gap-1.5", className)}>
    {tmdb !== undefined && <Pill href={tmdbUrl ? safeHref(tmdbUrl) : undefined} title="TMDB user score"><TmdbLogo />{tmdb === null ? "–" : tmdb.toFixed(1)}</Pill>}
    {ratings && <Pill href={rtHref} title={rt === null ? "No Rotten Tomatoes score" : "Tomatometer (critics) on Rotten Tomatoes"}>
      <Tomato rotten={rt !== null && rt < 60} />{rt === null ? "–" : `${rt}%`}<span className="sr-only"> Tomatometer on Rotten Tomatoes</span></Pill>}
    {aud !== null && <Pill href={rtHref} title="Popcornmeter (audience) on Rotten Tomatoes"><span aria-hidden>🍿</span>{aud}%<span className="sr-only"> audience score on Rotten Tomatoes</span></Pill>}
    {ratings && <Pill href={safeHref(ratings.imdbUrl)} title="IMDb rating"><ImdbLogo />{ratings.imdb === null ? "–" : <>{ratings.imdb.toFixed(1)}<span className="text-muted-foreground">/10</span></>}</Pill>}
  </span>;
}

export interface TitleRef { type: "movie" | "tv"; id: string; name: string; poster?: string | null; year?: string; genres?: number[] }
/** "Watched" and "Watch list" for one title, the same on Home, Search and the lists. */
export function TitleActions({ t, onChanged, size = "sm", compact = false }: { t: TitleRef; onChanged?: () => void; size?: "sm" | "default"; compact?: boolean }) {
  const [busy, setBusy] = useState("");
  const body = { type: t.type, id: t.id, name: t.name, poster: t.poster ?? "", year: t.year ?? "", genres: t.genres ?? [] };
  const run = async (what: string, fn: () => Promise<unknown>, done: string) => {
    setBusy(what);
    try { await fn(); notify(done); onChanged?.(); } catch (e) { notify((e as Error).message, true); } finally { setBusy(""); }
  };
  return <>
    <Button size={size} variant="ghost" disabled={busy !== ""} title="Mark as watched" onClick={() => void run("w", () => api("api/feedback", { method: "POST", body: { ...body, kind: "watched" } }), `Marked “${t.name}” as watched`)}>
      {busy === "w" ? <Loader2 className="animate-spin" /> : <Check />}{compact ? null : "Watched"}</Button>
    <Button size={size} variant="ghost" disabled={busy !== ""} title="Add to your watch list" onClick={() => void run("l", () => api("api/watchlist", { method: "POST", body }), `“${t.name}” is on your watch list`)}>
      {busy === "l" ? <Loader2 className="animate-spin" /> : <BookmarkPlus />}{compact ? null : "Watch list"}</Button>
  </>;
}

/** English audio / subtitles for one service in one country (from the Streaming Availability API). */
export function EnglishBadges({ english }: { english: { audio: boolean; subs: boolean } | null | undefined }) {
  if (!english) return null;
  return <span className="inline-flex flex-wrap gap-1">
    <Badge variant={english.audio ? "secondary" : "outline"} className={cn(!english.audio && "text-muted-foreground line-through")} title={english.audio ? "English audio" : "No English audio"}>EN audio</Badge>
    <Badge variant={english.subs ? "secondary" : "outline"} className={cn(!english.subs && "text-muted-foreground line-through")} title={english.subs ? "English subtitles" : "No English subtitles"}>EN subs</Badge>
  </span>;
}
