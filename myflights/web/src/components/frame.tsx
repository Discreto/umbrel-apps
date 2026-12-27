/** MyTrips' own frame (the other apps use the kit's icon rail): a bar at the top with the screens in the middle, and
 *  on a phone a floating bar at the bottom with a + to add something. */
import { ChevronDown, ChevronRight, LogOut, Monitor, Moon, Plus, Settings as SettingsIcon, Sun, type LucideIcon } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { APP } from "@/app.config";
import { AddMenu } from "@/components/add";
import type { Crumb, NavEntry } from "@/components/kit/app-shell";
import { WhatsNewButton } from "@/components/kit/whats-new";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useAuth } from "@/lib/auth";
import { LANGS, setLang, t, useLang, type Lang } from "@/lib/i18n";
import { useTheme, type ThemeChoice } from "@/lib/theme";
import { cn } from "@/lib/utils";

/** Who is signed in, with the language, light or dark, Settings and Sign out. */
function AccountMenu({ go }: { go: (v: string) => void }) {
  const { user, signOut } = useAuth();
  const lang = useLang();
  const { choice, setChoice } = useTheme();
  const name = user?.displayName || user?.username || "";
  return <DropdownMenu>
    <DropdownMenuTrigger className="account flex h-9 items-center gap-2 rounded-full pr-1 pl-1 text-sm font-medium hover:bg-accent lg:pr-2" aria-label={t("Account and settings")} title={t("Account and settings")}>
      <span className="flex size-7 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground" translate="no">{name.slice(0, 1).toUpperCase()}</span>
      <span className="hidden max-w-32 truncate lg:block" translate="no">{name}</span><ChevronDown className="hidden size-4 text-muted-foreground lg:block" />
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" sideOffset={8} className="w-52">
      <DropdownMenuItem onSelect={() => go("settings")}><SettingsIcon />{t("Settings")}</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuLabel>{t("Language")}</DropdownMenuLabel>
      <DropdownMenuRadioGroup value={lang} onValueChange={(v) => setLang(v as Lang)}>
        {LANGS.map((l) => <DropdownMenuRadioItem key={l.id} value={l.id}>{l.name}</DropdownMenuRadioItem>)}
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
      <DropdownMenuLabel>{t("Appearance")}</DropdownMenuLabel>
      <DropdownMenuRadioGroup value={choice} onValueChange={(v) => setChoice(v as ThemeChoice)}>
        <DropdownMenuRadioItem value="light"><Sun />{t("Light")}</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="dark"><Moon />{t("Dark")}</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="system"><Monitor />{t("System")}</DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => void signOut()}><LogOut />{t("Sign out")}</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}

export function Frame({ nav, lit, view, go, crumbs, wide, children }: {
  nav: NavEntry[]; lit?: string; view: string; go: (v: string) => void;
  /** The way back from a flight or booking. */
  crumbs?: Crumb[];
  /** The screen draws its own edges on a computer (the trip's map). */
  wide?: boolean; children: ReactNode;
}) {
  const to = (v: string) => (e: MouseEvent) => { e.preventDefault(); go(v); };
  const Tab = ({ id, label, icon: I }: { id: string; label: string; icon: LucideIcon }) =>
    <a href={`#${id}`} onClick={to(id)} aria-current={lit === id ? "page" : undefined} className={cn("flex min-w-0 flex-1 flex-col items-center gap-0.5 py-2 text-[10px] font-medium", lit === id ? "text-foreground" : "text-muted-foreground")}>
      <I className="size-5" strokeWidth={lit === id ? 2.4 : 2} />{t(label)}</a>;
  return <div className="flex min-h-svh flex-col bg-background lg:h-svh lg:overflow-hidden">
    <header className="top-bar sticky top-[calc(env(safe-area-inset-top)+0.5rem)] z-30 mx-3 mt-[calc(env(safe-area-inset-top)+0.5rem)] flex h-14 shrink-0 items-center justify-between rounded-full bg-card/95 pr-2.5 pl-3 shadow-border-sm backdrop-blur-lg lg:static lg:m-0 lg:grid lg:h-16 lg:grid-cols-[1fr_auto_1fr] lg:rounded-none lg:border-b lg:px-6 lg:shadow-none">
      <a href="#trips" onClick={to("trips")} className="flex items-center gap-2.5 justify-self-start text-lg font-semibold tracking-tight" translate="no"><img src={APP.icon} alt="" className="size-8 rounded-[9px]" />{APP.name}</a>
      <nav className="hidden items-center gap-1 rounded-full bg-segment-track p-1 lg:flex" aria-label={t("Menu")}>
        {nav.map(({ id, label, icon: I }) => <a key={id} href={`#${id}`} onClick={to(id)} aria-current={lit === id ? "page" : undefined}
          className={cn("flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-medium whitespace-nowrap transition-colors", lit === id ? "bg-segment-active text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}><I className="size-4" />{t(label)}</a>)}
      </nav>
      <div className="flex items-center gap-1 justify-self-end"><WhatsNewButton variant="icon" onSeeAll={() => go("whatsnew")} /><AccountMenu go={go} /></div>
    </header>
    <main id="main" className={cn("view w-full grow lg:min-h-0 lg:overflow-y-auto", "px-3 pt-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))]", wide ? "lg:p-0" : "lg:px-8 lg:pt-8 lg:pb-12 lg:[scrollbar-gutter:stable]")}>
      <div className={cn("mx-auto", wide ? "lg:h-full" : "max-w-7xl")}>
        {!!crumbs?.length && <nav aria-label="Breadcrumb" className="mb-4 flex min-w-0 items-center gap-1.5 text-sm">
          <button type="button" onClick={() => go("trips")} className="shrink-0 text-muted-foreground hover:text-foreground">{t("Trips")}</button>
          {crumbs.map((c, i) => <span key={i} className="flex min-w-0 items-center gap-1.5"><ChevronRight className="size-3.5 shrink-0 text-subdued" />
            {c.onClick && i < crumbs.length - 1 ? <button type="button" onClick={c.onClick} className="truncate text-muted-foreground hover:text-foreground">{c.label}</button> : <span className="truncate font-medium">{c.label}</span>}</span>)}
        </nav>}
        {children}
      </div>
    </main>
    <nav aria-label={t("Menu")} className="tabbar fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+0.75rem)] z-40 mx-auto flex max-w-md items-center rounded-[28px] bg-card/95 px-2 shadow-border-lg backdrop-blur-lg lg:hidden">
      {nav.slice(0, 2).map((n) => <Tab key={n.id} {...n} />)}
      <AddMenu side="top"><button type="button" aria-label={t("Add")} className="mx-1 flex size-12 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md"><Plus className="size-6" /></button></AddMenu>
      {nav.slice(2).map((n) => <Tab key={n.id} {...n} />)}
      <Tab id="settings" label="Settings" icon={SettingsIcon} />
    </nav>
  </div>;
}
