import { ChartColumn, Luggage, Plane } from "lucide-react";
import { LanguageProvider, t } from "@/lib/i18n";
import { AddButton, AppShell, type NavEntry } from "@/components/kit/app-shell";
import { WhatsNewPage } from "@/components/kit/whats-new";
import { SavedGate, useSignOut } from "@/components/saved";
import { AddMenu, AddProvider } from "@/components/add";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useAuth } from "./lib/auth";
import { CrumbsProvider, useCrumbState } from "./lib/crumbs";
import { Router, useNav, type View } from "./lib/router";
import { useRenew } from "./lib/saved";
import { ThemeProvider } from "./lib/theme";
import { ToastProvider } from "./lib/toast";
import { renewTrips } from "./lib/saved-trips";
import Offline from "./views/Offline";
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
type Inside = Exclude<View, "offline">;
const SCREENS: Record<Inside, (p: { id: string }) => React.JSX.Element | null> = {
  trips: () => <Trips />, "past-trips": PastTrips, trip: TripView, booking: BookingView,
  flights: () => <Flights />, past: Past, stats: Stats, flight: FlightView, settings: Settings, whatsnew: WhatsNewPage,
};
/** The nav item a screen belongs to. */
const NAV_OF: Partial<Record<View, string>> = { "past-trips": "trips", trip: "trips", booking: "trips", past: "flights", flight: "trips" };

function Shell({ view }: { view: Inside }) {
  const { id, go, nonce } = useNav();
  const { user, signOut } = useAuth();
  const { crumbs } = useCrumbState();
  const leaving = useSignOut(t("Signing out also removes the trips saved on this device. You can save them again after signing in."), signOut);
  useRenew(user?.username ?? "", "flights-changed", renewTrips);
  const Screen = SCREENS[view];
  return <AppShell nav={NAV} view={view} go={go} activeNav={NAV_OF[view]} user={user} onSignOut={() => void leaving.ask()} wide={view === "trip"} crumbs={view === "flight" || view === "booking" ? crumbs ?? [] : undefined}
    add={<AddMenu side="top"><AddButton label={t("Add")} /></AddMenu>}>
    <Screen key={`${view}-${id}-${nonce}`} id={id} />
    {leaving.dialog}
  </AppShell>;
}

function Root() {
  const { view, go } = useNav();
  // the saved trips open without a session or a connection
  if (view === "offline") return <Offline />;
  return <SavedGate label={t("Open saved trips")} hint={t("No trips are saved on this device. When you are online, open Settings → Without internet to keep them here.")} onOpen={() => go("offline")}><CrumbsProvider><AddProvider><Shell view={view} /></AddProvider></CrumbsProvider></SavedGate>;
}

export default function App() {
  return <LanguageProvider><ThemeProvider><TooltipProvider><ToastProvider><Router><Root /></Router></ToastProvider></TooltipProvider></ThemeProvider></LanguageProvider>;
}
