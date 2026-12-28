/** App building blocks on top of shadcn/ui: icons, flags, category badges, merchant avatars,
 *  Chart.js canvases styled like shadcn charts, bar lists, change badges, stat cards. */
import { Chart, type ChartConfiguration } from "chart.js/auto";
import { ChevronRight, TrendingDown, TrendingUp, Minus } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { ICONS } from "@/lib/assets";
import { Flag as KitFlag } from "@/components/kit/flag";
import { useData } from "@/lib/data";
import { money, pct } from "@/lib/format";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

export function Icon({ name, size = 18, className }: { name: string; size?: number; className?: string }) {
  return <svg className={cn("ic", className)} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"
    dangerouslySetInnerHTML={{ __html: ICONS[name] || ICONS["tag"] }} />;
}

const FLAG_SIZE = { "": "md", small: "sm", big: "lg", huge: "xl" } as const;
/** The shared kit's flag (SVG images, the same in every app), with the country name from this app's list. */
export function Flag({ code, size = "" }: { code: string | null | undefined; size?: keyof typeof FLAG_SIZE }) {
  const { countryName } = useData();
  if (!code) return null;
  return <KitFlag code={code} name={countryName(code)} size={FLAG_SIZE[size]} />;
}

/** A category's icon on a soft square of its colour. */
export function Badge({ color, icon, size = 30 }: { color?: string | null; icon?: string | null; size?: number }) {
  const c = color || "#94a3b8";
  return <span className="inline-flex shrink-0 items-center justify-center rounded-lg" style={{ width: size, height: size, color: c, background: `color-mix(in oklab, ${c} 12%, transparent)` }}>
    <Icon name={icon || "circle-help"} size={Math.round(size * 0.55)} /></span>;
}

export function CategoryChip({ id, transfer }: { id: number | null; transfer?: boolean }) {
  const { catById } = useData();
  const cat = catById(id);
  if (transfer) return <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground" title="Matched with the same amount on your other account"><Icon name="arrow-left-right" size={12} />Own accounts</span>;
  if (!cat) return <span className="inline-flex items-center rounded-full border border-dashed px-2 py-0.5 text-xs font-medium text-muted-foreground">Uncategorized</span>;
  return <span className="inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap"
    style={{ color: cat.color, background: `color-mix(in oklab, ${cat.color} 10%, transparent)`, borderColor: `color-mix(in oklab, ${cat.color} 22%, transparent)` }}>
    <Icon name={cat.icon} size={12} /><span className="truncate">{cat.name}</span></span>;
}

export function initials(name: string) {
  const words = String(name || "?").replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/).filter((w) => w && !/^\d+$/.test(w));
  return ((words[0] || "?")[0] + (words.length > 1 ? words[1][0] : (words[0] || "")[1] || "")).toUpperCase();
}

/** The shop's own logo (downloaded by the Umbrel) on a white rounded square; otherwise its initials in the category colour. */
export function Avatar({ name, categoryId, domain, small }: { name: string; categoryId: number | null; domain?: string | null; /** for tight places such as a calendar day */ small?: boolean }) {
  const { catById } = useData();
  const [failed, setFailed] = useState(false);
  const cat = catById(categoryId);
  if (domain && !failed && !import.meta.env.VITE_PREVIEW)
    return <span className={cn("inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-white shadow-border-xs", small ? "size-5" : "size-9")}>
      <img className={cn("object-contain", small ? "size-3.5" : "size-6")} loading="lazy" alt="" src={`/api/logo/${encodeURIComponent(domain)}`} onError={() => setFailed(true)} /></span>;
  const c = cat?.color || "#94a3b8";
  return (
    <span translate="no" className={cn("relative inline-flex shrink-0 items-center justify-center rounded-full font-medium uppercase", small ? "size-5 text-[9px]" : "size-9 text-xs")} style={{ color: c, background: `color-mix(in oklab, ${c} 12%, transparent)` }}>
      {initials(name)}
      {!small && <span className="absolute -right-1 -bottom-1 inline-flex size-4 items-center justify-center rounded-full bg-card shadow-border-xs" style={{ color: c }}><Icon name={cat?.icon || "circle-help"} size={10} /></span>}
    </span>
  );
}

// ---------------------------------------------------------------- charts
/** Chart colours (blue, green, yellow, violet, pink, cyan), as hex so Chart.js can derive hover shades. */
export const financeChartPalette = ["#1570ef", "#12b76a", "#f79009", "#875bf7", "#f23e94", "#06aed4"];
export const POSITIVE = "#12b76a";
export const BLUE = "#2e90fa";
export const AMBER = "#f79009";
const CHART_THEME = {
  dark: { text: "#a3a3a3", grid: "rgba(255, 255, 255, 0.06)", tipBg: "#242424", tipTitle: "#ffffff", tipBody: "#e7e7e7", tipBorder: "rgba(255, 255, 255, 0.1)", card: "#171717", muted: "#5c5c5c" },
  light: { text: "#737373", grid: "rgba(11, 11, 11, 0.06)", tipBg: "#ffffff", tipTitle: "#171717", tipBody: "#5c5c5c", tipBorder: "rgba(11, 11, 11, 0.1)", card: "#ffffff", muted: "#cfcfcf" },
};
export const useChartTheme = () => CHART_THEME[useTheme().theme];
/** Grid colour for the current theme (charts are rebuilt when the theme changes). */
export let GRID = CHART_THEME.dark.grid;

