/**
 * The app's own login in the browser (CLAUDE.md U-06, A07): first-run account creation with recovery codes,
 * sign-in, asking for an account (an admin approves it), recovery with a code, the owner reset (create a folder
 * on the server), and a password prompt before critical actions (A06-4).
 * Shared by the Express apps of the store: scripts/sync-ui-kit.mjs copies it from cvmatcher. The app's name,
 * setup note and Umbrel folder come from src/app.config.ts.
 */
import { ArrowLeft, Copy, FolderPlus, KeyRound, Loader2, LockKeyhole, RefreshCw, Send, ShieldCheck, UserPlus } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { APP } from "@/app.config";
import { AuthShell, PasswordField, ReauthDialog, RecoveryCodes, TextField } from "@/components/kit/auth";
import { ErrorText } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";
import { api, errorText, setReauthHandler, setSignedOutHandler } from "./api";

export type Role = "admin" | "user";
interface Status {
  setupNeeded: boolean;
  authenticated: boolean;
  user: { username: string; displayName: string; role: Role } | null;
  signupOpen?: boolean;
  ownerReset?: boolean;
}
interface AuthValue { user: Status["user"]; isAdmin: boolean; refresh: () => Promise<void>; signOut: () => Promise<void> }
const AuthCtx = createContext<AuthValue>({ user: null, isAdmin: false, refresh: async () => {}, signOut: async () => {} });
export const useAuth = () => useContext(AuthCtx);
export { RecoveryCodes };

const CHOOSING_HINT = "At least 12 characters; a few words strung together is easy to remember and hard to guess. Any characters are fine.";
const back = (onBack: () => void) => <Button type="button" variant="ghost" onClick={onBack}><ArrowLeft />Back to sign in</Button>;

function Setup({ onDone }: { onDone: (codes: string[]) => void }) {
  const [username, setUsername] = useState("");
  const [pw, setPw] = useState(""), [pw2, setPw2] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  return <AuthShell title="Create your account" subtitle={APP.setupNote}>
    <form className="setup flex flex-col gap-4" onSubmit={async (e: FormEvent) => {
      e.preventDefault(); setErr("");
      if (pw !== pw2) return setErr("The two passwords don't match.");
      setBusy(true);
      try { const r = await api<{ recoveryCodes: string[] }>("POST", "/api/auth/setup", { username, password: pw }); onDone(r.recoveryCodes); }
      catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
    }}>
      <TextField label="Username" name="username" value={username} onChange={setUsername} autoComplete="username" autoFocus minLength={3} maxLength={64} />
      <PasswordField label="Password" name="new-password" value={pw} onChange={setPw} autoComplete="new-password" minLength={12} />
      <PasswordField label="Password again" name="confirm-password" value={pw2} onChange={setPw2} autoComplete="new-password" />
      <p className="text-xs text-muted-foreground">{t(CHOOSING_HINT)}</p>
      <ErrorText msg={err} />
      <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <ShieldCheck />}Create account</Button>
      <p className="text-xs text-muted-foreground">{t("You'll be this app's admin: you approve the accounts other people ask for.")}</p>
    </form>
  </AuthShell>;
}

/** Someone without an account asks for one. Nothing tells them whether the username was taken [A07-4]. */
function Signup({ onBack }: { onBack: () => void }) {
  const [username, setUsername] = useState("");
  const [pw, setPw] = useState(""), [pw2, setPw2] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false), [sent, setSent] = useState(false);
  if (sent) return <AuthShell title="Request sent" subtitle="An admin of this app needs to approve your account. Once they have, sign in with the username and password you chose.">
    {back(onBack)}
  </AuthShell>;
  return <AuthShell title="Request an account" subtitle={t("Ask for your own account on {app}. Your data is yours: other people on the app don't see it.", { app: APP.name })}>
    <form className="signup flex flex-col gap-4" onSubmit={async (e: FormEvent) => {
      e.preventDefault(); setErr("");
      if (pw !== pw2) return setErr("The two passwords don't match.");
      setBusy(true);
      try { await api("POST", "/api/auth/signup", { username, password: pw }); setSent(true); }
      catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
    }}>
      <TextField label="Username" name="username" value={username} onChange={setUsername} autoComplete="username" autoFocus minLength={3} maxLength={64} />
      <PasswordField label="Password" name="new-password" value={pw} onChange={setPw} autoComplete="new-password" minLength={12} />
      <PasswordField label="Password again" name="confirm-password" value={pw2} onChange={setPw2} autoComplete="new-password" />
      <p className="text-xs text-muted-foreground">{t(CHOOSING_HINT)}</p>
      <ErrorText msg={err} />
      <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Send />}Send request</Button>
      {back(onBack)}
    </form>
  </AuthShell>;
}

