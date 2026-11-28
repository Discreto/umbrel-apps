/** App building blocks on top of shadcn/ui, in the same style as My Finances' finance.tsx:
 *  stat cards, sections, page headers, fields, segmented chips and outcome pills. */
import { CircleCheck, CircleDashed, TrendingDown, TrendingUp } from "lucide-react";
import { useState, type ReactNode } from "react";
import { eur } from "@tax/shared";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** KPI card in the style of Sure's balance cards: small grey label, big medium-weight number. */
export function Stat({ label, value, hint, badge, className, valueClass }: { label: string; value: ReactNode; hint?: ReactNode; badge?: ReactNode; className?: string; valueClass?: string }) {
  return <Card className={cn("@container/card gap-2 py-5", className)}>
    <CardHeader className="gap-1.5">
      <CardDescription>{label}</CardDescription>
      <CardTitle className={cn("privacy-sensitive text-2xl leading-tight font-medium tabular-nums @[250px]/card:text-[1.75rem]", valueClass)}>{value}</CardTitle>
      {badge && <CardAction>{badge}</CardAction>}
    </CardHeader>
    {hint !== undefined && <CardFooter className="text-sm text-muted-foreground"><div className="min-w-0">{hint}</div></CardFooter>}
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

export function PageHeader({ title, description, action }: { title: ReactNode; description?: ReactNode; action?: ReactNode }) {
  return <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
    <div className="space-y-1"><h1 className="text-xl font-medium lg:text-3xl">{title}</h1>
      {description && <p className="max-w-3xl text-sm text-muted-foreground lg:text-base">{description}</p>}</div>
    {action && <div className="flex flex-wrap items-center gap-2">{action}</div>}
  </div>;
}

/** Labelled form control. */
export function Field({ label, children, className, hint }: { label: ReactNode; children: ReactNode; className?: string; hint?: ReactNode }) {
  return <label className={cn("grid content-start gap-2 text-sm font-medium [&_[data-slot=native-select-wrapper]]:w-full", className)}>
    <span className="leading-none">{label}</span>{children}{hint && <span className="text-xs font-normal text-muted-foreground">{hint}</span>}</label>;
}
export const FormGrid = ({ children, className }: { children: ReactNode; className?: string }) =>
  <div className={cn("form-grid grid items-start gap-4 sm:grid-cols-2", className)}>{children}</div>;

/** Euro amount input. Blurred in privacy mode until you focus it. */
export function MoneyField({ id, label, value, onChange, hint, min, className }: { id: string; label: string; value: string; onChange: (v: string) => void; hint?: ReactNode; min?: number; className?: string }) {
  return <Field label={label} hint={hint} className={className}>
    <div className="relative">
      <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">€</span>
      <Input id={id} type="number" inputMode="decimal" min={min} step="any" className="privacy-sensitive pl-7 tabular-nums" value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  </Field>;
}

/** Sure's segmented control, used for years and filters. */
export function Chips<T extends string | number>({ items, value, onPick, className, label }: { items: [T, ReactNode][]; value: T; onPick: (v: T) => void; className?: string; label?: string }) {
  return <div className={cn("segmented", className)} role="group" aria-label={label}>{items.map(([k, v]) =>
    <button key={String(k)} type="button" aria-pressed={k === value} onClick={() => onPick(k)}>{v}</button>)}</div>;
}

export function initials(name: string) {
  const words = String(name || "?").replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/).filter(Boolean);
  return ((words[0] || "?")[0] + (words.length > 1 ? words[1][0] : (words[0] || "")[1] || "")).toUpperCase();
}

export type OutcomeLike = { out: string; refund: number; owed: number };
export const outcomeTone = (out: string) => (out === "over" ? "#12b76a" : out === "under" ? "#f04438" : out === "ok" ? "#1570ef" : "#737373");
/** Soft pill in the colour of the outcome, like My Finances' category chips. */
export function OutcomePill({ c, short = false }: { c: OutcomeLike; short?: boolean }) {
  const base = "inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap";
  if (c.out === "none") return <span className={cn(base, "border-dashed text-muted-foreground")}><CircleDashed className="size-3" />Enter figures</span>;
  if (c.out === "nocompare") return <span className={cn(base, "border-dashed text-muted-foreground")}><CircleDashed className="size-3" />{short ? "No assessment" : "Add assessment to compare"}</span>;
  const color = outcomeTone(c.out);
  const style = { color, background: `color-mix(in oklab, ${color} 10%, transparent)`, borderColor: `color-mix(in oklab, ${color} 22%, transparent)` };
  if (c.out === "over") return <span className={base} style={style}><TrendingDown className="size-3" />Paid too much{!short && <span className="privacy-sensitive">· {eur(c.refund)}</span>}</span>;
  if (c.out === "under") return <span className={base} style={style}><TrendingUp className="size-3" />Paid too little{!short && <span className="privacy-sensitive">· {eur(c.owed)}</span>}</span>;
  return <span className={base} style={style}><CircleCheck className="size-3" />Accurate</span>;
}

const SEG = [
  { k: "under", t: "Paid too little", s: "should have paid more" },
  { k: "ok", t: "Accurate", s: "within €10" },
  { k: "over", t: "Paid too much", s: "money back" },
] as const;
/** Three-way outcome marker. */
export function OutcomeScale({ c }: { c: { out: string } }) {
  return <div className="segmented grid w-full grid-cols-3 [&>div]:min-w-0" role="img" aria-label={`Outcome: ${SEG.find((s) => s.k === c.out)?.t ?? "not enough figures"}`}>
    {SEG.map((s) => <div key={s.k} aria-pressed={c.out === s.k} className={cn("rounded-md px-2 py-1.5 text-center text-xs leading-tight text-muted-foreground", c.out === s.k && "bg-segment-active text-foreground shadow-sm")}>
      <div className="text-sm font-medium" style={c.out === s.k ? { color: outcomeTone(s.k) } : undefined}>{s.t}</div>{s.s}</div>)}
  </div>;
}

/** A button that asks "are you sure?" by needing a second click. */
export function ConfirmButton({ onConfirm, children, confirmText = "Click again to confirm", size = "sm", className }: { onConfirm: () => void; children: ReactNode; confirmText?: string; size?: "sm" | "default"; className?: string }) {
  const [armed, setArmed] = useState(false);
  return <Button variant={armed ? "destructive" : "ghost"} size={size} className={cn(!armed && "text-destructive hover:text-destructive", className)}
    onClick={() => (armed ? onConfirm() : setArmed(true))} onBlur={() => setArmed(false)}>{armed ? confirmText : children}</Button>;
}

export const Trend = ({ good, children }: { good: boolean; children: ReactNode }) =>
  <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums", good ? "bg-positive/10 text-positive" : "bg-negative/10 text-negative")}>{good ? <TrendingDown className="size-3.5" /> : <TrendingUp className="size-3.5" />}{children}</span>;
