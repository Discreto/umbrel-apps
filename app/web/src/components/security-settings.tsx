/** Settings → Security: password, recovery codes and signed-in devices (CLAUDE.md A07); Settings → Activity: the security log (A09-4). */
import { KeyRound, LogOut, MonitorSmartphone, ShieldCheck } from "lucide-react";
import { ACTIVITY_PAGE, ActivitySection, SignedInDevices } from "@/components/kit/settings";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { RecoveryCodes, useAuth } from "@/lib/auth";
import { useToast } from "@/lib/toast";
import { Field, FormGrid, Section } from "./finance";

interface Sessions { sessions: { id: number; current: boolean; createdAt: string; lastSeenAt: string; ip: string; userAgent: string }[]; recoveryCodesLeft: number; passwordChangedAt: string | null }
interface SecEvent { id: number; at: string; event: string; ip: string; detail: string; userId: number | null; username: string }

const EVENT_TEXT: Record<string, string> = {
  account_created: "Account created", login: "Signed in", login_failed: "Wrong password", lockout: "Sign-in paused after wrong passwords", logout: "Signed out",
  password_changed: "Password changed", password_change_failed: "Password change refused", password_reset_with_recovery_code: "Password reset with a recovery code",
  recovery_failed: "Invalid recovery code", recovery_codes_regenerated: "New recovery codes made", recovery_codes_failed: "New recovery codes refused",
  reauthenticated: "Password confirmed", reauth_failed: "Password confirmation failed", other_sessions_signed_out: "Other devices signed out",
  setup_refused: "Second account creation refused", settings_changed: "Settings changed", data_exported: "Data exported", upload_removed: "Upload removed",
  calendar_address_made: "Calendar address made", calendar_address_removed: "Calendar address turned off",
  example_data_removed: "Example data removed", tax_settings_changed: "Tax settings changed", tax_document_uploaded: "Tax document uploaded",
  tax_document_sent_to_anthropic: "Tax document sent to Anthropic to read",
  signup_requested: "Account requested", sso_login_ok: "Signed in with Pocket ID", sso_failed: "Pocket ID sign-in refused", sso_linked: "Pocket ID linked", sso_unlinked: "Pocket ID unlinked", user_created: "Person added", user_approved: "Account request approved", user_rejected: "Account request turned down",
  user_changed: "Person's rights changed", user_deleted: "Person removed", password_reset_by_admin: "Password set by an admin",
  permission_denied: "Admin-only action refused", owner_reset_started: "Owner reset started", password_reset_by_owner: "Password reset by the Umbrel's owner", username_set: "Username chosen",
};
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const device = (ua: string) => /iPhone|iPad/.test(ua) ? "iPhone / iPad" : /Android/.test(ua) ? "Android" : /Mac OS/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Browser";
const browser = (ua: string) => /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";

