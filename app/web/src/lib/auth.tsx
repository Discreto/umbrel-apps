/**
 * The app's own login in the browser (CLAUDE.md U-06, A07): first-run account creation with
 * recovery codes, sign-in, recovery, and a password prompt before destructive actions (A06-4).
 */
import { KeyRound, Loader2, LockKeyhole, ShieldCheck } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AuthShell, PasswordField, RecoveryCodes, ReauthDialog, TextField } from "@/components/kit/auth";
import { ErrorText } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, ReauthError } from "./api";

type Status = { hasAccount: boolean; signedIn: boolean; needsUsername?: boolean };
const AuthCtx = createContext<{ signOut: () => Promise<void>; withReauth: <T>(fn: () => Promise<T>) => Promise<T> }>({ signOut: async () => {}, withReauth: (fn) => fn() });
export const useAuth = () => useContext(AuthCtx);

const Shell = AuthShell;
const Err = ErrorText;
export { RecoveryCodes };

function Setup({ onDone }: { onDone: () => void }) {
  const [username, setUsername] = useState("");
  const [pw, setPw] = useState(""), [pw2, setPw2] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  if (codes) return <Shell title="Save your recovery codes" subtitle="If you forget your password, one of these codes lets you set a new one. There's no email reset.">
    <RecoveryCodes codes={codes} onDone={onDone} doneLabel="Open MyFinances" />
  </Shell>;
  return <Shell title="Create your account" subtitle="This account protects your finances, even when someone reaches the app without your Umbrel login.">
    <form className="setup flex flex-col gap-4" onSubmit={async (e) => {
      e.preventDefault(); setErr("");
      if (pw !== pw2) return setErr("The two passwords don't match.");
      setBusy(true);
      try { const r = await api<{ recoveryCodes: string[] }>("/auth/setup", { method: "POST", json: { username, password: pw } }); setCodes(r.recoveryCodes); }
      catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
    }}>
      <TextField label="Username" name="username" value={username} onChange={setUsername} autoComplete="username" autoFocus minLength={3} maxLength={32} />
      <PasswordField label="Password" name="new-password" value={pw} onChange={setPw} autoComplete="new-password" />
      <PasswordField label="Password again" name="confirm-password" value={pw2} onChange={setPw2} autoComplete="new-password" />
      <p className="text-xs text-muted-foreground">At least 8 characters; a few words strung together is easy to remember and hard to guess. Any characters are fine.</p>
      <Err msg={err} />
      <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <ShieldCheck />}Create account</Button>
    </form>
  </Shell>;
}

function Login({ onDone, needsUsername }: { onDone: () => void; needsUsername: boolean }) {
  const [mode, setMode] = useState<"login" | "recover">("login");
  const [username, setUsername] = useState("");
  const [pw, setPw] = useState(""), [code, setCode] = useState(""), [pw2, setPw2] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(""); setBusy(true);
    try {
      if (mode === "login") await api("/auth/login", { method: "POST", json: { username, password: pw } });
      else {
        if (pw !== pw2) { setErr("The two passwords don't match."); return; }
        await api("/auth/recover", { method: "POST", json: { username, code, newPassword: pw } });
      }
      onDone();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  if (mode === "recover") return <Shell title="Reset your password" subtitle="Use one of the recovery codes you saved when you created your account. Each code works once.">
    <form className="recover flex flex-col gap-4" onSubmit={submit}>
      {!needsUsername && <TextField label="Username" name="username" value={username} onChange={setUsername} autoComplete="username" autoFocus />}
      <label className="grid gap-2 text-sm font-medium">Recovery code<Input value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" placeholder="xxxx-xxxx-xxxx-xxxx-xxxx-xxxx-xxxx-xxxx" className="font-mono" maxLength={100} autoFocus={needsUsername} required /></label>
      <PasswordField label="New password" name="new-password" value={pw} onChange={setPw} autoComplete="new-password" />
      <PasswordField label="New password again" name="confirm-password" value={pw2} onChange={setPw2} autoComplete="new-password" />
      <Err msg={err} />
      <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <KeyRound />}Set new password</Button>
      <Button type="button" variant="ghost" onClick={() => { setMode("login"); setErr(""); }}>Back to sign in</Button>
    </form>
  </Shell>;
  return <Shell title="Welcome back" subtitle={needsUsername ? "MyFinances now signs in with a username and password, like your other apps. Choose your username once, and enter your password." : "Sign in to open MyFinances."}>
    <form className="login flex flex-col gap-4" onSubmit={submit}>
      <TextField label={needsUsername ? "Choose a username" : "Username"} name="username" value={username} onChange={setUsername} autoComplete="username" autoFocus maxLength={32} />
      {needsUsername && <p className="-mt-2 text-xs text-muted-foreground">3-32 characters: a-z, 0-9, dot, dash or underscore.</p>}
      <PasswordField label="Password" name="password" value={pw} onChange={setPw} autoComplete="current-password" />
      <Err msg={err} />
      <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <LockKeyhole />}Sign in</Button>
      <Button type="button" variant="ghost" onClick={() => { setMode("recover"); setErr(""); setPw(""); }}>Forgot your password?</Button>
    </form>
  </Shell>;
}

/** Wraps the app: shows setup or sign-in until there's a session, and offers withReauth() to screens. */
export function AuthGate({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [reauth, setReauth] = useState<{ resolve: (ok: boolean) => void } | null>(null);
  const check = useCallback(() => api<Status>("/auth/status").then(setStatus).catch(() => setStatus({ hasAccount: true, signedIn: false })), []);
  useEffect(() => { check(); const on = () => check(); window.addEventListener("auth-required", on); return () => window.removeEventListener("auth-required", on); }, [check]);
  const pending = useRef<{ resolve: (ok: boolean) => void } | null>(null);

  const withReauth = useCallback(async <T,>(fn: () => Promise<T>): Promise<T> => {
    try { return await fn(); }
    catch (e) {
      if (!(e instanceof ReauthError)) throw e;
      const ok = await new Promise<boolean>((resolve) => { pending.current = { resolve }; setReauth({ resolve }); });
      if (!ok) throw new Error("Cancelled");
      return fn();
    }
  }, []);
  const signOut = useCallback(async () => { try { await api("/auth/logout", { method: "POST" }); } finally { setStatus({ hasAccount: true, signedIn: false }); } }, []);

  if (!status) return null;
  if (!status.hasAccount) return <Setup onDone={check} />;
  if (!status.signedIn) return <Login onDone={check} needsUsername={!!status.needsUsername} />;
  const close = (ok: boolean) => { reauth?.resolve(ok); setReauth(null); };
  return <AuthCtx.Provider value={{ signOut, withReauth }}>
    {children}
    {reauth && <ReauthDialog confirm={async (password) => { await api("/auth/confirm", { method: "POST", json: { password } }); }} onClose={close} />}
  </AuthCtx.Provider>;
}
