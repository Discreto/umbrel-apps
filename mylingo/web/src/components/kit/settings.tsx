/** Shared UI kit (same in every umbrel-apps app; MyFinances is the source, see scripts/sync-ui-kit.mjs).
 *  The Settings page: one layout, the same four tabs and one order of sections in every app. An app passes the
 *  sections it has; the ones it lacks (or that render nothing for this person) are skipped, and a tab left with
 *  nothing in it is hidden, so the order is the same everywhere:
 *    General      1. the app's own settings (tracking, AI, job feed, categories, …, in the app's order)
 *                 2. Notifications
 *    Connections  3. APIs   4. Pocket ID   5. Public address
 *    Account      6. Security (password, recovery codes, signed-in devices)   7. People
 *    Data         8. Activity (the security log)   9. Your data (with "Delete all data", always last)
 *  General comes first because it is what people open Settings for; the things set up once and then left alone
 *  (keys, sign-in, address) sit together under Connections. Every tab stays mounted, so typed values and loaded
 *  data survive a switch; the tab is remembered for the browser tab's session. All tabs take the same space (the
 *  tallest one's), so the page doesn't change size or jump when you switch. */
import { ChevronDown, History } from "lucide-react";
import { Fragment, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { APP } from "@/app.config";
import { PageHeader, Section } from "@/components/kit/blocks";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { plural, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export const SETTINGS_TABS = [
  { id: "general", label: "General", slots: ["app", "notifications"] },
  { id: "connections", label: "Connections", slots: ["apis", "pocketId", "publicAddress"] },
  { id: "account", label: "Account", slots: ["security", "people"] },
  { id: "data", label: "Data", slots: ["activity", "data"] },
] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number]["id"];
export const SETTINGS_ORDER = SETTINGS_TABS.flatMap((g) => g.slots);
export type SettingsSlot = (typeof SETTINGS_ORDER)[number];

const KEY = `${APP.id}-settings-tab`;
const remembered = (): SettingsTab => {
  try { const v = sessionStorage.getItem(KEY); if (SETTINGS_TABS.some((g) => g.id === v)) return v as SettingsTab; } catch { /* private mode */ }
  return "general";
};

export function SettingsPage({ footer, ...sections }: Partial<Record<SettingsSlot, ReactNode>> & {
  /** below the tabs, e.g. a data source's required credit */
  footer?: ReactNode;
}) {
  const [tab, setTab] = useState<SettingsTab>(remembered);
  // which tabs hold anything: a section may render nothing for this person (People for a non-admin) or not yet
  const panels = useRef<Partial<Record<SettingsTab, HTMLDivElement | null>>>({});
  const [filled, setFilled] = useState<SettingsTab[]>([]);
  useLayoutEffect(() => {
    const measure = () => {
      const now = SETTINGS_TABS.filter((g) => (panels.current[g.id]?.childElementCount ?? 0) > 0).map((g) => g.id);
      setFilled((was) => (was.join() === now.join() ? was : now));
    };
    measure();
    const o = new MutationObserver(measure);
    for (const el of Object.values(panels.current)) if (el) o.observe(el, { childList: true });
    return () => o.disconnect();
  });
  // a remembered tab that is empty for now shows the first one with something in it (without forgetting the choice)
  const shown = filled.includes(tab) ? tab : filled[0] ?? tab;
  const pick = (id: SettingsTab) => { setTab(id); try { sessionStorage.setItem(KEY, id); } catch { /* private mode */ } };
  const keys = (e: KeyboardEvent) => {
    const i = filled.indexOf(shown), step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step || i < 0) return;
    e.preventDefault();
    const next = filled[(i + step + filled.length) % filled.length]!;
    pick(next);
    document.getElementById(`settings-tab-${next}`)?.focus();
  };
  return <>
    <PageHeader title={t("Settings")} />
    {filled.length > 1 && <div role="tablist" aria-label={t("Settings")} className="settings-tabs segmented mb-4 max-w-full flex-nowrap overflow-x-auto" onKeyDown={keys}>
      {SETTINGS_TABS.filter((g) => filled.includes(g.id)).map((g) => <button key={g.id} id={`settings-tab-${g.id}`} type="button" role="tab"
        aria-selected={shown === g.id} aria-controls={`settings-panel-${g.id}`} tabIndex={shown === g.id ? 0 : -1} onClick={() => pick(g.id)}>{t(g.label)}</button>)}
    </div>}
    {/* the panels share one grid cell, so the page keeps the height (and the scrollbar) of the tallest tab:
        switching tabs never moves or resizes anything. The others are invisible and inert. */}
    <div className="settings-panels grid">
      {SETTINGS_TABS.map((g) => <div key={g.id} id={`settings-panel-${g.id}`} role="tabpanel" aria-labelledby={`settings-tab-${g.id}`}
        ref={(el) => { panels.current[g.id] = el; }} inert={shown !== g.id} aria-hidden={shown !== g.id || undefined}
        className={cn("settings-sections col-start-1 row-start-1 flex min-w-0 flex-col gap-4", shown !== g.id && "invisible")}>
        {g.slots.map((k) => sections[k] ? <Fragment key={k}>{sections[k]}</Fragment> : null)}
      </div>)}
    </div>
    {footer}
  </>;
}

/** Settings → Security → Signed-in devices, folded into one line ("3 devices") with its action beside it;
 *  the list opens on request. */
export function SignedInDevices({ count, action, children, className }: { count: number | null; action?: ReactNode; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  return <Collapsible open={open} onOpenChange={setOpen} className={cn("signed-in-devices flex flex-col gap-3", className)}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <CollapsibleTrigger asChild><button type="button" className="-mx-1 flex items-center gap-1.5 rounded-md px-1 text-left text-sm font-medium hover:bg-muted">
        {t("Signed-in devices")}{count !== null && <span className="font-normal text-muted-foreground">· {plural(count, "1 device", "{n} devices")}</span>}
        <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button></CollapsibleTrigger>
      {action}
    </div>
    <CollapsibleContent className="flex flex-col gap-3">{children}</CollapsibleContent>
  </Collapsible>;
}

/** How many security events Settings → Activity shows at a time. */
export const ACTIVITY_PAGE = 10;

/** Settings → Data → Activity: the security log as its own section (CLAUDE.md A09-4). */
export function ActivitySection({ everyone, children }: { everyone?: boolean; children: ReactNode }) {
  return <Section title={<><History className="size-4" />{t("Activity")}{everyone && <span className="text-sm font-normal text-muted-foreground">· {t("everyone's")}</span>}</>}
    contentClassName="flex flex-col gap-3"
    description={t("Sign-ins, password changes and other security events, newest first.")}>
    {children}
  </Section>;
}
