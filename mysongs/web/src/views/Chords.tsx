/** Put chords over a song's words: found in its song file, then corrected by hand; or all by hand. */
import { ArrowLeft, Check, Ear, Loader2, Pause, Play, Plus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { isChord, parseLyrics, writeLyrics, type Item, type Line } from "@shared/lyrics";
import { ErrorText, FormPanel, Loading, Notice, PageHeader, CheckRow } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { errorText } from "@/lib/api";
import { keyName, keyOf, noteName, partsOf, usesFlats } from "@/lib/chords";
import { placeChords } from "@/lib/find-chords";
import { plural, t } from "@/lib/i18n";
import { namesIn } from "@/lib/instruments";
import { listen, TooLong } from "@/lib/listen";
import { useNav } from "@/lib/router";
import { readSongFile, useSongFile } from "@/lib/song-file";
import { getSong, inputOf, saveSong, type Song } from "@/lib/songs";
import { makePlan } from "@/lib/timing";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

export default function Chords({ id }: { id: string }) {
  const { go } = useNav();
  const [song, setSong] = useState<Song | null>(null), [missing, setMissing] = useState(false);
  useEffect(() => { getSong(id).then((r) => setSong(r.song), () => setMissing(true)); }, [id]);
  return <div className="fixed inset-0 z-40 overflow-y-auto bg-background">
    {missing ? <div className="p-6"><Notice tone="warn" title={t("This song isn't here")} action={<Button size="sm" variant="outline" onClick={() => go("songs")}>{t("Back to songs")}</Button>}>{t("It may have been deleted.")}</Notice></div>
      : song ? <Editor song={song} /> : <Loading />}
  </div>;
}

/** Where a chord is: in a line at a letter, or in a row of chords at a place. */
interface Spot { item: number; at: number; now: string | null }
const KINDS = ["", "m", "7", "m7", "maj7", "sus4", "sus2", "dim", "aug"];

function Editor({ song }: { song: Song }) {
  const { go } = useNav();
  const [items, setItems] = useState<Item[]>(() => parseLyrics(song.lyrics));
  const [spot, setSpot] = useState<Spot | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false), [dirty, setDirty] = useState(false);
  const [heard, setHeard] = useState<number | null>(null), [asked, setAsked] = useState(false), [leave, setLeave] = useState(false);
  const stop = useRef<AbortController | null>(null), audio = useRef<HTMLAudioElement>(null), [playing, setPlaying] = useState<number | null>(null);
  const url = useSongFile(song), names = useMemo(() => namesIn(items), [items]);
  const plan = useMemo(() => makePlan(song, items, "learned"), [song, items]), timed = song.timed && plan.starts.length > 0, lines = items.some((i) => i.kind === "line");
  useEffect(() => () => stop.current?.abort(), []);
  const edit = (next: Item[]) => { setItems(next); setDirty(true); };
  const back = () => { if (dirty && !leave) setLeave(true); else go(`song/${song.id}`); };

  const find = async () => {
    setError(""); setAsked(false); setHeard(0); audio.current?.pause();
    const c = new AbortController(); stop.current = c;
    try {
      const found = await listen(await readSongFile(song), setHeard, c.signal), next = placeChords(items, plan, found, song.audio!.offsetMs);
      if (!namesIn(next).length) setError(t("No chords were heard in this file.")); else edit(next);
    } catch (e) { if (!c.signal.aborted) setError(e instanceof TooLong ? t("This file is too long to listen to: 15 minutes at most.") : t("This device couldn't listen to the file. Try another device or another file.")); }
    finally { setHeard(null); }
  };
  const save = async () => {
    setError(""); setBusy(true);
    try { const k = song.key ? null : keyOf(names); await saveSong(song.id, { ...inputOf(song), lyrics: writeLyrics(items), key: song.key || (k && names.length > 2 ? keyName(k) : "") }); notify(t("Chords saved")); go(`song/${song.id}`); }
    catch (e) { setError(errorText(e)); setBusy(false); }
  };
  const put = (name: string | null, everywhere: boolean) => {
    const s = spot!; setSpot(null);
    if (everywhere && s.now) {
      const swap = (n: string) => (n === s.now ? name : n);
      return edit(items.flatMap((i): Item[] => (i.kind === "line" ? [{ ...i, chords: i.chords.flatMap((c) => { const n = swap(c.name); return n ? [{ ...c, name: n }] : []; }) }]
        : i.kind === "chords" ? (() => { const all = i.names.flatMap((n) => swap(n) ?? []); return all.length ? [{ ...i, names: all }] : []; })() : [i])));
    }
    edit(items.flatMap((i, n): Item[] => {
      if (n !== s.item) return [i];
      if (i.kind === "line") return [{ ...i, chords: [...i.chords.filter((c) => c.at !== s.at), ...(name ? [{ at: s.at, name }] : [])].sort((a, b) => a.at - b.at) }];
      if (i.kind !== "chords") return [i];
      const all = [...i.names]; if (name) all[s.at] = name; else all.splice(s.at, 1);
      return all.length ? [{ ...i, names: all }] : [];
    }));
  };
  // ---- hear a line again: from its start to where the next one begins
  const until = useRef(Infinity);
  const play = (i: Line) => {
    const a = audio.current; if (!a) return;
    if (playing === i.index) { a.pause(); return; }
    const off = song.audio!.offsetMs; until.current = (Math.max(plan.until[i.index]!, plan.starts[i.index]! + 1500) + off) / 1000;
    a.currentTime = Math.max(0, (plan.starts[i.index]! + off) / 1000 - 0.3);
    void a.play().then(() => setPlaying(i.index), () => setError(t("This device can't play the song file.")));
  };

  return <div className="mx-auto max-w-3xl px-4 pt-[calc(env(safe-area-inset-top)+1rem)] pb-[calc(env(safe-area-inset-bottom)+2rem)] sm:pt-8">
    {url && <audio ref={audio} src={url} preload="auto" onPause={() => setPlaying(null)} onTimeUpdate={(e) => { if (e.currentTarget.currentTime >= until.current) e.currentTarget.pause(); }} />}
    <Button variant="ghost" className="mb-4 -ml-2" onClick={back}><ArrowLeft /><span className="max-w-60 truncate" translate="no">{song.title}</span></Button>
    <PageHeader title={t("Chords over the lyrics")} description={t("Tap a chord to change it, or a word to put one over it. These are the chords as they sound; each instrument gets its own version.")}
      action={<Button disabled={!dirty || busy || heard !== null} onClick={() => void save()}>{busy ? <Loader2 className="animate-spin" /> : <Check />}{t("Save")}</Button>} />
    {leave && <Notice tone="warn" className="mb-4" title={t("Leave without saving?")} action={<><Button size="sm" variant="ghost" onClick={() => setLeave(false)}>{t("Stay")}</Button><Button size="sm" variant="outline" onClick={back}>{t("Leave")}</Button></>}>{t("Your changes to the chords will be lost.")}</Notice>}
    <div className="mb-4 flex flex-col items-start gap-3 rounded-xl border bg-card p-4">
      {heard !== null ? <div className="flex w-full flex-col gap-3"><span className="flex items-center gap-2 text-sm"><Loader2 className="size-4 animate-spin" />{t("Listening to the song… {n}%", { n: Math.round(heard * 100) })}</span><Progress value={heard * 100} /><div><Button size="sm" variant="outline" onClick={() => stop.current?.abort()}>{t("Stop")}</Button></div></div>
        : !song.audio ? <p className="text-sm text-muted-foreground">{t("With a song file on the song's page, MySongs can find the chords for you.")}</p>
        : lines && !timed ? <><p className="text-sm text-muted-foreground">{t("To put the chords over the right words, MySongs first needs to know when each line is sung. Teach the timing with your song file, then come back.")}</p><Button variant="outline" onClick={() => go(`teach/${song.id}`)}>{t("Teach the timing")}</Button></>
        : asked ? <><p className="text-sm">{t("This replaces the chords below.")}</p><div className="flex gap-2"><Button size="sm" variant="ghost" onClick={() => setAsked(false)}>{t("Cancel")}</Button><Button size="sm" onClick={() => void find()}>{t("Replace them")}</Button></div></>
        : <><p className="text-sm text-muted-foreground">{t("This device listens to your song file; nothing is sent anywhere. It hears plain major and minor chords, and gets some wrong: play each line and correct it.")}</p><Button variant={names.length ? "outline" : "default"} onClick={() => (names.length ? setAsked(true) : void find())}><Ear />{names.length ? t("Find them again") : t("Find the chords")}</Button></>}
    </div>
    <ErrorText msg={error} />
    {items.length ? <div className="flex flex-col divide-y rounded-xl border bg-card" translate="no">{items.map((i, n) => i.kind === "section" || i.kind === "break" ? <div key={n} className="eyebrow bg-muted/40 px-4 py-2 text-muted-foreground">{i.text}</div>
      : <div key={n} className="flex items-end gap-2 px-2 py-2">
        {timed && url && (i.kind === "line" ? <Button size="icon-sm" variant="ghost" aria-label={t("Play line {n}", { n: i.index + 1 })} onClick={() => play(i)}>{playing === i.index ? <Pause /> : <Play />}</Button> : <span className="w-8 shrink-0" />)}
        {i.kind === "line" ? <LineWords line={i} onPick={(at, now) => setSpot({ item: n, at, now })} />
          : <div className="flex flex-wrap items-center gap-1">{i.names.map((c, k) => <Chip key={k} name={c} onClick={() => setSpot({ item: n, at: k, now: c })} />)}<Button size="icon-sm" variant="ghost" aria-label={t("Add a chord")} onClick={() => setSpot({ item: n, at: i.names.length, now: null })}><Plus /></Button></div>}
      </div>)}</div> : <Notice title={t("No lyrics yet. Add them with Edit.")} />}
    {spot && <Pick spot={spot} names={names} count={names.filter((x) => x === spot.now).length} onClose={() => setSpot(null)} onPick={put} />}
  </div>;
}

