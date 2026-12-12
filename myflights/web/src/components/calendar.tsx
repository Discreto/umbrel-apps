/** Settings → Calendar: a private address (iCalendar feed) of your flights that Google Calendar, Apple Calendar
 *  or Outlook subscribes to. The address is the key: it stays visible to its owner here; a new one replaces the old one. */
import { CalendarDays, Copy, ExternalLink, RefreshCw, X } from "lucide-react";
import { useEffect, useState } from "react";
import { ConfirmButton, Notice, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, errorText } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { t } from "@/lib/i18n";
import { notify } from "@/lib/toast";

interface Feed { on: boolean; createdAt: number | null; lastUsedAt: number | null; path: string | null; publicAddress: string }

/** Google's "add this calendar" page for a feed (it needs webcal:// and an https address). */
export const googleSubscribeUrl = (feed: string) => `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(feed.replace(/^https?:\/\//, "webcal://"))}`;

export function CalendarSettings() {
  const [feed, setFeed] = useState<Feed | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => api<Feed>("GET", "/api/calendar").then(setFeed, () => {});
  useEffect(() => { void load(); }, []);
  if (!feed) return null;
  const base = feed.publicAddress || location.origin;
  const reachable = base.startsWith("https://");
  const address = feed.path ? base + feed.path : null;

  const make = async () => {
    setBusy(true);
    try { await api("POST", "/api/calendar"); await load(); }
    catch (e) { notify(errorText(e), true); } finally { setBusy(false); }
  };
  const off = async () => {
    try { await api("DELETE", "/api/calendar"); await load(); notify(t("Calendar address turned off")); } catch (e) { notify(errorText(e), true); }
  };
  const copy = async () => {
    if (!address) return;
    try { await navigator.clipboard.writeText(address); notify(t("Copied")); } catch { notify(t("Select the address and copy it"), true); }
  };

  return <Section title={<><CalendarDays className="size-4" />Calendar address</>} contentClassName="flex flex-col gap-4"
    description="A private address any calendar app can subscribe to (Apple Calendar, Outlook, or Google for someone who doesn't use your calendars). Calendars read it again every few hours. Seat, booking reference and notes stay here.">
    {!reachable && <Notice tone="warn" title={t("Google needs to reach this app from the internet")}>
      {t("Set a public https address under Public address (your Cloudflare tunnel) and switch off “Require Umbrel login” for MyFlights in Umbrel. The app's own sign-in keeps everything else private.")}</Notice>}

    {feed.on ? <div className="flex flex-col gap-3">
      <p className="text-sm">{t("Calendar address on, made {x}.", { x: fmtDate(feed.createdAt!) })} {feed.lastUsedAt ? t("Last read by a calendar {x}.", { x: fmtDate(feed.lastUsedAt) }) : t("Not read by a calendar yet.")}</p>
      {address ? <>
        <div className="flex flex-wrap gap-2">
          <Input readOnly value={address} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 font-mono text-xs" translate="no" aria-label={t("Calendar address")} />
          <Button variant="outline" onClick={() => void copy()}><Copy />{t("Copy")}</Button>
        </div>
        <p className="text-xs text-muted-foreground">{t("Anyone with this address can see your flights: share it only with people you trust, e.g. to add it to their own Google Calendar.")}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild><a href={googleSubscribeUrl(address)} target="_blank" rel="noopener noreferrer"><ExternalLink />{t("Add to Google Calendar")}</a></Button>
          <ConfirmButton variant="outline" size="default" confirmText="The old address stops working. Click again" onConfirm={make} disabled={busy}><RefreshCw />{t("Make a new address")}</ConfirmButton>
          <ConfirmButton variant="ghost" size="default" confirmText="Click again to turn off" onConfirm={off}><X />{t("Turn off")}</ConfirmButton>
        </div>
        <p className="text-xs text-muted-foreground">{t("Add it in Google Calendar on a computer (the phone app can't add calendars by address): the button above, or Other calendars → + → From URL and paste the address. Google checks it again every few hours, so a change can take up to a day to show.")}</p>
      </> : <>
        <p className="text-sm text-muted-foreground">{t("This address was made before it could be shown again. Make a new one to see it here, then subscribe with the new one.")}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Button disabled={busy} onClick={() => void make()}><RefreshCw />{t("Make a new address")}</Button>
          <ConfirmButton variant="ghost" size="default" confirmText="Click again to turn off" onConfirm={off}><X />{t("Turn off")}</ConfirmButton>
        </div>
      </>}
    </div>
    : <div><Button disabled={busy} onClick={() => void make()}><CalendarDays />{t("Make calendar address")}</Button></div>}
  </Section>;
}
