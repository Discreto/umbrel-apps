/**
 * Dutch Tax Helper as a module for another app (built for My Finances). Renders the tax screens
 * with their own tab bar; the host keeps its rail, theme, privacy button and toasts.
 *
 *   <TaxModule apiBase="/api/tax" />
 */
import { BookOpen, ChartPie, FileText, ReceiptText, Settings as SettingsIcon, Sparkles, X, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { setApiBase } from "@/lib/api";
import { DataProvider, useData } from "@/lib/data";
import { EmbedCtx } from "@/lib/embed";
import { MemoryRouter, useNav, type View } from "@/lib/router";
import { cn } from "@/lib/utils";
import Documents from "@/views/Documents";
import Guide from "@/views/Guide";
import Overview from "@/views/Overview";
import Return from "@/views/Return";
import Settings from "@/views/Settings";

export type TaxView = "overview" | "return" | "documents" | "guide" | "settings";
export interface TaxModuleProps {
  /** Where the host mounted the tax API. Default "/api/tax". */
  apiBase?: string;
  /** Screen to open first. Default "overview". */
  initialView?: TaxView;
  /** Called when the user switches tax screens (e.g. to remember it in the host's URL). */
  onViewChange?: (view: TaxView) => void;
  /** Show the tax tab bar. Default true; set false if the host renders its own sub-navigation. */
  showTabs?: boolean;
  className?: string;
}

const TABS: [TaxView, string, LucideIcon][] = [["overview", "Overview", ChartPie], ["return", "Return", ReceiptText], ["documents", "Documents", FileText], ["guide", "Guide", BookOpen], ["settings", "Settings", SettingsIcon]];
const SCREENS: Record<TaxView, () => React.JSX.Element | null> = { overview: Overview, return: Return, documents: Documents, guide: Guide, settings: Settings };

function Inner({ showTabs }: { showTabs: boolean }) {
  const { view, go, nonce } = useNav();
  const d = useData();
  const v = (view in SCREENS ? view : "overview") as TaxView;
  const Screen = SCREENS[v];
  if (!d.loaded) return null;
  return <div className="dutch-tax-module">
    {showTabs && <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
      <div className="segmented max-w-full flex-nowrap overflow-x-auto" role="tablist" aria-label="Tax screens">
        {TABS.map(([k, label, I]) => <button key={k} role="tab" aria-selected={v === k} aria-pressed={v === k} onClick={() => go(k)} className="gap-1.5"><I className="size-4" />{label}</button>)}
      </div>
      {!d.example && <Button variant="outline" size="sm" onClick={() => d.showExample(true)}><Sparkles />Show me an example</Button>}
    </div>}
    {d.example && <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl bg-card px-4 py-3 text-sm shadow-border-xs">
      <Sparkles className="size-4 text-muted-foreground" /><span>You are looking at an example with made-up figures. Nothing is saved.</span>
      <Button size="sm" variant="outline" className="ml-auto" onClick={() => d.showExample(false)}><X />Exit example</Button>
    </div>}
    {d.error && <div className={cn("mb-5 rounded-xl bg-negative/10 px-4 py-3 text-sm text-negative")}>Could not reach the tax API: {d.error}</div>}
    <Screen key={`${v}-${nonce}`} />
  </div>;
}

export function TaxModule({ apiBase = "/api/tax", initialView = "overview", onViewChange, showTabs = true, className }: TaxModuleProps) {
  useState(() => { setApiBase(apiBase); return 0; }); // set before the first data load
  return <div className={className}>
    <EmbedCtx.Provider value={true}>
      <TooltipProvider>
        <MemoryRouter initial={initialView} onChange={(x) => onViewChange?.(x as TaxView)}>
          <DataProvider><Inner showTabs={showTabs} /></DataProvider>
        </MemoryRouter>
      </TooltipProvider>
    </EmbedCtx.Provider>
  </div>;
}
export default TaxModule;
