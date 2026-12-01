import { LayoutGrid } from "lucide-react";
import { LanguageProvider } from "@/lib/i18n";
import { AppShell, type NavEntry } from "@/components/kit/app-shell";
import { WhatsNewPage } from "@/components/kit/whats-new";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthGate, useAuth } from "./lib/auth";
import { CrumbsProvider } from "./lib/crumbs";
import { Router, useNav, type View } from "./lib/router";
import { ThemeProvider } from "./lib/theme";
import { ToastProvider } from "./lib/toast";
import Apps from "./views/Apps";
import Settings from "./views/Settings";

const NAV: NavEntry[] = [{ id: "apps", label: "Apps", icon: LayoutGrid }];
const TITLES: Record<string, string> = { apps: "Your apps", settings: "Settings", whatsnew: "What's new" };
const SCREENS: Record<View, () => React.JSX.Element | null> = { apps: Apps, settings: Settings, whatsnew: WhatsNewPage };

function Shell() {
  const { view, go, nonce } = useNav();
  const { signOut } = useAuth();
  const Screen = SCREENS[view];
  return <AppShell nav={NAV} view={view} go={go} titles={TITLES} onSignOut={() => void signOut()}>
    <Screen key={`${view}-${nonce}`} />
  </AppShell>;
}

export default function App() {
  return <LanguageProvider><ThemeProvider><TooltipProvider><ToastProvider><AuthGate><Router><CrumbsProvider><Shell /></CrumbsProvider></Router></AuthGate></ToastProvider></TooltipProvider></ThemeProvider></LanguageProvider>;
}
