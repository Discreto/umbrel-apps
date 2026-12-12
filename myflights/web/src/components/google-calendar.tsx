/** Settings → General → Google Calendar: each person signs in with Google once and picks a calendar (also one shared
 *  with them); MyFlights writes their flights there and updates them within a minute of a change. An admin sets up
 *  the Google client once (with the steps shown here). */
import { CalendarCheck, Copy, LogOut, RefreshCw } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { ConfirmButton, ErrorText, Field, FormGrid, Notice, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { api, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { t } from "@/lib/i18n";
import { notify } from "@/lib/toast";

interface Status { setUp: boolean; clientId?: string; redirectUri: string | null; connected: boolean; email: string; calendarId: string; calendarName: string; lastSyncAt: number | null; lastError: string }
interface Cal { id: string; name: string; primary: boolean }

export function GoogleCalendarSettings() {
  const { isAdmin } = useAuth();
  const [s, setS] = useState<Status | null>(null);
  const [cals, setCals] = useState<Cal[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [editClient, setEditClient] = useState(false);
  const load = () => api<Status>("GET", "/api/calendar/google").then(setS, () => {});
  useEffect(() => {
    void load();
    // back from Google's sign-in
    const q = new URLSearchParams(location.search), r = q.get("google");
    if (r) {
      notify(r === "connected" ? t("Google connected. Your flights are on their way to Google Calendar.") : t("Google sign-in didn't finish. Please try again."), r !== "connected");
      history.replaceState(null, "", location.pathname + location.hash);
    }
  }, []);
  useEffect(() => { if (s?.connected) api<{ calendars: Cal[] }>("GET", "/api/calendar/google/calendars").then((r) => setCals(r.calendars), () => setCals([])); }, [s?.connected]);
  if (!s) return null;

  const run = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); } catch (e) { notify(errorText(e), true); } finally { setBusy(false); } };
  const connect = () => run(async () => { const r = await api<{ url: string }>("POST", "/api/calendar/google/connect"); location.assign(r.url); });
  const pick = (calendarId: string) => run(async () => { setS(await api<Status>("PUT", "/api/calendar/google/calendar", { calendarId })); notify(t("Saved")); });
  const syncNow = () => run(async () => { const r = await api<Status>("POST", "/api/calendar/google/sync"); setS(r); if (!r.lastError) notify(t("Google Calendar is up to date")); });
  const disconnect = () => run(async () => { setS(await api<Status>("DELETE", "/api/calendar/google")); setCals(null); notify(t("Google disconnected")); });

  return <Section title={<><CalendarCheck className="size-4" />Google Calendar</>} contentClassName="flex flex-col gap-4"
    description="Your flights go straight into a Google calendar you choose, also one shared with you, and change there within a minute of changing here. Seat, booking reference and notes stay here.">
    {!s.setUp ? (isAdmin ? <ClientSetup s={s} onSaved={setS} /> : <p className="text-sm text-muted-foreground">{t("An admin has to connect MyFlights to Google first.")}</p>)
    : !s.connected ? <div className="flex flex-col gap-3">
      <div><Button disabled={busy} onClick={() => void connect()}><CalendarCheck />{t("Connect Google")}</Button></div>
      <p className="text-xs text-muted-foreground">{t("Google may say it hasn't verified this app: it's your own MyFlights, so choose Advanced → Go to MyFlights.")}</p>
    </div>
    : <div className="flex flex-col gap-3">
      <p className="text-sm">{t("Connected as {x}.", { x: s.email || "Google" })} {s.lastSyncAt ? t("Last updated {x}.", { x: fmtDate(s.lastSyncAt) }) : ""}</p>
      {s.lastError && <Notice tone="error">{t(s.lastError)}</Notice>}
      <FormGrid className="lg:grid-cols-2">
        <Field label="Calendar" hint="Pick a shared calendar to show your flights to the people you share it with.">
          <NativeSelect className="w-full" disabled={busy || !cals} value={s.calendarId} onChange={(e) => void pick(e.target.value)}>
            {!cals?.some((c) => c.id === s.calendarId) && <NativeSelectOption value={s.calendarId}>{s.calendarName || "…"}</NativeSelectOption>}
            {cals?.map((c) => <NativeSelectOption key={c.id} value={c.id}>{c.primary ? t("{x} (your own)", { x: c.name }) : c.name}</NativeSelectOption>)}
          </NativeSelect>
        </Field>
      </FormGrid>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" disabled={busy} onClick={() => void syncNow()}><RefreshCw />{t("Update now")}</Button>
        <ConfirmButton variant="ghost" size="default" confirmText="Removes your flights from Google Calendar. Click again" onConfirm={() => void disconnect()}><LogOut />{t("Disconnect")}</ConfirmButton>
      </div>
    </div>}
    {isAdmin && s.setUp && (editClient ? <ClientSetup s={s} onSaved={(x) => { setS(x); setEditClient(false); }} onCancel={() => setEditClient(false)} />
      : <p className="border-t pt-4 text-xs text-muted-foreground">{t("Google client {x} (for everyone).", { x: s.clientId ?? "" })} <button type="button" className="underline underline-offset-2" onClick={() => setEditClient(true)}>{t("Change")}</button></p>)}
  </Section>;
}

