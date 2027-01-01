/** One setlist: the order (drag, or the arrow keys on the handle), breaks, total time, downloading and the stage. */
import { Check, CloudDownload, CloudOff, Coffee, GripVertical, ListMusic, Loader2, Pencil, Play, Plus, Search, X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { EmptyState, FormPanel, Loading, Notice, PageHeader, Section } from "@/components/kit/blocks";
import { TakeAlong } from "@/components/take-along";
import { SetlistForm } from "@/components/setlist-form";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useCrumbs } from "@/lib/crumbs";
import { ALL_PARTS, canDownload, keepAudio, partsOf, type Parts, getDownload, putDownload, removeDownload, saveApp, useDownloads } from "@/lib/downloads";
import { fmtDate } from "@/lib/format";
import { dateText, plural, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { getSetlist, getStage, itemsInput, listSongs, saveSetlist, type Entry, type Setlist, type SongSummary } from "@/lib/songs";
import { clock } from "@/lib/timing";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { matches } from "./Songs";

type Item = Entry<SongSummary> & { key: number };
let keys = 0;
const keyed = (items: Entry<SongSummary>[]): Item[] => items.map((i) => ({ ...i, key: ++keys }));

export default function SetlistView({ id }: { id: string }) {
  const { go } = useNav();
  const { user } = useAuth();
  const [list, setList] = useState<Setlist | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [missing, setMissing] = useState(false), [editing, setEditing] = useState(false), [picking, setPicking] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null), [busy, setBusy] = useState(false), [parts, setParts] = useState<Parts>(ALL_PARTS), [files, setFiles] = useState<{ n: number; all: number } | null>(null);
  useCrumbs(list ? [{ label: t("Setlists"), onClick: () => go("setlists") }, { label: <span translate="no">{list.name}</span> }] : undefined, [list?.name]);
  const username = user?.username ?? "";
  const here = useDownloads(), everything = !!here?.keeper && here.keeper === username;

  /** Brings the copy on this device up to date, if there is one. */
  const refreshCopy = async () => { if (!(await getDownload(id))) return; await putDownload(username, await getStage(id)); setSavedAt(Date.now()); await keepAudio(); };
  useEffect(() => {
    getSetlist(id).then((l) => { setList(l); setItems(keyed(l.items)); void refreshCopy().catch(() => undefined); }, () => setMissing(true));
    void getDownload(id).then((d) => { setSavedAt(d?.savedAt ?? null); if (d) setParts(partsOf(d)); });
  }, [id]);

  // changes are saved one after the other, so a quick second change can't be overtaken by the first
  const queue = useRef(Promise.resolve());
  const change = (next: Item[]) => {
    if (!list) return;
    setItems(next);
    queue.current = queue.current.then(async () => {
      try { setList(await saveSetlist(id, { name: list.name, date: list.date, note: list.note, items: itemsInput(next) })); await refreshCopy().catch(() => undefined); }
      catch (e) { notify(errorText(e), true); await getSetlist(id).then((l) => { setList(l); setItems(keyed(l.items)); }, () => undefined); }
    });
  };
  const move = (from: number, to: number) => { if (to < 0 || to >= items.length || from === to) return items; const n = [...items]; n.splice(to, 0, ...n.splice(from, 1)); return n; };

  // ---- dragging: rows swap as the finger passes the middle of a neighbour; saved once, on release
  const box = useRef<HTMLOListElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const before = useRef<Item[]>([]);
  const grab = (key: number) => (e: PointerEvent) => { if (e.button) return; e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); before.current = items; setDrag(key); };
  const dragging = (e: PointerEvent) => {
    if (drag === null || !box.current) return;
    const from = items.findIndex((i) => i.key === drag);
    const rows = [...box.current.children].map((r) => r.getBoundingClientRect());
    let to = from;
    while (to > 0 && e.clientY < rows[to - 1]!.top + rows[to - 1]!.height / 2) to--;
    while (to < rows.length - 1 && e.clientY > rows[to + 1]!.top + rows[to + 1]!.height / 2) to++;
    if (to !== from) setItems(move(from, to));
  };
  const drop = () => { if (drag === null) return; setDrag(null); if (items.some((i, n) => i.key !== before.current[n]?.key)) change(items); };
  const byKey = (n: number) => (e: KeyboardEvent) => { const d = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0; if (d) { e.preventDefault(); if (items[n + d]) change(move(n, n + d)); } };

  if (missing) return <Notice tone="warn" title={t("This setlist isn't here")} action={<Button size="sm" variant="outline" onClick={() => go("setlists")}>{t("Back to setlists")}</Button>}>{t("It may have been deleted.")}</Notice>;
  if (!list) return <Loading />;

  const songs = items.filter((i) => i.song), unknown = songs.filter((i) => !i.song!.durationMs).length;
  const total = items.reduce((a, i) => a + (i.song ? i.song.durationMs ?? 0 : i.breakMinutes! * 60_000), 0);
  /** The sound files come after the words, so a slow connection never keeps the lyrics away. */
  const fetchFiles = async (done: string) => {
    try { const missed = await keepAudio((n, all) => setFiles({ n, all })); if (missed) notify(t("The lyrics are saved, but not every song file. Check your connection and the free space on this device, then open this page again."), true); else notify(done); } finally { setFiles(null); }
  };
  const choose = async (p: Parts) => {
    setParts(p);
    if (!savedAt) return;
    try { await putDownload(username, await getStage(id), p); await fetchFiles(t("Saved")); } catch { notify(t("The download didn't finish. Check your connection and try again."), true); }
  };
  const download = async () => {
    setBusy(true);
    try { await saveApp(); await queue.current; await putDownload(username, await getStage(id), parts); setSavedAt(Date.now()); await fetchFiles(t("Downloaded. It now opens on this device without internet.")); }
    catch { notify(t("The download didn't finish. Check your connection and try again."), true); } finally { setBusy(false); }
  };
  const adds = <><Button size="sm" variant="outline" disabled={!items.length || items.length >= 200} onClick={() => change([...items, { song: null, breakMinutes: 15, key: ++keys }])}><Coffee />{t("Add a break")}</Button>
        <Button size="sm" onClick={() => setPicking(true)}><Plus />{t("Add songs")}</Button></>;
  let at = 0, n = 0;

  return <>
    <PageHeader title={<span className="block break-words" translate="no">{list.name}</span>} description={[list.date && dateText(list.date), plural(songs.length, "{n} song", "{n} songs"), total > 0 && clock(total)].filter(Boolean).join(" · ")}
      action={<><Button variant="outline" onClick={() => setEditing(true)}><Pencil />{t("Edit")}</Button><Button disabled={!items.length} onClick={() => go(`stage/${id}`)}><Play />{t("Go on stage")}</Button></>} />
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Section title={<><ListMusic className="size-4" />{t("Order")}</>} action={<div className="hidden gap-2 sm:flex">{adds}</div>}>
        <div className="mb-4 flex flex-wrap gap-2 sm:hidden">{adds}</div>
        {!items.length ? <EmptyState icon={ListMusic} title={t("Nothing in it yet")}>{t("Add songs, then drag them into the order you sing them.")}</EmptyState>
          : <ol ref={box} className="flex flex-col divide-y rounded-xl border">{items.map((i, row) => {
            const starts = at; at += i.song ? i.song.durationMs ?? 0 : i.breakMinutes! * 60_000;
            return <li key={i.key} className={cn("flex items-center gap-2 bg-card py-2 pr-2 pl-1 first:rounded-t-xl last:rounded-b-xl sm:gap-3", drag === i.key && "relative z-10 bg-accent shadow-border-lg")}>
              <button type="button" aria-label={t("Move {x}. Drag, or use the up and down arrows.", { x: i.song?.title ?? t("Break") })} className="flex size-10 shrink-0 cursor-grab touch-none items-center justify-center text-subdued active:cursor-grabbing" onPointerDown={grab(i.key)} onPointerMove={dragging} onPointerUp={drop} onPointerCancel={drop} onKeyDown={byKey(row)}><GripVertical className="size-4" /></button>
              <span className="w-6 shrink-0 text-center text-sm text-muted-foreground tabular-nums">{i.song ? ++n : <Coffee className="mx-auto size-4" />}</span>
              {i.song ? <button type="button" className="min-w-0 flex-1 text-left" translate="no" onClick={() => go(`song/${i.song!.id}`)}><span className="block truncate font-medium">{i.song.title}</span>
                  <span className="block truncate text-sm text-muted-foreground">{[i.song.artist, i.song.key].filter(Boolean).join(" · ") || "–"}</span></button>
                : <span className="flex min-w-0 flex-1 items-center gap-2 py-1"><span className="font-medium">{t("Break")}</span><Minutes value={i.breakMinutes!} onChange={(m) => change(items.map((x) => (x.key === i.key ? { song: null, breakMinutes: m, key: x.key } : x)))} /></span>}
              <span className="hidden w-14 shrink-0 text-right text-xs text-muted-foreground tabular-nums sm:block" title={t("Starts at, from the beginning")}>{clock(starts)}</span>
              <span className="w-11 shrink-0 text-right text-sm tabular-nums">{i.song ? (i.song.durationMs ? clock(i.song.durationMs) : "–") : ""}</span>
              <Button size="icon-sm" variant="ghost" className="shrink-0 text-muted-foreground" aria-label={t("Take out {x}", { x: i.song?.title ?? t("Break") })} onClick={() => change(items.filter((x) => x.key !== i.key))}><X /></Button></li>;
          })}</ol>}
        {unknown > 0 && <p className="mt-3 text-sm text-muted-foreground">{plural(unknown, "{n} song has no length yet, so the total is higher than shown.", "{n} songs have no length yet, so the total is higher than shown.")}</p>}
      </Section>
      <div className="flex min-w-0 flex-col gap-4">
        <Section title={<><CloudDownload className="size-4" />{t("Without internet")}</>} contentClassName="flex flex-col items-start gap-3">
          {!canDownload() ? <Notice tone="warn" title={t("Open the app at its https address")}>{t("Browsers only allow downloads, and keeping the screen on, over https. Use the address in Settings → Public address on the device you take on stage.")}</Notice>
            : everything ? <p className="text-sm text-muted-foreground">{t("All your songs and setlists are kept on this device. You can change that in Settings → Without internet.")}</p>
            : savedAt ? <><p className="flex items-center gap-2 text-sm font-medium"><Check className="size-4 text-positive" />{t("On this device since {x}", { x: fmtDate(savedAt) })}</p>
              <p className="text-sm text-muted-foreground">{t("It updates by itself when you change it here. Anyone using this device can read it, until you remove it or sign out.")}</p>
              <TakeAlong parts={parts} onChange={(p) => void choose(p)} songs={songs.map((i) => i.song!)} disabled={busy || !!files} />
              {files && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />{t("Song file {n1} of {n2}…", { n1: files.n + 1, n2: files.all })}</p>}
              <Button variant="outline" onClick={() => void removeDownload(id).then(() => setSavedAt(null))}><CloudOff />{t("Remove from this device")}</Button></>
            : <><p className="text-sm text-muted-foreground">{t("Keeps the whole setlist on this phone, tablet or computer, so it opens at the venue without internet and without signing in. Anyone using this device can then read it.")}</p>
              <TakeAlong parts={parts} onChange={(p) => void choose(p)} songs={songs.map((i) => i.song!)} disabled={busy || !!files} />
              {files && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />{t("Song file {n1} of {n2}…", { n1: files.n + 1, n2: files.all })}</p>}
              <Button disabled={busy || !items.length} onClick={() => void download()}>{busy ? <Loader2 className="animate-spin" /> : <CloudDownload />}{t("Download for the gig")}</Button>
              <p className="text-sm text-muted-foreground">{t("To keep all your songs and setlists here, open Settings → Without internet.")}</p></>}
        </Section>
        {list.note && <Section title={t("Note")}><p className="text-sm whitespace-pre-line" translate="no">{list.note}</p></Section>}
      </div>
    </div>
    {editing && <SetlistForm setlist={{ ...list, items }} onClose={() => setEditing(false)} onDeleted={() => { notify(t("Setlist deleted")); go("setlists"); }}
      onSaved={(l) => { setEditing(false); if (l.id !== id) return go(`setlist/${l.id}`); setList(l); void refreshCopy().catch(() => undefined); notify(t("Saved")); }} />}
    {picking && <Picker room={200 - items.length} inIt={new Set(songs.map((i) => i.song!.id))} onClose={() => setPicking(false)} onAdd={(more) => { setPicking(false); change([...items, ...keyed(more.map((song) => ({ song, breakMinutes: null })))]); }} />}
  </>;
}

