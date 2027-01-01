/** Settings → General → Without internet: keep the planned trips on this device, up to date by themselves. */
import { Check, CloudDownload, CloudOff, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Notice, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { plural, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { canSave, clearSaved, keptFor, saveApp, startKeeping, useSaved } from "@/lib/saved";
import { renewTrips, type SavedTrip } from "@/lib/saved-trips";
import { notify } from "@/lib/toast";

export function OfflineSettings() {
  const { user } = useAuth();
  const { go } = useNav();
  const saved = useSaved<SavedTrip>();
  const [on, setOn] = useState<boolean | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => { void keptFor().then((u) => setOn(!!u && u === user?.username)); }, [saved, user?.username]);
  const start = async () => {
    if (!user) return;
    setBusy(true);
    try { await saveApp(); await startKeeping(user.username); await renewTrips(user.username); notify(t("Saved. Your planned trips now open on this device without internet.")); }
    catch { await clearSaved().catch(() => undefined); notify(t("Saving didn't finish. Check your connection and try again."), true); } finally { setBusy(false); }
  };
  const last = saved?.length ? Math.max(...saved.map((x) => x.savedAt)) : null;
  return <Section title={<><CloudDownload className="size-4" />{t("Without internet")}</>} contentClassName="flex flex-col items-start gap-3">
    {!canSave() ? <Notice tone="warn" title={t("Open the app at its https address")}>{t("Browsers only keep copies on a device over https. Use the address in Settings → Public address on your phone.")}</Notice>
      : on ? <>
        <p className="flex items-center gap-2 text-sm font-medium"><Check className="size-4 shrink-0 text-positive" />{last ? plural(saved!.length, "{n} trip on this device, last updated {x}", "{n} trips on this device, last updated {x}", { x: fmtDate(last) }) : t("On. Trips are saved here as soon as you plan one.")}</p>
        <p className="text-sm text-muted-foreground">{t("They update by themselves when you open the app with a connection. Anyone using this device can read them, until you remove them or sign out.")}</p>
        <div className="flex flex-wrap gap-2">{!!saved?.length && <Button variant="outline" onClick={() => go("offline")}>{t("Open saved trips")}</Button>}
          <Button variant="outline" disabled={busy} onClick={() => void clearSaved()}><CloudOff />{t("Remove from this device")}</Button></div></>
      : <>
        <p className="text-sm text-muted-foreground">{t("Keeps your planned trips on this phone, tablet or computer: times, addresses, seats, booking references and notes. They open without internet and without signing in, so anyone using this device can read them. Maps, costs and e-mails are not included.")}</p>
        <Button disabled={busy || on === null} onClick={() => void start()}>{busy ? <Loader2 className="animate-spin" /> : <CloudDownload />}{t("Keep my planned trips here")}</Button></>}
  </Section>;
}
