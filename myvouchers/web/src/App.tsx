import { Archive, Ticket } from "lucide-react";
import { LanguageProvider } from "@/lib/i18n";
import { AppShell, type NavEntry } from "@/components/kit/app-shell";
import { WhatsNewPage } from "@/components/kit/whats-new";
import { SummaryPanel } from "@/components/voucher-bits";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthGate, useAuth } from "./lib/auth";
import { CrumbsProvider, useCrumbState } from "./lib/crumbs";
import { Router, useNav, type View } from "./lib/router";
import { ThemeProvider } from "./lib/theme";
import { ToastProvider } from "./lib/toast";
import Settings from "./views/Settings";
import VoucherView from "./views/Voucher";
import Vouchers from "./views/Vouchers";

const NAV: NavEntry[] = [{ id: "vouchers", label: "Vouchers", icon: Ticket }, { id: "archive", label: "Archive", icon: Archive }];
const TITLES: Record<string, string> = { vouchers: "Vouchers", archive: "Used & expired", settings: "Settings", whatsnew: "What's new" };
const ArchiveScreen = () => <Vouchers archive />;
const SCREENS: Record<View, (p: { id: string }) => React.JSX.Element | null> = { vouchers: () => <Vouchers />, archive: ArchiveScreen, voucher: VoucherView, settings: Settings, whatsnew: WhatsNewPage };

function Shell() {
  const { view, id, go, nonce } = useNav();
  const { signOut } = useAuth();
  const { crumbs } = useCrumbState();
  const Screen = SCREENS[view];
  return <AppShell nav={NAV} view={view} go={go} titles={TITLES} crumbs={view === "voucher" ? crumbs ?? [] : undefined}
    activeNav={view === "voucher" ? "vouchers" : undefined} onSignOut={() => void signOut()}
    sidebar={{ label: "Vouchers", render: (close) => <SummaryPanel onNavigate={close} /> }}>
    <Screen key={`${view}-${id}-${nonce}`} id={id} />
  </AppShell>;
}

export default function App() {
  return <LanguageProvider><ThemeProvider><TooltipProvider><ToastProvider><AuthGate><Router><CrumbsProvider><Shell /></CrumbsProvider></Router></AuthGate></ToastProvider></TooltipProvider></ThemeProvider></LanguageProvider>;
}
