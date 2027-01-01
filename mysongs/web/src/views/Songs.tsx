/** Your songs, with the next gig on top. */
import { FileUp, ListMusic, Music, Plus, Search, Timer } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useAddRequest } from "@/components/kit/app-shell";
import { EmptyState, Loading, PageHeader } from "@/components/kit/blocks";
import { Cover, Hero, HeroCell } from "@/components/kit/cover";
import { SongForm } from "@/components/song-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { errorText } from "@/lib/api";
import { dateText, plural, t } from "@/lib/i18n";
import { FILE_TYPES, importFile } from "@/lib/import";
import { useNav } from "@/lib/router";
import { addSong, listSetlists, listSongs, today, type SetlistSummary, type SongSummary } from "@/lib/songs";
import { clock } from "@/lib/timing";
import { notify } from "@/lib/toast";

const plainText = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export const matches = (s: SongSummary, q: string) => plainText(`${s.title} ${s.artist} ${s.tags.join(" ")}`).includes(plainText(q.trim()));

export default function Songs() {
  const { go } = useNav();
  const [songs, setSongs] = useState<SongSummary[] | null>(null);
  const [gig, setGig] = useState<SetlistSummary | null>(null);
  const [q, setQ] = useState(""), [adding, setAdding] = useState(false), [busy, setBusy] = useState(false);
  const files = useRef<HTMLInputElement>(null);
  const load = () => listSongs().then(setSongs, (e) => { notify(errorText(e), true); setSongs([]); });
  useEffect(() => {
    void load();
    listSetlists().then((all) => setGig(all.filter((l) => l.date && l.date >= today()).sort((a, b) => a.date!.localeCompare(b.date!))[0] ?? null), () => {});
  }, []);
  useAddRequest(() => setAdding(true));

  const importAll = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true);
    let done = 0;
    const failed: string[] = [];
    // 200 at a time keeps one slip (a whole music folder) from filling the library
    for (const f of [...list].slice(0, 200)) try { const s = await importFile(f); await addSong({ ...s, note: "", tags: [], capo: 0, lpm: null }); done++; } catch { failed.push(f.name); }
    setBusy(false);
    if (done) notify(plural(done, "{n} song added", "{n} songs added"));
    if (failed.length) notify(t("Couldn't add: {files}", { files: failed.slice(0, 3).join(", ") + (failed.length > 3 ? "…" : "") }), true);
    void load();
  };
  const shown = songs?.filter((s) => matches(s, q)) ?? [];
  const buttons = <><Button variant="outline" disabled={busy} onClick={() => files.current?.click()}><FileUp />{t("Import")}</Button><Button onClick={() => setAdding(true)}><Plus />{t("Add a song")}</Button></>;

  return <>
    <input ref={files} type="file" multiple accept={FILE_TYPES} className="hidden" onChange={(e) => { void importAll(e.target.files); e.target.value = ""; }} />
    {gig && <div className="mb-6"><Hero cover={<Cover seed={gig.name} hue={265} icon={ListMusic} />} label={t("Next gig")} title={gig.name} translateTitle={false} onOpen={() => go(`setlist/${gig.id}`)}>
      <HeroCell label={<span translate="no">{t("Date")}</span>} value={dateText(gig.date, false)} /><HeroCell label={t("Songs")} value={gig.songs} /><HeroCell label={t("Total")} value={gig.totalMs ? clock(gig.totalMs) : "–"} /></Hero></div>}
    <PageHeader under={!!gig} title={t("Songs")} description={songs?.length ? plural(songs.length, "{n} song", "{n} songs") : undefined} action={!!songs?.length && buttons} />
    {!songs ? <Loading /> : !songs.length ? <EmptyState icon={Music} title={t("No songs yet")} action={buttons}>{t("Paste the lyrics of a song you sing, or import text, LRC and ChordPro files. Then teach the app its timing once, and the lyrics follow you.")}</EmptyState> : <>
      {songs.length > 6 && <div className="relative mb-4 max-w-sm"><Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Find a song…")} aria-label={t("Find a song…")} /></div>}
      {!shown.length ? <p className="py-6 text-center text-sm text-muted-foreground">{t("No song matches.")}</p>
        : <Card className="gap-0 divide-y overflow-hidden p-0">{shown.map((s) => <button key={s.id} type="button" onClick={() => go(`song/${s.id}`)} className="flex w-full items-center gap-4 px-4 py-3 text-left hover:bg-accent/60 sm:px-5">
          <span className="min-w-0 flex-1" translate="no"><span className="block truncate font-medium">{s.title}</span><span className="block truncate text-sm text-muted-foreground">{s.artist || "–"}</span></span>
          <span className="hidden min-w-0 shrink items-center gap-1.5 overflow-hidden md:flex" translate="no">{s.tags.slice(0, 3).map((x) => <Badge key={x} variant="secondary">{x}</Badge>)}</span>
          <span className="hidden w-12 shrink-0 text-sm text-muted-foreground sm:block" translate="no">{s.key}</span>
          <span className="flex w-5 shrink-0 justify-center" title={s.timed ? t("Timing taught") : undefined}>{s.timed && <Timer className="size-4 text-positive" aria-label={t("Timing taught")} />}</span>
          <span className="w-11 shrink-0 text-right text-sm text-muted-foreground tabular-nums">{s.durationMs ? clock(s.durationMs) : "–"}</span></button>)}</Card>}
    </>}
    {adding && <SongForm onClose={() => setAdding(false)} onSaved={(s) => { setAdding(false); go(`song/${s.id}`); }} />}
  </>;
}
