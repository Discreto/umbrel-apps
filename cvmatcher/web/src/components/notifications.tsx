/**
 * Phone notifications through ntfy, per person (server/src/notify.ts does the checks); saving asks for the
 * password again. Shared by CV Matcher and MyParcels: scripts/sync-ui-kit.mjs copies it from cvmatcher.
 */
import { Bell, Send } from "lucide-react";
import { useEffect, useState } from "react";
import { Field, FormGrid, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { APP } from "@/app.config";
import { api, errorText } from "@/lib/api";
import { currentLang, t } from "@/lib/i18n";
import { notify } from "@/lib/toast";

interface NS { ntfyServer: string; ntfyTopic: string; ntfyTokenSet: boolean; lang: "en" | "pt" }

/** Phone notifications with ntfy; `description` says when this app sends them. */
export function NotificationSettings({ description }: { description: string }) {
  const [s, setS] = useState<NS | null>(null);
  const [f, setF] = useState({ ntfyServer: "", ntfyTopic: "", ntfyToken: "" });
  const [busy, setBusy] = useState(false);
  const load = () => api<NS>("GET", "/api/settings/notifications").then((x) => { setS(x); setF({ ntfyServer: x.ntfyServer, ntfyTopic: x.ntfyTopic, ntfyToken: "" }); }, () => {});
  useEffect(() => { void load(); }, []);
  if (!s) return null;
  const save = async (extra: { ntfyToken?: string | null } = {}) => {
    setBusy(true);
    try {
      await api("PUT", "/api/settings/notifications", { ntfyServer: f.ntfyServer.trim(), ntfyTopic: f.ntfyTopic.trim(), lang: currentLang() === "pt-PT" ? "pt" : "en",
        ...(f.ntfyToken.trim() ? { ntfyToken: f.ntfyToken.trim() } : {}), ...extra });
      await load(); notify("Saved");
    } catch (e) { notify(errorText(e), true); } finally { setBusy(false); }
  };
  const test = async () => { try { await api("POST", "/api/settings/notifications/test"); notify("Test sent"); } catch (e) { notify(errorText(e), true); } };
  const randomTopic = () => setF({ ...f, ntfyTopic: `${APP.id}-${crypto.getRandomValues(new Uint32Array(2)).reduce((a, n) => a + n.toString(36), "")}` });
  return <Section title={<><Bell className="size-4" />Notifications</>} contentClassName="flex flex-col gap-5" description={description}>
    <div className="flex flex-col gap-3">
      <div className="text-sm font-medium">ntfy <span className="font-normal text-muted-foreground">· {t("the ntfy app on your phone; anyone who knows a topic on ntfy.sh can read it, so use a random one")}</span></div>
      <FormGrid className="lg:grid-cols-3">
        <Field label="ntfy server"><Input value={f.ntfyServer} onChange={(e) => setF({ ...f, ntfyServer: e.target.value })} spellCheck={false} /></Field>
        <Field label="Topic"><Input value={f.ntfyTopic} onChange={(e) => setF({ ...f, ntfyTopic: e.target.value })} spellCheck={false} maxLength={64} placeholder={`${APP.id}-…`} translate="no" /></Field>
        <Field label={s.ntfyTokenSet ? `${t("Access token (optional)")} (${t("saved")})` : t("Access token (optional)")}>
          <Input type="password" value={f.ntfyToken} onChange={(e) => setF({ ...f, ntfyToken: e.target.value })} placeholder={s.ntfyTokenSet ? t("Leave empty to keep it") : "tk_…"} autoComplete="off" /></Field>
      </FormGrid>
      <div><Button size="sm" variant="ghost" onClick={randomTopic}>{t("Make a random topic")}</Button></div>
    </div>
    <p className="text-xs text-muted-foreground">{t("Notifications are written in the language this app shows now.")}</p>
    <div className="flex flex-wrap gap-2">
      <Button disabled={busy} onClick={() => void save()}>Save</Button>
      <Button variant="outline" disabled={!s.ntfyTopic} onClick={() => void test()}><Send />{t("Send a test")}</Button>
      {s.ntfyTokenSet && <Button variant="ghost" disabled={busy} onClick={() => void save({ ntfyToken: null })}>{t("Remove token")}</Button>}
    </div>
  </Section>;
}