const Chip = ({ name, onClick }: { name: string; onClick: () => void }) => <button type="button" onClick={onClick} className="h-8 min-w-9 rounded-lg bg-primary px-2 text-sm font-semibold whitespace-nowrap text-primary-foreground">{name}</button>;

/** Every word can carry chords; one that stands inside a word goes with it. */
function LineWords({ line, onPick }: { line: Line; onPick: (at: number, now: string | null) => void }) {
  const words = [...line.text.matchAll(/\S+/g)].map((m) => ({ at: m.index, text: m[0] }));
  return <div className="flex min-w-0 flex-wrap items-end gap-x-0.5 gap-y-1">{words.map((w, i) => {
    const end = words[i + 1]?.at ?? Infinity, here = line.chords.filter((c) => (c.at >= w.at || i === 0) && c.at < end), free = !here.some((c) => c.at === w.at);
    return <span key={w.at} className="inline-flex flex-col items-start gap-0.5"><span className="flex gap-1">{here.map((c) => <Chip key={c.at} name={c.name} onClick={() => onPick(c.at, c.name)} />)}</span>
      <button type="button" className={cn("rounded px-1 py-1 text-left text-base hover:bg-accent", !free && "font-medium")} onClick={() => onPick(w.at, line.chords.find((c) => c.at === w.at)?.name ?? null)}>{w.text}</button></span>;
  })}</div>;
}

