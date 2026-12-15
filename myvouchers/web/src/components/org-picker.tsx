/** Who the voucher is from: your own organisations and the ones MyVouchers knows, with their logos, searchable;
 *  any other name is added with "Add …". Looks like the kit's SearchSelect (same closed field and list). */
import { Check, ChevronDownIcon, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { OrgBadge } from "@/components/voucher-bits";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { Organisation } from "@/lib/vouchers";

export function OrgPicker({ value, website, options, onPick, autoOpen }:
  { value: string; website: string; options: Organisation[]; onPick: (name: string, known: Organisation | null) => void; autoOpen?: boolean }) {
  const [open, setOpen] = useState(!!autoOpen);
  const [q, setQ] = useState("");
  const query = q.trim().replace(/\s+/g, " ").slice(0, 100);
  const shown = useMemo(() => {
    const s = query.toLowerCase();
    return s ? options.filter((o) => o.name.toLowerCase().includes(s)) : options;
  }, [query, options]);
  const exact = options.some((o) => o.name.toLowerCase() === query.toLowerCase());
  const pick = (name: string, known: Organisation | null) => { onPick(name, known); setOpen(false); setQ(""); };
  const mine = shown.filter((o) => o.mine), known = shown.filter((o) => !o.mine);
  const row = (o: Organisation) => <button key={o.name} type="button" role="option" aria-selected={o.name === value} onClick={() => pick(o.name, o)}
    className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent">
    <OrgBadge name={o.name} website={o.website} size="sm" />
    <span className="min-w-0 flex-1 truncate" translate="no">{o.name}</span>
    <Check className={cn("size-4 shrink-0", o.name !== value && "invisible")} />
  </button>;
  const heading = (s: string) => <div className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground uppercase">{s}</div>;

  return <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setQ(""); }}>
    <PopoverTrigger asChild>
      <button type="button" data-slot="native-select-wrapper" aria-haspopup="listbox" aria-expanded={open}
        className="group/native-select relative flex h-9 w-full min-w-0 items-center gap-2 rounded-lg border border-input bg-card px-3 py-2 pr-9 text-left text-sm shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30 dark:hover:bg-input/50">
        {value ? <span className="flex min-w-0 flex-1 items-center gap-2"><span className="-my-1 flex"><OrgBadge name={value} website={website} size="sm" /></span><span className="truncate" translate="no">{value}</span></span>
          : <span className="flex-1 truncate text-muted-foreground">{t("Choose or add an organisation…")}</span>}
        <ChevronDownIcon className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-muted-foreground opacity-50 select-none" aria-hidden="true" />
      </button>
    </PopoverTrigger>
    <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-72 p-0">
      <div className="flex items-center gap-2 border-b px-3">
        <Search className="size-4 shrink-0 text-muted-foreground" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} maxLength={100} placeholder={t("Search or type a new name…")} aria-label={t("Search or type a new name…")}
          className="h-10 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            const hit = options.find((o) => o.name.toLowerCase() === query.toLowerCase()) ?? (shown.length === 1 ? shown[0] : undefined);
            if (hit) pick(hit.name, hit); else if (query) pick(query, null);
          }} />
      </div>
      <div role="listbox" className="max-h-80 overflow-y-auto p-1">
        {query && !exact && <button type="button" onClick={() => pick(query, null)}
          className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm font-medium outline-none hover:bg-accent focus-visible:bg-accent">
          <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg border border-dashed"><Plus className="size-4" /></span>
          <span className="min-w-0 flex-1 truncate">{t("Add “{name}”", { name: query })}</span>
        </button>}
        {mine.length > 0 && <>{heading(t("Yours"))}{mine.map(row)}</>}
        {known.length > 0 && <>{heading(t("Suggested"))}{known.map(row)}</>}
        {!shown.length && !query && <p className="px-2 py-6 text-center text-sm text-muted-foreground">{t("Type the organisation's name.")}</p>}
      </div>
    </PopoverContent>
  </Popover>;
}
