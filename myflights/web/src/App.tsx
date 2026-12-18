import { ChartColumn, Luggage, Plane } from "lucide-react";
import { LanguageProvider } from "@/lib/i18n";
import { AppShell, type NavEntry } from "@/components/kit/app-shell";
import { WhatsNewPage } from "@/components/kit/whats-new";
import { TripsPanel } from "@/components/trip-bits";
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
const TITLES: Record<string, string> = { trips: "Trips", "past-trips": "Past trips", flights: "Flights", past: "Past flights", stats: "Statistics", settings: "Settings", whatsnew: "What's new" };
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
  const { signOut } = useAuth();
  const { crumbs } = useCrumbState();
  const Screen = SCREENS[view];
  const deep = view === "flight" || view === "trip" || view === "booking";
  return <AppShell nav={NAV} view={view} go={go} titles={TITLES} crumbs={deep ? crumbs ?? [] : undefined}
    activeNav={NAV_OF[view]} onSignOut={() => void signOut()}
    sidebar={{ label: "Trips", render: (close) => <TripsPanel onNavigate={close} /> }}>
    <Screen key={`${view}-${id}-${nonce}`} id={id} />
  </AppShell>;
}

export default function App() {
  return <LanguageProvider><ThemeProvider><TooltipProvider><ToastProvider><AuthGate><Router><CrumbsProvider><Shell /></CrumbsProvider></Router></AuthGate></ToastProvider></TooltipProvider></ThemeProvider></LanguageProvider>;
}
