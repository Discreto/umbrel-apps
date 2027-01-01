/** The stage: one song or a whole setlist, full screen. Loads fresh from the app when it can, and falls back to the
 *  copy downloaded to this device; once open it needs neither the connection nor a session. */
import { ChevronRight, Ellipsis, LogOut, Minus, Pause, Play, Plus, RotateCcw, SkipForward, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { parseLyrics, type Line } from "@shared/lyrics";
import { Words } from "@/components/lyrics";
import { Notice } from "@/components/kit/blocks";
import { seconds } from "@/components/song-file-section";
import { Button } from "@/components/ui/button";
import { ApiError, errorText } from "@/lib/api";
import { getDownload, keepAudio, keptParts, listDownloads, listKeptSongs, partsOf, putDownload } from "@/lib/downloads";
import { currentLang, t } from "@/lib/i18n";
import { forInstrument, INSTRUMENTS, LABEL, type Instrument } from "@/lib/instruments";
import { useNav } from "@/lib/router";
import { useSongFile } from "@/lib/song-file";
import { getSong, getStage, saveOffset, type Song, type StageSet } from "@/lib/songs";
import { EARLY, SIZE, THEMES, useStageSettings } from "@/lib/stage-settings";
import { clock, makePlan, modeOf, positionAt, type Mode } from "@/lib/timing";
import { cn } from "@/lib/utils";
import { stageKey, useWakeLock } from "@/lib/wake-lock";

/** With a downloaded copy at hand, a slow connection gets this long before the copy is used. */
const PATIENCE = 3000;

/** only: what was taken along, when it is the copy on this device that opens. */
type Opened = StageSet & { only?: Instrument[] };

async function load(kind: "stage" | "sing", id: string): Promise<Opened> {
  const saved = await listDownloads();
  const lone = (s: Song): StageSet => ({ id: s.id, name: s.title, date: null, note: "", updatedAt: s.updatedAt, items: [{ song: s, breakMinutes: null }] });
  let kept: Opened | undefined;
  if (kind === "stage") { const d = saved.find((x) => x.id === id); if (d) kept = { ...d.set, only: partsOf(d).instruments }; }
  else {
    const alone = (await listKeptSongs()).find((x) => x.id === id)?.song, d = saved.find((x) => x.set.items.some((i) => i.song?.id === id)), song = alone ?? d?.set.items.find((i) => i.song?.id === id)?.song;
    if (song) kept = { ...lone(song), only: (alone ? await keptParts() : partsOf(d)).instruments };
  }
  const fresh = kind === "stage" ? getStage(id) : getSong(id).then((r) => lone(r.song));
  if (!kept) return fresh;
  const copy = kept;
  // keep the downloaded copy in step with what was changed since
  if (kind === "stage") void fresh.then(async (set) => { const d = await getDownload(id); if (d) { await putDownload(d.user, set); await keepAudio(); } }).catch(() => undefined);
  return Promise.race([fresh, new Promise<Opened>((ok) => setTimeout(() => ok(copy), PATIENCE))]).catch(() => copy);
}

export default function StageScreen({ kind, id }: { kind: "stage" | "sing"; id: string }) {
  const { go } = useNav();
  const [set, setSet] = useState<Opened | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => { let on = true; load(kind, id).then((s) => on && setSet(s), (e) => on && setError(e)); return () => { on = false; }; }, [kind, id]);
  // offline there is no setlist page to go back to
  const exit = () => { if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined); go(navigator.onLine ? (kind === "stage" ? `setlist/${id}` : `song/${id}`) : "offline"); };
  if (error) return <Plain><Notice tone="warn" title={t("This can't be opened right now")} action={<Button size="sm" variant="outline" onClick={() => go(kind === "stage" ? "setlists" : "songs")}>{t("Back")}</Button>}>
    {error instanceof ApiError && error.status === 401 ? t("Your session has ended. Sign in again.") : error instanceof ApiError && error.status === 404 ? t("It may have been deleted.") : t(errorText(error))}</Notice></Plain>;
  if (!set) return <Plain><p className="text-sm text-muted-foreground">{t("Loading…")}</p></Plain>;
  if (!set.items.length) return <Plain><Notice title={t("This setlist is empty")} action={<Button size="sm" variant="outline" onClick={exit}>{t("Back")}</Button>}>{t("Add songs to it first.")}</Notice></Plain>;
  return <Player set={set} single={kind === "sing"} onExit={exit} />;
}
const Plain = ({ children }: { children: ReactNode }) => <div className="flex min-h-svh items-center justify-center bg-background p-6">{children}</div>;

