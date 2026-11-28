/** StreamScout building blocks on top of the shared kit: provider logos, country cells, TMDB credit. */
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { safeHref, safeSrc } from "@/lib/api";
import { countryName, flag } from "@/lib/countries";
import { cn } from "@/lib/utils";

export interface Provider { name: string; logo: string | null; link?: string | null; type: string; mine: boolean }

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
export const Providers = ({ list }: { list: Provider[] }) => <div className="flex flex-wrap items-center gap-2">{list.map((p) => <Logo key={p.name + p.type} p={p} />)}</div>;

export const Country = ({ cc }: { cc: string }) => <span className="inline-flex items-center gap-2 whitespace-nowrap"><span aria-hidden>{flag(cc)}</span>{countryName(cc)}<span className="text-xs text-muted-foreground">{cc}</span></span>;

export const TmdbCredit = () => <p className="mt-8 text-center text-xs text-muted-foreground">
  This product uses the <a className="underline-offset-4 hover:underline" href="https://www.themoviedb.org" target="_blank" rel="noopener noreferrer">TMDB</a> API but is not endorsed or certified by TMDB.
  Streaming data by <a className="underline-offset-4 hover:underline" href="https://www.justwatch.com" target="_blank" rel="noopener noreferrer">JustWatch</a>.
</p>;
