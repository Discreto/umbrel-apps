/** App building blocks on top of shadcn/ui: icons, flags, category badges, merchant avatars,
 *  Chart.js canvases styled like shadcn charts, bar lists, change badges, stat cards. */
import { Chart, type ChartConfiguration } from "chart.js/auto";
import { ChevronRight, TrendingDown, TrendingUp, Minus } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FLAGS, ICONS } from "@/lib/assets";
import { useData } from "@/lib/data";
import { money, pct } from "@/lib/format";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

export function Icon({ name, size = 18, className }: { name: string; size?: number; className?: string }) {
  return <svg className={cn("ic", className)} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"
    dangerouslySetInnerHTML={{ __html: ICONS[name] || ICONS["tag"] }} />;
}

const FLAG_SIZE = { "": "h-3.5", small: "h-3", big: "h-6", huge: "h-10" } as const;
/** Flags are SVG images, so they also show on Windows (which has no flag emoji). */
export function Flag({ code, size = "" }: { code: string | null | undefined; size?: keyof typeof FLAG_SIZE }) {
  const { countryName } = useData();
  if (!code) return null;
  const svg = FLAGS[code];
  if (!svg) return <span className="text-xs font-medium text-muted-foreground">{code}</span>;
  return <img className={cn("inline-block w-auto shrink-0 rounded-[3px] ring-1 ring-border", FLAG_SIZE[size])} alt={code} title={countryName(code)}
    src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} />;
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
export function Avatar({ name, categoryId, domain }: { name: string; categoryId: number | null; domain?: string | null }) {
  const { catById } = useData();
  const [failed, setFailed] = useState(false);
  const cat = catById(categoryId);
  if (domain && !failed && !import.meta.env.VITE_PREVIEW)
    return <span className="inline-flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white shadow-border-xs">
      <img className="size-6 object-contain" loading="lazy" alt="" src={`/api/logo/${encodeURIComponent(domain)}`} onError={() => setFailed(true)} /></span>;
  const c = cat?.color || "#94a3b8";
  return (
    <span className="relative inline-flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-medium uppercase" style={{ color: c, background: `color-mix(in oklab, ${c} 12%, transparent)` }}>
      {initials(name)}
      <span className="absolute -right-1 -bottom-1 inline-flex size-4 items-center justify-center rounded-full bg-card shadow-border-xs" style={{ color: c }}><Icon name={cat?.icon || "circle-help"} size={10} /></span>
    </span>
  );
}

// ---------------------------------------------------------------- charts
/** Chart colours from Sure's palette (blue, green, yellow, violet, pink, cyan), as hex so Chart.js can derive hover shades. */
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
export interface BarItem { key: string; amountCents: number; color: string; label: ReactNode; onClick?: () => void; children?: BarItem[] }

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

/** A button that asks "are you sure?" by needing a second click. */
export function ConfirmButton({ onConfirm, children, confirmText = "Click again to confirm", variant = "ghost", size = "sm", className }:
  { onConfirm: () => void; children: ReactNode; confirmText?: string; variant?: "ghost" | "outline" | "destructive"; size?: "sm" | "default"; className?: string }) {
  const [armed, setArmed] = useState(false);
  return <Button variant={armed ? "destructive" : variant} size={size} className={cn(!armed && "text-destructive hover:text-destructive", className)}
    onClick={() => (armed ? onConfirm() : setArmed(true))} onBlur={() => setArmed(false)}>{armed ? confirmText : children}</Button>;
}

/** KPI card in the style of Sure's balance cards: small grey label, big medium-weight number. */
export function Stat({ label, value, hint, badge, className, valueClass }: { label: string; value: ReactNode; hint?: ReactNode; badge?: ReactNode; className?: string; valueClass?: string }) {
  return <Card className={cn("@container/card gap-2 py-5", className)}>
    <CardHeader className="gap-1.5">
      <CardDescription>{label}</CardDescription>
      <CardTitle className={cn("privacy-sensitive text-2xl leading-tight font-medium tabular-nums @[250px]/card:text-[1.75rem]", valueClass)}>{value}</CardTitle>
      {badge && <CardAction>{badge}</CardAction>}
    </CardHeader>
    {hint !== undefined && <CardFooter className="text-sm text-muted-foreground"><div className="privacy-sensitive min-w-0">{hint}</div></CardFooter>}
  </Card>;
}

/** Card with a title row (and optional actions on the right). */
export function Section({ title, description, action, children, className, contentClassName }:
  { title: ReactNode; description?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; contentClassName?: string }) {
  return <Card className={cn("min-w-0 gap-4", className)}>
    <CardHeader>
      <CardTitle className="flex items-center gap-2 text-base">{title}</CardTitle>
      {description && <CardDescription>{description}</CardDescription>}
      {action && <CardAction className="flex items-center gap-2">{action}</CardAction>}
    </CardHeader>
    <CardContent className={contentClassName}>{children}</CardContent>
  </Card>;
}

/** A form shown in a glass dialog (dialog=true) or as a card on the page (e.g. the first loan part).
 *  footer holds the Save / Cancel buttons. */
export function FormPanel({ title, description, children, footer, onClose, dialog = true, wide = false }:
  { title: ReactNode; description?: ReactNode; children: ReactNode; footer: ReactNode; onClose?: () => void; dialog?: boolean; wide?: boolean }) {
  if (!dialog) return <Section title={title} description={description} contentClassName="flex flex-col gap-4">{children}<div className="flex flex-wrap gap-2">{footer}</div></Section>;
  return <Dialog open onOpenChange={(o) => !o && onClose?.()}>
    <DialogContent className={cn("form-dialog gap-5 [&_.form-grid]:sm:grid-cols-2 [&_.form-grid]:lg:grid-cols-2", wide ? "sm:max-w-3xl" : "sm:max-w-2xl")} onOpenAutoFocus={(e) => e.preventDefault()}>
      <DialogHeader><DialogTitle>{title}</DialogTitle>{description ? <DialogDescription>{description}</DialogDescription> : <DialogDescription className="sr-only">Form</DialogDescription>}</DialogHeader>
      <div className="flex flex-col gap-4">{children}</div>
      <DialogFooter className="flex-row flex-wrap gap-2 sm:justify-end">{footer}</DialogFooter>
    </DialogContent>
  </Dialog>;
}

export function PageHeader({ title, description, action }: { title: string; description?: ReactNode; action?: ReactNode }) {
  return <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
    <div className="space-y-1"><h1 className="text-xl font-medium lg:text-3xl">{title}</h1>
      {description && <p className="max-w-3xl text-sm text-muted-foreground lg:text-base">{description}</p>}</div>
    {action && <div className="flex items-center gap-2">{action}</div>}
  </div>;
}

/** Labelled form control. */
export function Field({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string }) {
  return <label className={cn("grid content-start gap-2 text-sm font-medium [&_[data-slot=native-select-wrapper]]:w-full", className)}><span className="leading-none">{label}</span>{children}</label>;
}
export const FormGrid = ({ children, className }: { children: ReactNode; className?: string }) =>
  <div className={cn("form-grid grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-3 [&_[data-slot=native-select-wrapper]]:w-full", className)}>{children}</div>;

export const amountClass = (cents: number, transfer = false) => (transfer ? "text-muted-foreground" : cents > 0 ? "text-positive" : "");
export const signClass = (v: number) => (v >= 0 ? "text-positive" : "text-negative");
export const colorVar = (c: string) => ({ ["--c" as string]: c }) as CSSProperties;