type Phase = "ready" | "running" | "paused" | "done";

function Player({ set, single, onExit }: { set: Opened; single: boolean; onExit: () => void }) {
  const [at, setAt] = useState(0);
  const [phase, setPhase] = useState<Phase>("ready");
  const [menu, setMenu] = useState(false);
  const [look, setLook] = useStageSettings();
  const [mode, setMode] = useState<Mode | null>(null);
  const [speed, setSpeed] = useState(100);
  const [index, setIndex] = useState(-1);
  const [wait, setWait] = useState<{ s: number; part: number } | null>(null);
  const [now, setNow] = useState(0);
  useWakeLock();

  const entry = set.items[at]!;
  const song = entry.song;
  const items = useMemo(() => (song ? parseLyrics(song.lyrics) : []), [song]);
  const choices = set.only ?? INSTRUMENTS, instrument = choices.includes(look.instrument) ? look.instrument : choices[0], chords = look.chords && instrument !== undefined;
  const read = useMemo(() => (song && instrument ? forInstrument(items, instrument, song.capo) : items), [song, items, instrument]);
  const plan = useMemo(() => (song ? makePlan(song, items, mode ?? modeOf(song)) : makePlan({ lyrics: "", mode: "hand", timings: [], durationMs: null, lpm: null })), [song, items, mode]);
  const lines = useMemo(() => items.filter((i) => i.kind === "line").length, [items]);
  const timed = plan.starts.length > 0;
  const colours = THEMES[look.theme];

  // ---- the song's own file: while it plays along it is the clock, so the lyrics can't drift away from it
  const url = useSongFile(song), audio = useRef<HTMLAudioElement>(null), [broken, setBroken] = useState(""), [moved, setMoved] = useState<Record<string, number>>({});
  const along = !!url && look.sound && broken !== url, off = song ? moved[song.id] ?? song.audio?.offsetMs ?? 0 : 0;
  const sounding = useRef(false);
  const sound = (go: boolean) => {
    const a = audio.current;
    sounding.current = go && along && !!a;
    if (!a) return;
    if (!sounding.current) return a.pause();
    a.playbackRate = c.current.rate;
    // a file this device can't play must not stop the lyrics: they go on by their own clock
    void a.play().catch((e: unknown) => { if ((e as DOMException).name !== "AbortError") giveUp(); });
    heard.current = { at: -1, when: performance.now() };
  };
  const giveUp = () => { if (!sounding.current) return; const ms = pos(); sounding.current = false; audio.current?.pause(); c.current = { ...c.current, base: ms, since: performance.now() }; setBroken(url ?? ""); };
  /** A file that comes over the connection can stop halfway. */
  const heard = useRef({ at: -1, when: 0 });
  const stuck = () => { const at = audio.current?.currentTime ?? 0, n = performance.now(); if (at !== heard.current.at) heard.current = { at, when: n }; return n - heard.current.when > 3000; };

  // ---- the clock: where in the song we are, only moving while running
  const c = useRef({ base: 0, since: 0, rate: 1 });
  const pos = () => (sounding.current && audio.current ? audio.current.currentTime * 1000 - off : c.current.base + (performance.now() - c.current.since) * c.current.rate);
  const seek = (ms: number) => { c.current = { base: ms, since: performance.now(), rate: speed / 100 }; if (along && audio.current) audio.current.currentTime = Math.max(0, (ms + off) / 1000); };
  const show = (ms: number) => {
    const p = positionAt(plan, ms + look.early);
    setIndex(p.index);
    setWait(p.wait === null ? null : { s: Math.max(1, Math.ceil(p.wait / 1000)), part: Math.round((p.wait / Math.max(1, p.waitTotal)) * 100) / 100 });
    setNow(Math.floor(ms / 1000));
  };
  const toItem = (n: number) => { setAt(n); setPhase("ready"); setIndex(-1); setWait(null); setNow(0); setMode(null); setSpeed(100); sound(false); c.current = { base: 0, since: performance.now(), rate: 1 }; };
  const nextItem = () => { if (at + 1 < set.items.length) toItem(at + 1); else { sound(false); setPhase("done"); setWait(null); } };
  const start = () => {
    if (!document.fullscreenElement) void document.documentElement.requestFullscreen?.({ navigationUI: "hide" }).catch(() => undefined);
    if (!song || !lines) return nextItem();
    // from the very start of the file, even when the lyrics' time starts later in it
    setPhase("running"); seek(along ? Math.min(0, -off) : 0); sound(true);
    if (timed) show(0); else setIndex(0);
  };
  const pause = () => { if (phase !== "running") return; const ms = pos(); sound(false); c.current = { ...c.current, base: ms, since: performance.now() }; setPhase("paused"); };
  const resume = () => { setMenu(false); if (phase !== "paused") return; c.current.since = performance.now(); setPhase("running"); sound(true); };
  const setRate = (pct: number) => { const p = Math.min(150, Math.max(50, pct)); const ms = phase === "running" ? pos() : c.current.base; c.current = { base: ms, since: performance.now(), rate: p / 100 }; if (audio.current) audio.current.playbackRate = p / 100; setSpeed(p); };

  const next = () => {
    if (phase === "done") return;
    if (phase === "ready") return start();
    if (phase === "paused") return resume();
    if (!timed) { if (index + 1 < lines) setIndex(index + 1); else nextItem(); return; }
    // the next line is sung now and everything after it moves along with it; a song file that plays along jumps to it
    if (index + 1 < lines) { const ms = plan.starts[index + 1]! - look.early; seek(ms); show(ms); } else nextItem();
  };
  const back = () => {
    if (phase === "paused") return resume();
    if (phase === "done") { toItem(set.items.length - 1); return; }
    if (phase === "ready") { if (at) toItem(at - 1); return; }
    if (index <= 0) { toItem(at); return; }
    if (!timed) { setIndex(index - 1); return; }
    const ms = plan.starts[index - 1]! - look.early; seek(ms); show(ms);
  };
  const changeMode = (m: Mode) => {
    // stay on the line being sung, whatever the way of following
    const line = Math.max(0, index), p = song ? makePlan(song, items, m) : plan;
    setMode(m);
    if (phase === "ready") return;
    setIndex(line); setWait(null);
    if (p.starts.length && !along) seek(p.starts[line]! - look.early);
  };

  // the timer and the keys always see the latest state
  const tick = useRef(() => {});
  tick.current = () => { if (sounding.current && stuck()) giveUp(); const ms = pos(); if (ms >= plan.end && !sounding.current) nextItem(); else show(ms); };
  useEffect(() => { if (phase !== "running" || !timed) return; const i = setInterval(() => tick.current(), 80); return () => clearInterval(i); }, [phase, timed]);
  // lining up by ear: it counts from the moment the song goes on, and is kept with the song when the app can be reached
  const late = useRef(0);
  const shift = (ms: number) => { if (!song) return; const s = song; setMoved({ ...moved, [s.id]: ms }); clearTimeout(late.current); late.current = window.setTimeout(() => void saveOffset(s.id, ms).catch(() => undefined), 800); };
  const setSound = (on: boolean) => {
    const ms = phase === "running" ? pos() : c.current.base; setLook({ sound: on });
    if (!on) { sounding.current = false; audio.current?.pause(); c.current = { ...c.current, base: ms, since: performance.now() }; } else if (audio.current) audio.current.currentTime = Math.max(0, (ms + off) / 1000);
  };
  const onKey = useRef((_: KeyboardEvent) => {});
  onKey.current = (e) => {
    const k = stageKey(e);
    if (!k) return;
    // with the menu open its own buttons use the keyboard; only Escape is ours
    if (menu && k !== "menu") return;
    e.preventDefault();
    if (k === "next") next(); else if (k === "back") back();
    else if (k === "pause") { if (phase === "running") pause(); else if (phase === "paused") resume(); else next(); }
    else if (menu) resume(); else { pause(); setMenu(true); }
  };
  useEffect(() => { const f = (e: KeyboardEvent) => onKey.current(e); window.addEventListener("keydown", f); return () => window.removeEventListener("keydown", f); }, []);

  // ---- touch: right side next, left third back, long press pauses
  const press = useRef<{ timer: number; long: boolean; x: number; y: number } | null>(null);
  const down = (e: PointerEvent) => {
    if (e.button || menu) return;
    const p = { timer: 0, long: false, x: e.clientX, y: e.clientY };
    p.timer = window.setTimeout(() => { p.long = true; pause(); }, 550);
    press.current = p;
  };
  const up = (e: PointerEvent) => {
    const p = press.current; press.current = null;
    if (!p) return;
    clearTimeout(p.timer);
    // a long press already paused; a swipe or a hand brushing past isn't a tap
    if (p.long || Math.hypot(e.clientX - p.x, e.clientY - p.y) > 24) return;
    // mirrored for teleprompter glass, the touch side stays the performer's own
    if (e.clientX < window.innerWidth * 0.33) back(); else next();
  };
  const cancel = () => { if (press.current) clearTimeout(press.current.timer); press.current = null; };

  const following = set.items.slice(at + 1).find((i) => i.song)?.song;
  // straight to the next song or break, without opening the menu; beside ⋯, away from where the lines are tapped
  const skip = phase !== "done" && at + 1 < set.items.length;
  const songs = set.items.filter((i) => i.song).length, nth = set.items.slice(0, at + 1).filter((i) => i.song).length;
  const vars = { "--now": colours.now, "--next": colours.next, "--later": colours.later, "--past": colours.past, "--ui": colours.ui, "--bg": colours.bg, background: colours.bg, color: colours.now,
    "--line": `calc(clamp(26px, min(4.5vw, 8.2vh), 96px) * ${look.size})`, fontFamily: look.font === "serif" ? 'Georgia, "Times New Roman", serif' : undefined } as CSSProperties;

  return <div className="stage fixed inset-0 z-50 flex flex-col overflow-hidden select-none" style={vars} translate="no" onContextMenu={(e) => e.preventDefault()}>
    {url && <audio key={url} ref={audio} src={url} preload="auto" onError={giveUp} onEnded={() => { if (sounding.current) nextItem(); }} />}
    <div className={cn("flex min-h-0 flex-1 flex-col", look.mirror && "-scale-x-100")} style={{ touchAction: "none" }} role="application" aria-label={t("Stage. Tap for the next line, hold to pause.")}
      onPointerDown={down} onPointerUp={up} onPointerCancel={cancel} onPointerLeave={cancel}>
      <header className="flex shrink-0 items-center justify-between gap-4 pt-[calc(env(safe-area-inset-top)+0.9rem)] pb-2 pl-5 text-sm text-[var(--ui)] sm:pl-8 sm:text-base" style={{ paddingRight: skip ? "7rem" : "4rem" }}>
        <span className="min-w-0 truncate">{phase !== "ready" && phase !== "done" && song && <><b className="font-semibold text-[var(--now)]">{song.title}</b>{song.key && <span className="ml-3">{song.key}</span>}{chords && instrument === "guitar" && song.capo > 0 && <span className="ml-3">{t("capo {n}", { n: song.capo })}</span>}</>}</span>
        {!single && <span className="shrink-0 whitespace-nowrap">{song ? t("Song {n1} of {n2}", { n1: nth, n2: songs }) : set.name}</span>}
      </header>

      {phase === "done" ? <Card kicker={single ? undefined : set.name} title={t("That was the last song")} note={t("Press ⋯ to leave.")} />
        : !song ? <BreakCard key={at} minutes={entry.breakMinutes!} following={following?.title} />
        : phase === "ready" ? <Card kicker={[song.artist, song.key, song.bpm ? `${song.bpm} bpm` : ""].filter(Boolean).join("  ·  ")} title={song.title} note={song.note}
            first={(items.find((i) => i.kind === "line") as Line | undefined)?.text} hint={lines ? (along ? t("Tap or press the pedal. The song plays along.") : t("Tap or press the pedal")) : t("This song has no lyrics yet. Tap to go on.")} />
        : <Lyrics items={read} index={index} wait={wait} center={look.center} loose={look.loose} chords={chords} />}

      <footer className="shrink-0 px-5 pb-[calc(env(safe-area-inset-bottom)+0.9rem)] text-sm text-[var(--ui)] sm:px-8 sm:text-base">
        {phase !== "ready" && phase !== "done" && song && <div className="mb-2.5 h-1 rounded-full" style={{ background: "color-mix(in srgb, var(--ui) 25%, transparent)" }}>
          <div className="h-1 rounded-full bg-[var(--now)]" style={{ width: `${Math.min(100, timed ? (now * 1000 * 100) / plan.end : ((index + 1) * 100) / Math.max(1, lines))}%` }} /></div>}
        <div className="flex min-h-6 items-center justify-between gap-4">
          <span className="shrink-0 tabular-nums">{phase === "ready" || phase === "done" || !song ? <TimeOfDay /> : timed ? `${clock(Math.max(0, now) * 1000)} / ${clock(plan.end)}` : `${Math.max(1, index + 1)} / ${lines}`}</span>
          {following && <span className="min-w-0 truncate">{t("Next: {title}", { title: following.title })}</span>}
        </div>
      </footer>
    </div>

    {phase === "paused" && !menu && <div className="pointer-events-none absolute inset-0 flex items-center justify-center"><span className="flex items-center gap-3 rounded-full bg-black/75 px-6 py-3 text-lg font-medium text-white"><Pause className="size-5" />{t("Paused. Tap to go on.")}</span></div>}
    {skip && <button type="button" aria-label={t("Next song")} title={t("Next song")} onClick={(e) => { e.currentTarget.blur(); nextItem(); }}
      className="absolute top-[calc(env(safe-area-inset-top)+0.4rem)] right-14 flex size-11 items-center justify-center rounded-full text-[var(--ui)] sm:right-16"><SkipForward className="size-6" /></button>}
    <button type="button" aria-label={t("Stage menu")} title={t("Stage menu")} onClick={() => { pause(); setMenu(true); }}
      className="absolute top-[calc(env(safe-area-inset-top)+0.4rem)] right-3 flex size-11 items-center justify-center rounded-full text-[var(--ui)] sm:right-5"><Ellipsis className="size-6" /></button>
    {menu && <StageMenu onClose={() => (phase === "paused" ? resume() : setMenu(false))}>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <MenuButton icon={<Play />} label={phase === "paused" ? t("Go on") : t("Close")} main onClick={() => (phase === "paused" ? resume() : setMenu(false))} />
        <MenuButton icon={<RotateCcw />} label={t("Start again")} onClick={() => { setMenu(false); toItem(at); }} />
        <MenuButton icon={<ChevronRight />} label={single ? t("End song") : t("Next song")} onClick={() => { setMenu(false); nextItem(); }} />
        <MenuButton icon={<LogOut />} label={t("Leave the stage")} onClick={onExit} />
      </div>
      {song && !!lines && <Row label={t("Lyrics follow")}><Choice value={plan.mode} onChange={(m) => changeMode(m as Mode)} options={[...(song.timings.some((x) => x !== null) ? [["learned", t("My timing")]] as [string, string][] : []), ["steady", t("Steady")], ["hand", t("By hand")]]} /></Row>}
      {timed && <Row label={t("Speed")}><Stepper value={`${speed}%`} less={() => setRate(speed - 5)} more={() => setRate(speed + 5)} name={t("Speed")} /></Row>}
      {!!url && <Row label={t("Song file")}><Choice value={along ? "y" : "n"} onChange={(v) => setSound(v === "y")} options={[["y", t("Play along")], ["n", t("Silent")]]} /></Row>}
      {along && timed && <Row label={t("Lyrics come later or earlier")}><Stepper value={seconds(off)} less={() => shift(off - 200)} more={() => shift(off + 200)} name={t("Shift")} /></Row>}
      <Row label={t("Text size")}><Stepper value={`${Math.round(look.size * 100)}%`} less={() => setLook({ size: Math.max(SIZE.min, Math.round((look.size - SIZE.step) * 10) / 10) })} more={() => setLook({ size: Math.min(SIZE.max, Math.round((look.size + SIZE.step) * 10) / 10) })} name={t("Text size")} /></Row>
      <Row label={t("Colours")}><Choice value={look.theme} onChange={(v) => setLook({ theme: v as keyof typeof THEMES })} options={Object.entries(THEMES).map(([k, v]) => [k, t(v.name)])} /></Row>
      <Row label={t("Font")}><Choice value={look.font} onChange={(v) => setLook({ font: v as "sans" | "serif" })} options={[["sans", t("Plain")], ["serif", t("Serif")]]} /></Row>
      <Row label={t("Position")}><Choice value={look.center ? "c" : "l"} onChange={(v) => setLook({ center: v === "c" })} options={[["l", t("Left")], ["c", t("Centred")]]} /></Row>
      <Row label={t("Line spacing")}><Choice value={look.loose ? "w" : "n"} onChange={(v) => setLook({ loose: v === "w" })} options={[["n", t("Normal")], ["w", t("Wide")]]} /></Row>
      <Row label={t("Show each line early")}><Choice value={String(look.early)} onChange={(v) => setLook({ early: Number(v) })} options={EARLY.map((ms) => [String(ms), `${(ms / 1000).toLocaleString(currentLang())} s`])} /></Row>
      {choices.length > 0 && <Row label={t("Chords")}><Choice value={chords ? "y" : "n"} onChange={(v) => setLook({ chords: v === "y" })} options={[["n", t("Hide")], ["y", t("Show")]]} /></Row>}
      {chords && choices.length > 1 && <Row label={t("Chords for")}><select aria-label={t("Chords for")} value={instrument} onChange={(e) => setLook({ instrument: e.target.value as Instrument })} className="h-10 max-w-full rounded-full bg-black/40 px-4 text-sm text-white [&_option]:bg-neutral-900">{choices.map((i) => <option key={i} value={i}>{t(LABEL[i])}</option>)}</select></Row>}
      <Row label={t("Mirror (for teleprompter glass)")}><Choice value={look.mirror ? "y" : "n"} onChange={(v) => setLook({ mirror: v === "y" })} options={[["n", t("Off")], ["y", t("On")]]} /></Row>
      {!single && <div className="flex flex-col gap-1 border-t border-white/10 pt-3"><div className="eyebrow mb-1 text-white/60">{t("Go to")}</div>
        {set.items.map((i, n) => <button key={n} type="button" onClick={() => { setMenu(false); toItem(n); }} className={cn("flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-left hover:bg-white/10", n === at && "bg-white/10 font-semibold")}>
          <span className="min-w-0 truncate">{i.song ? i.song.title : t("Break")}</span><span className="shrink-0 text-sm text-white/60 tabular-nums">{i.song ? (i.song.durationMs ? clock(i.song.durationMs) : "") : `${i.breakMinutes} min`}</span></button>)}</div>}
    </StageMenu>}
  </div>;
}

