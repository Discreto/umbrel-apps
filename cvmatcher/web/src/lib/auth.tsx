/**
 * The app's own login in the browser (CLAUDE.md U-06, A07): first-run account creation with
 * recovery codes, sign-in, recovery, and a password prompt before critical actions (A06-4).
 * Screens come from the shared kit (components/kit/auth); this file wires them to /api/auth.
 */
import { KeyRound, Loader2, LockKeyhole, RefreshCw, ShieldCheck } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { AuthShell, PasswordField, ReauthDialog, RecoveryCodes, TextField } from "@/components/kit/auth";
import { ErrorText } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { api, errorText, setReauthHandler, setSignedOutHandler } from "./api";

interface Status { setupNeeded: boolean; authenticated: boolean; user: { username: string; displayName: string } | null }
const AuthCtx = createContext<{ user: Status["user"]; refresh: () => Promise<void>; signOut: () => Promise<void> }>({ user: null, refresh: async () => {}, signOut: async () => {} });
export const useAuth = () => useContext(AuthCtx);
export { RecoveryCodes };

function Setup({ onDone }: { onDone: (codes: string[]) => void }) {
  const [username, setUsername] = useState(""), [displayName, setDisplayName] = useState("");
  const [pw, setPw] = useState(""), [pw2, setPw2] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  return <AuthShell title="Create your account" subtitle="This account protects the CVs stored here, even when someone reaches the app without your Umbrel login. Your name is recorded on every decision you sign off.">
    <form className="setup flex flex-col gap-4" onSubmit={async (e: FormEvent) => {
      e.preventDefault(); setErr("");
      if (pw !== pw2) return setErr("The two passwords don't match.");
      setBusy(true);
      try { const r = await api<{ recoveryCodes: string[] }>("POST", "/api/auth/setup", { username, displayName, password: pw }); onDone(r.recoveryCodes); }
      catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
    }}>
      <TextField label="Username" name="username" value={username} onChange={setUsername} autoComplete="username" autoFocus minLength={3} maxLength={64} />
      <TextField label="Your name (shown as reviewer)" name="name" value={displayName} onChange={setDisplayName} autoComplete="name" maxLength={100} />
      <PasswordField label="Password" name="new-password" value={pw} onChange={setPw} autoComplete="new-password" minLength={12} />
      <PasswordField label="Password again" name="confirm-password" value={pw2} onChange={setPw2} autoComplete="new-password" />
      <p className="text-xs text-muted-foreground">At least 12 characters; a few words strung together is easy to remember and hard to guess. Any characters are fine.</p>
      <ErrorText msg={err} />
      <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <ShieldCheck />}Create account</Button>
    </form>
  </AuthShell>;
}

function Login({ onDone }: { onDone: () => Promise<void> }) {
  const [mode, setMode] = useState<"login" | "recover">("login");
  const [username, setUsername] = useState(""), [pw, setPw] = useState(""), [pw2, setPw2] = useState(""), [code, setCode] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr("");
    if (mode === "recover" && pw !== pw2) return setErr("The two passwords don't match.");
    setBusy(true);
    try {
      if (mode === "login") await api("POST", "/api/auth/login", { username, password: pw });
      else await api("POST", "/api/auth/recover", { username, code, newPassword: pw });
      await onDone();
    } catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
  };
  if (mode === "recover") return <AuthShell title="Reset your password" subtitle="Use one of the recovery codes you saved when you created your account. Each code works once.">
    <form className="recover flex flex-col gap-4" onSubmit={submit}>
      <TextField label="Username" name="username" value={username} onChange={setUsername} autoComplete="username" autoFocus />
      <TextField label="Recovery code" name="code" value={code} onChange={setCode} autoComplete="one-time-code" className="font-mono" maxLength={100} />
      <PasswordField label="New password" name="new-password" value={pw} onChange={setPw} autoComplete="new-password" minLength={12} />
      <PasswordField label="New password again" name="confirm-password" value={pw2} onChange={setPw2} autoComplete="new-password" />
      <ErrorText msg={err} />
      <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <KeyRound />}Set new password</Button>
      <Button type="button" variant="ghost" onClick={() => { setMode("login"); setErr(""); }}>Back to sign in</Button>
    </form>
  </AuthShell>;
  return <AuthShell title="Welcome back" subtitle="Sign in to open CV Matcher.">
    <form className="login flex flex-col gap-4" onSubmit={submit}>
      <TextField label="Username" name="username" value={username} onChange={setUsername} autoComplete="username" autoFocus />
      <PasswordField label="Password" name="password" value={pw} onChange={setPw} autoComplete="current-password" />
      <ErrorText msg={err} />
      <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <LockKeyhole />}Sign in</Button>
      <Button type="button" variant="ghost" onClick={() => { setMode("recover"); setErr(""); setPw(""); }}>Forgot your password?</Button>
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

  if (failed) return <AuthShell title="Can't reach CV Matcher" subtitle={failed}><Button onClick={() => void refresh()}><RefreshCw />Try again</Button></AuthShell>;
  if (!status) return null;
  if (codes) return <AuthShell title="Save your recovery codes" subtitle="If you forget your password, one of these codes lets you set a new one. There's no email reset.">
    <RecoveryCodes codes={codes} onDone={() => setCodes(null)} doneLabel="Open CV Matcher" />
  </AuthShell>;
  if (status.setupNeeded) return <Setup onDone={(c) => { setCodes(c); void refresh(); }} />;
  if (!status.authenticated) return <Login onDone={refresh} />;
  return <AuthCtx.Provider value={{ user: status.user, refresh, signOut }}>
    {children}
    {reauth && <ReauthDialog confirm={async (password) => { await api("POST", "/api/auth/reauth", { password }).catch((e) => { throw new Error(errorText(e)); }); }}
      onClose={(ok) => { reauth(ok); setReauth(null); }} />}
  </AuthCtx.Provider>;
}
