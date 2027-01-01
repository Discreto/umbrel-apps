/** Where a song's own sound file plays from: the copy on this device, or else the app. */
import { useEffect, useState } from "react";
import { currentLang } from "./i18n";
import { getAudio } from "./downloads";
import { audioUrl, type Song } from "./songs";

/** null = no file, or none within reach; undefined = still looking. */
export function useSongFile(song: Pick<Song, "id" | "audio"> | null): string | null | undefined {
  const [found, setFound] = useState<{ id: string; url: string | null } | null>(null);
  const id = song?.id, file = song?.audio?.id;
  useEffect(() => {
    if (!id || !file) return;
    let on = true, made = "";
    void getAudio(file).then((blob) => {
      if (!on) return;
      if (blob) made = URL.createObjectURL(blob);
      setFound({ id: file, url: made || (navigator.onLine ? `${audioUrl(id)}?v=${file}` : null) });
    });
    return () => { on = false; if (made) URL.revokeObjectURL(made); };
  }, [id, file]);
  return !file ? null : found?.id === file ? found.url : undefined;
}
/** The file itself, to listen to for its chords. */
export async function readSongFile(song: Song): Promise<Blob> {
  const kept = await getAudio(song.audio!.id);
  if (kept) return kept;
  const r = await fetch(audioUrl(song.id), { credentials: "same-origin" });
  if (!r.ok) throw new Error(String(r.status));
  return r.blob();
}
/** How long a chosen file plays, null when this device can't tell. */
export function lengthOf(file: Blob): Promise<number | null> {
  return new Promise((ok) => {
    const a = new Audio(), url = URL.createObjectURL(file);
    const done = (ms: number | null) => { clearTimeout(late); URL.revokeObjectURL(url); a.removeAttribute("src"); ok(ms); };
    const late = setTimeout(() => done(null), 8000);
    a.onloadedmetadata = () => done(Number.isFinite(a.duration) ? Math.round(a.duration * 1000) : null);
    a.onerror = () => done(null);
    a.preload = "metadata"; a.src = url;
  });
}
export const megabytes = (bytes: number) => `${(bytes / 1_048_576).toLocaleString(currentLang(), { maximumFractionDigits: bytes < 10_485_760 ? 1 : 0 })} MB`;