/** The lines, the current one kept a little above the middle. During a break the countdown stands in its place. */
function Lyrics({ items, index, wait, center, loose, chords }: { items: ReturnType<typeof parseLyrics>; index: number; wait: { s: number; part: number } | null; center: boolean; loose: boolean; chords: boolean }) {
  const box = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null), focus = useRef<HTMLDivElement>(null);
  const [y, setY] = useState<number | null>(null);
  const place = useCallback(() => { const b = box.current, f = focus.current; if (b && f) setY(Math.round(b.clientHeight * 0.4 - (f.offsetTop + f.offsetHeight / 2))); }, []);
  const waiting = wait !== null;
  useLayoutEffect(place);
  useEffect(() => { const o = new ResizeObserver(place); if (box.current) o.observe(box.current); if (list.current) o.observe(list.current); return () => o.disconnect(); }, [place]);
  // the countdown goes right after the line that was just sung, and takes the name of the break written there
  const from = items.findIndex((i) => i.kind === "line" && i.index === index) + 1;
  const to = items.findIndex((i) => i.kind === "line" && i.index === index + 1);
  const named = waiting ? items.slice(from, to).find((i) => i.kind === "break") : undefined;
  return <div ref={box} className="relative min-h-0 flex-1 overflow-hidden" style={{ maskImage: "linear-gradient(transparent, #000 9%, #000 91%, transparent)" }}>
    <div ref={list} className={cn("absolute inset-x-0 top-0 flex flex-col px-5 font-semibold tracking-tight sm:px-[6vw]", loose ? "gap-[0.75em]" : "gap-[0.4em]", center && "items-center text-center", y !== null && "transition-transform duration-300 ease-out motion-reduce:transition-none")}
      style={{ fontSize: "var(--line)", lineHeight: 1.18, transform: `translateY(${y ?? 0}px)`, visibility: y === null ? "hidden" : undefined }}>
      {items.map((it, n) => {
        const count = waiting && n === from ? <div key="wait" ref={focus} className="flex items-center gap-[0.6em] py-[0.35em] text-left">
          <div className="grid size-[3.1em] shrink-0 place-items-center rounded-full" style={{ background: `conic-gradient(var(--now) ${wait.part * 360}deg, color-mix(in srgb, var(--ui) 25%, transparent) 0)` }}>
            <div className="grid size-[2.65em] place-items-center rounded-full bg-[var(--bg)]"><span className="text-[1.25em] leading-none text-[var(--now)] tabular-nums">{wait.s}</span></div></div>
          <span className="text-[0.55em] text-[var(--next)]">{named?.text || (index < 0 ? t("Intro") : t("Instrumental"))}</span></div> : null;
        if (it.kind === "chords") return chords ? <Wrap key={n} before={count} gap={it.gap}><div className="flex flex-wrap gap-x-[1em] text-[0.55em] text-[var(--next)]">{it.names.map((c, k) => <span key={k}>{c}</span>)}</div></Wrap> : count;
        if (it.kind !== "line") {
          if (it === named) return count;
          return <Wrap key={n} before={count} gap={it.gap}><div className="text-[0.42em] font-medium tracking-[0.08em] text-[var(--ui)] uppercase">{it.text}{it.kind === "break" && it.ms ? ` · ${clock(it.ms)}` : ""}</div></Wrap>;
        }
        const d = it.index - index, on = d === 0 && !waiting;
        return <Wrap key={n} before={count} gap={it.gap}><div ref={on ? focus : undefined} aria-current={on || undefined} className={cn("max-w-[95%] text-balance transition-[color,scale] duration-300 motion-reduce:transition-none", center ? "origin-center" : "origin-left", on && "scale-[1.05]")}
          style={{ color: `var(${on ? "--now" : d <= 0 ? "--past" : d <= 2 ? "--next" : "--later"})` }}><Words line={it} chords={chords} /></div></Wrap>;
      })}
    </div>
  </div>;
}
const Wrap = ({ before, gap, children }: { before: ReactNode; gap: boolean; children: ReactNode }) => <>{before}{gap && !before && <div className="h-[0.2em]" />}{children}</>;

