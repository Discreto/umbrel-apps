/** On a voucher's page: keep it on this device with its code and PIN, to use in a shop without internet. */
import { Check, CloudDownload, CloudOff, Loader2 } from "lucide-react";
import { useState } from "react";
import { useKeepsAll } from "@/components/offline-settings";
import { Notice, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { t } from "@/lib/i18n";
import { canSave, removeSaved, saveApp, useSaved } from "@/lib/saved";
import { saveVoucher } from "@/lib/saved-vouchers";
import { notify } from "@/lib/toast";
import type { Voucher } from "@/lib/vouchers";

export function OfflineVoucher({ v }: { v: Voucher }) {
  const { user } = useAuth();
  const all = useSaved(), everything = useKeepsAll();
  const [busy, setBusy] = useState(false);
  const saved = all?.find((x) => x.id === v.id);
  const save = async () => {
    if (!user) return;
    setBusy(true);
    try { await saveApp(); await saveVoucher(user.username, v.id); notify(t("Saved. This voucher now opens on this device without internet.")); }
    catch { notify(t("Saving didn't finish. Check your connection and try again."), true); } finally { setBusy(false); }
  };
  return <Section title={<><CloudDownload className="size-4" />{t("Without internet")}</>} contentClassName="flex flex-col items-start gap-3">
    {!canSave() ? <Notice tone="warn" title={t("Open the app at its https address")}>{t("Browsers only keep copies on a device over https. Use the address in Settings → Public address on your phone.")}</Notice>
      : everything ? <p className="flex items-start gap-2 text-sm text-muted-foreground"><Check className={saved ? "mt-0.5 size-4 shrink-0 text-positive" : "hidden"} />{saved ? t("On this device, like all your vouchers. You can change that in Settings → Without internet.") : t("All your vouchers are kept on this device. This one follows by itself.")}</p>
      : saved ? <>
        <p className="flex items-center gap-2 text-sm font-medium"><Check className="size-4 shrink-0 text-positive" />{t("On this device since {x}", { x: fmtDate(saved.savedAt) })}</p>
        <p className="text-sm text-muted-foreground">{t("It updates by itself and goes away when you mark it as used or sign out. Until then, anyone using this device can see its code and PIN.")}</p>
        <Button variant="outline" onClick={() => void removeSaved(v.id)}><CloudOff />{t("Remove from this device")}</Button></>
      : <>
        <p className="text-sm text-muted-foreground">{t("Keeps this voucher on this phone, tablet or computer with its code and PIN. It opens in a shop without internet and without signing in, so anyone using this device can see them.")}{!!v.files?.length && <> {t("Photos and files are not included.")}</>}</p>
        <Button disabled={busy || !all} onClick={() => void save()}>{busy ? <Loader2 className="animate-spin" /> : <CloudDownload />}{t("Keep on this device")}</Button>
        <p className="text-sm text-muted-foreground">{t("To keep all your vouchers here, open Settings → Without internet.")}</p></>}
  </Section>;
}
