/**
 * "Tell me when it streams": the bell on a title's page, the titles you follow, and where the phone notifications
 * go (ntfy and/or a Home Assistant webhook; the same screen as MyParcels and CV Matcher). The server checks every
 * 6 hours, anywhere in the world (server/alerts.js, server/notify.js).
 */
import { Bell, BellOff, BellRing, Send, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { EmptyState, Field, FormGrid, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { dateLabel } from "@/lib/countries";
import { currentLang, t } from "@/lib/i18n";
import { notify } from "@/lib/toast";

export interface Alert { type: "movie" | "tv"; id: string; season: number | null; name: string; createdAt: number; checkedAt: number | null; notifiedAt: number | null; found: string }

let cache: Alert[] | null = null;
const listeners = new Set<(a: Alert[]) => void>();
const publish = (a: Alert[]) => { cache = a; listeners.forEach((f) => f(a)); };
export function useAlerts() {
  const [a, setA] = useState<Alert[] | null>(cache);
  useEffect(() => {
    listeners.add(setA);
    if (!cache) api<{ alerts: Alert[] }>("api/alerts").then((r) => publish(r.alerts), () => publish([]));
    return () => { listeners.delete(setA); };
  }, []);
  return a;
}
const key = (a: { type: string; id: string; season: number | null }) => `${a.type}/${a.id}/${a.season ?? -1}`;
async function follow(t0: { type: "movie" | "tv"; id: string; season: number | null; name: string }) {
  const r = await api<{ alerts: Alert[] }>("api/alerts", { method: "POST", body: { type: t0.type, id: Number(t0.id), ...(t0.type === "tv" ? { season: t0.season } : {}), name: t0.name } });
  publish(r.alerts);
}
async function unfollow(a: { type: string; id: string; season: number | null }) {
  await api(`api/alerts/${key(a)}`, { method: "DELETE" });
  publish((cache ?? []).filter((x) => key(x) !== key(a)));
}

/** The bell on a title's page. season: the season to wait for (series), null for a movie. */
export function AlertButton({ type, id, season, name, label }: { type: "movie" | "tv"; id: string; season: number | null; name: string; label: string }) {
  const alerts = useAlerts();
  const [busy, setBusy] = useState(false);
  const mine = alerts?.find((a) => key(a) === key({ type, id, season }) && !a.notifiedAt);
  const go = async () => {
    setBusy(true);
    try {
      if (mine) { await unfollow(mine); notify(t("You won't be told about it")); }
      else { await follow({ type, id, season, name }); notify(t("You'll get a notification when it streams anywhere")); }
    } catch (e) { notify((e as Error).message, true); } finally { setBusy(false); }
  };
  return <Button size="sm" variant={mine ? "secondary" : "outline"} disabled={busy || !alerts} onClick={() => void go()}
    title={mine ? t("Following: press to stop") : t("Checked every 6 hours, in every country")}>
    {mine ? <BellRing /> : <Bell />}{mine ? t("Following: {x}", { x: label }) : label}</Button>;
}

/** Settings: the titles you follow, with what was found. */
export function AlertList() {
  const alerts = useAlerts();
  if (!alerts) return null;
  return <Section title={<><Bell className="size-4" />Titles you follow</>} description="You get a notification the first time one of these streams anywhere in the world (checked every 6 hours). Set up where notifications go below.">
    {!alerts.length ? <EmptyState icon={BellOff} title="Not following anything yet">Open a movie or series that isn't streaming yet and press “Tell me when it streams”.</EmptyState>
      : <div className="flex flex-col divide-y rounded-lg border">{alerts.map((a) => <div key={key(a)} className="flex items-center gap-3 px-3 py-2.5 text-sm">
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium"><span translate="no">{a.name || `#${a.id}`}</span>{a.season !== null && <span className="text-muted-foreground"> · {t("Season {n}", { n: a.season })}</span>}</div>
          <div className="truncate text-xs text-muted-foreground">{a.notifiedAt ? t("Streaming since {x}: {y}", { x: dateLabel(new Date(a.notifiedAt).toISOString().slice(0, 10)), y: a.found })
            : a.checkedAt ? t("Not streaming yet · last checked {x}", { x: dateLabel(new Date(a.checkedAt).toISOString().slice(0, 10)) }) : t("Waiting for the first check")}</div>
        </div>
        <Button size="icon" variant="ghost" aria-label={t("Stop following")} title={t("Stop following")} onClick={() => void unfollow(a).catch((e) => notify((e as Error).message, true))}><Trash2 /></Button>
      </div>)}</div>}
  </Section>;
}

interface NS { ntfyServer: string; ntfyTopic: string; ntfyTokenSet: boolean; haWebhookSet: boolean; haWebhookHint: string | null; lang: "en" | "pt" }

/** Where the notifications go: ntfy and/or a Home Assistant webhook. Saving needs the password again. */
export function NotificationSettings() {
  const { withReauth } = useAuth();
  const [s, setS] = useState<NS | null>(null);
  const [f, setF] = useState({ ntfyServer: "", ntfyTopic: "", ntfyToken: "", haWebhook: "" });
  const [busy, setBusy] = useState(false);
  const load = () => api<NS>("api/notifications").then((x) => { setS(x); setF({ ntfyServer: x.ntfyServer, ntfyTopic: x.ntfyTopic, ntfyToken: "", haWebhook: "" }); }, () => {});
  useEffect(() => { void load(); }, []);
  if (!s) return null;
  const save = async (extra: { ntfyToken?: string | null; haWebhook?: string | null } = {}) => {
    setBusy(true);
    try {
      await withReauth(() => api("api/notifications", { method: "PUT", body: { ntfyServer: f.ntfyServer.trim(), ntfyTopic: f.ntfyTopic.trim(), lang: currentLang() === "pt-PT" ? "pt" : "en",
        ...(f.ntfyToken.trim() ? { ntfyToken: f.ntfyToken.trim() } : {}), ...(f.haWebhook.trim() ? { haWebhook: f.haWebhook.trim() } : {}), ...extra } }));
      await load(); notify(t("Saved"));
    } catch (e) { if (!(e instanceof ApiError && e.code === "cancelled")) notify((e as Error).message, true); } finally { setBusy(false); }
  };
  const test = async () => { try { const r = await api<{ sent: number }>("api/notifications/test", { method: "POST", body: {} }); notify(t("Test sent ({n})", { n: r.sent })); } catch (e) { notify((e as Error).message, true); } };
  const randomTopic = () => setF({ ...f, ntfyTopic: `streamscout-${crypto.getRandomValues(new Uint32Array(2)).reduce((a, n) => a + n.toString(36), "")}` });
  return <Section title={<><Bell className="size-4" />Notifications</>} contentClassName="flex flex-col gap-5"
    description="Where “Tell me when it streams” sends its message: the ntfy app and/or the Home Assistant app on your phone.">
    <div className="flex flex-col gap-3">
      <div className="text-sm font-medium">ntfy <span className="font-normal text-muted-foreground">· {t("the ntfy app on your phone; anyone who knows a topic on ntfy.sh can read it, so use a random one")}</span></div>
      <FormGrid className="lg:grid-cols-3">
        <Field label="ntfy server"><Input value={f.ntfyServer} onChange={(e) => setF({ ...f, ntfyServer: e.target.value })} spellCheck={false} /></Field>
        <Field label="Topic"><Input value={f.ntfyTopic} onChange={(e) => setF({ ...f, ntfyTopic: e.target.value })} spellCheck={false} maxLength={64} placeholder="streamscout-…" translate="no" /></Field>
        <Field label={s.ntfyTokenSet ? `${t("Access token (optional)")} (${t("saved")})` : t("Access token (optional)")}>
          <Input type="password" value={f.ntfyToken} onChange={(e) => setF({ ...f, ntfyToken: e.target.value })} placeholder={s.ntfyTokenSet ? t("Leave empty to keep it") : "tk_…"} autoComplete="off" /></Field>
      </FormGrid>
      <div><Button size="sm" variant="ghost" onClick={randomTopic}>{t("Make a random topic")}</Button></div>
    </div>
    <div className="flex flex-col gap-3 border-t pt-4">
      <div className="text-sm font-medium">Home Assistant <span className="font-normal text-muted-foreground">· {t("for the Home Assistant app on your phone")}</span></div>
      <p className="text-sm text-muted-foreground">{t("In Home Assistant, make an automation with a Webhook trigger and the action “Notifications: send a notification via mobile_app_…” using {{ trigger.json.title }} and {{ trigger.json.message }}. Paste the webhook address here.")}</p>
      <Field label={s.haWebhookSet ? `${t("Webhook address")} (${t("saved for {x}", { x: s.haWebhookHint ?? "" })})` : t("Webhook address")}>
        <Input type="password" value={f.haWebhook} onChange={(e) => setF({ ...f, haWebhook: e.target.value })} placeholder={s.haWebhookSet ? t("Leave empty to keep it") : "http://umbrel.local:8123/api/webhook/…"} autoComplete="off" spellCheck={false} /></Field>
    </div>
    <p className="text-xs text-muted-foreground">{t("Notifications are written in the language this app shows now.")}</p>
    <div className="flex flex-wrap gap-2">
      <Button disabled={busy} onClick={() => void save()}>Save</Button>
      <Button variant="outline" disabled={!s.ntfyTopic && !s.haWebhookSet} onClick={() => void test()}><Send />{t("Send a test")}</Button>
      {s.ntfyTokenSet && <Button variant="ghost" disabled={busy} onClick={() => void save({ ntfyToken: null })}>{t("Remove token")}</Button>}
      {s.haWebhookSet && <Button variant="ghost" disabled={busy} onClick={() => void save({ haWebhook: null })}>{t("Remove webhook")}</Button>}
    </div>
  </Section>;
}
