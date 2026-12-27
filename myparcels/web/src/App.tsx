import { Archive as ArchiveIcon, Package } from "lucide-react";
import { LanguageProvider, t } from "@/lib/i18n";
import { AddButton, AppShell, requestAdd, type NavEntry } from "@/components/kit/app-shell";
import { WhatsNewPage } from "@/components/kit/whats-new";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthGate, useAuth } from "./lib/auth";
import { CrumbsProvider, useCrumbState } from "./lib/crumbs";
import { Router, useNav, type View } from "./lib/router";
import { ThemeProvider } from "./lib/theme";
import { ToastProvider } from "./lib/toast";
import Archive from "./views/Archive";
import ParcelView from "./views/Parcel";
import Parcels from "./views/Parcels";
import Settings from "./views/Settings";

const NAV: NavEntry[] = [{ id: "parcels", label: "Packages", icon: Package }, { id: "archive", label: "Archive", icon: ArchiveIcon }];
const SCREENS: Record<View, (p: { id: string }) => React.JSX.Element | null> = { parcels: Parcels, parcel: ParcelView, archive: Archive, settings: Settings, whatsnew: WhatsNewPage };

function Shell() {
  const { view, id, go, nonce } = useNav();
  const { user, signOut } = useAuth();
  const { crumbs } = useCrumbState();
  const Screen = SCREENS[view];
  return <AppShell nav={NAV} view={view} go={go} crumbs={view === "parcel" ? crumbs ?? [] : undefined}
    activeNav={view === "parcel" ? "parcels" : undefined} user={user} onSignOut={() => void signOut()} add={<AddButton label={t("Add a package")} onClick={() => { go("parcels"); requestAdd(); }} />}>
    <Screen key={`${view}-${id}-${nonce}`} id={id} />
  </AppShell>;
}

export default function App() {
  return <LanguageProvider><ThemeProvider><TooltipProvider><ToastProvider><AuthGate><Router><CrumbsProvider><Shell /></CrumbsProvider></Router></AuthGate></ToastProvider></TooltipProvider></ThemeProvider></LanguageProvider>;
}
