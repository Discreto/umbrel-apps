/** Shared UI kit (same in every umbrel-apps app; MyFinances is the source, see scripts/sync-ui-kit.mjs).
 *  The app frame: icon rail on a computer (logo, main screens, then What's new, Appearance, Settings
 *  and Sign out at the bottom), an optional sidebar next to it, a sticky breadcrumb bar on top of the
 *  content, and on a phone a top bar plus a tab bar at the bottom. */
import { ChevronsLeft, ChevronsRight, LogOut, Monitor, Moon, PanelLeft, Settings as SettingsIcon, Sun, X, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { APP } from "@/app.config";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { LANGS, setLang, t, useLang, type Lang } from "@/lib/i18n";
import { useTheme, type ThemeChoice } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { WhatsNewButton } from "./whats-new";

export interface NavEntry { id: string; label: string; icon: LucideIcon }
export interface Crumb { label: ReactNode; onClick?: () => void }

export function ThemeMenu() {
  const { theme, choice, setChoice } = useTheme();
  return <DropdownMenu>
    <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="text-muted-foreground" aria-label={t("Appearance")} title={t("Appearance")}>{theme === "dark" ? <Moon /> : <Sun />}</Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end" side="right" className="w-40">
      <DropdownMenuLabel>{t("Appearance")}</DropdownMenuLabel><DropdownMenuSeparator />
      <DropdownMenuRadioGroup value={choice} onValueChange={(v) => setChoice(v as ThemeChoice)}>
        <DropdownMenuRadioItem value="light"><Sun />{t("Light")}</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="dark"><Moon />{t("Dark")}</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="system"><Monitor />{t("System")}</DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>;
}

/** English / Português: a small "EN" / "PT" button in the rail and the phone bar. */
export function LanguageMenu({ className }: { className?: string }) {
  const lang = useLang();
  return <DropdownMenu>
    <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className={cn("text-xs font-semibold text-muted-foreground", className)} aria-label={t("Language")} title={t("Language")}>
      {LANGS.find((l) => l.id === lang)?.short}</Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end" side="right" className="w-44">
      <DropdownMenuLabel>{t("Language")}</DropdownMenuLabel><DropdownMenuSeparator />
      <DropdownMenuRadioGroup value={lang} onValueChange={(v) => setLang(v as Lang)}>
        {LANGS.map((l) => <DropdownMenuRadioItem key={l.id} value={l.id}><span className="w-6 text-xs font-semibold text-muted-foreground">{l.short}</span>{l.name}</DropdownMenuRadioItem>)}
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>;
}

/** English / Português as a segmented control, for a Settings screen. */
export function LanguageControl() {
  const lang = useLang();
  return <div className="segmented" role="group" aria-label={t("Language")}>
    {LANGS.map((l) => <button key={l.id} type="button" aria-pressed={lang === l.id} onClick={() => setLang(l.id)}>{l.name}</button>)}
  </div>;
}

/** Light / Dark / System as a segmented control, for a Settings screen. */
export function AppearanceControl() {
  const { choice, setChoice } = useTheme();
  return <div className="segmented" role="group" aria-label={t("Appearance")}>
    {([["light", "Light", Sun], ["dark", "Dark", Moon], ["system", "System", Monitor]] as const).map(([v, l, I]) =>
      <button key={v} type="button" aria-pressed={choice === v} onClick={() => setChoice(v)}><I className="mr-1.5 size-4" />{t(l)}</button>)}
  </div>;
}

/** Nav item: an icon tile with a small label; the active one gets an indicator bar and a raised tile. */
function NavItem({ entry, active, onClick }: { entry: NavEntry; active: boolean; onClick: (e: React.MouseEvent) => void }) {
  const { id, label, icon: Icon } = entry;
  return <a href={`#${id}`} onClick={onClick} aria-current={active ? "page" : undefined} className="group relative block space-y-1 rounded-lg pb-1">
    <div className="flex grow flex-col items-center gap-1 lg:flex-row">
      <div className={cn("h-1 w-4 rounded-b-sm lg:h-4 lg:w-1 lg:rounded-r-sm lg:rounded-bl-none", active && "bg-nav-indicator")} />
      <div className={cn("relative mx-auto flex size-8 items-center justify-center rounded-lg", active ? "bg-card text-foreground shadow-xs" : "text-muted-foreground group-hover:bg-secondary/60")}>
        <Icon className="size-[18px]" />
      </div>
    </div>
    <div className="flex grow justify-center lg:pl-2"><p className={cn("text-center text-[11px] leading-tight font-medium tracking-tight", active ? "text-foreground" : "text-muted-foreground")}>{label}</p></div>
  </a>;
}

function SignOutButton({ onSignOut, className }: { onSignOut: () => void; className?: string }) {
  return <Button variant="ghost" size="icon" className={cn("sign-out text-muted-foreground", className)} title={t("Sign out")} aria-label={t("Sign out")} onClick={onSignOut}><LogOut /></Button>;
}

export interface AppShellProps {
  /** Main screens, in rail and tab-bar order. The first one is home. */
  nav: NavEntry[];
  /** The screen shown now (a nav id, "settings", "whatsnew" or any other screen id). */
  view: string;
  go: (view: string) => void;
  /** Breadcrumb after "Home"; default: the title of the current screen. */
  crumbs?: Crumb[];
  /** Title per screen id, for the default breadcrumb. */
  titles: Record<string, string>;
  /** Which nav item to light up; default: view. */
  activeNav?: string;
  onSignOut: () => void;
  /** Sidebar next to the rail (hidden with the panel button); on a phone it opens as a full-screen drawer. */
  sidebar?: { label: string; render: (close: () => void) => ReactNode };
  /** Extra buttons on the right of the breadcrumb bar and the phone top bar (e.g. the privacy eye). */
  actions?: ReactNode;
  /** Shown above every screen (e.g. an example-data banner). */
  banner?: ReactNode;
  children: ReactNode;
}

export function AppShell({ nav, view, go, crumbs, titles, activeNav, onSignOut, sidebar, actions, banner, children }: AppShellProps) {
  const home = nav[0]!.id;
  const sidebarKey = `${APP.id}-sidebar`;
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(sidebarKey) !== "0"; } catch { return true; } });
  const [drawer, setDrawer] = useState(false);
  const toggleSidebar = () => setOpen((s) => { try { localStorage.setItem(sidebarKey, s ? "0" : "1"); } catch { /* private mode */ } return !s; });
  const nav$ = (v: string) => (e: React.MouseEvent) => { e.preventDefault(); go(v); };
  const lit = activeNav ?? view;
  const trail: Crumb[] = crumbs ?? (view !== home ? [{ label: titles[view] ?? view }] : []);
  const settingsButton = (cls?: string) => <Button variant={view === "settings" ? "secondary" : "ghost"} size="icon" className={cn(cls, view !== "settings" && "text-muted-foreground")} asChild>
    <a href="#settings" onClick={nav$("settings")} title={t("Settings")} aria-label={t("Settings")}><SettingsIcon /></a></Button>;
  const logo = (cls: string) => <a href={`#${home}`} onClick={nav$(home)} className={cls}><img src={APP.icon} alt={APP.name} className="mx-auto size-9 rounded-[10px]" /></a>;

  return (
    <div className="flex min-h-svh flex-col bg-background lg:h-svh lg:flex-row lg:overflow-hidden">
      {/* desktop: narrow icon rail */}
      <aside className="rail hidden border-r lg:block">
        <nav className="flex h-full w-[84px] shrink-0 flex-col py-4">
          {logo("mb-3 block pl-2")}
          <ul className="sidenav space-y-0.5">{nav.map((n) => <li key={n.id}><NavItem entry={n} active={lit === n.id} onClick={nav$(n.id)} /></li>)}</ul>
          <div className="mx-auto mt-auto flex flex-col items-center gap-1 pl-2">
            <WhatsNewButton variant="icon" onSeeAll={() => go("whatsnew")} />
            <LanguageMenu />
            <ThemeMenu />
            {settingsButton()}
            <SignOutButton onSignOut={onSignOut} />
          </div>
        </nav>
      </aside>

      {/* desktop: sidebar */}
      {sidebar && <div className={cn("relative hidden shrink-0 overflow-y-auto transition-[width] duration-300 lg:block", open ? "w-[300px] border-r xl:w-[320px]" : "w-0 overflow-hidden")} inert={!open}>
        <Button variant="ghost" size="icon" className="absolute top-4 right-2 z-10 size-8 text-muted-foreground" title={t("Hide {x}", { x: sidebar.label.toLowerCase() })} aria-label={t("Hide {x}", { x: sidebar.label.toLowerCase() })} onClick={toggleSidebar}><ChevronsLeft /></Button>
        <div className="px-4 py-5">{sidebar.render(() => {})}</div>
      </div>}
      {/* the hidden panel leaves a thin handle to bring it back */}
      {sidebar && !open && <button type="button" className="panel-handle hidden w-6 shrink-0 items-start justify-center border-r pt-5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground lg:flex"
        title={t("Show {x}", { x: sidebar.label.toLowerCase() })} aria-label={t("Show {x}", { x: sidebar.label.toLowerCase() })} onClick={toggleSidebar}><ChevronsRight className="size-4" /></button>}

      {/* phone: top bar */}
      <header className="relative flex items-center justify-between p-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] lg:hidden">
        <div className="flex items-center gap-1">
          {sidebar && <Button variant="ghost" size="icon" className="text-muted-foreground" aria-label={sidebar.label} onClick={() => setDrawer(true)}><PanelLeft /></Button>}
          <WhatsNewButton variant="icon" onSeeAll={() => go("whatsnew")} />
          <LanguageMenu />
          {!sidebar && <ThemeMenu />}
        </div>
        {logo("absolute left-1/2 -translate-x-1/2")}
        <div className="flex items-center gap-1">
          {actions}
          {settingsButton("gear")}
          {!sidebar && <SignOutButton onSignOut={onSignOut} />}
        </div>
      </header>
      {sidebar && drawer && <div className="fixed inset-0 z-50 overflow-y-auto bg-background px-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] pb-8 lg:hidden">
        <div className="mb-3 flex items-center justify-between"><Button variant="ghost" size="icon" aria-label={t("Close")} onClick={() => setDrawer(false)}><X /></Button><div className="flex items-center gap-1"><ThemeMenu /><SignOutButton onSignOut={onSignOut} /></div></div>
        <div className="px-1">{sidebar.render(() => setDrawer(false))}</div>
      </div>}

      <main id="main" className={cn("view w-full grow px-3 lg:overflow-y-auto lg:px-10 lg:pb-10 lg:[scrollbar-gutter:stable]", nav.length > 1 ? "pb-[calc(5.5rem+env(safe-area-inset-bottom))]" : "pb-[calc(2rem+env(safe-area-inset-bottom))]")}>
        <div className="sticky top-0 z-10 -mx-10 mb-6 hidden items-center justify-between gap-2 border-b bg-background px-10 py-4 lg:flex">
          <div className="flex min-w-0 items-center gap-2">
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-sm">
              <a href={`#${home}`} onClick={nav$(home)} className="shrink-0 text-muted-foreground hover:text-foreground">{titles[home] ?? t("Home")}</a>
              {trail.map((c, i) => <span key={i} className="flex min-w-0 items-center gap-2"><span className="text-subdued">/</span>
                {c.onClick && i < trail.length - 1
                  ? <button type="button" onClick={c.onClick} className="truncate text-muted-foreground hover:text-foreground">{c.label}</button>
                  : <span className={cn("truncate", i === trail.length - 1 && "font-medium")}>{c.label}</span>}</span>)}
            </nav>
          </div>
          <div className="flex items-center gap-1">{actions}</div>
        </div>
        <div className="mx-auto max-w-7xl">{banner}{children}</div>
      </main>

      {/* phone: bottom nav (only when there is more than one main screen) */}
      {nav.length > 1 && <nav className="tabbar safe-bottom fixed inset-x-0 bottom-0 z-40 flex justify-around border-t bg-background lg:hidden">
        {nav.map((n) => <NavItem key={n.id} entry={n} active={lit === n.id} onClick={nav$(n.id)} />)}
      </nav>}
    </div>
  );
}
