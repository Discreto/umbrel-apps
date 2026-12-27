import { ChartColumn, Luggage, Plane } from "lucide-react";
import { LanguageProvider, t } from "@/lib/i18n";
import { AddButton, AppShell, type NavEntry } from "@/components/kit/app-shell";
import { WhatsNewPage } from "@/components/kit/whats-new";
import { AddMenu, AddProvider } from "@/components/add";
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
import BookingView from "./views/Booking";
import TripView from "./views/Trip";
import Trips from "./views/Trips";

const NAV: NavEntry[] = [{ id: "trips", label: "Trips", icon: Luggage }, { id: "flights", label: "Flights", icon: Plane }, { id: "stats", label: "Statistics", icon: ChartColumn }];
const Past = () => <Flights past />;
const PastTrips = () => <Trips past />;
const SCREENS: Record<View, (p: { id: string }) => React.JSX.Element | null> = {
  trips: () => <Trips />, "past-trips": PastTrips, trip: TripView, booking: BookingView,
  flights: () => <Flights />, past: Past, stats: Stats, flight: FlightView, settings: Settings, whatsnew: WhatsNewPage,
};
/** The nav item a screen belongs to. */
const NAV_OF: Partial<Record<View, string>> = { "past-trips": "trips", trip: "trips", booking: "trips", past: "flights", flight: "trips" };

function Shell() {
  const { view, id, go, nonce } = useNav();
  const { user, signOut } = useAuth();
  const { crumbs } = useCrumbState();
  const Screen = SCREENS[view];
  return <AppShell nav={NAV} view={view} go={go} activeNav={NAV_OF[view]} user={user} onSignOut={() => void signOut()} wide={view === "trip"} crumbs={view === "flight" || view === "booking" ? crumbs ?? [] : undefined}
    add={<AddMenu side="top"><AddButton label={t("Add")} /></AddMenu>}>
    <Screen key={`${view}-${id}-${nonce}`} id={id} />
  </AppShell>;
}

export default function App() {
  return <LanguageProvider><ThemeProvider><TooltipProvider><ToastProvider><AuthGate><Router><CrumbsProvider><AddProvider><Shell /></AddProvider></CrumbsProvider></Router></AuthGate></ToastProvider></TooltipProvider></ThemeProvider></LanguageProvider>;
}
