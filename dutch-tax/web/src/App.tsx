import { BookOpen, ChartPie, Eye, EyeOff, FileText, Monitor, Moon, PanelLeft, ReceiptText, Settings as SettingsIcon, Sparkles, Sun, X, type LucideIcon } from "lucide-react";
import { useState } from "react";
import iconUrl from "./assets/icon.svg";
import { YearsSidebar } from "@/components/years-sidebar";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { TooltipProvider } from "@/components/ui/tooltip";
import { WhatsNewButton } from "@/components/whats-new";
import { DataProvider, useData } from "./lib/data";
import { PrivacyProvider, usePrivacy } from "./lib/privacy";
import { Router, useNav, type View } from "./lib/router";
import { ThemeProvider, useTheme, type ThemeChoice } from "./lib/theme";
import { ToastProvider } from "./lib/toast";
import { cn } from "./lib/utils";
import Documents from "./views/Documents";
import Guide from "./views/Guide";
import Overview from "./views/Overview";
import Return from "./views/Return";
import Settings from "./views/Settings";
import WhatsNew from "./views/WhatsNew";

const NAV: [View, string, LucideIcon][] = [["overview", "Home", ChartPie], ["return", "Return", ReceiptText], ["documents", "Documents", FileText], ["guide", "Guide", BookOpen]];
const TITLES: Record<View, string> = { overview: "Home", return: "Tax return", documents: "Documents", guide: "Step-by-step guide", settings: "Settings", whatsnew: "What's new" };
const SCREENS: Record<View, () => React.JSX.Element | null> = { overview: Overview, return: Return, documents: Documents, guide: Guide, settings: Settings, whatsnew: WhatsNew };
const SIDEBAR_KEY = "tax-sidebar";

function ThemeMenu() {
  const { theme, choice, setChoice } = useTheme();
  return <DropdownMenu>
    <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="text-muted-foreground" aria-label="Appearance" title="Appearance">{theme === "dark" ? <Moon /> : <Sun />}</Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end" side="right" className="w-40">
      <DropdownMenuLabel>Appearance</DropdownMenuLabel><DropdownMenuSeparator />
      <DropdownMenuRadioGroup value={choice} onValueChange={(v) => setChoice(v as ThemeChoice)}>
        <DropdownMenuRadioItem value="light"><Sun />Light</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="dark"><Moon />Dark</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="system"><Monitor />System</DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>;
}

function PrivacyButton() {
  const { hidden, toggle } = usePrivacy();
  return <Button variant="ghost" size="icon" className="privacy-toggle text-muted-foreground" aria-pressed={hidden} onClick={toggle}
    title={hidden ? "Show amounts" : "Hide amounts"} aria-label={hidden ? "Show amounts" : "Hide amounts"}>{hidden ? <Eye /> : <EyeOff />}</Button>;
}

/** Sure's nav item: an icon tile with a small label; the active one gets an indicator bar and a raised tile. */
function NavItem({ view, label, Icon, active, onClick }: { view: View; label: string; Icon: LucideIcon; active: boolean; onClick: (e: React.MouseEvent) => void }) {
  return <a href={`#${view}`} onClick={onClick} aria-current={active ? "page" : undefined} className="group relative block space-y-1 rounded-lg pb-1">
    <div className="flex grow flex-col items-center gap-1 lg:flex-row">
      <div className={cn("h-1 w-4 rounded-b-sm lg:h-4 lg:w-1 lg:rounded-r-sm lg:rounded-bl-none", active && "bg-nav-indicator")} />
      <div className={cn("relative mx-auto flex size-8 items-center justify-center rounded-lg", active ? "bg-card text-foreground shadow-xs" : "text-muted-foreground group-hover:bg-secondary/60")}>
        <Icon className="size-[18px]" />
      </div>
    </div>
    <div className="flex grow justify-center lg:pl-2"><p className={cn("text-[11px] font-medium tracking-tight", active ? "text-foreground" : "text-muted-foreground")}>{label}</p></div>
  </a>;
}

function ExampleButton({ compact = false }: { compact?: boolean }) {
  const d = useData();
  if (d.example) return null;
  return <Button variant="outline" size="sm" onClick={() => d.showExample(true)} title="Show me an example"><Sparkles />{compact ? "Example" : "Show me an example"}</Button>;
}