export function SecuritySettings() {
  const toast = useToast();
  const { user } = useAuth();
  const hasPassword = user?.hasPassword !== false; // someone who signs in only with Pocket ID has no password to change
  const [info, setInfo] = useState<Sessions | null>(null);
  const [pw, setPw] = useState({ current: "", next: "", again: "" });
  const [codePw, setCodePw] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const load = () => { api<Sessions>("/auth/sessions").then(setInfo); };
  useEffect(load, []);

  return <Section title={<><ShieldCheck className="size-4" />Security</>} contentClassName="flex flex-col gap-6"
    description="Your own password protects the app, also when Umbrel's login is switched off or the app is opened over Tor or another device on your network.">
    {hasPassword && <form className="change-password flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault();
      if (pw.next !== pw.again) return toast("The two new passwords don't match", true);
      try { await api("/auth/password", { method: "POST", json: { password: pw.current, newPassword: pw.next } }); toast("Password changed. Other devices are signed out."); setPw({ current: "", next: "", again: "" }); load(); }
      catch (e) { toast((e as Error).message, true); }
    }}>
      <div className="text-sm font-medium">Change password {info?.passwordChangedAt && <span className="font-normal text-muted-foreground">· last changed {when(info.passwordChangedAt)}</span>}</div>
      <FormGrid>
        <Field label="Current password"><Input type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} maxLength={128} /></Field>
        <Field label="New password"><Input type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} maxLength={128} /></Field>
        <Field label="New password again"><Input type="password" autoComplete="new-password" value={pw.again} onChange={(e) => setPw({ ...pw, again: e.target.value })} maxLength={128} /></Field>
      </FormGrid>
      <div><Button type="submit" variant="secondary" disabled={!pw.current || !pw.next}><KeyRound />Change password</Button></div>
    </form>}

    {hasPassword && <div className="flex flex-col gap-3 border-t pt-5">
      <div className="text-sm font-medium">Recovery codes <span className="font-normal text-muted-foreground">· {info ? `${info.recoveryCodesLeft} of 10 left` : ""}</span></div>
      <p className="text-sm text-muted-foreground">If you forget your password, a recovery code lets you set a new one. Making new codes cancels the old ones.</p>
      {codes ? <div className="max-w-md"><RecoveryCodes codes={codes} doneLabel="Done" onDone={() => { setCodes(null); load(); }} /></div>
        : <form className="flex flex-wrap items-end gap-2" onSubmit={async (e) => {
          e.preventDefault();
          try { const r = await api<{ recoveryCodes: string[] }>("/auth/recovery-codes", { method: "POST", json: { password: codePw } }); setCodes(r.recoveryCodes); setCodePw(""); }
          catch (e) { toast((e as Error).message, true); }
        }}>
          <Field label="Your password" className="w-64"><Input type="password" autoComplete="current-password" value={codePw} onChange={(e) => setCodePw(e.target.value)} maxLength={128} /></Field>
          <Button type="submit" variant="secondary" disabled={!codePw}>Make new codes</Button>
        </form>}
    </div>}

    <SignedInDevices className={hasPassword ? "border-t pt-5" : ""} count={info ? info.sessions.length : null}
      action={info && info.sessions.length > 1 && <Button size="sm" variant="outline" onClick={async () => { await api("/auth/sessions", { method: "DELETE" }); toast("Other devices signed out"); load(); }}><LogOut />Sign out other devices</Button>}>
      <div className="flex flex-col divide-y rounded-lg border">{info?.sessions.map((s) => <div key={s.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
        <MonitorSmartphone className="size-4 text-muted-foreground" />
        <div className="min-w-0 flex-1"><div className="font-medium">{device(s.userAgent)} {browser(s.userAgent) && `· ${browser(s.userAgent)}`} {s.current && <span className="ml-1 rounded-full bg-positive/10 px-2 py-0.5 text-xs text-positive">this device</span>}</div>
          <div className="text-xs text-muted-foreground">Signed in {when(s.createdAt)} · last active {when(s.lastSeenAt)}{s.ip ? ` · ${s.ip}` : ""}</div></div>
      </div>)}</div>
      <p className="text-xs text-muted-foreground">{user?.ssoLinked ? "You're signed out after 12 hours without activity, and after 30 days in any case (24 hours after signing in with Pocket ID)." : "You're signed out after 12 hours without activity, and after 30 days in any case."}</p>
    </SignedInDevices>
  </Section>;
}

/** The security log, newest first: 10 at a time (the server sends the last 100). Admins see everyone's. */
export function ActivitySettings() {
  const { isAdmin } = useAuth();
  const [events, setEvents] = useState<SecEvent[]>([]);
  const [shown, setShown] = useState(ACTIVITY_PAGE);
  useEffect(() => { api<{ events: SecEvent[] }>("/auth/events").then((r) => setEvents(r.events.slice(0, 100))); }, []);
  return <ActivitySection everyone={isAdmin}>
      <div className="activity-log overflow-x-auto rounded-lg border [&_[data-slot=table-container]]:overflow-visible"><Table>
        <TableHeader className="sticky top-0 bg-container-inset [&_th]:bg-container-inset"><TableRow><TableHead>When</TableHead>{isAdmin && <TableHead>Who</TableHead>}<TableHead>What</TableHead><TableHead>From</TableHead></TableRow></TableHeader>
        <TableBody>{events.length ? events.slice(0, shown).map((e) => <TableRow key={e.id}>
          <TableCell className="text-muted-foreground">{when(e.at)}</TableCell>
          {isAdmin && <TableCell translate="no">{e.username || "—"}</TableCell>}
          <TableCell className={/failed|lockout|refused/.test(e.event) ? "text-negative" : ""}>{EVENT_TEXT[e.event] || e.event}</TableCell>
          <TableCell className="text-muted-foreground">{e.ip}</TableCell></TableRow>)
          : <TableRow><TableCell colSpan={isAdmin ? 4 : 3} className="h-14 text-center text-muted-foreground">Nothing yet.</TableCell></TableRow>}</TableBody>
      </Table></div>
      {events.length > shown && <div className="flex justify-end"><Button size="sm" variant="outline" onClick={() => setShown(shown + 25)}>Show more</Button></div>}
  </ActivitySection>;
}
