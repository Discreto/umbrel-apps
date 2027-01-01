/** The apps that can get their keys here: whether each one is connected, and which keys it has. */
import { Loading, Notice, PageHeader } from "@/components/kit/blocks";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { t } from "@/lib/i18n";
import { connected, useKeys } from "@/lib/keys";
import { cn } from "@/lib/utils";
import { APPS, serviceOf } from "../../../server/src/shared/services";

export default function Apps() {
  const { isAdmin } = useAuth(), { data, problem } = useKeys();
  const head = <PageHeader title={t("Apps")} description={t("Each app keeps an encrypted copy of its keys, so it also works when MyKeys is off.")} />;
  if (!isAdmin) return <>{head}<Notice>{t("An admin looks after the keys.")}</Notice></>;
  if (!data) return <>{head}{problem ? <Notice tone="warn">{problem}</Notice> : <Loading />}</>;
  return <>{head}<Card className="gap-0 divide-y py-0">{APPS.map((a) => {
    const s = data.apps.find((x) => x.id === a.id), on = connected(s?.seenAt ?? null), has = s?.has ?? [];
    return <div key={a.id} className="flex items-center gap-4 px-5 py-3.5">
      <div className="min-w-0 flex-1"><div className="font-medium" translate="no">{a.name}</div>
        <div className="text-sm text-muted-foreground">{!s?.seenAt ? t("Waiting for its update") : has.length ? <span translate="no">{has.map((x) => serviceOf(x)?.name).join(", ")}</span> : t("No keys yet")}</div>
        {s?.seenAt && !on && <div className="text-sm text-muted-foreground">{t("Last seen {x}", { x: fmtDate(s.seenAt) })}</div>}</div>
      <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", on ? "bg-positive/10 text-positive" : "bg-muted text-muted-foreground")}>{t(on ? "Connected" : s?.seenAt ? "Not reached" : "Not connected")}</span>
    </div>; })}</Card></>;
}
