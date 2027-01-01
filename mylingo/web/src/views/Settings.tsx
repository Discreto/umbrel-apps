/** Settings: your practice, the AI, then the kit's order: APIs, address, security, people, activity and your data. */
import { Download, GraduationCap, KeyRound, LogOut, MonitorSmartphone, ShieldCheck, Trash2, HardDrive } from "lucide-react";
import { useEffect, useState } from "react";
import { ApiMenu, type ApiDef, type MyKeysInfo } from "@/components/kit/apis";
import { RecoveryCodes } from "@/components/kit/auth";
import { Field, FormGrid, Section, tableHead } from "@/components/kit/blocks";
import { ACTIVITY_PAGE, ActivitySection, SettingsPage, SignedInDevices } from "@/components/kit/settings";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, download, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { notify } from "@/lib/toast";
import { AiSettings } from "@/components/ai-settings";
import { ProfileForm } from "@/components/profile-form";
import { useMe } from "@/lib/practice";
import { PeopleSettings } from "@/components/people";
import { PublicAddressSettings } from "@/components/public-address";
import { PocketIdSettings } from "@/components/sso";

interface SessionRow { current: boolean; createdAt: number; lastSeenAt: number; ip: string; userAgent: string }
interface EventRow { ts: number; event: string; ip: string; requestId: string }

const EVENT_TEXT: Record<string, string> = {
  setup: "Account created", login_ok: "Signed in", login_failed: "Wrong password", login_throttled: "Sign-in slowed down after wrong passwords", lockout: "Sign-in paused after wrong passwords",
  logout: "Signed out", logout_others: "Other devices signed out", password_change: "Password changed", recovery_used: "Password reset with a recovery code",
  recovery_failed: "Invalid recovery code", recovery_codes_regenerated: "New recovery codes made", reauth_ok: "Password confirmed", reauth_failed: "Password confirmation failed",
  settings_change: "Settings changed", export: "Data exported", delete: "Something deleted", delete_all: "All data deleted",
  csrf_refused: "Request from another site refused", auth_refused: "Request without sign-in refused",
  signup_requested: "Account requested",
  sso_login_ok: "Signed in with Pocket ID", sso_failed: "Pocket ID sign-in refused", sso_linked: "Pocket ID linked", sso_unlinked: "Pocket ID unlinked",
  user_approved: "Account request approved",
  user_rejected: "Account request turned down",
  user_changed: "Someone's role or access changed",
  user_created: "Person added",
  user_deleted: "Person removed",
  password_reset_by_admin: "Password set by an admin",
  owner_reset_started: "Owner password reset started",
  password_reset_by_owner: "Password reset by the server's owner",
  permission_denied: "Access refused",
};
const device = (ua: string) => /iPhone|iPad/.test(ua) ? "iPhone / iPad" : /Android/.test(ua) ? "Android" : /Mac OS/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Browser";
const browser = (ua: string) => /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";

export default function Settings() {
  const { isAdmin } = useAuth();
  const [keys, setKeys] = useState<ApiState | null>(null), [myKeys, setMyKeys] = useState<MyKeysInfo | null>(null);
  useEffect(() => { if (isAdmin) api<{ apis: ApiState; myKeys: MyKeysInfo }>("GET", "/api/settings/apis").then((r) => { setMyKeys(r.myKeys); setKeys(r.apis); }, () => {}); }, [isAdmin]);
  return <SettingsPage
    app={<><PracticeSettings />{isAdmin && <AiSettings keys={keys} managed={!!myKeys?.managed} />}</>}
    apis={isAdmin && keys && <ApiSettings apis={keys} setApis={setKeys} myKeys={myKeys} />}
    people={<PeopleSettings />}
    pocketId={<PocketIdSettings />}
    publicAddress={isAdmin && <PublicAddressSettings />}
    security={<SecuritySettings />}
    activity={<ActivitySettings />}
    data={<YourData />} />;
}

type ApiState = Record<string, { keySet: boolean; keyHint: string; shared?: boolean }>;
const CATALOG: ApiDef[] = [
  { id: "gemini", name: "Google Gemini", group: "AI", link: "https://aistudio.google.com/apikey", what: "Answers in your conversations, corrects you, and can listen when you speak.",
    how: "Create a key in Google AI Studio. Google has a free allowance; what it does with your texts depends on your plan." },
  { id: "anthropic", name: "Anthropic Claude", group: "AI", link: "https://platform.claude.com/settings/keys", what: "Answers in your conversations and corrects you.",
    how: "Create a key in the Claude Console. You pay Anthropic for what you use." },
];