function Minutes({ value, onChange }: { value: number; onChange: (m: number) => void }) {
  const [v, setV] = useState(String(value));
  const done = () => { const m = Math.round(Number(v)); if (m >= 1 && m <= 180) { if (m !== value) onChange(m); setV(String(m)); } else setV(String(value)); };
  return <span className="flex items-center gap-1.5 text-sm text-muted-foreground"><Input value={v} onChange={(e) => setV(e.target.value)} onBlur={done} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} inputMode="numeric" maxLength={3} aria-label={t("Minutes")} className="h-8 w-14 text-center" />min</span>;
}

function Picker({ inIt, room, onClose, onAdd }: { inIt: Set<string>; room: number; onClose: () => void; onAdd: (s: SongSummary[]) => void }) {
  const [songs, setSongs] = useState<SongSummary[] | null>(null), [q, setQ] = useState(""), [picked, setPicked] = useState<SongSummary[]>([]);
  useEffect(() => { listSongs().then(setSongs, () => setSongs([])); }, []);
  const shown = songs?.filter((s) => matches(s, q)) ?? [];
  return <FormPanel title={t("Add songs")} onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>{t("Cancel")}</Button><Button disabled={!picked.length || picked.length > room} onClick={() => onAdd(picked)}>{picked.length ? plural(picked.length, "Add {n} song", "Add {n} songs") : t("Add songs")}</Button></>}>
    <div className="relative"><Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" /><Input className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Find a song…")} aria-label={t("Find a song…")} /></div>
    {!songs ? <Loading /> : !songs.length ? <p className="py-6 text-center text-sm text-muted-foreground">{t("No songs yet. Add them under Songs first.")}</p> : <div className="max-h-[50svh] divide-y overflow-y-auto rounded-xl border">{shown.map((s) => {
      const on = picked.some((p) => p.id === s.id);
      return <label key={s.id} className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-accent/60"><Checkbox checked={on} onCheckedChange={() => setPicked(on ? picked.filter((p) => p.id !== s.id) : [...picked, s])} />
        <span className="min-w-0 flex-1" translate="no"><span className="block truncate text-sm font-medium">{s.title}</span><span className="block truncate text-xs text-muted-foreground">{s.artist || "–"}</span></span>
        {inIt.has(s.id) && <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground">{t("already in it")}</span>}<span className="w-10 shrink-0 text-right text-sm text-muted-foreground tabular-nums">{s.durationMs ? clock(s.durationMs) : "–"}</span></label>;
    })}{!shown.length && <p className="py-6 text-center text-sm text-muted-foreground">{t("No song matches.")}</p>}</div>}
  </FormPanel>;
}
