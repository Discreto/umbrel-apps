/** A song's own sound file on its page: add, hear, line it up with the lyrics, remove. */
import { FileAudio, Loader2, Minus, Plus } from "lucide-react";
import { useState } from "react";
import { ConfirmButton, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { errorText } from "@/lib/api";
import { currentLang, t } from "@/lib/i18n";
import { lengthOf, megabytes, useSongFile } from "@/lib/song-file";
import { addAudio, inputOf, MAX_AUDIO, removeAudio, saveOffset, saveSong, type Song } from "@/lib/songs";
import { notify } from "@/lib/toast";

export const seconds = (ms: number) => `${ms > 0 ? "+" : ""}${(ms / 1000).toLocaleString(currentLang(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;

export function SongFileSection({ song, onChange }: { song: Song; onChange: (s: Song) => void }) {
  const url = useSongFile(song);
  const [part, setPart] = useState<number | null>(null);
  const file = song.audio;
  const add = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > MAX_AUDIO) return notify(t("A song file can be at most 60 MB."), true);
    setPart(0);
    try {
      const length = song.durationMs ? null : await lengthOf(f);
      let s = await addAudio(song.id, f, setPart);
      if (length && length >= 1000 && length <= 3_600_000) s = await saveSong(s.id, { ...inputOf(s), durationMs: length });
      onChange(s); notify(t("Song file added"));
    } catch (e) { notify(errorText(e), true); } finally { setPart(null); }
  };
  const shift = async (ms: number) => { try { onChange(await saveOffset(song.id, ms)); } catch (e) { notify(errorText(e), true); } };
  const pick = (label: string, main: boolean) => <Button asChild variant={main ? "default" : "outline"}><label className="cursor-pointer"><FileAudio />{label}<input type="file" accept="audio/*,.mp3,.m4a,.flac,.ogg,.opus,.wav" className="sr-only" onChange={(e) => { void add(e.target.files?.[0]); e.target.value = ""; }} /></label></Button>;
  return <Section title={<><FileAudio className="size-4" />{t("Song file")}</>} contentClassName="flex flex-col items-start gap-4">
    {part !== null ? <div className="flex w-full flex-col gap-2"><span className="flex items-center gap-2 text-sm"><Loader2 className="size-4 animate-spin" />{t("Adding… {n}%", { n: Math.round(part * 100) })}</span><Progress value={part * 100} /></div>
      : file ? <>
        <p className="w-full truncate text-sm"><span className="font-medium" translate="no">{file.name || t("Song file")}</span> <span className="text-muted-foreground">· {megabytes(file.bytes)}</span></p>
        {url ? <audio controls preload="metadata" src={url} className="h-10 w-full" /> : url === null && <p className="text-sm text-muted-foreground">{t("Not within reach now.")}</p>}
        {song.timed && <div className="flex w-full flex-wrap items-center justify-between gap-2"><span className="text-sm">{t("Lyrics come later or earlier")}</span>
          <div className="flex items-center gap-1"><Button size="icon-sm" variant="outline" aria-label={t("Lyrics earlier")} onClick={() => void shift(file.offsetMs - 200)}><Minus /></Button>
            <span className="w-16 text-center text-sm tabular-nums">{seconds(file.offsetMs)}</span><Button size="icon-sm" variant="outline" aria-label={t("Lyrics later")} onClick={() => void shift(file.offsetMs + 200)}><Plus /></Button></div></div>}
        <div className="flex flex-wrap gap-2">{pick(t("Replace"), false)}<ConfirmButton size="default" onConfirm={() => void removeAudio(song.id).then((s) => { onChange(s); notify(t("Song file removed")); }, (e) => notify(errorText(e), true))}>{t("Remove file")}</ConfirmButton></div></>
      : <><p className="text-sm text-muted-foreground">{t("Add the recording you sing with, like an MP3 you bought or a backing track. It stays on your Umbrel, plays on stage while the lyrics follow, and can be downloaded with them.")}</p>{pick(t("Add a song file"), true)}</>}
  </Section>;
}
