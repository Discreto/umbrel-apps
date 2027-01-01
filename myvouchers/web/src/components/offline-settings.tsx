/** Settings → General → Without internet: keep every voucher on this device, new ones too. */
import { Check, CloudDownload, CloudOff, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Notice, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { plural, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { canSave, clearSaved, keptFor, saveApp, startKeeping, useSaved } from "@/lib/saved";
import { renewAll } from "@/lib/saved-vouchers";
import { notify } from "@/lib/toast";

/** Whether this person keeps all vouchers on this device (null = still looking). */
export function useKeepsAll(): boolean | null {
  const { user } = useAuth();
  const saved = useSaved();
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => { void keptFor().then((u) => setOn(!!u && u === user?.username)); }, [saved, user?.username]);
  return on;
}

export function OfflineSettings() {
  const { user } = useAuth();
  const { go } = useNav();
  const saved = useSaved(), on = useKeepsAll();
  const [busy, setBusy] = useState(false);
  const n = saved?.length ?? 0;
  const start = async () => {
    if (!user) return;
    setBusy(true);
    try {
      await saveApp(); await startKeeping(user.username);
      const left = await renewAll(user.username);
      notify(left ? plural(left, "Saved. {n} more voucher follows when you open the app again in 10 minutes.", "Saved. {n} more vouchers follow when you open the app again in 10 minutes.") : t("Saved. Your vouchers now open on this device without internet."));
    } catch { notify(t("Saving didn't finish. Check your connection and try again."), true); } finally { setBusy(false); }
  };
  return <Section title={<><CloudDownload className="size-4" />{t("Without internet")}</>} contentClassName="flex flex-col items-start gap-3">
    {!canSave() ? <Notice tone="warn" title={t("Open the app at its https address")}>{t("Browsers only keep copies on a device over https. Use the address in Settings → Public address on your phone.")}</Notice>
      : on ? <>
        <p className="flex items-center gap-2 text-sm font-medium"><Check className="size-4 shrink-0 text-positive" />{busy ? t("Saving…") : plural(n, "On. {n} voucher on this device", "On. {n} vouchers on this device")}</p>
        <p className="text-sm text-muted-foreground">{t("New and changed vouchers are added by themselves when you open the app with a connection; used and expired ones go away. Anyone using this device can see the codes and PINs, until you remove them or sign out.")}</p>
        <div className="flex flex-wrap gap-2">{n > 0 && <Button variant="outline" onClick={() => go("offline")}>{t("Open saved vouchers")}</Button>}
          <Button variant="outline" disabled={busy} onClick={() => void clearSaved()}><CloudOff />{t("Remove from this device")}</Button></div></>
      : <>
        <p className="text-sm text-muted-foreground">{t("Keeps all your vouchers on this phone, tablet or computer with their codes and PINs, and adds new ones by itself. They open without internet and without signing in, so anyone using this device can see them. Photos and files are not included.")}</p>
        {n > 0 && <p className="text-sm text-muted-foreground">{plural(n, "{n} voucher you chose yourself is on this device now.", "{n} vouchers you chose yourself are on this device now.")}</p>}
        <Button disabled={busy || on === null} onClick={() => void start()}>{busy ? <Loader2 className="animate-spin" /> : <CloudDownload />}{t("Keep all my vouchers here")}</Button></>}
  </Section>;
}