/** Settings → General → Your practice. */
function PracticeSettings() {
  const { me, load } = useMe();
  return me && <Section title={<><GraduationCap className="size-4" />{t("Your practice")}</>}><ProfileForm profile={me.profile} label={t("Save")} onSaved={() => { notify(t("Saved")); void load(); }} /></Section>;
}

/** Settings → APIs: the kit's menu with the AI services MyLingo can use. */
function ApiSettings({ apis, setApis, myKeys }: { apis: ApiState; setApis: (a: ApiState) => void; myKeys: MyKeysInfo | null }) {
  const call = async (method: "PUT" | "DELETE", id: string, body?: unknown) => {
    try { setApis((await api<{ apis: ApiState }>(method, `/api/settings/apis/${encodeURIComponent(id)}`, body)).apis); notify(method === "PUT" ? "Key saved" : "Key removed"); }
    catch (e) { throw new Error(errorText(e)); }
  };
  return <ApiMenu catalog={CATALOG} status={apis} myKeys={myKeys} onSave={(id, key) => call("PUT", id, { key })} onRemove={(id) => call("DELETE", id)}
    description="You need one of these, or Ollama on your Umbrel. Keys are stored encrypted on your Umbrel and never shown again." />;
}

function SecuritySettings() {
  const { refresh, user } = useAuth();
  const [sessions, setSessions] = useState<SessionRow[] | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [pw, setPw] = useState({ current: "", next: "", again: "" });
  const [codes, setCodes] = useState<string[] | null>(null);
  const load = () => {
    api<{ sessions: SessionRow[] }>("GET", "/api/auth/sessions").then((r) => setSessions(r.sessions), () => {});
    api<{ remaining: number }>("GET", "/api/auth/recovery-codes/status").then((r) => setLeft(r.remaining), () => {});
  };
  useEffect(load, []);

  return <Section title={<><ShieldCheck className="size-4" />Security</>} contentClassName="flex flex-col gap-6"
    description="Your own password protects the app, also when Umbrel's login is switched off or the app is opened over Tor or another device on your network.">
    {user?.hasPassword !== false && <form className="change-password flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault();
      if (pw.next !== pw.again) return notify("The two new passwords don't match", true);
      try { await api("POST", "/api/auth/password", { currentPassword: pw.current, newPassword: pw.next }); notify("Password changed. Other devices are signed out."); setPw({ current: "", next: "", again: "" }); await refresh(); load(); }
      catch (err) { notify(errorText(err), true); }
    }}>
      <div className="text-sm font-medium">Change password</div>
      <FormGrid>
        <Field label="Current password"><Input type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} maxLength={128} /></Field>
        <Field label="New password"><Input type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} minLength={12} maxLength={128} /></Field>
        <Field label="New password again"><Input type="password" autoComplete="new-password" value={pw.again} onChange={(e) => setPw({ ...pw, again: e.target.value })} maxLength={128} /></Field>
      </FormGrid>
      <div><Button type="submit" variant="secondary" disabled={!pw.current || !pw.next}><KeyRound />Change password</Button></div>
    </form>}

    <div className="flex flex-col gap-3 border-t pt-5">
      <div className="text-sm font-medium">Recovery codes <span className="font-normal text-muted-foreground">· {left !== null ? `${left} left` : ""}</span></div>
      <p className="text-sm text-muted-foreground">If you forget your password, a recovery code lets you set a new one. Making new codes cancels the old ones.</p>
      {codes ? <div className="max-w-md"><RecoveryCodes codes={codes} doneLabel="Done" onDone={() => { setCodes(null); load(); }} /></div>
        : <div><Button variant="secondary" onClick={async () => {
          try { const r = await api<{ recoveryCodes: string[] }>("POST", "/api/auth/recovery-codes"); setCodes(r.recoveryCodes); } catch (err) { notify(errorText(err), true); }
        }}>Make new codes</Button></div>}
    </div>

    <SignedInDevices className="border-t pt-5" count={sessions ? sessions.length : null}
      action={sessions && sessions.length > 1 && <Button size="sm" variant="outline" onClick={async () => {
          try { const r = await api<{ signedOut: number }>("POST", "/api/auth/logout-others"); notify(`Signed out ${r.signedOut} other device${r.signedOut === 1 ? "" : "s"}`); load(); } catch (err) { notify(errorText(err), true); }
        }}><LogOut />Sign out other devices</Button>}>
      <div className="flex flex-col divide-y rounded-lg border">{sessions?.map((s, i) => <div key={i} className="flex items-center gap-3 px-3 py-2.5 text-sm">
        <MonitorSmartphone className="size-4 text-muted-foreground" />
        <div className="min-w-0 flex-1"><div className="font-medium">{device(s.userAgent)} {browser(s.userAgent) && `· ${browser(s.userAgent)}`} {s.current && <span className="ml-1 rounded-full bg-positive/10 px-2 py-0.5 text-xs text-positive">this device</span>}</div>
          <div className="text-xs text-muted-foreground">Signed in {fmtDate(s.createdAt)} · last active {fmtDate(s.lastSeenAt)}{s.ip ? ` · ${s.ip}` : ""}</div></div>
      </div>)}</div>
    </SignedInDevices>
  </Section>;
}