/** Lost the password and the recovery codes: whoever can create a folder on the server (Umbrel's Files app) can reset any account. */
function OwnerReset({ onDone, onBack }: { onDone: (codes: string[]) => Promise<void>; onBack: () => void }) {
  const [username, setUsername] = useState("");
  const [start, setStart] = useState<{ folder: string; ticket: string; expiresInMinutes: number } | null>(null);
  const [pw, setPw] = useState(""), [pw2, setPw2] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  if (!start) return <AuthShell title="Reset as the server's owner" subtitle="Lost your password and your recovery codes? You can still get in, by showing you control the Umbrel this app runs on.">
    <form className="owner-reset-start flex flex-col gap-4" onSubmit={async (e: FormEvent) => {
      e.preventDefault(); setErr(""); setBusy(true);
      try { setStart(await api("POST", "/api/auth/owner-reset/start", { username })); } catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
    }}>
      <p className="text-sm text-muted-foreground">{t("{app} gives you a folder name. You create that folder in {app}'s data folder with Umbrel's Files app, then choose a new password here. Your data stays as it is.", { app: APP.name })}</p>
      <p className="text-sm text-muted-foreground">{t("Not the Umbrel's owner? Ask an admin of this app to set a new password for you.")}</p>
      <TextField label="Username of the account" name="username" value={username} onChange={setUsername} autoComplete="username" autoFocus maxLength={64} />
      <ErrorText msg={err} />
      <Button type="submit" disabled={busy || !username.trim()}>{busy ? <Loader2 className="animate-spin" /> : <FolderPlus />}Start</Button>
      {back(onBack)}
    </form>
  </AuthShell>;
  return <AuthShell title="Create this folder" subtitle={t("Do this within {n} minutes, and keep this page open.", { n: start.expiresInMinutes })}>
    <form className="owner-reset flex flex-col gap-4" onSubmit={async (e: FormEvent) => {
      e.preventDefault(); setErr("");
      if (pw !== pw2) return setErr("The two passwords don't match.");
      setBusy(true);
      try { const r = await api<{ recoveryCodes: string[] }>("POST", "/api/auth/owner-reset/finish", { ticket: start.ticket, newPassword: pw }); await onDone(r.recoveryCodes); }
      catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
    }}>
      <div className="flex items-center gap-2 rounded-md border bg-muted/40 p-3">
        <code className="flex-1 font-mono text-base select-all" translate="no">{start.folder}</code>
        <Button type="button" variant="ghost" size="sm" onClick={() => navigator.clipboard?.writeText(start.folder).catch(() => {})}><Copy />Copy</Button>
      </div>
      <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
        <li>{t("On your Umbrel, open Files.")}</li>
        <li>{t("Go to Apps → {folder} → data.", { folder: APP.dataFolder })}</li>
        <li>{t("Make a new folder with exactly the name above.")}</li>
        <li>{t("Come back here and choose the new password.")}</li>
      </ol>
      <PasswordField label="New password" name="new-password" value={pw} onChange={setPw} autoComplete="new-password" minLength={12} />
      <PasswordField label="New password again" name="confirm-password" value={pw2} onChange={setPw2} autoComplete="new-password" />
      <ErrorText msg={err} />
      <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <KeyRound />}I made the folder: set new password</Button>
      {back(onBack)}
    </form>
  </AuthShell>;
}

