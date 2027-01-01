/** Shared UI kit (same in every umbrel-apps app; MyFinances is the source, see scripts/sync-ui-kit.mjs).
 *  Page building blocks on top of shadcn/ui: page header, section cards, stat cards, form fields,
 *  form dialogs, a two-click confirm button, empty states and alerts. */
import { t } from "@/lib/i18n";
import { CircleAlert, Info, TriangleAlert, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/** A button that asks "are you sure?" by needing a second click. */
export function ConfirmButton({ onConfirm, children, confirmText = "Click again to confirm", variant = "ghost", size = "sm", className, disabled }:
  { onConfirm: () => void; children: ReactNode; confirmText?: string; variant?: "ghost" | "outline" | "destructive"; size?: "sm" | "default"; className?: string; disabled?: boolean }) {
  const [armed, setArmed] = useState(false);
  return <Button variant={armed ? "destructive" : variant} size={size} disabled={disabled} className={cn(!armed && "text-destructive hover:text-destructive", className)}
    onClick={() => (armed ? (setArmed(false), onConfirm()) : setArmed(true))} onBlur={() => setArmed(false)}>{armed ? t(confirmText) : children}</Button>;
}

/** A figure: a small spaced label over a large number. `dark` makes one of a row stand out. */
export function Stat({ label, value, hint, badge, className, valueClass, dark }: { label: string; value: ReactNode; hint?: ReactNode; badge?: ReactNode; className?: string; valueClass?: string; dark?: boolean }) {
  return <Card className={cn("@container/card min-w-0 gap-1.5 p-4 sm:p-5", dark && "bg-neutral-900 text-white dark:bg-neutral-800", className)}>
    <div className="flex min-h-5 items-center justify-between gap-2"><span className={cn("eyebrow min-w-0 truncate", dark ? "text-white/70" : "text-muted-foreground")} title={t(label)}>{label}</span>{badge && <span className="shrink-0">{badge}</span>}</div>
    <div className={cn("privacy-sensitive text-2xl leading-tight font-semibold tracking-tight tabular-nums @[250px]/card:text-3xl", valueClass)}>{value}</div>
    {hint !== undefined && <div className={cn("privacy-sensitive min-w-0 text-xs", dark ? "text-white/70" : "text-muted-foreground")}>{hint}</div>}
  </Card>;
}

/** A small card at the side of a start screen: an icon and a spaced label over its content. */
export function Widget({ icon: I, title, action, children, className }: { icon: LucideIcon; title: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={cn("flex min-w-0 flex-col gap-3 rounded-xl bg-card p-5 shadow-border-xs", className)}>
    <div className="flex items-center justify-between gap-2"><h2 className="eyebrow flex min-w-0 items-center gap-2 text-muted-foreground"><I className="size-3.5 shrink-0" />{title}</h2>{action}</div>{children}</section>;
}

/** Card with a title row (and optional actions on the right). */
export function Section({ title, description, action, children, className, contentClassName }:
  { title: ReactNode; description?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; contentClassName?: string }) {
  return <Card className={cn("min-w-0 gap-4", className)}>
    <CardHeader>
      <CardTitle className="flex items-center gap-2 text-base font-semibold tracking-tight">{title}</CardTitle>
      {description && <CardDescription className="col-span-full">{description}</CardDescription>}
      {action && <CardAction className={cn("flex items-center gap-2", description && "row-span-1")}>{action}</CardAction>}
    </CardHeader>
    <CardContent className={contentClassName}>{children}</CardContent>
  </Card>;
}

/** A form shown in a dialog (dialog=true) or as a card on the page.
 *  footer holds the Save / Cancel buttons. */
export function FormPanel({ title, description, children, footer, onClose, dialog = true, wide = false }:
  { title: ReactNode; description?: ReactNode; children: ReactNode; footer: ReactNode; onClose?: () => void; dialog?: boolean; wide?: boolean }) {
  if (!dialog) return <Section title={title} description={description} contentClassName="flex flex-col gap-4">{children}<div className="flex flex-wrap gap-2">{footer}</div></Section>;
  return <Dialog open onOpenChange={(o) => !o && onClose?.()}>
    <DialogContent className={cn("form-dialog gap-5 [&_.form-grid]:sm:grid-cols-2 [&_.form-grid]:lg:grid-cols-2", wide ? "sm:max-w-3xl" : "sm:max-w-2xl")} onOpenAutoFocus={(e) => e.preventDefault()}>
      <DialogHeader><DialogTitle className="flex items-center gap-2">{title}</DialogTitle>{description ? <DialogDescription>{description}</DialogDescription> : <DialogDescription className="sr-only">Form</DialogDescription>}</DialogHeader>
      <div className="flex flex-col gap-4">{children}</div>
      <DialogFooter className="flex-row flex-wrap gap-2 sm:justify-end">{footer}</DialogFooter>
    </DialogContent>
  </Dialog>;
}

/** A screen's title. `under`: it comes below a Hero (which has the screen's h1), so it is a smaller h2. */
export function PageHeader({ title, description, action, under }: { title: ReactNode; description?: ReactNode; action?: ReactNode; under?: boolean }) {
  return <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
    <div className="space-y-1">{under ? <h2 className="text-lg font-semibold tracking-tight sm:text-xl">{title}</h2> : <h1 className="text-2xl lg:text-3xl">{title}</h1>}
      {description && <p className={cn("max-w-3xl text-sm text-muted-foreground", !under && "lg:text-base")}>{description}</p>}</div>
    {action && <div className="flex flex-wrap items-center gap-2">{action}</div>}
  </div>;
}

/** Labelled form control. */
export function Field({ label, children, className, hint }: { label: ReactNode; children: ReactNode; className?: string; hint?: ReactNode }) {
  return <label className={cn("grid content-start gap-2 text-sm font-medium [&_[data-slot=native-select-wrapper]]:w-full", className)}><span className="leading-none">{label}</span>{children}
    {hint && <span className="text-xs font-normal text-muted-foreground">{hint}</span>}</label>;
}
/**
 * Fields side by side. Fields line up by their top (label, then input), so a hint under one field never pushes
 * the fields next to it down. Anything else in the grid (a button, a group of buttons) sits level with the
 * inputs: a button below the height of a label (text-sm, leading-none: 14px) plus the field's gap (8px), a group of
 * buttons (a div without fields) at the bottom of the row.
 */
export const FormGrid = ({ children, className }: { children: ReactNode; className?: string }) =>
  <div className={cn("form-grid grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3 [&_[data-slot=native-select-wrapper]]:w-full [&>button]:mt-[22px] [&>div:not(:has(label))]:self-end", className)}>{children}</div>;

/** Checkbox with its label on the right (pass a ui/checkbox as children). */
export const CheckRow = ({ children, label, className }: { children: ReactNode; label: ReactNode; className?: string }) =>
  <label className={cn("flex items-start gap-2 text-sm", className)}><span className="mt-0.5 flex">{children}</span><span>{label}</span></label>;

/** Empty state inside a card: icon tile, title, one line of text, optional actions. */
export function EmptyState({ icon: I, title, children, action, className }: { icon: LucideIcon; title: ReactNode; children?: ReactNode; action?: ReactNode; className?: string }) {
  return <div className={cn("flex flex-col items-center gap-3 px-4 py-10 text-center", className)}>
    <div className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground"><I className="size-5" /></div>
    <div className="font-medium">{title}</div>
    {children && <p className="max-w-md text-sm text-muted-foreground">{children}</p>}
    {action && <div className="mt-1 flex flex-wrap justify-center gap-2">{action}</div>}
  </div>;
}

const NOTICE = {
  info: { I: Info, cls: "border-border bg-card text-foreground [&_svg]:text-muted-foreground" },
  warn: { I: TriangleAlert, cls: "border-amber-500/30 bg-amber-500/[0.06] text-foreground [&_svg]:text-amber-600 dark:[&_svg]:text-amber-400" },
  error: { I: CircleAlert, cls: "border-destructive/30 bg-destructive/[0.06] text-foreground [&_svg]:text-destructive" },
} as const;
/** One-line (or short) notice with an icon, used for hints, warnings and errors on a page. */
export function Notice({ tone = "info", title, children, action, className }: { tone?: keyof typeof NOTICE; title?: ReactNode; children?: ReactNode; action?: ReactNode; className?: string }) {
  const { I, cls } = NOTICE[tone];
  return <div role={tone === "error" ? "alert" : "note"} className={cn("flex flex-wrap items-start gap-3 rounded-xl border px-4 py-3 text-sm sm:flex-nowrap", cls, className)}>
    <I className="mt-0.5 size-4 shrink-0" />
    <div className="min-w-0 flex-1 basis-3/4 sm:basis-0">{title && <div className="font-medium">{title}</div>}{children && <div className={cn(title && "text-muted-foreground")}>{children}</div>}</div>
    {action && <div className="ml-7 shrink-0 sm:ml-0">{action}</div>}
  </div>;
}

/** Inline error line under a form. */
export const ErrorText = ({ msg }: { msg?: string | null }) => msg ? <p role="alert" className="text-sm text-destructive">{msg}</p> : null;

/** Loading placeholder inside a card. */
export const Loading = ({ text = "Loading…" }: { text?: string }) => <p className="py-6 text-center text-sm text-muted-foreground">{t(text)}</p>;

/** Bordered table box with the inset header colour, as used for every table in the apps. */
export const tableBox = "overflow-x-auto rounded-lg border";
export const tableHead = "bg-container-inset";
