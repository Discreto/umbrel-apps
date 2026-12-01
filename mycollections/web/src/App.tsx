import { BarChart3, Heart, LayoutGrid } from "lucide-react";
import { LanguageProvider } from "@/lib/i18n";
import { AppShell, type NavEntry } from "@/components/kit/app-shell";
import { WhatsNewPage } from "@/components/kit/whats-new";
import { CollectionsPanel } from "@/components/collection-bits";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthGate, useAuth } from "./lib/auth";
import { CrumbsProvider, useCrumbState } from "./lib/crumbs";
import { Router, useNav, type View } from "./lib/router";
import { ThemeProvider } from "./lib/theme";
import { ToastProvider } from "./lib/toast";
import CollectionView from "./views/Collection";
import Collections from "./views/Collections";
import Settings from "./views/Settings";
import StatsView from "./views/Stats";
import Wishlist from "./views/Wishlist";

const NAV: NavEntry[] = [{ id: "collections", label: "Collections", icon: LayoutGrid }, { id: "wishlist", label: "Wishlist", icon: Heart }, { id: "stats", label: "Stats", icon: BarChart3 }];
const TITLES: Record<string, string> = { collections: "Collections", wishlist: "Wishlist", stats: "Statistics", settings: "Settings", whatsnew: "What's new" };
const SCREENS: Record<View, (p: { id: string }) => React.JSX.Element | null> = { collections: Collections, collection: CollectionView, wishlist: Wishlist, stats: StatsView, settings: Settings, whatsnew: WhatsNewPage };

function Shell() {
  const { view, id, go, nonce } = useNav();
  const { signOut } = useAuth();
  const { crumbs } = useCrumbState();
  const Screen = SCREENS[view];
  return <AppShell nav={NAV} view={view} go={go} titles={TITLES} crumbs={view === "collection" ? crumbs ?? [] : undefined}
    activeNav={view === "collection" ? "collections" : undefined} onSignOut={() => void signOut()}
    sidebar={{ label: "Collections", render: (close) => <CollectionsPanel onNavigate={close} /> }}>
    <Screen key={`${view}-${id}-${nonce}`} id={id} />
  </AppShell>;
}

export default function App() {
  return <LanguageProvider><ThemeProvider><TooltipProvider><ToastProvider><AuthGate><Router><CrumbsProvider><Shell /></CrumbsProvider></Router></AuthGate></ToastProvider></TooltipProvider></ThemeProvider></LanguageProvider>;
}
