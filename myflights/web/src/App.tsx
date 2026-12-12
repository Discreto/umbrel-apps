import { ChartColumn, History, Plane } from "lucide-react";
import { LanguageProvider } from "@/lib/i18n";
import { AppShell, type NavEntry } from "@/components/kit/app-shell";
import { WhatsNewPage } from "@/components/kit/whats-new";
import { UpcomingPanel } from "@/components/flight-bits";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthGate, useAuth } from "./lib/auth";
import { CrumbsProvider, useCrumbState } from "./lib/crumbs";
import { Router, useNav, type View } from "./lib/router";
import { ThemeProvider } from "./lib/theme";
import { ToastProvider } from "./lib/toast";
import FlightView from "./views/Flight";
import Flights from "./views/Flights";
import Settings from "./views/Settings";
import Stats from "./views/Stats";

const NAV: NavEntry[] = [{ id: "flights", label: "Flights", icon: Plane }, { id: "past", label: "Past", icon: History }, { id: "stats", label: "Statistics", icon: ChartColumn }];
const TITLES: Record<string, string> = { flights: "Flights", past: "Past flights", stats: "Statistics", settings: "Settings", whatsnew: "What's new" };
const Past = () => <Flights past />;
const SCREENS: Record<View, (p: { id: string }) => React.JSX.Element | null> = { flights: () => <Flights />, past: Past, stats: Stats, flight: FlightView, settings: Settings, whatsnew: WhatsNewPage };

function Shell() {
  const { view, id, go, nonce } = useNav();
  const { signOut } = useAuth();
  const { crumbs } = useCrumbState();
  const Screen = SCREENS[view];
  return <AppShell nav={NAV} view={view} go={go} titles={TITLES} crumbs={view === "flight" ? crumbs ?? [] : undefined}
    activeNav={view === "flight" ? "flights" : undefined} onSignOut={() => void signOut()}
    sidebar={{ label: "Flights", render: (close) => <UpcomingPanel onNavigate={close} /> }}>
    <Screen key={`${view}-${id}-${nonce}`} id={id} />
  </AppShell>;
}

export default function App() {
  return <LanguageProvider><ThemeProvider><TooltipProvider><ToastProvider><AuthGate><Router><CrumbsProvider><Shell /></CrumbsProvider></Router></AuthGate></ToastProvider></TooltipProvider></ThemeProvider></LanguageProvider>;
}
