import { CloudOff, ListMusic, Music } from "lucide-react";
import { useEffect, useState } from "react";
import { LanguageProvider, t } from "@/lib/i18n";
import { AddButton, AppShell, requestAdd, type NavEntry } from "@/components/kit/app-shell";
import { WhatsNewPage } from "@/components/kit/whats-new";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthGate, useAuth } from "./lib/auth";
import { CrumbsProvider, useCrumbState } from "./lib/crumbs";
import { clearDownloads, listDownloads, listKeptSongs, useDownloads, useRenew } from "./lib/downloads";
import { Router, useNav, type View } from "./lib/router";
import { ThemeProvider } from "./lib/theme";
import { ToastProvider } from "./lib/toast";
import Chords from "./views/Chords";
import Offline from "./views/Offline";
import Settings from "./views/Settings";
import SetlistView from "./views/Setlist";
import Setlists from "./views/Setlists";
import SongView from "./views/Song";
import Songs from "./views/Songs";
import StageScreen from "./views/Stage";
import Teach from "./views/Teach";

const NAV: NavEntry[] = [{ id: "songs", label: "Songs", icon: Music }, { id: "setlists", label: "Setlists", icon: ListMusic }];
type Inside = Exclude<View, "sing" | "stage" | "offline" | "teach" | "chords">;
const SCREENS: Record<Inside, (p: { id: string }) => React.JSX.Element | null> = { songs: () => <Songs />, song: SongView, setlists: () => <Setlists />, setlist: SetlistView, settings: Settings, whatsnew: WhatsNewPage };

function Shell({ view }: { view: Inside | "teach" | "chords" }) {
  const { id, go, nonce } = useNav();
  const { user, signOut } = useAuth();
  const { crumbs } = useCrumbState();
  const [leaving, setLeaving] = useState(0);
  const username = user?.username ?? "";
  useRenew(username);
  if (view === "teach") return <Teach key={id} id={id} />;
  if (view === "chords") return <Chords key={id} id={id} />;
  const Screen = SCREENS[view];
  const inSetlists = view === "setlist" || view === "setlists";
  // signing out removes what was downloaded, so say so first
  const askSignOut = async () => { const n = (await listDownloads()).length + (await listKeptSongs()).length; if (n) setLeaving(n); else { await clearDownloads(); await signOut(); } };
  return <AppShell nav={NAV} view={view} go={go} crumbs={view === "song" || view === "setlist" ? crumbs ?? [] : undefined}
    activeNav={view === "song" ? "songs" : view === "setlist" ? "setlists" : undefined} user={user} onSignOut={() => void askSignOut()}
    add={<AddButton label={inSetlists ? t("New setlist") : t("Add a song")} onClick={() => { go(inSetlists ? "setlists" : "songs"); requestAdd(); }} />}>
    <Screen key={`${view}-${id}-${nonce}`} id={id} />
    {leaving > 0 && <Dialog open onOpenChange={(o) => !o && setLeaving(0)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>{t("Sign out and remove downloads?")}</DialogTitle>
          <DialogDescription>{t("Signing out also removes the songs and setlists saved on this device. You can save them again after signing in.")}</DialogDescription></DialogHeader>
        <DialogFooter className="flex-row justify-end gap-2"><Button variant="ghost" onClick={() => setLeaving(0)}>{t("Cancel")}</Button>
          <Button onClick={async () => { await clearDownloads(); setLeaving(0); await signOut(); }}>{t("Sign out")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>}
  </AppShell>;
}

/** Shown over the sign-in or "Can't reach" page: the way to what is saved on this device, or, offline with
 *  none, how to get them. */
function OfflineDoor() {
  const { go } = useNav();
  const saved = useDownloads(), n = saved && saved.sets.length + saved.songs.length;
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(navigator.onLine);
    window.addEventListener("online", on); window.addEventListener("offline", on);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", on); };
  }, []);
  if (n === 0 && !online) return <p className="pointer-events-none fixed inset-x-0 bottom-0 z-40 mx-auto max-w-md px-6 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] text-center text-sm text-muted-foreground">{t("Nothing is saved on this device. When you are online, open Settings → Without internet to keep all your songs and setlists here.")}</p>;
  return n ? <div className="pointer-events-none fixed inset-0 z-40 flex items-end justify-center px-4 pb-[calc(env(safe-area-inset-bottom)+1.5rem)]">
    <Button size="lg" variant="outline" className="pointer-events-auto bg-card shadow-md dark:bg-card" onClick={() => go("offline")}><CloudOff />{t("Open saved songs")}</Button></div> : null;
}
/** Tells Root that someone is signed in, so the door above goes away. */
function SignedIn({ onChange }: { onChange: (on: boolean) => void }) {
  useEffect(() => { onChange(true); return () => onChange(false); }, [onChange]);
  return null;
}

function Root() {
  const { view, id } = useNav();
  const [signedIn, setSignedIn] = useState(false);
  // the stage and the downloaded setlists work without a session or a connection
  if (view === "stage" || view === "sing") return <StageScreen key={`${view}-${id}`} kind={view} id={id} />;
  if (view === "offline") return <Offline />;
  return <>
    <AuthGate><SignedIn onChange={setSignedIn} /><CrumbsProvider><Shell view={view} /></CrumbsProvider></AuthGate>
    {!signedIn && <OfflineDoor />}
  </>;
}

export default function App() {
  return <LanguageProvider><ThemeProvider><TooltipProvider><ToastProvider><Router><Root /></Router></ToastProvider></TooltipProvider></ThemeProvider></LanguageProvider>;
}
