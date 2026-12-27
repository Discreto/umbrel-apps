import { Folder, Images, Share2 } from "lucide-react";
import { LanguageProvider, t } from "@/lib/i18n";
import { AddButton, AppShell, requestAdd, type NavEntry } from "@/components/kit/app-shell";
import { WhatsNewPage } from "@/components/kit/whats-new";
import { FoldersPanel } from "@/components/folder-bits";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthGate, useAuth } from "./lib/auth";
import { CrumbsProvider, useCrumbState } from "./lib/crumbs";
import { Router, useNav, type View } from "./lib/router";
import { ThemeProvider } from "./lib/theme";
import { ToastProvider } from "./lib/toast";
import Photos from "./views/Photos";
import PublicLink from "./views/PublicLink";
import Settings from "./views/Settings";
import Shared from "./views/Shared";

// Folders first: the app opens on them (the logo goes there too)
const NAV: NavEntry[] = [{ id: "folders", label: "Folders", icon: Folder }, { id: "photos", label: "Photos", icon: Images }, { id: "shared", label: "Shared", icon: Share2 }];
const SCREENS: Record<View, (p: { id: string }) => React.JSX.Element | null> = { photos: Photos, folders: Photos, folder: Photos, favourites: Photos, archive: Photos, trash: Photos, shared: Shared, settings: Settings, whatsnew: WhatsNewPage };

function Shell() {
  const { view, id, go, nonce } = useNav();
  const { user, signOut } = useAuth();
  const { crumbs } = useCrumbState();
  const Screen = SCREENS[view];
  return <AppShell nav={NAV} view={view} go={go} crumbs={view === "folder" ? crumbs ?? [] : undefined}
    activeNav={view === "folder" ? "folders" : undefined} user={user} onSignOut={() => void signOut()}
    sidebar={{ label: "Folders", render: (close) => <FoldersPanel onNavigate={close} /> }} add={<AddButton label={t("Upload")} onClick={() => { if (view !== "folder" || id === "none") go("photos"); requestAdd(); }} />}>
    <Screen key={`${view}-${id}-${nonce}`} id={id} />
  </AppShell>;
}

/** A share link (#s/<token>) is shown without signing in; everything else is behind the app's own sign-in. */
const linkToken = () => { const m = /^#s\/([A-Za-z0-9_-]{20,64})$/.exec(location.hash); return m ? m[1]! : ""; };

export default function App() {
  const token = linkToken();
  return <LanguageProvider><ThemeProvider><TooltipProvider><ToastProvider>
    {token ? <PublicLink token={token} />
      : <AuthGate><Router><CrumbsProvider><Shell /></CrumbsProvider></Router></AuthGate>}
  </ToastProvider></TooltipProvider></ThemeProvider></LanguageProvider>;
}
