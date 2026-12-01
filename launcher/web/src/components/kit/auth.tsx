/** Shared UI kit (same in every umbrel-apps app; MyFinances is the source, see scripts/sync-ui-kit.mjs).
 *  Pieces of the sign-in screens: the centred card with the app icon, password fields, recovery codes
 *  (shown once, with copy and download) and the "Confirm it's you" password dialog. Each app wires
 *  them to its own /api/auth routes in src/lib/auth.tsx. */
import { Check, Copy, Download } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { APP } from "@/app.config";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { t } from "@/lib/i18n";
import { LanguageMenu } from "./app-shell";
import { ErrorText } from "./blocks";

export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return <div className="relative flex min-h-svh items-center justify-center bg-background px-4 py-10">
    <div className="absolute top-4 right-4"><LanguageMenu /></div>
    <div className="w-full max-w-md">
      <div className="mb-6 flex flex-col items-center text-center">
        <img src={APP.icon} alt="" className="mb-4 size-14 rounded-2xl" />
        <h1 className="text-2xl font-medium">{t(title)}</h1>
        {subtitle && <p className="mt-1.5 text-sm text-muted-foreground">{typeof subtitle === "string" ? t(subtitle) : subtitle}</p>}
      </div>
      <Card><CardContent className="flex flex-col gap-4">{children}</CardContent></Card>
      <p className="mt-4 text-center text-xs text-muted-foreground">{t(APP.footnote)}</p>
    </div>
  </div>;
}

export function TextField({ label, value, onChange, autoComplete, autoFocus, name, type = "text", maxLength = 128, placeholder, className, minLength }:
  { label: string; value: string; onChange: (v: string) => void; autoComplete: string; autoFocus?: boolean; name: string; type?: "text" | "password"; maxLength?: number; placeholder?: string; className?: string; minLength?: number }) {
  return <label className="grid gap-2 text-sm font-medium">{t(label)}
    <Input type={type} name={name} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} autoFocus={autoFocus} maxLength={maxLength} minLength={minLength}
      placeholder={placeholder} className={className} autoCapitalize={type === "text" ? "none" : undefined} spellCheck={type === "text" ? false : undefined} required />
  </label>;
}
export const PasswordField = (p: Omit<Parameters<typeof TextField>[0], "type">) => <TextField {...p} type="password" />;

/** Shows recovery codes once, with copy and download, and asks the user to confirm they saved them. */
export function RecoveryCodes({ codes, onDone, doneLabel = "Continue" }: { codes: string[]; onDone: () => void; doneLabel?: string }) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const text = `${APP.name} recovery codes\nEach code works once. Keep them somewhere safe, away from this device.\n\n${codes.join("\n")}\n`;
  return <div className="recovery-codes flex flex-col gap-4">
    <div className="grid gap-1.5 rounded-xl bg-container-inset p-3 font-mono text-[13px] sm:grid-cols-1">{codes.map((c) => <span key={c} className="rounded-md bg-card px-2 py-1.5 text-center shadow-border-xs">{c}</span>)}</div>
    <div className="flex gap-2">
      <Button variant="outline" className="flex-1" onClick={async () => { try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setCopied(false); } }}>{copied ? <Check /> : <Copy />}{copied ? t("Copied") : t("Copy")}</Button>
      <Button variant="outline" className="flex-1" onClick={() => {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
        a.download = `${APP.slug}-recovery-codes.txt`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      }}><Download />{t("Download")}</Button>
    </div>
    <label className="flex items-start gap-2 text-sm"><Checkbox checked={saved} onCheckedChange={(v) => setSaved(v === true)} className="mt-0.5" />{t("I've saved these codes. I understand they're shown only once.")}</label>
    <Button disabled={!saved} onClick={onDone}>{t(doneLabel)}</Button>
  </div>;
}

/** "Confirm it's you": asks for the password before a destructive or sensitive action.
 *  confirm() calls the app's reauth route and throws with a message when the password is wrong. */
export function ReauthDialog({ confirm, onClose }: { confirm: (password: string) => Promise<void>; onClose: (ok: boolean) => void }) {
  const [pw, setPw] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  return <Dialog open onOpenChange={(o) => !o && onClose(false)}>
    <DialogContent className="reauth-dialog sm:max-w-sm">
      <DialogHeader><DialogTitle>{t("Confirm it's you")}</DialogTitle><DialogDescription>{t("Enter your password to continue. This keeps someone who finds your device unlocked from deleting your data.")}</DialogDescription></DialogHeader>
      <form className="flex flex-col gap-3" onSubmit={async (e: FormEvent) => {
        e.preventDefault(); setBusy(true); setErr("");
        try { await confirm(pw); onClose(true); }
        catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
      }}>
        <PasswordField label={t("Password")} name="password" value={pw} onChange={setPw} autoComplete="current-password" autoFocus />
        <ErrorText msg={err} />
        <DialogFooter className="flex-row justify-end gap-2"><Button type="button" variant="ghost" onClick={() => onClose(false)}>{t("Cancel")}</Button><Button type="submit" disabled={busy}>{t("Confirm")}</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
