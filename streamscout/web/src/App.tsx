import { Bookmark, House, ListChecks, Search as SearchIcon } from "lucide-react";
import { LanguageProvider } from "@/lib/i18n";
import { AppShell, type NavEntry } from "@/components/kit/app-shell";
import { WhatsNewPage } from "@/components/kit/whats-new";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SetupSidebar } from "@/components/setup-sidebar";
import { AuthGate, useAuth } from "./lib/auth";
import { DataProvider } from "./lib/data";
import { Router, useNav, type View } from "./lib/router";
import { ThemeProvider } from "./lib/theme";
import { ToastProvider } from "./lib/toast";
import Home from "./views/Home";
import Library, { WatchList } from "./views/Library";
import Search from "./views/Search";
import Settings from "./views/Settings";

const NAV: NavEntry[] = [{ id: "home", label: "Home", icon: House }, { id: "search", label: "Search", icon: SearchIcon }, { id: "watchlist", label: "Watch list", icon: Bookmark }, { id: "library", label: "Watched", icon: ListChecks }];
const TITLES: Record<string, string> = { home: "Home", search: "Search", watchlist: "Watch list", library: "Watched list", settings: "Settings", whatsnew: "What's new" };
const SCREENS: Record<View, () => React.JSX.Element | null> = { home: Home, search: Search, watchlist: WatchList, library: Library, settings: Settings, whatsnew: WhatsNewPage };

function Shell() {
  const { view, go, nonce } = useNav();
  const { signOut } = useAuth();
  const Screen = SCREENS[view];
  return <AppShell nav={NAV} view={view} go={go} titles={TITLES} onSignOut={() => void signOut()}
    sidebar={{ label: "Your setup", render: (close) => <SetupSidebar onNavigate={close} /> }}>
    <Screen key={`${view}-${nonce}`} />
  </AppShell>;
}

export default function App() {
  return <LanguageProvider><ThemeProvider><TooltipProvider><ToastProvider><AuthGate><Router><DataProvider><Shell /></DataProvider></Router></AuthGate></ToastProvider></TooltipProvider></ThemeProvider></LanguageProvider>;
}