/** The admin's one-time Google Cloud set-up, with the steps and the address to paste there. */
function ClientSetup({ s, onSaved, onCancel }: { s: Status; onSaved: (s: Status) => void; onCancel?: () => void }) {
  const [f, setF] = useState({ clientId: s.clientId ?? "", clientSecret: "" });
  const [error, setError] = useState("");
  const save = async (e: FormEvent) => {
    e.preventDefault(); setError("");
    try { onSaved(await api<Status>("PUT", "/api/calendar/google/client", { clientId: f.clientId.trim(), ...(f.clientSecret.trim() ? { clientSecret: f.clientSecret.trim() } : {}) })); notify(t("Saved")); }
    catch (err) { setError(errorText(err)); }
  };
  const remove = async () => { try { onSaved(await api<Status>("DELETE", "/api/calendar/google/client")); } catch (err) { setError(errorText(err)); } };
  const copy = async () => { try { await navigator.clipboard.writeText(s.redirectUri ?? ""); notify(t("Copied")); } catch { notify(t("Select the address and copy it"), true); } };
  if (!s.redirectUri) return <Notice tone="warn" title={t("Set the public address first")}>{t("Google sends you back to the app's public https address after you sign in: set it under Connections → Public address.")}</Notice>;
  return <form className="flex flex-col gap-4" onSubmit={save}>
    <div className="text-sm font-medium">{t("Set up once (admin)")}</div>
    <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm text-muted-foreground">
      <li>{t("Open console.cloud.google.com and make a project, e.g. MyFlights.")}</li>
      <li>{t("APIs & Services → Library: turn on the Google Calendar API.")}</li>
      <li>{t("Google Auth Platform → Branding: app name MyFlights and your e-mail. Audience: External, then Publish app (In production). In Testing, Google signs you out every 7 days.")}</li>
      <li>{t("Data access → Add or remove scopes: calendar.events and calendar.calendarlist.readonly.")}</li>
      <li>{t("Clients → Create client → Web application. Under Authorised redirect URIs, add the address below. Then paste the Client ID and Client secret here.")}</li>
    </ol>
    <div className="flex flex-wrap gap-2">
      <Input readOnly value={s.redirectUri} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 font-mono text-xs" translate="no" aria-label={t("Authorised redirect URI")} />
      <Button type="button" variant="outline" onClick={() => void copy()}><Copy />{t("Copy")}</Button>
    </div>
    <FormGrid className="lg:grid-cols-2">
      <Field label="Client ID"><Input value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })} placeholder="…apps.googleusercontent.com" spellCheck={false} autoComplete="off" translate="no" /></Field>
      <Field label={s.setUp ? `${t("Client secret")} (${t("saved")})` : t("Client secret")}>
        <Input type="password" value={f.clientSecret} onChange={(e) => setF({ ...f, clientSecret: e.target.value })} placeholder={s.setUp ? t("Leave empty to keep it") : "GOCSPX-…"} autoComplete="off" /></Field>
    </FormGrid>
    <ErrorText msg={error} />
    <div className="flex flex-wrap items-center gap-2">
      <Button type="submit" disabled={!f.clientId.trim() || (!s.setUp && !f.clientSecret.trim())}>{t("Save")}</Button>
      {onCancel && <Button type="button" variant="ghost" onClick={onCancel}>{t("Cancel")}</Button>}
      {s.setUp && <ConfirmButton variant="ghost" size="default" confirmText="Everyone's Google sync stops. Click again" onConfirm={() => void remove()}>{t("Remove")}</ConfirmButton>}
    </div>
  </form>;
}
