/** Settings → Calendar: a private address (iCalendar feed) of your flights that Google Calendar, Apple Calendar
 *  or Outlook subscribes to. The address is the key, so it's shown once; a new one replaces the old one. */
import { CalendarDays, Copy, ExternalLink, RefreshCw, X } from "lucide-react";
import { useEffect, useState } from "react";
import { ConfirmButton, Notice, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, errorText } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { t } from "@/lib/i18n";
import { notify } from "@/lib/toast";

interface Feed { on: boolean; createdAt: number | null; lastUsedAt: number | null; publicAddress: string }

/** Google's "add this calendar" page for a feed (it needs webcal:// and an https address). */
export const googleSubscribeUrl = (feed: string) => `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(feed.replace(/^https?:\/\//, "webcal://"))}`;

export function CalendarSettings() {
  const [feed, setFeed] = useState<Feed | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => api<Feed>("GET", "/api/calendar").then(setFeed, () => {});
  useEffect(() => { void load(); }, []);
  if (!feed) return null;
  const base = feed.publicAddress || location.origin;
  const reachable = base.startsWith("https://");

  const make = async () => {
    setBusy(true);
    try { const r = await api<{ path: string }>("POST", "/api/calendar"); setFresh(base + r.path); await load(); }
    catch (e) { notify(errorText(e), true); } finally { setBusy(false); }
  };
  const off = async () => {
    try { await api("DELETE", "/api/calendar"); setFresh(null); await load(); notify(t("Calendar address turned off")); } catch (e) { notify(errorText(e), true); }
  };
  const copy = async () => {
    if (!fresh) return;
    try { await navigator.clipboard.writeText(fresh); notify(t("Copied")); } catch { notify(t("Select the address and copy it"), true); }
  };

  return <Section title={<><CalendarDays className="size-4" />Calendar</>} contentClassName="flex flex-col gap-4"
    description="See your flights in Google Calendar (or Apple Calendar, Outlook): make a private calendar address and subscribe to it. Times, terminals, gates and delays follow your flights; seat, booking reference and notes stay here.">
    {!reachable && <Notice tone="warn" title={t("Google needs to reach this app from the internet")}>
      {t("Set a public https address under Public address (your Cloudflare tunnel) and switch off “Require Umbrel login” for MyFlights in Umbrel. The app's own sign-in keeps everything else private.")}</Notice>}

    {fresh ? <div className="flex flex-col gap-3">
      <p className="text-sm">{t("Your calendar address. It's shown only now: anyone with it can see your flights, so keep it to yourself.")}</p>
      <div className="flex flex-wrap gap-2">
        <Input readOnly value={fresh} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 font-mono text-xs" translate="no" aria-label={t("Calendar address")} />
        <Button variant="outline" onClick={() => void copy()}><Copy />{t("Copy")}</Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild><a href={googleSubscribeUrl(fresh)} target="_blank" rel="noopener noreferrer"><ExternalLink />{t("Add to Google Calendar")}</a></Button>
        <Button variant="ghost" onClick={() => setFresh(null)}>{t("Done")}</Button>
      </div>
      <p className="text-xs text-muted-foreground">{t("If the button doesn't open it: in Google Calendar on a computer, choose Other calendars → + → From URL and paste the address. Google checks it again every few hours, so a change can take up to a day to show.")}</p>
    </div>
    : feed.on ? <div className="flex flex-col gap-3">
      <p className="text-sm">{t("Calendar address on, made {x}.", { x: fmtDate(feed.createdAt!) })} {feed.lastUsedAt ? t("Last read by a calendar {x}.", { x: fmtDate(feed.lastUsedAt) }) : t("Not read by a calendar yet.")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <ConfirmButton variant="outline" size="default" confirmText="The old address stops working. Click again" onConfirm={make} disabled={busy}><RefreshCw />{t("Make a new address")}</ConfirmButton>
        <ConfirmButton variant="ghost" size="default" confirmText="Click again to turn off" onConfirm={off}><X />{t("Turn off")}</ConfirmButton>
      </div>
      <p className="text-xs text-muted-foreground">{t("The address is shown only once. If you lost it, make a new one and subscribe again; the old one stops working.")}</p>
    </div>
    : <div><Button disabled={busy} onClick={() => void make()}><CalendarDays />{t("Make calendar address")}</Button></div>}
  </Section>;
}
