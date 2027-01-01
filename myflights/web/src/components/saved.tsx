/** What MyTrips (the source) and MyVouchers share around the copies saved on this device: the button to them when the
 *  app can't be reached or nobody is signed in, the page around them, and the question before signing out.
 *  The same file in both apps: node scripts/sync-ui-kit.mjs. */
import { CloudOff } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { APP } from "@/app.config";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AuthGate } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { clearSaved, listSaved, useSaved } from "@/lib/saved";
import { cn } from "@/lib/utils";

/** Tells the gate below that someone is signed in. */
function SignedIn({ onChange }: { onChange: (on: boolean) => void }) {
  useEffect(() => { onChange(true); return () => onChange(false); }, [onChange]);
  return null;
}
/** The app behind its sign-in, with a button to the saved copies while that is closed or the connection is gone.
 *  `hint` says how to save something, for a device that is offline with nothing on it. */
export function SavedGate({ label, hint, onOpen, children }: { label: string; hint: string; onOpen: () => void; children: ReactNode }) {
  const [signedIn, setSignedIn] = useState(false), [online, setOnline] = useState(() => navigator.onLine);
  const saved = useSaved();
  useEffect(() => {
    const on = () => setOnline(navigator.onLine);
    window.addEventListener("online", on); window.addEventListener("offline", on);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", on); };
  }, []);
  return <>
    <AuthGate><SignedIn onChange={setSignedIn} />{children}</AuthGate>
    {(!signedIn || !online) && !!saved?.length && <div className={cn("pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-4", signedIn ? "pb-[calc(env(safe-area-inset-bottom)+6rem)] lg:pb-6" : "pb-[calc(env(safe-area-inset-bottom)+1.5rem)]")}>
      <Button size="lg" variant="outline" className="pointer-events-auto bg-card shadow-md dark:bg-card" onClick={onOpen}><CloudOff />{label}</Button></div>}
    {!signedIn && !online && saved?.length === 0 && <p className="pointer-events-none fixed inset-x-0 bottom-0 z-40 mx-auto max-w-md px-6 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] text-center text-sm text-muted-foreground">{hint}</p>}
  </>;
}

/** The page around the saved copies: no menu, as nothing else works without the Umbrel. */
export function SavedPage({ onApp, children }: { onApp: () => void; children: ReactNode }) {
  return <div className="min-h-svh bg-background px-4 pt-[calc(env(safe-area-inset-top)+1.5rem)] pb-10"><div className="mx-auto max-w-2xl">
    <div className="mb-8 flex items-center justify-between gap-3"><span className="flex items-center gap-2.5 text-lg font-semibold" translate="no"><img src={APP.icon} alt="" className="size-8 rounded-[9px]" />{APP.name}</span>
      <Button variant="outline" onClick={onApp}>{t("Open the app")}</Button></div>
    {children}
  </div></div>;
}

/** Signing out removes the saved copies, so it says so first. Returns what to call for "Sign out", and the dialog. */
export function useSignOut(text: string, signOut: () => Promise<void>): { ask: () => Promise<void>; dialog: ReactNode } {
  const [asking, setAsking] = useState(false);
  // cleared first: without a connection the sign-out itself fails, and the copies must be gone all the same
  const leave = async () => { await clearSaved().catch(() => undefined); setAsking(false); await signOut().catch(() => undefined); };
  const ask = async () => { if ((await listSaved()).length) setAsking(true); else await leave(); };
  return { ask, dialog: asking && <Dialog open onOpenChange={(o) => !o && setAsking(false)}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader><DialogTitle>{t("Sign out and remove copies?")}</DialogTitle><DialogDescription>{text}</DialogDescription></DialogHeader>
      <DialogFooter className="flex-row justify-end gap-2"><Button variant="ghost" onClick={() => setAsking(false)}>{t("Cancel")}</Button><Button onClick={() => void leave()}>{t("Sign out")}</Button></DialogFooter>
    </DialogContent>
  </Dialog> };
}
