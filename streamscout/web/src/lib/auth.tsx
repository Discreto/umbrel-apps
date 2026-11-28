/**
 * The app's own login (CLAUDE.md U-06, A07): first-run account, sign-in, recovery with a code, and a
 * password prompt before critical actions (A06-4). Screens come from the shared kit (components/kit/auth).
 */
import { KeyRound, Loader2, LockKeyhole, RefreshCw, ShieldCheck } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AuthShell, PasswordField, ReauthDialog, RecoveryCodes, TextField } from "@/components/kit/auth";
import { ErrorText } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { notify } from "@/lib/toast";
import { api, ApiError, TEST_PAGE } from "./api";

type Status = { setupDone: boolean; signedIn: boolean };
const AuthCtx = createContext<{ signOut: () => Promise<void>; withReauth: <T>(fn: () => Promise<T>) => Promise<T> }>({ signOut: async () => {}, withReauth: (fn) => fn() });
export const useAuth = () => useContext(AuthCtx);

function Setup({ onDone }: { onDone: (codes: string[]) => void }) {
  const [username, setUsername] = useState(""), [pw, setPw] = useState(""), [pw2, setPw2] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  return <AuthShell title="Create your account" subtitle="This account protects StreamScout, even when someone reaches the app without your Umbrel login.">
    <form className="setup flex flex-col gap-4" onSubmit={async (e: FormEvent) => {
      e.preventDefault(); setErr("");
      if (pw !== pw2) return setErr("The two passwords don't match.");
      setBusy(true);
      try { const r = await api<{ recoveryCodes: string[] }>("api/auth/setup", { method: "POST", body: { username, password: pw } }); onDone(r.recoveryCodes); }
      catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
    }}>
      <TextField label="Username" name="username" value={username} onChange={setUsername} autoComplete="username" autoFocus />
      <PasswordField label="Password" name="new-password" value={pw} onChange={setPw} autoComplete="new-password" />
      <PasswordField label="Password again" name="confirm-password" value={pw2} onChange={setPw2} autoComplete="new-password" />
      <p className="text-xs text-muted-foreground">At least 12 characters; a few words strung together is easy to remember and hard to guess. Any characters are fine.</p>
      <ErrorText msg={err} />
      <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <ShieldCheck />}Create account</Button>
    </form>
  </AuthShell>;
}

function Login({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<"login" | "recover">("login");
  const [username, setUsername] = useState(""), [pw, setPw] = useState(""), [pw2, setPw2] = useState(""), [code, setCode] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr("");
    if (mode === "recover" && pw !== pw2) return setErr("The two passwords don't match.");
    setBusy(true);
    try {
      if (mode === "login") await api("api/auth/login", { method: "POST", body: { username, password: pw } });
      else {
        const r = await api<{ codesLeft: number }>("api/auth/recover", { method: "POST", body: { username, code, newPassword: pw } });
        if (r.codesLeft <= 3) notify(`You have ${r.codesLeft} recovery codes left. Make new ones in Settings.`);
      }
      onDone();
    } catch (e) { setErr((e as Error).message); setPw(""); } finally { setBusy(false); }
  };
  if (mode === "recover") return <AuthShell title="Reset your password" subtitle="Use one of the recovery codes you saved when you created your account. This also unlocks the account and signs out every device.">
    <form className="recover flex flex-col gap-4" onSubmit={submit}>
      <TextField label="Username" name="username" value={username} onChange={setUsername} autoComplete="username" autoFocus />
      <TextField label="Recovery code" name="code" value={code} onChange={setCode} autoComplete="one-time-code" className="font-mono" maxLength={100} />
      <PasswordField label="New password" name="new-password" value={pw} onChange={setPw} autoComplete="new-password" />
      <PasswordField label="New password again" name="confirm-password" value={pw2} onChange={setPw2} autoComplete="new-password" />
      <ErrorText msg={err} />
      <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <KeyRound />}Set new password</Button>
      <Button type="button" variant="ghost" onClick={() => { setMode("login"); setErr(""); }}>Back to sign in</Button>
    </form>
  </AuthShell>;
  return <AuthShell title="Welcome back" subtitle="Sign in to open StreamScout.">
    <form className="login flex flex-col gap-4" onSubmit={submit}>
      <TextField label="Username" name="username" value={username} onChange={setUsername} autoComplete="username" autoFocus />
      <PasswordField label="Password" name="password" value={pw} onChange={setPw} autoComplete="current-password" />
      <ErrorText msg={err} />
      <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <LockKeyhole />}Sign in</Button>
      <Button type="button" variant="ghost" onClick={() => { setMode("recover"); setErr(""); setPw(""); }}>Forgot your password?</Button>
    </form>
  </AuthShell>;
}

/** Wraps the app: setup or sign-in until there's a session; withReauth() retries a critical action
 *  once after asking for the password. */
export function AuthGate({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [failed, setFailed] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [reauth, setReauth] = useState<((ok: boolean) => void) | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);
  const check = useCallback(async () => {
    try { setStatus(await api<Status>("api/auth/status")); setFailed(""); }
    catch (e) { setFailed((e as Error).message); }
  }, []);
  useEffect(() => { void check(); const on = () => void check(); window.addEventListener("auth-required", on); return () => window.removeEventListener("auth-required", on); }, [check]);
  const withReauth = useCallback(async <T,>(fn: () => Promise<T>): Promise<T> => {
    try { return await fn(); }
    catch (e) {
      if (!(e instanceof ApiError) || e.code !== "reauth") throw e;
      const ok = await new Promise<boolean>((resolve) => { resolver.current = resolve; setReauth(() => resolve); });
      if (!ok) throw new ApiError("Cancelled.", 0, "cancelled");
      return fn();
    }
  }, []);
  const signOut = useCallback(async () => { try { await api("api/auth/logout", { method: "POST", body: {} }); } catch { /* signed out anyway */ } await check(); }, [check]);

  if (failed) return <AuthShell title="Can't reach StreamScout" subtitle={failed}><Button onClick={() => void check()}><RefreshCw />Try again</Button></AuthShell>;
  if (!status) return null;
  if (codes) return <AuthShell title="Save your recovery codes" subtitle="If you forget your password, one of these codes lets you set a new one. There's no email reset.">
    <RecoveryCodes codes={codes} onDone={() => { setCodes(null); void check(); }} doneLabel="Open StreamScout" />
  </AuthShell>;
  if (!status.setupDone && !TEST_PAGE) return <Setup onDone={setCodes} />;
  if (!status.signedIn && !TEST_PAGE) return <Login onDone={() => void check()} />;
  return <AuthCtx.Provider value={{ signOut, withReauth }}>
    {children}
    {reauth && <ReauthDialog confirm={async (password) => { await api("api/auth/reauth", { method: "POST", body: { password } }); }}
      onClose={(ok) => { reauth(ok); setReauth(null); }} />}
  </AuthCtx.Provider>;
}