function Login({ status, onDone }: { status: Status; onDone: (codes?: string[]) => Promise<void> }) {
  const [mode, setMode] = useState<"login" | "recover" | "owner" | "signup">("login");
  const [username, setUsername] = useState(""), [pw, setPw] = useState(""), [pw2, setPw2] = useState(""), [code, setCode] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const go = (m: typeof mode) => { setMode(m); setErr(""); setPw(""); setPw2(""); };
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr("");
    if (mode === "recover" && pw !== pw2) return setErr("The two passwords don't match.");
    setBusy(true);
    try {
      if (mode === "login") { const r = await api<{ recoveryCodes?: string[] }>("POST", "/api/auth/login", { username, password: pw }); await onDone(r.recoveryCodes); }
      else { await api("POST", "/api/auth/recover", { username, code, newPassword: pw }); await onDone(); }
    } catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
  };
  if (mode === "signup") return <Signup onBack={() => go("login")} />;
  if (mode === "owner") return <OwnerReset onDone={onDone} onBack={() => go("login")} />;
  if (mode === "recover") return <AuthShell title="Reset your password" subtitle="Use one of the recovery codes you saved when you created your account. Each code works once.">
    <form className="recover flex flex-col gap-4" onSubmit={submit}>
      <TextField label="Username" name="username" value={username} onChange={setUsername} autoComplete="username" autoFocus />
      <TextField label="Recovery code" name="code" value={code} onChange={setCode} autoComplete="one-time-code" className="font-mono" maxLength={100} />
      <PasswordField label="New password" name="new-password" value={pw} onChange={setPw} autoComplete="new-password" minLength={12} />
      <PasswordField label="New password again" name="confirm-password" value={pw2} onChange={setPw2} autoComplete="new-password" />
      <ErrorText msg={err} />
      <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <KeyRound />}Set new password</Button>
      {status.ownerReset && <Button type="button" variant="ghost" onClick={() => go("owner")}>Lost your recovery codes too?</Button>}
      {back(() => go("login"))}
    </form>
  </AuthShell>;
  return <AuthShell title="Welcome back" subtitle={t("Sign in to open {app}.", { app: APP.name })}>
    <form className="login flex flex-col gap-4" onSubmit={submit}>
      <TextField label="Username" name="username" value={username} onChange={setUsername} autoComplete="username" autoFocus />
      <PasswordField label="Password" name="password" value={pw} onChange={setPw} autoComplete="current-password" />
      <ErrorText msg={err} />
      <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <LockKeyhole />}Sign in</Button>
      <Button type="button" variant="ghost" onClick={() => go("recover")}>Forgot your password?</Button>
      {status.signupOpen && <div className="flex flex-col gap-2 border-t pt-4">
        <p className="text-center text-sm text-muted-foreground">{t("New here?")}</p>
        <Button type="button" variant="outline" onClick={() => go("signup")}><UserPlus />Request an account</Button>
      </div>}
    </form>
  </AuthShell>;
}

/** Wraps the app: shows setup or sign-in until there's a session, and asks for the password again
 *  when the server answers a critical action with "reauth". */
export function AuthGate({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [failed, setFailed] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [reauth, setReauth] = useState<((ok: boolean) => void) | null>(null);
  const refresh = useCallback(async () => {
    try { setStatus(await api<Status>("GET", "/api/auth/status")); setFailed(""); }
    catch (e) { setFailed(errorText(e)); }
  }, []);
  useEffect(() => {
    void refresh();
    setSignedOutHandler(() => void refresh());
    setReauthHandler(() => new Promise<boolean>((resolve) => setReauth(() => resolve)));
    return () => { setSignedOutHandler(null); setReauthHandler(null); };
  }, [refresh]);
  const signOut = useCallback(async () => { try { await api("POST", "/api/auth/logout"); } finally { await refresh(); } }, [refresh]);
  const signedIn = useCallback(async (c?: string[]) => { if (c?.length) setCodes(c); await refresh(); }, [refresh]);

  if (failed) return <AuthShell title={t("Can't reach {app}", { app: APP.name })} subtitle={failed}><Button onClick={() => void refresh()}><RefreshCw />Try again</Button></AuthShell>;
  if (!status) return null;
  if (codes) return <AuthShell title="Save your recovery codes" subtitle="If you forget your password, one of these codes lets you set a new one. There's no email reset.">
    <RecoveryCodes codes={codes} onDone={() => setCodes(null)} doneLabel={t("Open {app}", { app: APP.name })} />
  </AuthShell>;
  if (status.setupNeeded) return <Setup onDone={(c) => { setCodes(c); void refresh(); }} />;
  if (!status.authenticated) return <Login status={status} onDone={signedIn} />;
  return <AuthCtx.Provider value={{ user: status.user, isAdmin: status.user?.role === "admin", refresh, signOut }}>
    {children}
    {reauth && <ReauthDialog confirm={async (password) => { await api("POST", "/api/auth/reauth", { password }).catch((e) => { throw new Error(errorText(e)); }); }}
      onClose={(ok) => { reauth(ok); setReauth(null); }} />}
  </AuthCtx.Provider>;
}
