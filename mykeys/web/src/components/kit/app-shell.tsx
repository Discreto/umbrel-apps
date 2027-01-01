/** Shared UI kit (same in every umbrel-apps app; MyFinances is the source, see scripts/sync-ui-kit.mjs).
 *  The app frame (first made for MyTrips): a bar at the top with the main screens in the middle and What's new
 *  and the account menu (language, light or dark, Settings, Sign out) on the right, an optional side panel that
 *  folds away to the left, and on a phone a floating bar at the top and one at the bottom, with a + when the app
 *  has something to add. */
import { ChevronDown, ChevronRight, ChevronsLeft, ChevronsRight, LogOut, Menu, Monitor, Moon, PanelLeft, Plus, Settings as SettingsIcon, Sun, X, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { APP } from "@/app.config";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { LANGS, setLang, t, useLang, type Lang } from "@/lib/i18n";
import { useTheme, type ThemeChoice } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { useUpdateCheck } from "./update-check";
import { WhatsNewButton } from "./whats-new";

export interface NavEntry { id: string; label: string; icon: LucideIcon }
export interface Crumb { label: ReactNode; onClick?: () => void }

/** English / Português: a small "EN" / "PT" button for the sign-in screens and shared links (signed in, it is in the account menu). */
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

/** Who is signed in, with the language, light or dark, Settings and Sign out. */
function AccountMenu({ name, go, onSignOut }: { name: string; go: (v: string) => void; onSignOut: () => void }) {
  const lang = useLang();
  const { choice, setChoice } = useTheme();
  return <DropdownMenu>
    <DropdownMenuTrigger className="account flex h-9 items-center gap-2 rounded-full pr-1 pl-1 text-sm font-medium hover:bg-accent lg:pr-2" aria-label={t("Account and settings")} title={t("Account and settings")}>
      <span className="flex size-7 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground" translate="no">{name.slice(0, 1).toUpperCase() || "?"}</span>
      <span className="hidden max-w-32 truncate xl:block" translate="no">{name}</span><ChevronDown className="hidden size-4 text-muted-foreground lg:block" />
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" sideOffset={8} className="w-52">
      <DropdownMenuItem onSelect={() => go("settings")}><SettingsIcon />{t("Settings")}</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuLabel>{t("Language")}</DropdownMenuLabel>
      <DropdownMenuRadioGroup value={lang} onValueChange={(v) => setLang(v as Lang)}>
        {LANGS.map((l) => <DropdownMenuRadioItem key={l.id} value={l.id} translate="no">{l.name}</DropdownMenuRadioItem>)}
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
      <DropdownMenuLabel>{t("Appearance")}</DropdownMenuLabel>
      <DropdownMenuRadioGroup value={choice} onValueChange={(v) => setChoice(v as ThemeChoice)}>
        <DropdownMenuRadioItem value="light"><Sun />{t("Light")}</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="dark"><Moon />{t("Dark")}</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="system"><Monitor />{t("System")}</DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
      <DropdownMenuItem className="sign-out" onSelect={onSignOut}><LogOut />{t("Sign out")}</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}

/** The round + in the phone's bar. Pass it to AppShell as it is (it asks the screen, see useAddRequest) or as the
 *  trigger of a menu. */
export function AddButton({ label, ...props }: { label: string } & React.ComponentProps<"button">) {
  return <button type="button" aria-label={label} title={label} {...props} className="mx-1 flex size-12 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md"><Plus className="size-6" /></button>;
}
let addWanted = false;
/**
 * Asks the screen that is open, or the one about to open, to show its "add" form. It asks a moment later, because
 * go() draws the screen afresh: asked at once, the screen that is about to disappear would answer.
 */
export const requestAdd = () => { setTimeout(() => { addWanted = true; window.dispatchEvent(new Event("add-wanted")); }); };
/** The screen's side of requestAdd(). */
export function useAddRequest(onAdd: () => void) {
  const latest = useRef(onAdd);
  latest.current = onAdd;
  useEffect(() => {
    const take = () => { if (addWanted) { addWanted = false; latest.current(); } };
    take();
    window.addEventListener("add-wanted", take);
    return () => window.removeEventListener("add-wanted", take);
  }, []);
}

export interface AppShellProps {
  /** Main screens, in the order of the bar. The first one is home. */
  nav: NavEntry[];
  /** The screen shown now (a nav id, "settings", "whatsnew" or any other screen id). */
  view: string;
  go: (view: string) => void;
  /** The way back from a screen inside another one, after "Home"; leave it out on the main screens. */
  crumbs?: Crumb[];
  /** Which nav item to light up; default: view. */
  activeNav?: string;
  /** Who is signed in, for the account menu. */
  user: { username: string; displayName?: string } | null;
  onSignOut: () => void;
  /** Panel on the left, folded away with its button; on a phone it opens as a full-screen drawer. */
  sidebar?: { label: string; render: (close: () => void) => ReactNode };
  /** Extra buttons on the right of the top bar (e.g. the privacy eye). */
  actions?: ReactNode;
  /** The + in the phone's bar (an AddButton, or a menu around one). */
  add?: ReactNode;
  /** The screen draws its own edges on a computer (e.g. a map). */
  wide?: boolean;
  /** Shown above every screen (e.g. an example-data banner). */
  banner?: ReactNode;
  children: ReactNode;
}

/** How many screens fit in the phone's bar next to Settings; the others go under More. */
const PHONE_TABS = 4;

export function AppShell({ nav, view, go, crumbs, activeNav, user, onSignOut, sidebar, actions, add, wide, banner, children }: AppShellProps) {
  const home = nav[0]!;
  // an update installed on the server loads without having to clear anything
  useUpdateCheck();
  const sidebarKey = `${APP.id}-sidebar`;
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(sidebarKey) !== "0"; } catch { return true; } });
  const [drawer, setDrawer] = useState(false);
  const toggleSidebar = () => setOpen((s) => { try { localStorage.setItem(sidebarKey, s ? "0" : "1"); } catch { /* private mode */ } return !s; });
  const to = (v: string) => (e: MouseEvent) => { e.preventDefault(); go(v); };
  const lit = activeNav ?? view;
  const many = nav.length > PHONE_TABS;
  const tabs = many ? nav.slice(0, PHONE_TABS) : nav, more = many ? nav.slice(PHONE_TABS) : [];
  const half = Math.ceil((tabs.length + 1) / 2);
  const tabClass = (on: boolean) => cn("flex min-w-0 flex-1 flex-col items-center gap-0.5 py-2 text-[10px] font-medium", on ? "text-foreground" : "text-muted-foreground");
  const tab = ({ id, label, icon: I }: NavEntry) => <a key={id} href={`#${id}`} onClick={to(id)} aria-current={lit === id ? "page" : undefined} className={tabClass(lit === id)}>
    <I className="size-5" strokeWidth={lit === id ? 2.4 : 2} /><span className="max-w-full truncate">{t(label)}</span></a>;
  const hide = sidebar && t("Hide {x}", { x: t(sidebar.label).toLowerCase() }), show = sidebar && t("Show {x}", { x: t(sidebar.label).toLowerCase() });

  return <div className="flex min-h-svh flex-col bg-background lg:h-svh lg:overflow-hidden">
    <header className="top-bar sticky top-[calc(env(safe-area-inset-top)+0.5rem)] z-30 mx-3 mt-[calc(env(safe-area-inset-top)+0.5rem)] flex h-14 shrink-0 items-center justify-between rounded-full bg-card/95 pr-2.5 pl-3 shadow-border-sm backdrop-blur-lg lg:static lg:m-0 lg:grid lg:h-16 lg:grid-cols-[1fr_auto_1fr] lg:rounded-none lg:border-b lg:px-6 lg:shadow-none">
      <a href={`#${home.id}`} onClick={to(home.id)} className="flex min-w-0 items-center gap-2.5 justify-self-start text-lg font-semibold tracking-tight" translate="no">
        <img src={APP.icon} alt="" className="size-8 shrink-0 rounded-[9px]" /><span className={cn("truncate", many && "lg:hidden xl:inline")}>{APP.name}</span></a>
      <nav className="topnav hidden items-center gap-1 rounded-full bg-segment-track p-1 lg:flex" aria-label={t("Menu")}>
        {nav.map(({ id, label, icon: I }) => <a key={id} href={`#${id}`} onClick={to(id)} aria-current={lit === id ? "page" : undefined}
          className={cn("flex items-center gap-2 rounded-full py-1.5 text-sm font-medium whitespace-nowrap transition-colors", many ? "px-3" : "px-4", lit === id ? "bg-segment-active text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
          <I className={cn("size-4", many && "hidden 2xl:block")} />{t(label)}</a>)}
      </nav>
      <div className="flex shrink-0 items-center gap-0.5 justify-self-end lg:gap-1">
        {actions}
        {sidebar && <Button variant="ghost" size="icon" className="text-muted-foreground lg:hidden" title={t(sidebar.label)} aria-label={t(sidebar.label)} onClick={() => setDrawer(true)}><PanelLeft /></Button>}
        <WhatsNewButton variant="icon" onSeeAll={() => go("whatsnew")} />
        <AccountMenu name={user?.displayName || user?.username || ""} go={go} onSignOut={onSignOut} />
      </div>
    </header>

    {sidebar && drawer && <div role="dialog" aria-modal="true" aria-label={t(sidebar.label)} className="fixed inset-0 z-50 overflow-y-auto bg-background px-4 pt-[calc(env(safe-area-inset-top)+0.75rem)] pb-8 lg:hidden">
      <div className="mb-3 flex items-center justify-between"><span className="eyebrow text-muted-foreground">{t(sidebar.label)}</span><Button variant="ghost" size="icon" aria-label={t("Close")} onClick={() => setDrawer(false)}><X /></Button></div>
      {sidebar.render(() => setDrawer(false))}
    </div>}

    <div className="flex min-h-0 grow flex-col lg:flex-row">
      {/* computer: the side panel, a card of its own; folded away it leaves a button to bring it back */}
      {sidebar && (open ? <aside className="side-panel my-4 ml-4 hidden w-[300px] shrink-0 flex-col overflow-hidden rounded-[28px] bg-card shadow-border-xs lg:flex">
        <div className="flex shrink-0 items-center justify-between py-2.5 pr-2.5 pl-5"><span className="eyebrow text-muted-foreground">{t(sidebar.label)}</span>
          <Button variant="ghost" size="icon" className="text-muted-foreground" title={hide} aria-label={hide} onClick={toggleSidebar}><ChevronsLeft /></Button></div>
        <div className="min-h-0 grow overflow-y-auto px-4 pb-5">{sidebar.render(() => {})}</div>
      </aside>
        : <Button variant="outline" size="icon" className="panel-handle mt-4 ml-4 hidden bg-card shadow-sm lg:inline-flex dark:bg-card" title={show} aria-label={show} onClick={toggleSidebar}><ChevronsRight /></Button>)}

      <main id="main" className={cn("view w-full min-w-0 grow px-3 pt-4 lg:min-h-0 lg:overflow-y-auto",
        nav.length > 1 || add ? "pb-[calc(6.5rem+env(safe-area-inset-bottom))]" : "pb-[calc(2rem+env(safe-area-inset-bottom))]", wide ? "lg:p-0" : "lg:px-8 lg:pt-8 lg:pb-12 lg:[scrollbar-gutter:stable]")}>
        <div className={cn("mx-auto", wide ? "lg:h-full" : "max-w-7xl")}>
          {!!crumbs?.length && <nav aria-label="Breadcrumb" className="mb-4 flex min-w-0 items-center gap-1.5 text-sm">
            <button type="button" onClick={() => go(home.id)} className="shrink-0 text-muted-foreground hover:text-foreground">{t(home.label)}</button>
            {crumbs.map((c, i) => <span key={i} className="flex min-w-0 items-center gap-1.5"><ChevronRight className="size-3.5 shrink-0 text-subdued" />
              {c.onClick && i < crumbs.length - 1 ? <button type="button" onClick={c.onClick} className="truncate text-muted-foreground hover:text-foreground">{c.label}</button> : <span className="truncate font-medium">{c.label}</span>}</span>)}
          </nav>}
          {banner}{children}
        </div>
      </main>
    </div>

    {/* phone: the main screens, the + in the middle, and Settings (or More, when there are too many) */}
    {(nav.length > 1 || add) && <nav aria-label={t("Menu")} className="tabbar fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+0.75rem)] z-40 mx-auto flex max-w-md items-center rounded-[28px] bg-card/95 px-2 shadow-border-lg backdrop-blur-lg lg:hidden">
      {tabs.slice(0, half).map(tab)}
      {add}
      {tabs.slice(half).map(tab)}
      {more.length ? <DropdownMenu>
        <DropdownMenuTrigger className={tabClass(more.some((n) => n.id === lit) || lit === "settings")}><Menu className="size-5" /><span className="max-w-full truncate">{t("More")}</span></DropdownMenuTrigger>
        <DropdownMenuContent align="end" side="top" sideOffset={12} className="w-52">
          {more.map(({ id, label, icon: I }) => <DropdownMenuItem key={id} onSelect={() => go(id)}><I />{t(label)}</DropdownMenuItem>)}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => go("settings")}><SettingsIcon />{t("Settings")}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu> : tab({ id: "settings", label: "Settings", icon: SettingsIcon })}
    </nav>}
  </div>;
}