function Shell() {
  const { view, go, nonce } = useNav();
  const d = useData();
  const Screen = SCREENS[view];
  const [sidebar, setSidebar] = useState(() => { try { return localStorage.getItem(SIDEBAR_KEY) !== "0"; } catch { return true; } });
  const [drawer, setDrawer] = useState(false);
  const toggleSidebar = () => setSidebar((s) => { try { localStorage.setItem(SIDEBAR_KEY, s ? "0" : "1"); } catch { /* */ } return !s; });
  const nav = (v: View) => (e: React.MouseEvent) => { e.preventDefault(); go(v); };
  const title = view === "return" ? `Tax return ${d.cur}` : TITLES[view];
  if (!d.loaded) return null;
  return (
    <div className="flex min-h-svh flex-col bg-background lg:h-svh lg:flex-row lg:overflow-hidden">
      {/* desktop: narrow icon rail */}
      <aside className="rail hidden border-r lg:block">
        <nav className="flex h-full w-[84px] shrink-0 flex-col py-4">
          <a href="#overview" onClick={nav("overview")} className="mb-3 block pl-2"><img src={iconUrl} alt="Dutch Tax Helper" className="mx-auto size-9 rounded-[10px]" /></a>
          <ul className="sidenav space-y-0.5">{NAV.map(([v, label, I]) => <li key={v}><NavItem view={v} label={label} Icon={I} active={view === v} onClick={nav(v)} /></li>)}</ul>
          <div className="mx-auto mt-auto flex flex-col items-center gap-1 pl-2">
            <WhatsNewButton variant="icon" />
            <ThemeMenu />
            <Button variant={view === "settings" ? "secondary" : "ghost"} size="icon" className={cn(view !== "settings" && "text-muted-foreground")} asChild>
              <a href="#settings" onClick={nav("settings")} title="Settings" aria-label="Settings"><SettingsIcon /></a></Button>
          </div>
        </nav>
      </aside>

      {/* desktop: tax years sidebar */}
      <div className={cn("hidden shrink-0 overflow-y-auto transition-[width] duration-300 lg:block", sidebar ? "w-[300px] border-r xl:w-[320px]" : "w-0 overflow-hidden")} inert={!sidebar}>
        <div className="px-4 py-5"><YearsSidebar /></div>
      </div>

      {/* phone: top bar */}
      <header className="relative flex items-center justify-between p-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] lg:hidden">
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" className="text-muted-foreground" aria-label="Tax years" onClick={() => setDrawer(true)}><PanelLeft /></Button>
          <WhatsNewButton variant="icon" />
        </div>
        <a href="#overview" onClick={nav("overview")} className="absolute left-1/2 -translate-x-1/2"><img src={iconUrl} alt="Dutch Tax Helper" className="size-9 rounded-[10px]" /></a>
        <div className="flex items-center gap-1">
          <PrivacyButton />
          <Button variant={view === "settings" ? "secondary" : "ghost"} size="icon" className={cn(view !== "settings" && "text-muted-foreground")} asChild>
            <a href="#settings" onClick={nav("settings")} title="Settings" aria-label="Settings"><SettingsIcon /></a></Button>
        </div>
      </header>
      {drawer && <div className="fixed inset-0 z-50 overflow-y-auto bg-background px-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] pb-8 lg:hidden">
        <div className="mb-3 flex items-center justify-between"><Button variant="ghost" size="icon" aria-label="Close" onClick={() => setDrawer(false)}><X /></Button><ThemeMenu /></div>
        <div className="px-1"><YearsSidebar onNavigate={() => setDrawer(false)} /></div>
      </div>}

      <main id="main" className="view w-full grow px-3 pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:overflow-y-auto lg:px-10 lg:pb-10">
        <div className="sticky top-0 z-10 -mx-10 mb-6 hidden items-center justify-between gap-2 border-b bg-background px-10 py-4 lg:flex">
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="icon" className="text-muted-foreground" aria-label="Show or hide tax years" title="Show or hide tax years" onClick={toggleSidebar}><PanelLeft /></Button>
            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm">
              <a href="#overview" onClick={nav("overview")} className="text-muted-foreground hover:text-foreground">Home</a>
              {view !== "overview" && <><span className="text-subdued">/</span><span className="font-medium">{title}</span></>}
            </nav>
          </div>
          <div className="flex items-center gap-2"><ExampleButton /><PrivacyButton /></div>
        </div>
        <div className="mx-auto max-w-7xl">
        {d.example && <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl bg-card px-4 py-3 text-sm shadow-border-xs">
          <Sparkles className="size-4 text-muted-foreground" /><span>You are looking at an example with made-up figures. Nothing is saved.</span>
          <Button size="sm" variant="outline" className="ml-auto" onClick={() => d.showExample(false)}><X />Exit example</Button>
        </div>}
        {d.error && <div className="mb-5 rounded-xl bg-negative/10 px-4 py-3 text-sm text-negative">Could not reach the server: {d.error}</div>}
          <Screen key={`${view}-${nonce}`} />
        </div>
      </main>

      {/* phone: bottom nav */}
      <nav className="tabbar safe-bottom fixed inset-x-0 bottom-0 z-40 flex justify-around border-t bg-background lg:hidden">
        {NAV.map(([v, label, I]) => <NavItem key={v} view={v} label={label} Icon={I} active={view === v} onClick={nav(v)} />)}
      </nav>
    </div>
  );
}

export default function App() {
  return <ThemeProvider><PrivacyProvider><TooltipProvider><ToastProvider><Router><DataProvider><Shell /></DataProvider></Router></ToastProvider></TooltipProvider></PrivacyProvider></ThemeProvider>;
}