function Pick({ spot, names, count, onPick, onClose }: { spot: Spot; names: string[]; count: number; onPick: (name: string | null, everywhere: boolean) => void; onClose: () => void }) {
  const flats = usesFlats(names), p = spot.now ? partsOf(spot.now) : null;
  const [root, setRoot] = useState(p?.root ?? null), [kind, setKind] = useState(p?.kind ?? ""), [own, setOwn] = useState(spot.now ?? ""), [every, setEvery] = useState(false);
  // the ones used most in this song first
  const used = [...new Set(names)].map((n) => [n, names.filter((x) => x === n).length] as const).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([n]) => n);
  const choose = (r: number | null, k: string) => { setRoot(r); setKind(k); if (r !== null) setOwn(noteName(r, flats) + k); };
  const good = isChord(own.trim());
  const pill = (on: boolean) => cn("h-10 min-w-11 rounded-lg border px-2 text-sm font-medium", on ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent");
  return <FormPanel title={spot.now ? t("Change this chord") : t("Add a chord")} onClose={onClose} footer={<>
    {spot.now && <Button variant="ghost" className="mr-auto" onClick={() => onPick(null, every)}>{t("Remove")}</Button>}
    <Button variant="ghost" onClick={onClose}>{t("Cancel")}</Button><Button disabled={!good} onClick={() => onPick(own.trim(), every)}>{t("Use this chord")}</Button></>}>
    {used.length > 0 && <div className="flex flex-col gap-2"><span className="text-sm font-medium">{t("In this song")}</span><div className="flex flex-wrap gap-1.5" translate="no">{used.map((n) => <button key={n} type="button" className={pill(own === n)} onClick={() => { const q = partsOf(n); setOwn(n); setRoot(q?.root ?? null); setKind(q?.kind ?? ""); }}>{n}</button>)}</div></div>}
    <div className="flex flex-col gap-2"><span className="text-sm font-medium">{t("Another one")}</span>
      <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-12" translate="no">{Array.from({ length: 12 }, (_, r) => <button key={r} type="button" className={cn(pill(root === r), "min-w-0")} onClick={() => choose(r, kind)}>{noteName(r, flats)}</button>)}</div>
      <div className="flex flex-wrap gap-1.5">{KINDS.map((k) => <button key={k} type="button" className={pill(root !== null && kind === k)} onClick={() => choose(root ?? 0, k)}>{k ? <span translate="no">{k}</span> : t("major")}</button>)}</div></div>
    <label className="flex items-center gap-3 text-sm font-medium">{t("Or type it")}<Input value={own} maxLength={16} className="w-32" translate="no" onChange={(e) => { setOwn(e.target.value); const q = partsOf(e.target.value.trim()); setRoot(q?.root ?? null); setKind(q?.kind ?? ""); }} /></label>
    {spot.now && count > 1 && <CheckRow label={plural(count - 1, "Also in the {n} other place with {x}", "Also in the {n} other places with {x}", { x: spot.now })}><Checkbox checked={every} onCheckedChange={(v) => setEvery(v === true)} /></CheckRow>}
  </FormPanel>;
}
