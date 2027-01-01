/** Settings → General → Without internet: keep every song and setlist on this device, new ones too. */
import { Check, CloudDownload, CloudOff, Loader2 } from "lucide-react";
import { useState } from "react";
import { Notice, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { canDownload, clearDownloads, renewAll, saveApp, startKeeping, useDownloads } from "@/lib/downloads";
import { plural, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";

export function OfflineSettings() {
  const { user } = useAuth();
  const { go } = useNav();
  const here = useDownloads();
  const [busy, setBusy] = useState(false);
  const on = !!here?.keeper && here.keeper === user?.username, any = !!here && here.sets.length + here.songs.length > 0;
  const start = async () => {
    if (!user) return;
    setBusy(true);
    try { await saveApp(); await startKeeping(user.username); await renewAll(user.username); notify(t("Saved. Your songs and setlists now open on this device without internet.")); }
    catch { notify(t("Saving didn't finish. It goes on by itself the next time you open the app with a connection."), true); } finally { setBusy(false); }
  };
  return <Section title={<><CloudDownload className="size-4" />{t("Without internet")}</>} contentClassName="flex flex-col items-start gap-3">
    {!canDownload() ? <Notice tone="warn" title={t("Open the app at its https address")}>{t("Browsers only allow downloads, and keeping the screen on, over https. Use the address in Settings → Public address on the device you take on stage.")}</Notice>
      : on ? <>
        <p className="flex items-center gap-2 text-sm font-medium"><Check className="size-4 shrink-0 text-positive" />{busy ? t("Saving…") : `${plural(here.songs.length, "On. {n} song", "On. {n} songs")}, ${plural(here.sets.length, "{n} setlist on this device", "{n} setlists on this device")}`}</p>
        <p className="text-sm text-muted-foreground">{t("New and changed songs and setlists are saved by themselves when you open the app with a connection. Anyone using this device can read them, until you remove them or sign out.")}</p>
        <div className="flex flex-wrap gap-2">{any && <Button variant="outline" onClick={() => go("offline")}>{t("Open saved songs")}</Button>}
          <Button variant="outline" disabled={busy} onClick={() => void clearDownloads()}><CloudOff />{t("Remove from this device")}</Button></div></>
      : <>
        <p className="text-sm text-muted-foreground">{t("Keeps all your songs and setlists on this phone, tablet or computer, and adds new ones by itself. They open without internet and without signing in, so anyone using this device can read them.")}</p>
        <Button disabled={busy || !here} onClick={() => void start()}>{busy ? <Loader2 className="animate-spin" /> : <CloudDownload />}{t("Keep all my songs here")}</Button></>}
  </Section>;
}
