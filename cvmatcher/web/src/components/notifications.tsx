/**
 * Phone notifications for new job feed matches: ntfy and/or a Home Assistant webhook, per person. The same
 * screen as MyParcels' (server/src/notify.ts does the checks); saving asks for the password again.
 */
import { Bell, Send } from "lucide-react";
import { useEffect, useState } from "react";
import { Field, FormGrid, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, errorText } from "@/lib/api";
import { currentLang, t } from "@/lib/i18n";
import { notify } from "@/lib/toast";

interface NS { ntfyServer: string; ntfyTopic: string; ntfyTokenSet: boolean; haWebhookSet: boolean; haWebhookHint: string | null; lang: "en" | "pt" }

/** Phone notifications: ntfy and/or a Home Assistant webhook. */
export function NotificationSettings() {
  const [s, setS] = useState<NS | null>(null);
  const [f, setF] = useState({ ntfyServer: "", ntfyTopic: "", ntfyToken: "", haWebhook: "" });
  const [busy, setBusy] = useState(false);
  const load = () => api<NS>("GET", "/api/settings/notifications").then((x) => { setS(x); setF({ ntfyServer: x.ntfyServer, ntfyTopic: x.ntfyTopic, ntfyToken: "", haWebhook: "" }); }, () => {});
  useEffect(() => { void load(); }, []);
  if (!s) return null;
  const save = async (extra: { ntfyToken?: string | null; haWebhook?: string | null } = {}) => {
    setBusy(true);
    try {
      await api("PUT", "/api/settings/notifications", { ntfyServer: f.ntfyServer.trim(), ntfyTopic: f.ntfyTopic.trim(), lang: currentLang() === "pt-PT" ? "pt" : "en",
        ...(f.ntfyToken.trim() ? { ntfyToken: f.ntfyToken.trim() } : {}), ...(f.haWebhook.trim() ? { haWebhook: f.haWebhook.trim() } : {}), ...extra });
      await load(); notify("Saved");
    } catch (e) { notify(errorText(e), true); } finally { setBusy(false); }
  };
  const test = async () => { try { const r = await api<{ sent: number }>("POST", "/api/settings/notifications/test"); notify(t("Test sent ({n})", { n: r.sent })); } catch (e) { notify(errorText(e), true); } };
  const randomTopic = () => setF({ ...f, ntfyTopic: `cvmatcher-${crypto.getRandomValues(new Uint32Array(2)).reduce((a, n) => a + n.toString(36), "")}` });
  return <Section title={<><Bell className="size-4" />Notifications</>} contentClassName="flex flex-col gap-5"
    description="Hear on your phone when the job feed finds a match for one of your CVs (at or above the match score in the job feed settings). One message per run, best match first.">
    <div className="flex flex-col gap-3">
      <div className="text-sm font-medium">ntfy <span className="font-normal text-muted-foreground">· {t("the ntfy app on your phone; anyone who knows a topic on ntfy.sh can read it, so use a random one")}</span></div>
      <FormGrid className="lg:grid-cols-3">
        <Field label="ntfy server"><Input value={f.ntfyServer} onChange={(e) => setF({ ...f, ntfyServer: e.target.value })} spellCheck={false} /></Field>
        <Field label="Topic"><Input value={f.ntfyTopic} onChange={(e) => setF({ ...f, ntfyTopic: e.target.value })} spellCheck={false} maxLength={64} placeholder="cvmatcher-…" translate="no" /></Field>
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

