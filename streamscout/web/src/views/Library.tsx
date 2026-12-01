/** Watched list: every movie and series you marked as watched, plus your watch list. Search, filter by kind,
 *  open a title to see where it streams, or undo. */
import { Bookmark, Film, ListChecks, Search as SearchIcon, Tv, Undo2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { EmptyState, Loading, PageHeader, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TmdbCredit } from "@/components/stream";
import { api, safeSrc } from "@/lib/api";
import { dateText } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";
import { openInSearch } from "./Search";

interface Item { type: "movie" | "tv"; id: string; name: string; poster: string | null; year: string; ts: number }

export default function Library() {
  const { go } = useNav();
  const [data, setData] = useState<{ watched: Item[]; watchlist: Item[] } | null>(null);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<"all" | "movie" | "tv">("all");
  const load = () => api<{ watched: Item[]; watchlist: Item[] }>("api/library").then(setData, (e) => notify((e as Error).message, true));
  useEffect(() => { void load(); }, []);
  const filter = (list: Item[]) => list.filter((t) => (kind === "all" || t.type === kind) && (!q.trim() || t.name.toLowerCase().includes(q.trim().toLowerCase())));
  const watched = useMemo(() => filter(data?.watched ?? []), [data, q, kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const watchlist = useMemo(() => filter(data?.watchlist ?? []), [data, q, kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = (t: Item) => { openInSearch(t.type, t.id, t.name); go("search"); };
  const counts = { movie: (data?.watched ?? []).filter((t) => t.type === "movie").length, tv: (data?.watched ?? []).filter((t) => t.type === "tv").length };

  return <>
    <PageHeader title="Watched list" description={data ? `${counts.movie} movies and ${counts.tv} series watched.` : undefined} />
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1"><SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a title…" aria-label="Find a title" /></div>
        <div className="segmented" role="group" aria-label="Kind">
          {([["all", "All"], ["movie", "Movies"], ["tv", "Series"]] as const).map(([v, l]) => <button key={v} type="button" aria-pressed={kind === v} onClick={() => setKind(v)}>{l}</button>)}
        </div>
      </div>
      {!data ? <Section title="Watched"><Loading /></Section> : <>
        {watchlist.length > 0 && <Section title={<span className="flex items-center gap-2"><Bookmark className="size-4" />Watch list · {watchlist.length}</span>} description="Saved for later.">
          <Grid items={watchlist} onOpen={open} action={(t) => ({ label: "Remove from the watch list", icon: <X />, run: async () => { await api(`api/watchlist/${t.type}/${t.id}`, { method: "DELETE" }); notify("Removed from your watch list"); await load(); } })} />
        </Section>}
        <Section title={<span className="flex items-center gap-2"><ListChecks className="size-4" />Watched · {watched.length}</span>} description="Newest first. Watched titles aren't suggested again.">
          {watched.length ? <Grid items={watched} onOpen={open} sub={(t) => dateText(new Date(t.ts).toISOString().slice(0, 10))}
            action={(t) => ({ label: "Not watched after all", icon: <Undo2 />, run: async () => { await api(`api/feedback/${t.type}/${t.id}`, { method: "DELETE" }); notify(`“${t.name}” is no longer marked as watched`); await load(); } })} />
            : <EmptyState icon={ListChecks} title={q || kind !== "all" ? "Nothing matches" : "Nothing watched yet"}>Mark a movie or series as watched on Home or in Search and it shows up here.</EmptyState>}
        </Section>
      </>}
    </div>
    <TmdbCredit />
  </>;
}

function Grid({ items, onOpen, sub, action }: { items: Item[]; onOpen: (t: Item) => void; sub?: (t: Item) => string; action: (t: Item) => { label: string; icon: React.ReactNode; run: () => Promise<void> } }) {
  return <div className="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-4">{items.map((t) => {
    const src = safeSrc(t.poster), a = action(t);
    return <div key={t.type + t.id} className="group relative flex flex-col gap-1.5">
      <button type="button" onClick={() => onOpen(t)} className="flex flex-col gap-1.5 text-left">
        {src ? <img src={src} alt="" loading="lazy" className="aspect-[2/3] w-full rounded-lg object-cover shadow-border-xs" />
          : <div className="flex aspect-[2/3] w-full items-center justify-center rounded-lg bg-muted">{t.type === "movie" ? <Film className="size-6 text-muted-foreground" /> : <Tv className="size-6 text-muted-foreground" />}</div>}
        <span className="line-clamp-2 text-sm leading-tight font-medium" translate="no">{t.name}</span>
      </button>
      <span className="text-xs text-muted-foreground">{t.type === "movie" ? "Movie" : "Series"}{t.year ? ` · ${t.year}` : ""}{sub ? ` · ${sub(t)}` : ""}</span>
      <Button size="icon" variant="secondary" className="absolute top-1.5 right-1.5 size-7 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100" title={a.label} aria-label={a.label}
        onClick={() => void a.run().catch((e) => notify((e as Error).message, true))}>{a.icon}</Button>
    </div>;
  })}</div>;
}
