/** Shared UI kit (same in every umbrel-apps app; MyFinances is the source, see scripts/sync-ui-kit.mjs).
 *  Searchable dropdown for long lists, single or multiple choice. The closed field looks exactly like
 *  ui/native-select (same height, border, chevron), so every dropdown in the apps reads the same; use
 *  NativeSelect for short lists and this one when people need to type to find an option. */
import { t } from "@/lib/i18n";
import { Check, ChevronDownIcon, Search } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export interface Option { value: string; label: string; hint?: string; icon?: ReactNode }

export function SearchSelect({ id, options, value, onChange, multiple = false, placeholder = "Choose…", searchPlaceholder = "Search…", summary, size = "default", className, disabled }:
  { id?: string; options: Option[]; value: string[]; onChange: (v: string[]) => void; multiple?: boolean; placeholder?: string; searchPlaceholder?: string;
    summary?: (v: string[]) => ReactNode; size?: "sm" | "default"; className?: string; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const chosen = new Set(value);
  const byValue = useMemo(() => new Map(options.map((o) => [o.value, o])), [options]);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    const list = t ? options.filter((o) => o.label.toLowerCase().includes(t) || o.value.toLowerCase() === t) : options;
    // multiple: ticked options stay on top
    return multiple ? [...list.filter((o) => chosen.has(o.value)), ...list.filter((o) => !chosen.has(o.value))] : list;
  }, [q, options, multiple, value]); // eslint-disable-line react-hooks/exhaustive-deps
  const first = byValue.get(value[0] ?? "");
  const label: ReactNode = summary ? summary(value) : multiple ? (value.length ? t("{n} selected", { n: value.length }) : t(placeholder)) : first ? <>{first.icon}{first.label}</> : t(placeholder);
  const pick = (v: string) => {
    if (!multiple) { onChange([v]); setOpen(false); setQ(""); return; }
    onChange(chosen.has(v) ? value.filter((x) => x !== v) : [...value, v]);
  };
  return <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setQ(""); }}>
    <PopoverTrigger asChild disabled={disabled}>
      <button id={id} type="button" data-slot="native-select-wrapper" data-size={size} aria-haspopup="listbox" aria-expanded={open}
        className={cn("group/native-select relative flex h-9 w-full min-w-0 items-center gap-2 rounded-lg border border-input bg-card px-3 py-2 pr-9 text-left text-sm shadow-xs transition-[color,box-shadow] outline-none data-[size=sm]:h-8 data-[size=sm]:py-1 dark:bg-input/30 dark:hover:bg-input/50",
          "focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50", className)}>
        <span className={cn("flex min-w-0 flex-1 items-center gap-2 truncate", !value.length && "text-muted-foreground")}>{label}</span>
        <ChevronDownIcon className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-muted-foreground opacity-50 select-none" aria-hidden="true" />
      </button>
    </PopoverTrigger>
    <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-64 p-0">
      <div className="flex items-center gap-2 border-b px-3">
        <Search className="size-4 shrink-0 text-muted-foreground" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t(searchPlaceholder)} aria-label={t(searchPlaceholder)}
          className="h-10 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          onKeyDown={(e) => { if (e.key === "Enter" && shown[0]) { e.preventDefault(); pick(shown[0].value); } }} />
      </div>
      <div role="listbox" aria-multiselectable={multiple || undefined} className="max-h-72 overflow-y-auto p-1">
        {shown.length ? shown.map((o) => {
          const on = chosen.has(o.value);
          return <button key={o.value} type="button" role="option" aria-selected={on} onClick={() => pick(o.value)}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent">
            {multiple
              ? <span className={cn("flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-input shadow-xs", on && "border-primary bg-primary text-primary-foreground")}>{on && <Check className="size-3.5" />}</span>
              : <Check className={cn("size-4 shrink-0", !on && "invisible")} />}
            {o.icon}<span className="min-w-0 flex-1 truncate">{o.label}</span>
            {o.hint && <span className="shrink-0 text-xs text-muted-foreground">{o.hint}</span>}
          </button>;
        }) : <p className="px-2 py-6 text-center text-sm text-muted-foreground">{t("Nothing found.")}</p>}
      </div>
      {multiple && <div className="flex items-center justify-between border-t px-3 py-2 text-xs text-muted-foreground">
        <span>{value.length} selected</span>
        <button type="button" className="font-medium hover:text-foreground" onClick={() => onChange([])} disabled={!value.length}>{t("Clear")}</button>
      </div>}
    </PopoverContent>
  </Popover>;
}
