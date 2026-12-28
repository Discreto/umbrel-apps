/** Settings: payment reminders on your phone (ntfy), and a private address your own calendar app can subscribe to. */
import { Bell, CalendarDays, Copy, ExternalLink, RefreshCw, Send, X } from "lucide-react";
import { useEffect, useState } from "react";
import { ConfirmButton, Field, FormGrid, Notice, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { currentLang, dateText, t } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

const lang = () => (currentLang() === "pt-PT" ? "pt" : "en");
interface Phone { available: boolean; server: string; topic: string; tokenSet: boolean }

export function PhoneNotifications() {
  const toast = useToast();
  const { withReauth } = useAuth();
  const [s, setS] = useState<Phone | null>(null);
  const [f, setF] = useState({ server: "", topic: "", token: "" });
  const [busy, setBusy] = useState(false);
  const show = (x: Phone) => { setS(x); setF({ server: x.server, topic: x.topic, token: "" }); };
  useEffect(() => { api<Phone>("/subscriptions/phone").then(show, () => {}); }, []);
  if (!s?.available) return null;
  const save = async (extra: { token?: null } = {}) => {
    setBusy(true);
    try { show(await withReauth(() => api<Phone>("/subscriptions/phone", { method: "PUT", json: { server: f.server, topic: f.topic, lang: lang(), ...(f.token.trim() ? { token: f.token.trim() } : {}), ...extra } }))); toast(t("Saved")); }
    catch (e) { toast(t((e as Error).message), true); } finally { setBusy(false); }
  };
  const test = async () => { try { await api("/subscriptions/phone/test", { method: "POST" }); toast(t("Test notification sent")); } catch (e) { toast(t((e as Error).message), true); } };
  return <Section title={<><Bell className="size-4" />{t("Notifications")}</>} contentClassName="flex flex-col gap-4"
    description={t("Reminders of a payment, or to cancel a subscription, on your phone. Install the ntfy app and subscribe to the same topic. They contain the name, the amount and the date: anyone who knows the topic on ntfy.sh can read them, so use a long random one or your own ntfy server.")}>
    <FormGrid className="lg:grid-cols-2">
      <Field label={t("ntfy server")} hint={t("https://ntfy.sh, or your own (e.g. the ntfy app on Umbrel)")}><Input value={f.server} onChange={(e) => setF({ ...f, server: e.target.value })} spellCheck={false} maxLength={300} /></Field>
      <Field label={t("Topic")} hint={<button type="button" className="underline underline-offset-2" onClick={() => setF({ ...f, topic: `myfinances-${[...crypto.getRandomValues(new Uint8Array(10))].map((b) => b.toString(16).padStart(2, "0")).join("")}` })}>{t("Make a random topic")}</button>}>
        <Input value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value })} spellCheck={false} maxLength={64} placeholder="myfinances-…" translate="no" /></Field>
      <Field label={s.tokenSet ? `${t("Access token (optional)")} (${t("saved")})` : t("Access token (optional)")} hint={t("Only for protected topics on your own server (tk_…).")}>
        <Input type="password" value={f.token} onChange={(e) => setF({ ...f, token: e.target.value })} placeholder={s.tokenSet ? t("Leave empty to keep it") : "tk_…"} autoComplete="off" /></Field>
    </FormGrid>
    <p className="text-xs text-muted-foreground">{t("Choose when under “Remind me” on each subscription. Notifications are written in the language this app shows now.")}</p>
    <div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={() => void save()}>{t("Save")}</Button>
      <Button variant="outline" disabled={!s.topic} onClick={() => void test()}><Send />{t("Send a test")}</Button>
      {s.tokenSet && <Button variant="ghost" disabled={busy} onClick={() => void save({ token: null })}>{t("Remove token")}</Button>}</div>
  </Section>;
}

interface Feed { available: boolean; on: boolean; createdAt: number | null; lastUsedAt: number | null; path: string | null; publicAddress: string }
const day = (ms: number) => dateText(new Date(ms).toISOString().slice(0, 10));

export function CalendarAddress() {
  const toast = useToast();
  const { withReauth } = useAuth();
  const [feed, setFeed] = useState<Feed | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => api<Feed>("/subscriptions/calendar").then(setFeed, () => {});
  useEffect(() => { void load(); }, []);
  if (!feed?.available) return null;
  const base = feed.publicAddress || location.origin, address = feed.path ? base + feed.path : null;
  const make = async () => {
    setBusy(true);
    try { await withReauth(() => api("/subscriptions/calendar", { method: "POST", json: { lang: lang() } })); await load(); } catch (e) { toast(t((e as Error).message), true); } finally { setBusy(false); }
  };
  const off = async () => { try { await api("/subscriptions/calendar", { method: "DELETE" }); await load(); toast(t("Calendar address turned off")); } catch (e) { toast(t((e as Error).message), true); } };
  const copy = async () => { try { await navigator.clipboard.writeText(address!); toast(t("Copied")); } catch { toast(t("Select the address and copy it"), true); } };
  return <Section title={<><CalendarDays className="size-4" />{t("Subscriptions in your calendar")}</>} contentClassName="flex flex-col gap-4"
    description={t("A private address that Google Calendar, Apple Calendar or Outlook can subscribe to. It lists your subscription payments and the days you want to cancel something, and nothing else.")}>
    {!base.startsWith("https://") && <Notice tone="warn" title={t("Google needs to reach this app from the internet")}>{t("Set a public https address under Connections → Public address and switch off “Require Umbrel login” for MyFinances in Umbrel. The app's own sign-in keeps everything else private.")}</Notice>}
    {feed.on ? <div className="flex flex-col gap-3">
      <p className="text-sm">{t("Calendar address on, made {x}.", { x: day(feed.createdAt!) })} {feed.lastUsedAt ? t("Last read by a calendar {x}.", { x: day(feed.lastUsedAt) }) : t("Not read by a calendar yet.")}</p>
      {address && <><div className="flex flex-wrap gap-2">
        <Input readOnly value={address} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 font-mono text-xs" translate="no" aria-label={t("Calendar address")} />
        <Button variant="outline" onClick={() => void copy()}><Copy />{t("Copy")}</Button></div>
        <p className="text-xs text-muted-foreground">{t("Anyone with this address can see your subscriptions and what they cost: share it only with people you trust.")}</p></>}
      <div className="flex flex-wrap items-center gap-2">
        {address && <Button asChild><a href={`https://calendar.google.com/calendar/render?cid=${encodeURIComponent(address.replace(/^https?:\/\//, "webcal://"))}`} target="_blank" rel="noopener noreferrer"><ExternalLink />{t("Add to Google Calendar")}</a></Button>}
        <ConfirmButton variant="outline" size="default" confirmText="The old address stops working. Click again" onConfirm={() => void make()} disabled={busy}><RefreshCw />{t("Make a new address")}</ConfirmButton>
        <ConfirmButton variant="ghost" size="default" confirmText="Click again to turn off" onConfirm={() => void off()}><X />{t("Turn off")}</ConfirmButton></div>
    </div> : <div><Button disabled={busy} onClick={() => void make()}><CalendarDays />{t("Make calendar address")}</Button></div>}
  </Section>;
}