function Card({ kicker, title, note, first, hint }: { kicker?: string; title: string; note?: string; first?: string; hint?: string }) {
  return <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 overflow-hidden px-6 text-center">
    {kicker && <div className="text-lg text-[var(--ui)] sm:text-2xl">{kicker}</div>}
    <div className="text-5xl leading-tight font-semibold tracking-tight text-balance sm:text-7xl">{title}</div>
    {note && <div className="line-clamp-4 max-w-3xl text-lg whitespace-pre-line text-[var(--next)] sm:text-2xl">{note}</div>}
    {first && <div className="line-clamp-2 max-w-3xl text-xl text-[var(--later)] sm:text-3xl">“{first}”</div>}
    {hint && <div className="mt-2 rounded-full border px-5 py-2.5 text-base text-[var(--ui)] sm:text-lg" style={{ borderColor: "color-mix(in srgb, var(--ui) 40%, transparent)" }}>{hint}</div>}
  </div>;
}
/** A set break: counts its minutes down from when it is shown. */
function BreakCard({ minutes, following }: { minutes: number; following?: string }) {
  const [end] = useState(() => Date.now() + minutes * 60_000);
  const [left, setLeft] = useState(minutes * 60_000);
  useEffect(() => { const i = setInterval(() => setLeft(end - Date.now()), 500); return () => clearInterval(i); }, [end]);
  return <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 px-6 text-center">
    <div className="text-lg text-[var(--ui)] sm:text-2xl">{t("Break")}</div>
    <div className="text-7xl font-semibold tracking-tight tabular-nums sm:text-9xl">{clock(left)}</div>
    {following && <div className="text-xl text-[var(--next)] sm:text-3xl">{t("Next: {title}", { title: following })}</div>}
  </div>;
}
function TimeOfDay() {
  const [d, setD] = useState(() => new Date());
  useEffect(() => { const i = setInterval(() => setD(new Date()), 5000); return () => clearInterval(i); }, []);
  return <>{String(d.getHours()).padStart(2, "0")}:{String(d.getMinutes()).padStart(2, "0")}</>;
}