function applyChartDefaults(theme: "dark" | "light") {
  const t = CHART_THEME[theme];
  GRID = t.grid;
  Chart.defaults.color = t.text;
  Chart.defaults.borderColor = t.grid;
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  Chart.defaults.font.weight = 450 as any;
  Chart.defaults.font.size = 12;
  Object.assign(Chart.defaults.plugins.tooltip, { backgroundColor: t.tipBg, titleColor: t.tipTitle, bodyColor: t.tipBody,
    borderColor: t.tipBorder, borderWidth: 1, padding: 10, boxPadding: 4, cornerRadius: 8, usePointStyle: true });
  Object.assign(Chart.defaults.plugins.legend.labels, { usePointStyle: true, pointStyle: "rectRounded", boxWidth: 8, boxHeight: 8 });
}
/** Chart data stays in integer cents; axis ticks and tooltips format it as euros. */
export const euroTick = (v: number | string) => money(Math.round(Number(v)), true);
export const euroLabel = (c: any) => ` ${c.dataset.label ? c.dataset.label + ": " : ""}${money(Math.round(Number(c.raw)))}`;

export function ChartCanvas({ config, height = 260, className }: { config: ChartConfiguration; height?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { theme } = useTheme();
  useEffect(() => {
    applyChartDefaults(theme);
    const chart = new Chart(ref.current!, config);
    return () => chart.destroy();
  }, [config, theme]);
  return <div className={cn("privacy-sensitive relative w-full", className)} style={{ height }}><canvas ref={ref} /></div>;
}

// ---------------------------------------------------------------- lists & badges
export interface BarItem { key: string; amountCents: number; color: string; label: ReactNode; onClick?: () => void; children?: BarItem[]; /** a small button at the end of the row */ action?: ReactNode }

function BarRow({ i, max, totalCents, sub = false }: { i: BarItem; max: number; totalCents: number; sub?: boolean }) {
  return <div className={cn("grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1.5", sub && "pl-8")}>
    <div className="flex min-w-0 items-center gap-2.5 text-sm font-medium [&>span:last-child]:truncate">{i.label}</div>
    <div className="privacy-sensitive text-sm font-medium tabular-nums">{money(i.amountCents)} <span className="ml-1 text-xs font-normal text-muted-foreground">{totalCents ? pct((i.amountCents / totalCents) * 100) : ""}</span></div>
    <div className="col-span-2 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full" style={{ width: `${(i.amountCents / max) * 100}%`, background: i.color }} /></div>
  </div>;
}

export function BarList({ items, totalCents }: { items: BarItem[]; totalCents: number }) {
  const max = Math.max(...items.map((i) => i.amountCents), 1);
  const link = "block w-full rounded-md px-2 py-2 text-left transition-colors hover:bg-accent/60";
  return <div className="-mx-2 flex flex-col">{items.map((i) => i.children?.length
    ? <Collapsible key={i.key} className="group/bar">
      <CollapsibleTrigger className={cn(link, "flex items-center gap-1")}>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]/bar:rotate-90" />
        <div className="flex-1"><BarRow i={i} max={max} totalCents={totalCents} /></div>
      </CollapsibleTrigger>
      <CollapsibleContent className="pb-1">{i.children.map((c) => <button key={c.key} className={link} onClick={c.onClick}><BarRow i={c} max={max} totalCents={totalCents} sub /></button>)}</CollapsibleContent>
    </Collapsible>
    : i.action
      ? <div key={i.key} className="group/row flex items-center gap-1"><button className={cn(link, "min-w-0 flex-1 pl-7")} onClick={i.onClick}><BarRow i={i} max={max} totalCents={totalCents} /></button>
        <span className="shrink-0 opacity-60 transition-opacity group-hover/row:opacity-100">{i.action}</span></div>
      : <button key={i.key} className={cn(link, "pl-7")} onClick={i.onClick}><BarRow i={i} max={max} totalCents={totalCents} /></button>)}</div>;
}

function Trend({ dir, good, children }: { dir: number; good: boolean; children: ReactNode }) {
  const I = dir > 0 ? TrendingUp : dir < 0 ? TrendingDown : Minus;
  return <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums", dir === 0 ? "bg-muted text-muted-foreground" : good ? "bg-positive/10 text-positive" : "bg-negative/10 text-negative")}><I className="size-3.5" />{children}</span>;
}
/** Change badge: green when it moved the good way. invert=true for costs (going down is good). */
export function DeltaPill({ now, before, invert = false }: { now: number; before: number; invert?: boolean }) {
  if (!before) return null;
  const d = ((now - before) / Math.abs(before)) * 100;
  return <Trend dir={Math.abs(d) < 0.5 ? 0 : Math.sign(d)} good={invert ? d < 0 : d > 0}>{Math.abs(d).toFixed(0)}%</Trend>;
}
export function PointsPill({ now, before }: { now: number; before: number }) {
  const d = now - before;
  return <Trend dir={Math.abs(d) < 0.1 ? 0 : Math.sign(d)} good={d > 0}>{Math.abs(d).toFixed(1)} pt</Trend>;
}

export { ConfirmButton, Field, FormGrid, FormPanel, PageHeader, Section, Stat } from "./kit/blocks";

export const amountClass = (cents: number, transfer = false) => (transfer ? "text-muted-foreground" : cents > 0 ? "text-positive" : "");
export const signClass = (v: number) => (v >= 0 ? "text-positive" : "text-negative");
export const colorVar = (c: string) => ({ ["--c" as string]: c }) as CSSProperties;
