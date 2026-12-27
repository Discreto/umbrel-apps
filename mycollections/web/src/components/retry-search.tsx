/**
 * Google asked for a pause during an AI search (1.25.0): when it can be searched again, and then one button to do it.
 * `until` is the end of the pause (ms); null or a time gone by means Google can be searched now.
 */
import { RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { t, locale } from "@/lib/i18n";

export function RetrySearch({ until, onRetry, disabled }: { until: number | null; onRetry: () => void; disabled?: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  const waiting = until !== null && until > now;
  useEffect(() => {
    if (!waiting) return;
    const h = setTimeout(() => setNow(Date.now()), Math.min(until - Date.now() + 250, 60_000));
    return () => clearTimeout(h);
  }, [waiting, until, now]);
  return <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-sm" role="status">
    <span className="min-w-0 flex-1 basis-48">{waiting ? t("Google asked for a pause, so this search isn't complete. You can retry at {x}.", { x: new Intl.DateTimeFormat(locale(), { hour: "2-digit", minute: "2-digit" }).format(until) })
      : t("Google was paused during this search. It can search again now.")}</span>
    <Button size="sm" disabled={waiting || disabled} onClick={onRetry}><RefreshCw />{t("Retry search")}</Button>
  </div>;
}