function StageMenu({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.focus(); }, []);
  return <div className="absolute inset-0 z-10 flex items-end justify-center bg-black/50 font-sans sm:items-center sm:p-6" onClick={(e) => e.target === e.currentTarget && onClose()}>
    <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t("Stage menu")} className="flex max-h-[88svh] w-full max-w-2xl flex-col gap-3 overflow-y-auto rounded-t-[28px] bg-neutral-900 p-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] text-base text-white outline-none sm:rounded-[28px] sm:p-6">
      <div className="flex items-center justify-between"><h2 className="text-lg font-semibold">{t("Stage menu")}</h2><button type="button" aria-label={t("Close")} onClick={onClose} className="flex size-9 items-center justify-center rounded-full hover:bg-white/10"><X className="size-5" /></button></div>
      {children}
    </div>
  </div>;
}
const MenuButton = ({ icon, label, main, onClick }: { icon: ReactNode; label: string; main?: boolean; onClick: () => void }) =>
  <button type="button" onClick={onClick} className={cn("flex h-12 items-center justify-center gap-2 rounded-full px-3 text-sm font-medium whitespace-nowrap [&_svg]:size-4 [&_svg]:shrink-0", main ? "bg-white text-black" : "bg-white/10 hover:bg-white/15")}>{icon}{label}</button>;
const Row = ({ label, children }: { label: string; children: ReactNode }) => <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2"><span className="text-sm text-white/80">{label}</span>{children}</div>;
const Choice = ({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: [string, string][] }) =>
  <div className="flex rounded-full bg-black/40 p-1">{options.map(([v, l]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)} className={cn("rounded-full px-3 py-1.5 text-sm whitespace-nowrap", v === value ? "bg-white font-medium text-black" : "text-white/75")}>{l}</button>)}</div>;
const Stepper = ({ value, less, more, name }: { value: string; less: () => void; more: () => void; name: string }) => <div className="flex items-center gap-1 rounded-full bg-black/40 p-1">
  <button type="button" aria-label={`${name} −`} onClick={less} className="flex size-9 items-center justify-center rounded-full hover:bg-white/10"><Minus className="size-4" /></button>
  <span className="w-14 text-center text-sm tabular-nums">{value}</span>
  <button type="button" aria-label={`${name} +`} onClick={more} className="flex size-9 items-center justify-center rounded-full hover:bg-white/10"><Plus className="size-4" /></button></div>;
