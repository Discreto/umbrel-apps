/** Teach the timing: play or sing the song and tap as each line starts. Then correct single lines, and save. */
import { ArrowLeft, Check, FileAudio, Pause, Play, RotateCcw, Undo2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { parseLyrics, type Line } from "@shared/lyrics";
import { ErrorText, Loading, Notice, PageHeader, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { errorText } from "@/lib/api";
import { t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { readSongFile } from "@/lib/song-file";
import { getSong, saveOffset, saveTiming, type Song } from "@/lib/songs";
import { clock, fine, parseClock } from "@/lib/timing";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { stageKey, useWakeLock } from "@/lib/wake-lock";

export default function Teach({ id }: { id: string }) {
  const { go } = useNav();
  const [song, setSong] = useState<Song | null>(null), [missing, setMissing] = useState(false);
  useEffect(() => { getSong(id).then((r) => setSong(r.song), () => setMissing(true)); }, [id]);
  return <div className="fixed inset-0 z-40 overflow-y-auto bg-background">
    {missing ? <div className="p-6"><Notice tone="warn" title={t("This song isn't here")} action={<Button size="sm" variant="outline" onClick={() => go("songs")}>{t("Back to songs")}</Button>}>{t("It may have been deleted.")}</Notice></div>
      : song ? <Lesson song={song} onLeave={() => go(`song/${id}`)} onTry={() => go(`sing/${id}`)} /> : <Loading />}
  </div>;
}

function Lesson({ song, onLeave, onTry }: { song: Song; onLeave: () => void; onTry: () => void }) {
  const items = useMemo(() => parseLyrics(song.lyrics), [song]);
  const lines = useMemo(() => items.filter((i): i is Line => i.kind === "line"), [items]);
  const had = song.timings.some((x) => x !== null);
  const [step, setStep] = useState<"intro" | "run" | "review">(had ? "review" : "intro");
  const [taps, setTaps] = useState<(number | null)[]>(had ? song.timings : []);
  const [length, setLength] = useState<number | null>(song.durationMs);
  const [paused, setPaused] = useState(false), [now, setNow] = useState(0), [error, setError] = useState("");
  const [track, setTrack] = useState<{ url: string; name: string } | null>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const c = useRef({ base: 0, since: 0 });
  useWakeLock();
  // the song's own file, when it has one, is ready to play along
  const own = useRef("");
  useEffect(() => { let on = true; if (song.audio) readSongFile(song).then((f) => { if (on) { own.current = URL.createObjectURL(f); setTrack({ url: own.current, name: song.audio!.name || t("Song file") }); } }, () => undefined); return () => { on = false; }; }, [song]);
  const timedWithOwn = useRef(false);
  useEffect(() => () => { if (track) URL.revokeObjectURL(track.url); }, [track]);

  // a song file, when there is one, is the clock; otherwise a stopwatch
  const pos = () => Math.max(0, Math.round(track && audio.current ? audio.current.currentTime * 1000 : paused ? c.current.base : c.current.base + performance.now() - c.current.since));
  const begin = async () => {
    setError(""); setTaps([]); setPaused(false); setNow(0);
    if (track && audio.current) { audio.current.currentTime = 0; try { await audio.current.play(); } catch { setError(t("This device can't play that file. Try another, or play the song elsewhere.")); return; } }
    c.current = { base: 0, since: performance.now() };
    timedWithOwn.current = track !== null && track.url === own.current;
    setStep("run");
  };
  const stop = () => audio.current?.pause();
  const hold = () => { if (paused) { c.current.since = performance.now(); void audio.current?.play().catch(() => undefined); setPaused(false); } else { c.current.base = pos(); audio.current?.pause(); setPaused(true); } };
  const tap = () => {
    if (paused) return hold();
    const ms = pos();
    if (taps.length < lines.length) setTaps([...taps, ms]);
    else { stop(); setLength(Math.max(1000, ms)); setStep("review"); }
  };
  const undo = () => { const last = taps[taps.length - 1]; setTaps(taps.slice(0, -1)); if (track && audio.current && last != null) audio.current.currentTime = Math.max(0, last / 1000 - 3); };
  useEffect(() => { if (step !== "run") return; const i = setInterval(() => setNow(pos()), 200); return () => clearInterval(i); });
  const key = useRef((_: KeyboardEvent) => {});
  key.current = (e) => { if (step !== "run") return; const k = stageKey(e); if (!k) return; e.preventDefault(); if (k === "next" || k === "pause") tap(); else if (k === "back") undo(); else hold(); };
  useEffect(() => { const f = (e: KeyboardEvent) => key.current(e); window.addEventListener("keydown", f); return () => window.removeEventListener("keydown", f); }, []);

  const save = async (then: () => void) => {
    setError("");
    try { await saveTiming(song.id, taps, length);
      // taught with the song's own file, the two are in step
      if (timedWithOwn.current && song.audio?.offsetMs) await saveOffset(song.id, 0);
      notify(t("Timing saved")); then(); } catch (e) { setError(errorText(e)); }
  };
  const player = <audio ref={audio} src={track?.url} preload="auto" onEnded={() => { if (step === "run" && taps.length === lines.length) { setLength(Math.max(1000, pos())); setStep("review"); } }} />;

  if (step === "run") {
    const n = taps.length, line = lines[n], label = line ? items.slice(0, items.indexOf(line)).reverse().find((i) => (i.kind !== "line" && i.kind !== "chords") || (i.kind === "line" && i.index < n)) : undefined;
    return <div className="flex h-full flex-col select-none" onContextMenu={(e) => e.preventDefault()}>{player}
      <div className="flex items-center justify-between gap-2 px-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] sm:px-6">
        <Button variant="ghost" onClick={() => { stop(); setTaps(had ? song.timings : []); setStep(had ? "review" : "intro"); }}><X />{t("Stop")}</Button>
        <span className="text-sm text-muted-foreground tabular-nums">{clock(now)} · {Math.min(n + 1, lines.length)} / {lines.length}</span>
        <Button variant="ghost" onClick={hold}>{paused ? <Play /> : <Pause />}{paused ? t("Go on") : t("Pause")}</Button></div>
      <button type="button" onPointerDown={(e) => { if (e.button) return; e.preventDefault(); tap(); }} className="flex min-h-0 flex-1 touch-none flex-col items-center justify-center gap-6 overflow-hidden px-6 text-center outline-none">
        <span className="line-clamp-2 min-h-8 max-w-4xl text-xl text-subdued sm:text-2xl" translate="no">{lines[n - 1]?.text ?? ""}</span>
        <span className="eyebrow min-h-4 text-muted-foreground">{label && label.kind !== "line" && label.kind !== "chords" ? <span translate="no">{label.text}</span> : null}</span>
        {line ? <span className="max-w-5xl text-4xl leading-tight font-semibold tracking-tight text-balance sm:text-6xl" translate="no">{line.text}</span>
          : <span className="text-4xl font-semibold tracking-tight sm:text-6xl">{t("Tap when the song ends")}</span>}
        <span className="line-clamp-2 min-h-8 max-w-4xl text-xl text-muted-foreground sm:text-2xl" translate="no">{lines[n + 1]?.text ?? ""}</span>
        <span className="mt-4 rounded-full bg-primary px-6 py-3 text-base font-medium text-primary-foreground">{paused ? t("Paused. Tap to go on.") : line ? t("Tap when this line starts") : t("The song has ended")}</span>
      </button>
      <div className="flex justify-center px-4 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]"><Button size="lg" variant="outline" disabled={!n} onClick={undo}><Undo2 />{t("Undo the last tap")}</Button></div>
    </div>;
  }

  return <div className="mx-auto max-w-3xl px-4 pt-[calc(env(safe-area-inset-top)+1rem)] pb-[calc(env(safe-area-inset-bottom)+2rem)] sm:pt-8">{player}
    <Button variant="ghost" className="mb-4 -ml-2" onClick={onLeave}><ArrowLeft /><span className="max-w-60 truncate" translate="no">{song.title}</span></Button>
    {step === "intro" ? <>
      <PageHeader title={t("Teach the timing")} description={t("Do this once per song. On stage the lyrics then follow by themselves and count down the breaks.")} />
      <Section title={t("How it works")} contentClassName="flex flex-col gap-5">
        <ol className="list-decimal space-y-2 pl-5 text-sm">
          <li>{t("Play the song, on this device or another one, or just sing it.")}</li>
          <li>{t("Press Start at the first sound, and tap as each line begins. During a solo, wait.")}</li>
          <li>{t("After the last line, tap once more when the song ends.")}</li></ol>
        <div className="flex flex-col items-start gap-2 border-t pt-4"><div className="text-sm font-medium">{t("Play a song file from this device (optional)")}</div>
          <p className="text-sm text-muted-foreground">{song.audio ? t("It starts together with the timing, which makes it exact.") : t("It starts together with the timing, which makes it exact. The file stays on this device; it isn't uploaded.")}</p>
          <div className="flex max-w-full flex-wrap items-center gap-2"><Button asChild variant="outline"><label className="cursor-pointer"><FileAudio />{track ? t("Choose another") : t("Choose a file")}<input type="file" accept="audio/*" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) { setTrack({ url: URL.createObjectURL(f), name: f.name }); setError(""); } e.target.value = ""; }} /></label></Button>
            {track && <><span className="max-w-60 truncate text-sm" translate="no">{track.name}</span><Button size="icon-sm" variant="ghost" aria-label={t("Remove file")} onClick={() => setTrack(null)}><X /></Button></>}</div></div>
        <ErrorText msg={error} />
        <div><Button size="lg" onClick={() => void begin()}><Play />{t("Start")}</Button></div>
      </Section></>
    : <>
      <PageHeader title={t("Check the timing")} description={t("Correct a line that came early or late, or teach it again. An empty time is filled in between its neighbours.")}
        action={<><Button variant="outline" onClick={() => setStep("intro")}><RotateCcw />{t("Teach again")}</Button><Button variant="outline" onClick={() => void save(onTry)}><Play />{t("Save and try")}</Button><Button onClick={() => void save(onLeave)}><Check />{t("Save")}</Button></>} />
      <ErrorText msg={error} />
      <div className="mt-2 flex flex-col divide-y rounded-xl border bg-card">
        {lines.map((l, i) => <div key={i} className={cn("flex items-center gap-3 px-3 py-2", i > 0 && l.gap && "border-t-4")}><TimeInput label={t("Time of line {n}", { n: i + 1 })} value={taps[i] ?? null} onChange={(v) => setTaps(lines.map((_, k) => (k === i ? v : taps[k] ?? null)))} /><span className="min-w-0 flex-1 text-sm break-words" translate="no">{l.text}</span></div>)}
        <div className="flex items-center gap-3 px-3 py-2"><TimeInput label={t("End of the song")} value={length} onChange={setLength} /><span className="text-sm font-medium">{t("End of the song")}</span></div>
      </div></>}
  </div>;
}

function TimeInput({ label, value, onChange }: { label: string; value: number | null; onChange: (v: number | null) => void }) {
  const [v, setV] = useState(value === null ? "" : fine(value));
  useEffect(() => setV(value === null ? "" : fine(value)), [value]);
  const done = () => { if (value !== null && v === fine(value)) return; if (!v.trim()) return onChange(null); const ms = parseClock(v); if (ms === null) setV(value === null ? "" : fine(value)); else onChange(ms); };
  return <Input aria-label={label} value={v} onChange={(e) => setV(e.target.value)} onBlur={done} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} placeholder="–" maxLength={8} className="h-8 w-20 shrink-0 text-center tabular-nums" />;
}
