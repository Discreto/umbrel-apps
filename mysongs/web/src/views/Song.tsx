/** One song: its words, how they follow the music, and the way to the stage. */
import { FileText, ListMusic, Music2, Pencil, Play, StickyNote, Timer } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { parseLyrics } from "@shared/lyrics";
import { ConfirmButton, Loading, Notice, PageHeader, Section } from "@/components/kit/blocks";
import { ChordsSection } from "@/components/chords-section";
import { LyricsText } from "@/components/lyrics";
import { SongFileSection } from "@/components/song-file-section";
import { SongForm } from "@/components/song-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { errorText } from "@/lib/api";
import { useCrumbs } from "@/lib/crumbs";
import { plural, t } from "@/lib/i18n";
import { forInstrument, namesIn } from "@/lib/instruments";
import { useNav } from "@/lib/router";
import { getSong, inputOf, saveSong, saveTiming, type Song } from "@/lib/songs";
import { useStageSettings } from "@/lib/stage-settings";
import { clock, type Mode } from "@/lib/timing";
import { notify } from "@/lib/toast";

export default function SongView({ id }: { id: string }) {
  const { go } = useNav();
  const [song, setSong] = useState<Song | null>(null);
  const [setlists, setSetlists] = useState<{ id: string; name: string }[]>([]);
  const [missing, setMissing] = useState(false), [editing, setEditing] = useState(false), [chords, setChords] = useState(false), [times, setTimes] = useState(false);
  const [look, setLook] = useStageSettings();
  useCrumbs(song ? [{ label: <span translate="no">{song.title}</span> }] : undefined, [song?.title]);
  useEffect(() => { getSong(id).then((r) => { setSong(r.song); setSetlists(r.setlists); }, () => setMissing(true)); }, [id]);
  const items = useMemo(() => (song ? parseLyrics(song.lyrics) : []), [song]);
  const shown = useMemo(() => forInstrument(items, look.instrument, song?.capo ?? 0), [items, look.instrument, song?.capo]);

  if (missing) return <Notice tone="warn" title={t("This song isn't here")} action={<Button size="sm" variant="outline" onClick={() => go("songs")}>{t("Back to songs")}</Button>}>{t("It may have been deleted.")}</Notice>;
  if (!song) return <Loading />;
  const hasChords = namesIn(items).length > 0;
  const taught = song.timings.filter((x) => x !== null).length;
  const mode: Mode = song.mode === "learned" && !taught ? "steady" : song.mode;
  const setMode = async (m: Mode) => { try { setSong(await saveSong(song.id, { ...inputOf(song), mode: m })); } catch (e) { notify(errorText(e), true); } };
  const forget = async () => { try { setSong(await saveTiming(song.id, [], song.durationMs)); setTimes(false); notify(t("Timing removed")); } catch (e) { notify(errorText(e), true); } };

  return <>
    <PageHeader title={<span className="block break-words" translate="no">{song.title}</span>} description={song.artist ? <span translate="no">{song.artist}</span> : undefined}
      action={<><Button variant="outline" onClick={() => setEditing(true)}><Pencil />{t("Edit")}</Button><Button disabled={!song.lines} onClick={() => go(`sing/${song.id}`)}><Play />{t("Sing")}</Button></>} />
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Section className="order-2 lg:order-1" title={<><FileText className="size-4" />{t("Lyrics")}</>} action={<>
        {hasChords && <Button size="sm" variant={chords ? "default" : "outline"} aria-pressed={chords} onClick={() => setChords(!chords)}>{t("Chords")}</Button>}
        {taught > 0 && <Button size="sm" variant={times ? "default" : "outline"} aria-pressed={times} onClick={() => setTimes(!times)}>{t("Times")}</Button>}</>}>
        {items.length ? <LyricsText items={shown} chords={chords} starts={times ? song.timings : undefined} /> : <p className="text-sm text-muted-foreground">{t("No lyrics yet. Add them with Edit.")}</p>}
      </Section>
      <div className="order-1 flex min-w-0 flex-col gap-4 lg:order-2">
        <Section title={<><Timer className="size-4" />{t("Timing")}</>} contentClassName="flex flex-col items-start gap-4">
          <div className="segmented" role="group" aria-label={t("Lyrics follow")}>
            {taught > 0 && <button type="button" aria-pressed={mode === "learned"} onClick={() => void setMode("learned")}>{t("My timing")}</button>}
            <button type="button" aria-pressed={mode === "steady"} onClick={() => void setMode("steady")}>{t("Steady")}</button>
            <button type="button" aria-pressed={mode === "hand"} onClick={() => void setMode("hand")}>{t("By hand")}</button></div>
          <p className="text-sm text-muted-foreground">{mode === "learned" ? (taught < song.lines ? t("{n1} of {n2} lines have a time. The others are filled in between them.", { n1: taught, n2: song.lines }) : t("The lyrics follow the timing you taught, and count down the breaks."))
            : mode === "hand" ? t("You tap or press the pedal for each line.")
            : song.lpm ? t("{n} lines per minute.", { n: song.lpm }) : song.durationMs ? t("The lines are spread over the song's length ({x}). Teach the timing to follow the song exactly.", { x: clock(song.durationMs) })
            : t("Without a length, the lines go by at 15 per minute. Add the length with Edit, or teach the timing.")}</p>
          <div className="flex flex-wrap gap-2"><Button variant={taught ? "outline" : "default"} disabled={!song.lines} onClick={() => go(`teach/${song.id}`)}><Timer />{taught ? t("Teach or correct") : t("Teach the timing")}</Button>
            {taught > 0 && <ConfirmButton size="default" onConfirm={() => void forget()}>{t("Remove timing")}</ConfirmButton>}</div>
        </Section>
        <SongFileSection song={song} onChange={setSong} />
        <ChordsSection song={song} items={items} instrument={look.instrument} onInstrument={(instrument) => { setLook({ instrument }); setChords(true); }} onChange={setSong} />
        {song.note && <Section title={<><StickyNote className="size-4" />{t("Notes to yourself")}</>}><p className="text-sm whitespace-pre-line" translate="no">{song.note}</p></Section>}
        <Section title={<><Music2 className="size-4" />{t("Details")}</>} contentClassName="flex flex-col gap-4">
          <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4 lg:grid-cols-2">{([[t("Length"), song.durationMs ? clock(song.durationMs) : "–"], [t("Key"), song.key || "–"], [t("Tempo"), song.bpm ? `${song.bpm} bpm` : "–"], [t("Sung lines"), song.lines]] as const).map(([k, v]) =>
            <div key={k}><dt className="text-muted-foreground">{k}</dt><dd className="font-medium tabular-nums" translate="no">{v}</dd></div>)}</dl>
          {song.tags.length > 0 && <div className="flex flex-wrap gap-1.5" translate="no">{song.tags.map((x) => <Badge key={x} variant="secondary">{x}</Badge>)}</div>}
        </Section>
        {setlists.length > 0 && <Section title={<><ListMusic className="size-4" />{plural(setlists.length, "In {n} setlist", "In {n} setlists")}</>} contentClassName="flex flex-wrap gap-2">
          {setlists.map((l) => <Button key={l.id} size="sm" variant="outline" className="max-w-full" onClick={() => go(`setlist/${l.id}`)}><span className="truncate" translate="no">{l.name}</span></Button>)}</Section>}
      </div>
    </div>
    {editing && <SongForm song={song} onClose={() => setEditing(false)} onSaved={(s) => { setSong(s); setEditing(false); notify(t("Saved")); }} onDeleted={() => { notify(t("Song deleted")); go("songs"); }} />}
  </>;
}
