import { ChartPie, CreditCard, Eye, EyeOff, House, Landmark, Plane, Repeat2, Upload as UploadIcon } from "lucide-react";
import { LanguageProvider } from "@/lib/i18n";
import { AccountsSidebar } from "@/components/accounts-sidebar";
import { ExampleBanner } from "@/components/example";
import { PaymentReminders } from "@/components/reminders";
import { Button } from "@/components/ui/button";
import { AppShell, type NavEntry } from "@/components/kit/app-shell";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthGate, useAuth } from "./lib/auth";
import { DataProvider } from "./lib/data";
import { PrivacyProvider, usePrivacy } from "./lib/privacy";
import { Router, useNav, type View } from "./lib/router";
import { ThemeProvider } from "./lib/theme";
import { ToastProvider } from "./lib/toast";
import Holidays from "./views/Holidays";
import Mortgage from "./views/Mortgage";
import Overview from "./views/Overview";
import Settings from "./views/Settings";
import Subscriptions from "./views/Subscriptions";
import Transactions from "./views/Transactions";
import Upload from "./views/Upload";
import Taxes from "./views/Taxes";
import WhatsNew from "./views/WhatsNew";

const NAV: NavEntry[] = [
  { id: "overview", label: "Home", icon: ChartPie }, { id: "transactions", label: "Transactions", icon: CreditCard }, { id: "upload", label: "Upload", icon: UploadIcon },
  { id: "holidays", label: "Holidays", icon: Plane }, { id: "subscriptions", label: "Subscriptions", icon: Repeat2 }, { id: "mortgage", label: "Mortgage", icon: House }, { id: "tax", label: "Taxes", icon: Landmark },
];
const TITLES: Record<View, string> = { overview: "Home", transactions: "Transactions", upload: "Upload", holidays: "Holidays", subscriptions: "Subscriptions", mortgage: "Mortgage", tax: "Taxes", settings: "Settings", whatsnew: "What's new" };
const SCREENS: Record<View, () => React.JSX.Element | null> = {
  overview: Overview, transactions: Transactions, upload: Upload, holidays: Holidays, subscriptions: Subscriptions, mortgage: Mortgage, tax: Taxes, settings: Settings, whatsnew: WhatsNew,
};

function PrivacyButton() {
  const { hidden, toggle } = usePrivacy();
  return <Button variant="ghost" size="icon" className="privacy-toggle text-muted-foreground" aria-pressed={hidden} onClick={toggle}
    title={hidden ? "Show amounts" : "Hide amounts"} aria-label={hidden ? "Show amounts" : "Hide amounts"}>{hidden ? <Eye /> : <EyeOff />}</Button>;
}

function Shell() {
  const { view, go, nonce } = useNav();
  const { signOut } = useAuth();
  const Screen = SCREENS[view];
  return <AppShell nav={NAV} view={view} go={(v) => go(v as View)} titles={TITLES} onSignOut={signOut}
    sidebar={{ label: "Accounts", render: (close) => <AccountsSidebar onNavigate={close} /> }}
    actions={<PrivacyButton />} banner={<><ExampleBanner /><PaymentReminders /></>}>
    <Screen key={`${view}-${nonce}`} />
  </AppShell>;
}

export default function App() {
  return <LanguageProvider><ThemeProvider><PrivacyProvider><TooltipProvider><ToastProvider><AuthGate><Router><DataProvider><Shell /></DataProvider></Router></AuthGate></ToastProvider></TooltipProvider></PrivacyProvider></ThemeProvider></LanguageProvider>;
}