/** Settings → Activity: the security log, newest first, a page at a time. */
function ActivitySettings() {
  const [events, setEvents] = useState<EventRow[]>([]);
  const [offset, setOffset] = useState(0);
  useEffect(() => { api<{ events: EventRow[] }>("GET", `/api/security/events?limit=${ACTIVITY_PAGE}&offset=${offset}`).then((r) => setEvents(r.events), () => {}); }, [offset]);
  return <ActivitySection>
      <div className="activity-log overflow-x-auto rounded-lg border [&_[data-slot=table-container]]:overflow-visible"><Table>
        <TableHeader className={`sticky top-0 ${tableHead} [&_th]:bg-container-inset`}><TableRow><TableHead>When</TableHead><TableHead>What</TableHead><TableHead>From</TableHead></TableRow></TableHeader>
        <TableBody>{events.length ? events.map((e) => <TableRow key={e.requestId + e.ts + e.event}>
          <TableCell className="text-muted-foreground">{fmtDate(e.ts)}</TableCell>
          <TableCell className={/failed|lockout|refused|throttled|injection/.test(e.event) ? "text-negative" : ""}>{EVENT_TEXT[e.event] || e.event}</TableCell>
          <TableCell className="text-muted-foreground">{e.ip}</TableCell></TableRow>)
          : <TableRow><TableCell colSpan={3} className="h-14 text-center text-muted-foreground">Nothing yet.</TableCell></TableRow>}</TableBody>
      </Table></div>
      {(offset > 0 || events.length === ACTIVITY_PAGE) && <div className="flex justify-end gap-2">
        <Button size="sm" variant="outline" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - ACTIVITY_PAGE))}>Newer</Button>
        <Button size="sm" variant="outline" disabled={events.length < ACTIVITY_PAGE} onClick={() => setOffset(offset + ACTIVITY_PAGE)}>Older</Button></div>}
  </ActivitySection>;
}

function YourData() {
  const [confirm, setConfirm] = useState("");
  return <Section title={<><HardDrive className="size-4" />Your data</>} contentClassName="flex flex-col gap-4"
    description="Export gives you your conversations, words, own roleplays and progress as one JSON file. They are stored in a SQLite database in the app’s data folder on your Umbrel, included in Umbrel backups.">
    <div><Button onClick={() => void download("/api/export/all", "mylingo-export.json").catch((e) => notify(errorText(e), true))}><Download />Everything as JSON</Button></div>
    <form className="flex flex-wrap items-end gap-2 border-t pt-4" onSubmit={async (e) => {
      e.preventDefault();
      try { await api("POST", "/api/data/delete-all", { confirm }); setConfirm(""); notify("All your data was deleted"); } catch (err) { notify(errorText(err), true); }
    }}>
      <Field label="Type DELETE to confirm" hint="This removes all your conversations, words, own roleplays and progress. It can't be undone." className="w-full sm:w-96"><Input value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" /></Field>
      <Button type="submit" variant="destructive" disabled={confirm !== "DELETE"}><Trash2 />Delete all data</Button>
    </form>
  </Section>;
}
