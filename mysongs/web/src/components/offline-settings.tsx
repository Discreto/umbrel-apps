/** Settings → General → Without internet: keep every song and setlist on this device, new ones too. */
import { Check, CloudDownload, CloudOff, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { TakeAlong } from "@/components/take-along";
import { Notice, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { ALL_PARTS, canDownload, clearDownloads, renewAll, saveApp, startKeeping, useDownloads, type Parts } from "@/lib/downloads";
import { plural, t } from "@/lib/i18n";
import { listSongs, type SongSummary } from "@/lib/songs";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";

export function OfflineSettings() {
  const { user } = useAuth();
  const { go } = useNav();
  const here = useDownloads();
  const [busy, setBusy] = useState(false), [chosen, setChosen] = useState<Parts>(ALL_PARTS), [files, setFiles] = useState<{ n: number; all: number } | null>(null), [songs, setSongs] = useState<SongSummary[]>([]);
  useEffect(() => { if (canDownload()) listSongs().then(setSongs, () => undefined); }, []);
  const on = !!here?.keeper && here.keeper === user?.username, any = !!here && here.sets.length + here.songs.length > 0;
  const parts = on ? here.parts : chosen;
  const start = async (p: Parts) => {
    if (!user) return;
    setBusy(true);
    try { await saveApp(); await startKeeping(user.username, p); const missed = await renewAll(user.username, (n, all) => setFiles({ n, all }));
      if (missed) notify(t("Your songs are saved, but not every song file. Check your connection and the free space on this device. It tries again the next time you open the app."), true); else notify(t("Saved. Your songs and setlists now open on this device without internet.")); }
    catch { notify(t("Saving didn't finish. It goes on by itself the next time you open the app with a connection."), true); } finally { setBusy(false); setFiles(null); }
  };
  return <Section title={<><CloudDownload className="size-4" />{t("Without internet")}</>} contentClassName="flex flex-col items-start gap-3">
    {!canDownload() ? <Notice tone="warn" title={t("Open the app at its https address")}>{t("Browsers only allow downloads, and keeping the screen on, over https. Use the address in Settings → Public address on the device you take on stage.")}</Notice>
      : on ? <>
        <p className="flex items-center gap-2 text-sm font-medium"><Check className="size-4 shrink-0 text-positive" />{files ? t("Song file {n1} of {n2}…", { n1: files.n + 1, n2: files.all }) : busy ? t("Saving…") : `${plural(here.songs.length, "On. {n} song", "On. {n} songs")}, ${plural(here.sets.length, "{n} setlist on this device", "{n} setlists on this device")}`}</p>
        <p className="text-sm text-muted-foreground">{t("New and changed songs and setlists are saved by themselves when you open the app with a connection. Anyone using this device can read them, until you remove them or sign out.")}</p>
        <TakeAlong parts={parts} onChange={(p) => void start(p)} songs={songs} disabled={busy} />
        <div className="flex flex-wrap gap-2">{any && <Button variant="outline" onClick={() => go("offline")}>{t("Open saved songs")}</Button>}
          <Button variant="outline" disabled={busy} onClick={() => void clearDownloads()}><CloudOff />{t("Remove from this device")}</Button></div></>
      : <>
        <p className="text-sm text-muted-foreground">{t("Keeps all your songs and setlists on this phone, tablet or computer, and adds new ones by itself. They open without internet and without signing in, so anyone using this device can read them.")}</p>
        <TakeAlong parts={parts} onChange={setChosen} songs={songs} disabled={busy} />
        <Button disabled={busy || !here} onClick={() => void start(chosen)}>{busy ? <Loader2 className="animate-spin" /> : <CloudDownload />}{t("Keep all my songs here")}</Button></>}
  </Section>;
}
