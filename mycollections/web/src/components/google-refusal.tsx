/**
 * What Google answered when it refused a search (1.25.1): in a banner after a scan, and in Settings → AI. A block
 * (limit 0, plan, billing) has no retry time, because waiting doesn't help. Google's own words are shown as text only.
 */
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { t, locale } from "@/lib/i18n";
import type { GoogleRefusal } from "@/lib/collections";

const WHY: Record<string, string> = {
  zero: "Google's limit for this key's project is 0, so waiting won't help. Turn on billing for the project, or choose another Gemini model.",
  spend: "The credits or the spending limit of this key's project are used up, so waiting won't help. Top up or raise the limit in Google AI Studio.",
  month: "The monthly Google Search quota of this key's project ran out. It works again next month, or with a higher plan.",
  tier: "Google gave no quota and no waiting time, only \"check your plan and billing\". This usually means the key's project is on the free tier, which doesn't include Google Search for the newer Gemini models, or that its billing isn't active.",
};
export const blockedWhy = (r: GoogleRefusal) => WHY[r.reason ?? "tier"] ?? WHY.tier!;

/** Google's answer, field by field, and the error as it was sent. */
export function GoogleAnswer({ r }: { r: GoogleRefusal }) {
  const none = t("not given");
  const rows: [string, string][] = [
    [t("When"), new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(r.at)],
    [t("Model"), r.model], [t("Status"), `HTTP ${r.http}${r.status ? ` ${r.status}` : ""}`], [t("Quota"), r.quota || none], [t("Limit"), r.limit || none],
    [t("Wait asked for"), r.retryAfterS ? `${r.retryAfterS} s` : none], [t("Message"), r.message || none],
  ];
  return <details className="min-w-0 text-xs"><summary className="cursor-pointer font-medium select-none">{t("What Google answered")}</summary>
    <dl className="mt-1.5 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-0.5">{rows.map(([k, v]) => <div key={k} className="contents">
      <dt className="whitespace-nowrap text-muted-foreground">{k}</dt><dd className="min-w-0 [overflow-wrap:anywhere]" translate="no">{v}</dd></div>)}</dl>
    {r.body && <pre className="mt-1.5 max-h-40 overflow-y-auto rounded bg-muted p-2 font-mono text-[11px] whitespace-pre-wrap [overflow-wrap:anywhere]" translate="no">{r.body}</pre>}
  </details>;
}

export function GoogleBlocked({ r, onRetry }: { r: GoogleRefusal; onRetry?: () => void }) {
  return <div className="flex flex-col gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-2.5 text-sm" role="status">
    <p className="font-medium">{t("Google blocks this search")}</p>
    <p>{t(blockedWhy(r))}</p>
    <GoogleAnswer r={r} />
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <a href="https://aistudio.google.com/usage?timeRange=last-28-days&tab=rate-limit" target="_blank" rel="noopener noreferrer" className="whitespace-nowrap text-primary underline underline-offset-2">{t("Check in Google AI Studio")}</a>
      {onRetry && <Button size="sm" variant="outline" onClick={onRetry}><RefreshCw />{t("Retry search")}</Button>}
    </div>
  </div>;
}
