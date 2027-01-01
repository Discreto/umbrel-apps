import { Archive, Ticket } from "lucide-react";
import { LanguageProvider, t } from "@/lib/i18n";
import { AddButton, AppShell, requestAdd, type NavEntry } from "@/components/kit/app-shell";
import { WhatsNewPage } from "@/components/kit/whats-new";
import { SavedGate, useSignOut } from "@/components/saved";
import { SummaryPanel } from "@/components/voucher-bits";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useAuth } from "./lib/auth";
import { CrumbsProvider, useCrumbState } from "./lib/crumbs";
import { Router, useNav, type View } from "./lib/router";
import { useRenew } from "./lib/saved";
import { renewVouchers } from "./lib/saved-vouchers";
import { ThemeProvider } from "./lib/theme";
import { ToastProvider } from "./lib/toast";
import Offline from "./views/Offline";
import Settings from "./views/Settings";
import VoucherView from "./views/Voucher";
import Vouchers from "./views/Vouchers";

const NAV: NavEntry[] = [{ id: "vouchers", label: "Vouchers", icon: Ticket }, { id: "archive", label: "Archive", icon: Archive }];
const ArchiveScreen = () => <Vouchers archive />;
type Inside = Exclude<View, "offline">;
const SCREENS: Record<Inside, (p: { id: string }) => React.JSX.Element | null> = { vouchers: () => <Vouchers />, archive: ArchiveScreen, voucher: VoucherView, settings: Settings, whatsnew: WhatsNewPage };

function Shell({ view }: { view: Inside }) {
  const { id, go, nonce } = useNav();
  const { user, signOut } = useAuth();
  const { crumbs } = useCrumbState();
  const leaving = useSignOut(t("Signing out also removes the vouchers saved on this device. You can save them again after signing in."), signOut);
  useRenew(user?.username ?? "", "vouchers-changed", renewVouchers);
  const Screen = SCREENS[view];
  return <AppShell nav={NAV} view={view} go={go} crumbs={view === "voucher" ? crumbs ?? [] : undefined}
    activeNav={view === "voucher" ? "vouchers" : undefined} user={user} onSignOut={() => void leaving.ask()}
    sidebar={{ label: "Vouchers", render: (close) => <SummaryPanel onNavigate={close} /> }} add={<AddButton label={t("Add a voucher")} onClick={() => { go("vouchers"); requestAdd(); }} />}>
    <Screen key={`${view}-${id}-${nonce}`} id={id} />
    {leaving.dialog}
  </AppShell>;
}

function Root() {
  const { view, go } = useNav();
  // the saved vouchers open without a session or a connection
  if (view === "offline") return <Offline />;
  return <SavedGate label={t("Open saved vouchers")} hint={t("No vouchers are saved on this device. When you are online, open a voucher and press Keep on this device.")} onOpen={() => go("offline")}><CrumbsProvider><Shell view={view} /></CrumbsProvider></SavedGate>;
}

export default function App() {
  return <LanguageProvider><ThemeProvider><TooltipProvider><ToastProvider><Router><Root /></Router></ToastProvider></TooltipProvider></ThemeProvider></LanguageProvider>;
}
