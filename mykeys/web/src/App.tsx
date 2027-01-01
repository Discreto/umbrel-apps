import { AppWindow, KeyRound } from "lucide-react";
import { LanguageProvider } from "@/lib/i18n";
import { AppShell, type NavEntry } from "@/components/kit/app-shell";
import { WhatsNewPage } from "@/components/kit/whats-new";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthGate, useAuth } from "./lib/auth";
import { KeysProvider } from "./lib/keys";
import { Router, useNav, type View } from "./lib/router";
import { ThemeProvider } from "./lib/theme";
import { ToastProvider } from "./lib/toast";
import Apps from "./views/Apps";
import Keys from "./views/Keys";
import Settings from "./views/Settings";

const NAV: NavEntry[] = [{ id: "keys", label: "Keys", icon: KeyRound }, { id: "apps", label: "Apps", icon: AppWindow }];
const SCREENS: Record<View, () => React.JSX.Element | null> = { keys: Keys, apps: Apps, settings: Settings, whatsnew: WhatsNewPage };

function Shell() {
  const { view, go, nonce } = useNav(), { user, signOut } = useAuth(), Screen = SCREENS[view];
  return <AppShell nav={NAV} view={view} go={go} user={user} onSignOut={() => void signOut()}><Screen key={`${view}-${nonce}`} /></AppShell>;
}

export default function App() {
  return <LanguageProvider><ThemeProvider><TooltipProvider><ToastProvider><Router><AuthGate><KeysProvider><Shell /></KeysProvider></AuthGate></Router></ToastProvider></TooltipProvider></ThemeProvider></LanguageProvider>;
}
